import { can, withRole } from '@/lib/guard';

export default async function Audit() {
  const rows = await withRole('viewer', async ({ db, role }) => !can(role, 'admin') ? null :
    (await db.query<{ id: string; action: string; details: object; created_at: Date; actor: string | null }>(
      'SELECT a.id,a.action,a.details,a.created_at,u.email AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 100')).rows);
  if (!rows) return <p>Only admins can view the audit log.</p>;
  return (
    <>
      <h1>Audit log</h1>
      {!rows.length && <p>No entries yet.</p>}
      {rows.map((r) => (
        <div key={r.id} className="row">
          <span>{r.created_at.toISOString()} {r.actor ?? 'system'}: {r.action}</span>
          <code>{JSON.stringify(r.details)}</code>
        </div>
      ))}
    </>
  );
}
