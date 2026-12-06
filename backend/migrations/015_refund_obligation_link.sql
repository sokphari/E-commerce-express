BEGIN;
ALTER TABLE refunds ADD COLUMN order_refund_obligation_id UUID UNIQUE
  REFERENCES order_refund_obligations(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX uq_reconciliation_external_reference
  ON payment_reconciliation_items(reconciliation_id,external_reference)
  WHERE external_reference IS NOT NULL;
COMMIT;
