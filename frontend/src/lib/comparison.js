export function serializeComparisonItems(items) {
  return items.map(({ productId, variantId }) => variantId ? `${productId}.${variantId}` : productId).join(',');
}

export function parseComparisonItems(value) {
  if (!value) return [];
  return value.split(',').flatMap((part) => {
    const [productId, variantId, extra] = part.split('.');
    if (extra || !/^[0-9a-f-]{36}$/i.test(productId || '') || (variantId && !/^[0-9a-f-]{36}$/i.test(variantId))) return [];
    return [{ productId, variantId: variantId || null }];
  }).slice(0, 4);
}

export function comparisonItemKey(item) {
  return `${item.productId}:${item.variantId || ''}`;
}
