import Notice from '@/components/Notice';
import { can, getOrg, PLANS, withRole } from '@/lib/guard';
import { upgrade } from '../actions';

export default async function Billing({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { org, role } = await withRole('viewer', async ({ db, orgId, role }) => ({ role, org: await getOrg(db, orgId) }));
  return (
    <>
      <h1>{org.name} billing</h1>
      <Notice error={error} />
      {(['free', 'pro'] as const).map((p) => (
        <div key={p} className="row">
          <span>{p === 'pro' ? 'Pro' : 'Free'}: {PLANS[p].seats} seats, {PLANS[p].projects} projects</span>
          {org.plan === p ? <strong>Current plan</strong>
            : p === 'pro' && can(role, 'admin') && <form action={upgrade}><button>Upgrade to Pro</button></form>}
        </div>
      ))}
      <p>Your plan updates after Razorpay confirms payment. Refresh this page to check.</p>
    </>
  );
}
