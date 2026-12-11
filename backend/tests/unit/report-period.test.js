const { previousPeriod, cents, moneyFromCents, compareAmount } = require("../../src/utils/report-period");

describe("sales report period comparisons", () => {
  test("uses the immediately preceding equal-length local calendar range", () => {
    expect(previousPeriod({ from: "2026-12-01", to: "2026-12-07", timezone: "Asia/Phnom_Penh" })).toEqual({
      from: "2026-11-24", to: "2026-11-30", timezone: "Asia/Phnom_Penh",
    });
  });
  test("does not compare an unbounded range", () => {
    expect(previousPeriod({ from: "2026-12-01", to: null })).toBeNull();
  });
  test("uses integer cents for money deltas", () => {
    expect(cents("1234.56")).toBe(123456n);
    expect(moneyFromCents(-51n)).toBe("-0.51");
    expect(compareAmount("120.10", "100.00")).toEqual({
      current: "120.10", previous: "100.00", absoluteChange: "20.10", percentageChange: 20.1,
    });
    expect(compareAmount("4.00", "0.00").percentageChange).toBeNull();
  });
  test("rejects precision beyond stored decimal currency", () => {
    expect(() => cents("1.001")).toThrow("Expected a decimal amount");
  });
});
