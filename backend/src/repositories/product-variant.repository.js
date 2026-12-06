const pool = require("../config/database");
const { createHash } = require("node:crypto");

const variantSelect = `
  v.id,
  v.product_id,
  v.sku,
  v.color,
  v.storage,
  v.ram,
  v.price,
  v.sale_price,
  v.sale_price_expires_at,
  CASE WHEN v.sale_price IS NOT NULL AND (v.sale_price_expires_at IS NULL OR v.sale_price_expires_at > NOW()) THEN v.sale_price ELSE v.price END AS effective_price,
  v.stock_quantity,
  v.unavailable_quantity,
  COALESCE(reserved.reserved_quantity, 0)::int AS reserved_quantity,
  (v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.reserved_quantity, 0))::int AS available_quantity,
  v.low_stock_threshold,
  v.status,
  v.barcode,
  v.weight,
  v.condition,
  v.created_at,
  v.updated_at,
  p.name AS product_name,
  p.slug AS product_slug,
  p.status AS product_status,
  p.deleted_at AS product_deleted_at,
  b.name AS brand_name,
  c.name AS category_name,
  image.image_url
`;

const variantSorts = {
  newest: "v.created_at DESC",
  name_asc: "p.name ASC, v.sku ASC",
  name_desc: "p.name DESC, v.sku ASC",
  stock_asc: "available_quantity ASC, p.name ASC",
  stock_desc: "available_quantity DESC, p.name ASC",
  updated: "v.updated_at DESC",
};

async function listVariants({ productId, status, lowStockOnly, stockStatus, search, sort = "newest", limit, offset }) {
  const values = [];
  const conditions = [];

  if (productId) {
    values.push(productId);
    conditions.push(`v.product_id = $${values.length}`);
  }

  if (status) {
    values.push(status);
    conditions.push(`v.status = $${values.length}`);
  }

  if (lowStockOnly) {
    conditions.push("(v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.reserved_quantity, 0)) <= v.low_stock_threshold");
  }

  if (stockStatus === "OUT_OF_STOCK") conditions.push("(v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.reserved_quantity, 0)) <= 0");
  if (stockStatus === "LOW_STOCK") conditions.push("(v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.reserved_quantity, 0)) > 0 AND (v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.reserved_quantity, 0)) <= v.low_stock_threshold");
  if (stockStatus === "IN_STOCK") conditions.push("(v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.reserved_quantity, 0)) > v.low_stock_threshold");
  if (search) {
    values.push(`%${search}%`);
    conditions.push(`(p.name ILIKE $${values.length} OR v.sku ILIKE $${values.length} OR b.name ILIKE $${values.length} OR v.barcode ILIKE $${values.length})`);
  }
  conditions.push("p.deleted_at IS NULL");

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT ${variantSelect}, COUNT(*) OVER()::int AS total_count
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (SELECT SUM(ir.reserved_quantity)::int AS reserved_quantity FROM inventory_reservations ir WHERE ir.product_variant_id = v.id AND ir.status = 'ACTIVE') reserved ON TRUE
      LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id = p.id AND is_primary = TRUE ORDER BY sort_order, created_at LIMIT 1) image ON TRUE
      ${whereClause}
      ORDER BY ${variantSorts[sort] || variantSorts.newest}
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

async function getInventoryStats() {
  const result = await pool.query(`
    SELECT COUNT(DISTINCT p.id)::int AS total_products,
      COUNT(v.id)::int AS total_variants,
      COALESCE(SUM(v.stock_quantity), 0)::bigint AS total_stock_units,
      COALESCE(SUM(v.unavailable_quantity), 0)::bigint AS unavailable_stock_units,
      COALESCE(SUM(reserved.reserved_quantity), 0)::bigint AS reserved_stock_units,
      COALESCE(SUM(v.stock_quantity - v.unavailable_quantity - reserved.reserved_quantity), 0)::bigint AS available_stock_units,
      COUNT(v.id) FILTER (WHERE v.stock_quantity - v.unavailable_quantity - reserved.reserved_quantity > 0 AND v.stock_quantity - v.unavailable_quantity - reserved.reserved_quantity <= v.low_stock_threshold)::int AS low_stock_variants,
      COUNT(v.id) FILTER (WHERE v.stock_quantity - v.unavailable_quantity - reserved.reserved_quantity <= 0)::int AS out_of_stock_variants
    FROM products p
    LEFT JOIN product_variants v ON v.product_id = p.id
    LEFT JOIN LATERAL (SELECT COALESCE(SUM(ir.reserved_quantity),0)::int AS reserved_quantity FROM inventory_reservations ir WHERE ir.product_variant_id = v.id AND ir.status='ACTIVE') reserved ON TRUE
    WHERE p.deleted_at IS NULL
  `);
  return result.rows[0];
}

async function findById(id) {
  const result = await pool.query(
    `
      SELECT ${variantSelect}
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (SELECT SUM(ir.reserved_quantity)::int AS reserved_quantity FROM inventory_reservations ir WHERE ir.product_variant_id = v.id AND ir.status = 'ACTIVE') reserved ON TRUE
      LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id = p.id AND is_primary = TRUE ORDER BY sort_order, created_at LIMIT 1) image ON TRUE
      WHERE v.id = $1
    `,
    [id]
  );

  return result.rows[0] || null;
}

async function findBySku(sku) {
  const result = await pool.query(
    `
      SELECT ${variantSelect}
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (SELECT SUM(ir.reserved_quantity)::int AS reserved_quantity FROM inventory_reservations ir WHERE ir.product_variant_id = v.id AND ir.status = 'ACTIVE') reserved ON TRUE
      LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id = p.id AND is_primary = TRUE ORDER BY sort_order, created_at LIMIT 1) image ON TRUE
      WHERE v.sku = $1
    `,
    [sku]
  );

  return result.rows[0] || null;
}

async function createVariant({
  productId,
  sku,
  color,
  storage,
  ram,
  price,
  salePrice,
  salePriceExpiresAt,
  stockQuantity,
  lowStockThreshold,
  status,
  barcode,
  weight,
  condition,
  createdBy,
}) {
  const client = await pool.connect();
  let variantId;
  try {
    await client.query("BEGIN");
    const result = await client.query(
    `
      INSERT INTO product_variants (
        product_id,
        sku,
        color,
        storage,
        ram,
        price,
        sale_price,
        sale_price_expires_at,
        stock_quantity,
        low_stock_threshold,
        status,
        barcode,
        weight,
        condition
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      RETURNING id
    `,
      [
      productId,
      sku,
      color || null,
      storage || null,
      ram || null,
      price,
      salePrice ?? null,
      salePriceExpiresAt ?? null,
      stockQuantity ?? 0,
      lowStockThreshold ?? 5,
      status || "ACTIVE",
      barcode || null,
      weight ?? null,
      condition || null,
      ]
    );
    variantId = result.rows[0].id;
    if (Number(stockQuantity || 0) > 0) {
      await client.query(
        `INSERT INTO inventory_movements (product_variant_id, type, quantity, reference_type, note, created_by, quantity_before, quantity_after, external_reference)
         VALUES ($1, 'STOCK_IN', $2, 'ADMIN_INITIAL_STOCK', 'Initial stock received', $3, 0, $2, 'Initial stock')`,
        [variantId, stockQuantity, createdBy || null]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
  return findById(variantId);
}

async function adjustStock(id, { delta, note, type, referenceCode, idempotencyKey }, createdBy) {
  const client = await pool.connect();
  const fingerprint = createHash("sha256").update(JSON.stringify({
    variantId: id, delta, note, type: type || (delta > 0 ? "STOCK_IN" : "ADJUSTMENT"), referenceCode,
  })).digest("hex");
  try {
    await client.query("BEGIN");
    const claimed = await client.query(`
      INSERT INTO inventory_idempotency_operations (actor_user_id, operation_scope, idempotency_key, request_fingerprint)
      VALUES ($1, 'MANUAL_ADJUSTMENT', $2, $3)
      ON CONFLICT (actor_user_id, operation_scope, idempotency_key) DO NOTHING
      RETURNING id
    `, [createdBy, idempotencyKey, fingerprint]);
    if (!claimed.rows[0]) {
      const previous = await client.query(`
        SELECT request_fingerprint, result_json FROM inventory_idempotency_operations
        WHERE actor_user_id = $1 AND operation_scope = 'MANUAL_ADJUSTMENT' AND idempotency_key = $2
        FOR UPDATE
      `, [createdBy, idempotencyKey]);
      if (previous.rows[0]?.request_fingerprint !== fingerprint) {
        const error = new Error("Idempotency key was already used for a different inventory adjustment"); error.statusCode = 409; throw error;
      }
      if (!previous.rows[0]?.result_json) {
        const error = new Error("Inventory adjustment with this idempotency key is still processing"); error.statusCode = 409; throw error;
      }
      await client.query("COMMIT");
      return previous.rows[0].result_json;
    }

    const current = await client.query("SELECT id, stock_quantity, unavailable_quantity FROM product_variants WHERE id = $1 FOR UPDATE", [id]);
    if (!current.rows[0]) {
      const error = new Error("Variant not found");
      error.statusCode = 404;
      throw error;
    }
    const reserved = await client.query("SELECT COALESCE(SUM(reserved_quantity),0)::int AS quantity FROM inventory_reservations WHERE product_variant_id = $1 AND status = 'ACTIVE'", [id]);
    const minimumStock = Number(current.rows[0].unavailable_quantity) + Number(reserved.rows[0].quantity);
    if (Number(current.rows[0].stock_quantity) + Number(delta) < minimumStock) {
      const error = new Error("Stock adjustment cannot reduce inventory below reserved or unavailable stock");
      error.statusCode = 400;
      throw error;
    }
    const updated = await client.query(`UPDATE product_variants SET stock_quantity = stock_quantity + $2, updated_at = NOW()
      WHERE id = $1 RETURNING id, stock_quantity - $2 AS quantity_before, stock_quantity AS quantity_after`, [id, delta]);
    const variantId = updated.rows[0].id;
    await client.query(
      `INSERT INTO inventory_movements (product_variant_id, type, quantity, reference_type, note, created_by, quantity_before, quantity_after, external_reference)
       VALUES ($1, $2::inventory_movement_type, $3, 'ADMIN_MANUAL', $4, $5, $6, $7, $8)`,
      [variantId, type || (delta > 0 ? "STOCK_IN" : "ADJUSTMENT"), Math.abs(delta), note, createdBy,
        updated.rows[0].quantity_before, updated.rows[0].quantity_after, referenceCode]
    );
    const variantResult = await client.query(`
      SELECT ${variantSelect}
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (SELECT SUM(ir.reserved_quantity)::int AS reserved_quantity FROM inventory_reservations ir WHERE ir.product_variant_id = v.id AND ir.status = 'ACTIVE') reserved ON TRUE
      LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id = p.id AND is_primary = TRUE ORDER BY sort_order, created_at LIMIT 1) image ON TRUE
      WHERE v.id = $1
    `, [variantId]);
    await client.query(`UPDATE inventory_idempotency_operations SET result_json = $3::jsonb WHERE actor_user_id = $1 AND operation_scope = 'MANUAL_ADJUSTMENT' AND idempotency_key = $2`, [createdBy, idempotencyKey, JSON.stringify(variantResult.rows[0])]);
    await client.query("COMMIT");
    return variantResult.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function updateVariant(id, values) {
  const result = await pool.query(
    `
      UPDATE product_variants
      SET
        sku = COALESCE($2, sku),
        color = COALESCE($3, color),
        storage = COALESCE($4, storage),
        ram = COALESCE($5, ram),
        price = COALESCE($6, price),
        sale_price = COALESCE($7, sale_price),
        stock_quantity = COALESCE($8, stock_quantity),
        low_stock_threshold = COALESCE($9, low_stock_threshold),
        status = COALESCE($10, status),
        barcode = COALESCE($11, barcode),
        weight = COALESCE($12, weight),
        condition = COALESCE($13, condition),
        sale_price_expires_at = CASE WHEN $14 THEN $15::timestamptz ELSE sale_price_expires_at END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [
      id,
      values.sku,
      values.color,
      values.storage,
      values.ram,
      values.price,
      values.salePrice,
      values.stockQuantity,
      values.lowStockThreshold,
      values.status,
      values.barcode,
      values.weight,
      values.condition,
      Object.prototype.hasOwnProperty.call(values, "salePriceExpiresAt"),
      values.salePriceExpiresAt ?? null,
    ]
  );

  if (!result.rows[0]) return null;
  return findById(result.rows[0].id);
}

async function archiveVariant(id) {
  const result = await pool.query(
    `
      UPDATE product_variants
      SET status = 'INACTIVE', updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [id]
  );

  if (!result.rows[0]) return null;
  return findById(result.rows[0].id);
}

module.exports = {
  listVariants,
  getInventoryStats,
  findById,
  findBySku,
  createVariant,
  adjustStock,
  updateVariant,
  archiveVariant,
};
