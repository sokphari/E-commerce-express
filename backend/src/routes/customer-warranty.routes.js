/**
 * @openapi
 * tags:
 *   - name: Customer Warranty
 *     description: Owner-scoped warranty coverage and service claims.
 * /api/v1/warranties:
 *   get:
 *     tags: [Customer Warranty]
 *     summary: List the authenticated customer's issued warranty records
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Warranty records }
 * /api/v1/warranty-claims:
 *   get:
 *     tags: [Customer Warranty]
 *     summary: List the authenticated customer's warranty claims
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Warranty claims and pagination }
 *   post:
 *     tags: [Customer Warranty]
 *     summary: Open a claim against an active, eligible warranty
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [warrantyId, reportedIssue]
 *             properties:
 *               warrantyId: { type: string, format: uuid }
 *               reportedIssue: { type: string, minLength: 5, maxLength: 3000 }
 *     responses:
 *       201: { description: Warranty claim created }
 *       409: { description: Ineligible warranty, evidence-required policy, or open claim conflict }
 */
const express=require("express");
const c=require("../controllers/after-sales.controller");
const validate=require("../middleware/validate.middleware");
const v=require("../validators/after-sales.validator");
const {authenticate,authorize}=require("../middleware/auth.middleware");
const router=express.Router();
router.use("/warranties",authenticate,authorize("CUSTOMER"));
router.use("/warranty-claims",authenticate,authorize("CUSTOMER"));
router.get("/warranties",c.customerWarranties);
router.get("/warranties/:id",validate(v.idSchema),c.customerWarrantyDetail);
router.get("/warranty-claims",validate(v.listSchema),c.customerClaims);
router.post("/warranty-claims",validate(v.claimCreate),c.customerCreateClaim);
router.get("/warranty-claims/:id",validate(v.idSchema),c.customerClaimDetail);
router.post("/warranty-claims/:id/received",validate(v.idSchema),c.customerClaimReceived);
module.exports=router;
