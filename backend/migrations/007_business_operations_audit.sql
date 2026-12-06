ALTER TYPE inventory_movement_type ADD VALUE IF NOT EXISTS 'STOCK_OUT';
ALTER TYPE inventory_movement_type ADD VALUE IF NOT EXISTS 'DAMAGED';
ALTER TYPE payment_status ADD VALUE IF NOT EXISTS 'CANCELLED';

ALTER TABLE inventory_movements
  ADD COLUMN IF NOT EXISTS quantity_before INTEGER,
  ADD COLUMN IF NOT EXISTS quantity_after INTEGER,
  ADD COLUMN IF NOT EXISTS external_reference VARCHAR(150);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS shipping_carrier VARCHAR(100),
  ADD COLUMN IF NOT EXISTS tracking_number VARCHAR(150),
  ADD COLUMN IF NOT EXISTS internal_notes TEXT;

CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  from_status order_status,
  to_status order_status NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_status_history_order_created
  ON order_status_history(order_id, created_at DESC);

INSERT INTO order_status_history (order_id, from_status, to_status, reason)
SELECT o.id, NULL, o.order_status, 'Initial order state (migration backfill)'
FROM orders o
WHERE NOT EXISTS (SELECT 1 FROM order_status_history h WHERE h.order_id = o.id);

CREATE TABLE IF NOT EXISTS payment_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  from_status payment_status,
  to_status payment_status NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  reference VARCHAR(150),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_audit_payment_created
  ON payment_audit_logs(payment_id, created_at DESC);
