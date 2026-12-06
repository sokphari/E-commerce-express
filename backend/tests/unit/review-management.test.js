jest.mock("../../src/config/database", () => ({ connect: jest.fn(), query: jest.fn() }));

const pool = require("../../src/config/database");
const reviewRepository = require("../../src/repositories/review-management.repository");
const { createReviewSchema, updateReviewSchema, moderateSchema } = require("../../src/validators/review.validator");

const id = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const productId = "33333333-3333-4333-8333-333333333333";
const variantId = "44444444-4444-4444-8444-444444444444";

describe("review management unit rules", () => {
  beforeEach(() => jest.clearAllMocks());

  test("review submission accepts only explicit order-item content and strips client identity flags", () => {
    const parsed = createReviewSchema.parse({
      body: { orderItemId: id, rating: 5, title: "  Great  ", comment: "  Works well  ", userId, verifiedPurchase: true },
      params: { productId },
      query: {},
    });

    expect(parsed.body).toEqual({ orderItemId: id, rating: 5, title: "Great", comment: "Works well" });
    expect(parsed.body).not.toHaveProperty("userId");
    expect(parsed.body).not.toHaveProperty("verifiedPurchase");
    expect(() => createReviewSchema.parse({ body: { orderItemId: id, rating: 6, comment: "Invalid rating" }, params: { productId }, query: {} })).toThrow();
  });

  test("review edits and moderation reasons are validated before repository calls", () => {
    expect(updateReviewSchema.parse({ body: { rating: 1, comment: "A legitimate negative review" }, params: { id }, query: {} }).body.rating).toBe(1);
    expect(() => updateReviewSchema.parse({ body: {}, params: { id }, query: {} })).toThrow();
    expect(() => moderateSchema.parse({ body: { reason: "  " }, params: { id }, query: {} })).toThrow();
    expect(moderateSchema.parse({ body: { reason: "Policy review" }, params: { id }, query: {} }).body.reason).toBe("Policy review");
  });

  test("creates a verified review transactionally and hydrates its response only after commit", async () => {
    const events = [];
    const client = {
      query: jest.fn(async (sql) => {
        events.push(`tx:${sql}`);
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("FROM review_settings")) return { rows: [{ submissions_enabled: true, verified_purchase_required: true, manual_moderation_required: true, eligibility_days: null, max_title_length: 120, max_comment_length: 2000 }] };
        if (sql.includes("FROM order_items oi JOIN orders")) return { rows: [{ id, product_id: productId, product_variant_id: variantId, user_id: userId, fulfillment_status: "DELIVERED", lifecycle_status: "COMPLETED", is_replacement: false, created_at: new Date() }] };
        if (sql.includes("INSERT INTO reviews")) return { rows: [{ id }] };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValue(client);
    pool.query.mockImplementation(async (sql) => {
      events.push(`read:${sql}`);
      if (sql.includes("FROM reviews r JOIN users")) return { rows: [{ id, user_id: userId, product_id: productId, order_item_id: id, product_variant_id: variantId, rating: 5, title: "Great", comment: "Works well", status: "PENDING", created_at: new Date(), updated_at: new Date(), first_name: "Test", last_name: "Customer", product_name: "Phone", product_slug: "phone", verified_purchase: true, helpful_count: 0, has_voted: false, admin_reply: null, media: [], current_rating: 5, current_title: "Great", current_comment: "Works well" }] };
      if (sql.includes("FROM review_media")) return { rows: [] };
      throw new Error(`Unexpected hydration query: ${sql}`);
    });

    const review = await reviewRepository.createReview({ userId, productId, orderItemId: id, rating: 5, title: "Great", comment: "Works well" });

    expect(review).toMatchObject({ id, status: "PENDING", verified_purchase: true });
    expect(client.query).toHaveBeenCalledWith("COMMIT");
    expect(events.findIndex((event) => event === "tx:COMMIT")).toBeLessThan(events.findIndex((event) => event.startsWith("read:")));
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE OF oi,o"), [id]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test("rejects invalid moderation transitions and rolls back without changing review content", async () => {
    const client = {
      query: jest.fn(async (sql) => {
        if (sql === "BEGIN" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("SELECT * FROM reviews WHERE id=$1 FOR UPDATE")) return { rows: [{ id, product_id: productId, status: "APPROVED" }] };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValue(client);

    await expect(reviewRepository.moderate({ id, actorId: userId, action: "approve", reason: "Already published" })).rejects.toMatchObject({ statusCode: 409 });

    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.query.mock.calls.some(([sql]) => String(sql).startsWith("UPDATE reviews SET"))).toBe(false);
    expect(pool.query).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
