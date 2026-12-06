jest.mock("../../src/config/database", () => ({ query: jest.fn() }));

const pool = require("../../src/config/database");
const repository = require("../../src/repositories/recommendation.repository");
const { rankCandidates, normalizeAttribute, mapProfile, decimalCents } = require("../../src/services/recommendation.service");
const { interactionSchema } = require("../../src/validators/recommendation.validator");

function candidate(id, overrides = {}) {
  return {
    id,
    name: `Product ${id}`,
    slug: `product-${id}`,
    brand_id: "brand-a",
    brand_name: "Brand A",
    category_id: "category-a",
    category_name: "Smartphones",
    min_effective_price: "100.00",
    max_effective_price: "100.00",
    total_stock_quantity: 4,
    active_variant_count: 1,
    specifications: [],
    variants: [],
    ...overrides,
  };
}

describe("recommendation scoring and eligibility", () => {
  test("enforces exact budget, active stock, and result limit before ranking", () => {
    const products = rankCandidates([
      candidate("within", { min_effective_price: "100.00" }),
      candidate("over", { min_effective_price: "100.01" }),
      candidate("empty", { total_stock_quantity: 0 }),
      candidate("no-variant", { active_variant_count: 0 }),
    ], { categories: new Map(), brands: new Map(), products: new Set() }, { budget: "100.00", limit: 1 });

    expect(products.map((product) => product.id)).toEqual(["within"]);
    expect(products[0].remainingBudget).toBe("0.00");
    expect(products[0].withinBudget).toBe(true);
  });

  test("uses integer cents for budget remainder arithmetic", () => {
    const result=rankCandidates([candidate("phone",{min_effective_price:"0.10"})],{categories:new Map(),brands:new Map(),products:new Set()},{budget:"0.30",limit:1});
    expect(decimalCents("0.30")-decimalCents("0.10")).toBe(20n);
    expect(result[0].remainingBudget).toBe("0.20");
  });

  test("uses stable tie-breaking and limits repeated brands for diversity", () => {
    const products = ["d", "c", "b", "a"].map((id) => candidate(id));
    products.push(candidate("other-brand", { brand_id: "brand-b", brand_name: "Brand B" }));
    const ranked = rankCandidates(products, { categories: new Map(), brands: new Map(), products: new Set() }, { limit: 5 });

    expect(ranked.slice(0, 3).map((product) => product.id)).toEqual(["a", "b", "c"]);
    expect(ranked[3].id).toBe("other-brand");
  });

  test("normalizes common capacity, length, and frequency units for content matching", () => {
    expect(normalizeAttribute("1 TB")).toBe(normalizeAttribute("1024 GB"));
    expect(normalizeAttribute("10 cm")).toBe(normalizeAttribute("100 mm"));
    expect(normalizeAttribute("1 GHz")).toBe(normalizeAttribute("1000 MHz"));
    expect(normalizeAttribute("256 GB")).not.toBe(normalizeAttribute("256 MHz"));
  });

  test("supports cold-start guest profiles without a preference record", () => {
    expect(mapProfile([], null)).toEqual({ categories: new Map(), brands: new Map(), products: new Set() });
  });
});

describe("recommendation interaction validation and data access", () => {
  beforeEach(() => jest.clearAllMocks());

  test("rejects forged identity, purchase events, and productless product views", () => {
    const base = { interactionType: "PRODUCT_VIEW", productId: "00000000-0000-4000-8000-000000000001" };
    expect(interactionSchema.safeParse({ body: base }).success).toBe(true);
    expect(interactionSchema.safeParse({ body: { ...base, userId: "00000000-0000-4000-8000-000000000002" } }).success).toBe(false);
    expect(interactionSchema.safeParse({ body: { interactionType: "PURCHASE_COMPLETED" } }).success).toBe(false);
    expect(interactionSchema.safeParse({ body: { interactionType: "PRODUCT_VIEW" } }).success).toBe(false);
  });

  test("uses delivered orders as the durable-product exclusion source", async () => {
    pool.query.mockResolvedValue({ rows: [{ product_id: "p1" }, { product_id: "p2" }] });
    await expect(repository.purchasedProductIds("user-1")).resolves.toEqual(["p1", "p2"]);
    expect(pool.query.mock.calls[0][0]).toContain("o.fulfillment_status='DELIVERED'");
    expect(pool.query.mock.calls[0][0]).toContain("o.lifecycle_status<>'CANCELLED'");
    expect(pool.query.mock.calls[0][1]).toEqual(["user-1"]);
  });

  test("requires both order support and explicit compatibility for frequently bought accessories", async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await repository.frequentlyBought("source-product", 3, 8);
    const [sql, values] = pool.query.mock.calls[0];
    expect(sql).toContain("HAVING COUNT(DISTINCT o.id)>=$2");
    expect(sql).toContain("compatiblewith");
    expect(sql).toContain("cp.compatibility_keys && ARRAY");
    expect(values).toEqual(["source-product", 3, 8]);
  });

  test("trending data includes unique wishlist activity and delivered purchases", async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await repository.trending({ limit: 8, windowDays: 30 });
    const sql = pool.query.mock.calls[0][0];
    expect(sql).toContain("COUNT(DISTINCT w.user_id)");
    expect(sql).toContain("COUNT(DISTINCT o.id)");
    expect(sql).toContain("p.status='ACTIVE' AND p.deleted_at IS NULL");
  });
});
