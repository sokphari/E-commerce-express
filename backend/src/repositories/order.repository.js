const pool = require("../config/database");
const env = require("../config/env");

const orderSelect = `
  id,
  user_id,
  order_number,
  shipping_address_snapshot,
  subtotal,
  discount_amount,
  shipping_fee,
  tax_amount,
  total_amount,
  payment_status,
  order_status,
  lifecycle_status,
  fulfillment_status,
  inventory_mode,
  notes,
  shipping_carrier,
  tracking_number,
  internal_notes,
  created_at,
  updated_at
`;

const orderItemSelect = `
  id,
  order_id,
  product_id,
  product_variant_id,
  product_name,
  image_url,
  sku,
  variant_description,
  unit_price,
  quantity,
  line_total
`;

const paymentSelect = `
  id,
  order_id,
  payment_reference,
  payment_method,
  transaction_reference,
  external_reference,
  amount,
  currency,
  status,
  transaction_status,
  verification_status,
  paid_at,
  created_at,
  updated_at
`;

async function listOrders({ userId, status, lifecycleStatus, fulfillmentStatus, paymentStatus, paymentMethod, search, createdFrom, createdTo, sort = "newest", limit, offset }) {
  const values = [];
  const conditions = [];

  if (userId) {
    values.push(userId);
    conditions.push(`user_id = $${values.length}`);
  }

  if (status) {
    values.push(status);
    conditions.push(`order_status = $${values.length}`);
  }
  if (lifecycleStatus) { values.push(lifecycleStatus); conditions.push(`lifecycle_status = $${values.length}::order_lifecycle_status`); }
  if (fulfillmentStatus) { values.push(fulfillmentStatus); conditions.push(`fulfillment_status = $${values.length}::order_fulfillment_status`); }
  if (paymentStatus) { values.push(paymentStatus); conditions.push(`payment_status=$${values.length}::payment_status`); }
  if (paymentMethod) { values.push(paymentMethod); conditions.push(`EXISTS (SELECT 1 FROM payments px WHERE px.order_id=orders.id AND px.payment_method=$${values.length})`); }
  if (search) { values.push(`%${search}%`); conditions.push(`(order_number ILIKE $${values.length} OR EXISTS (SELECT 1 FROM users u WHERE u.id=orders.user_id AND (u.first_name ILIKE $${values.length} OR u.last_name ILIKE $${values.length} OR u.email ILIKE $${values.length} OR COALESCE(u.phone,'') ILIKE $${values.length})))`); }
  if (createdFrom) { values.push(createdFrom); conditions.push(`created_at >= (($${values.length}::date)::timestamp AT TIME ZONE '${env.businessTimezone}')`); }
  if (createdTo) { values.push(createdTo); conditions.push(`created_at < ((($${values.length}::date + INTERVAL '1 day')::timestamp) AT TIME ZONE '${env.businessTimezone}')`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT ${orderSelect}, COUNT(*) OVER()::int AS total_count,
        (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id=orders.id) AS item_count,
        (SELECT COALESCE(SUM(oi.quantity),0)::int FROM order_items oi WHERE oi.order_id=orders.id) AS total_quantity,
        (SELECT CONCAT_WS(' ',u.first_name,u.last_name) FROM users u WHERE u.id=orders.user_id) AS customer_name,
        (SELECT u.email FROM users u WHERE u.id=orders.user_id) AS customer_email,
        (SELECT u.phone FROM users u WHERE u.id=orders.user_id) AS customer_phone,
        (SELECT p.payment_method FROM payments p WHERE p.order_id=orders.id ORDER BY p.created_at DESC LIMIT 1) AS payment_method
      FROM orders
      ${whereClause}
      ORDER BY ${({newest:"created_at DESC",oldest:"created_at ASC",total_asc:"total_amount ASC",total_desc:"total_amount DESC"})[sort]||"created_at DESC"}
      LIMIT ${limitPlaceholder}
      OFFSET ${offsetPlaceholder}
    `,
    values
  );

  return {
    rows: result.rows,
    total: result.rows[0]?.total_count || 0,
  };
}

async function findOrderById(id) {
  const result = await pool.query(`SELECT ${orderSelect}, (SELECT CONCAT_WS(' ',first_name,last_name) FROM users WHERE id=orders.user_id) AS customer_name, (SELECT email FROM users WHERE id=orders.user_id) AS customer_email, (SELECT phone FROM users WHERE id=orders.user_id) AS customer_phone, (SELECT payment_method FROM payments WHERE order_id=orders.id ORDER BY created_at DESC LIMIT 1) AS payment_method FROM orders WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

async function findOrderByIdForUser(id, userId) {
  const result = await pool.query(
    `SELECT ${orderSelect} FROM orders WHERE id = $1 AND user_id = $2`,
    [id, userId]
  );
  return result.rows[0] || null;
}

async function listItems(orderId) {
  const result = await pool.query(
    `SELECT ${orderItemSelect},
      COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.order_item_id=order_items.id AND r.status='ACTIVE'),0)::int AS active_reserved_quantity,
      COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.order_item_id=order_items.id AND r.status='CONSUMED'),0)::int AS consumed_reserved_quantity,
      COALESCE((SELECT string_agg(DISTINCT r.status, ',') FROM inventory_reservations r WHERE r.order_item_id=order_items.id), CASE WHEN (SELECT inventory_mode FROM orders WHERE id=order_items.order_id)='LEGACY_DEDUCTED' THEN 'LEGACY_DEDUCTED' ELSE 'NONE' END) AS reservation_status
      FROM order_items WHERE order_id = $1 ORDER BY id`,
    [orderId]
  );
  return result.rows;
}

async function listPayments(orderId) {
  const result = await pool.query(
    `SELECT ${paymentSelect} FROM payments WHERE order_id = $1 ORDER BY created_at DESC`,
    [orderId]
  );
  return result.rows;
}

async function listPaymentHistory(orderId) {
  const result = await pool.query(`SELECT a.payment_id,a.from_status,a.to_status,a.amount,a.reference,a.reason,a.created_at,
    CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name FROM payment_audit_logs a
    JOIN payments p ON p.id=a.payment_id LEFT JOIN users u ON u.id=a.changed_by WHERE p.order_id=$1 ORDER BY a.created_at,a.id`, [orderId]);
  return result.rows;
}

async function listStatusHistory(orderId) {
  const result = await pool.query(`SELECT h.*, CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name FROM order_status_history h LEFT JOIN users u ON u.id=h.changed_by WHERE h.order_id=$1 ORDER BY h.created_at ASC,h.id ASC`, [orderId]);
  return result.rows;
}

async function updateFulfillment(orderId, actorId, { shippingCarrier, trackingNumber }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(`SELECT order_status,lifecycle_status,fulfillment_status FROM orders WHERE id=$1 FOR UPDATE`, [orderId]);
    if (!current.rows[0]) { await client.query("ROLLBACK"); return null; }
    const result = await client.query(`UPDATE orders SET shipping_carrier=COALESCE($2,shipping_carrier), tracking_number=COALESCE($3,tracking_number), updated_at=NOW() WHERE id=$1 RETURNING ${orderSelect}`,
      [orderId, shippingCarrier ?? null, trackingNumber ?? null]);
    const state = current.rows[0];
    await client.query(`INSERT INTO order_status_history(order_id,changed_by,from_status,to_status,reason,action,from_lifecycle_status,to_lifecycle_status,from_fulfillment_status,to_fulfillment_status)
      VALUES($1,$2,$3::order_status,$3::order_status,'Shipment reference details updated','fulfillment_details_updated',$4::order_lifecycle_status,$4::order_lifecycle_status,$5::order_fulfillment_status,$5::order_fulfillment_status)`,
    [orderId,actorId,state.order_status,state.lifecycle_status,state.fulfillment_status]);
    await client.query("COMMIT");
    return result.rows[0] || null;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function listRefundObligations(orderId) {
  const result = await pool.query(`SELECT id,payment_id,amount,reason,status,created_at,settled_at FROM order_refund_obligations WHERE order_id=$1 ORDER BY created_at`, [orderId]);
  return result.rows;
}

async function getStats() {
  const result = await pool.query(`SELECT COUNT(*)::int AS total,
    COUNT(*) FILTER(WHERE lifecycle_status='PENDING')::int AS pending,
    COUNT(*) FILTER(WHERE lifecycle_status='CONFIRMED')::int AS confirmed,
    COUNT(*) FILTER(WHERE lifecycle_status='PROCESSING' AND fulfillment_status='PREPARING')::int AS processing,
    COUNT(*) FILTER(WHERE fulfillment_status='PACKED')::int AS packed,
    COUNT(*) FILTER(WHERE fulfillment_status='SHIPPED')::int AS shipped,
    COUNT(*) FILTER(WHERE fulfillment_status='DELIVERED')::int AS delivered,
    COUNT(*) FILTER(WHERE lifecycle_status='COMPLETED')::int AS completed,
    COUNT(*) FILTER(WHERE lifecycle_status='CANCELLED')::int AS cancelled FROM orders`);
  return result.rows[0];
}

async function updateOrderStatus(id, status, changedBy = null, reason = null) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const previous = await client.query("SELECT order_status, inventory_mode FROM orders WHERE id=$1 FOR UPDATE", [id]);
    if (!previous.rows[0]) { await client.query("ROLLBACK"); return null; }
    const transitions = { PENDING: ["CONFIRMED"], CONFIRMED: ["PROCESSING"], PROCESSING: [], SHIPPED: ["DELIVERED"], DELIVERED: [], CANCELLED: [], REFUNDED: [] };
    if (!(transitions[previous.rows[0].order_status] || []).includes(status)) { await client.query("ROLLBACK"); return null; }
    const result = await client.query(
      `UPDATE orders SET order_status = $2::order_status, updated_at = NOW() WHERE id = $1 RETURNING ${orderSelect}`,
      [id, status]
    );
    await client.query(
      `INSERT INTO order_status_history (order_id, changed_by, from_status, to_status, reason) VALUES ($1,$2,$3::order_status,$4::order_status,$5)`,
      [id, changedBy, previous.rows[0].order_status, status, reason]
    );
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function shipOrder(id, changedBy = null, reason = "Order shipped") {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [id]);
    const order = current.rows[0];
    if (!order || order.order_status !== "PROCESSING") { await client.query("ROLLBACK"); return null; }

    if (order.inventory_mode === "RESERVED") {
      const variantIds = await client.query(`
        SELECT DISTINCT product_variant_id FROM inventory_reservations
        WHERE order_id = $1 AND status = 'ACTIVE' ORDER BY product_variant_id
      `, [id]);
      if (!variantIds.rowCount) {
        const error = new Error("Active inventory reservation is missing for this order"); error.statusCode = 409; throw error;
      }
      await client.query("SELECT id FROM product_variants WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [variantIds.rows.map((row) => row.product_variant_id)]);
      const reservations = await client.query(`
        SELECT id, product_variant_id, reserved_quantity
        FROM inventory_reservations WHERE order_id = $1 AND status = 'ACTIVE'
        ORDER BY product_variant_id, id FOR UPDATE
      `, [id]);
      const quantities = new Map();
      for (const reservation of reservations.rows) quantities.set(reservation.product_variant_id,
        (quantities.get(reservation.product_variant_id) || 0) + Number(reservation.reserved_quantity));
      for (const [variantId, quantity] of quantities) {
        const updated = await client.query(`
          UPDATE product_variants v
          SET stock_quantity = v.stock_quantity - $2, updated_at = NOW()
          WHERE v.id = $1 AND v.stock_quantity - $2 >= v.unavailable_quantity + GREATEST(0,
            COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'), 0) - $2
          )
          RETURNING v.stock_quantity + $2 AS quantity_before, v.stock_quantity AS quantity_after
        `, [variantId, quantity]);
        if (!updated.rows[0]) { const error = new Error("Reserved stock is no longer available to ship"); error.statusCode = 409; throw error; }
        await client.query(`
          INSERT INTO inventory_movements (product_variant_id, type, quantity, reference_type, reference_id,
            note, created_by, quantity_before, quantity_after, external_reference)
          VALUES ($1, 'SALE', $2, 'ORDER', $3, $4, $5, $6, $7, $8)
        `, [variantId, quantity, id, `Order ${order.order_number} shipped`, changedBy,
          updated.rows[0].quantity_before, updated.rows[0].quantity_after, order.order_number]);
      }
      await client.query(`UPDATE inventory_reservations SET status = 'CONSUMED', consumed_at = NOW()
        WHERE order_id = $1 AND status = 'ACTIVE'`, [id]);
    }

    const shipped = await client.query(`UPDATE orders SET order_status = 'SHIPPED', updated_at = NOW()
      WHERE id = $1 AND order_status = 'PROCESSING' RETURNING ${orderSelect}`, [id]);
    await client.query(`INSERT INTO order_status_history (order_id, changed_by, from_status, to_status, reason)
      VALUES ($1,$2,'PROCESSING','SHIPPED',$3)`, [id, changedBy, reason]);
    await client.query("COMMIT");
    return shipped.rows[0];
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function cancelOrderAndRestoreStock(orderId, createdBy, reason = "Order cancelled") {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const previous = await client.query("SELECT order_status,lifecycle_status,fulfillment_status,inventory_mode,order_number FROM orders WHERE id=$1 FOR UPDATE", [orderId]);
    if (!previous.rows[0] || !["PENDING", "CONFIRMED", "PROCESSING"].includes(previous.rows[0].order_status) || !["UNFULFILLED","PREPARING","PACKED"].includes(previous.rows[0].fulfillment_status)) {
      await client.query("ROLLBACK");
      return null;
    }

    const orderResult = await client.query(
      `
        UPDATE orders
        SET order_status = 'CANCELLED', lifecycle_status='CANCELLED', fulfillment_status='UNFULFILLED', updated_at = NOW()
        WHERE id = $1 AND order_status = $2::order_status
        RETURNING ${orderSelect}
      `,
      [orderId, previous.rows[0].order_status]
    );

    const order = orderResult.rows[0] || null;

    if (!order) {
      await client.query("ROLLBACK");
      return null;
    }

    await client.query(
      `INSERT INTO order_status_history (order_id, changed_by, from_status, to_status, reason,action,
       from_lifecycle_status,to_lifecycle_status,from_fulfillment_status,to_fulfillment_status)
       VALUES ($1,$2,$3::order_status,'CANCELLED',$4,'cancel',$5::order_lifecycle_status,'CANCELLED',$6::order_fulfillment_status,'UNFULFILLED')`,
      [orderId, createdBy, previous.rows[0].order_status, reason, previous.rows[0].lifecycle_status, previous.rows[0].fulfillment_status]
    );

    if (previous.rows[0].inventory_mode === "RESERVED") {
      const released = await client.query(`
        UPDATE inventory_reservations
        SET status = 'RELEASED', released_at = NOW(), release_reason = $2
        WHERE order_id = $1 AND status = 'ACTIVE'
        RETURNING id
      `, [orderId, reason]);
      if (!released.rowCount) {
        const error = new Error("No active reservation exists to release for this order"); error.statusCode = 409; throw error;
      }
    } else {
      const itemResult = await client.query(
        `SELECT ${orderItemSelect} FROM order_items WHERE order_id = $1 ORDER BY product_variant_id`, [orderId]
      );

      const legacyVariantIds = [...new Set(itemResult.rows.map((item) => item.product_variant_id).filter(Boolean))].sort();
      if (legacyVariantIds.length) {
        await client.query("SELECT id FROM product_variants WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [legacyVariantIds]);
      }

      for (const item of itemResult.rows) {
        if (!item.product_variant_id) continue;
        const updatedStock = await client.query(
          `UPDATE product_variants SET stock_quantity = stock_quantity + $2, updated_at = NOW()
           WHERE id = $1 RETURNING stock_quantity - $2 AS quantity_before, stock_quantity AS quantity_after`,
          [item.product_variant_id, item.quantity]
        );
        if (!updatedStock.rows[0]) continue;
        await client.query(
          `INSERT INTO inventory_movements (product_variant_id, type, quantity, reference_type, reference_id, note, created_by, quantity_before, quantity_after, external_reference)
           VALUES ($1, 'ORDER_CANCEL', $2, 'ORDER', $3, $4, $5, $6, $7, $8)`,
          [item.product_variant_id, item.quantity, orderId, `Cancelled order ${previous.rows[0].order_number}`, createdBy,
            updatedStock.rows[0].quantity_before, updatedStock.rows[0].quantity_after, previous.rows[0].order_number]
        );
      }
    }

    if (order.payment_status === "PAID") {
      const paidPayments = await client.query("SELECT id,amount FROM payments WHERE order_id=$1 AND status='PAID' FOR UPDATE", [orderId]);
      for (const payment of paidPayments.rows) {
        if (Number(payment.amount) > 0) await client.query(`INSERT INTO order_refund_obligations(order_id,payment_id,amount,reason,recorded_by)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(payment_id) DO NOTHING`, [orderId,payment.id,payment.amount,reason,createdBy]);
      }
    }

    await client.query("COMMIT");
    return order;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function updatePaymentStatus(id, status) {
  const result = await pool.query(
    `
      UPDATE orders
      SET payment_status = $2, updated_at = NOW()
      WHERE id = $1
      RETURNING ${orderSelect}
    `,
    [id, status]
  );
  return result.rows[0] || null;
}

module.exports = {
  listOrders,
  findOrderById,
  findOrderByIdForUser,
  listItems,
  listPayments,
  listPaymentHistory,
  listStatusHistory,
  listRefundObligations,
  getStats,
  updateFulfillment,
  updateOrderStatus,
  shipOrder,
  updatePaymentStatus,
  cancelOrderAndRestoreStock,
};
