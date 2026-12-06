/**
 * @openapi
 * /api/v1/admin/orders:
 *   get:
 *     tags: [Admin Orders]
 *     summary: Search and paginate orders
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: search, schema: { type: string } }
 *       - { in: query, name: lifecycleStatus, schema: { type: string, enum: [PENDING, CONFIRMED, PROCESSING, COMPLETED, CANCELLED, REFUNDED] } }
 *       - { in: query, name: fulfillmentStatus, schema: { type: string, enum: [UNFULFILLED, PREPARING, PACKED, SHIPPED, DELIVERED, DELIVERY_FAILED, RETURN_TO_WAREHOUSE_PENDING, RETURNED_TO_WAREHOUSE] } }
 *       - { in: query, name: paymentStatus, schema: { type: string } }
 *       - { in: query, name: paymentMethod, schema: { type: string } }
 *       - { in: query, name: createdFrom, schema: { type: string, format: date } }
 *       - { in: query, name: createdTo, schema: { type: string, format: date } }
 *       - { in: query, name: sort, schema: { type: string, enum: [newest, oldest, total_asc, total_desc] } }
 *       - { in: query, name: page, schema: { type: integer, minimum: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, maximum: 100 } }
 *     responses:
 *       200: { description: Order list and pagination metadata }
 * /api/v1/admin/orders/stats:
 *   get:
 *     tags: [Admin Orders]
 *     summary: Order lifecycle and fulfillment counts
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Order statistics }
 * /api/v1/admin/orders/{id}:
 *   get:
 *     tags: [Admin Orders]
 *     summary: Admin order detail including snapshots, payments, history and private notes
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Order detail }
 * /api/v1/admin/orders/{id}/actions/{action}:
 *   post:
 *     tags: [Admin Orders]
 *     summary: Apply a validated order business action
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *       - { in: path, name: action, required: true, schema: { type: string, enum: [confirm, process, pack, unpack, ship, deliver, delivery-failed, retry-delivery, return-to-warehouse-pending, returned-to-warehouse, complete, cancel] } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { reason: { type: string, maxLength: 500 } } }
 *     responses:
 *       200: { description: Action applied or its original result replayed }
 *       409: { description: Stale state, invalid transition, or conflicting key }
 * /api/v1/admin/orders/{id}/available-actions:
 *   get:
 *     tags: [Admin Orders]
 *     summary: List actions currently valid for an order
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Available order actions }
 * /api/v1/admin/orders/{id}/history:
 *   get:
 *     tags: [Admin Orders]
 *     summary: Get the order and payment audit timeline
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Order and payment event history }
 * /api/v1/admin/orders/{id}/notes:
 *   post:
 *     tags: [Admin Orders]
 *     summary: Add an immutable administrator-only order note
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [note], properties: { note: { type: string, maxLength: 5000 } } }
 *     responses:
 *       201: { description: Private note created }
 * /api/v1/admin/orders/{id}/invoice:
 *   get:
 *     tags: [Admin Orders]
 *     summary: Preview printable invoice or payment receipt from order snapshots
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Historical invoice data }
 */

const express = require("express");
const orderController = require("../controllers/order.controller");
const validate = require("../middleware/validate.middleware");
const {
  orderIdSchema,
  listOrdersSchema,
  updateOrderStatusSchema,
  updateOrderFulfillmentSchema,
  orderActionRequestSchema,
  orderNoteSchema,
} = require("../validators/order.validator");

const router = express.Router();

router.get("/", validate(listOrdersSchema), orderController.listAdminOrders);
router.get("/stats", orderController.getAdminOrderStats);
router.get("/:id/available-actions", validate(orderIdSchema), orderController.getAdminOrderAvailableActions);
router.get("/:id/history", validate(orderIdSchema), orderController.getAdminOrderHistory);
router.get("/:id/invoice", validate(orderIdSchema), orderController.getAdminOrderInvoice);
router.post("/:id/notes", validate(orderNoteSchema), orderController.addAdminOrderNote);
router.post("/:id/actions/:action", validate(orderActionRequestSchema), orderController.performAdminOrderAction);
router.get("/:id", validate(orderIdSchema), orderController.getAdminOrder);
router.patch("/:id/status", validate(updateOrderStatusSchema), orderController.updateAdminOrderStatus);
router.patch("/:id/fulfillment", validate(updateOrderFulfillmentSchema), orderController.updateAdminOrderFulfillment);

module.exports = router;
