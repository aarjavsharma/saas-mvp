import { sha256 } from '@/lib/auth';
import { audit, withTenantContext } from '@/lib/db';
import { verifyWebhook } from '@/lib/razorpay';

type Event = {
  event: string;
  created_at: number;
  payload: { subscription?: { entity: { id: string; status: string; notes?: { org_id?: string } } } };
};
const SYSTEM = '00000000-0000-0000-0000-000000000000';
const DOWNGRADE = ['halted', 'cancelled', 'completed', 'expired', 'paused'];

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyWebhook(raw, req.headers.get('x-razorpay-signature'))) return Response.json({ error: 'bad signature' }, { status: 400 });

  const event = JSON.parse(raw) as Event;
  const sub = event.payload.subscription?.entity;
  const orgId = sub?.notes?.org_id;
  if (!sub || !orgId || !/^[0-9a-f-]{36}$/.test(orgId)) return Response.json({ status: 'ignored' });

  // Hash of the signed body: unlike the unsigned event-id header, it cannot be altered on replay.
  const eventId = sha256(raw);
  const plan = sub.status === 'active' ? 'pro' : DOWNGRADE.includes(sub.status) ? 'free' : null;

  // Errors roll back the idempotency row too, so Razorpay's retry is processed.
  const status = await withTenantContext(orgId, SYSTEM, async (db) => {
    const org = await db.query('SELECT 1 FROM organizations WHERE id=$1 AND razorpay_subscription_id=$2 FOR UPDATE', [orgId, sub.id]);
    if (!org.rowCount) return 'ignored';
    const fresh = await db.query('INSERT INTO webhook_events (id,org_id,type) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [eventId, orgId, event.event]);
    if (!fresh.rowCount) return 'duplicate';
    const applied = await db.query(
      `UPDATE organizations SET plan=COALESCE($2,plan), billing_event_at=to_timestamp($3)
       WHERE id=$1 AND (billing_event_at IS NULL OR billing_event_at <= to_timestamp($3))`,
      [orgId, plan, event.created_at]);
    await audit(db, orgId, null, 'billing.webhook', { type: event.event, status: sub.status, stale: !applied.rowCount });
    return 'processed';
  });
  return Response.json({ status });
}
