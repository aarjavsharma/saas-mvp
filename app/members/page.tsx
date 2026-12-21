import Notice from '@/components/Notice';
import { can, getOrg, PLANS, withRole } from '@/lib/guard';
import { changeRole, inviteMember, removeMember } from '../actions';

const Roles = ({ value }: { value: string }) => (
  <select name="role" defaultValue={value} aria-label="Role">
    <option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option>
  </select>
);

export default async function Members({ searchParams }: { searchParams: Promise<{ error?: string; invite?: string }> }) {
  const { error, invite } = await searchParams;
  const { org, role, rows } = await withRole('viewer', async ({ db, orgId, role }) => ({
    role,
    org: await getOrg(db, orgId),
    rows: (await db.query<{ id: string; email: string; role: string; pending: boolean }>(
      'SELECT u.id,u.email,m.role,u.password_hash IS NULL AS pending FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY u.email', [orgId])).rows,
  }));
  const admin = can(role, 'admin');
  const { seats } = PLANS[org.plan];
  return (
    <>
      <h1>{org.name} members</h1>
      <Notice error={error} />
      <p>{rows.length} of {seats} seats used</p>
      <div className="seats" aria-hidden>{Array.from({ length: seats }, (_, i) => <i key={i} className={i < rows.length ? 'used' : ''} />)}</div>
      {admin && invite && <p>Send this one-time link to the invitee: <code>/login?token={invite}</code></p>}
      {rows.map((m) => (
        <div key={m.id} className="row">
          <span>{m.email} ({m.role}){m.pending && ', invite pending'}</span>
          {admin && (
            <div className="row">
              <form action={changeRole}><input type="hidden" name="userId" value={m.id} /><Roles key={m.role} value={m.role} /><button>Save role</button></form>
              <form action={removeMember}><input type="hidden" name="userId" value={m.id} /><button>Remove</button></form>
            </div>
          )}
        </div>
      ))}
      {admin && (
        <><h2>Invite a member</h2>
          <form action={inviteMember}><input name="email" type="email" placeholder="Email" aria-label="Email" required /><Roles value="member" /><button>Invite</button></form></>
      )}
    </>
  );
}
