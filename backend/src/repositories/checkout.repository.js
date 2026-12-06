const pool = require("../config/database");
const env = require("../config/env");
const { randomUUID } = require("node:crypto");
const { createHash } = require("node:crypto");

function buildOrderNumber() {
  const date = new Date();
  const yyyymmdd = date.toISOString().slice(0, 10).replace(/-/g, "");
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `PH-${yyyymmdd}-${random}`;
}

function toCents(value) {
  const match = String(value).match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw Object.assign(new Error("Product price must have at most two decimal places"), { statusCode: 409 });
  return BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0"));
}

function fromCents(value) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

function merchantScope(provider, merchant) {
  if (!provider && !merchant) return "legacy";
  return createHash("sha256").update(`${String(provider || "").trim().toLowerCase()}\0${String(merchant || "").trim().toLowerCase()}`).digest("hex");
}

function getEffectivePrice(row) {
  return toCents(row.effective_price ?? row.sale_price ?? row.price);
}

function buildVariantDescription(row) {
  return [row.color, row.storage, row.ram].filter(Boolean).join(" / ") || null;
}

async function checkout({ userId, address, paymentMethod, notes, idempotencyKey }) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const fingerprint=createHash("sha256").update(JSON.stringify({address,paymentMethod,notes:notes||null})).digest("hex");
    const inserted=await client.query(`INSERT INTO checkout_idempotency(user_id,idempotency_key,request_fingerprint)
      VALUES($1,$2,$3) ON CONFLICT(user_id,idempotency_key) DO NOTHING RETURNING id`,[userId,idempotencyKey,fingerprint]);
    if(!inserted.rowCount){
      const old=await client.query("SELECT request_fingerprint,order_id,payment_id FROM checkout_idempotency WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE",[userId,idempotencyKey]);
      if(old.rows[0].request_fingerprint!==fingerprint){const error=new Error("Checkout idempotency key was reused with different information");error.statusCode=409;throw error;}
      if(!old.rows[0].order_id){const error=new Error("Checkout is still processing");error.statusCode=409;throw error;}
      const order=await client.query("SELECT * FROM orders WHERE id=$1",[old.rows[0].order_id]);
      const items=await client.query("SELECT * FROM order_items WHERE order_id=$1 ORDER BY id",[old.rows[0].order_id]);
      const payment=await client.query("SELECT * FROM payments WHERE id=$1",[old.rows[0].payment_id]);
      await client.query("COMMIT");
      return{order:order.rows[0],items:items.rows,payment:payment.rows[0],replayed:true};
    }
    let paymentMethodConfig=null;

    if (paymentMethod === "BANK_TRANSFER") {
      const method = await client.query("SELECT 1 FROM payment_methods WHERE code=$1 AND is_supported AND status='ACTIVE'", [paymentMethod]);
      if (!method.rowCount) {
        const error = new Error("Bank transfer is not currently configured"); error.statusCode = 409; throw error;
      }
    }
    if(paymentMethod==="KHQR_STATIC"){
      const configured=await client.query("SELECT * FROM payment_methods WHERE code=$1 AND is_supported AND status='ACTIVE' FOR SHARE",[paymentMethod]);
      paymentMethodConfig=configured.rows[0];
      if(!paymentMethodConfig||!paymentMethodConfig.qr_image_key||!paymentMethodConfig.merchant_account_name||!paymentMethodConfig.provider_name||!paymentMethodConfig.customer_instructions){const error=new Error("KHQR payment is not currently configured");error.statusCode=409;throw error;}
      if(paymentMethodConfig.currency!=="USD"){const error=new Error("KHQR currency must match the store’s USD product prices");error.statusCode=409;throw error;}
    }
    const submissionDeadline=paymentMethodConfig?new Date(Date.now()+Number(paymentMethodConfig.submission_window_minutes)*60_000):null;
    const reservationExpiresAt=paymentMethodConfig?new Date(submissionDeadline.getTime()+Number(paymentMethodConfig.verification_window_minutes)*60_000):null;

    // Serialize checkout attempts for one cart. The second request reads the
    // cart items after the first commits and sees the cleared cart.
    const cartResult = await client.query("SELECT id FROM carts WHERE user_id = $1 FOR UPDATE", [userId]);
    const cart = cartResult.rows[0];

    if (!cart) {
      const error = new Error("Cart is empty");
      error.statusCode = 400;
      throw error;
    }

    // Acquire all variant locks before reading reservation totals. The second
    // statement gets a fresh READ COMMITTED snapshot after any lock wait.
    await client.query(`
      SELECT v.id
      FROM cart_items ci JOIN product_variants v ON v.id = ci.product_variant_id
      WHERE ci.cart_id = $1
      ORDER BY v.id
      FOR UPDATE OF v
    `, [cart.id]);

    const itemResult = await client.query(
      `
        SELECT
          ci.id AS cart_item_id,
          ci.quantity,
          v.id AS product_variant_id,
          v.product_id,
          v.sku,
          v.color,
          v.storage,
          v.ram,
          v.price,
          v.sale_price,
          CASE WHEN v.sale_price IS NOT NULL AND (v.sale_price_expires_at IS NULL OR v.sale_price_expires_at > NOW()) THEN v.sale_price ELSE v.price END AS effective_price,
          v.stock_quantity,
          v.unavailable_quantity,
          v.status AS variant_status,
          p.name AS product_name,
          (SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id
            ORDER BY pi.is_primary DESC,pi.sort_order ASC,pi.created_at ASC LIMIT 1) AS product_image_url,
          p.status AS product_status,
          p.brand_id,
          p.category_id,
          (SELECT jsonb_build_object('id',rp.id,'name',rp.name,'version',rp.policy_version,'returnWindowDays',rp.return_window_days,'eligibleReasons',rp.eligible_reasons,'eligibleResolutions',rp.eligible_resolutions,'conditionRequirements',rp.condition_requirements,'refundShippingFee',rp.refund_shipping_fee,'customerPaysReturnShipping',rp.customer_pays_return_shipping,'evidenceRequired',rp.evidence_required)
            FROM return_policies rp WHERE rp.active AND (rp.product_id=p.id OR rp.brand_id=p.brand_id OR rp.category_id=p.category_id)
            ORDER BY CASE WHEN rp.product_id IS NOT NULL THEN 1 WHEN rp.brand_id IS NOT NULL THEN 2 ELSE 3 END,rp.updated_at DESC LIMIT 1) AS return_policy_snapshot,
          (SELECT jsonb_build_object('id',wp.id,'name',wp.name,'version',wp.policy_version,'provider',wp.provider,'durationDays',wp.duration_days,'startPolicy',wp.start_policy,'coverage',wp.coverage,'exclusions',wp.exclusions,'evidenceRequired',wp.evidence_required,'repairEligible',wp.repair_eligible,'replacementEligible',wp.replacement_eligible)
            FROM warranty_policies wp WHERE wp.active AND (wp.product_id=p.id OR wp.brand_id=p.brand_id OR wp.category_id=p.category_id)
            ORDER BY CASE WHEN wp.product_id IS NOT NULL THEN 1 WHEN wp.brand_id IS NOT NULL THEN 2 ELSE 3 END,wp.updated_at DESC LIMIT 1) AS warranty_policy_snapshot,
          COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'), 0)::int AS reserved_quantity
        FROM cart_items ci
        JOIN product_variants v ON v.id = ci.product_variant_id
        JOIN products p ON p.id = v.product_id
        WHERE ci.cart_id = $1
        ORDER BY v.id, ci.created_at
      `,
      [cart.id]
    );

    const items = itemResult.rows;

    if (items.length === 0) {
      const error = new Error("Cart is empty");
      error.statusCode = 400;
      throw error;
    }

    let subtotalCents = 0n;

    for (const item of items) {
      if (item.product_status !== "ACTIVE") {
        const error = new Error(`Product is not active: ${item.product_name}`);
        error.statusCode = 400;
        throw error;
      }

      if (item.variant_status !== "ACTIVE") {
        const error = new Error(`Product variant is not active: ${item.sku}`);
        error.statusCode = 400;
        throw error;
      }

      const availableQuantity = Number(item.stock_quantity) - Number(item.unavailable_quantity || 0) - Number(item.reserved_quantity || 0);
      if (item.quantity > availableQuantity) {
        const error = new Error(`Insufficient stock for SKU ${item.sku}`);
        error.statusCode = 400;
        throw error;
      }

      subtotalCents += getEffectivePrice(item) * BigInt(item.quantity);
    }

    const subtotal = fromCents(subtotalCents);
    const discountAmount = "0.00";
    const shippingFee = "0.00";
    const taxAmount = "0.00";
    const totalAmount = fromCents(subtotalCents);
    // No gateway is integrated yet. All payments remain pending until verified collection.
    const paymentStatus = "PENDING";
    const orderNumber = buildOrderNumber();

    const orderResult = await client.query(
      `
        INSERT INTO orders (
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
          inventory_mode,
          notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING', 'RESERVED', $10)
        RETURNING *
      `,
      [
        userId,
        orderNumber,
        JSON.stringify(address),
        subtotal,
        discountAmount,
        shippingFee,
        taxAmount,
        totalAmount,
        paymentStatus,
        notes || null,
      ]
    );

    const order = orderResult.rows[0];
    const orderItems = [];

    for (const item of items) {
      const unitPriceCents = getEffectivePrice(item);
      const lineTotalCents = unitPriceCents * BigInt(item.quantity);

      const orderItemResult = await client.query(
        `
          INSERT INTO order_items (
            order_id,
            product_id,
            product_variant_id,
            product_name,
            image_url,
            sku,
            variant_description,
            unit_price,
            quantity,
            line_total,
            return_policy_snapshot,
            warranty_policy_snapshot
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb)
          RETURNING *
        `,
        [
          order.id,
          item.product_id,
          item.product_variant_id,
          item.product_name,
          item.product_image_url,
          item.sku,
          buildVariantDescription(item),
          fromCents(unitPriceCents),
          item.quantity,
          fromCents(lineTotalCents),
          item.return_policy_snapshot ? JSON.stringify(item.return_policy_snapshot) : null,
          item.warranty_policy_snapshot ? JSON.stringify(item.warranty_policy_snapshot) : null,
        ]
      );

      orderItems.push(orderItemResult.rows[0]);

      const expiresAt = paymentMethod === "CASH_ON_DELIVERY"
        ? null
        : reservationExpiresAt || new Date(Date.now() + env.inventoryReservationMinutes * 60_000);
      await client.query(
        `INSERT INTO inventory_reservations (order_id, order_item_id, product_variant_id, reserved_quantity, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, orderItems.at(-1).id, item.product_variant_id, item.quantity, expiresAt]
      );
    }

    const paymentId = randomUUID();
    const paymentReference = `PAY-${new Date().toISOString().slice(0,10).replaceAll("-","")}-${paymentId.slice(0,8).toUpperCase()}`;
    const merchantAccountKey = paymentMethodConfig ? merchantScope(paymentMethodConfig.provider_name, paymentMethodConfig.merchant_account_name) : "legacy";
    const attemptKey = randomUUID();
    const paymentResult = await client.query(
      `
        INSERT INTO payments (
          id,
          order_id,
          payment_reference,
          payment_method,
          transaction_reference,
          amount,
          status,
          paid_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
      `,
      [
        paymentId,
        order.id,
        paymentReference,
        paymentMethod,
        `${paymentMethod}-${order.order_number}`,
        totalAmount,
        paymentStatus,
        paymentStatus === "PAID" ? new Date() : null,
      ]
    );

    if (paymentMethodConfig) await client.query("UPDATE payments SET external_reference_scope=$2 WHERE id=$1", [paymentId, merchantAccountKey]);

    await client.query(`INSERT INTO payment_attempts(payment_id,attempt_number,method_code,status,requested_amount,currency,idempotency_key,destination_snapshot,submission_deadline,merchant_account_key)
      VALUES($1,1,$2,'PENDING',$3,'USD',$4,$5::jsonb,$6,$7)`,[paymentId,paymentMethod,totalAmount,attemptKey,JSON.stringify(paymentMethodConfig?{merchantName:paymentMethodConfig.merchant_account_name,providerName:paymentMethodConfig.provider_name,qrImageKey:paymentMethodConfig.qr_image_key,instructions:paymentMethodConfig.customer_instructions,currency:paymentMethodConfig.currency}:{}),submissionDeadline,merchantAccountKey]);
    await client.query(`INSERT INTO payment_events(payment_id,event_type,to_status,amount,currency,reason,idempotency_key,metadata)
      VALUES($1,'PAYMENT_INITIATED','PENDING',$2,'USD','Payment obligation created at checkout',$3,$4::jsonb)`,
      [paymentId,totalAmount,attemptKey,JSON.stringify({paymentMethod,orderNumber:order.order_number})]);

    await client.query("DELETE FROM cart_items WHERE cart_id = $1", [cart.id]);

    await client.query("UPDATE checkout_idempotency SET order_id=$3,payment_id=$4 WHERE user_id=$1 AND idempotency_key=$2",[userId,idempotencyKey,order.id,paymentId]);

    await client.query("COMMIT");

    return {
      order,
      items: orderItems,
      payment: paymentResult.rows[0],
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  checkout,
};
