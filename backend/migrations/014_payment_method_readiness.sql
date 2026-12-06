BEGIN;
-- Bank details are not configured in this repository. Keep transfers disabled
-- until an administrator supplies genuine customer-facing instructions.
UPDATE payment_methods SET status='INACTIVE', customer_instructions=NULL, updated_at=NOW()
WHERE code='BANK_TRANSFER';

-- Preserve the legacy indication that the original funds were collected, while
-- not creating a refund transaction or claiming independently verified refund evidence.
UPDATE payments SET transaction_status='SUCCEEDED'
WHERE status='REFUNDED' AND transaction_status='PENDING';
COMMIT;
