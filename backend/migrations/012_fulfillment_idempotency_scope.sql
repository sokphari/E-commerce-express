BEGIN;
ALTER TABLE fulfillment_idempotency ALTER COLUMN operation TYPE VARCHAR(100);
ALTER TABLE cod_collections DROP CONSTRAINT cod_collections_status_check;
ALTER TABLE cod_collections ADD CONSTRAINT cod_collections_status_check
  CHECK (status IN ('NOT_COLLECTED','COLLECTED','DISPUTED','CANCELLED'));
COMMIT;
