const request = require("supertest");
const app = require("../../src/app");
const pool = require("../../src/config/database");
const { hashPassword } = require("../../src/utils/password");
const { randomUUID } = require("node:crypto");
const inventoryOperations = require("../../src/services/inventory-operations.service");
const paymentMedia = require("../../src/services/payment-media.service");
const { closeRedisClient } = require("../../src/config/redis");

const stamp = Date.now();
const prefix = `jest_${stamp}`;
const recommendationSessionIds=[];
const password = "Password123";
let originalBankTransferMethod = null;
let originalKhqrMethod = null;
let testUploadedQrKey = null;

async function removePaymentFixtures(orderIds, userIds) {
  if (!orderIds.length && !userIds.length) return;
  const client = await pool.connect();
  try {
    const evidence = await client.query("SELECT evidence_reference FROM payment_verifications WHERE payment_id IN (SELECT id FROM payments WHERE order_id=ANY($1::uuid[]))", [orderIds]);
    await Promise.all(evidence.rows.filter(row => row.evidence_reference?.startsWith("private:")).map(row => paymentMedia.removePrivate(row.evidence_reference.slice(8))));
    // The integration database runs as its dedicated postgres test role. The
    // narrowly scoped fixture purge suppresses append-only triggers only while
    // removing records tied to this run's unique jest-prefixed users/orders.
    await client.query("SET session_replication_role = replica");
    await client.query(`DELETE FROM payment_reconciliation_items WHERE payment_id IN (SELECT id FROM payments WHERE order_id=ANY($1::uuid[])) OR refund_id IN (SELECT id FROM refunds WHERE order_id=ANY($1::uuid[]))`, [orderIds]);
    await client.query("DELETE FROM refund_events WHERE refund_id IN (SELECT id FROM refunds WHERE order_id=ANY($1::uuid[]))", [orderIds]);
    await client.query("DELETE FROM refunds WHERE order_id=ANY($1::uuid[])", [orderIds]);
    await client.query("DELETE FROM payment_verifications WHERE payment_id IN (SELECT id FROM payments WHERE order_id=ANY($1::uuid[]))", [orderIds]);
    await client.query("DELETE FROM payment_attempts WHERE payment_id IN (SELECT id FROM payments WHERE order_id=ANY($1::uuid[]))", [orderIds]);
    await client.query("DELETE FROM payment_events WHERE payment_id IN (SELECT id FROM payments WHERE order_id=ANY($1::uuid[]))", [orderIds]);
    await client.query("DELETE FROM payment_reconciliations WHERE created_by=ANY($1::uuid[])", [userIds]);
    await client.query("DELETE FROM payment_idempotency_keys WHERE actor_user_id=ANY($1::uuid[])", [userIds]);
  } finally {
    await client.query("SET session_replication_role = origin");
    client.release();
  }
}

async function cleanup() {
  if(recommendationSessionIds.length){
    await pool.query("DELETE FROM customer_product_interactions WHERE actor_key=ANY($1::text[])",[recommendationSessionIds.map((id)=>`s:${id}`)]);
    recommendationSessionIds.length=0;
  }
  const userEmails = [
    `${prefix}_customer@example.com`,
    `${prefix}_other@example.com`,
    `${prefix}_admin@example.com`,
    `${prefix}_finance_admin@example.com`,
    `${prefix}_managed@example.com`,
    `${prefix}_cod@example.com`,
  ];

  const users = await pool.query("SELECT id FROM users WHERE email = ANY($1::text[])", [userEmails]);
  const userIds = users.rows.map((row) => row.id);

  if (userIds.length) {
    await pool.query("DELETE FROM checkout_idempotency WHERE user_id = ANY($1::uuid[])", [userIds]);
    await pool.query("DELETE FROM admin_audit_logs WHERE actor_user_id = ANY($1::uuid[]) OR target_user_id = ANY($1::uuid[])", [userIds]);
    await pool.query("DELETE FROM inventory_idempotency_operations WHERE actor_user_id = ANY($1::uuid[])", [userIds]);
    const orders = await pool.query("SELECT id FROM orders WHERE user_id = ANY($1::uuid[])", [userIds]);
    const orderIds = orders.rows.map((row) => row.id);

    if (orderIds.length) {
      await removePaymentFixtures(orderIds, userIds);
      const testReviewIds=(await pool.query("SELECT id FROM reviews WHERE user_id=ANY($1::uuid[])",[userIds])).rows.map(row=>row.id);
      if(testReviewIds.length){
        await pool.query("DELETE FROM review_media WHERE review_id=ANY($1::uuid[])",[testReviewIds]);
        await pool.query("DELETE FROM review_votes WHERE review_id=ANY($1::uuid[])",[testReviewIds]);
        await pool.query("DELETE FROM review_reports WHERE review_id=ANY($1::uuid[])",[testReviewIds]);
        await pool.query("DELETE FROM review_replies WHERE review_id=ANY($1::uuid[])",[testReviewIds]);
        await pool.query("DELETE FROM review_revisions WHERE review_id=ANY($1::uuid[])",[testReviewIds]);
        await pool.query("DELETE FROM review_moderation_history WHERE review_id=ANY($1::uuid[])",[testReviewIds]);
        await pool.query("DELETE FROM reviews WHERE id=ANY($1::uuid[])",[testReviewIds]);
      }
      await pool.query("DELETE FROM repair_records WHERE claim_id IN (SELECT wc.id FROM warranty_claims wc JOIN product_warranties pw ON pw.id=wc.warranty_id WHERE pw.order_id=ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM warranty_claim_events WHERE claim_id IN (SELECT wc.id FROM warranty_claims wc JOIN product_warranties pw ON pw.id=wc.warranty_id WHERE pw.order_id=ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM warranty_claims WHERE id IN (SELECT wc.id FROM warranty_claims wc JOIN product_warranties pw ON pw.id=wc.warranty_id WHERE pw.order_id=ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM product_warranties WHERE order_id=ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM return_inspections WHERE return_item_id IN (SELECT ri.id FROM return_items ri JOIN return_requests rr ON rr.id=ri.return_request_id WHERE rr.order_id=ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM return_receipts WHERE return_item_id IN (SELECT ri.id FROM return_items ri JOIN return_requests rr ON rr.id=ri.return_request_id WHERE rr.order_id=ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM return_status_history WHERE return_request_id IN (SELECT id FROM return_requests WHERE order_id=ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM return_items WHERE return_request_id IN (SELECT id FROM return_requests WHERE order_id=ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM return_requests WHERE order_id=ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM after_sales_idempotency WHERE actor_user_id=ANY($1::uuid[])", [userIds]);
      await pool.query(`WITH affected AS (SELECT DISTINCT si.settlement_id FROM cod_settlement_items si JOIN cod_collections c ON c.id=si.cod_collection_id WHERE c.order_id=ANY($1::uuid[])),
        removed AS (DELETE FROM cod_settlement_items WHERE settlement_id IN (SELECT settlement_id FROM affected) RETURNING settlement_id)
        DELETE FROM cod_settlements WHERE id IN (SELECT settlement_id FROM removed)`, [orderIds]);
      await pool.query("DELETE FROM shipment_status_history WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM delivery_attempts WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM delivery_proofs WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM delivery_assignments WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM cod_settlement_items WHERE cod_collection_id IN (SELECT id FROM cod_collections WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM cod_collections WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM shipment_items WHERE shipment_id IN (SELECT id FROM shipments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM shipments WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM fulfillment_events WHERE fulfillment_id IN (SELECT id FROM fulfillments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM fulfillment_items WHERE fulfillment_id IN (SELECT id FROM fulfillments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM fulfillments WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM fulfillment_idempotency WHERE actor_user_id=ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM inventory_returns WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM inventory_reservations WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM order_action_idempotency WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM order_notes WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM order_refund_obligations WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM payment_audit_logs WHERE payment_id IN (SELECT id FROM payments WHERE order_id = ANY($1::uuid[]))", [orderIds]);
      await pool.query("DELETE FROM order_status_history WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM inventory_movements WHERE reference_type = 'ORDER' AND reference_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM payments WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM order_items WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM orders WHERE id = ANY($1::uuid[])", [orderIds]);
    }
  }

  await pool.query("DELETE FROM review_moderation_history WHERE review_id IN (SELECT r.id FROM reviews r JOIN products p ON p.id=r.product_id WHERE p.name LIKE $1)", [`${prefix}%`]);
  await pool.query("DELETE FROM reviews WHERE product_id IN (SELECT id FROM products WHERE name LIKE $1)", [`${prefix}%`]);
  await pool.query("DELETE FROM wishlists WHERE product_id IN (SELECT id FROM products WHERE name LIKE $1)", [`${prefix}%`]);
  await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [userEmails]);
  await pool.query("DELETE FROM return_policies WHERE name='Jest return policy'");
  await pool.query("DELETE FROM warranty_policies WHERE name=$1", [`${prefix} warranty policy`]);
      await pool.query("DELETE FROM delivery_driver_profiles WHERE driver_reference LIKE $1", [`${prefix}%`]);
  await pool.query(
    "DELETE FROM inventory_movements WHERE product_variant_id IN (SELECT id FROM product_variants WHERE sku LIKE $1)",
    [`${prefix}%`]
  );
  await pool.query("DELETE FROM product_variants WHERE sku LIKE $1", [`${prefix}%`]);
  await pool.query("DELETE FROM products WHERE name LIKE $1", [`${prefix}%`]);
  await pool.query("DELETE FROM categories WHERE name LIKE $1", [`${prefix}%`]);
  await pool.query("DELETE FROM brands WHERE name LIKE $1", [`${prefix}%`]);
}

async function createAdmin() {
  const passwordHash = await hashPassword(password);
  await pool.query(
    "INSERT INTO users (first_name, last_name, email, password_hash, role) VALUES ($1, $2, $3, $4, 'ADMIN')",
    ["Jest", "Admin", `${prefix}_admin@example.com`, passwordHash]
  );

  const response = await request(app).post("/api/v1/auth/login").send({
    email: `${prefix}_admin@example.com`,
    password,
  });

  return response.body.data.tokens.accessToken;
}

describe("core PhoneHub API flow", () => {
  let customerToken;
  let customerId;
  let managedUserId;
  let otherToken;
  let adminToken;
  let financeAdminToken;
  let brandId;
  let categoryId;
  let childCategoryId;
  let productId;
  let variantId;
  let cartItemId;
  let addressId;
  let orderId;
  let paymentId;
  let reviewId;
  let warrantyPolicyId;

  beforeAll(async () => {
    await cleanup();
    adminToken = await createAdmin();
    const passwordHash = await hashPassword(password);
    await pool.query("INSERT INTO users (first_name,last_name,email,password_hash,role) VALUES($1,$2,$3,$4,'ADMIN')", ["Finance", "Admin", `${prefix}_finance_admin@example.com`, passwordHash]);
    const login = await request(app).post("/api/v1/auth/login").send({ email: `${prefix}_finance_admin@example.com`, password });
    financeAdminToken = login.body.data.tokens.accessToken;
  });

  afterAll(async () => {
    if (originalBankTransferMethod) {
      await pool.query("UPDATE payment_methods SET status=$2,customer_instructions=$3 WHERE id=$1", [originalBankTransferMethod.id, originalBankTransferMethod.status, originalBankTransferMethod.customer_instructions]);
      originalBankTransferMethod = null;
    }
    if (originalKhqrMethod) {
      await pool.query(`UPDATE payment_methods SET display_name=$2,merchant_account_name=$3,provider_name=$4,qr_image_key=$5,currency=$6,customer_instructions=$7,status=$8,submission_window_minutes=$9,verification_window_minutes=$10 WHERE id=$1`, [originalKhqrMethod.id,originalKhqrMethod.display_name,originalKhqrMethod.merchant_account_name,originalKhqrMethod.provider_name,originalKhqrMethod.qr_image_key,originalKhqrMethod.currency,originalKhqrMethod.customer_instructions,originalKhqrMethod.status,originalKhqrMethod.submission_window_minutes,originalKhqrMethod.verification_window_minutes]);
      originalKhqrMethod = null;
    }
    if (testUploadedQrKey) {
      await paymentMedia.removeQr(testUploadedQrKey);
      testUploadedQrKey = null;
    }
    await cleanup();
    await closeRedisClient();
    await pool.end();
  });

  test("registers and logs in customers", async () => {
    const registerResponse = await request(app).post("/api/v1/auth/register").send({
      firstName: "Jest",
      lastName: "Customer",
      email: `${prefix}_customer@example.com`,
      password,
    });

    expect(registerResponse.status).toBe(201);
    expect(registerResponse.body.data.user.email).toBe(`${prefix}_customer@example.com`);
    customerToken = registerResponse.body.data.tokens.accessToken;
    customerId = registerResponse.body.data.user.id;

    const otherResponse = await request(app).post("/api/v1/auth/register").send({
      firstName: "Jest",
      lastName: "Other",
      email: `${prefix}_other@example.com`,
      password,
    });

    expect(otherResponse.status).toBe(201);
    otherToken = otherResponse.body.data.tokens.accessToken;
  });

  test("admin manages users with validation, filters, and session revocation", async () => {
    const forbidden = await request(app)
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(forbidden.status).toBe(403);

    const createResponse = await request(app)
      .post("/api/v1/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        firstName: "Managed", lastName: "Account", email: `${prefix}_managed@example.com`,
        phone: "+855 12 345 678", role: "CUSTOMER", status: "ACTIVE",
        password: "ManagedPass123", passwordConfirmation: "ManagedPass123",
      });
    expect(createResponse.status).toBe(201);
    expect(createResponse.body.data.user.password_hash).toBeUndefined();
    managedUserId = createResponse.body.data.user.id;

    const duplicate = await request(app)
      .post("/api/v1/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "Duplicate", lastName: "Email", email: `${prefix}_managed@example.com`, password: "ManagedPass123", passwordConfirmation: "ManagedPass123" });
    expect(duplicate.status).toBe(409);

    const searched = await request(app)
      .get(`/api/v1/admin/users?search=345678&role=CUSTOMER&status=ACTIVE&limit=10&sort=name_asc`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(searched.status).toBe(200);
    expect(searched.body.data.some((user) => user.id === managedUserId)).toBe(true);
    expect(searched.body.pagination.limit).toBe(10);

    const detail = await request(app)
      .get(`/api/v1/admin/users/${managedUserId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.user.password_hash).toBeUndefined();

    const stats = await request(app)
      .get("/api/v1/admin/users/stats")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(stats.status).toBe(200);
    expect(stats.body.data.stats.totalUsers).toBeGreaterThan(0);

    const edited = await request(app)
      .patch(`/api/v1/admin/users/${managedUserId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: "Updated", phone: "+855 98 765 432" });
    expect(edited.status).toBe(200);
    expect(edited.body.data.user.firstName).toBe("Updated");

    const oldSession = await request(app).post("/api/v1/auth/login").send({ email: `${prefix}_managed@example.com`, password: "ManagedPass123" });
    expect(oldSession.status).toBe(200);
    const staleAccessToken = oldSession.body.data.tokens.accessToken;

    await request(app)
      .patch(`/api/v1/admin/users/${managedUserId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "SUSPENDED" })
      .expect(200);
    await request(app).get("/api/v1/users/me").set("Authorization", `Bearer ${staleAccessToken}`).expect(401);

    await request(app)
      .patch(`/api/v1/admin/users/${managedUserId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "ACTIVE" })
      .expect(200);

    const reset = await request(app)
      .post(`/api/v1/admin/users/${managedUserId}/password-reset`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ password: "ResetPass456", passwordConfirmation: "ResetPass456" });
    expect(reset.status).toBe(200);
    expect((await request(app).post("/api/v1/auth/login").send({ email: `${prefix}_managed@example.com`, password: "ManagedPass123" })).status).toBe(401);
    expect((await request(app).post("/api/v1/auth/login").send({ email: `${prefix}_managed@example.com`, password: "ResetPass456" })).status).toBe(200);

    const adminMe = await request(app).get("/api/v1/admin/me").set("Authorization", `Bearer ${adminToken}`);
    const selfSuspend = await request(app)
      .patch(`/api/v1/admin/users/${adminMe.body.data.user.id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "SUSPENDED" });
    expect(selfSuspend.status).toBe(400);
  });

  test("blocks customer from admin route and allows admin catalog setup", async () => {
    const blockedResponse = await request(app)
      .post("/api/v1/admin/brands")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ name: `${prefix} blocked brand` });

    expect(blockedResponse.status).toBe(403);

    const brandResponse = await request(app)
      .post("/api/v1/admin/brands")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: `${prefix} Brand` });

    expect(brandResponse.status).toBe(201);
    brandId = brandResponse.body.data.brand.id;

    const categoryResponse = await request(app)
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: `${prefix} Category` });

    expect(categoryResponse.status).toBe(201);
    categoryId = categoryResponse.body.data.category.id;

    const childResponse = await request(app)
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: `${prefix} Child Category`, parentId: categoryId });
    expect(childResponse.status).toBe(201);
    childCategoryId = childResponse.body.data.category.id;

    const categoryList = await request(app)
      .get(`/api/v1/admin/categories?search=${prefix}&sort=name_asc&limit=10`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(categoryList.status).toBe(200);
    expect(categoryList.body.data.find((item) => item.id === childCategoryId).parentName).toBe(`${prefix} Category`);

    const cyclicParent = await request(app)
      .patch(`/api/v1/admin/categories/${categoryId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentId: childCategoryId });
    expect(cyclicParent.status).toBe(400);

    const brandDetail = await request(app)
      .get(`/api/v1/admin/brands/${brandId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(brandDetail.status).toBe(200);
    expect(brandDetail.body.data.brand.productCount).toBe(0);

    await request(app)
      .patch(`/api/v1/admin/brands/${brandId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "INACTIVE" })
      .expect(200);
    const inactiveBrands = await request(app)
      .get(`/api/v1/admin/brands?search=${prefix}&status=INACTIVE`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(inactiveBrands.body.data.some((item) => item.id === brandId)).toBe(true);
    await request(app)
      .patch(`/api/v1/admin/brands/${brandId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "ACTIVE" })
      .expect(200);

    const forbiddenList = await request(app)
      .get("/api/v1/admin/brands")
      .set("Authorization", `Bearer ${customerToken}`);
    expect(forbiddenList.status).toBe(403);

    const missingToken = await request(app).get("/api/v1/admin/categories");
    expect(missingToken.status).toBe(401);
    const invalidToken = await request(app)
      .get("/api/v1/admin/categories")
      .set("Authorization", "Bearer invalid.token.value");
    expect(invalidToken.status).toBe(401);
  });

  test("creates product and variant, then lists public products", async () => {
    const productResponse = await request(app)
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        brandId,
        categoryId,
        name: `${prefix} Phone`,
        basePrice: 500,
        status: "ACTIVE",
        specifications: [{ key: "Display", value: "6.1 inch" }],
        images: [{ url: "https://example.com/test-phone.webp", altText: "Test phone" }],
      });

    expect(productResponse.status).toBe(201);
    productId = productResponse.body.data.product.id;

    const variantResponse = await request(app)
      .post(`/api/v1/admin/products/${productId}/variants`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        sku: `${prefix}-SKU`,
        color: "Black",
        storage: "128GB",
        ram: "8GB",
        price: 500,
        salePrice: 450,
        stockQuantity: 5,
        status: "ACTIVE",
      });

    expect(variantResponse.status).toBe(201);
    variantId = variantResponse.body.data.variant.id;

    const listResponse = await request(app).get(`/api/v1/products?search=${prefix}&availability=in_stock`);

    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data.some((product) => product.id === productId)).toBe(true);

    const exactBudget = await request(app).get(`/api/v1/products/budget-recommendations?budget=450.00&categoryId=${categoryId}&brandId=${brandId}&color=Black&storage=128GB&ram=8GB&limit=10`);
    expect(exactBudget.status).toBe(200);
    expect(exactBudget.body.data.products).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: productId, effectivePrice: "450.00", remainingBudget: "0.00", withinBudget: true, inStock: true }),
    ]));

    const belowBudget = await request(app).get(`/api/v1/products/budget-recommendations?budget=449.99&categoryId=${categoryId}&brandId=${brandId}`);
    expect(belowBudget.status).toBe(200);
    expect(belowBudget.body.data.products).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: productId })]));

    await pool.query("UPDATE product_variants SET sale_price_expires_at=NOW()-INTERVAL '1 second' WHERE id=$1", [variantId]);
    const expiredDiscount = await request(app).get(`/api/v1/products/budget-recommendations?budget=499.99&categoryId=${categoryId}&brandId=${brandId}`);
    expect(expiredDiscount.status).toBe(200);
    expect(expiredDiscount.body.data.products).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: productId })]));
    await pool.query("UPDATE product_variants SET sale_price_expires_at=NULL WHERE id=$1", [variantId]);

    const brandList = await request(app)
      .get(`/api/v1/admin/brands?search=${prefix}&sort=products_desc`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(brandList.body.data.find((item) => item.id === brandId).productCount).toBe(1);

    const categoryList = await request(app)
      .get(`/api/v1/admin/categories?search=${prefix}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(categoryList.body.data.find((item) => item.id === categoryId).productCount).toBe(1);
  });

  test("tracks permitted recommendation events with guest isolation, deduplication, and owner-scoped deletion", async () => {
    const sessionId=randomUUID();const otherSessionId=randomUUID();recommendationSessionIds.push(sessionId,otherSessionId);
    const invalidContext=await request(app).get("/api/v1/recommendations/personalized");
    expect(invalidContext.status).toBe(400);

    const optedOut=await request(app).post("/api/v1/interactions").set("X-PhoneHub-Session-Id",sessionId).send({interactionType:"PRODUCT_VIEW",productId,variantId});
    expect(optedOut.status).toBe(200);
    expect(optedOut.body.data.accepted).toBe(false);

    const forgedIdentity=await request(app).post("/api/v1/interactions").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled").send({interactionType:"PRODUCT_VIEW",productId,userId:customerId});
    expect(forgedIdentity.status).toBe(422);
    const forgedPurchase=await request(app).post("/api/v1/interactions").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled").send({interactionType:"PURCHASE_COMPLETED",productId});
    expect(forgedPurchase.status).toBe(422);

    const eventId=randomUUID();
    const accepted=await request(app).post("/api/v1/interactions").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled").send({interactionType:"PRODUCT_VIEW",productId,variantId,eventId});
    expect(accepted.status).toBe(202);
    expect(accepted.body.data.accepted).toBe(true);
    const duplicate=await request(app).post("/api/v1/interactions").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled").send({interactionType:"PRODUCT_VIEW",productId,variantId,eventId});
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.accepted).toBe(false);

    const ownHistory=await request(app).get("/api/v1/recommendations/recently-viewed").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled");
    expect(ownHistory.status).toBe(200);
    expect(ownHistory.body.data.map((product)=>product.id)).toContain(productId);
    const continueShopping=await request(app).get("/api/v1/recommendations/continue-shopping").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled");
    expect(continueShopping.status).toBe(200);
    expect(continueShopping.body.data.products.map((product)=>product.id)).toContain(productId);
    const similar=await request(app).get(`/api/v1/products/${productId}/similar`);
    expect(similar.status).toBe(200);
    expect(similar.body.data).not.toEqual(expect.arrayContaining([expect.objectContaining({id:productId})]));
    const accessories=await request(app).get(`/api/v1/products/${productId}/frequently-bought-together`);
    expect(accessories.status).toBe(200);
    expect(Array.isArray(accessories.body.data.products)).toBe(true);
    const atBudget=await request(app).get("/api/v1/recommendations/personalized?budget=450.00&limit=8").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled");
    expect(atBudget.status).toBe(200);
    expect(atBudget.body.data.products).toEqual(expect.arrayContaining([expect.objectContaining({id:productId,withinBudget:true,remainingBudget:"0.00"})]));
    const belowBudget=await request(app).get("/api/v1/recommendations/personalized?budget=449.99&limit=8").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled");
    expect(belowBudget.status).toBe(200);
    expect(belowBudget.body.data.products).not.toEqual(expect.arrayContaining([expect.objectContaining({id:productId})]));
    const otherHistory=await request(app).get("/api/v1/recommendations/recently-viewed").set("X-PhoneHub-Session-Id",otherSessionId).set("X-PhoneHub-Personalization","enabled");
    expect(otherHistory.status).toBe(200);
    expect(otherHistory.body.data).toEqual([]);

    const clear=await request(app).delete("/api/v1/account/browsing-history").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled");
    expect(clear.status).toBe(200);
    const cleared=await request(app).get("/api/v1/recommendations/recently-viewed").set("X-PhoneHub-Session-Id",sessionId).set("X-PhoneHub-Personalization","enabled");
    expect(cleared.body.data).toEqual([]);
  });

  test("protects recommendation preferences and admin controls with authentication and RBAC", async () => {
    const guest=await request(app).get("/api/v1/account/preferences");
    expect(guest.status).toBe(401);
    const customerAdmin=await request(app).get("/api/v1/admin/recommendations").set("Authorization",`Bearer ${customerToken}`);
    expect(customerAdmin.status).toBe(403);
    const admin=await request(app).get("/api/v1/admin/recommendations").set("Authorization",`Bearer ${adminToken}`);
    expect(admin.status).toBe(200);

    const saved=await request(app).patch("/api/v1/account/preferences").set("Authorization",`Bearer ${customerToken}`).send({personalizationEnabled:true});
    expect(saved.status).toBe(200);
    expect(saved.body.data.personalizationEnabled).toBe(true);
    const forbiddenBudget=await request(app).patch("/api/v1/account/preferences").set("Authorization",`Bearer ${customerToken}`).send({savedBudget:"1299.99"});
    expect(forbiddenBudget.status).toBe(422);
    const optedInBudget=await request(app).patch("/api/v1/account/preferences").set("Authorization",`Bearer ${customerToken}`).send({savedBudget:"1299.99",budgetSavedByChoice:true});
    expect(optedInBudget.status).toBe(200);
    expect(optedInBudget.body.data.savedBudget).toBe("1299.99");
  });

  test("compares live product variants, applies category attribute rules, and protects admin configuration", async () => {
    const forbidden = await request(app).get(`/api/v1/admin/categories/${categoryId}/comparison-attributes`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(forbidden.status).toBe(403);

    const attribute = await request(app).post(`/api/v1/admin/categories/${categoryId}/comparison-attributes`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "ram", label: "RAM", dataType: "measurement", unit: "GB", groupName: "Performance", displayOrder: 1, comparisonDirection: "higher" })
      .expect(201);
    expect(attribute.body.data.code).toBe("ram");

    const childCategory = await request(app).post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ parentId: categoryId, name: `${prefix} Child Phones`, status: "ACTIVE" }).expect(201);
    const otherProduct = await request(app).post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ categoryId: childCategory.body.data.category.id, name: `${prefix} Child Phone`, basePrice: 400, status: "ACTIVE", specifications: [{ key: "RAM", value: "12 GB" }] }).expect(201);
    const otherVariant = await request(app).post(`/api/v1/admin/products/${otherProduct.body.data.product.id}/variants`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ sku: `${prefix}-CHILD-SKU`, storage: "256GB", ram: "12GB", price: 400, stockQuantity: 3, status: "ACTIVE" }).expect(201);

    const comparison = await request(app).post("/api/v1/products/compare").send({
      budget: "450.00",
      items: [{ productId, variantId }, { productId: otherProduct.body.data.product.id, variantId: otherVariant.body.data.variant.id }],
    }).expect(200);
    expect(comparison.body.data.products[0]).toMatchObject({ effectivePrice: "450.00", budgetStatus: "WITHIN_BUDGET", remainingBudget: "0.00", inStock: true });
    expect(comparison.body.data.products[1]).toMatchObject({ effectivePrice: "400.00", remainingBudget: "50.00", inStock: true });
    const ram = comparison.body.data.comparisonGroups.flatMap((group) => group.attributes).find((item) => item.code === "ram");
    expect(ram).toMatchObject({ isDifferent: true, bestValueItemKeys: [`${otherProduct.body.data.product.id}:${otherVariant.body.data.variant.id}`] });

    const duplicate = await request(app).post("/api/v1/products/compare").send({ items: [{ productId, variantId }, { productId, variantId }] });
    expect(duplicate.status).toBe(422);
  });

  test("admin can view product assets and adjust stock with an audit record", async () => {
    const denied = await request(app)
      .get(`/api/v1/admin/products/${productId}`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(denied.status).toBe(403);

    const detail = await request(app)
      .get(`/api/v1/admin/products/${productId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.product.images).toHaveLength(1);
    expect(detail.body.data.product.specifications).toEqual([{ key: "Display", value: "6.1 inch" }]);

    const adjustmentKey = randomUUID();
    const adjusted = await request(app)
      .patch(`/api/v1/admin/variants/${variantId}/stock`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", adjustmentKey)
      .send({ delta: 3, note: "Received delivery", referenceCode: "TEST-RECEIPT-001", type: "STOCK_IN" });
    expect(adjusted.status).toBe(200);
    expect(Number(adjusted.body.data.variant.stockQuantity)).toBe(8);

    const movements = await request(app)
      .get(`/api/v1/admin/variants/${variantId}/inventory-movements`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(movements.status).toBe(200);
    expect(movements.body.data.some((movement) => movement.note === "Received delivery" && movement.quantity === 3 && movement.quantityBefore === 5 && movement.quantityAfter === 8 && movement.externalReference === "TEST-RECEIPT-001" && movement.createdBy)).toBe(true);
    const retry = await request(app)
      .patch(`/api/v1/admin/variants/${variantId}/stock`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", adjustmentKey)
      .send({ delta: 3, note: "Received delivery", referenceCode: "TEST-RECEIPT-001", type: "STOCK_IN" });
    expect(retry.status).toBe(200);
    expect(Number(retry.body.data.variant.stockQuantity)).toBe(8);
    const conflictingRetry = await request(app)
      .patch(`/api/v1/admin/variants/${variantId}/stock`)
      .set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", adjustmentKey)
      .send({ delta: 4, note: "Different payload", referenceCode: "TEST-RECEIPT-001", type: "STOCK_IN" });
    expect(conflictingRetry.status).toBe(409);
    const concurrentKey = randomUUID();
    const concurrentPayload = { variantId, delta: 2, type: "STOCK_IN", note: "Concurrent retry is applied once", referenceCode: "TEST-IDEMPOTENT-CONCURRENT" };
    const concurrentRetries = await Promise.all([
      request(app).post("/api/v1/admin/inventory/adjustments").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", concurrentKey).send(concurrentPayload),
      request(app).post("/api/v1/admin/inventory/adjustments").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", concurrentKey).send(concurrentPayload),
    ]);
    expect(concurrentRetries.map((response) => response.status)).toEqual([200, 200]);
    expect(concurrentRetries.map((response) => Number(response.body.data.variant.stockQuantity))).toEqual([10, 10]);
    const concurrentMovements = await pool.query("SELECT COUNT(*)::int AS count FROM inventory_movements WHERE product_variant_id=$1 AND external_reference = 'TEST-IDEMPOTENT-CONCURRENT'", [variantId]);
    expect(concurrentMovements.rows[0].count).toBe(1);
    const restoreFixtureStock = await request(app).patch(`/api/v1/admin/variants/${variantId}/stock`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ delta: -2, type: "STOCK_OUT", note: "Restore integration fixture stock", referenceCode: "TEST-FIXTURE-STOCK" });
    expect(restoreFixtureStock.status).toBe(200);
    expect(Number(restoreFixtureStock.body.data.variant.stockQuantity)).toBe(8);
    const missingKey = await request(app).patch(`/api/v1/admin/variants/${variantId}/stock`).set("Authorization", `Bearer ${adminToken}`).send({ delta: 1, type: "STOCK_IN", note: "Missing key", referenceCode: "TEST-MISSING" });
    expect(missingKey.status).toBe(400);
    const negative = await request(app).patch(`/api/v1/admin/variants/${variantId}/stock`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID()).send({ delta: -100, type: "STOCK_OUT", note: "Prevent negative stock", referenceCode: "TEST-NEG-001" });
    expect(negative.status).toBe(400);
  });

  test("manages cart and rejects stock overage", async () => {
    const addResponse = await request(app)
      .post("/api/v1/cart/items")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 2 });

    expect(addResponse.status).toBe(200);
    expect(addResponse.body.data.cart.summary.totalQuantity).toBe(2);
    cartItemId = addResponse.body.data.cart.items[0].id;

    const overStockResponse = await request(app)
      .patch(`/api/v1/cart/items/${cartItemId}`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ quantity: 10 });

    expect(overStockResponse.status).toBe(400);
  });

  test("creates address and checks out order", async () => {
    const addressResponse = await request(app)
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        recipientName: "Jest Customer",
        phone: "012345678",
        addressLine: "Street 1",
        city: "Phnom Penh",
      });

    expect(addressResponse.status).toBe(201);
    addressId = addressResponse.body.data.address.id;
    warrantyPolicyId=(await pool.query("INSERT INTO warranty_policies(name,category_id,provider,duration_days,start_policy,evidence_required,created_by,updated_by) VALUES($1,$2,'STORE',365,'DELIVERY',false,(SELECT id FROM users WHERE email=$3),(SELECT id FROM users WHERE email=$3)) RETURNING id",[`${prefix} warranty policy`,categoryId,`${prefix}_admin@example.com`])).rows[0].id;
    const stockBefore = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);

    const checkoutResponse = await request(app)
      .post("/api/v1/checkout")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" });

    expect(checkoutResponse.status).toBe(201);
    expect(checkoutResponse.body.data.order.items).toHaveLength(1);
    orderId = checkoutResponse.body.data.order.id;
    paymentId = checkoutResponse.body.data.payment.id;

    const stockAfter = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const reservation = await pool.query("SELECT reserved_quantity, status, expires_at FROM inventory_reservations WHERE order_id = $1", [orderId]);
    expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity));
    expect(reservation.rows).toHaveLength(1);
    expect(Number(reservation.rows[0].reserved_quantity)).toBe(2);
    expect(reservation.rows[0].status).toBe("ACTIVE");
    expect(reservation.rows[0].expires_at).toBeNull();

    const cartResponse = await request(app)
      .get("/api/v1/cart")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(cartResponse.body.data.cart.items).toHaveLength(0);
  });

  test("admin order views expose independent states, filters, invoice totals, and private notes", async () => {
    const denied = await request(app).get("/api/v1/admin/orders/stats").set("Authorization", `Bearer ${customerToken}`);
    expect(denied.status).toBe(403);
    const stats = await request(app).get("/api/v1/admin/orders/stats").set("Authorization", `Bearer ${adminToken}`).expect(200);
    expect(stats.body.data.stats.total).toBeGreaterThan(0);
    expect(stats.body.data.stats.pending).toBeGreaterThan(0);

    const customerSearch = encodeURIComponent(`${prefix}_customer@example.com`);
    const list = await request(app).get(`/api/v1/admin/orders?search=${customerSearch}&lifecycleStatus=PENDING&paymentMethod=CASH_ON_DELIVERY&limit=10`)
      .set("Authorization", `Bearer ${adminToken}`).expect(200);
    expect(list.body.data.some((row) => row.id === orderId && row.totalQuantity === 2)).toBe(true);

    const detail = await request(app).get(`/api/v1/admin/orders/${orderId}`).set("Authorization", `Bearer ${adminToken}`).expect(200);
    expect(detail.body.data.order).toMatchObject({ orderLifecycleStatus: "PENDING", fulfillmentStatus: "UNFULFILLED", inventoryMode: "RESERVED" });
    expect(detail.body.data.order.items[0].reservationStatus).toBe("ACTIVE");
    expect(detail.body.data.order.shippingAddressSnapshot.recipientName).toBe("Jest Customer");
    expect((await request(app).get(`/api/v1/admin/orders/${orderId}/available-actions`).set("Authorization", `Bearer ${adminToken}`).expect(200)).body.data.actions).toContain("confirm");

    const invoice = await request(app).get(`/api/v1/admin/orders/${orderId}/invoice`).set("Authorization", `Bearer ${adminToken}`).expect(200);
    expect(invoice.body.data.invoice.outstandingAmount).toBe(invoice.body.data.invoice.totalAmount);
    expect(invoice.body.data.invoice.items[0].unitPrice).toBeTruthy();

    await request(app).post(`/api/v1/admin/orders/${orderId}/notes`).set("Authorization", `Bearer ${adminToken}`)
      .send({ note: "Internal packing reminder for integration test" }).expect(201);
    const updated = await request(app).get(`/api/v1/admin/orders/${orderId}`).set("Authorization", `Bearer ${adminToken}`).expect(200);
    expect(updated.body.data.order.internalNotes[0].note).toBe("Internal packing reminder for integration test");
    const customerView = await request(app).get(`/api/v1/orders/${orderId}`).set("Authorization", `Bearer ${customerToken}`).expect(200);
    expect(customerView.body.data.order.internalNotes).toBeUndefined();
  });

  test("serializes concurrent checkouts for one cart and reserves once", async () => {
    const addResponse = await request(app)
      .post("/api/v1/cart/items")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 });

    expect(addResponse.status).toBe(200);

    const stockBefore = await pool.query(
      "SELECT stock_quantity FROM product_variants WHERE id = $1",
      [variantId]
    );
    const reservationsBefore = await pool.query("SELECT COUNT(*)::int AS count FROM inventory_reservations WHERE product_variant_id = $1 AND status = 'ACTIVE'", [variantId]);

    const checkoutRequests = await Promise.all([
      request(app)
        .post("/api/v1/checkout")
        .set("Authorization", `Bearer ${customerToken}`)
        .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" }),
      request(app)
        .post("/api/v1/checkout")
        .set("Authorization", `Bearer ${customerToken}`)
        .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" }),
    ]);

    expect(checkoutRequests.map((response) => response.status).sort()).toEqual([201, 400]);

    const stockAfter = await pool.query(
      "SELECT stock_quantity FROM product_variants WHERE id = $1",
      [variantId]
    );
    const reservationsAfter = await pool.query("SELECT COUNT(*)::int AS count FROM inventory_reservations WHERE product_variant_id = $1 AND status = 'ACTIVE'", [variantId]);

    expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity));
    expect(reservationsAfter.rows[0].count - reservationsBefore.rows[0].count).toBe(1);
  });

  test("serializes cart edits with checkout without losing the cart update", async () => {
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const stockBefore = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const [checkoutResponse, addResponse] = await Promise.all([
      request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`)
        .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" }),
      request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
        .send({ productVariantId: variantId, quantity: 1 }),
    ]);
    expect(checkoutResponse.status).toBe(201);
    expect(addResponse.status).toBe(200);
    const orderQuantity = checkoutResponse.body.data.order.items.reduce((sum, item) => sum + Number(item.quantity), 0);
    const cartResponse = await request(app).get("/api/v1/cart").set("Authorization", `Bearer ${customerToken}`);
    const cartQuantity = cartResponse.body.data.cart.summary.totalQuantity;
    expect(orderQuantity + cartQuantity).toBe(2);
    const stockAfter = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity));
  });

  test("different carts competing for the last unit cannot oversell", async () => {
    const variantResponse = await request(app)
      .post(`/api/v1/admin/products/${productId}/variants`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ sku: `${prefix}-LAST-UNIT`, price: 25, stockQuantity: 1, status: "ACTIVE" });
    expect(variantResponse.status).toBe(201);
    const lastUnitVariantId = variantResponse.body.data.variant.id;

    const otherAddressResponse = await request(app)
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ recipientName: "Other Customer", phone: "012000000", addressLine: "Street 2", city: "Phnom Penh" });
    expect(otherAddressResponse.status).toBe(201);

    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: lastUnitVariantId, quantity: 1 }).expect(200);
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${otherToken}`)
      .send({ productVariantId: lastUnitVariantId, quantity: 1 }).expect(200);

    const competing = await Promise.all([
      request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`)
        .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" }),
      request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${otherToken}`)
        .send({ addressId: otherAddressResponse.body.data.address.id, paymentMethod: "CASH_ON_DELIVERY" }),
    ]);
    expect(competing.map((response) => response.status).sort()).toEqual([201, 400]);
    const remaining = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [lastUnitVariantId]);
    const active = await pool.query("SELECT COALESCE(SUM(reserved_quantity),0)::int AS quantity FROM inventory_reservations WHERE product_variant_id = $1 AND status = 'ACTIVE'", [lastUnitVariantId]);
    expect(Number(remaining.rows[0].stock_quantity)).toBe(1);
    expect(active.rows[0].quantity).toBe(1);
    // If this customer lost the last-unit race, that unavailable item remains
    // in their cart. Clear it so later tests on the primary fixture SKU remain isolated.
    await request(app).delete("/api/v1/cart").set("Authorization", `Bearer ${customerToken}`).expect(200);
  });

  test("expires unpaid non-COD reservations and leaves COD reservations alone", async () => {
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const stockBefore = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const mockPaymentOrder = await request(app).post("/api/v1/checkout")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "MOCK_CARD" });
    expect(mockPaymentOrder.status).toBe(201);
    const mockOrderId = mockPaymentOrder.body.data.order.id;
    await pool.query("UPDATE inventory_reservations SET expires_at = NOW() - INTERVAL '1 minute' WHERE order_id = $1", [mockOrderId]);
    expect(await inventoryOperations.expireDueReservations()).toBe(1);
    const expired = await pool.query(`SELECT o.order_status, o.payment_status, r.status AS reservation_status, p.status AS payment_record_status
      FROM orders o JOIN inventory_reservations r ON r.order_id = o.id JOIN payments p ON p.order_id = o.id WHERE o.id = $1`, [mockOrderId]);
    expect(expired.rows[0]).toMatchObject({ order_status: "CANCELLED", payment_status: "CANCELLED", reservation_status: "EXPIRED", payment_record_status: "CANCELLED" });

    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const codOrderResponse = await request(app).post("/api/v1/checkout")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" });
    expect(codOrderResponse.status).toBe(201);
    const codOrderId = codOrderResponse.body.data.order.id;
    await pool.query("UPDATE inventory_reservations SET expires_at = NOW() - INTERVAL '1 minute' WHERE order_id = $1", [codOrderId]);
    expect(await inventoryOperations.expireDueReservations()).toBe(0);
    const codState = await pool.query("SELECT order_status FROM orders WHERE id = $1", [codOrderId]);
    expect(codState.rows[0].order_status).toBe("PENDING");
    await request(app).post(`/api/v1/orders/${codOrderId}/cancel`).set("Authorization", `Bearer ${customerToken}`).expect(200);
    const stockAfter = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity));
  });

  test("serializes concurrent shipment and cancellation without double stock changes", async () => {
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const checkoutResponse = await request(app).post("/api/v1/checkout")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" });
    expect(checkoutResponse.status).toBe(201);
    const raceOrderId = checkoutResponse.body.data.order.id;
    const confirmKey = randomUUID();
    await request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/confirm`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", confirmKey).send({ reason: "Concurrency test confirmation" }).expect(200);
    const replayedConfirm = await request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/confirm`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", confirmKey).send({ reason: "Concurrency test confirmation" }).expect(200);
    expect(replayedConfirm.body.replayed).toBe(true);
    const conflictingConfirm = await request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/confirm`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", confirmKey).send({ reason: "Changed confirmation note" }).expect(409);
    expect(conflictingConfirm.body.success).toBe(false);
    await request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/process`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Concurrency test processing" }).expect(200);
    await request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/ship`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Shipping before pack should fail" }).expect(409);
    await request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/pack`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Pack before shipping race" }).expect(200);
    const stockBefore = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const results = await Promise.all([
      request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/ship`).set("Authorization", `Bearer ${adminToken}`)
        .set("Idempotency-Key", randomUUID()).send({ reason: "Concurrent shipment" }),
      request(app).post(`/api/v1/admin/orders/${raceOrderId}/actions/cancel`).set("Authorization", `Bearer ${adminToken}`)
        .set("Idempotency-Key", randomUUID()).send({ reason: "Concurrent cancellation" }),
    ]);
    expect(results.filter((response) => response.status === 200)).toHaveLength(1);
    expect(results.every((response) => [200, 400, 409].includes(response.status))).toBe(true);
    const finalOrder = await pool.query("SELECT order_status FROM orders WHERE id = $1", [raceOrderId]);
    const reservation = await pool.query("SELECT status FROM inventory_reservations WHERE order_id = $1", [raceOrderId]);
    const stockAfter = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const sale = await pool.query("SELECT COUNT(*)::int AS count FROM inventory_movements WHERE reference_id = $1 AND type = 'SALE'", [raceOrderId]);
    if (finalOrder.rows[0].order_status === "SHIPPED") {
      expect(reservation.rows[0].status).toBe("CONSUMED");
      expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity) - 1);
      expect(sale.rows[0].count).toBe(1);
    } else {
      expect(finalOrder.rows[0].order_status).toBe("CANCELLED");
      expect(reservation.rows[0].status).toBe("RELEASED");
      expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity));
      expect(sale.rows[0].count).toBe(0);
    }
  });

  test("restores stock once when an eligible order is cancelled", async () => {
    const addResponse = await request(app)
      .post("/api/v1/cart/items")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 });
    expect(addResponse.status).toBe(200);

    const stockBefore = await pool.query(
      "SELECT stock_quantity FROM product_variants WHERE id = $1",
      [variantId]
    );
    const checkoutResponse = await request(app)
      .post("/api/v1/checkout")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" });
    expect(checkoutResponse.status).toBe(201);

    const cancelledOrderId = checkoutResponse.body.data.order.id;
    const cancelResponse = await request(app)
      .post(`/api/v1/orders/${cancelledOrderId}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(cancelResponse.status).toBe(200);
    expect(cancelResponse.body.data.order.orderStatus).toBe("CANCELLED");

    const duplicateCancelResponse = await request(app)
      .post(`/api/v1/orders/${cancelledOrderId}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`);
    expect(duplicateCancelResponse.status).toBe(400);

    const stockAfter = await pool.query(
      "SELECT stock_quantity FROM product_variants WHERE id = $1",
      [variantId]
    );
    const reservation = await pool.query("SELECT status, released_at, release_reason FROM inventory_reservations WHERE order_id = $1", [cancelledOrderId]);
    const cancelMovements = await pool.query(
      "SELECT COUNT(*)::int AS count FROM inventory_movements WHERE reference_type = 'ORDER' AND reference_id = $1 AND type = 'ORDER_CANCEL'",
      [cancelledOrderId]
    );

    expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity));
    expect(cancelMovements.rows[0].count).toBe(0);
    expect(reservation.rows[0].status).toBe("RELEASED");
    expect(reservation.rows[0].released_at).toBeTruthy();
  });

  test("legacy already-deducted orders restore stock on cancellation without a reservation", async () => {
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const stockBefore = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const checkoutResponse = await request(app).post("/api/v1/checkout")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "CASH_ON_DELIVERY" });
    expect(checkoutResponse.status).toBe(201);
    const legacyOrderId = checkoutResponse.body.data.order.id;
    await pool.query("DELETE FROM inventory_reservations WHERE order_id = $1", [legacyOrderId]);
    await pool.query("UPDATE orders SET inventory_mode = 'LEGACY_DEDUCTED' WHERE id = $1", [legacyOrderId]);
    const simulatedDeduction = await pool.query(`UPDATE product_variants SET stock_quantity = stock_quantity - 1
      WHERE id = $1 RETURNING stock_quantity + 1 AS quantity_before, stock_quantity AS quantity_after`, [variantId]);
    await pool.query(`INSERT INTO inventory_movements (product_variant_id, type, quantity, reference_type, reference_id,
      note, created_by, quantity_before, quantity_after, external_reference)
      VALUES ($1, 'SALE', 1, 'ORDER', $2, 'Simulated pre-reservation checkout', $3, $4, $5, 'LEGACY-TEST')`,
    [variantId, legacyOrderId, customerId, simulatedDeduction.rows[0].quantity_before, simulatedDeduction.rows[0].quantity_after]);

    await request(app).post(`/api/v1/orders/${legacyOrderId}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`).expect(200);
    await request(app).post(`/api/v1/orders/${legacyOrderId}/cancel`)
      .set("Authorization", `Bearer ${customerToken}`).expect(400);
    const stockAfter = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const cancelMovement = await pool.query("SELECT COUNT(*)::int AS count FROM inventory_movements WHERE reference_id = $1 AND type = 'ORDER_CANCEL'", [legacyOrderId]);
    const reservations = await pool.query("SELECT COUNT(*)::int AS count FROM inventory_reservations WHERE order_id = $1", [legacyOrderId]);
    expect(Number(stockAfter.rows[0].stock_quantity)).toBe(Number(stockBefore.rows[0].stock_quantity));
    expect(cancelMovement.rows[0].count).toBe(1);
    expect(reservations.rows[0].count).toBe(0);
  });

  test("lists orders, payment records, and inventory movements after checkout", async () => {
    const customerOrdersResponse = await request(app)
      .get("/api/v1/orders")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(customerOrdersResponse.status).toBe(200);
    expect(customerOrdersResponse.body.data.some((order) => order.id === orderId)).toBe(true);

    const orderDetailResponse = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set("Authorization", `Bearer ${customerToken}`);

    expect(orderDetailResponse.status).toBe(200);
    expect(orderDetailResponse.body.data.order.id).toBe(orderId);
    expect(orderDetailResponse.body.data.order.items[0].productVariantId).toBe(variantId);

    const crossUserOrderResponse = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set("Authorization", `Bearer ${otherToken}`);

    expect(crossUserOrderResponse.status).toBe(404);

    const paymentsResponse = await request(app)
      .get(`/api/v1/admin/payments?orderId=${orderId}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(paymentsResponse.status).toBe(200);
    expect(paymentsResponse.body.data.some((payment) => payment.id === paymentId)).toBe(true);

    const paymentDetailResponse = await request(app)
      .get(`/api/v1/admin/payments/${paymentId}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(paymentDetailResponse.status).toBe(200);
    expect(paymentDetailResponse.body.data.payment.orderId).toBe(orderId);

    const paidResponse = await request(app)
      .patch(`/api/v1/admin/payments/${paymentId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "PAID", reason: "Cash collected at delivery; verified receipt" });

    expect(paidResponse.status).toBe(409);
    const unchangedPayment = await pool.query("SELECT status,transaction_status FROM payments WHERE id=$1", [paymentId]);
    expect(unchangedPayment.rows[0]).toMatchObject({ status: "PENDING", transaction_status: "PENDING" });
    const duplicatePaid = await request(app).patch(`/api/v1/admin/payments/${paymentId}/status`).set("Authorization", `Bearer ${adminToken}`).send({ status: "PAID", reason: "Duplicate check" });
    expect(duplicatePaid.status).toBe(409);
    const reports = await request(app).get("/api/v1/admin/reports?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(reports.status).toBe(200);
    expect(reports.body.data.report.payments.pending_count).toBeGreaterThanOrEqual(1);
    expect(Number(reports.body.data.report.sales.units_sold)).toBeGreaterThanOrEqual(2);
    expect(reports.body.data.report.alerts).toHaveProperty("low_stock_variants");
    expect(reports.body.data.report.fulfillment).toHaveProperty("avg_delivery_hours");
    expect(reports.body.data.metrics.grossProfit.limitations).toMatch(/historical COGS/i);
    const salesSummary = await request(app).get("/api/v1/admin/reports/sales/summary?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(salesSummary.status).toBe(200);
    expect(salesSummary.body.data).toHaveProperty("gross_merchandise_sales");
    expect(salesSummary.body.data).toHaveProperty("recognized_returns");
    expect(salesSummary.body.data.definitions.discounts).toMatch(/order-level/i);
    const salesProducts = await request(app).get("/api/v1/admin/reports/sales/products?page=1&pageSize=10&sort=net_sales").set("Authorization", `Bearer ${adminToken}`);
    expect(salesProducts.status).toBe(200);
    expect(salesProducts.body.data).toHaveProperty("pagination.totalItems");
    const salesTrend = await request(app).get("/api/v1/admin/reports/sales/trends?from=2000-01-01&to=2099-01-01&groupBy=month").set("Authorization", `Bearer ${adminToken}`);
    expect(salesTrend.status).toBe(200);
    expect(Array.isArray(salesTrend.body.data)).toBe(true);
    const discountReport = await request(app).get("/api/v1/admin/reports/sales/discounts?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(discountReport.status).toBe(200);
    const transactionReport = await request(app).get("/api/v1/admin/reports/sales/transactions?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(transactionReport.status).toBe(200);
    const salesExport = await request(app).get("/api/v1/admin/reports/sales/export.csv?from=2000-01-01&to=2099-01-01&report=products").set("Authorization", `Bearer ${adminToken}`);
    expect(salesExport.status).toBe(200);
    expect(salesExport.headers["content-type"]).toMatch(/text\/csv/);
    const orderSummary = await request(app).get("/api/v1/admin/reports/orders/summary?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(orderSummary.status).toBe(200);
    const orderBreakdowns = await request(app).get("/api/v1/admin/reports/orders/breakdowns?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(orderBreakdowns.status).toBe(200);
    const cancellationReport = await request(app).get("/api/v1/admin/reports/orders/cancellations?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(cancellationReport.status).toBe(200);
    const cancellationSummary = await request(app).get("/api/v1/admin/reports/orders/cancellations/summary?from=2000-01-01&to=2099-01-01").set("Authorization", `Bearer ${adminToken}`);
    expect(cancellationSummary.status).toBe(200);
    const customerSalesReport = await request(app).get("/api/v1/admin/reports/sales/summary").set("Authorization", `Bearer ${customerToken}`);
    expect(customerSalesReport.status).toBe(403);
    const invalidSalesPeriod = await request(app).get("/api/v1/admin/reports/sales/products?from=2026-12-08&to=2026-12-07").set("Authorization", `Bearer ${adminToken}`);
    expect(invalidSalesPeriod.status).toBe(422);
    const customerReport = await request(app).get("/api/v1/admin/reports").set("Authorization", `Bearer ${customerToken}`);
    expect(customerReport.status).toBe(403);
    const invalidReportRange = await request(app).get("/api/v1/admin/reports?from=2026-12-08&to=2026-12-07").set("Authorization", `Bearer ${adminToken}`);
    expect(invalidReportRange.status).toBe(422);

    const movementsResponse = await request(app)
      .get(`/api/v1/admin/variants/${variantId}/inventory-movements`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(movementsResponse.status).toBe(200);
    expect(movementsResponse.body.data.some((movement) => movement.type === "SALE" && movement.referenceId === orderId)).toBe(false);
    const reservationState = await pool.query("SELECT status, reserved_quantity FROM inventory_reservations WHERE order_id = $1", [orderId]);
    expect(reservationState.rows[0]).toMatchObject({ status: "ACTIVE", reserved_quantity: 2 });
  });

  test("supports wishlist list and removal", async () => {
    const addResponse = await request(app)
      .post(`/api/v1/wishlist/${productId}`)
      .set("Authorization", `Bearer ${customerToken}`);

    expect(addResponse.status).toBe(201);

    const duplicateResponse = await request(app)
      .post(`/api/v1/wishlist/${productId}`)
      .set("Authorization", `Bearer ${customerToken}`);

    expect(duplicateResponse.status).toBe(409);

    const listResponse = await request(app)
      .get("/api/v1/wishlist")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data.some((item) => item.product.id === productId)).toBe(true);

    const otherListResponse = await request(app)
      .get("/api/v1/wishlist")
      .set("Authorization", `Bearer ${otherToken}`);

    expect(otherListResponse.status).toBe(200);
    expect(otherListResponse.body.data.some((item) => item.product.id === productId)).toBe(false);

    const removeResponse = await request(app)
      .delete(`/api/v1/wishlist/${productId}`)
      .set("Authorization", `Bearer ${customerToken}`);

    expect(removeResponse.status).toBe(200);

    const removedListResponse = await request(app)
      .get("/api/v1/wishlist")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(removedListResponse.status).toBe(200);
    expect(removedListResponse.body.data.some((item) => item.product.id === productId)).toBe(false);
  });

  test("supports reviews after delivered purchase and admin approval", async () => {
    const reviewOrderItemId=(await pool.query("SELECT id FROM order_items WHERE order_id=$1 ORDER BY id LIMIT 1",[orderId])).rows[0].id;
    const pendingReviewResponse = await request(app)
      .post(`/api/v1/products/${productId}/reviews`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ orderItemId:reviewOrderItemId,rating: 5, comment: "Great test product" });

    expect(pendingReviewResponse.status).toBe(403);

    const stockBeforeFulfillment = await pool.query(
      "SELECT stock_quantity FROM product_variants WHERE id = $1",
      [variantId]
    );

    await request(app).post(`/api/v1/admin/orders/${orderId}/actions/confirm`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Order confirmed after stock check" }).expect(200);
    const started = await request(app).post(`/api/v1/admin/fulfillment/orders/${orderId}/start-picking`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID()).send({}).expect((res) => { if (res.status !== 200) throw new Error(JSON.stringify(res.body)); }).expect(200);
    const fulfillmentId = started.body.data.fulfillment.id;
    const fulfillmentItems = started.body.data.fulfillment.items;
    const stockBeforePicking = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    for (const item of fulfillmentItems) {
      await request(app).patch(`/api/v1/admin/fulfillment/fulfillments/${fulfillmentId}/items/${item.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ pickedQuantity: item.orderedQuantity, inspectionStatus: "PASSED", productCondition: "NEW", warehouseLocation: "A-01-01" }).expect(200);
    }
    await request(app).post(`/api/v1/admin/fulfillment/fulfillments/${fulfillmentId}/complete-picking`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID()).send({}).expect(200);
    expect((await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId])).rows[0].stock_quantity)
      .toBe(stockBeforePicking.rows[0].stock_quantity);
    await request(app).post(`/api/v1/admin/fulfillment/fulfillments/${fulfillmentId}/pack`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ packageCount: 1, notes: "Tamper seal verified" }).expect(200);
    const createdShipment = await request(app).post("/api/v1/admin/fulfillment/shipments")
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ fulfillmentId, deliveryMethod: "STANDARD", trackingNumber: `${prefix}-TRACK-001` }).expect((res) => { if (res.status !== 201) throw new Error(JSON.stringify(res.body)); }).expect(201);
    const shipmentId = createdShipment.body.data.shipment.id;
    const driver = await request(app).post("/api/v1/admin/fulfillment/drivers")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ driverReference: `${prefix}-DRIVER`, displayName: "Jest Driver", phone: "012123456", driverType: "INTERNAL" }).expect(201);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/assign`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ driverId: driver.body.data.id }).expect(200);
    const dispatchKey = randomUUID();
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/dispatch`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", dispatchKey)
      .send({ reason: "Package handed to assigned driver" }).expect(200);
    const stockAfterShipment = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    const replayDispatch = await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/dispatch`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", dispatchKey)
      .send({ reason: "Package handed to assigned driver" }).expect(200);
    expect(replayDispatch.body.data.replayed).toBe(true);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/out-for-delivery`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID()).send({}).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/fail`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ failureReason: "CUSTOMER_UNAVAILABLE", nextAction: "RETRY", notes: "No answer at address" }).expect(200);
    expect((await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId])).rows[0].stock_quantity)
      .toBe(stockAfterShipment.rows[0].stock_quantity);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/retry`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Customer confirmed availability" }).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/out-for-delivery`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID()).send({}).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipmentId}/deliver`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ recipientName: "Jest Customer", confirmationCode: "POD-TEST-001", notes: "Received in good condition" }).expect(200);
    const paymentAmount = await pool.query("SELECT amount::text FROM payments WHERE id=$1", [paymentId]);
    await request(app).post(`/api/v1/admin/fulfillment/cod/shipments/${shipmentId}/collect`)
      .set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ amount: paymentAmount.rows[0].amount, reference: `${prefix}-FIRST-COD`, method: "CASH" }).expect(200);
    const tracking = await request(app).get(`/api/v1/orders/${orderId}/tracking`).set("Authorization", `Bearer ${customerToken}`).expect(200);
    expect(tracking.body.data).toMatchObject({ shipmentNumber: createdShipment.body.data.shipment.shipmentNumber, status: "DELIVERED" });
    await request(app).get(`/api/v1/orders/${orderId}/tracking`).set("Authorization", `Bearer ${otherToken}`).expect(404);
    const paidDelivery = await pool.query("SELECT payment_status,lifecycle_status FROM orders WHERE id=$1", [orderId]);
    expect(paidDelivery.rows[0]).toMatchObject({ payment_status: "PAID", lifecycle_status: "COMPLETED" });
    const issuedWarranty=await pool.query("SELECT warranty_reference,policy_id,starts_at,expires_at FROM product_warranties WHERE order_id=$1",[orderId]);
    expect(issuedWarranty.rows).toHaveLength(1);
    expect(issuedWarranty.rows[0].policy_id).toBe(warrantyPolicyId);
    expect(new Date(issuedWarranty.rows[0].expires_at).getTime()).toBeGreaterThan(new Date(issuedWarranty.rows[0].starts_at).getTime());
    const saleMovementsForOrder = await pool.query(
      "SELECT COUNT(*)::int AS count FROM inventory_movements WHERE reference_type = 'ORDER' AND reference_id = $1 AND type = 'SALE'",
      [orderId]
    );
    expect(Number(stockAfterShipment.rows[0].stock_quantity)).toBe(Number(stockBeforeFulfillment.rows[0].stock_quantity) - 2);
    expect((await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId])).rows[0].stock_quantity)
      .toBe(stockAfterShipment.rows[0].stock_quantity);
    expect(saleMovementsForOrder.rows[0].count).toBe(1);
    const orderHistory = await pool.query("SELECT from_status,to_status,reason,changed_by FROM order_status_history WHERE order_id=$1 ORDER BY created_at", [orderId]);
    expect(orderHistory.rows.map((item) => item.to_status)).toEqual(expect.arrayContaining(["CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"]));
    expect(orderHistory.rows.every((item) => item.changed_by)).toBe(true);

    const orderItem = await pool.query("SELECT id, quantity FROM order_items WHERE order_id = $1", [orderId]);
    const returnInput = {
      orderId,
      returnReference: `${prefix}-RETURN-SELLABLE`,
      items: [{ orderItemId: orderItem.rows[0].id, quantity: 1, condition: "SELLABLE", restockEligible: true, reason: "Received and inspected; packaging intact" }],
    };
    const deniedReturn = await request(app).post("/api/v1/admin/inventory/returns/receive")
      .set("Authorization", `Bearer ${customerToken}`).send(returnInput);
    expect(deniedReturn.status).toBe(403);
    const beforeReturn = await pool.query("SELECT stock_quantity, unavailable_quantity FROM product_variants WHERE id = $1", [variantId]);
    const returned = await request(app).post("/api/v1/admin/inventory/returns/receive")
      .set("Authorization", `Bearer ${adminToken}`).send(returnInput);
    expect(returned.status).toBe(201);
    const replayedReturn = await request(app).post("/api/v1/admin/inventory/returns/receive")
      .set("Authorization", `Bearer ${adminToken}`).send(returnInput);
    expect(replayedReturn.status).toBe(201);
    const afterReplay = await pool.query("SELECT stock_quantity FROM product_variants WHERE id = $1", [variantId]);
    expect(Number(afterReplay.rows[0].stock_quantity)).toBe(Number(beforeReturn.rows[0].stock_quantity) + 1);

    const availableBeforeDamaged = await pool.query(`SELECT stock_quantity - unavailable_quantity -
      COALESCE((SELECT SUM(reserved_quantity) FROM inventory_reservations WHERE product_variant_id = $1 AND status = 'ACTIVE'),0) AS available
      FROM product_variants WHERE id = $1`, [variantId]);
    const damagedReturn = await request(app).post("/api/v1/admin/inventory/returns/receive")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ orderId, returnReference: `${prefix}-RETURN-DAMAGED`, items: [{ orderItemId: orderItem.rows[0].id, quantity: 1, condition: "DAMAGED", restockEligible: false, reason: "Received damaged; quarantine for inspection" }] });
    expect(damagedReturn.status).toBe(201);
    const afterDamaged = await pool.query(`SELECT stock_quantity, unavailable_quantity,
      stock_quantity - unavailable_quantity - COALESCE((SELECT SUM(reserved_quantity) FROM inventory_reservations WHERE product_variant_id = $1 AND status = 'ACTIVE'),0) AS available
      FROM product_variants WHERE id = $1`, [variantId]);
    expect(Number(afterDamaged.rows[0].unavailable_quantity)).toBe(1);
    expect(Number(afterDamaged.rows[0].available)).toBe(Number(availableBeforeDamaged.rows[0].available));

    const excessReturn = await request(app).post("/api/v1/admin/inventory/returns/receive")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ orderId, returnReference: `${prefix}-RETURN-EXCESS`, items: [{ orderItemId: orderItem.rows[0].id, quantity: 1, condition: "SELLABLE", restockEligible: true, reason: "Exceeds quantity previously shipped" }] });
    expect(excessReturn.status).toBe(409);

    const concurrentReviewSubmissions=await Promise.all([1,2].map(()=>request(app).post(`/api/v1/products/${productId}/reviews`).set("Authorization",`Bearer ${customerToken}`).send({orderItemId:reviewOrderItemId,rating:5,title:"Great product",comment:"Great test product"})));
    expect(concurrentReviewSubmissions.map(r=>r.status).sort()).toEqual([201,409]);
    const reviewResponse=concurrentReviewSubmissions.find(r=>r.status===201);
    expect(reviewResponse.body.data.review.status).toBe("PENDING");
    expect(reviewResponse.body.data.review.verifiedPurchase).toBe(true);
    reviewId = reviewResponse.body.data.review.id;
    const hiddenFromPublic=await request(app).get(`/api/v1/products/${productId}/reviews`).expect(200);
    expect(hiddenFromPublic.body.data.some(review=>review.id===reviewId)).toBe(false);
    await request(app).get(`/api/v1/products/${productId}/reviews/summary`).expect(200).then(response=>expect(response.body.data.reviewCount).toBe(0));
    await request(app).get(`/api/v1/admin/reviews/settings`).set("Authorization",`Bearer ${customerToken}`).expect(403);
    await request(app).post(`/api/v1/admin/reviews/${reviewId}/approve`).set("Authorization",`Bearer ${customerToken}`).send({reason:"Must be forbidden"}).expect(403);

    await request(app)
      .patch(`/api/v1/admin/reviews/${reviewId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "APPROVED", reason: "Verified against the completed order" })
      .expect(200);
    const reviewAudit = await pool.query("SELECT to_status,reason,changed_by FROM review_moderation_history WHERE review_id=$1 ORDER BY created_at DESC LIMIT 1", [reviewId]);
    expect(reviewAudit.rows[0]).toMatchObject({ to_status: "APPROVED", reason: "Verified against the completed order" });
    expect(reviewAudit.rows[0].changed_by).toBeTruthy();

    const publicReviews = await request(app).get(`/api/v1/products/${productId}/reviews`);
    expect(publicReviews.status).toBe(200);
    expect(publicReviews.body.data.some((review) => review.id === reviewId)).toBe(true);
    expect(publicReviews.body.data.find(review=>review.id===reviewId).verifiedPurchase).toBe(true);
    const initialRating=await request(app).get(`/api/v1/products/${productId}/reviews/summary`).expect(200);
    expect(initialRating.body.data).toMatchObject({reviewCount:1,averageRating:5,ratingDistribution:{1:0,2:0,3:0,4:0,5:1}});

    await request(app).post(`/api/v1/admin/reviews/${reviewId}/hide`).set("Authorization",`Bearer ${adminToken}`).send({reason:"Temporary policy review"}).expect(200);
    await request(app).get(`/api/v1/products/${productId}/reviews/summary`).expect(200).then(response=>expect(response.body.data.reviewCount).toBe(0));
    await request(app).post(`/api/v1/admin/reviews/${reviewId}/restore`).set("Authorization",`Bearer ${adminToken}`).send({reason:"Review complies with policy"}).expect(200);
    await request(app).get(`/api/v1/products/${productId}/reviews/summary`).expect(200).then(response=>expect(response.body.data.averageRating).toBe(5));

    const crossUserDelete = await request(app)
      .delete(`/api/v1/reviews/${reviewId}`)
      .set("Authorization", `Bearer ${otherToken}`);

    expect(crossUserDelete.status).toBe(404);

    const duplicateReviewResponse = await request(app)
      .post(`/api/v1/products/${productId}/reviews`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ orderItemId:reviewOrderItemId,rating: 4, comment: "Second review should not be allowed" });

    expect(duplicateReviewResponse.status).toBe(409);

    const updateReviewResponse = await request(app)
      .patch(`/api/v1/reviews/${reviewId}`)
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ rating: 4, comment: "Updated test product review" });

    expect(updateReviewResponse.status).toBe(200);
    expect(updateReviewResponse.body.data.review.rating).toBe(4);
    expect(updateReviewResponse.body.data.review.comment).toBe("Updated test product review");
    expect(updateReviewResponse.body.data.review.status).toBe("PENDING");
    expect((await request(app).get(`/api/v1/products/${productId}/reviews`)).body.data.find(r=>r.id===reviewId).rating).toBe(5);
    await request(app).post(`/api/v1/admin/reviews/${reviewId}/approve`).set("Authorization",`Bearer ${adminToken}`).send({reason:"Edited text reviewed"}).expect(200);
    const updatedRating=await request(app).get(`/api/v1/products/${productId}/reviews/summary`).expect(200);
    expect(updatedRating.body.data).toMatchObject({reviewCount:1,averageRating:4,ratingDistribution:{1:0,2:0,3:0,4:1,5:0}});
    const vote1=await request(app).post(`/api/v1/reviews/${reviewId}/helpful`).set("Authorization",`Bearer ${otherToken}`).send({}).expect(200);
    expect(vote1.body.data.helpfulCount).toBe(1);
    await request(app).post(`/api/v1/reviews/${reviewId}/helpful`).set("Authorization",`Bearer ${otherToken}`).send({}).expect(200);
    await request(app).delete(`/api/v1/reviews/${reviewId}/helpful`).set("Authorization",`Bearer ${otherToken}`).expect(200).then(response=>expect(response.body.data.helpfulCount).toBe(0));
    await request(app).post(`/api/v1/reviews/${reviewId}/report`).set("Authorization",`Bearer ${otherToken}`).send({reasonCode:"MISLEADING",explanation:"Test report"}).expect(201);
    await request(app).post(`/api/v1/reviews/${reviewId}/report`).set("Authorization",`Bearer ${otherToken}`).send({reasonCode:"MISLEADING",explanation:"Repeated report"}).expect(409);
    const reportQueue=await request(app).get("/api/v1/admin/reviews/reports").set("Authorization",`Bearer ${adminToken}`).expect(200);
    expect(reportQueue.body.data).toHaveLength(1);
    const underReviewReport=await request(app).post(`/api/v1/admin/reviews/reports/${reportQueue.body.data[0].id}/resolve`).set("Authorization",`Bearer ${adminToken}`).send({status:"UNDER_REVIEW",reason:"Investigating test report"});
    if(underReviewReport.status!==200)throw new Error(JSON.stringify(underReviewReport.body));
    await request(app).get("/api/v1/admin/reviews/reports").set("Authorization",`Bearer ${adminToken}`).expect(200).then(response=>expect(response.body.data).toHaveLength(1));
    expect((await pool.query("SELECT status FROM reviews WHERE id=$1",[reviewId])).rows[0].status).toBe("APPROVED");
    await request(app).post(`/api/v1/reviews/${reviewId}/withdraw`).set("Authorization",`Bearer ${customerToken}`).send({}).expect(200);
    const withdrawnRating=await request(app).get(`/api/v1/products/${productId}/reviews/summary`).expect(200);
    expect(withdrawnRating.body.data).toMatchObject({reviewCount:0,averageRating:null,ratingDistribution:{1:0,2:0,3:0,4:0,5:0}});

    const stockBeforeComplete = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    const completedOrder = await pool.query("SELECT payment_status,lifecycle_status,fulfillment_status FROM orders WHERE id=$1", [orderId]);
    expect(completedOrder.rows[0]).toMatchObject({ payment_status: "PAID", lifecycle_status: "COMPLETED", fulfillment_status: "DELIVERED" });
    const stockAfterComplete = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    expect(stockAfterComplete.rows[0].stock_quantity).toBe(stockBeforeComplete.rows[0].stock_quantity);
  });

  test("collects full COD after delivery and settles a driver batch once", async () => {
    const codCustomer = await request(app).post("/api/v1/auth/register").send({ firstName: "COD", lastName: "Customer", email: `${prefix}_cod@example.com`, password }).expect(201);
    const codToken = codCustomer.body.data.tokens.accessToken;
    const address = await request(app).post("/api/v1/addresses").set("Authorization", `Bearer ${codToken}`)
      .send({ recipientName: "COD Customer", phone: "012000111", addressLine: "Street 10", city: "Phnom Penh" }).expect(201);
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${codToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const checkout = await request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${codToken}`)
      .send({ addressId: address.body.data.address.id, paymentMethod: "CASH_ON_DELIVERY" }).expect(201);
    const codOrderId = checkout.body.data.order.id;
    await request(app).post(`/api/v1/admin/orders/${codOrderId}/actions/confirm`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "COD fulfillment test" }).expect(200);
    const started = await request(app).post(`/api/v1/admin/fulfillment/orders/${codOrderId}/start-picking`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({}).expect(200);
    const fulfillment = started.body.data.fulfillment;
    for (const item of fulfillment.items) await request(app).patch(`/api/v1/admin/fulfillment/fulfillments/${fulfillment.id}/items/${item.id}`)
      .set("Authorization", `Bearer ${adminToken}`).send({ pickedQuantity: item.orderedQuantity, inspectionStatus: "PASSED" }).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/fulfillments/${fulfillment.id}/complete-picking`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({}).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/fulfillments/${fulfillment.id}/pack`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ packageCount: 1 }).expect(200);
    const shipmentResponse = await request(app).post("/api/v1/admin/fulfillment/shipments").set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ fulfillmentId: fulfillment.id }).expect(201);
    const shipment = shipmentResponse.body.data.shipment;
    const driver = await request(app).post("/api/v1/admin/fulfillment/drivers").set("Authorization", `Bearer ${adminToken}`)
      .send({ driverReference: `${prefix}-COD-DRIVER`, displayName: "COD Delivery Partner", phone: "012000222", driverType: "INTERNAL" }).expect(201);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipment.id}/assign`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ driverId: driver.body.data.id }).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipment.id}/dispatch`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Handed to driver" }).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipment.id}/out-for-delivery`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({}).expect(200);
    await request(app).post(`/api/v1/admin/fulfillment/shipments/${shipment.id}/deliver`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ recipientName: "COD Customer", confirmationCode: "COD-POD" }).expect(200);
    const unpaid = await pool.query("SELECT payment_status,lifecycle_status FROM orders WHERE id=$1", [codOrderId]);
    expect(unpaid.rows[0]).toMatchObject({ payment_status: "PENDING", lifecycle_status: "PROCESSING" });
    const partial = await request(app).post(`/api/v1/admin/fulfillment/cod/shipments/${shipment.id}/collect`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ amount: Number(shipment.codAmount) - 1, reference: `${prefix}-COD-PARTIAL`, method: "CASH" });
    expect(partial.status).toBe(400);
    const collectionKey = randomUUID();
    const collected = await request(app).post(`/api/v1/admin/fulfillment/cod/shipments/${shipment.id}/collect`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", collectionKey).send({ amount: Number(shipment.codAmount), reference: `${prefix}-COD-COLLECTED`, method: "CASH" }).expect(200);
    expect(collected.body.data.collection.status).toBe("COLLECTED");
    const duplicateCollection = await request(app).post(`/api/v1/admin/fulfillment/cod/shipments/${shipment.id}/collect`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ amount: Number(shipment.codAmount), reference: `${prefix}-COD-DUPLICATE`, method: "CASH" });
    expect(duplicateCollection.status).toBe(409);
    const paid = await pool.query("SELECT payment_status,lifecycle_status FROM orders WHERE id=$1", [codOrderId]);
    expect(paid.rows[0]).toMatchObject({ payment_status: "PAID", lifecycle_status: "COMPLETED" });
    const settlements = await request(app).get(`/api/v1/admin/fulfillment/cod/collections?search=${encodeURIComponent(checkout.body.data.order.orderNumber)}`)
      .set("Authorization", `Bearer ${adminToken}`).expect(200);
    const collection = settlements.body.data.find((row) => row.orderId === codOrderId);
    expect(collection).toBeTruthy();
    const batch = await request(app).post("/api/v1/admin/fulfillment/cod/settlements").set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ collectionIds: [collection.id], receivedAmount: Number(collection.collectedAmount) }).expect(201);
    const settlementId = batch.body.data.settlement.id;
    await request(app).post(`/api/v1/admin/fulfillment/cod/settlements/${settlementId}/confirm`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ note: "Cash reconciled" }).expect(200);
    const settled = await pool.query("SELECT status,variance_amount FROM cod_settlements WHERE id=$1", [settlementId]);
    expect(settled.rows[0]).toMatchObject({ status: "SETTLED", variance_amount: "0.00" });
    const duplicateSettlement = await request(app).post("/api/v1/admin/fulfillment/cod/settlements").set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ collectionIds: [collection.id], receivedAmount: Number(collection.collectedAmount) });
    expect(duplicateSettlement.status).toBe(409);
  });

  test("verifies bank transfers, enforces unpaid-order controls, and executes a separately approved cancellation refund", async () => {
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const online = await request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "MOCK_CARD" }).expect(201);
    const onlineOrderId = online.body.data.order.id;
    await request(app).post(`/api/v1/admin/orders/${onlineOrderId}/actions/confirm`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Confirm online order" }).expect(200);
    await request(app).post(`/api/v1/admin/orders/${onlineOrderId}/actions/process`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Unpaid online order must not process" }).expect(409);
    await request(app).post(`/api/v1/admin/orders/${onlineOrderId}/actions/cancel`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Online payment was not completed" }).expect(200);

    const method = await pool.query("SELECT id,status,customer_instructions FROM payment_methods WHERE code='BANK_TRANSFER'");
    originalBankTransferMethod = method.rows[0];
    await request(app).patch(`/api/v1/admin/payments/methods/${originalBankTransferMethod.id}`).set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "ACTIVE", customerInstructions: "TEST ONLY — test environment receiving account" }).expect(200);

    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const transfer = await request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`)
      .send({ addressId, paymentMethod: "BANK_TRANSFER" }).expect(201);
    const bankOrderId = transfer.body.data.order.id;
    const bankPaymentId = transfer.body.data.payment.id;
    const expected = await pool.query("SELECT amount::text,currency FROM payments WHERE id=$1", [bankPaymentId]);
    const bankReference = `${prefix}-BANK-001`;
    await request(app).get("/api/v1/payment-methods").expect(200);
    await request(app).post(`/api/v1/payments/${bankPaymentId}/reference`).send({ reference: bankReference, amount: expected.rows[0].amount, currency: expected.rows[0].currency }).expect(401);
    await request(app).post(`/api/v1/payments/${bankPaymentId}/reference`).set("Authorization", `Bearer ${otherToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reference: bankReference, amount: expected.rows[0].amount, currency: expected.rows[0].currency }).expect(404);
    const submitted = await request(app).post(`/api/v1/payments/${bankPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reference: bankReference, amount: expected.rows[0].amount, currency: expected.rows[0].currency });
    if (submitted.status !== 201) throw new Error(JSON.stringify(submitted.body));
    const verificationId = submitted.body.data.id;
    await request(app).get(`/api/v1/payments/${bankPaymentId}/receipt`).set("Authorization", `Bearer ${otherToken}`).expect(404);
    const approval = await request(app).post(`/api/v1/admin/payments/verifications/${verificationId}/approve`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Matched exact amount and reference against the test bank ledger", actualAmount: expected.rows[0].amount, actualCurrency: expected.rows[0].currency, recipientConfirmed: true, referenceConfirmed: true });
    if (approval.status !== 200) throw new Error(JSON.stringify(approval.body));
    await request(app).get(`/api/v1/payments/${bankPaymentId}/receipt`).set("Authorization", `Bearer ${customerToken}`).expect(200);
    const verified = await pool.query("SELECT status,transaction_status FROM payments WHERE id=$1", [bankPaymentId]);
    expect(verified.rows[0]).toMatchObject({ status: "PAID", transaction_status: "SUCCEEDED" });
    const today = new Date().toISOString().slice(0, 10);
    const paymentStats = await request(app).get(`/api/v1/admin/payments/stats?currency=USD&fromDate=${today}&toDate=${today}`).set("Authorization", `Bearer ${adminToken}`).expect(200);
    expect(paymentStats.body.data).toHaveProperty("monthly");
    expect(paymentStats.body.data).toHaveProperty("attempts");
    expect(paymentStats.body.data).toHaveProperty("count");
    const filteredPayments = await request(app).get(`/api/v1/admin/payments?status=SUCCEEDED&paymentMethod=BANK_TRANSFER&currency=USD&fromDate=${today}&toDate=${today}&sort=amount_desc&limit=10`)
      .set("Authorization", `Bearer ${adminToken}`).expect(200);
    expect(filteredPayments.body.data.some(row => row.id === bankPaymentId)).toBe(true);

    const reconciliation = await request(app).post("/api/v1/admin/payments/reconciliations").set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ sourceType: "BANK_TRANSFER", accountLabel: "Test bank statement", currency: "USD", periodFrom: new Date().toISOString().slice(0, 10), periodTo: new Date().toISOString().slice(0, 10) }).expect(201);
    const reconciliationId = reconciliation.body.data.id;
    const item = await request(app).post(`/api/v1/admin/payments/reconciliations/${reconciliationId}/items`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ paymentId: bankPaymentId, externalReference: bankReference, entryType: "INTERNAL_PAYMENT", actualAmount: expected.rows[0].amount, currency: "USD" });
    if (item.status !== 201) throw new Error(JSON.stringify(item.body));
    expect(item.body.data.matchStatus).toBe("MATCHED");
    const completedReconciliation = await request(app).post(`/api/v1/admin/payments/reconciliations/${reconciliationId}/complete`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Test statement matched to the verified transaction" });
    if (completedReconciliation.status !== 200) throw new Error(JSON.stringify(completedReconciliation.body));

    const cancelled = await request(app).post(`/api/v1/admin/orders/${bankOrderId}/actions/cancel`).set("Authorization", `Bearer ${adminToken}`)
      .set("Idempotency-Key", randomUUID()).send({ reason: "Customer requested cancellation after payment verification" }).expect(200);
    expect(cancelled.body.data.order.orderLifecycleStatus).toBe("CANCELLED");
    const obligation = await pool.query("SELECT id,amount,status FROM order_refund_obligations WHERE order_id=$1", [bankOrderId]);
    expect(obligation.rows).toHaveLength(1);
    expect(obligation.rows[0].status).toBe("PENDING");
    const refund = await request(app).post("/api/v1/admin/payments/refunds").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ paymentId: bankPaymentId, amount: obligation.rows[0].amount, currency: "USD", reasonCode: "CANCELLED_ORDER", reason: "Return verified payment after cancellation" }).expect(201);
    await request(app).post("/api/v1/admin/payments/refunds").set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ paymentId: bankPaymentId, amount: obligation.rows[0].amount, currency: "USD", reasonCode: "CANCELLED_ORDER", reason: "Duplicate refund attempt" }).expect(409);
    const approvedRefund = await request(app).post(`/api/v1/admin/payments/refunds/${refund.body.data.id}/approve`).set("Authorization", `Bearer ${financeAdminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Second administrator reviewed the refund obligation" });
    if (approvedRefund.status !== 200) throw new Error(JSON.stringify(approvedRefund.body));
    await request(app).post(`/api/v1/admin/payments/refunds/${refund.body.data.id}/process`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Manual cash refund prepared" }).expect(200);
    await request(app).post(`/api/v1/admin/payments/refunds/${refund.body.data.id}/fail`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "The first cash disbursement was interrupted before payment" }).expect(200);
    await request(app).post(`/api/v1/admin/payments/refunds/${refund.body.data.id}/retry`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Retry after recounting cash" }).expect(200);
    await request(app).post(`/api/v1/admin/payments/refunds/${refund.body.data.id}/confirm`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Refund paid and matched to cash receipt", externalReference: `${prefix}-REFUND-001` }).expect(200);
    const settledObligation = await pool.query("SELECT status FROM order_refund_obligations WHERE order_id=$1", [bankOrderId]);
    const refundedPayment = await pool.query("SELECT status,transaction_status FROM payments WHERE id=$1", [bankPaymentId]);
    expect(settledObligation.rows[0].status).toBe("SETTLED");
    expect(refundedPayment.rows[0]).toMatchObject({ status: "REFUNDED", transaction_status: "SUCCEEDED" });

    const khqrMethodResult = await pool.query("SELECT * FROM payment_methods WHERE code='KHQR_STATIC'");
    originalKhqrMethod = khqrMethodResult.rows[0];
    const forbiddenConfig = await request(app).get("/api/v1/admin/payments/methods/khqr").set("Authorization", `Bearer ${customerToken}`);
    expect(forbiddenConfig.status).toBe(403);
    await request(app).patch("/api/v1/admin/payments/methods/khqr").set("Authorization", `Bearer ${customerToken}`)
      .send({ status: "ACTIVE" }).expect(403);
    await request(app).patch("/api/v1/admin/payments/methods/khqr").set("Authorization", `Bearer ${adminToken}`)
      .send({ displayName: "KHQR test", merchantAccountName: "PhoneHub Test Merchant", providerName: "Test Bank", currency: "USD", customerInstructions: "Test instructions", status: "ACTIVE" }).expect(400);
    await request(app).post(`/api/v1/admin/payments/methods/${originalKhqrMethod.id}/khqr-image`).set("Authorization", `Bearer ${adminToken}`)
      .send({ imageDataUrl: "data:image/png;base64,AAAAAAAAAAAAAAAAAAAA" }).expect(400);
    const fixturePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/O8sAAAAASUVORK5CYII=";
    const uploadedQr = await request(app).post(`/api/v1/admin/payments/methods/${originalKhqrMethod.id}/khqr-image`).set("Authorization", `Bearer ${adminToken}`)
      .send({ imageDataUrl: fixturePng }).expect(200);
    expect(uploadedQr.body.data.qrImageKey).toBeUndefined();
    testUploadedQrKey = (await pool.query("SELECT qr_image_key FROM payment_methods WHERE id=$1", [originalKhqrMethod.id])).rows[0].qr_image_key;
    await request(app).patch("/api/v1/admin/payments/methods/khqr").set("Authorization", `Bearer ${adminToken}`)
      .send({ displayName: "KHQR test", merchantAccountName: "PhoneHub Test Merchant", providerName: "Test Bank", currency: "USD", customerInstructions: "Test only; do not send money.", status: "ACTIVE" }).expect(200);
    await request(app).get("/api/v1/payment-methods").expect(200).then(response => expect(response.body.data.some(method => method.code === "KHQR_STATIC")).toBe(true));
    await request(app).get("/api/v1/payment-methods/KHQR_STATIC/qr").expect("Content-Type", /image\/png/).expect(200);

    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`)
      .send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const stockBeforeKhqr = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    const checkoutKey = randomUUID();
    const khqrOrder = await request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", checkoutKey)
      .send({ addressId, paymentMethod: "KHQR_STATIC" }).expect(201);
    const khqrReplay = await request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", checkoutKey)
      .send({ addressId, paymentMethod: "KHQR_STATIC" });
    if (khqrReplay.status !== 201) throw new Error(JSON.stringify(khqrReplay.body));
    expect(khqrReplay.body.data.order.id).toBe(khqrOrder.body.data.order.id);
    const khqrOrderId = khqrOrder.body.data.order.id;
    const khqrPaymentId = khqrOrder.body.data.payment.id;
    const ownedQr = await request(app).get(`/api/v1/payments/${khqrPaymentId}/qr`).set("Authorization", `Bearer ${customerToken}`).expect(200);
    expect(ownedQr.body.data.dataUrl).toMatch(/^data:image\/png;base64,/);
    await request(app).get(`/api/v1/payments/${khqrPaymentId}/qr`).set("Authorization", `Bearer ${otherToken}`).expect(404);
    const stockAfterKhqr = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    expect(Number(stockAfterKhqr.rows[0].stock_quantity)).toBe(Number(stockBeforeKhqr.rows[0].stock_quantity));
    const khqrAttempt = await pool.query("SELECT destination_snapshot,status FROM payment_attempts WHERE payment_id=$1", [khqrPaymentId]);
    expect(khqrAttempt.rows[0].destination_snapshot).toMatchObject({ merchantName: "PhoneHub Test Merchant", providerName: "Test Bank" });
    expect(khqrAttempt.rows[0].status).toBe("PENDING");
    expect((await request(app).get(`/api/v1/orders/${khqrOrderId}/payments`).set("Authorization", `Bearer ${customerToken}`).expect(200)).body.data[0].remainingAmount).toBeTruthy();
    const khqrExpected = await pool.query("SELECT amount::text,currency FROM payments WHERE id=$1", [khqrPaymentId]);
    const splitAmount = (Math.round(Number(khqrExpected.rows[0].amount) * 50) / 100).toFixed(2);
    const firstEvidence = await request(app).post(`/api/v1/payments/${khqrPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-001`, amount: splitAmount, currency: "USD", receiptDataUrl: fixturePng }).expect(201);
    await request(app).get(`/api/v1/payments/${khqrPaymentId}/evidence/${firstEvidence.body.data.id}`).set("Authorization", `Bearer ${otherToken}`).expect(404);
    const firstVerifiedAmount = await request(app).post(`/api/v1/admin/payments/verifications/${firstEvidence.body.data.id}/approve`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Matched first test installment against the test bank ledger", actualAmount: splitAmount, actualCurrency: "USD", recipientConfirmed: true, referenceConfirmed: true }).expect(200);
    expect(firstVerifiedAmount.body.data.partial).toBe(true);
    await request(app).post(`/api/v1/payments/${khqrPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-001`, amount: splitAmount, currency: "USD" }).expect(409);
    await request(app).post(`/api/v1/payments/${khqrPaymentId}/reference`).set("Authorization", `Bearer ${otherToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-OTHER`, amount: khqrExpected.rows[0].amount, currency: "USD" }).expect(404);
    const remainingAmount = (Number(khqrExpected.rows[0].amount) - Number(splitAmount)).toFixed(2);
    await request(app).post(`/api/v1/payments/${khqrPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-BAD-CURRENCY`, amount: remainingAmount, currency: "KHR" }).expect(400);
    const secondEvidence = await request(app).post(`/api/v1/payments/${khqrPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-002`, amount: remainingAmount, currency: "USD" });
    if (secondEvidence.status !== 201) throw new Error(JSON.stringify(secondEvidence.body));
    await request(app).post(`/api/v1/admin/payments/verifications/${secondEvidence.body.data.id}/approve`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Reject incorrect currency from reviewer input", actualAmount: remainingAmount, actualCurrency: "KHR", recipientConfirmed: true, referenceConfirmed: true }).expect(400);
    await request(app).post(`/api/v1/admin/payments/verifications/${secondEvidence.body.data.id}/reject`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "The submitted evidence did not match the test bank record" }).expect(200);
    const correctedEvidence = await request(app).post(`/api/v1/payments/${khqrPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-002`, amount: remainingAmount, currency: "USD" }).expect(201);
    await request(app).post(`/api/v1/admin/payments/verifications/${secondEvidence.body.data.id}/approve`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Matched remaining test installment against the test bank ledger", actualAmount: remainingAmount, actualCurrency: "USD", recipientConfirmed: true, referenceConfirmed: true }).expect(409);
    await request(app).post(`/api/v1/admin/payments/verifications/${correctedEvidence.body.data.id}/approve`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Matched corrected transaction against the test bank ledger", actualAmount: remainingAmount, actualCurrency: "USD", recipientConfirmed: true, referenceConfirmed: true }).expect(200);
    const paidKhqrOrder = await pool.query("SELECT payment_status,order_status FROM orders WHERE id=$1", [khqrOrderId]);
    expect(paidKhqrOrder.rows[0].payment_status).toBe("PAID");
    expect((await request(app).get(`/api/v1/payments/${khqrPaymentId}/receipt`).set("Authorization", `Bearer ${customerToken}`).expect(200)).body.data.verifiedAmount).toBe(khqrExpected.rows[0].amount);
    const verificationHistory = await pool.query("SELECT status FROM payment_verifications WHERE payment_id=$1 ORDER BY created_at", [khqrPaymentId]);
    expect(verificationHistory.rows.map(row => row.status)).toEqual(["APPROVED", "REJECTED", "APPROVED"]);
    const khqrAdminForbidden = await request(app).get("/api/v1/admin/payments/verifications").set("Authorization", `Bearer ${customerToken}`);
    expect(khqrAdminForbidden.status).toBe(403);

    await request(app).patch(`/api/v1/admin/variants/${variantId}/stock`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ delta: 10, note: "Add integration-only KHQR stock for multiple payment cases", referenceCode: `${prefix}-KHQR-STOCK`, type: "STOCK_IN" }).expect(200);
    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`).send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const stockBeforeOverpayment = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    const overpaidCheckout = await request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ addressId, paymentMethod: "KHQR_STATIC" }).expect(201);
    const overpaidOrderId = overpaidCheckout.body.data.order.id;
    const overpaidPaymentId = overpaidCheckout.body.data.payment.id;
    const overpaidExpected = await pool.query("SELECT amount::text FROM payments WHERE id=$1", [overpaidPaymentId]);
    const excessAmount = (Number(overpaidExpected.rows[0].amount) + 10).toFixed(2);
    const overpaidEvidence = await request(app).post(`/api/v1/payments/${overpaidPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-OVER`, amount: excessAmount, currency: "USD" }).expect(201);
    const approvePayload = { reason: "Matched the overpayment with the test bank ledger", actualAmount: excessAmount, actualCurrency: "USD", recipientConfirmed: true, referenceConfirmed: true };
    const concurrentApprovals = await Promise.all([
      request(app).post(`/api/v1/admin/payments/verifications/${overpaidEvidence.body.data.id}/approve`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID()).send(approvePayload),
      request(app).post(`/api/v1/admin/payments/verifications/${overpaidEvidence.body.data.id}/approve`).set("Authorization", `Bearer ${financeAdminToken}`).set("Idempotency-Key", randomUUID()).send(approvePayload),
    ]);
    expect(concurrentApprovals.map(response => response.status).sort()).toEqual([200, 409]);
    const excessObligation = await pool.query("SELECT amount::text,status FROM order_refund_obligations WHERE order_id=$1", [overpaidOrderId]);
    expect(excessObligation.rows[0]).toMatchObject({ amount: "10.00", status: "PENDING" });
    const stockAfterOverpayment = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    expect(stockAfterOverpayment.rows[0].stock_quantity).toBe(stockBeforeOverpayment.rows[0].stock_quantity);

    await request(app).post("/api/v1/cart/items").set("Authorization", `Bearer ${customerToken}`).send({ productVariantId: variantId, quantity: 1 }).expect(200);
    const expiredCheckout = await request(app).post("/api/v1/checkout").set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ addressId, paymentMethod: "KHQR_STATIC" }).expect(201);
    const expiredOrderId = expiredCheckout.body.data.order.id;
    const expiredPaymentId = expiredCheckout.body.data.payment.id;
    const expiredInventory = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    await pool.query("UPDATE inventory_reservations SET expires_at=NOW()-INTERVAL '1 second' WHERE order_id=$1 AND status='ACTIVE'", [expiredOrderId]);
    await inventoryOperations.expireDueReservations();
    const expiredOrder = await pool.query("SELECT order_status,payment_status FROM orders WHERE id=$1", [expiredOrderId]);
    expect(expiredOrder.rows[0]).toMatchObject({ order_status: "CANCELLED", payment_status: "CANCELLED" });
    const lateEvidence = await request(app).post(`/api/v1/payments/${expiredPaymentId}/reference`).set("Authorization", `Bearer ${customerToken}`).set("Idempotency-Key", randomUUID())
      .send({ reference: `${prefix}-KHQR-LATE`, amount: expiredCheckout.body.data.payment.amount, currency: "USD", paidAt: new Date().toISOString() }).expect(201);
    const lateApproval = await request(app).post(`/api/v1/admin/payments/verifications/${lateEvidence.body.data.id}/approve`).set("Authorization", `Bearer ${adminToken}`).set("Idempotency-Key", randomUUID())
      .send({ reason: "Confirmed late funds in the test bank ledger; order remains cancelled", actualAmount: expiredCheckout.body.data.payment.amount, actualCurrency: "USD", recipientConfirmed: true, referenceConfirmed: true }).expect(200);
    expect(lateApproval.body.data.late).toBe(true);
    const noRestoredReservation = await pool.query("SELECT COUNT(*)::int AS active FROM inventory_reservations WHERE order_id=$1 AND status='ACTIVE'", [expiredOrderId]);
    expect(noRestoredReservation.rows[0].active).toBe(0);
    expect((await pool.query("SELECT order_status,payment_status FROM orders WHERE id=$1", [expiredOrderId])).rows[0]).toMatchObject({ order_status: "CANCELLED", payment_status: "CANCELLED" });
    const expiredStockAfter = await pool.query("SELECT stock_quantity FROM product_variants WHERE id=$1", [variantId]);
    expect(expiredStockAfter.rows[0].stock_quantity).toBe(expiredInventory.rows[0].stock_quantity);

    await pool.query("UPDATE payment_methods SET status='INACTIVE' WHERE id=$1", [originalKhqrMethod.id]);
    await request(app).get("/api/v1/payment-methods/KHQR_STATIC/qr").expect(404);
    const historicalQr = await request(app).get(`/api/v1/payments/${khqrPaymentId}/qr`).set("Authorization", `Bearer ${customerToken}`).expect(200);
    expect(historicalQr.body.data.dataUrl).toBe(ownedQr.body.data.dataUrl);
  });

  test("after-sales returns are owner-scoped and quarantine stock until inspection", async () => {
    const adminId=(await pool.query("SELECT id FROM users WHERE email=$1",[`${prefix}_admin@example.com`])).rows[0].id;
    const product=(await pool.query("SELECT product_id,sku FROM product_variants WHERE id=$1",[variantId])).rows[0];
    const order=(await pool.query("INSERT INTO orders(user_id,order_number,shipping_address_snapshot,subtotal,total_amount,payment_status,order_status,lifecycle_status,fulfillment_status,inventory_mode) VALUES($1,$2,'{}'::jsonb,25,25,'PAID','DELIVERED','COMPLETED','DELIVERED','LEGACY_DEDUCTED') RETURNING id",[customerId,`${prefix}-RMA-TEST`])).rows[0];
    const returnPayment=(await pool.query("INSERT INTO payments(order_id,payment_method,amount,status,paid_at,payment_reference,transaction_status) VALUES($1,'KHQR_STATIC',25,'PAID',NOW(),$2,'SUCCEEDED') RETURNING id",[order.id,`${prefix}-RMA-PAY`])).rows[0];
    const item=(await pool.query("INSERT INTO order_items(order_id,product_id,product_variant_id,product_name,sku,unit_price,quantity,line_total) VALUES($1,$2,$3,'Return test product',$4,25,1,25) RETURNING id",[order.id,product.product_id,variantId,product.sku])).rows[0];
    const policy=(await pool.query("INSERT INTO return_policies(name,category_id,return_window_days,eligible_reasons,eligible_resolutions,created_by,updated_by) VALUES('Jest return policy',$1,30,ARRAY['DEFECTIVE_PRODUCT'],ARRAY['FULL_REFUND'], $2,$2) RETURNING id",[categoryId,adminId])).rows[0];
    await pool.query("UPDATE order_items SET return_policy_snapshot=jsonb_build_object('id',$2::text,'name','Jest return policy','version',1,'returnWindowDays',30,'eligibleReasons',ARRAY['DEFECTIVE_PRODUCT'],'eligibleResolutions',ARRAY['FULL_REFUND'],'evidenceRequired',false) WHERE id=$1",[item.id,policy.id]);
    const body={orderId:order.id,items:[{orderItemId:item.id,quantity:1,reason:"DEFECTIVE_PRODUCT",description:"Test defect description",resolution:"FULL_REFUND"}]};
    const key=randomUUID();
    const created=await request(app).post("/api/v1/returns").set("Authorization","Bearer "+customerToken).set("Idempotency-Key",key).send(body).expect(201);
    expect(created.body.data.rmaReference).toMatch(/^RMA-\d{4}-\d{6}$/);
    await request(app).get("/api/v1/returns/"+created.body.data.id).set("Authorization","Bearer "+otherToken).expect(404);
    await request(app).post("/api/v1/admin/after-sales/returns/"+created.body.data.id+"/approve").set("Authorization","Bearer "+customerToken).set("Idempotency-Key",randomUUID()).send({reason:"Policy applies"}).expect(403);
    await request(app).post("/api/v1/admin/after-sales/returns/"+created.body.data.id+"/approve").set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Policy applies"}).expect(200);
    const before=(await pool.query("SELECT stock_quantity,unavailable_quantity FROM product_variants WHERE id=$1",[variantId])).rows[0];
    const receipt={reason:"Return physically received",items:[{returnItemId:created.body.data.items[0].id,accessories:["Cable"],packagingCondition:"OPEN"}]};
    const receiptKey=randomUUID();
    await request(app).post("/api/v1/admin/after-sales/returns/"+created.body.data.id+"/receive").set("Authorization","Bearer "+adminToken).set("Idempotency-Key",receiptKey).send(receipt).expect(200);
    const quarantined=(await pool.query("SELECT stock_quantity,unavailable_quantity FROM product_variants WHERE id=$1",[variantId])).rows[0];
    expect(Number(quarantined.stock_quantity)).toBe(Number(before.stock_quantity)+1);
    expect(Number(quarantined.unavailable_quantity)).toBe(Number(before.unavailable_quantity)+1);
    await request(app).post("/api/v1/admin/after-sales/returns/"+created.body.data.id+"/receive").set("Authorization","Bearer "+adminToken).set("Idempotency-Key",receiptKey).send(receipt).expect(200);
    await request(app).post("/api/v1/admin/after-sales/returns/"+created.body.data.id+"/inspect").set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Inspection completed",items:[{returnItemId:created.body.data.items[0].id,condition:"SELLABLE",checklist:{power:"PASS"},findings:"Condition verified",recommendedResolution:"FULL_REFUND"}]}).expect(200);
    const after=(await pool.query("SELECT stock_quantity,unavailable_quantity FROM product_variants WHERE id=$1",[variantId])).rows[0];
    expect(after.stock_quantity).toBe(quarantined.stock_quantity);
    expect(after.unavailable_quantity).toBe(before.unavailable_quantity);
    const returnItemId=created.body.data.items[0].id;
    const refund=await request(app).post("/api/v1/admin/payments/refunds").set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({paymentId:returnPayment.id,amount:"25.00",currency:"USD",reasonCode:"APPROVED_RETURN",reason:"Inspected approved return",returnRequestId:created.body.data.id,returnItemId}).expect(201);
    expect((await pool.query("SELECT status FROM return_requests WHERE id=$1",[created.body.data.id])).rows[0].status).toBe("RESOLUTION_IN_PROGRESS");
    const refundPath=`/api/v1/admin/payments/refunds/${refund.body.data.id}`;
    await request(app).post(`${refundPath}/approve`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Return refund approved"}).expect(200);
    await request(app).post(`${refundPath}/process`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Finance ready to execute manual transfer"}).expect(200);
    await request(app).post(`${refundPath}/confirm`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Transfer verified on bank statement",externalReference:`${prefix}-REFUND-TRANSFER`}).expect(200);
    expect((await pool.query("SELECT status FROM return_requests WHERE id=$1",[created.body.data.id])).rows[0].status).toBe("COMPLETED");
    await pool.query("DELETE FROM return_policies WHERE name='Jest return policy'");
  });

  test("warranty claims enforce ownership, one open claim, and a complete service timeline", async () => {
    const item=(await pool.query("SELECT oi.id,oi.product_id,oi.product_variant_id,oi.sku,oi.product_name,p.category_id FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=$1 LIMIT 1",[orderId])).rows[0];
    const warranty=(await pool.query("SELECT id FROM product_warranties WHERE order_id=$1 AND order_item_id=$2",[orderId,item.id])).rows[0];
    expect(warranty).toBeTruthy();
    const body={warrantyId:warranty.id,reportedIssue:"The device does not power on"};
    const key=randomUUID();
    const created=await request(app).post("/api/v1/warranty-claims").set("Authorization","Bearer "+customerToken).set("Idempotency-Key",key).send(body).expect(201);
    expect(created.body.data.status).toBe("REQUESTED");
    const replay=await request(app).post("/api/v1/warranty-claims").set("Authorization","Bearer "+customerToken).set("Idempotency-Key",key).send(body).expect(201);
    expect(replay.body.data.id).toBe(created.body.data.id);
    await request(app).post("/api/v1/warranty-claims").set("Authorization","Bearer "+customerToken).set("Idempotency-Key",randomUUID()).send(body).expect(409);
    await request(app).get(`/api/v1/warranty-claims/${created.body.data.id}`).set("Authorization","Bearer "+customerToken).expect(200);
    await request(app).get(`/api/v1/warranty-claims/${created.body.data.id}`).set("Authorization","Bearer "+otherToken).expect(404);
    const base=`/api/v1/admin/after-sales/warranty-claims/${created.body.data.id}`;
    const approve=await request(app).post(`${base}/approve`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Coverage confirmed"});
    expect(approve.status).toBe(200);
    const intake=await request(app).post(`${base}/receive-device`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Device handed to the service desk in recorded condition"});
    expect(intake.status).toBe(200);
    const diagnosis=await request(app).post(`${base}/diagnose`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Device intake inspection completed",diagnosis:"Power circuit failure verified"}).expect(200);
    expect(diagnosis.body.data.status).toBe("DIAGNOSING");
    await request(app).post(`${base}/repair`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Repair work completed",repairActions:"Replaced faulty power board"}).expect(200);
    const completed=await request(app).post(`${base}/complete`).set("Authorization","Bearer "+adminToken).set("Idempotency-Key",randomUUID()).send({reason:"Final inspection passed",qualityResult:"PASS"}).expect(200);
    expect(completed.body.data.status).toBe("READY_FOR_RETURN");
    const received=await request(app).post(`/api/v1/warranty-claims/${created.body.data.id}/received`).set("Authorization","Bearer "+customerToken).set("Idempotency-Key",randomUUID()).send({}).expect(200);
    expect(received.body.data.status).toBe("COMPLETED");
    expect((await pool.query("SELECT status FROM warranty_claims WHERE id=$1",[created.body.data.id])).rows[0].status).toBe("COMPLETED");
  });

  test("archives rather than permanently deleting an ordered product", async () => {
    const response = await request(app)
      .delete(`/api/v1/admin/products/${productId}`)
      .set("Authorization", `Bearer ${adminToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.product.status).toBe("INACTIVE");

    const retained = await pool.query("SELECT id, deleted_at FROM products WHERE id = $1", [productId]);
    expect(retained.rows).toHaveLength(1);
    expect(retained.rows[0].deleted_at).toBeTruthy();

    const retainedOrder = await pool.query("SELECT id FROM orders WHERE id = $1", [orderId]);
    expect(retainedOrder.rows).toHaveLength(1);

    const archivedCategory = await request(app)
      .delete(`/api/v1/admin/categories/${categoryId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(archivedCategory.status).toBe(200);
    expect(archivedCategory.body.data.category.status).toBe("ARCHIVED");
    const retainedCategoryProduct = await pool.query("SELECT category_id FROM products WHERE id = $1", [productId]);
    expect(retainedCategoryProduct.rows[0].category_id).toBe(categoryId);
    await request(app)
      .patch(`/api/v1/admin/categories/${categoryId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "ACTIVE" })
      .expect(200);
  });

  test("archives a customer account without removing order history", async () => {
    const response = await request(app)
      .delete(`/api/v1/admin/users/${customerId}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(response.status).toBe(200);
    expect(response.body.data.user.deletedAt).toBeTruthy();

    const retained = await pool.query("SELECT id FROM orders WHERE id = $1 AND user_id = $2", [orderId, customerId]);
    expect(retained.rows).toHaveLength(1);
  });
});
