const pool = require("../config/database");
const { createHash } = require("node:crypto");

async function listReservations({ status, search, limit, offset }) {
  const values = [];
  const where = [];
  if (status) { values.push(status); where.push(`r.status = $${values.length}`); }
  if (search) {
    values.push(`%${search}%`);
    where.push(`(o.order_number ILIKE $${values.length} OR p.name ILIKE $${values.length} OR v.sku ILIKE $${values.length} OR u.email ILIKE $${values.length})`);
  }
  values.push(limit, offset);
  const result = await pool.query(`
    SELECT r.id, r.order_id, r.order_item_id, r.product_variant_id,
      r.reserved_quantity, r.status, r.created_at, r.expires_at,
      r.consumed_at, r.released_at, r.release_reason,
      o.order_number, o.order_status, o.payment_status,
      p.name AS product_name, v.sku, v.color, v.storage,
      u.email AS customer_email,
      COUNT(*) OVER()::int AS total_count
    FROM inventory_reservations r
    JOIN orders o ON o.id = r.order_id
    JOIN product_variants v ON v.id = r.product_variant_id
    JOIN products p ON p.id = v.product_id
    JOIN users u ON u.id = o.user_id
    ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT $${values.length - 1} OFFSET $${values.length}
  `, values);
  return { rows: result.rows, total: result.rows[0]?.total_count || 0 };
}

async function expireDueReservations(batchSize = 100) {
  const client = await pool.connect();
  let expiredCount = 0;
  try {
    await client.query("BEGIN");
    const due = await client.query(`
      SELECT o.id, p.id AS payment_id
      FROM orders o
      JOIN payments p ON p.order_id = o.id AND p.status = 'PENDING'
      WHERE o.inventory_mode = 'RESERVED'
        AND o.order_status = 'PENDING'
        AND o.payment_status = 'PENDING'
        AND p.payment_method <> 'CASH_ON_DELIVERY'
        AND EXISTS (
          SELECT 1 FROM inventory_reservations r
          WHERE r.order_id = o.id AND r.status = 'ACTIVE' AND r.expires_at <= NOW()
        )
      ORDER BY o.id
      LIMIT $1
      FOR UPDATE OF o SKIP LOCKED
    `, [batchSize]);

    if (!due.rows.length) {
      await client.query("COMMIT");
      return 0;
    }

    const orderIds = due.rows.map((row) => row.id);
    await client.query(`
      SELECT r.product_variant_id
      FROM inventory_reservations r
      WHERE r.order_id = ANY($1::uuid[]) AND r.status = 'ACTIVE'
      ORDER BY r.product_variant_id, r.id
      FOR UPDATE
    `, [orderIds]);

    for (const order of due.rows) {
      const released = await client.query(`
        UPDATE inventory_reservations
        SET status = 'EXPIRED', released_at = NOW(), release_reason = 'Unpaid reservation expired'
        WHERE order_id = $1 AND status = 'ACTIVE' AND expires_at <= NOW()
        RETURNING id
      `, [order.id]);
      if (!released.rowCount) continue;

      await client.query("UPDATE orders SET order_status = 'CANCELLED', payment_status = 'CANCELLED', updated_at = NOW() WHERE id = $1", [order.id]);
      await client.query(`UPDATE payments SET status = 'CANCELLED',
        transaction_status = CASE WHEN transaction_status IN ('PENDING','VERIFYING') THEN 'EXPIRED' ELSE transaction_status END,
        verification_status = CASE WHEN payment_method='KHQR_STATIC' THEN 'LATE_PAYMENT' ELSE verification_status END,
        updated_at = NOW() WHERE id = $1 AND status = 'PENDING'`, [order.payment_id]);
      await client.query(`UPDATE payment_attempts SET status='EXPIRED',failure_reason='Order payment window expired',completed_at=NOW()
        WHERE payment_id=$1 AND status IN ('PENDING','VERIFYING')`, [order.payment_id]);
      await client.query(`
        INSERT INTO order_status_history (order_id, from_status, to_status, reason)
        VALUES ($1, 'PENDING', 'CANCELLED', 'Unpaid inventory reservation expired')
      `, [order.id]);
      await client.query(`
        INSERT INTO payment_audit_logs (payment_id, from_status, to_status, amount, reason)
        SELECT id, 'PENDING', 'CANCELLED', amount, 'Unpaid inventory reservation expired'
        FROM payments WHERE id = $1
      `, [order.payment_id]);
      expiredCount += released.rowCount;
    }
    await client.query("COMMIT");
    return expiredCount;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function receiveReturn({ orderId, returnReference, items, receivedBy }) {
  const client = await pool.connect();
  const normalizedItems = [...items].sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
  const fingerprint = createHash("sha256").update(JSON.stringify({ orderId, items: normalizedItems })).digest("hex");
  try {
    await client.query("BEGIN");
    const orderResult = await client.query(
      "SELECT id, order_number, order_status FROM orders WHERE id = $1 FOR UPDATE",
      [orderId]
    );
    const order = orderResult.rows[0];
    if (!order) { const error = new Error("Order not found"); error.statusCode = 404; throw error; }
    if (!["SHIPPED", "DELIVERED"].includes(order.order_status)) {
      const error = new Error("Returns can only be received for shipped or delivered orders"); error.statusCode = 409; throw error;
    }

    const claimed = await client.query(`
      INSERT INTO inventory_idempotency_operations (actor_user_id, operation_scope, idempotency_key, request_fingerprint)
      VALUES ($1, 'RETURN_RECEIPT', $2, $3)
      ON CONFLICT (actor_user_id, operation_scope, idempotency_key) DO NOTHING
      RETURNING id
    `, [receivedBy, returnReference, fingerprint]);
    if (!claimed.rows[0]) {
      const previousOperation = await client.query(`
        SELECT request_fingerprint, result_json FROM inventory_idempotency_operations
        WHERE actor_user_id = $1 AND operation_scope = 'RETURN_RECEIPT' AND idempotency_key = $2 FOR UPDATE
      `, [receivedBy, returnReference]);
      if (previousOperation.rows[0]?.request_fingerprint !== fingerprint) {
        const error = new Error("Return reference was already used with a different payload"); error.statusCode = 409; throw error;
      }
      if (!previousOperation.rows[0]?.result_json) {
        const error = new Error("Return operation with this reference is still processing"); error.statusCode = 409; throw error;
      }
      await client.query("COMMIT");
      return previousOperation.rows[0].result_json;
    }

    const itemIds = [...new Set(items.map((item) => item.orderItemId))];
    const orderItems = await client.query(`
      SELECT id, product_variant_id, quantity
      FROM order_items
      WHERE order_id = $1 AND id = ANY($2::uuid[])
      ORDER BY product_variant_id, id
      FOR UPDATE
    `, [orderId, itemIds]);
    if (orderItems.rowCount !== itemIds.length) {
      const error = new Error("One or more returned items do not belong to this order"); error.statusCode = 400; throw error;
    }
    const byId = new Map(orderItems.rows.map((item) => [item.id, item]));
    const variantIds = [...new Set(orderItems.rows.map((item) => item.product_variant_id).filter(Boolean))].sort();
    if (variantIds.length) {
      await client.query("SELECT id FROM product_variants WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [variantIds]);
    }

    const output = [];
    for (const input of items) {
      const orderItem = byId.get(input.orderItemId);
      if (!orderItem?.product_variant_id) {
        const error = new Error("This order item no longer has an inventory variant"); error.statusCode = 409; throw error;
      }
      const previous = await client.query(`
        SELECT COALESCE(SUM(returned_quantity), 0)::int AS returned
        FROM inventory_returns WHERE order_item_id = $1
      `, [orderItem.id]);
      const existing = await client.query(
        "SELECT * FROM inventory_returns WHERE return_reference = $1 AND order_item_id = $2",
        [returnReference, orderItem.id]
      );
      if (existing.rows[0]) {
        const record = existing.rows[0];
        if (Number(record.returned_quantity) !== input.quantity || record.product_condition !== input.condition || record.restock_eligible !== input.restockEligible || record.reason !== input.reason) {
          const error = new Error("Return reference was already used with a different payload"); error.statusCode = 409; throw error;
        }
        output.push(record);
        continue;
      }
      if (Number(previous.rows[0].returned) + input.quantity > Number(orderItem.quantity)) {
        const error = new Error("Returned quantity exceeds the shipped quantity remaining"); error.statusCode = 409; throw error;
      }
      if (input.restockEligible && input.condition !== "SELLABLE") {
        const error = new Error("Only inspected sellable items can be restocked as available inventory"); error.statusCode = 400; throw error;
      }
      const destination = input.restockEligible ? "SELLABLE" : "UNAVAILABLE";
      const stockResult = await client.query(`
        UPDATE product_variants
        SET stock_quantity = stock_quantity + $2,
            unavailable_quantity = unavailable_quantity + $3,
            updated_at = NOW()
        WHERE id = $1
        RETURNING stock_quantity - $2 AS quantity_before, stock_quantity AS quantity_after
      `, [orderItem.product_variant_id, input.quantity, input.restockEligible ? 0 : input.quantity]);
      if (!stockResult.rows[0]) {
        const error = new Error("Product variant was not found"); error.statusCode = 404; throw error;
      }
      const inserted = await client.query(`
        INSERT INTO inventory_returns (
          return_reference, order_id, order_item_id, product_variant_id,
          returned_quantity, product_condition, restock_eligible,
          inventory_destination, reason, received_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        RETURNING *
      `, [returnReference, orderId, orderItem.id, orderItem.product_variant_id, input.quantity, input.condition,
        input.restockEligible, destination, input.reason, receivedBy]);
      await client.query(`
        INSERT INTO inventory_movements (
          product_variant_id, type, quantity, reference_type, reference_id,
          note, created_by, quantity_before, quantity_after, external_reference
        ) VALUES ($1, $2::inventory_movement_type, $3, 'RETURN', $4, $5, $6, $7, $8, $9)
      `, [orderItem.product_variant_id, input.restockEligible ? "RETURN" : "DAMAGED", input.quantity,
        inserted.rows[0].id, input.reason, receivedBy, stockResult.rows[0].quantity_before,
        stockResult.rows[0].quantity_after, returnReference]);
      output.push(inserted.rows[0]);
    }
    await client.query(`UPDATE inventory_idempotency_operations SET result_json = $3::jsonb
      WHERE actor_user_id = $1 AND operation_scope = 'RETURN_RECEIPT' AND idempotency_key = $2`,
    [receivedBy, returnReference, JSON.stringify(output)]);
    await client.query("COMMIT");
    return output;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

// Fulfillment warehouse receipt variant that participates in the caller's
// shipment transaction, so physical stock and shipment history commit together.
async function receiveShipmentReturnInTransaction(client, { shipmentId, shipmentNumber, orderId, items, receivedBy, reason }) {
  const result = [];
  const orderItems = await client.query(`SELECT oi.id,oi.product_variant_id,oi.quantity,si.quantity AS shipped_quantity
    FROM shipment_items si JOIN order_items oi ON oi.id=si.order_item_id
    WHERE si.shipment_id=$1 AND oi.order_id=$2 ORDER BY oi.product_variant_id,oi.id FOR UPDATE OF oi`, [shipmentId,orderId]);
  const byId = new Map(orderItems.rows.map((row)=>[row.id,row]));
  const variantIds = [...new Set(items.map((input)=>byId.get(input.orderItemId)?.product_variant_id).filter(Boolean))].sort();
  if (items.some((input)=>!byId.has(input.orderItemId))) throw Object.assign(new Error("Warehouse receipt item is not part of this shipment"),{statusCode:400});
  if (variantIds.length) await client.query("SELECT id FROM product_variants WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",[variantIds]);
  for (const input of items) {
    const orderItem=byId.get(input.orderItemId);
    if (!orderItem.product_variant_id) throw Object.assign(new Error("Returned order item no longer has an inventory variant"),{statusCode:409});
    const previous=await client.query("SELECT COALESCE(SUM(returned_quantity),0)::int AS quantity FROM inventory_returns WHERE order_item_id=$1 AND inventory_destination IN ('SELLABLE','UNAVAILABLE')",[input.orderItemId]);
    if(Number(previous.rows[0].quantity)+input.quantity>Number(orderItem.shipped_quantity)) throw Object.assign(new Error("Warehouse receipt exceeds quantity dispatched for this shipment"),{statusCode:409});
    if(input.restockEligible&&input.condition!=="SELLABLE") throw Object.assign(new Error("Only inspected sellable devices can return to available inventory"),{statusCode:400});
    const reference=`${shipmentNumber}-WH-RETURN`;
    const existing=await client.query("SELECT * FROM inventory_returns WHERE return_reference=$1 AND order_item_id=$2",[reference,input.orderItemId]);
    if(existing.rows[0]) throw Object.assign(new Error("This shipment item has already been received into warehouse inventory"),{statusCode:409});
    const stock=await client.query(`UPDATE product_variants SET stock_quantity=stock_quantity+$2,unavailable_quantity=unavailable_quantity+$3,updated_at=NOW()
      WHERE id=$1 RETURNING stock_quantity-$2 AS quantity_before,stock_quantity AS quantity_after`,[orderItem.product_variant_id,input.quantity,input.restockEligible?0:input.quantity]);
    if(!stock.rows[0]) throw Object.assign(new Error("Returned product variant was not found"),{statusCode:409});
    const destination=input.restockEligible?"SELLABLE":"UNAVAILABLE";
    const inventoryReturn=await client.query(`INSERT INTO inventory_returns(return_reference,order_id,order_item_id,product_variant_id,
      returned_quantity,product_condition,restock_eligible,inventory_destination,reason,received_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[reference,orderId,input.orderItemId,orderItem.product_variant_id,
      input.quantity,input.condition,input.restockEligible,destination,input.reason||reason,receivedBy]);
    await client.query(`INSERT INTO inventory_movements(product_variant_id,type,quantity,reference_type,reference_id,note,created_by,
      quantity_before,quantity_after,external_reference) VALUES($1,$2::inventory_movement_type,$3,'RETURN',$4,$5,$6,$7,$8,$9)`,
    [orderItem.product_variant_id,input.restockEligible?"RETURN":"DAMAGED",input.quantity,inventoryReturn.rows[0].id,
      input.reason||reason,receivedBy,stock.rows[0].quantity_before,stock.rows[0].quantity_after,reference]);
    result.push(inventoryReturn.rows[0]);
  }
  return result;
}

module.exports = { listReservations, expireDueReservations, receiveReturn, receiveShipmentReturnInTransaction };
