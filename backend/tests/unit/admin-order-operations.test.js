jest.mock("../../src/config/database", () => ({ connect: jest.fn() }));

const pool = require("../../src/config/database");
const { applyActionInTransaction } = require("../../src/repositories/admin-order-operations.repository");

describe("admin order action transaction", () => {
  test("rolls back stock and reservation consumption when writing the sale audit fails", async () => {
    const orderId = "84ff6533-39db-4a23-9ba2-55f98c7ff028";
    const variantId = "85ff6533-39db-4a23-9ba2-55f98c7ff028";
    const actorId = "86ff6533-39db-4a23-9ba2-55f98c7ff028";
    const order = { id: orderId, order_number: "PH-TEST", order_status: "PROCESSING", lifecycle_status: "PROCESSING", fulfillment_status: "PACKED", inventory_mode: "RESERVED", payment_status: "PENDING" };
    const client = { query: jest.fn(async (sql) => {
      if (sql === "BEGIN" || sql === "ROLLBACK" || sql === "COMMIT") return { rows: [], rowCount: 0 };
      if (sql.includes("SELECT * FROM orders")) return { rows: [order], rowCount: 1 };
      if (sql.includes("FROM order_action_idempotency")) return { rows: [], rowCount: 0 };
      if (sql.includes("SELECT payment_method FROM payments")) return { rows: [{ payment_method: "CASH_ON_DELIVERY" }], rowCount: 1 };
      if (sql.includes("FROM order_items") && sql.includes("GROUP BY product_variant_id")) return { rows: [{ product_variant_id: variantId, quantity: 1 }], rowCount: 1 };
      if (sql.includes("SELECT id FROM product_variants")) return { rows: [{ id: variantId }], rowCount: 1 };
      if (sql.includes("FROM inventory_reservations") && sql.includes("FOR UPDATE")) return { rows: [{ id: "87ff6533-39db-4a23-9ba2-55f98c7ff028", product_variant_id: variantId, reserved_quantity: 1 }], rowCount: 1 };
      if (sql.includes("UPDATE product_variants")) return { rows: [{ quantity_before: 5, quantity_after: 4 }], rowCount: 1 };
      if (sql.includes("INSERT INTO inventory_movements")) throw new Error("simulated audit insert failure");
      throw new Error(`Unexpected query in rollback test: ${sql}`);
    }), release: jest.fn() };
    pool.connect.mockResolvedValue(client);

    await client.query("BEGIN");
    try {
      await expect(applyActionInTransaction(client, { orderId, action: "ship", source: "shipment", actorId, idempotencyKey: "7eff6533-39db-4a23-9ba2-55f98c7ff028", body: { reason: "Test rollback" } }))
        .rejects.toThrow("simulated audit insert failure");
    } finally {
      await client.query("ROLLBACK");
    }
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining("UPDATE product_variants"), expect.any(Array));
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.query).not.toHaveBeenCalledWith("COMMIT");
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("SET status='CONSUMED'"))).toBe(false);
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes("INSERT INTO order_action_idempotency"))).toBe(false);
  });
});
