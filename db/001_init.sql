BEGIN;
-- Change this password outside local development.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN PASSWORD 'app_password' NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

-- Global identity tables (needed before a tenant is known; no RLS)
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text,
  invite_token_hash text UNIQUE
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro')),
  razorpay_subscription_id text UNIQUE,
  billing_event_at timestamptz
);
CREATE TABLE memberships (
  org_id uuid NOT NULL REFERENCES organizations,
  user_id uuid NOT NULL REFERENCES users,
  role text NOT NULL CHECK (role IN ('admin','member','viewer')),
  PRIMARY KEY (org_id, user_id)
);
CREATE INDEX ON memberships (user_id);
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON projects (org_id);
CREATE TABLE webhook_events (
  id text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations,
  type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations,
  actor_id uuid,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_logs (org_id, id DESC);

CREATE FUNCTION tenant_org() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.current_org_id', true), '')::uuid $$;
CREATE FUNCTION tenant_user() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.current_user_id', true), '')::uuid $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['organizations','memberships','projects','webhook_events','audit_logs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

CREATE POLICY org_read ON organizations FOR SELECT USING (
  id = tenant_org() OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = organizations.id AND m.user_id = tenant_user()));
CREATE POLICY org_write ON organizations FOR UPDATE USING (id = tenant_org()) WITH CHECK (id = tenant_org());
CREATE POLICY member_own ON memberships FOR SELECT USING (user_id = tenant_user());
CREATE POLICY member_tenant ON memberships USING (org_id = tenant_org()) WITH CHECK (org_id = tenant_org());
CREATE POLICY project_tenant ON projects USING (org_id = tenant_org()) WITH CHECK (org_id = tenant_org());
CREATE POLICY webhook_tenant ON webhook_events USING (org_id = tenant_org()) WITH CHECK (org_id = tenant_org());
CREATE POLICY audit_read ON audit_logs FOR SELECT USING (org_id = tenant_org());
CREATE POLICY audit_add ON audit_logs FOR INSERT WITH CHECK (org_id = tenant_org());

CREATE FUNCTION audit_immutable() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;
CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_immutable();
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_immutable();

GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE ON users TO app_user;
GRANT SELECT, INSERT, DELETE ON sessions TO app_user;
GRANT SELECT, UPDATE ON organizations TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON memberships, projects TO app_user;
GRANT SELECT, INSERT ON webhook_events, audit_logs TO app_user;
COMMIT;
