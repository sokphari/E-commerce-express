function previousPeriod(range) {
  if (!range.from || !range.to) return null;
  const start = Date.parse(`${range.from}T00:00:00Z`);
  const end = Date.parse(`${range.to}T00:00:00Z`);
  const days = Math.floor((end - start) / 86400000) + 1;
  const previousEnd = new Date(start - 86400000).toISOString().slice(0, 10);
  const previousStart = new Date(start - days * 86400000).toISOString().slice(0, 10);
  return { from: previousStart, to: previousEnd, timezone: range.timezone };
}
function cents(value) {
  const match = String(value ?? "0").match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) throw new TypeError("Expected a decimal amount with at most two fractional digits");
  const amount = BigInt(match[2]) * 100n + BigInt((match[3] || "").padEnd(2, "0"));
  return match[1] ? -amount : amount;
}
function moneyFromCents(value) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}
function compareAmount(currentValue, previousValue) {
  if (currentValue == null || previousValue == null) return { current: currentValue, previous: previousValue, absoluteChange: null, percentageChange: null };
  const current = cents(currentValue);
  const previous = cents(previousValue);
  const delta = current - previous;
  const percentageChange = previous === 0n ? null : Number((delta * 10000n) / previous) / 100;
  return { current: moneyFromCents(current), previous: moneyFromCents(previous), absoluteChange: moneyFromCents(delta), percentageChange };
}
module.exports = { previousPeriod, cents, moneyFromCents, compareAmount };
