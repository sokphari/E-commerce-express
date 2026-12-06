const pool = require("../config/database");

const movementSelect = `
  im.id,
  im.product_variant_id,
  im.type,
  im.quantity,
  im.reference_type,
  im.reference_id,
  im.note,
  im.created_by,
  im.created_at,
  im.quantity_before,
  im.quantity_after,
  im.external_reference,
  v.sku,
  v.color,
  v.storage,
  v.ram,
  p.id AS product_id,
  p.name AS product_name,
  p.slug AS product_slug,
  u.first_name AS actor_first_name,
  u.last_name AS actor_last_name
`;

const movementSorts = { newest: "im.created_at DESC", oldest: "im.created_at ASC" };

async function listMovements({ productVariantId, type, referenceType, referenceId, search, createdFrom, createdTo, sort = "newest", limit, offset }) {
  const values = [];
  const conditions = [];

  if (productVariantId) {
    values.push(productVariantId);
    conditions.push(`im.product_variant_id = $${values.length}`);
  }

  if (type) {
    values.push(type);
    conditions.push(`im.type = $${values.length}`);
  }

  if (referenceType) {
    values.push(referenceType);
    conditions.push(`im.reference_type = $${values.length}`);
  }

  if (referenceId) {
    values.push(referenceId);
    conditions.push(`im.reference_id = $${values.length}`);
  }

  if (search) {
    values.push(`%${search}%`);
    conditions.push(`(p.name ILIKE $${values.length} OR v.sku ILIKE $${values.length} OR COALESCE(im.external_reference, '') ILIKE $${values.length} OR COALESCE(im.note, '') ILIKE $${values.length})`);
  }
  if (createdFrom) { values.push(createdFrom); conditions.push(`im.created_at >= $${values.length}::date`); }
  if (createdTo) { values.push(createdTo); conditions.push(`im.created_at < ($${values.length}::date + INTERVAL '1 day')`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT ${movementSelect}, COUNT(*) OVER()::int AS total_count
      FROM inventory_movements im
      JOIN product_variants v ON v.id = im.product_variant_id
      JOIN products p ON p.id = v.product_id
      LEFT JOIN users u ON u.id = im.created_by
      ${whereClause}
      ORDER BY ${movementSorts[sort] || movementSorts.newest}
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

module.exports = {
  listMovements,
};
