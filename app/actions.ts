'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cookieOptions, createSession, destroySession, newToken, requireUser, sha256 } from '@/lib/auth';
import { audit, pool, withTenantContext, type Db } from '@/lib/db';
import { AppError, getOrg, PLANS, withRole } from '@/lib/guard';
import { hashPassword, verifyPassword } from '@/lib/password';
import { razorpay, type Subscription } from '@/lib/razorpay';

const field = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const roleField = (f: FormData) => {
  const r = field(f, 'role');
  if (r !== 'admin' && r !== 'member' && r !== 'viewer') throw new AppError('Invalid role');
  return r;
};
const nameField = (f: FormData) => {
  const n = field(f, 'name');
  if (!n || n.length > 100) throw new AppError('Name must be 1 to 100 characters');
  return n;
};
async function act(path: string, fn: () => Promise<string | void>): Promise<never> {
  let to = path;
  try {
    to = (await fn()) || path;
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    to = `${path}?error=${encodeURIComponent(e.message)}`;
  }
  revalidatePath('/', 'layout');
  redirect(to);
}
async function count(db: Db, table: 'memberships' | 'projects', orgId: string) {
  const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE org_id=$1`, [orgId]);
  return rows[0]!.n;
}

export async function login(f: FormData) {
  await act('/login', async () => {
    const { rows } = await pool.query('SELECT id,password_hash FROM users WHERE email=$1', [field(f, 'email').toLowerCase()]);
    const u = rows[0];
    if (!u?.password_hash || !verifyPassword(String(f.get('password')), u.password_hash)) throw new AppError('Wrong email or password');
    await createSession(u.id);
    return '/workspaces';
  });
}
export async function acceptInvite(f: FormData) {
  await act('/login', async () => {
    const password = String(f.get('password'));
    if (password.length < 8) throw new AppError('Use at least 8 characters. Open your invite link again.');
    const { rows } = await pool.query(
      'UPDATE users SET password_hash=$1, invite_token_hash=NULL WHERE invite_token_hash=$2 RETURNING id',
      [hashPassword(password), sha256(field(f, 'token'))]);
    if (!rows[0]) throw new AppError('Invite link is invalid or already used');
    await createSession(rows[0].id);
    return '/workspaces';
  });
}
export async function logout() {
  await destroySession();
  redirect('/login');
}
export async function switchOrg(f: FormData) {
  const user = await requireUser();
  const orgId = field(f, 'orgId');
  const found = await withTenantContext(orgId, user.id, (db) =>
    db.query('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2', [orgId, user.id]));
  if (found.rowCount) (await cookies()).set('org', orgId, cookieOptions);
  redirect(found.rowCount ? '/projects' : '/workspaces');
}

export async function inviteMember(f: FormData) {
  await act('/members', () => withRole('admin', async ({ db, orgId, userId }) => {
    const email = field(f, 'email').toLowerCase();
    const role = roleField(f);
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new AppError('Enter a valid email');
    const org = await getOrg(db, orgId, true); // lock before counting: atomic seat limit
    if ((await count(db, 'memberships', orgId)) >= PLANS[org.plan].seats) throw new AppError('Seat limit reached. Upgrade to add more people.');
    const token = newToken();
    const created = await db.query('INSERT INTO users (email,invite_token_hash) VALUES ($1,$2) ON CONFLICT (email) DO NOTHING RETURNING id', [email, sha256(token)]);
    const id: string = created.rows[0]?.id ?? (await db.query('SELECT id FROM users WHERE email=$1', [email])).rows[0].id;
    const added = await db.query('INSERT INTO memberships VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [orgId, id, role]);
    if (!added.rowCount) throw new AppError('Already a member');
    await audit(db, orgId, userId, 'member.invited', { email, role });
    if (created.rowCount) return `/members?invite=${token}`;
  }));
}

async function changeMembership(f: FormData, newRole: string | null) {
  await withRole('admin', async ({ db, orgId, userId }) => {
    await getOrg(db, orgId, true);
    const target = field(f, 'userId');
    const current = (await db.query('SELECT role FROM memberships WHERE org_id=$1 AND user_id=$2', [orgId, target])).rows[0];
    if (!current) throw new AppError('Member not found');
    if (current.role === 'admin' && newRole !== 'admin') {
      const admins = await db.query("SELECT 1 FROM memberships WHERE org_id=$1 AND role='admin'", [orgId]);
      if (admins.rowCount === 1) throw new AppError('A workspace needs at least one admin');
    }
    if (newRole) await db.query('UPDATE memberships SET role=$3 WHERE org_id=$1 AND user_id=$2', [orgId, target, newRole]);
    else await db.query('DELETE FROM memberships WHERE org_id=$1 AND user_id=$2', [orgId, target]);
    await audit(db, orgId, userId, newRole ? 'member.role_changed' : 'member.removed', { target, from: current.role, to: newRole });
  });
}
export async function changeRole(f: FormData) {
  await act('/members', () => changeMembership(f, roleField(f)));
}
export async function removeMember(f: FormData) {
  await act('/members', () => changeMembership(f, null));
}

export async function createProject(f: FormData) {
  await act('/projects', () => withRole('member', async ({ db, orgId }) => {
    const name = nameField(f);
    const org = await getOrg(db, orgId, true);
    if ((await count(db, 'projects', orgId)) >= PLANS[org.plan].projects) throw new AppError('Project limit reached for your plan');
    await db.query('INSERT INTO projects (org_id,name) VALUES ($1,$2)', [orgId, name]);
  }));
}
export async function renameProject(f: FormData) {
  await act('/projects', () => withRole('member', async ({ db }) => {
    await db.query('UPDATE projects SET name=$2 WHERE id=$1', [field(f, 'id'), nameField(f)]);
  }));
}
export async function deleteProject(f: FormData) {
  await act('/projects', () => withRole('admin', async ({ db, orgId, userId }) => {
    const { rows } = await db.query('DELETE FROM projects WHERE id=$1 RETURNING id,name', [field(f, 'id')]);
    if (rows[0]) await audit(db, orgId, userId, 'project.deleted', rows[0]);
  }));
}

export async function upgrade() {
  await act('/billing', () => withRole('admin', async ({ db, orgId, userId }) => {
    const org = await getOrg(db, orgId, true);
    if (org.plan === 'pro') throw new AppError('Already on Pro');
    let sub = org.razorpay_subscription_id
      ? await razorpay<Subscription>(`/subscriptions/${org.razorpay_subscription_id}`) : null;
    if (!sub || ['cancelled', 'completed', 'expired'].includes(sub.status)) {
      sub = await razorpay<Subscription>('/subscriptions', {
        plan_id: process.env.RAZORPAY_PRO_PLAN_ID, total_count: 12, notes: { org_id: orgId },
      });
      await db.query('UPDATE organizations SET razorpay_subscription_id=$2, billing_event_at=NULL WHERE id=$1', [orgId, sub.id]);
      await audit(db, orgId, userId, 'billing.checkout_started', { subscription: sub.id });
    }
    return sub.short_url; // Razorpay-hosted subscription checkout
  }));
}
