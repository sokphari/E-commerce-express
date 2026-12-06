BEGIN;

-- Scope transfer references to the destination that received them. Historical
-- records stay grouped under "legacy" unless a corresponding attempt already
-- carries a destination account key.
ALTER TABLE payments
  ADD COLUMN external_reference_scope VARCHAR(180) NOT NULL DEFAULT 'legacy';

UPDATE payments p SET external_reference_scope = (
  SELECT a.merchant_account_key FROM payment_attempts a
  WHERE a.payment_id=p.id ORDER BY a.attempt_number DESC LIMIT 1
)
WHERE p.external_reference IS NOT NULL
  AND EXISTS(SELECT 1 FROM payment_attempts a WHERE a.payment_id=p.id);

DROP INDEX IF EXISTS uq_payments_external_reference_method;
CREATE UNIQUE INDEX uq_payments_external_reference_scope
  ON payments(payment_method,external_reference_scope,LOWER(external_reference))
  WHERE external_reference IS NOT NULL;

ALTER TABLE payment_verifications
  ADD COLUMN merchant_account_key VARCHAR(180) NOT NULL DEFAULT 'legacy';

UPDATE payment_verifications v SET merchant_account_key=a.merchant_account_key
FROM payment_attempts a WHERE a.id=v.attempt_id;

DROP INDEX IF EXISTS uq_payment_verification_active_reference;
CREATE UNIQUE INDEX uq_payment_verification_active_reference
  ON payment_verifications(merchant_account_key,LOWER(submitted_reference))
  WHERE status='PENDING';

COMMIT;
