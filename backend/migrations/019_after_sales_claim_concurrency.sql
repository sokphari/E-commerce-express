BEGIN;
CREATE UNIQUE INDEX IF NOT EXISTS uq_warranty_claim_one_open
  ON warranty_claims(warranty_id)
  WHERE status NOT IN ('COMPLETED','REJECTED','CANCELLED');
COMMIT;
