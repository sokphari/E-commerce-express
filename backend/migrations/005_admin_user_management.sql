BEGIN;

ALTER TABLE users
  ADD COLUMN deleted_at TIMESTAMPTZ,
  ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0 CHECK (auth_version >= 0);

CREATE UNIQUE INDEX idx_users_email_case_insensitive ON users (LOWER(email));
CREATE INDEX idx_users_admin_listing ON users (created_at DESC, id) WHERE deleted_at IS NULL;

CREATE TABLE admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_admin_audit_logs_target_created
  ON admin_audit_logs (target_user_id, created_at DESC);

COMMIT;
