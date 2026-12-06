BEGIN;

CREATE TYPE order_lifecycle_status AS ENUM ('PENDING', 'CONFIRMED', 'PROCESSING', 'COMPLETED', 'CANCELLED', 'REFUNDED');
CREATE TYPE order_fulfillment_status AS ENUM ('UNFULFILLED', 'PREPARING', 'PACKED', 'SHIPPED', 'DELIVERED', 'DELIVERY_FAILED', 'RETURN_TO_WAREHOUSE_PENDING', 'RETURNED_TO_WAREHOUSE');

ALTER TABLE orders
  ADD COLUMN lifecycle_status order_lifecycle_status NOT NULL DEFAULT 'PENDING',
  ADD COLUMN fulfillment_status order_fulfillment_status NOT NULL DEFAULT 'UNFULFILLED';
ALTER TABLE order_items ADD COLUMN image_url TEXT;

-- Preserve the legacy order_status field and its history for existing clients.
-- New admin workflows write canonical lifecycle and fulfillment states here.
UPDATE orders SET
  lifecycle_status = CASE
    WHEN order_status = 'CANCELLED' THEN 'CANCELLED'::order_lifecycle_status
    WHEN order_status = 'REFUNDED' THEN 'REFUNDED'::order_lifecycle_status
    WHEN order_status IN ('SHIPPED', 'DELIVERED') THEN 'PROCESSING'::order_lifecycle_status
    WHEN order_status = 'CONFIRMED' THEN 'CONFIRMED'::order_lifecycle_status
    WHEN order_status = 'PROCESSING' THEN 'PROCESSING'::order_lifecycle_status
    ELSE 'PENDING'::order_lifecycle_status
  END,
  fulfillment_status = CASE
    WHEN order_status = 'SHIPPED' THEN 'SHIPPED'::order_fulfillment_status
    WHEN order_status = 'DELIVERED' THEN 'DELIVERED'::order_fulfillment_status
    WHEN order_status = 'PROCESSING' THEN 'PREPARING'::order_fulfillment_status
    ELSE 'UNFULFILLED'::order_fulfillment_status
  END;

CREATE INDEX idx_orders_lifecycle_created ON orders(lifecycle_status, created_at DESC);
CREATE INDEX idx_orders_fulfillment_created ON orders(fulfillment_status, created_at DESC);

ALTER TABLE order_status_history
  ADD COLUMN action VARCHAR(40),
  ADD COLUMN from_lifecycle_status order_lifecycle_status,
  ADD COLUMN to_lifecycle_status order_lifecycle_status,
  ADD COLUMN from_fulfillment_status order_fulfillment_status,
  ADD COLUMN to_fulfillment_status order_fulfillment_status;

CREATE TABLE order_action_idempotency (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key VARCHAR(100) NOT NULL,
  action VARCHAR(40) NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  response JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (actor_user_id, idempotency_key)
);
CREATE INDEX idx_order_action_idempotency_order ON order_action_idempotency(order_id, created_at DESC);

CREATE TABLE order_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 1 AND 5000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_order_notes_order_created ON order_notes(order_id, created_at DESC);

CREATE TABLE order_refund_obligations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SETTLED', 'VOIDED')),
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payment_id)
);
CREATE INDEX idx_order_refund_obligations_order ON order_refund_obligations(order_id, created_at DESC);

COMMIT;
