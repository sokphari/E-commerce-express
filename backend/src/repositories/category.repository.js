const pool = require("../config/database");

const categorySelect = `
  id,
  parent_id,
  name,
  slug,
  description,
  image_url,
  status,
  created_at,
  updated_at
`;

const categorySorts = {
  newest: "c.created_at DESC, c.name ASC",
  oldest: "c.created_at ASC, c.name ASC",
  name_asc: "c.name ASC",
  name_desc: "c.name DESC",
  products_desc: "product_count DESC, c.name ASC",
};

async function listCategories({ search, status, parentId, limit, offset, sort = "newest" }) {
  const values = [];
  const conditions = [];

  if (search) {
    values.push(`%${search}%`);
    conditions.push(`(c.name ILIKE $${values.length} OR c.slug ILIKE $${values.length})`);
  }

  if (status) {
    values.push(status);
    conditions.push(`c.status = $${values.length}`);
  }

  if (parentId === "root") {
    conditions.push("c.parent_id IS NULL");
  } else if (parentId) {
    values.push(parentId);
    conditions.push(`c.parent_id = $${values.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM categories c ${whereClause}`,
    values
  );
  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT c.id, c.parent_id, c.name, c.slug, c.description, c.image_url, c.status,
        c.created_at, c.updated_at, parent.name AS parent_name,
        COUNT(DISTINCT p.id)::int AS product_count,
        COUNT(DISTINCT child.id)::int AS child_count
      FROM categories c
      LEFT JOIN categories parent ON parent.id = c.parent_id
      LEFT JOIN products p ON p.category_id = c.id
      LEFT JOIN categories child ON child.parent_id = c.id
      ${whereClause}
      GROUP BY c.id, parent.name
      ORDER BY ${categorySorts[sort] || categorySorts.newest}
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
    `SELECT c.*, parent.name AS parent_name,
      (SELECT COUNT(*)::int FROM products p WHERE p.category_id = c.id) AS product_count,
      (SELECT COUNT(*)::int FROM categories child WHERE child.parent_id = c.id) AS child_count
     FROM categories c LEFT JOIN categories parent ON parent.id = c.parent_id WHERE c.id = $1`,
    [id]
  );
  return result.rows[0] || null;
}

async function isDescendant(candidateId, ancestorId, queryable = pool) {
  const result = await queryable.query(
    `WITH RECURSIVE descendants AS (
      SELECT id FROM categories WHERE parent_id = $1
      UNION
      SELECT child.id FROM categories child JOIN descendants parent ON child.parent_id = parent.id
    ) SELECT EXISTS (SELECT 1 FROM descendants WHERE id = $2) AS found`,
    [ancestorId, candidateId]
  );
  return result.rows[0].found;
}

async function findBySlug(slug) {
  const result = await pool.query(`SELECT ${categorySelect} FROM categories WHERE slug = $1`, [
    slug,
  ]);
  return result.rows[0] || null;
}

async function createCategory({ parentId, name, slug, description, imageUrl, status }) {
  const result = await pool.query(
    `
      INSERT INTO categories (parent_id, name, slug, description, image_url, status)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING ${categorySelect}
    `,
    [parentId || null, name, slug, description || null, imageUrl || null, status || "ACTIVE"]
  );

  return result.rows[0];
}

async function updateCategory(id, values) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('phonehub-category-hierarchy'))");
    const existing = await client.query("SELECT parent_id FROM categories WHERE id = $1 FOR UPDATE", [id]);
    if (!existing.rowCount) {
      await client.query("COMMIT");
      return null;
    }
    const parentChanged = Object.prototype.hasOwnProperty.call(values, "parentId")
      && values.parentId !== existing.rows[0].parent_id;
    if (parentChanged && values.parentId) {
      if (values.parentId === id || await isDescendant(values.parentId, id, client)) {
        const error = new Error("A category cannot be moved under itself or one of its descendants");
        error.statusCode = 400;
        throw error;
      }
      const parent = await client.query("SELECT status FROM categories WHERE id = $1", [values.parentId]);
      if (!parent.rowCount) {
        const error = new Error("Parent category not found");
        error.statusCode = 404;
        throw error;
      }
      if (parent.rows[0].status !== "ACTIVE") {
        const error = new Error("A child category must use an active parent");
        error.statusCode = 400;
        throw error;
      }
    }
    const result = await client.query(
      `UPDATE categories SET
        parent_id = CASE WHEN $8 THEN $2 ELSE parent_id END,
        name = COALESCE($3, name), slug = COALESCE($4, slug),
        description = COALESCE($5, description), image_url = COALESCE($6, image_url),
        status = COALESCE($7, status), updated_at = NOW()
       WHERE id = $1 RETURNING ${categorySelect}`,
      [id, values.parentId, values.name, values.slug, values.description, values.imageUrl,
        values.status, Object.prototype.hasOwnProperty.call(values, "parentId")]
    );
    await client.query("COMMIT");
    return result.rows[0] || null;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function archiveCategory(id) {
  const result = await pool.query(
    `
      UPDATE categories
      SET status = 'ARCHIVED', updated_at = NOW()
      WHERE id = $1
      RETURNING ${categorySelect}
    `,
    [id]
  );

  return result.rows[0] || null;
}

module.exports = {
  listCategories,
  findById,
  isDescendant,
  findBySlug,
  createCategory,
  updateCategory,
  archiveCategory,
};
