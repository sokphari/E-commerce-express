function sanitizeProductVariant(variant) {
  if (!variant) return null;

  return {
    id: variant.id,
    productId: variant.product_id,
    sku: variant.sku,
    color: variant.color,
    storage: variant.storage,
    ram: variant.ram,
    price: variant.price,
    salePrice: variant.sale_price,
    salePriceExpiresAt: variant.sale_price_expires_at,
    effectivePrice: variant.effective_price ?? variant.price,
    stockQuantity: variant.stock_quantity,
    reservedQuantity: Number(variant.reserved_quantity || 0),
    availableQuantity: Number(variant.available_quantity ?? (Number(variant.stock_quantity) - Number(variant.unavailable_quantity || 0) - Number(variant.reserved_quantity || 0))),
    unavailableQuantity: Number(variant.unavailable_quantity || 0),
    lowStockThreshold: variant.low_stock_threshold,
    status: variant.status,
    barcode: variant.barcode,
    weight: variant.weight,
    condition: variant.condition,
    createdAt: variant.created_at,
    updatedAt: variant.updated_at,
    imageUrl: variant.image_url,
    productName: variant.product_name,
    brandName: variant.brand_name,
    categoryName: variant.category_name,
    product: variant.product_name
      ? {
          id: variant.product_id,
          name: variant.product_name,
          slug: variant.product_slug,
          status: variant.product_status,
        }
      : null,
  };
}

module.exports = {
  sanitizeProductVariant,
};
