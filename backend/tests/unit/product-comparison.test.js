jest.mock('../../src/repositories/product.repository', () => ({ compareProducts: jest.fn() }));

const repository = require('../../src/repositories/product.repository');
const service = require('../../src/services/product-comparison.service');
const { compareProductsSchema, attributeSchema, updateAttributeSchema } = require('../../src/validators/product-comparison.validator');

function row(overrides = {}) {
  return {
    position: 1, requested_product_id: 'product-one', requested_variant_id: 'variant-one',
    id: 'product-one', name: 'Phone One', slug: 'phone-one', base_price: '1500.00',
    brand_name: 'Brand', category_id: 'category-one', category_name: 'Phones', category_root_id: 'category-root',
    variant_id: 'variant-one', sku: 'PHONE-ONE', storage: '1 TB', ram: '8 GB', price: '1500.00',
    effective_price: '1299.99', variant_status: 'ACTIVE', available_quantity: 2,
    original_price: '1500.00', review_count: 4, average_rating: '4.50',
    specifications: [{ code: 'processor', label: 'Processor', value: 'Chip A' }],
    attribute_definitions: [{ code: 'ram', label: 'RAM', unit: 'GB', groupName: 'Performance', dataType: 'measurement', direction: 'higher', displayOrder: 1 }],
    variants: [{ id: 'variant-one', sku: 'PHONE-ONE', storage: '1 TB', ram: '8 GB', effectivePrice: '1299.99', availableQuantity: 2 }],
    warranty_provider: 'STORE', warranty_duration_days: 365,
    ...overrides,
  };
}

describe('product comparison validation and service', () => {
  beforeEach(() => jest.clearAllMocks());

  test('accepts between one and four items and rejects duplicates and over-limit requests', () => {
    const valid = { body: { items: [{ productId: '00000000-0000-4000-8000-000000000001' }, { productId: '00000000-0000-4000-8000-000000000002' }] } };
    expect(compareProductsSchema.safeParse(valid).success).toBe(true);
    expect(compareProductsSchema.safeParse({ body: { items: Array.from({ length: 5 }, (_, index) => ({ productId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}` })) } }).success).toBe(false);
    expect(compareProductsSchema.safeParse({ body: { items: [valid.body.items[0], valid.body.items[0]] } }).success).toBe(false);
  });

  test('uses cents-safe budget calculations and returns current product fields', async () => {
    repository.compareProducts.mockResolvedValue([
      row(),
      row({ position: 2, requested_product_id: 'product-two', requested_variant_id: 'variant-two', id: 'product-two', name: 'Phone Two', slug: 'phone-two', variant_id: 'variant-two', effective_price: '1199.99', original_price: '1199.99', price: '1199.99', sku: 'PHONE-TWO', average_rating: null, review_count: 0 }),
    ]);
    const result = await service.compare([
      { productId: 'product-one', variantId: 'variant-one' }, { productId: 'product-two', variantId: 'variant-two' },
    ], '1299.99');
    expect(result.products[0]).toMatchObject({ effectivePrice: '1299.99', budgetStatus: 'WITHIN_BUDGET', remainingBudget: '0.00', budgetShortage: '0.00', discountAmount: '200.01', inStock: true });
    expect(result.products[1]).toMatchObject({ effectivePrice: '1199.99', remainingBudget: '100.00', budgetShortage: '0.00' });
    expect(result.comparisonGroups.find((group) => group.name === 'Pricing').attributes[0].bestValueItemKeys).toEqual(['product-two:variant-two']);
    expect(result.products[0].warranty).toEqual({ provider: 'STORE', durationDays: 365 });
  });

  test('rejects comparisons across category roots and reports stale selections', async () => {
    repository.compareProducts.mockResolvedValue([row(), row({ position: 2, requested_product_id: 'product-two', requested_variant_id: 'variant-two', id: 'product-two', category_root_id: 'other-root', variant_id: 'variant-two' })]);
    await expect(service.compare([{ productId: 'product-one', variantId: 'variant-one' }, { productId: 'product-two', variantId: 'variant-two' }])).rejects.toMatchObject({ statusCode: 422 });
    repository.compareProducts.mockResolvedValue([row(), row({ position: 2, requested_product_id: 'gone', requested_variant_id: null, id: null, variant_id: null })]);
    const result = await service.compare([{ productId: 'product-one', variantId: 'variant-one' }, { productId: 'gone' }]);
    expect(result.unavailableItems).toEqual([{ productId: 'gone', variantId: null, reason: 'Product is unavailable' }]);
  });

  test('validates category comparison attribute metadata and partial updates', () => {
    const params = { categoryId: '00000000-0000-4000-8000-000000000001' };
    expect(attributeSchema.safeParse({ params, body: { code: 'weight', label: 'Weight', dataType: 'measurement', unit: 'kg', comparisonDirection: 'lower' } }).success).toBe(true);
    expect(attributeSchema.safeParse({ params, body: { code: '1weight', label: 'Weight', dataType: 'measurement' } }).success).toBe(false);
    expect(updateAttributeSchema.safeParse({ params: { ...params, id: '00000000-0000-4000-8000-000000000002' }, body: { comparisonDirection: 'higher' } }).success).toBe(true);
    expect(updateAttributeSchema.safeParse({ params: { ...params, id: '00000000-0000-4000-8000-000000000002' }, body: {} }).success).toBe(false);
  });
});
