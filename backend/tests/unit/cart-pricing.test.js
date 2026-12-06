const { sanitizeCartItem, sanitizeCart } = require("../../src/utils/cart");

describe("cart effective-price arithmetic", () => {
  test("uses the database effective price after an expired sale and calculates cents exactly", () => {
    const item = sanitizeCartItem({
      id: "cart-item", cart_id: "cart", product_variant_id: "variant", quantity: 2,
      price: "10.00", sale_price: "5.00", sale_price_expires_at: "2020-01-01T00:00:00.000Z",
      effective_price: "10.00", stock_quantity: 5, unavailable_quantity: 0,
      product_id: "product", product_name: "Device", product_slug: "device",
    });
    expect(item.unitPrice).toBe("10.00");
    expect(item.lineTotal).toBe("20.00");
    expect(item.variant.effectivePrice).toBe("10.00");
  });

  test("sums decimal cart lines without floating-point arithmetic", () => {
    const cart = sanitizeCart({ id: "cart", user_id: "user" }, [
      { id: "a", cart_id: "cart", product_variant_id: "a", quantity: 1, price: "0.10", effective_price: "0.10" },
      { id: "b", cart_id: "cart", product_variant_id: "b", quantity: 1, price: "0.20", effective_price: "0.20" },
    ]);
    expect(cart.summary.subtotal).toBe("0.30");
  });
});
