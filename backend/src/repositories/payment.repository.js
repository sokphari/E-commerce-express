const pool = require("../config/database");

const paymentSelect = `
  p.id,
  p.payment_reference,
  p.order_id,
  p.payment_method,
  p.transaction_reference,
  p.amount,
  p.currency,
  p.status,
  p.transaction_status,
  p.verification_status,
  p.external_reference,
  p.paid_at,
  p.created_at,
  p.updated_at,
  o.order_number,
  u.first_name,
  u.last_name,
  u.email
`;

async function listPayments({ orderId, status, paymentMethod, search, createdFrom, createdTo, sort = "newest", limit, offset }) {
  const values = [];
  const conditions = [];

  if (orderId) {
    values.push(orderId);
    conditions.push(`p.order_id = $${values.length}`);
  }

  if (status) {
    values.push(status);
    conditions.push(`p.status = $${values.length}`);
  }

  if (paymentMethod) {
    values.push(paymentMethod);
    conditions.push(`p.payment_method = $${values.length}`);
  }
  if (search) { values.push(`%${search}%`); conditions.push(`(o.order_number ILIKE $${values.length} OR p.transaction_reference ILIKE $${values.length} OR u.email ILIKE $${values.length} OR u.first_name ILIKE $${values.length} OR u.last_name ILIKE $${values.length})`); }
  if (createdFrom) { values.push(createdFrom); conditions.push(`p.created_at >= $${values.length}::date`); }
  if (createdTo) { values.push(createdTo); conditions.push(`p.created_at < ($${values.length}::date + INTERVAL '1 day')`); }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT ${paymentSelect}, COUNT(*) OVER()::int AS total_count
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      JOIN users u ON u.id = o.user_id
      ${whereClause}
      ORDER BY ${({ newest: "p.created_at DESC", oldest: "p.created_at ASC", amount_asc: "p.amount ASC", amount_desc: "p.amount DESC" })[sort] || "p.created_at DESC"}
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
      SELECT ${paymentSelect}
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      JOIN users u ON u.id = o.user_id
      WHERE p.id = $1
    `,
    [id]
  );

  return result.rows[0] || null;
}

async function listAuditHistory(id) {
  const result = await pool.query(`SELECT a.from_status,a.to_status,a.amount,a.reference,a.reason,a.created_at,CONCAT_WS(' ',u.first_name,u.last_name) AS actor_name
    FROM payment_audit_logs a LEFT JOIN users u ON u.id=a.changed_by WHERE a.payment_id=$1 ORDER BY a.created_at DESC`, [id]);
  return result.rows.map((row) => ({ fromStatus:row.from_status, toStatus:row.to_status, amount:row.amount, reference:row.reference, reason:row.reason, createdAt:row.created_at, changedBy:row.actor_name || "System" }));
}

async function updateStatus(id, { status, reason, reference, changedBy }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const paymentOrder = await client.query("SELECT order_id FROM payments WHERE id = $1", [id]);
    if (!paymentOrder.rows[0]) { await client.query("ROLLBACK"); return null; }
    const orderResult = await client.query("SELECT id, order_status FROM orders WHERE id = $1 FOR UPDATE", [paymentOrder.rows[0].order_id]);
    if (!orderResult.rows[0]) { await client.query("ROLLBACK"); return null; }
    const current = await client.query("SELECT * FROM payments WHERE id=$1 FOR UPDATE", [id]);
    const payment = current.rows[0];
    if (!payment) { await client.query("ROLLBACK"); return null; }
    const allowed = payment.status === "PENDING" ? ["FAILED", "CANCELLED"] : [];
    if (status === "PAID") { const error = new Error("Payment success can only be recorded by verified bank transfer or the existing COD collection workflow"); error.statusCode = 409; throw error; }
    if (status === "REFUNDED") { const error = new Error("Refunds are recorded through the refund approval and manual execution workflow"); error.statusCode = 409; throw error; }
    if (!allowed.includes(status)) { const error = new Error(`Cannot change payment from ${payment.status} to ${status}`); error.statusCode = 409; throw error; }
    if (status === "PAID" && orderResult.rows[0].order_status === "CANCELLED") { const error = new Error("A cancelled order cannot be marked paid"); error.statusCode = 409; throw error; }
    if (status === "PAID" && payment.payment_method !== "CASH_ON_DELIVERY") { const error = new Error("Only confirmed cash-on-delivery collections can be marked paid before gateway integration"); error.statusCode = 400; throw error; }
    await client.query(`UPDATE payments SET status=$2::payment_status, transaction_status=$3, failure_reason=CASE WHEN $2='FAILED' THEN $4 ELSE failure_reason END, transaction_reference=COALESCE($5,transaction_reference),updated_at=NOW() WHERE id=$1`, [id,status,status === "FAILED" ? "FAILED" : "CANCELLED",reason,reference||null]);
    await client.query("UPDATE orders SET payment_status=$2::payment_status,updated_at=NOW() WHERE id=$1", [payment.order_id,status]);
    await client.query(`INSERT INTO payment_audit_logs(payment_id,changed_by,from_status,to_status,amount,reference,reason) VALUES($1,$2,$3::payment_status,$4::payment_status,$5,$6,$7)`, [id,changedBy,payment.status,status,payment.amount,reference||null,reason]);
    await client.query(`INSERT INTO payment_events(payment_id,event_type,from_status,to_status,amount,currency,actor_user_id,reason,transaction_reference) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,status === "FAILED" ? "PAYMENT_FAILED" : "PAYMENT_CANCELLED",payment.status,status,payment.amount,payment.currency,changedBy,reason,reference||null]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return findById(id);
}

module.exports = {
  listPayments,
  findById,
  listAuditHistory,
  updateStatus,
};
