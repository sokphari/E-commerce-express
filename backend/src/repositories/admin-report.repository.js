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
  const [sales, payments, daily, categories, topProducts, inventory, movements, customers, paymentMethods, orderStatuses] = await Promise.all([
    pool.query(`SELECT COUNT(*) FILTER (WHERE order_status NOT IN ('CANCELLED','REFUNDED'))::int AS orders,
      COALESCE(SUM(subtotal + discount_amount + shipping_fee + tax_amount) FILTER (WHERE order_status NOT IN ('CANCELLED','REFUNDED')),0)::numeric(14,2) AS gross_sales,
      COALESCE(SUM(discount_amount) FILTER (WHERE order_status NOT IN ('CANCELLED','REFUNDED')),0)::numeric(14,2) AS discounts,
      COUNT(*) FILTER (WHERE order_status='DELIVERED')::int AS delivered_orders,
      COALESCE(SUM(total_amount) FILTER (WHERE order_status='DELIVERED'),0)::numeric(14,2) AS delivered_sales,
      (COALESCE(SUM(total_amount) FILTER (WHERE order_status='DELIVERED'),0) - (SELECT COALESCE(SUM(amount),0) FROM payments WHERE status='REFUNDED' ${paymentBounds.where}))::numeric(14,2) AS net_sales,
      COALESCE(SUM(total_amount) FILTER (WHERE order_status IN ('CANCELLED','REFUNDED')),0)::numeric(14,2) AS cancelled_or_refunded_order_value
      FROM orders WHERE TRUE ${orderBounds.where}`, orderBounds.values),
    pool.query(`SELECT COUNT(*) FILTER (WHERE status='PAID')::int AS paid_count,
      COUNT(*) FILTER (WHERE status='PENDING')::int AS pending_count,
      COUNT(*) FILTER (WHERE status='FAILED')::int AS failed_count,
      COUNT(*) FILTER (WHERE status='CANCELLED')::int AS cancelled_count,
      COUNT(*) FILTER (WHERE status='REFUNDED')::int AS refunded_count,
      COALESCE(SUM(amount) FILTER (WHERE status='PAID'),0)::numeric(14,2) AS paid_amount,
      COALESCE(SUM(amount) FILTER (WHERE status='REFUNDED'),0)::numeric(14,2) AS refunded_amount,
      (COALESCE(SUM(amount) FILTER (WHERE status='PAID'),0) - COALESCE(SUM(amount) FILTER (WHERE status='REFUNDED'),0))::numeric(14,2) AS net_collected,
      COALESCE(SUM(amount) FILTER (WHERE status='PENDING'),0)::numeric(14,2) AS pending_amount,
      COALESCE(SUM(amount) FILTER (WHERE status='FAILED'),0)::numeric(14,2) AS failed_amount
      FROM payments WHERE TRUE ${paymentBounds.where}`, paymentBounds.values),
    pool.query(`SELECT TO_CHAR(DATE_TRUNC('day', created_at AT TIME ZONE 'Asia/Phnom_Penh'),'YYYY-MM-DD') AS day,
      COALESCE(SUM(total_amount) FILTER (WHERE order_status NOT IN ('CANCELLED','REFUNDED')),0)::numeric(14,2) AS sales,
      COUNT(*) FILTER (WHERE order_status NOT IN ('CANCELLED','REFUNDED'))::int AS orders
      FROM orders WHERE TRUE ${orderBounds.where} GROUP BY 1 ORDER BY 1`, orderBounds.values),
    pool.query(`SELECT c.name, COALESCE(SUM(oi.line_total),0)::numeric(14,2) AS sales, COALESCE(SUM(oi.quantity),0)::int AS units
      FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN products p ON p.id=oi.product_id LEFT JOIN categories c ON c.id=p.category_id
      WHERE o.order_status NOT IN ('CANCELLED','REFUNDED') ${orderBounds.where.replaceAll("created_at", "o.created_at")}
      GROUP BY c.id,c.name ORDER BY sales DESC LIMIT 12`, orderBounds.values),
    pool.query(`SELECT oi.product_name, oi.sku, SUM(oi.quantity)::int AS units_sold, SUM(oi.line_total)::numeric(14,2) AS revenue
      FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE o.order_status NOT IN ('CANCELLED','REFUNDED') ${orderBounds.where.replaceAll("created_at", "o.created_at")}
      GROUP BY oi.product_name,oi.sku ORDER BY units_sold DESC,revenue DESC LIMIT 10`, orderBounds.values),
    pool.query(`SELECT COUNT(DISTINCT p.id)::int AS products, COUNT(v.id)::int AS variants, COALESCE(SUM(v.stock_quantity),0)::int AS units,
      COUNT(v.id) FILTER (WHERE v.stock_quantity=0)::int AS out_of_stock,
      COUNT(v.id) FILTER (WHERE v.stock_quantity>0 AND v.stock_quantity<=v.low_stock_threshold)::int AS low_stock
      FROM products p LEFT JOIN product_variants v ON v.product_id=p.id WHERE p.deleted_at IS NULL`),
    pool.query(`SELECT type, SUM(quantity)::bigint AS quantity, COUNT(*)::int AS movements
      FROM inventory_movements WHERE TRUE ${movementBounds.where} GROUP BY type ORDER BY movements DESC`, movementBounds.values),
    pool.query(`SELECT COUNT(*)::int AS total_customers,
      COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE - INTERVAL '30 days')::int AS new_customers,
      COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM orders o WHERE o.user_id=users.id AND o.order_status='DELIVERED'))::int AS customers_with_delivered_orders
      FROM users WHERE role='CUSTOMER' AND deleted_at IS NULL`),
    pool.query(`SELECT payment_method,COUNT(*)::int AS transactions,COALESCE(SUM(amount) FILTER (WHERE status='PAID'),0)::numeric(14,2) AS collected
      FROM payments WHERE TRUE ${paymentBounds.where} GROUP BY payment_method ORDER BY collected DESC`, paymentBounds.values),
    pool.query(`SELECT order_status,COUNT(*)::int AS orders FROM orders WHERE TRUE ${orderBounds.where} GROUP BY order_status ORDER BY orders DESC`, orderBounds.values),
  ]);
  return { sales: sales.rows[0], payments: payments.rows[0], daily: daily.rows, categories: categories.rows, topProducts: topProducts.rows, inventory: inventory.rows[0], movements: movements.rows, customers: customers.rows[0], paymentMethods: paymentMethods.rows, orderStatuses: orderStatuses.rows };
}
module.exports = { getDashboard };
