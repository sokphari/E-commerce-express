const pool = require("../config/database");

const cartSelect = `
  id,
  user_id,
  created_at,
  updated_at
`;

const cartItemSelect = `
  ci.id,
  ci.cart_id,
  ci.product_variant_id,
  ci.quantity,
  ci.created_at,
  ci.updated_at,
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
  COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'),0)::int AS reserved_quantity,
  (v.stock_quantity - v.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'),0))::int AS available_quantity,
  v.status AS variant_status,
  p.name AS product_name,
  p.slug AS product_slug,
  p.status AS product_status
`;

async function getOrCreateCart(userId) {
  const created = await pool.query(`
    INSERT INTO carts (user_id) VALUES ($1)
    ON CONFLICT (user_id) DO UPDATE SET updated_at = carts.updated_at
    RETURNING ${cartSelect}
  `, [userId]);
  return created.rows[0];
}

async function lockOrCreateCart(client, userId) {
  await client.query(`INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [userId]);
  const result = await client.query(`SELECT ${cartSelect} FROM carts WHERE user_id = $1 FOR UPDATE`, [userId]);
  return result.rows[0];
}

function cartOperationError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function loadLockedPurchasableVariant(client, variantId) {
  const result = await client.query(`
    SELECT v.id, v.stock_quantity, v.unavailable_quantity, v.status AS variant_status,
      p.status AS product_status
    FROM product_variants v JOIN products p ON p.id = v.product_id
    WHERE v.id = $1 FOR UPDATE OF v
  `, [variantId]);
  const variant = result.rows[0];
  if (!variant) throw cartOperationError("Product variant not found", 404);
  if (variant.product_status !== "ACTIVE" || variant.variant_status !== "ACTIVE") throw cartOperationError("Product variant is not available for purchase");
  const reserved = await client.query("SELECT COALESCE(SUM(reserved_quantity),0)::int AS quantity FROM inventory_reservations WHERE product_variant_id = $1 AND status = 'ACTIVE'", [variantId]);
  variant.reserved_quantity = reserved.rows[0].quantity;
  return variant;
}

async function addItemForUser(userId, productVariantId, quantity) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cart = await lockOrCreateCart(client, userId);
    const variant = await loadLockedPurchasableVariant(client, productVariantId);
    const existing = await client.query("SELECT id, quantity FROM cart_items WHERE cart_id = $1 AND product_variant_id = $2 FOR UPDATE", [cart.id, productVariantId]);
    const nextQuantity = Number(existing.rows[0]?.quantity || 0) + quantity;
    const available = Number(variant.stock_quantity) - Number(variant.unavailable_quantity) - Number(variant.reserved_quantity);
    if (nextQuantity > available) throw cartOperationError("Quantity cannot exceed available stock");
    if (existing.rows[0]) {
      await client.query("UPDATE cart_items SET quantity = $2, updated_at = NOW() WHERE id = $1", [existing.rows[0].id, nextQuantity]);
    } else {
      await client.query("INSERT INTO cart_items (cart_id, product_variant_id, quantity) VALUES ($1,$2,$3)", [cart.id, productVariantId, quantity]);
    }
    await client.query("UPDATE carts SET updated_at = NOW() WHERE id = $1", [cart.id]);
    await client.query("COMMIT");
    return cart;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function updateItemForUser(userId, itemId, quantity) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cart = await lockOrCreateCart(client, userId);
    const itemResult = await client.query("SELECT id, product_variant_id FROM cart_items WHERE cart_id = $1 AND id = $2 FOR UPDATE", [cart.id, itemId]);
    const item = itemResult.rows[0];
    if (!item) throw cartOperationError("Cart item not found", 404);
    const variant = await loadLockedPurchasableVariant(client, item.product_variant_id);
    const available = Number(variant.stock_quantity) - Number(variant.unavailable_quantity) - Number(variant.reserved_quantity);
    if (quantity > available) throw cartOperationError("Quantity cannot exceed available stock");
    await client.query("UPDATE cart_items SET quantity = $2, updated_at = NOW() WHERE id = $1", [itemId, quantity]);
    await client.query("UPDATE carts SET updated_at = NOW() WHERE id = $1", [cart.id]);
    await client.query("COMMIT");
    return cart;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function removeItemForUser(userId, itemId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cart = await lockOrCreateCart(client, userId);
    const deleted = await client.query("DELETE FROM cart_items WHERE cart_id = $1 AND id = $2 RETURNING id", [cart.id, itemId]);
    if (!deleted.rows[0]) throw cartOperationError("Cart item not found", 404);
    await client.query("UPDATE carts SET updated_at = NOW() WHERE id = $1", [cart.id]);
    await client.query("COMMIT");
    return deleted.rows[0];
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function clearCartForUser(userId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cart = await lockOrCreateCart(client, userId);
    await client.query("DELETE FROM cart_items WHERE cart_id = $1", [cart.id]);
    await client.query("UPDATE carts SET updated_at = NOW() WHERE id = $1", [cart.id]);
    await client.query("COMMIT");
    return cart;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

async function listItems(cartId) {
  const result = await pool.query(
    `
      SELECT ${cartItemSelect}
      FROM cart_items ci
      JOIN product_variants v ON v.id = ci.product_variant_id
      JOIN products p ON p.id = v.product_id
      WHERE ci.cart_id = $1
      ORDER BY ci.created_at DESC
    `,
    [cartId]
  );

  return result.rows;
}

async function findItemByVariant(cartId, productVariantId) {
  const result = await pool.query(
    `
      SELECT ${cartItemSelect}
      FROM cart_items ci
      JOIN product_variants v ON v.id = ci.product_variant_id
      JOIN products p ON p.id = v.product_id
      WHERE ci.cart_id = $1
        AND ci.product_variant_id = $2
    `,
    [cartId, productVariantId]
  );

  return result.rows[0] || null;
}

async function findItemByIdForUser(itemId, userId) {
  const result = await pool.query(
    `
      SELECT ${cartItemSelect}
      FROM cart_items ci
      JOIN carts c ON c.id = ci.cart_id
      JOIN product_variants v ON v.id = ci.product_variant_id
      JOIN products p ON p.id = v.product_id
      WHERE ci.id = $1
        AND c.user_id = $2
    `,
    [itemId, userId]
  );

  return result.rows[0] || null;
}

async function addItem(cartId, productVariantId, quantity) {
  const result = await pool.query(
    `
      INSERT INTO cart_items (cart_id, product_variant_id, quantity)
      VALUES ($1, $2, $3)
      RETURNING id
    `,
    [cartId, productVariantId, quantity]
  );

  return result.rows[0];
}

async function updateItemQuantity(itemId, quantity) {
  const result = await pool.query(
    `
      UPDATE cart_items
      SET quantity = $2, updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [itemId, quantity]
  );

  return result.rows[0] || null;
}

async function deleteItemForUser(itemId, userId) {
  const result = await pool.query(
    `
      DELETE FROM cart_items ci
      USING carts c
      WHERE ci.cart_id = c.id
        AND ci.id = $1
        AND c.user_id = $2
      RETURNING ci.id
    `,
    [itemId, userId]
  );

  return result.rows[0] || null;
}

async function clearCart(cartId) {
  await pool.query("DELETE FROM cart_items WHERE cart_id = $1", [cartId]);
}

module.exports = {
  getOrCreateCart,
  addItemForUser,
  updateItemForUser,
  removeItemForUser,
  clearCartForUser,
  listItems,
  findItemByVariant,
  findItemByIdForUser,
  addItem,
  updateItemQuantity,
  deleteItemForUser,
  clearCart,
};
