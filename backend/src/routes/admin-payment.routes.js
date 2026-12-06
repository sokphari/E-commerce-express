/**
 * @openapi
 * tags:
 *   - name: Admin Payments
 *     description: Payment, refund, verification and reconciliation workflows (all amounts are decimal strings in the stated currency).
 * /api/v1/admin/payments:
 *   get:
 *     tags: [Admin Payments]
 *     summary: List and filter payment transactions
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: search, schema: { type: string } }, { in: query, name: status, schema: { type: string } }, { in: query, name: paymentMethod, schema: { type: string } }, { in: query, name: currency, schema: { type: string } }, { in: query, name: fromDate, schema: { type: string, format: date } }, { in: query, name: toDate, schema: { type: string, format: date } }, { in: query, name: page, schema: { type: integer } }, { in: query, name: limit, schema: { type: integer, maximum: 100 } }]
 *     responses: { 200: { description: Paginated payment transactions } }
 * /api/v1/admin/payments/stats:
 *   get:
 *     tags: [Admin Payments]
 *     summary: Payment totals, trends, method split and outstanding COD obligations
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Live currency-scoped financial aggregates } }
 * /api/v1/admin/payments/verifications:
 *   get:
 *     tags: [Admin Payments]
 *     summary: List manual transfer verification requests
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Verification queue } }
 * /api/v1/admin/payments/verifications/{id}/approve:
 *   post:
 *     tags: [Admin Payments]
 *     summary: Verify a bank transfer after independent bank-record confirmation
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }, { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Verified and audited }, 409: { description: Amount, order or reservation is not eligible } }
 * /api/v1/admin/payments/refunds:
 *   get:
 *     tags: [Admin Payments]
 *     summary: List refund obligations
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Paginated refunds } }
 *   post:
 *     tags: [Admin Payments]
 *     summary: Request a manual refund, optionally linked to a received and inspected return item
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [paymentId, amount, currency, reasonCode, reason]
 *             properties:
 *               paymentId: { type: string, format: uuid }
 *               amount: { type: string, example: "25.00" }
 *               currency: { type: string, example: USD }
 *               reasonCode: { type: string, enum: [CANCELLED_ORDER, APPROVED_RETURN, DUPLICATE_PAYMENT, INCORRECT_PAYMENT, SERVICE_COMPENSATION, OTHER] }
 *               reason: { type: string }
 *               returnRequestId: { type: string, format: uuid, description: Provide together with returnItemId to link an approved return resolution. }
 *               returnItemId: { type: string, format: uuid }
 *     responses: { 201: { description: Refund requested; return cases complete only after actual manual transfer confirmation }, 409: { description: Return is not received/inspected or amount exceeds the approved returned-item value } }
 * /api/v1/admin/payments/refunds/{id}/reopen:
 *   post:
 *     tags: [Admin Payments]
 *     summary: Reopen a rejected refund obligation for review
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }, { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Refund reopened with an audit event }, 409: { description: Refund is not rejected } }
 * /api/v1/admin/payments/refunds/{id}/approve:
 *   post:
 *     tags: [Admin Payments]
 *     summary: Approve a refund obligation
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }, { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Refund approved }, 409: { description: Refund cannot be approved in its current state } }
 * /api/v1/admin/payments/refunds/{id}/process:
 *   post:
 *     tags: [Admin Payments]
 *     summary: Mark an approved refund ready for manual execution
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }, { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Refund moved to processing } }
 * /api/v1/admin/payments/refunds/{id}/confirm:
 *   post:
 *     tags: [Admin Payments]
 *     summary: Confirm an actual manual refund transfer
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }, { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Refund transfer recorded }, 409: { description: External transfer reference required or refund is not processing } }
 * /api/v1/admin/payments/reconciliations/{id}/complete:
 *   post:
 *     tags: [Admin Payments]
 *     summary: Complete a reconciliation after all mismatches are resolved
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }, { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Reconciliation completed }, 409: { description: Unresolved entries prevent completion } }
 * /api/v1/admin/payments/reconciliations:
 *   get:
 *     tags: [Admin Payments]
 *     summary: List manual financial reconciliations
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Reconciliation sessions } }
 *   post:
 *     tags: [Admin Payments]
 *     summary: Open a manual reconciliation session
 *     security: [{ bearerAuth: [] }]
 *     responses: { 201: { description: Reconciliation opened } }
 */
const express=require("express");
const legacy=require("../controllers/payment.controller");
const c=require("../controllers/payment-management.controller");
const validate=require("../middleware/validate.middleware");
const v=require("../validators/payment-management.validator");
const old=require("../validators/payment.validator");
const router=express.Router();

/**
 * @openapi
 * /api/v1/admin/payments/methods/khqr:
 *   get:
 *     tags: [Admin Payments]
 *     summary: Read KHQR configuration without exposing the stored image key
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Configuration and an administrator-only image preview } }
 *   patch:
 *     tags: [Admin Payments]
 *     summary: Update and audit the static merchant KHQR configuration
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Updated settings }, 409: { description: Incomplete merchant details prevent activation } }
 * /api/v1/admin/payments/methods/{id}/khqr-image:
 *   post:
 *     tags: [Admin Payments]
 *     summary: Upload or replace the authentic merchant KHQR image
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     requestBody: { required: true, content: { application/json: { schema: { type: object, required: [imageDataUrl], properties: { imageDataUrl: { type: string, description: Valid PNG/JPEG/WEBP data URL, maximum decoded size 5 MiB } } } } } }
 *     responses: { 200: { description: Image stored outside the application static files directory }, 400: { description: Invalid image data } }
 */

router.get("/stats",validate(v.dateSchema),c.stats);
router.get("/export",validate(v.listSchema),c.export);
router.get("/verifications",validate(v.verificationListSchema),c.verificationQueue);
router.post("/verifications/:id/approve",validate(v.verificationApproveSchema),c.verificationApprove);
router.post("/verifications/:id/reject",validate(v.verificationActionSchema),c.verificationReject);
router.get("/verifications/:id/evidence",validate(v.idSchema),c.adminEvidence);
router.get("/refunds",validate(v.refundListSchema),c.refunds);
router.post("/refunds",validate(v.refundCreateSchema),c.createRefund);
router.get("/refunds/:id",validate(v.idSchema),c.refund);
router.post("/refunds/:id/approve",validate(v.refundActionSchema),c.refundApprove);
router.post("/refunds/:id/reject",validate(v.refundActionSchema),c.refundReject);
router.post("/refunds/:id/process",validate(v.refundActionSchema),c.refundProcess);
router.post("/refunds/:id/fail",validate(v.refundActionSchema),c.refundFail);
router.post("/refunds/:id/retry",validate(v.refundActionSchema),c.refundRetry);
router.post("/refunds/:id/reopen",validate(v.refundActionSchema),c.refundReopen);
router.post("/refunds/:id/confirm",validate(v.refundActionSchema),c.refundConfirm);
router.get("/methods",c.methods);
router.get("/methods/khqr",c.khqrConfig);
router.patch("/methods/khqr",validate(v.khqrUpdateSchema),c.updateKhqrConfig);
router.post("/methods/:id/khqr-image",validate(v.qrUploadSchema),c.uploadKhqrQr);
router.patch("/methods/:id",validate(v.methodUpdateSchema),c.updateMethod);
router.get("/reconciliations",validate(v.reconciliationListSchema),c.reconciliations);
router.post("/reconciliations",validate(v.reconciliationCreateSchema),c.createReconciliation);
router.get("/reconciliations/:id",validate(v.idSchema),c.reconciliation);
router.post("/reconciliations/:id/items",validate(v.reconciliationItemSchema),c.reconciliationItem);
router.post("/reconciliations/:id/items/:itemId/resolve",validate(v.reconciliationResolveSchema),c.reconciliationResolve);
router.post("/reconciliations/:id/complete",validate(v.completeSchema),c.reconciliationComplete);
router.get("/:id/receipt",validate(v.idSchema),c.receipt);
router.get("/",validate(v.listSchema),c.transactions);
router.get("/:id",validate(v.idSchema),c.payment);
// Retained for old clients, but payment success/refunds must use verified workflows.
router.patch("/:id/status",validate(old.updatePaymentStatusSchema),legacy.updatePaymentStatus);
module.exports=router;
