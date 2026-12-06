jest.mock("../../src/config/database", () => ({ query: jest.fn() }));

const pool = require("../../src/config/database");
const productRepository = require("../../src/repositories/product.repository");
const { budgetRecommendationsSchema, listProductsSchema } = require("../../src/validators/product.validator");

describe("product recommendations repository", () => {
  beforeEach(() => jest.clearAllMocks());

  test("uses one active-only query and returns separate recommendation groups", async () => {
    pool.query.mockResolvedValue({
      rows: [
        { id: "related-id", name: "Similar phone", slug: "similar-phone", recommendation_type: "related" },
        { id: "accessory-id", name: "Compatible charger", slug: "compatible-charger", recommendation_type: "compatible" },
        { id: "recent-id", name: "Earlier phone", slug: "earlier-phone", recommendation_type: "recent" },
      ],
    });

    const rows = await productRepository.getRecommendations("current-id", ["recent-id"]);

    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0][0]).toContain("p.status = 'ACTIVE' AND p.deleted_at IS NULL");
    expect(pool.query.mock.calls[0][0]).toContain("candidate.id <> current_product.id");
    expect(pool.query.mock.calls[0][0]).toContain("compatiblewith");
    expect(pool.query.mock.calls[0][1]).toEqual(["current-id", ["recent-id"]]);
    expect(rows.map((row) => row.recommendation_type)).toEqual(["related", "compatible", "recent"]);
  });

  test("loads product specifications in one indexed product lookup", async () => {
    pool.query.mockResolvedValue({ rows: [{ spec_key: "Display", spec_value: "6.7 inch" }] });

    await expect(productRepository.listSpecifications("product-id")).resolves.toEqual([
      { spec_key: "Display", spec_value: "6.7 inch" },
    ]);
    expect(pool.query.mock.calls[0][0]).toContain("WHERE product_id = $1");
  });

  test("replaces specifications in one parameterized bulk statement", async () => {
    pool.query.mockResolvedValue({ rows: [] });
    const specifications = [{ key: "Compatible With", value: "galaxy-s24" }];

    await productRepository.replaceSpecifications("product-id", specifications);

    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0][0]).toContain("jsonb_array_elements($2::jsonb)");
    expect(pool.query.mock.calls[0][1]).toEqual(["product-id", JSON.stringify(specifications)]);
  });

  test("budget lookup compares effective price and sellable stock in SQL with stable pagination", async () => {
    pool.query.mockResolvedValue({ rows: [{ id: "within-budget", total_count: 1 }] });
    await productRepository.findBudgetRecommendations({
      budget: "1299.99", categoryId: "category-id", brandId: "brand-id", color: "blue",
      excludeProductId: "current-id", sort: "closest_price", limit: 8, offset: 8,
    });

    const [sql, values] = pool.query.mock.calls[0];
    expect(sql).toContain("p.status = 'ACTIVE' AND p.deleted_at IS NULL");
    expect(sql).toContain("(v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.quantity, 0)) > 0");
    expect(sql).toContain("sale_price_expires_at > NOW()");
    expect(sql).toContain("AND CASE WHEN v.sale_price IS NOT NULL AND (v.sale_price_expires_at IS NULL OR v.sale_price_expires_at > NOW()) THEN v.sale_price ELSE v.price END <= $1::numeric");
    expect(sql).toContain("p.id <> $4");
    expect(sql).toContain("LIMIT $6 OFFSET $7");
    expect(values).toEqual(["1299.99", "category-id", "brand-id", "current-id", "%blue%", 8, 8]);
  });

  test("applies price bounds and variant attributes to one matching variant", async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await productRepository.listProducts({
      color: "Black", storage: "256GB", ram: "12GB", minPrice: "500.00", maxPrice: "900.00",
      includeDeleted: false, limit: 12, offset: 0,
    });
    const [sql, values] = pool.query.mock.calls[0];
    expect(sql.match(/EXISTS \(SELECT 1 FROM product_variants filter_variants/g)).toHaveLength(1);
    expect(sql).toContain("filter_variants.color ILIKE $1");
    expect(sql).toContain("filter_variants.storage ILIKE $2");
    expect(sql).toContain("filter_variants.ram ILIKE $3");
    expect(sql).toContain("filter_variants.sale_price_expires_at > NOW()");
    expect(sql).toContain("END >= $4::numeric");
    expect(sql).toContain("END <= $5::numeric");
    expect(values).toEqual(["%Black%", "%256GB%", "%12GB%", "500.00", "900.00", 12, 0]);
  });

  test("price filters and budget accept exact two-decimal values, including an exact ceiling", () => {
    expect(budgetRecommendationsSchema.safeParse({ query: { budget: "1299.99", limit: "8" } }).success).toBe(true);
    expect(listProductsSchema.safeParse({ query: { minPrice: "100.25", maxPrice: "100.25" } }).success).toBe(true);
    expect(budgetRecommendationsSchema.safeParse({ query: { budget: "-0.01" } }).success).toBe(false);
    expect(budgetRecommendationsSchema.safeParse({ query: { budget: "12.999" } }).success).toBe(false);
    expect(listProductsSchema.safeParse({ query: { minPrice: "100.01", maxPrice: "100.00" } }).success).toBe(false);
  });
});
