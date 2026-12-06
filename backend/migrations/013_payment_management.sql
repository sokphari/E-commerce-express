BEGIN;

-- Preserve legacy payment/order status columns for existing storefront and
-- fulfillment consumers. The normalized transaction state is additive.
ALTER TABLE payments
  ADD COLUMN currency CHAR(3) NOT NULL DEFAULT 'USD',
  ADD COLUMN payment_reference VARCHAR(40),
  ADD COLUMN transaction_status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (transaction_status IN ('PENDING','VERIFYING','SUCCEEDED','FAILED','CANCELLED','EXPIRED')),
  ADD COLUMN verification_status VARCHAR(20) NOT NULL DEFAULT 'NOT_REQUIRED'
    CHECK (verification_status IN ('NOT_REQUIRED','PENDING','APPROVED','REJECTED','MORE_INFO_REQUIRED')),
  ADD COLUMN external_reference VARCHAR(150),
  ADD COLUMN failure_reason TEXT,
  ADD COLUMN verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN verified_at TIMESTAMPTZ;

UPDATE payments SET
  payment_reference = 'PAY-' || UPPER(LEFT(REPLACE(id::text, '-', ''), 12)),
  transaction_status = CASE status
    WHEN 'PAID' THEN 'SUCCEEDED'
    WHEN 'FAILED' THEN 'FAILED'
    WHEN 'CANCELLED' THEN 'CANCELLED'
    ELSE 'PENDING'
  END,
  verification_status = CASE WHEN status = 'PAID' THEN 'APPROVED' ELSE 'NOT_REQUIRED' END,
  verified_at = CASE WHEN status = 'PAID' THEN paid_at ELSE NULL END;

ALTER TABLE payments ALTER COLUMN payment_reference SET NOT NULL;
CREATE UNIQUE INDEX uq_payments_payment_reference ON payments(payment_reference);
CREATE UNIQUE INDEX uq_payments_external_reference_method ON payments(payment_method, external_reference)
  WHERE external_reference IS NOT NULL;
CREATE INDEX idx_payments_status_created ON payments(transaction_status, created_at DESC);
CREATE INDEX idx_payments_currency_method_status ON payments(currency, payment_method, transaction_status);

ALTER TABLE cod_collections ADD COLUMN payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT;
UPDATE cod_collections c SET payment_id = p.id
FROM payments p WHERE p.order_id = c.order_id AND p.payment_method = 'CASH_ON_DELIVERY';
CREATE UNIQUE INDEX uq_cod_collections_payment ON cod_collections(payment_id) WHERE payment_id IS NOT NULL;

CREATE TABLE payment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  method_code VARCHAR(80) NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING','VERIFYING','SUCCEEDED','FAILED','CANCELLED','EXPIRED')),
  requested_amount NUMERIC(12,2) NOT NULL CHECK (requested_amount >= 0),
  currency CHAR(3) NOT NULL,
  external_reference VARCHAR(150),
  failure_reason TEXT,
  idempotency_key UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  UNIQUE(payment_id, attempt_number),
  UNIQUE(payment_id, idempotency_key)
);
CREATE INDEX idx_payment_attempts_payment_created ON payment_attempts(payment_id, created_at DESC);

CREATE TABLE payment_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  attempt_id UUID REFERENCES payment_attempts(id) ON DELETE RESTRICT,
  submitted_reference VARCHAR(150) NOT NULL,
  submitted_amount NUMERIC(12,2) NOT NULL CHECK (submitted_amount >= 0),
  currency CHAR(3) NOT NULL,
  evidence_reference TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED','MORE_INFO_REQUIRED')),
  discrepancy_note TEXT,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_payment_verification_reference ON payment_verifications(submitted_reference);
CREATE UNIQUE INDEX uq_payment_verification_pending ON payment_verifications(payment_id) WHERE status='PENDING';
CREATE INDEX idx_payment_verifications_status_created ON payment_verifications(status, created_at DESC);

CREATE TABLE payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  event_type VARCHAR(48) NOT NULL,
  from_status VARCHAR(24),
  to_status VARCHAR(24),
  amount NUMERIC(12,2) CHECK (amount IS NULL OR amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  transaction_reference VARCHAR(150),
  idempotency_key UUID,
  correlation_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_payment_events_payment_created ON payment_events(payment_id, created_at, id);

CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_reference VARCHAR(40) NOT NULL UNIQUE,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL,
  reason_code VARCHAR(40) NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 1000),
  status VARCHAR(16) NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('REQUESTED','APPROVED','PROCESSING','SUCCEEDED','FAILED','REJECTED','CANCELLED')),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  processed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  external_reference VARCHAR(150),
  evidence_reference TEXT,
  idempotency_key UUID NOT NULL UNIQUE,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX uq_refunds_external_reference ON refunds(external_reference) WHERE external_reference IS NOT NULL;
CREATE INDEX idx_refunds_payment_status ON refunds(payment_id, status, created_at);
CREATE INDEX idx_refunds_order_created ON refunds(order_id, created_at DESC);

CREATE TABLE refund_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_id UUID NOT NULL REFERENCES refunds(id) ON DELETE RESTRICT,
  action VARCHAR(24) NOT NULL,
  from_status VARCHAR(16),
  to_status VARCHAR(16) NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  external_reference VARCHAR(150),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_refund_events_refund_created ON refund_events(refund_id, created_at, id);

CREATE TABLE payment_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(80) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL,
  description TEXT,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  customer_instructions TEXT,
  is_supported BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(12) NOT NULL DEFAULT 'INACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO payment_methods(code,display_name,description,currency,customer_instructions,is_supported,status,display_order)
VALUES
 ('CASH_ON_DELIVERY','Cash on delivery','Pay the delivery staff when the order arrives.','USD',NULL,TRUE,'ACTIVE',10),
 ('BANK_TRANSFER','Bank transfer','Transfer the exact order total and submit the bank transaction reference for manual verification.','USD','Bank account details will be provided by the store.',TRUE,'ACTIVE',20),
 ('MOCK_CARD','Card (unavailable)','Not available until a real payment provider is integrated.','USD',NULL,FALSE,'INACTIVE',90),
 ('MOCK_QR','QR payment (unavailable)','Not available until a real payment provider is integrated.','USD',NULL,FALSE,'INACTIVE',100)
ON CONFLICT(code) DO NOTHING;

CREATE TABLE payment_reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_reference VARCHAR(48) NOT NULL UNIQUE,
  source_type VARCHAR(24) NOT NULL CHECK (source_type IN ('BANK_TRANSFER','CASH','COD_COLLECTION','COD_SETTLEMENT','REFUND')),
  account_label VARCHAR(120) NOT NULL,
  currency CHAR(3) NOT NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','COMPLETED','DISPUTED')),
  expected_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  actual_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  matched_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  completed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CHECK (period_to >= period_from)
);
CREATE INDEX idx_payment_reconciliations_status_created ON payment_reconciliations(status, created_at DESC);

CREATE TABLE payment_reconciliation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_id UUID NOT NULL REFERENCES payment_reconciliations(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
  refund_id UUID REFERENCES refunds(id) ON DELETE RESTRICT,
  external_reference VARCHAR(150),
  entry_type VARCHAR(24) NOT NULL CHECK (entry_type IN ('INTERNAL_PAYMENT','EXTERNAL_RECEIPT','INTERNAL_REFUND','EXTERNAL_REFUND','COD_REMITTANCE','ADJUSTMENT')),
  expected_amount NUMERIC(12,2) CHECK (expected_amount IS NULL OR expected_amount >= 0),
  actual_amount NUMERIC(12,2) CHECK (actual_amount IS NULL OR actual_amount >= 0),
  currency CHAR(3) NOT NULL,
  match_status VARCHAR(16) NOT NULL DEFAULT 'UNMATCHED' CHECK (match_status IN ('UNMATCHED','MATCHED','DISCREPANCY','DUPLICATE','RESOLVED')),
  resolution_note TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  CHECK (payment_id IS NOT NULL OR refund_id IS NOT NULL OR external_reference IS NOT NULL)
);
CREATE INDEX idx_reconciliation_items_session ON payment_reconciliation_items(reconciliation_id, created_at);
CREATE UNIQUE INDEX uq_reconciliation_internal_payment ON payment_reconciliation_items(reconciliation_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE UNIQUE INDEX uq_reconciliation_internal_refund ON payment_reconciliation_items(reconciliation_id, refund_id) WHERE refund_id IS NOT NULL;

CREATE TABLE payment_idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  operation VARCHAR(48) NOT NULL,
  idempotency_key UUID NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  result_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(actor_user_id, operation, idempotency_key)
);

CREATE FUNCTION prevent_financial_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Financial audit history is append-only';
END;
$$;
CREATE TRIGGER payment_events_append_only BEFORE UPDATE OR DELETE ON payment_events
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_audit_mutation();
CREATE TRIGGER refund_events_append_only BEFORE UPDATE OR DELETE ON refund_events
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_audit_mutation();

COMMIT;
