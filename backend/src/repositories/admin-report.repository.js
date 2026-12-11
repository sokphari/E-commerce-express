const pool = require("../config/database");

function bounds(from, to) {
  const values = [];
  const where = [];
  if (from) { values.push(from); where.push(`created_at >= ($${values.length}::date::timestamp AT TIME ZONE 'Asia/Phnom_Penh')`); }
  if (to) { values.push(to); where.push(`created_at < (($${values.length}::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'Asia/Phnom_Penh')`); }
  return { values, where: where.length ? `AND ${where.join(" AND ")}` : "" };
}

async function getDashboard({ from, to }) {
  const orderBounds = bounds(from, to);
  const paymentBounds = bounds(from, to);
  const movementBounds = bounds(from, to);
  const [sales, payments, daily, categories, topProducts, inventory, movements, customers, paymentMethods, orderStatuses, operations, fulfillment, afterSales, reviews, cod] = await Promise.all([
    pool.query(`SELECT COUNT(*) FILTER (WHERE order_status <> 'CANCELLED')::int AS orders,
      COALESCE(SUM(subtotal) FILTER (WHERE order_status <> 'CANCELLED'),0)::numeric(14,2) AS gross_sales,
      COALESCE(SUM(discount_amount) FILTER (WHERE order_status <> 'CANCELLED'),0)::numeric(14,2) AS discounts,
      COUNT(*) FILTER (WHERE order_status='DELIVERED')::int AS delivered_orders,
      COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders unit_order ON unit_order.id=oi.order_id WHERE unit_order.order_status <> 'CANCELLED' ${orderBounds.where.replaceAll('created_at','unit_order.created_at')}),0)::bigint AS units_sold,
      CASE WHEN COUNT(*) FILTER (WHERE order_status='DELIVERED')=0 THEN NULL ELSE (SUM(total_amount) FILTER (WHERE order_status='DELIVERED') / COUNT(*) FILTER (WHERE order_status='DELIVERED'))::numeric(14,2) END AS average_delivered_order_value,
      COALESCE(SUM(total_amount) FILTER (WHERE order_status='DELIVERED'),0)::numeric(14,2) AS delivered_sales,
      COALESCE(SUM(total_amount) FILTER (WHERE order_status='DELIVERED'),0)::numeric(14,2) AS delivered_order_value
      FROM orders WHERE TRUE ${orderBounds.where}`, orderBounds.values),
    pool.query(`SELECT COUNT(*) FILTER (WHERE transaction_status='SUCCEEDED' ${paymentBounds.where.replaceAll('created_at','paid_at')})::int AS paid_count,
      COUNT(*) FILTER (WHERE transaction_status IN ('PENDING','VERIFYING') ${paymentBounds.where})::int AS pending_count,
      COUNT(*) FILTER (WHERE transaction_status='FAILED' ${paymentBounds.where})::int AS failed_count,
      COUNT(*) FILTER (WHERE transaction_status='CANCELLED' ${paymentBounds.where})::int AS cancelled_count,
      (SELECT COUNT(*)::int FROM refunds r WHERE r.status='SUCCEEDED' AND r.currency='USD' ${paymentBounds.where.replaceAll('created_at','r.processed_at')}) AS refunded_count,
      COALESCE(SUM(amount) FILTER (WHERE transaction_status='SUCCEEDED' ${paymentBounds.where.replaceAll('created_at','paid_at')}),0)::numeric(14,2) AS paid_amount,
      COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.status='SUCCEEDED' AND r.currency='USD' ${paymentBounds.where.replaceAll('created_at','r.processed_at')}),0)::numeric(14,2) AS refunded_amount,
      (COALESCE(SUM(amount) FILTER (WHERE transaction_status='SUCCEEDED' ${paymentBounds.where.replaceAll('created_at','paid_at')}),0) - COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.status='SUCCEEDED' AND r.currency='USD' ${paymentBounds.where.replaceAll('created_at','r.processed_at')}),0))::numeric(14,2) AS net_collected,
      COALESCE(SUM(amount) FILTER (WHERE transaction_status IN ('PENDING','VERIFYING') ${paymentBounds.where}),0)::numeric(14,2) AS pending_amount,
      COALESCE(SUM(amount) FILTER (WHERE transaction_status='FAILED' ${paymentBounds.where}),0)::numeric(14,2) AS failed_amount
      FROM payments WHERE currency='USD'`, paymentBounds.values),
    pool.query(`SELECT TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'Asia/Phnom_Penh'),'YYYY-MM-DD') AS day,
      COALESCE(SUM(total_amount) FILTER (WHERE order_status <> 'CANCELLED'),0)::numeric(14,2) AS sales,
      COUNT(*) FILTER (WHERE order_status <> 'CANCELLED')::int AS orders
      FROM orders WHERE order_status <> 'CANCELLED' ${orderBounds.where} GROUP BY 1 ORDER BY 1`, orderBounds.values),
    pool.query(`SELECT c.name, COALESCE(SUM(oi.line_total),0)::numeric(14,2) AS sales, COALESCE(SUM(oi.quantity),0)::int AS units
      FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id LEFT JOIN categories c ON c.id=p.category_id
      WHERE o.order_status <> 'CANCELLED' ${orderBounds.where.replaceAll("created_at", "o.created_at")}
      GROUP BY c.id,c.name ORDER BY sales DESC LIMIT 12`, orderBounds.values),
    pool.query(`SELECT oi.product_name, oi.sku, SUM(oi.quantity)::int AS units_sold, SUM(oi.line_total)::numeric(14,2) AS revenue
      FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE o.order_status <> 'CANCELLED' ${orderBounds.where.replaceAll("created_at", "o.created_at")}
      GROUP BY oi.product_name,oi.sku ORDER BY units_sold DESC,revenue DESC LIMIT 10`, orderBounds.values),
    pool.query(`SELECT COUNT(DISTINCT p.id)::int AS products, COUNT(v.id)::int AS variants,
      COALESCE(SUM(v.stock_quantity),0)::int AS units,
      COALESCE(SUM(COALESCE(res.reserved,0)),0)::int AS reserved_units,
      COALESCE(SUM(v.unavailable_quantity),0)::int AS unavailable_units,
      COALESCE(SUM(GREATEST(v.stock_quantity-v.unavailable_quantity-COALESCE(res.reserved,0),0)),0)::int AS available_units,
      COUNT(v.id) FILTER (WHERE v.status='ACTIVE' AND GREATEST(v.stock_quantity-v.unavailable_quantity-COALESCE(res.reserved,0),0)=0)::int AS out_of_stock,
      COUNT(v.id) FILTER (WHERE v.status='ACTIVE' AND GREATEST(v.stock_quantity-v.unavailable_quantity-COALESCE(res.reserved,0),0)>0 AND GREATEST(v.stock_quantity-v.unavailable_quantity-COALESCE(res.reserved,0),0)<=v.low_stock_threshold)::int AS low_stock
      FROM products p LEFT JOIN product_variants v ON v.product_id=p.id
      LEFT JOIN (SELECT product_variant_id,SUM(reserved_quantity)::int AS reserved FROM inventory_reservations WHERE status='ACTIVE' GROUP BY product_variant_id) res ON res.product_variant_id=v.id
      WHERE p.deleted_at IS NULL`),
    pool.query(`SELECT type, SUM(quantity)::bigint AS quantity, COUNT(*)::int AS movements
      FROM inventory_movements WHERE TRUE ${movementBounds.where} GROUP BY type ORDER BY movements DESC`, movementBounds.values),
    pool.query(`SELECT COUNT(*)::int AS total_customers,
      COUNT(*) FILTER (WHERE TRUE ${orderBounds.where})::int AS new_customers,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM orders o WHERE o.user_id=users.id AND o.order_status='DELIVERED' ${orderBounds.where.replaceAll('created_at','o.created_at')}))::int AS customers_with_delivered_orders
      FROM users WHERE role='CUSTOMER' AND deleted_at IS NULL`, orderBounds.values),
    pool.query(`SELECT payment_method,COUNT(*)::int AS transactions,COALESCE(SUM(amount) FILTER (WHERE transaction_status='SUCCEEDED'),0)::numeric(14,2) AS collected
      FROM payments WHERE currency='USD' ${paymentBounds.where} GROUP BY payment_method ORDER BY collected DESC`, paymentBounds.values),
    pool.query(`SELECT order_status,COUNT(*)::int AS orders FROM orders WHERE TRUE ${orderBounds.where} GROUP BY order_status ORDER BY orders DESC`, orderBounds.values),
    pool.query(`SELECT (SELECT COUNT(*)::int FROM orders WHERE order_status='PENDING') AS awaiting_confirmation,
      (SELECT COUNT(*)::int FROM payments WHERE transaction_status='VERIFYING') AS payments_awaiting_verification,
      (SELECT COUNT(*)::int FROM product_variants WHERE stock_quantity=0 AND status='ACTIVE') AS out_of_stock_variants,
      (SELECT COUNT(*)::int FROM product_variants WHERE stock_quantity>0 AND stock_quantity<=low_stock_threshold AND status='ACTIVE') AS low_stock_variants`),
    pool.query(`SELECT COUNT(*)::int AS shipments,COUNT(*) FILTER (WHERE status IN ('PENDING','PREPARING','PACKED','ASSIGNED'))::int AS awaiting_dispatch,
      COUNT(*) FILTER (WHERE status IN ('SHIPPED','OUT_FOR_DELIVERY'))::int AS in_transit,
      COUNT(*) FILTER (WHERE status='DELIVERED')::int AS delivered,
      COUNT(*) FILTER (WHERE status='DELIVERY_FAILED')::int AS failed_shipments,
      COUNT(*) FILTER (WHERE status='RETURNED_TO_WAREHOUSE')::int AS returned_to_warehouse,
      AVG(EXTRACT(EPOCH FROM (delivered_at-dispatched_at))/3600) FILTER (WHERE status='DELIVERED' AND dispatched_at IS NOT NULL AND delivered_at IS NOT NULL)::numeric(10,2) AS avg_delivery_hours
      FROM shipments WHERE TRUE ${orderBounds.where}`, orderBounds.values),
    pool.query(`SELECT COUNT(*)::int AS returns,
      COUNT(*) FILTER (WHERE status IN ('REQUESTED','UNDER_REVIEW','APPROVED','AWAITING_RECEIPT','RECEIVED','INSPECTING','RESOLUTION_PENDING','RESOLUTION_IN_PROGRESS'))::int AS open_returns,
      COUNT(*) FILTER (WHERE status='COMPLETED')::int AS completed_returns,
      (SELECT COUNT(*)::int FROM warranty_claims WHERE status NOT IN ('COMPLETED','REJECTED','CANCELLED')) AS active_warranty_claims,
      (SELECT COUNT(*)::int FROM warranty_claims WHERE status='COMPLETED') AS completed_warranty_claims
      FROM return_requests WHERE TRUE ${orderBounds.where.replaceAll('created_at','requested_at')}`, orderBounds.values),
    pool.query(`SELECT COUNT(*)::int AS total_reviews,COUNT(*) FILTER (WHERE status='APPROVED')::int AS published,
      COUNT(*) FILTER (WHERE status='PENDING')::int AS pending_moderation,
      COUNT(*) FILTER (WHERE status IN ('REJECTED','HIDDEN','WITHDRAWN'))::int AS hidden_or_rejected,
      AVG(rating) FILTER (WHERE status='APPROVED')::numeric(3,2) AS average_published_rating,
      COUNT(*) FILTER (WHERE status='APPROVED' AND order_item_id IS NOT NULL)::int AS verified_purchase_reviews
      FROM reviews WHERE TRUE ${orderBounds.where}`, orderBounds.values),
    pool.query(`SELECT COALESCE(SUM(collected_amount) FILTER (WHERE status='COLLECTED' ${orderBounds.where.replaceAll('created_at','collected_at')}),0)::numeric(14,2) AS cod_collected,
      COALESCE(SUM(expected_amount-collected_amount) FILTER (WHERE status<>'COLLECTED'),0)::numeric(14,2) AS cod_not_collected,
      (SELECT COALESCE(SUM(csi.expected_amount),0) FROM cod_settlement_items csi JOIN cod_settlements cs ON cs.id=csi.settlement_id WHERE cs.status<>'SETTLED')::numeric(14,2) AS cod_pending_settlement
      FROM cod_collections`, orderBounds.values),
  ]);
  return { sales: sales.rows[0], payments: payments.rows[0], daily: daily.rows, categories: categories.rows, topProducts: topProducts.rows, inventory: inventory.rows[0], movements: movements.rows, customers: customers.rows[0], paymentMethods: paymentMethods.rows, orderStatuses: orderStatuses.rows, alerts: operations.rows[0], fulfillment: fulfillment.rows[0], afterSales: afterSales.rows[0], reviews: reviews.rows[0], cod: cod.rows[0] };
}
module.exports = { getDashboard };
