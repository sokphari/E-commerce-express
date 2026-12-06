const pool = require("../config/database");

const reviewSelect = `
  r.id,
  r.user_id,
  r.product_id,
  r.rating,
  r.comment,
  r.status,
  r.created_at,
  r.updated_at,
  u.first_name,
  u.last_name,
  p.name AS product_name,
  p.slug AS product_slug,
  image.image_url AS product_image_url,
  EXISTS(SELECT 1 FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.user_id=r.user_id AND oi.product_id=r.product_id AND o.order_status='DELIVERED') AS verified_purchase
`;

async function listReviews({ productId, userId, status, search, rating, createdFrom, createdTo, sort = "newest", limit, offset }) {
  const values = [];
  const conditions = [];

  if (productId) {
    values.push(productId);
    conditions.push(`r.product_id = $${values.length}`);
  }

  if (userId) {
    values.push(userId);
    conditions.push(`r.user_id = $${values.length}`);
  }

  if (status) {
    values.push(status);
    conditions.push(`r.status = $${values.length}`);
  }
  if (rating) { values.push(rating); conditions.push(`r.rating=$${values.length}`); }
  if (search) { values.push(`%${search}%`); conditions.push(`(p.name ILIKE $${values.length} OR u.email ILIKE $${values.length} OR u.first_name ILIKE $${values.length} OR u.last_name ILIKE $${values.length} OR COALESCE(r.comment,'') ILIKE $${values.length})`); }
  if (createdFrom) { values.push(createdFrom); conditions.push(`r.created_at >= $${values.length}::date`); }
  if (createdTo) { values.push(createdTo); conditions.push(`r.created_at < ($${values.length}::date + INTERVAL '1 day')`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT ${reviewSelect}, COUNT(*) OVER()::int AS total_count
      FROM reviews r
      JOIN users u ON u.id = r.user_id
      JOIN products p ON p.id = r.product_id
      LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id=p.id AND is_primary=TRUE ORDER BY sort_order,created_at LIMIT 1) image ON TRUE
      ${whereClause}
      ORDER BY ${({newest:"r.created_at DESC",oldest:"r.created_at ASC",rating_high:"r.rating DESC,r.created_at DESC",rating_low:"r.rating ASC,r.created_at DESC"})[sort]||"r.created_at DESC"}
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

async function findById(id) {
  const result = await pool.query(
    `
      SELECT ${reviewSelect}
      FROM reviews r
      JOIN users u ON u.id = r.user_id
      JOIN products p ON p.id = r.product_id
      LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id=p.id AND is_primary=TRUE ORDER BY sort_order,created_at LIMIT 1) image ON TRUE
      WHERE r.id = $1
    `,
    [id]
  );

  return result.rows[0] || null;
}

async function findByUserAndProduct(userId, productId) {
  const result = await pool.query(
    `
      SELECT ${reviewSelect}
      FROM reviews r
      JOIN users u ON u.id = r.user_id
      JOIN products p ON p.id = r.product_id
      LEFT JOIN LATERAL (SELECT image_url FROM product_images WHERE product_id=p.id AND is_primary=TRUE ORDER BY sort_order,created_at LIMIT 1) image ON TRUE
      WHERE r.user_id = $1
        AND r.product_id = $2
    `,
    [userId, productId]
  );

  return result.rows[0] || null;
}

async function hasDeliveredPurchase(userId, productId) {
  const result = await pool.query(
    `
      SELECT 1
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE o.user_id = $1
        AND oi.product_id = $2
        AND o.order_status = 'DELIVERED'
      LIMIT 1
    `,
    [userId, productId]
  );

  return Boolean(result.rows[0]);
}

async function createReview({ userId, productId, rating, comment }) {
  const result = await pool.query(
    `
      INSERT INTO reviews (user_id, product_id, rating, comment)
      VALUES ($1, $2, $3, $4)
      RETURNING id
    `,
    [userId, productId, rating, comment || null]
  );

  return findById(result.rows[0].id);
}

async function updateReview(id, { rating, comment }) {
  const result = await pool.query(
    `
      UPDATE reviews
      SET
        rating = COALESCE($2, rating),
        comment = COALESCE($3, comment),
        status = 'PENDING',
        updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [id, rating, comment]
  );

  if (!result.rows[0]) return null;
  return findById(result.rows[0].id);
}

async function updateStatus(id, status, adminId, reason) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT status FROM reviews WHERE id=$1 FOR UPDATE", [id]);
    if (!current.rows[0]) { await client.query("ROLLBACK"); return null; }
    await client.query("UPDATE reviews SET status=$2::review_status,updated_at=NOW() WHERE id=$1", [id,status]);
    await client.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason) VALUES($1,$2,$3::review_status,$4::review_status,$5)", [id,adminId,current.rows[0].status,status,reason]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return findById(id);
}

async function deleteReview(id, userId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT status FROM reviews WHERE id=$1 AND user_id=$2 FOR UPDATE", [id,userId]);
    if (!current.rows[0]) { await client.query("ROLLBACK"); return null; }
    await client.query("UPDATE reviews SET status='REJECTED',updated_at=NOW() WHERE id=$1", [id]);
    await client.query("INSERT INTO review_moderation_history(review_id,changed_by,from_status,to_status,reason) VALUES($1,$2,$3::review_status,'REJECTED','Removed by review author')", [id,userId,current.rows[0].status]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return { id };
}

module.exports = {
  listReviews,
  findById,
  findByUserAndProduct,
  hasDeliveredPurchase,
  createReview,
  updateReview,
  updateStatus,
  deleteReview,
};
