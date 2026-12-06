const crypto = require("node:crypto");
const pool = require("../config/database");

function fingerprint(orderId, action, body) {
  return crypto.createHash("sha256").update(JSON.stringify({ orderId, action, body: { reason: body.reason || null } })).digest("hex");
}

async function getOrder(client, id, lock = false) {
  const result = await client.query(`SELECT * FROM orders WHERE id=$1${lock ? " FOR UPDATE" : ""}`, [id]);
  return result.rows[0] || null;
}

async function verifyReservations(client, order, consume) {
  if (order.inventory_mode !== "RESERVED") return;
  const items = await client.query(`SELECT product_variant_id, SUM(quantity)::int AS quantity FROM order_items
    WHERE order_id=$1 AND product_variant_id IS NOT NULL GROUP BY product_variant_id ORDER BY product_variant_id`, [order.id]);
  const ids = items.rows.map((item) => item.product_variant_id);
  if (!ids.length) throw Object.assign(new Error("Order has no inventory-backed items"), { statusCode: 409 });
  await client.query("SELECT id FROM product_variants WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE", [ids]);
  const reservationRows = await client.query(`SELECT id, product_variant_id, reserved_quantity FROM inventory_reservations
    WHERE order_id=$1 AND status='ACTIVE' ORDER BY product_variant_id,id FOR UPDATE`, [order.id]);
  const reserved = new Map();
  for (const row of reservationRows.rows) reserved.set(row.product_variant_id, (reserved.get(row.product_variant_id) || 0) + Number(row.reserved_quantity));
  if (items.rows.some((item) => reserved.get(item.product_variant_id) !== Number(item.quantity)) || reserved.size !== items.rowCount) {
    throw Object.assign(new Error("Active inventory reservations do not match the order quantities"), { statusCode: 409 });
  }
  if (!consume) return;
  for (const item of items.rows) {
    const stock = await client.query(`UPDATE product_variants v SET stock_quantity=v.stock_quantity-$2, updated_at=NOW()
      WHERE v.id=$1 AND v.stock_quantity-$2 >= v.unavailable_quantity + GREATEST(0,
        COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id=v.id AND r.status='ACTIVE'),0)-$2)
      RETURNING v.stock_quantity+$2 AS quantity_before,v.stock_quantity AS quantity_after`, [item.product_variant_id, item.quantity]);
    if (!stock.rows[0]) throw Object.assign(new Error("Reserved stock is no longer available to ship"), { statusCode: 409 });
    await client.query(`INSERT INTO inventory_movements(product_variant_id,type,quantity,reference_type,reference_id,note,created_by,quantity_before,quantity_after,external_reference)
      VALUES($1,'SALE',$2,'ORDER',$3,$4,$5,$6,$7,$8)`, [item.product_variant_id, item.quantity, order.id,
      `Order ${order.order_number} shipped`, order._actorId, stock.rows[0].quantity_before, stock.rows[0].quantity_after, order.order_number]);
  }
  await client.query("UPDATE inventory_reservations SET status='CONSUMED',consumed_at=NOW() WHERE order_id=$1 AND status='ACTIVE'", [order.id]);
}

async function cancelInventory(client, order, actorId, reason) {
  if (order.inventory_mode === "RESERVED") {
    const released = await client.query(`UPDATE inventory_reservations SET status='RELEASED',released_at=NOW(),release_reason=$2
      WHERE order_id=$1 AND status='ACTIVE' RETURNING id`, [order.id, reason]);
    if (!released.rowCount) throw Object.assign(new Error("No active reservation exists to release for this order"), { statusCode: 409 });
    return;
  }
  const items = await client.query(`SELECT product_variant_id,SUM(quantity)::int AS quantity FROM order_items
    WHERE order_id=$1 AND product_variant_id IS NOT NULL GROUP BY product_variant_id ORDER BY product_variant_id`, [order.id]);
  const ids = items.rows.map((item) => item.product_variant_id);
  if (ids.length) await client.query("SELECT id FROM product_variants WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE", [ids]);
  for (const item of items.rows) {
    const stock = await client.query(`UPDATE product_variants SET stock_quantity=stock_quantity+$2,updated_at=NOW()
      WHERE id=$1 RETURNING stock_quantity-$2 AS quantity_before,stock_quantity AS quantity_after`, [item.product_variant_id,item.quantity]);
    if (stock.rows[0]) await client.query(`INSERT INTO inventory_movements(product_variant_id,type,quantity,reference_type,reference_id,note,created_by,quantity_before,quantity_after,external_reference)
      VALUES($1,'ORDER_CANCEL',$2,'ORDER',$3,$4,$5,$6,$7,$8)`, [item.product_variant_id,item.quantity,order.id,
      `Cancelled order ${order.order_number}`,actorId,stock.rows[0].quantity_before,stock.rows[0].quantity_after,order.order_number]);
  }
}

async function createRefundObligations(client, order, actorId, reason) {
  if (order.payment_status !== "PAID") return;
  const paid = await client.query("SELECT id,amount FROM payments WHERE order_id=$1 AND status='PAID' ORDER BY created_at FOR UPDATE", [order.id]);
  for (const payment of paid.rows) {
    if (Number(payment.amount) <= 0) continue;
    await client.query(`INSERT INTO order_refund_obligations(order_id,payment_id,amount,reason,recorded_by)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(payment_id) DO NOTHING`, [order.id,payment.id,payment.amount,reason,actorId]);
  }
}

const transition = {
  confirm: { lifecycle: ["PENDING"], fulfillment: ["UNFULFILLED"] },
  process: { lifecycle: ["CONFIRMED"], fulfillment: ["UNFULFILLED"] },
  pack: { lifecycle: ["PROCESSING"], fulfillment: ["PREPARING"] },
  unpack: { lifecycle: ["PROCESSING"], fulfillment: ["PACKED"] },
  ship: { lifecycle: ["PROCESSING"], fulfillment: ["PACKED"] },
  deliver: { lifecycle: ["PROCESSING"], fulfillment: ["SHIPPED"] },
  "delivery-failed": { lifecycle: ["PROCESSING"], fulfillment: ["SHIPPED"] },
  "retry-delivery": { lifecycle: ["PROCESSING"], fulfillment: ["DELIVERY_FAILED"] },
  "return-to-warehouse-pending": { lifecycle: ["PROCESSING"], fulfillment: ["DELIVERY_FAILED"] },
  "returned-to-warehouse": { lifecycle: ["PROCESSING"], fulfillment: ["RETURN_TO_WAREHOUSE_PENDING"] },
  complete: { lifecycle: ["PROCESSING"], fulfillment: ["DELIVERED"] },
  cancel: { lifecycle: ["PENDING", "CONFIRMED", "PROCESSING"], fulfillment: ["UNFULFILLED", "PREPARING", "PACKED"] },
};

function actionAllowed(order, action) {
  const rule = transition[action];
  if (!rule || !rule.lifecycle.includes(order.lifecycle_status) || !rule.fulfillment.includes(order.fulfillment_status)) return false;
  const paymentMethod = order.payment_method;
  if (["process", "pack", "ship"].includes(action) && paymentMethod !== "CASH_ON_DELIVERY" && order.payment_status !== "PAID") return false;
  if (action === "complete" && order.payment_status !== "PAID") return false;
  return true;
}

async function applyActionInTransaction(client, { orderId, action, actorId, idempotencyKey, body = {}, source = "admin" }) {
  const requestHash = fingerprint(orderId, action, body);
    const order = await getOrder(client, orderId, true);
    if (!order) return null;
    if (action === "ship" && source !== "shipment") throw Object.assign(new Error("Create and dispatch a shipment to ship this order"), { statusCode: 409 });
    const replay = await client.query("SELECT action,request_fingerprint,response FROM order_action_idempotency WHERE actor_user_id=$1 AND idempotency_key=$2 FOR UPDATE", [actorId,idempotencyKey]);
    if (replay.rows[0]) {
      if (replay.rows[0].action !== action || replay.rows[0].request_fingerprint !== requestHash) {
        throw Object.assign(new Error("Idempotency key was already used for a different order action or request"), { statusCode: 409 });
      }
      return { order: replay.rows[0].response, replayed: true };
    }
    const payment = await client.query("SELECT payment_method FROM payments WHERE order_id=$1 ORDER BY created_at DESC LIMIT 1", [orderId]);
    order.payment_method = payment.rows[0]?.payment_method;
    if (!actionAllowed(order, action)) throw Object.assign(new Error(`Action ${action} is not allowed for the current order, fulfillment, or payment state`), { statusCode: 409 });
    const reason = body.reason?.trim() || `Administrator action: ${action}`;
    const previous = { lifecycle: order.lifecycle_status, fulfillment: order.fulfillment_status, legacy: order.order_status };
    order._actorId = actorId;
    let lifecycle = order.lifecycle_status;
    let fulfillment = order.fulfillment_status;
    let legacyStatus = order.order_status;
    if (action === "confirm") {
      await verifyReservations(client, order, false);
      lifecycle = "CONFIRMED"; legacyStatus = "CONFIRMED";
    } else if (action === "process") {
      lifecycle = "PROCESSING"; fulfillment = "PREPARING"; legacyStatus = "PROCESSING";
    } else if (action === "pack") fulfillment = "PACKED";
    else if (action === "unpack") fulfillment = "PREPARING";
    else if (action === "ship") {
      await verifyReservations(client, order, true);
      fulfillment = "SHIPPED"; legacyStatus = "SHIPPED";
    } else if (action === "deliver") {
      fulfillment = "DELIVERED"; legacyStatus = "DELIVERED";
    } else if (action === "delivery-failed") fulfillment = "DELIVERY_FAILED";
    else if (action === "retry-delivery") fulfillment = "SHIPPED";
    else if (action === "return-to-warehouse-pending") fulfillment = "RETURN_TO_WAREHOUSE_PENDING";
    else if (action === "returned-to-warehouse") fulfillment = "RETURNED_TO_WAREHOUSE";
    else if (action === "complete") { lifecycle = "COMPLETED"; legacyStatus = "DELIVERED"; }
    else if (action === "cancel") {
      await cancelInventory(client, order, actorId, reason);
      await createRefundObligations(client, order, actorId, reason);
      lifecycle = "CANCELLED"; fulfillment = "UNFULFILLED"; legacyStatus = "CANCELLED";
    }
    const updated = await client.query(`UPDATE orders SET lifecycle_status=$2::order_lifecycle_status,
      fulfillment_status=$3::order_fulfillment_status,order_status=$4::order_status,updated_at=NOW()
      WHERE id=$1 RETURNING *`, [orderId,lifecycle,fulfillment,legacyStatus]);
    await client.query(`INSERT INTO order_status_history(order_id,changed_by,from_status,to_status,reason,action,
      from_lifecycle_status,to_lifecycle_status,from_fulfillment_status,to_fulfillment_status)
      VALUES($1,$2,$3::order_status,$4::order_status,$5,$6,$7::order_lifecycle_status,$8::order_lifecycle_status,$9::order_fulfillment_status,$10::order_fulfillment_status)`,
    [orderId,actorId,previous.legacy,legacyStatus,reason,action,previous.lifecycle,lifecycle,previous.fulfillment,fulfillment]);
    const response = updated.rows[0];
    await client.query(`INSERT INTO order_action_idempotency(order_id,actor_user_id,idempotency_key,action,request_fingerprint,response)
      VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [orderId,actorId,idempotencyKey,action,requestHash,JSON.stringify(response)]);
    return { order: response, replayed: false };
}

async function applyAction({ orderId, action, actorId, idempotencyKey, body = {} }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await applyActionInTransaction(client, { orderId, action, actorId, idempotencyKey, body });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") throw Object.assign(new Error("Idempotency key was already processed"), { statusCode: 409 });
    throw error;
  } finally { client.release(); }
}

async function listNotes(orderId) {
  const result = await pool.query(`SELECT n.id,n.note,n.created_at,CONCAT_WS(' ',u.first_name,u.last_name) AS author_name,u.email AS author_email
    FROM order_notes n LEFT JOIN users u ON u.id=n.author_user_id WHERE n.order_id=$1 ORDER BY n.created_at ASC`, [orderId]);
  return result.rows;
}

async function addNote(orderId, actorId, note) {
  const result = await pool.query(`WITH created AS (
    INSERT INTO order_notes(order_id,author_user_id,note) SELECT $1,$2,$3 WHERE EXISTS(SELECT 1 FROM orders WHERE id=$1)
    RETURNING id,order_id,note,author_user_id,created_at
  ) SELECT created.*,CONCAT_WS(' ',u.first_name,u.last_name) AS author_name,u.email AS author_email
    FROM created LEFT JOIN users u ON u.id=created.author_user_id`, [orderId,actorId,note]);
  return result.rows[0] || null;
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

async function reservationsMatch(orderId) {
  const result = await pool.query(`SELECT COUNT(*)::int AS item_count,
    COUNT(*) FILTER (WHERE oi.product_variant_id IS NULL)::int AS missing_variant_count,
    COUNT(*) FILTER (WHERE oi.product_variant_id IS NOT NULL AND oi.quantity <> COALESCE((
      SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.order_item_id=oi.id AND r.status='ACTIVE'
    ),0))::int AS mismatch_count
    FROM order_items oi WHERE oi.order_id=$1`, [orderId]);
  return result.rows[0].item_count > 0 && result.rows[0].missing_variant_count === 0 && result.rows[0].mismatch_count === 0;
}

module.exports = { applyAction, applyActionInTransaction, createRefundObligations, listNotes, addNote, getStats, actionAllowed, reservationsMatch };
