function toCents(value) {
  const match = String(value).match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new Error("Invalid product price");
  return BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0"));
}

function fromCents(value) {
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

function getVariantPrice(item) {
  return item.effective_price ?? item.price;
}

function sanitizeCartItem(item) {
  const unitPrice = getVariantPrice(item);
  const quantity = Number(item.quantity);
  const unitPriceCents = toCents(unitPrice);

  return {
    id: item.id,
    cartId: item.cart_id,
    productVariantId: item.product_variant_id,
    quantity,
    unitPrice: fromCents(unitPriceCents),
    lineTotal: fromCents(unitPriceCents * BigInt(quantity)),
    createdAt: item.created_at,
    updatedAt: item.updated_at,
    variant: {
      id: item.product_variant_id,
      sku: item.sku,
      color: item.color,
      storage: item.storage,
      ram: item.ram,
      price: item.price,
      salePrice: item.sale_price,
      salePriceExpiresAt: item.sale_price_expires_at,
      effectivePrice: fromCents(unitPriceCents),
      stockQuantity: item.stock_quantity,
      reservedQuantity: Number(item.reserved_quantity || 0),
      availableQuantity: Number(item.available_quantity ?? (Number(item.stock_quantity) - Number(item.unavailable_quantity || 0) - Number(item.reserved_quantity || 0))),
      status: item.variant_status,
    },
    product: {
      id: item.product_id,
      name: item.product_name,
      slug: item.product_slug,
      status: item.product_status,
    },
  };
}

function sanitizeCart(cart, items) {
  const sanitizedItems = items.map(sanitizeCartItem);
  const subtotal = sanitizedItems.reduce((sum, item) => sum + toCents(item.lineTotal), 0n);

  return {
    id: cart.id,
    userId: cart.user_id,
    items: sanitizedItems,
    summary: {
      itemCount: sanitizedItems.length,
      totalQuantity: sanitizedItems.reduce((sum, item) => sum + item.quantity, 0),
      subtotal: fromCents(subtotal),
    },
    createdAt: cart.created_at,
    updatedAt: cart.updated_at,
  };
}

module.exports = {
  sanitizeCart,
  sanitizeCartItem,
};
