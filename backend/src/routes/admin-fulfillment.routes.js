/**
 * @openapi
 * /api/v1/admin/fulfillment/stats:
 *   get:
 *     tags: [Admin Fulfillment]
 *     summary: Read live warehouse, delivery and COD operation counters
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Fulfillment statistics } }
 * /api/v1/admin/fulfillment/queue:
 *   get:
 *     tags: [Admin Fulfillment]
 *     summary: List confirmed orders eligible for warehouse picking
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: search, schema: { type: string } }
 *       - { in: query, name: status, schema: { type: string } }
 *       - { in: query, name: page, schema: { type: integer, minimum: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, maximum: 100 } }
 *     responses: { 200: { description: Picking queue and page information } }
 * /api/v1/admin/fulfillment/shipments:
 *   get:
 *     tags: [Admin Fulfillment]
 *     summary: Search and paginate shipments
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Shipments and page information } }
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Create one complete shipment from a packed fulfillment
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 201: { description: Shipment created }, 409: { description: Fulfillment is not eligible or shipment already exists } }
 * /api/v1/admin/fulfillment/orders/{orderId}/start-picking:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Start picking for a confirmed order with complete active reservations
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: orderId, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Fulfillment started }, 409: { description: Reservation or state conflict } }
 * /api/v1/admin/fulfillment/fulfillments/{id}/items/{itemId}:
 *   patch:
 *     tags: [Admin Fulfillment]
 *     summary: Record picked quantity, product condition and inspection result
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *       - { in: path, name: itemId, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Pick item updated }, 400: { description: Pick exceeds ordered or reserved quantity } }
 * /api/v1/admin/fulfillment/fulfillments/{id}/complete-picking:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Complete picking after all quantities pass inspection
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Picking completed }, 409: { description: Items are incomplete or failed inspection } }
 * /api/v1/admin/fulfillment/fulfillments/{id}/pack:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Record package information for a completely picked fulfillment
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Fulfillment packed }, 409: { description: Fulfillment is incomplete } }
 * /api/v1/admin/fulfillment/shipments/{shipmentId}/dispatch:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Dispatch an assigned packed shipment and consume reservations exactly once
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: shipmentId, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Shipment dispatched }, 409: { description: Invalid or stale transition } }
 * /api/v1/admin/fulfillment/shipments/{shipmentId}/deliver:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Record delivery proof and status history
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: shipmentId, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Delivery recorded } }
 * /api/v1/admin/fulfillment/shipments/{shipmentId}/assign:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Assign or reassign an active driver profile
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: shipmentId, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Assignment recorded }, 409: { description: Inactive driver or invalid assignment transition } }
 * /api/v1/admin/fulfillment/shipments/{shipmentId}/fail:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Record a failed delivery attempt without restoring inventory
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: shipmentId, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Failed attempt recorded } }
 * /api/v1/admin/fulfillment/shipments/{shipmentId}/return-to-warehouse:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Request physical return of an undeliverable shipment
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: shipmentId, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Warehouse return requested } }
 * /api/v1/admin/fulfillment/shipments/{shipmentId}/confirm-return:
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Confirm full physical receipt and inspected inventory disposition
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: shipmentId, required: true, schema: { type: string, format: uuid } }
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Warehouse receipt recorded }, 409: { description: Duplicate or invalid returned quantities } }
 * /api/v1/admin/fulfillment/drivers:
 *   get:
 *     tags: [Admin Fulfillment]
 *     summary: Search and paginate driver/provider profiles
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Driver profiles and page information } }
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Create an admin-managed driver/provider profile
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Driver profile created } }
 * /api/v1/admin/fulfillment/cod/collections:
 *   get:
 *     tags: [Admin Fulfillment]
 *     summary: Search and paginate customer COD collections
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: COD collections and page information } }
 * /api/v1/admin/fulfillment/cod/settlements:
 *   get:
 *     tags: [Admin Fulfillment]
 *     summary: Search and paginate driver/provider settlement batches
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: COD settlements and page information } }
 *   post:
 *     tags: [Admin Fulfillment]
 *     summary: Create a settlement batch from eligible collected COD records
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }
 *     responses: { 201: { description: Settlement batch created }, 409: { description: Collection already belongs to a batch } }
 * /api/v1/orders/{id}/tracking:
 *   get:
 *     tags: [Orders]
 *     summary: Get shipment tracking for the authenticated customer's own order
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Customer-safe delivery status and timeline }, 404: { description: Shipment not found for this customer } }
 */
const express=require("express");
const controller=require("../controllers/fulfillment.controller");
const validate=require("../middleware/validate.middleware");
const v=require("../validators/fulfillment.validator");
const router=express.Router();
router.get("/stats",controller.stats);
router.get("/queue",validate(v.paginationSchema),controller.queue);
router.post("/orders/:orderId/start-picking",validate(v.startPickingSchema),controller.startPicking);
router.get("/fulfillments/:id",validate(v.fulfillmentIdSchema),controller.fulfillment);
router.patch("/fulfillments/:id/items/:itemId",validate(v.updatePickSchema),controller.updatePick);
router.post("/fulfillments/:id/complete-picking",validate(v.fulfillmentIdSchema),controller.completePicking);
router.post("/fulfillments/:id/pack",validate(v.packSchema),controller.pack);
router.get("/shipments",validate(v.paginationSchema),controller.shipments);
router.post("/shipments",validate(v.createShipmentSchema),controller.createShipment);
router.get("/shipments/:id",validate(v.fulfillmentIdSchema),controller.shipment);
router.post("/shipments/:shipmentId/assign",validate(v.assignDriverSchema),controller.assign);
router.post("/shipments/:shipmentId/dispatch",validate(v.actionShipmentSchema),controller.dispatch);
router.post("/shipments/:shipmentId/out-for-delivery",validate(v.actionShipmentSchema),controller.outForDelivery);
router.post("/shipments/:shipmentId/deliver",validate(v.deliverSchema),controller.deliver);
router.post("/shipments/:shipmentId/fail",validate(v.failDeliverySchema),controller.failDelivery);
router.post("/shipments/:shipmentId/retry",validate(v.retrySchema),controller.retry);
router.post("/shipments/:shipmentId/return-to-warehouse",validate(v.returnRequestSchema),controller.returnWarehouse);
router.post("/shipments/:shipmentId/confirm-return",validate(v.warehouseReceiptSchema),controller.confirmReturn);
router.post("/shipments/:shipmentId/cancel",validate(v.cancelShipmentSchema),controller.cancelShipment);
router.get("/drivers",validate(v.paginationSchema),controller.drivers);
router.post("/drivers",validate(v.driverCreateSchema),controller.createDriver);
router.get("/drivers/:id",validate(v.fulfillmentIdSchema),controller.driver);
router.patch("/drivers/:id",validate(v.driverUpdateSchema),controller.updateDriver);
router.patch("/drivers/:id/status",validate(v.driverStatusSchema),controller.driverStatus);
router.get("/cod/collections",validate(v.paginationSchema),controller.collections);
router.post("/cod/shipments/:shipmentId/collect",validate(v.codCollectSchema),controller.collectCod);
router.get("/cod/settlements",validate(v.paginationSchema),controller.settlements);
router.post("/cod/settlements",validate(v.settlementCreateSchema),controller.createSettlement);
router.post("/cod/settlements/:id/confirm",validate(v.settlementConfirmSchema),controller.confirmSettlement);
module.exports=router;
