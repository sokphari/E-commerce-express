const pool = require("../config/database");

const brandSelect = `
  id,
  name,
  slug,
  description,
  logo_url,
  status,
  created_at,
  updated_at
`;

const brandSorts = {
  newest: "b.created_at DESC, b.name ASC",
  oldest: "b.created_at ASC, b.name ASC",
  name_asc: "b.name ASC",
  name_desc: "b.name DESC",
  products_desc: "product_count DESC, b.name ASC",
};

async function listBrands({ search, status, limit, offset, sort = "newest" }) {
  const values = [];
  const conditions = [];

  if (search) {
    values.push(`%${search}%`);
    conditions.push(`(b.name ILIKE $${values.length} OR b.slug ILIKE $${values.length})`);
  }

  if (status) {
    values.push(status);
    conditions.push(`b.status = $${values.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM brands b ${whereClause}`,
    values
  );
  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT b.id, b.name, b.slug, b.description, b.logo_url, b.status,
        b.created_at, b.updated_at, COUNT(p.id)::int AS product_count
      FROM brands b
      LEFT JOIN products p ON p.brand_id = b.id
      ${whereClause}
      GROUP BY b.id
      ORDER BY ${brandSorts[sort] || brandSorts.newest}
      LIMIT ${limitPlaceholder}
      OFFSET ${offsetPlaceholder}
    `,
    values
  );

  return {
    rows: result.rows,
    total: countResult.rows[0]?.total || 0,
  };
}

async function findById(id) {
  const result = await pool.query(
    `SELECT b.*, (SELECT COUNT(*)::int FROM products p WHERE p.brand_id = b.id) AS product_count
     FROM brands b WHERE b.id = $1`, [id]
  );
  return result.rows[0] || null;
}

async function findBySlug(slug) {
  const result = await pool.query(`SELECT ${brandSelect} FROM brands WHERE slug = $1`, [slug]);
  return result.rows[0] || null;
}

async function createBrand({ name, slug, description, logoUrl, status }) {
  const result = await pool.query(
    `
      INSERT INTO brands (name, slug, description, logo_url, status)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING ${brandSelect}
    `,
    [name, slug, description || null, logoUrl || null, status || "ACTIVE"]
  );

  return result.rows[0];
}

async function updateBrand(id, values) {
  const result = await pool.query(
    `
      UPDATE brands
      SET
        name = COALESCE($2, name),
        slug = COALESCE($3, slug),
        description = COALESCE($4, description),
        logo_url = COALESCE($5, logo_url),
        status = COALESCE($6, status),
        updated_at = NOW()
      WHERE id = $1
      RETURNING ${brandSelect}
    `,
    [
      id,
      values.name,
      values.slug,
      values.description,
      values.logoUrl,
      values.status,
    ]
  );

  return result.rows[0] || null;
}

async function archiveBrand(id) {
  const result = await pool.query(
    `
      UPDATE brands
      SET status = 'ARCHIVED', updated_at = NOW()
      WHERE id = $1
      RETURNING ${brandSelect}
    `,
    [id]
  );

  return result.rows[0] || null;
}

module.exports = {
  listBrands,
  findById,
  findBySlug,
  createBrand,
  updateBrand,
  archiveBrand,
};
