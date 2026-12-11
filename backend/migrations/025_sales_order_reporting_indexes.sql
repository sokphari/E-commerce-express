BEGIN;

CREATE INDEX IF NOT EXISTS idx_orders_status_created_at
  ON orders(order_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_product_order
  ON order_items(product_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_variant_order
  ON order_items(product_variant_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_status_history_delivered_order
  ON order_status_history(order_id, created_at)
  WHERE to_status = 'DELIVERED';
CREATE INDEX IF NOT EXISTS idx_order_status_history_cancelled_created
  ON order_status_history(created_at DESC, order_id)
  WHERE action = 'cancel' AND to_status = 'CANCELLED';
CREATE INDEX IF NOT EXISTS idx_refunds_processed_success
  ON refunds(processed_at, return_item_id)
  WHERE status = 'SUCCEEDED' AND currency = 'USD';

COMMIT;
