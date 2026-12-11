const express = require("express");
const { z } = require("zod");
const validate = require("../middleware/validate.middleware");
const controller = require("../controllers/admin-report.controller");
const salesOrderReports = require("./sales-order-report.routes");

const schema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    from: z.string().date().optional(),
    to: z.string().date().optional(),
  }).refine(({ from, to }) => !from || !to || from <= to, { message: "from must be on or before to" }),
});
/**
 * @swagger
 * /api/v1/admin/reports:
 *   get:
 *     summary: Read business reporting aggregates
 *     description: Admin-only, read-only summaries. Date strings are local calendar dates in Asia/Phnom_Penh. Current inventory and operational outstanding balances are snapshots and ignore the selected range.
 *     tags: [Admin Reports]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         schema: { type: string, format: date }
 *     responses:
 *       200: { description: Business report aggregates and metric definitions }
 *       401: { description: Missing or invalid authentication }
 *       403: { description: Administrator role required }
 *       422: { description: Invalid date range }
 */
const router = express.Router();
router.get("/", validate(schema), controller.dashboard);
router.use("/", salesOrderReports);
module.exports = router;
