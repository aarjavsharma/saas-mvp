# Multi-tenant workspace MVP

Needs Node 24+, PostgreSQL 15+ and `psql`.

```bash
docker run -d --name saas-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=saas -p 5432:5432 postgres:17
cp .env.example .env      # add Razorpay test keys and a test plan ID
npm install && npm run db:migrate && npm run db:seed && npm run dev
```

Logins (password `password123`): `admin@acme.test`, `member@acme.test`, `viewer@acme.test`, `owner@globex.test`.

Razorpay: create a Plan in the test dashboard, and point a webhook (via a public tunnel) at `/api/webhooks/razorpay`
with your webhook secret and the `subscription.*` events.

## Verification

### SQL (run `set -a; . ./.env; set +a` first)
```bash
# No context: expect 0
psql $DATABASE_URL -c "select count(*) from projects"
# Acme context: expect only "Acme website"
psql $DATABASE_URL -c "begin; select set_config('app.current_org_id','11111111-1111-1111-1111-111111111111',true); select name from projects; commit"
# Cross-tenant insert: expect an RLS violation
psql $DATABASE_URL -c "insert into projects(org_id,name) values ('22222222-2222-2222-2222-222222222222','x')"
# Append-only: each must fail with "audit_logs is append-only"
psql $ADMIN_DATABASE_URL -c "truncate audit_logs"
psql $ADMIN_DATABASE_URL -c "delete from audit_logs"   # needs at least one row
```

### Webhook signature and idempotency
```bash
psql $ADMIN_DATABASE_URL -c "update organizations set razorpay_subscription_id='sub_test_acme' where name='Acme'"
BODY='{"event":"subscription.activated","created_at":1,"payload":{"subscription":{"entity":{"id":"sub_test_acme","status":"active","notes":{"org_id":"11111111-1111-1111-1111-111111111111"}}}}}}'
SIG=$(printf %s "$BODY" | openssl dgst -sha256 -hmac "$RAZORPAY_WEBHOOK_SECRET" | awk '{print $NF}')
curl -i localhost:3000/api/webhooks/razorpay -H "x-razorpay-signature: $SIG" -d "$BODY"   # processed
curl -i localhost:3000/api/webhooks/razorpay -H "x-razorpay-signature: $SIG" -d "$BODY"   # duplicate
curl -i localhost:3000/api/webhooks/razorpay -H "x-razorpay-signature: bad" -d "$BODY"    # 400
# Reset before trying real checkout
psql $ADMIN_DATABASE_URL -c "update organizations set razorpay_subscription_id=null, plan='free', billing_event_at=null where name='Acme'"
```

### RBAC and seat limits (before the webhook test, or after its reset)
1. Acme admin on Free with 3 members: an invite fails with "Seat limit reached".
2. Remove the viewer, then invite from two tabs at once with different emails: only one succeeds.
3. Viewer: sees projects and members with no edit controls; audit log is refused.
4. Member: creates and renames projects; cannot delete, invite or upgrade.
5. Admin demoting or removing themselves as the only admin is refused.
6. The fourth project on Free is refused.
7. Admin of Acme, viewer in Globex: after switching to Globex, edit controls disappear.
8. Role changes, removals and project deletions appear in the audit log.

## Before production
The inviting admin sees the invite link. Email it to the invitee instead, or an admin could claim that account.
Not included: signup and workspace creation, password reset, login rate limiting, in-app cancellation, automated tests.
