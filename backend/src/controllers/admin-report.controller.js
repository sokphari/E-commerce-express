const reportService = require("../services/reports/report.service");
const { normalizeRange } = require("../utils/report-date-range");
const { REPORT_METRICS } = require("../utils/report-metrics");

async function dashboard(req, res, next) {
  try {
    const range = normalizeRange(req.validated.query);
    const report = await reportService.getBusinessOverview(range);
    res.status(200).json({ success: true, data: { report, timezone: range.timezone, range: { from: range.from, to: range.to }, metrics: REPORT_METRICS } });
  } catch (error) { next(error); }
}
module.exports = { dashboard };
