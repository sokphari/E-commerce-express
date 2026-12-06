BEGIN;

-- Historical orders already had stock deducted by checkout. The temporary
-- migration default marks every existing order as legacy before new orders
-- begin using reservation accounting.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS inventory_mode VARCHAR(24) NOT NULL DEFAULT 'LEGACY_DEDUCTED';

ALTER TABLE orders ALTER COLUMN inventory_mode SET DEFAULT 'RESERVED';

DO $$ BEGIN
  ALTER TABLE orders ADD CONSTRAINT orders_inventory_mode_check
    CHECK (inventory_mode IN ('LEGACY_DEDUCTED', 'RESERVED'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS unavailable_quantity INTEGER NOT NULL DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE product_variants ADD CONSTRAINT product_variants_unavailable_nonnegative
    CHECK (unavailable_quantity >= 0 AND unavailable_quantity <= stock_quantity);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS inventory_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  reserved_quantity INTEGER NOT NULL CHECK (reserved_quantity > 0),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'CONSUMED', 'RELEASED', 'EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  release_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_inventory_reservations_active_variant
  ON inventory_reservations(product_variant_id, created_at)
  WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_inventory_reservations_order_status
  ON inventory_reservations(order_id, status);
CREATE INDEX IF NOT EXISTS idx_inventory_reservations_expiry
  ON inventory_reservations(expires_at)
  WHERE status = 'ACTIVE' AND expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS inventory_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_reference VARCHAR(120) NOT NULL,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  returned_quantity INTEGER NOT NULL CHECK (returned_quantity > 0),
  product_condition VARCHAR(32) NOT NULL,
  restock_eligible BOOLEAN NOT NULL,
  inventory_destination VARCHAR(16) NOT NULL
    CHECK (inventory_destination IN ('SELLABLE', 'UNAVAILABLE', 'NONE')),
  reason TEXT NOT NULL,
  received_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (return_reference, order_item_id)
);
CREATE INDEX IF NOT EXISTS idx_inventory_returns_order_item
  ON inventory_returns(order_item_id, created_at);

CREATE TABLE IF NOT EXISTS inventory_idempotency_operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  operation_scope VARCHAR(60) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  result_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_user_id, operation_scope, idempotency_key)
);

COMMIT;
