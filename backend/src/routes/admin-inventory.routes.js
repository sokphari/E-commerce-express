const express = require("express");
const controller = require("../controllers/admin-inventory.controller");
const validate = require("../middleware/validate.middleware");
const { listVariantsSchema, stockAdjustmentFields, validateMovementDirection } = require("../validators/product-variant.validator");
const { listInventoryMovementsSchema } = require("../validators/inventory-movement.validator");
const { z } = require("zod");
const { listReservationsSchema, receiveReturnSchema } = require("../validators/inventory-operations.validator");

/**
 * @openapi
 * /api/v1/admin/inventory:
 *   get:
 *     tags: [Admin Inventory]
 *     summary: Search and paginate on-hand, reserved, unavailable and available quantities by variant
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: stockStatus
 *         schema: { type: string, enum: [IN_STOCK, LOW_STOCK, OUT_OF_STOCK] }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1 }
 *     responses:
 *       200: { description: Inventory rows and pagination }
 * /api/v1/admin/inventory/adjustments:
 *   post:
 *     tags: [Admin Inventory]
 *     summary: Record an audited stock movement
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Stock updated and movement recorded; retry returns the original result }
 * /api/v1/admin/inventory/reservations:
 *   get:
 *     tags: [Admin Inventory]
 *     summary: List order-linked inventory reservations
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Reservation records and pagination }
 * /api/v1/admin/inventory/returns/receive:
 *   post:
 *     tags: [Admin Inventory]
 *     summary: Receive and inspect shipped order items before restocking
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [orderId, returnReference, items]
 *             properties:
 *               orderId: { type: string, format: uuid }
 *               returnReference: { type: string, description: Stable idempotency key for this inspected receipt }
 *               items: { type: array, items: { type: object } }
 *     responses:
 *       201: { description: Return inventory disposition recorded }
 * /api/v1/admin/reports:
 *   get:
 *     tags: [Admin Reports]
 *     summary: Aggregate real sales, payment, inventory and customer metrics
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: from
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         schema: { type: string, format: date }
 *     responses:
 *       200: { description: Metrics, data series, and metric definitions }
 */

const adjustmentInputSchema = z.object({
  body: stockAdjustmentFields.extend({ variantId: z.string().uuid() }).superRefine(validateMovementDirection),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});
const router = express.Router();
router.get("/", validate(listVariantsSchema), controller.listInventory);
router.get("/stats", controller.getInventoryStats);
router.get("/reservations", validate(listReservationsSchema), controller.listReservations);
router.post("/returns/receive", validate(receiveReturnSchema), controller.receiveReturn);
router.get("/movements", validate(listInventoryMovementsSchema), controller.listMovements);
router.get("/adjustments", validate(listInventoryMovementsSchema), controller.listMovements);
router.post("/adjustments", validate(adjustmentInputSchema), controller.createAdjustment);
module.exports = router;
