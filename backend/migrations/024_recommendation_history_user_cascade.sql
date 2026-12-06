BEGIN;

ALTER TABLE customer_product_interactions
  DROP CONSTRAINT IF EXISTS customer_product_interactions_user_id_fkey;

ALTER TABLE customer_product_interactions
  ADD CONSTRAINT customer_product_interactions_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

COMMIT;
