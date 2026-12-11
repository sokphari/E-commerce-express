function parseDate(value, name) {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Object.assign(new Error(`${name} must use YYYY-MM-DD`), { statusCode: 422 });
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw Object.assign(new Error(`${name} is not a valid calendar date`), { statusCode: 422 });
  return value;
}
function normalizeRange({ from, to }) {
  const start = parseDate(from, 'from');
  const end = parseDate(to, 'to');
  if (start && end && start > end) throw Object.assign(new Error('from must be on or before to'), { statusCode: 422 });
  return { from: start, to: end, timezone: 'Asia/Phnom_Penh' };
}
module.exports = { normalizeRange };
