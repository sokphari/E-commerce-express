const { normalizeRange } = require("../../src/utils/report-date-range");

describe("report date range", () => {
  test("accepts valid local dates and identifies the business timezone", () => {
    expect(normalizeRange({ from: "2026-12-01", to: "2026-12-07" })).toEqual({ from: "2026-12-01", to: "2026-12-07", timezone: "Asia/Phnom_Penh" });
  });
  test("rejects impossible dates and inverted periods", () => {
    expect(() => normalizeRange({ from: "2026-02-30" })).toThrow("from is not a valid calendar date");
    expect(() => normalizeRange({ from: "2026-12-08", to: "2026-12-07" })).toThrow("from must be on or before to");
  });
});
