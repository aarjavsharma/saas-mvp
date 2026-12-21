import Notice from '@/components/Notice';
import { can, getOrg, PLANS, withRole } from '@/lib/guard';
import { createProject, deleteProject, renameProject } from '../actions';

export default async function Projects({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { org, role, rows } = await withRole('viewer', async ({ db, orgId, role }) => ({
    role,
    org: await getOrg(db, orgId),
    rows: (await db.query<{ id: string; name: string }>('SELECT id,name FROM projects ORDER BY created_at')).rows, // RLS scopes this
  }));
  const limit = PLANS[org.plan].projects;
  return (
    <>
      <h1>{org.name} projects</h1>
      <Notice error={error} />
      <p>{rows.length} of {limit} projects on the {org.plan} plan</p>
      {!rows.length && <p>No projects yet.</p>}
      {rows.map((p) => (
        <div key={p.id} className="row">
          {can(role, 'member')
            ? <form action={renameProject}><input type="hidden" name="id" value={p.id} /><input key={p.name} name="name" defaultValue={p.name} aria-label="Project name" maxLength={100} required /><button>Rename</button></form>
            : <span>{p.name}</span>}
          {can(role, 'admin') && <form action={deleteProject}><input type="hidden" name="id" value={p.id} /><button>Delete</button></form>}
        </div>
      ))}
      {can(role, 'member') && (rows.length < limit
        ? <form action={createProject}><input name="name" placeholder="Project name" aria-label="Project name" maxLength={100} required /><button>Create project</button></form>
        : <p>Project limit reached.</p>)}
    </>
  );
}
