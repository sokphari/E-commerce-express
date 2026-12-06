const ApiError = require('../utils/api-error');
const productRepository = require('../repositories/product.repository');

function minorUnits(value) {
  const match = String(value).match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new ApiError(422, 'Budget must be a non-negative amount with up to two decimal places');
  return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
}

function decimal(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
}

function normalized(value, unit) {
  const text = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const match = text.match(/^(-?\d+(?:\.\d+)?)\s*([a-z%]+)?$/i);
  if (!match) return text;
  const amount = Number(match[1]);
  const actualUnit = (match[2] || unit || '').toLowerCase();
  const conversion = { tb: ['storage', 1024], gb: ['storage', 1], mb: ['storage', 1 / 1024], kg: ['mass', 1000], g: ['mass', 1], mg: ['mass', 0.001], cm: ['length', 1], mm: ['length', 0.1], m: ['length', 100], hz: ['frequency', 1], khz: ['frequency', 1000], mhz: ['frequency', 1000000], ghz: ['frequency', 1000000000] };
  const unitKey = conversion[actualUnit];
  if (unit && unitKey) return `${unitKey[0]}:${amount * unitKey[1]}`;
  return `${amount}:${actualUnit}`;
}

function numericValue(value, unit) {
  const match = String(value ?? '').trim().match(/^(-?\d+(?:\.\d+)?)\s*([a-z%]+)?$/i);
  if (!match) return null;
  const actualUnit = (match[2] || unit || '').toLowerCase();
  const conversion = { tb: 1024, gb: 1, mb: 1 / 1024, kg: 1000, g: 1, mg: 0.001, cm: 1, mm: 0.1, m: 100, hz: 1, khz: 1000, mhz: 1000000, ghz: 1000000000 };
  const factor = conversion[actualUnit];
  return Number(match[1]) * (factor || 1);
}

function safeJson(value, fallback = []) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : fallback; } catch { return fallback; }
  }
  return fallback;
}

function createComparisonGroups(products) {
  if (!products.length) return [];
  const attributes = new Map();
  for (const product of products) {
    const definitions = safeJson(product.attributeDefinitions);
    const specs = safeJson(product.specifications);
    const values = new Map(specs.map((spec) => [spec.code, spec.value]));
    for (const [code, value] of Object.entries({ sku: product.sku, color: product.color, storage: product.storage, ram: product.ram })) {
      if (value != null && value !== '') values.set(code, value);
    }
    for (const definition of definitions) {
      const existing = attributes.get(definition.code);
      if (!existing) attributes.set(definition.code, { ...definition, values: {} });
      else attributes.set(definition.code, { ...existing, ...definition, values: existing.values });
      attributes.get(definition.code).values[`${product.id}:${product.variantId || 'base'}`] = values.get(definition.code) ?? null;
    }
    // Without admin metadata, existing product specifications remain comparable as neutral text.
    if (!definitions.length) {
      for (const spec of specs) {
        if (!attributes.has(spec.code)) attributes.set(spec.code, { code: spec.code, label: spec.label, groupName: 'Specifications', unit: null, dataType: 'text', direction: 'neutral', displayOrder: 0, values: {} });
        attributes.get(spec.code).values[`${product.id}:${product.variantId || 'base'}`] = spec.value;
      }
    }
  }

  const groups = new Map();
  for (const attribute of attributes.values()) {
    const itemKeys = products.map((product) => `${product.id}:${product.variantId || 'base'}`);
    const list = itemKeys.map((key) => attribute.values[key] ?? null);
    const distinct = new Set(list.map((value) => value == null ? '∅' : normalized(value, attribute.unit)));
    const direction = attribute.direction || 'neutral';
    let bestValueItemKeys = [];
    if (direction !== 'neutral' && ['number', 'decimal', 'measurement'].includes(attribute.dataType)) {
      const numeric = itemKeys.map((key) => ({ key, value: numericValue(attribute.values[key], attribute.unit) })).filter((entry) => entry.value !== null);
      if (numeric.length) {
        const best = Math[direction === 'higher' ? 'max' : 'min'](...numeric.map((entry) => entry.value));
        bestValueItemKeys = numeric.filter((entry) => entry.value === best).map((entry) => entry.key);
      }
    }
    const row = { ...attribute, isDifferent: distinct.size > 1, bestValueItemKeys };
    const groupName = row.groupName || 'Specifications';
    if (!groups.has(groupName)) groups.set(groupName, []);
    groups.get(groupName).push(row);
  }

  // Price is the only universal best-value comparison.
  const priceValues = Object.fromEntries(products.map((product) => [`${product.id}:${product.variantId || 'base'}`, product.effectivePrice]));
  const minPrice = products.reduce((min, product) => BigInt(product.effectivePriceCents) < min ? BigInt(product.effectivePriceCents) : min, BigInt(products[0].effectivePriceCents));
  groups.set('Pricing', [{ code: 'price', label: 'Current price', dataType: 'decimal', unit: 'USD', groupName: 'Pricing', direction: 'lower', values: priceValues, isDifferent: new Set(Object.values(priceValues)).size > 1, bestValueItemKeys: products.filter((product) => BigInt(product.effectivePriceCents) === minPrice).map((product) => `${product.id}:${product.variantId || 'base'}`) }]);
  return [...groups].map(([name, rows]) => ({ name, attributes: rows.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0) || a.label.localeCompare(b.label)) }));
}

async function compare(items, budget) {
  const rows = await productRepository.compareProducts(items);
  const unavailableItems = [];
  const validRows = [];
  for (const row of rows) {
    if (!row.id) {
      unavailableItems.push({ productId: row.requested_product_id, variantId: row.requested_variant_id, reason: 'Product is unavailable' });
    } else if (row.requested_variant_id && row.variant_id !== row.requested_variant_id) {
      unavailableItems.push({ productId: row.requested_product_id, variantId: row.requested_variant_id, reason: 'Variant is unavailable for this product' });
    } else {
      validRows.push(row);
    }
  }
  const rootIds = new Set(validRows.map((row) => row.category_root_id));
  if (validRows.length > 1 && (rootIds.has(null) || rootIds.size > 1)) throw new ApiError(422, 'Products from incompatible category groups cannot be compared');

  const budgetCents = budget === undefined ? null : minorUnits(budget);
  const products = validRows.map((row) => {
    const effectivePrice = row.effective_price ?? row.base_price;
    const effectivePriceCents = minorUnits(effectivePrice);
    const originalPriceCents = minorUnits(row.original_price ?? row.base_price);
    const discountCents = originalPriceCents > effectivePriceCents ? originalPriceCents - effectivePriceCents : 0n;
    const discountPercent = originalPriceCents > 0n ? decimal((discountCents * 10000n + originalPriceCents / 2n) / originalPriceCents) : '0.00';
    const delta = budgetCents === null ? null : budgetCents - effectivePriceCents;
    return {
      id: row.id, slug: row.slug, name: row.name, shortDescription: row.short_description,
      imageUrl: row.image_url, brand: row.brand_name, category: row.category_name,
      categoryId: row.category_id, variantId: row.variant_id, sku: row.sku || null,
      color: row.color || null, storage: row.storage || null, ram: row.ram || null,
      variantStatus: row.variant_status || null, originalPrice: decimal(originalPriceCents),
      effectivePrice: decimal(effectivePriceCents), discountAmount: decimal(discountCents), discountPercent,
      availableQuantity: Number(row.available_quantity || 0), inStock: Number(row.available_quantity || 0) > 0,
      averageRating: row.average_rating, reviewCount: Number(row.review_count || 0),
      specifications: safeJson(row.specifications), attributeDefinitions: safeJson(row.attribute_definitions),
      variants: safeJson(row.variants).map((variant) => ({ ...variant, availableQuantity: Number(variant.availableQuantity || 0) })),
      warranty: row.warranty_provider ? { provider: row.warranty_provider, durationDays: Number(row.warranty_duration_days) } : null,
      budgetStatus: delta === null ? null : delta >= 0n ? 'WITHIN_BUDGET' : 'ABOVE_BUDGET',
      remainingBudget: delta === null ? null : decimal(delta > 0n ? delta : 0n),
      budgetShortage: delta === null ? null : decimal(delta < 0n ? -delta : 0n),
      effectivePriceCents: String(effectivePriceCents),
    };
  });
  return { budget: budget ?? null, currency: 'USD', products: products.map(({ effectivePriceCents, ...product }) => product), comparisonGroups: createComparisonGroups(products), unavailableItems };
}

module.exports = { compare };
