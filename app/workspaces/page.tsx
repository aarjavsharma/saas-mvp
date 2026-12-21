import { cookies } from 'next/headers';
import { requireUser } from '@/lib/auth';
import { withTenantContext } from '@/lib/db';
import { switchOrg } from '../actions';

export default async function Workspaces() {
  const user = await requireUser();
  const current = (await cookies()).get('org')?.value;
  const { rows } = await withTenantContext(null, user.id, (db) =>
    db.query<{ id: string; name: string; role: string }>(
      'SELECT o.id,o.name,m.role FROM memberships m JOIN organizations o ON o.id=m.org_id WHERE m.user_id=$1 ORDER BY o.name', [user.id]));
  return (
    <>
      <h1>Your workspaces</h1>
      <p>Signed in as {user.email}</p>
      {!rows.length && <p>You are not in a workspace yet. Ask an admin to invite you.</p>}
      {rows.map((o) => (
        <form key={o.id} action={switchOrg} className="row">
          <span>{o.name} ({o.role}){o.id === current && ', current'}</span>
          <button name="orgId" value={o.id}>Open</button>
        </form>
      ))}
    </>
  );
}
