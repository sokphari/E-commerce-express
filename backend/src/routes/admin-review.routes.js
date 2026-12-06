/**
 * @openapi
 * /api/v1/admin/reviews:
 *   get:
 *     tags: [Reviews]
 *     summary: Search and filter customer reviews (administrator)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [PENDING, APPROVED, REJECTED, HIDDEN, WITHDRAWN] }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100 }
 *     responses:
 *       200: { description: Filtered review rows and pagination }
 *       403: { description: Administrator role required }
 * /api/v1/admin/reviews/{id}/{action}:
 *   post:
 *     tags: [Reviews]
 *     summary: Perform a validated review moderation action
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: action
 *         required: true
 *         schema: { type: string, enum: [approve, reject, hide, restore] }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason: { type: string, minLength: 3, maxLength: 500 }
 *     responses:
 *       200: { description: Moderation action recorded in review history }
 *       409: { description: Invalid moderation transition }
 */
const express=require("express");
const c=require("../controllers/review.controller");
const validate=require("../middleware/validate.middleware");
const v=require("../validators/review.validator");
const router=express.Router();
router.get("/stats",c.adminStats);
router.get("/settings",c.settings);
router.patch("/settings",validate(v.settingsSchema),c.updateSettings);
router.post("/summaries/reconcile",c.reconcile);
router.get("/reports",validate(v.reportListSchema),c.reports);
router.post("/reports/:id/resolve",validate(v.resolveReportSchema),c.resolveReport);
router.get("/:id/history",validate(v.reviewIdSchema),c.adminHistory);
router.get("/:id",validate(v.reviewIdSchema),c.adminDetail);
router.get("/",validate(v.adminReviewListSchema),c.adminList);
router.post("/:id/status",validate(v.statusSchema),c.legacyStatus);
router.patch("/:id/status",validate(v.statusSchema),c.legacyStatus);
router.post("/:id/reply",validate(v.replySchema),c.adminReply);
router.post("/:id/:action",validate(v.moderateSchema),c.moderate);
module.exports=router;
