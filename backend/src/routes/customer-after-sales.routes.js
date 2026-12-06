/**
 * @openapi
 * tags:
 *   - name: Customer After-Sales
 *     description: Owner-scoped return requests and eligibility.
 * /api/v1/returns/eligibility/{orderId}:
 *   get:
 *     tags: [Customer After-Sales]
 *     summary: Check return eligibility from the delivered purchase and checkout-time policy snapshot
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Eligible order items }
 *       403: { description: Authentication required }
 *       404: { description: Order not found for this customer }
 * /api/v1/returns:
 *   get:
 *     tags: [Customer After-Sales]
 *     summary: List the authenticated customer's return requests
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Return requests and pagination }
 *   post:
 *     tags: [Customer After-Sales]
 *     summary: Submit a return request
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
 *             required: [orderId, items]
 *             properties:
 *               orderId: { type: string, format: uuid }
 *               customerNote: { type: string }
 *               items: { type: array, items: { type: object } }
 *     responses:
 *       201: { description: Return request created }
 *       409: { description: Policy, delivery, quantity, or idempotency conflict }
 */
const express=require("express");
const c=require("../controllers/after-sales.controller");
const validate=require("../middleware/validate.middleware");
const v=require("../validators/after-sales.validator");
const {authenticate,authorize}=require("../middleware/auth.middleware");
const router=express.Router();
router.use(authenticate,authorize("CUSTOMER"));
router.get("/",validate(v.listSchema),c.customerList);
router.get("/eligibility/:orderId",validate(v.orderSchema),c.eligibility);
router.post("/",validate(v.createReturn),c.customerCreate);
router.get("/:id",validate(v.idSchema),c.customerDetail);
router.post("/:id/cancel",validate(v.idSchema),c.customerCancel);
module.exports=router;
