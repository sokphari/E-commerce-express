const pool = require("../config/database");

const userSelect = `
  id,
  first_name,
  last_name,
  email,
  phone,
  password_hash,
  role,
  status,
  deleted_at,
  auth_version,
  email_verified_at,
  created_at,
  updated_at
`;

async function createUser({ firstName, lastName, email, phone, passwordHash, role = "CUSTOMER" }) {
  const result = await pool.query(
    `
      INSERT INTO users (first_name, last_name, email, phone, password_hash, role)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING ${userSelect}
    `,
    [firstName, lastName, email, phone || null, passwordHash, role]
  );

  return result.rows[0];
}

async function findByEmail(email) {
  const result = await pool.query(`SELECT ${userSelect} FROM users WHERE email = $1`, [email]);
  return result.rows[0] || null;
}

async function findById(id) {
  const result = await pool.query(`SELECT ${userSelect} FROM users WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

const adminUserSelect = `
  id, first_name, last_name, email, phone, role, status,
  email_verified_at, created_at, updated_at, deleted_at
`;

async function listAdminUsers({ search, role, status, createdFrom, createdTo, sort, limit, offset }) {
  const values = [];
  const conditions = [];
  if (status === "ARCHIVED") {
    conditions.push("deleted_at IS NOT NULL");
  } else {
    conditions.push("deleted_at IS NULL");
    if (status) {
      values.push(status);
      conditions.push(`status = $${values.length}`);
    }
  }
  if (role) {
    values.push(role);
    conditions.push(`role = $${values.length}`);
  }
  if (search) {
    values.push(`%${search}%`);
    const index = values.length;
    const digits = search.replace(/[^0-9]/g, "");
    let phoneMatch = `phone ILIKE $${index}`;
    if (digits) {
      values.push(`%${digits}%`);
      phoneMatch += ` OR regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') ILIKE $${values.length}`;
    }
    conditions.push(`(first_name ILIKE $${index} OR last_name ILIKE $${index} OR (first_name || ' ' || last_name) ILIKE $${index} OR email ILIKE $${index} OR ${phoneMatch})`);
  }
  if (createdFrom) {
    values.push(createdFrom);
    conditions.push(`created_at >= $${values.length}::date`);
  }
  if (createdTo) {
    values.push(createdTo);
    conditions.push(`created_at < ($${values.length}::date + INTERVAL '1 day')`);
  }
  const where = `WHERE ${conditions.join(" AND ")}`;
  const orderBy = {
    name_asc: "first_name ASC, last_name ASC, id ASC",
    name_desc: "first_name DESC, last_name DESC, id DESC",
    email_asc: "email ASC, id ASC",
    email_desc: "email DESC, id DESC",
    oldest: "created_at ASC, id ASC",
    newest: "created_at DESC, id DESC",
  }[sort] || "created_at DESC, id DESC";
  const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM users ${where}`, values);
  values.push(limit, offset);
  const result = await pool.query(
    `SELECT ${adminUserSelect} FROM users ${where} ORDER BY ${orderBy} LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );
  return { rows: result.rows, total: countResult.rows[0].total };
}

async function getAdminUserStats() {
  const result = await pool.query(`
    SELECT
      COUNT(*) FILTER (WHERE deleted_at IS NULL)::int AS total_users,
      COUNT(*) FILTER (WHERE deleted_at IS NULL AND status = 'ACTIVE')::int AS active_users,
      COUNT(*) FILTER (WHERE deleted_at IS NOT NULL OR status <> 'ACTIVE')::int AS inactive_users,
      COUNT(*) FILTER (WHERE deleted_at IS NULL AND role = 'ADMIN')::int AS administrators,
      COUNT(*) FILTER (WHERE deleted_at IS NULL AND role = 'CUSTOMER')::int AS customers
    FROM users
  `);
  return result.rows[0];
}

async function getAdminUserById(id) {
  const result = await pool.query(`
    SELECT ${adminUserSelect},
      (SELECT COUNT(*)::int FROM orders o WHERE o.user_id = users.id) AS order_count,
      (SELECT COALESCE(SUM(o.total_amount), 0)::numeric(12,2) FROM orders o WHERE o.user_id = users.id) AS total_spent
    FROM users WHERE id = $1
  `, [id]);
  return result.rows[0] || null;
}

async function writeAudit(client, actorId, targetId, action, details = {}) {
  await client.query(
    "INSERT INTO admin_audit_logs (actor_user_id, target_user_id, action, details) VALUES ($1, $2, $3, $4::jsonb)",
    [actorId, targetId, action, JSON.stringify(details)]
  );
}

async function createAdminUser(input, actorId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(89473012)");
    const result = await client.query(`
      INSERT INTO users (first_name, last_name, email, phone, password_hash, role, status)
      VALUES ($1, $2, LOWER($3), $4, $5, $6, $7)
      RETURNING ${userSelect}
    `, [input.firstName, input.lastName, input.email, input.phone || null, input.passwordHash, input.role, input.status]);
    const user = result.rows[0];
    await writeAudit(client, actorId, user.id, "USER_CREATED", { role: user.role, status: user.status });
    await client.query("COMMIT");
    return user;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

const updateColumns = {
  firstName: "first_name", lastName: "last_name", email: "email", phone: "phone", role: "role", status: "status",
};

async function updateAdminUser(id, input, actorId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(89473012)");
    const found = await client.query(`SELECT ${userSelect} FROM users WHERE id = $1 FOR UPDATE`, [id]);
    const current = found.rows[0];
    if (!current) {
      const error = new Error("User not found"); error.statusCode = 404; throw error;
    }
    if (current.id === actorId && (input.archive || (input.status && input.status !== "ACTIVE") || (input.role && input.role !== "ADMIN"))) {
      const error = new Error("You cannot deactivate or remove your own administrator access"); error.statusCode = 400; throw error;
    }
    const nextRole = input.role || current.role;
    const nextStatus = input.status || current.status;
    const nextDeletedAt = nextStatus === "ACTIVE" ? null : current.deleted_at;
    const losesAdmin = current.role === "ADMIN" && current.status === "ACTIVE" && !current.deleted_at &&
      (nextRole !== "ADMIN" || nextStatus !== "ACTIVE" || Boolean(input.archive));
    if (losesAdmin) {
      const count = await client.query("SELECT COUNT(*)::int AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND deleted_at IS NULL");
      if (count.rows[0].total <= 1) {
        const error = new Error("The last active administrator cannot be deactivated, archived, or demoted"); error.statusCode = 409; throw error;
      }
    }

    const values = [id];
    const assignments = [];
    for (const [key, column] of Object.entries(updateColumns)) {
      if (!Object.hasOwn(input, key)) continue;
      values.push(key === "email" ? input[key].toLowerCase() : input[key]);
      assignments.push(`${column} = $${values.length}`);
    }
    if (input.archive) {
      assignments.push("status = 'BLOCKED'", "deleted_at = NOW()");
    } else if (Object.hasOwn(input, "status")) {
      values.push(nextStatus === "ACTIVE" ? null : nextDeletedAt);
      assignments.push(`deleted_at = $${values.length}`);
    }
    const permissionsChanged = nextRole !== current.role || nextStatus !== current.status || Boolean(input.archive);
    if (permissionsChanged) assignments.push("auth_version = auth_version + 1");
    assignments.push("updated_at = NOW()");
    const updated = await client.query(`UPDATE users SET ${assignments.join(", ")} WHERE id = $1 RETURNING ${userSelect}`, values);
    if (permissionsChanged) await client.query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL", [id]);
    const action = input.archive ? "USER_ARCHIVED" : permissionsChanged ? "USER_ACCESS_UPDATED" : "USER_UPDATED";
    await writeAudit(client, actorId, id, action, { fields: Object.keys(input).filter((key) => key !== "archive"), role: updated.rows[0].role, status: updated.rows[0].status });
    await client.query("COMMIT");
    return updated.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function resetAdminUserPassword(id, passwordHash, actorId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      "UPDATE users SET password_hash = $2, auth_version = auth_version + 1, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id",
      [id, passwordHash]
    );
    if (!updated.rows[0]) {
      const error = new Error("User not found or archived"); error.statusCode = 404; throw error;
    }
    await client.query("UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL", [id]);
    await writeAudit(client, actorId, id, "USER_PASSWORD_RESET", {});
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

module.exports = {
  createUser,
  findByEmail,
  findById,
  listAdminUsers,
  getAdminUserStats,
  getAdminUserById,
  createAdminUser,
  updateAdminUser,
  resetAdminUserPassword,
};
