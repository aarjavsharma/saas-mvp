import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireUser } from './auth';
import { withTenantContext, type Db } from './db';

export class AppError extends Error {}
export type Role = 'admin' | 'member' | 'viewer';
export type Plan = 'free' | 'pro';
const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2 };
export const PLANS: Record<Plan, { seats: number; projects: number }> = {
  free: { seats: 3, projects: 3 },
  pro: { seats: 10, projects: 100 },
};
export const can = (role: Role, min: Role) => RANK[role] >= RANK[min];

/** Auth, membership, role check and the work itself share one tenant transaction. */
export async function withRole<T>(min: Role, fn: (ctx: { db: Db; orgId: string; userId: string; role: Role }) => Promise<T>): Promise<T> {
  const user = await requireUser();
  const orgId = (await cookies()).get('org')?.value;
  if (!orgId || !/^[0-9a-f-]{36}$/.test(orgId)) redirect('/workspaces');
  const result = await withTenantContext(orgId, user.id, async (db) => {
    const { rows } = await db.query<{ role: Role }>('SELECT role FROM memberships WHERE org_id=$1 AND user_id=$2', [orgId, user.id]);
    const role = rows[0]?.role;
    if (!role) return null;
    if (!can(role, min)) throw new AppError('Your role does not allow this');
    return { value: await fn({ db, orgId, userId: user.id, role }) };
  });
  if (!result) redirect('/workspaces');
  return result.value;
}

/** lock=true serializes seat, project, role and billing changes per organization. */
export async function getOrg(db: Db, orgId: string, lock = false) {
  const { rows } = await db.query<{ name: string; plan: Plan; razorpay_subscription_id: string | null }>(
    `SELECT name,plan,razorpay_subscription_id FROM organizations WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`, [orgId]);
  if (!rows[0]) throw new AppError('Workspace not found');
  return rows[0];
}
