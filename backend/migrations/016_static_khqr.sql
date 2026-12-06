BEGIN;

-- Static KHQR is an administrator-configured merchant image. No QR is
-- generated here and the method stays inactive until complete configuration.
ALTER TABLE payment_methods
  ADD COLUMN merchant_account_name VARCHAR(160),
  ADD COLUMN provider_name VARCHAR(120),
  ADD COLUMN qr_image_key VARCHAR(80),
  ADD COLUMN submission_window_minutes SMALLINT NOT NULL DEFAULT 30 CHECK (submission_window_minutes BETWEEN 5 AND 1440),
  ADD COLUMN verification_window_minutes SMALLINT NOT NULL DEFAULT 120 CHECK (verification_window_minutes BETWEEN 5 AND 10080),
  ADD COLUMN verification_policy VARCHAR(24) NOT NULL DEFAULT 'MANUAL_REVIEW' CHECK (verification_policy='MANUAL_REVIEW');

INSERT INTO payment_methods(code,display_name,description,currency,customer_instructions,is_supported,status,display_order)
VALUES ('KHQR_STATIC','KHQR','Pay by scanning the store’s bank-issued KHQR image.','USD',NULL,TRUE,'INACTIVE',30)
ON CONFLICT(code) DO NOTHING;

ALTER TABLE payment_attempts
  ADD COLUMN destination_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN submission_deadline TIMESTAMPTZ,
  ADD COLUMN verification_deadline TIMESTAMPTZ,
  ADD COLUMN received_amount NUMERIC(12,2) CHECK (received_amount IS NULL OR received_amount > 0),
  ADD COLUMN merchant_account_key VARCHAR(180) NOT NULL DEFAULT 'legacy';
UPDATE payment_attempts SET received_amount=requested_amount WHERE status='SUCCEEDED';
CREATE UNIQUE INDEX uq_payment_attempt_verified_reference
  ON payment_attempts(method_code,merchant_account_key,LOWER(external_reference))
  WHERE status='SUCCEEDED' AND external_reference IS NOT NULL;

ALTER TABLE payment_verifications
  ADD COLUMN submitted_paid_at TIMESTAMPTZ,
  ADD COLUMN customer_notes TEXT,
  ADD COLUMN actual_amount NUMERIC(12,2) CHECK (actual_amount IS NULL OR actual_amount > 0),
  ADD COLUMN actual_currency CHAR(3),
  ADD COLUMN recipient_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN reference_confirmed BOOLEAN NOT NULL DEFAULT FALSE;

DROP INDEX IF EXISTS uq_payment_verification_reference;
-- Rejected evidence is retained for audit but does not reserve a reference forever.
CREATE UNIQUE INDEX uq_payment_verification_active_reference
  ON payment_verifications(LOWER(submitted_reference)) WHERE status='PENDING';

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_verification_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_verification_status_check
  CHECK (verification_status IN ('NOT_REQUIRED','PENDING','APPROVED','REJECTED','MORE_INFO_REQUIRED','PARTIALLY_PAID','OVERPAID','LATE_PAYMENT'));

CREATE TABLE checkout_idempotency (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key UUID NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,idempotency_key)
);

COMMIT;
