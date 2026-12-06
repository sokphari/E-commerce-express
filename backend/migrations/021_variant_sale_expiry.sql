BEGIN;

ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS sale_price_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_product_variants_active_product_price
  ON product_variants(product_id, status, price)
  INCLUDE (sale_price, sale_price_expires_at, stock_quantity, unavailable_quantity);

CREATE INDEX IF NOT EXISTS idx_products_active_category_brand
  ON products(category_id, brand_id)
  WHERE status = 'ACTIVE' AND deleted_at IS NULL;

COMMIT;
