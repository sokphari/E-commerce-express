const express=require("express");
const controller=require("../controllers/payment-management.controller");
const validate=require("../middleware/validate.middleware");
const v=require("../validators/payment-management.validator");
const {authenticate,authorize}=require("../middleware/auth.middleware");
const {createRateLimiter}=require("../middleware/rate-limit.middleware");
const router=express.Router();
/**
 * @openapi
 * /api/v1/payment-methods:
 *   get:
 *     tags: [Checkout]
 *     summary: List active customer payment methods, including configured static KHQR metadata
 *     responses: { 200: { description: Active supported methods; QR images are served by the public image route } }
 * /api/v1/payment-methods/{code}/qr:
 *   get:
 *     tags: [Checkout]
 *     summary: Retrieve the active merchant KHQR image
 *     parameters: [{ in: path, name: code, required: true, schema: { type: string, enum: [KHQR_STATIC] } }]
 *     responses: { 200: { description: Merchant-issued QR image }, 404: { description: Method inactive or image unavailable } }
 * /api/v1/orders/{id}/payments:
 *   get:
 *     tags: [Checkout]
 *     summary: View payment status, verified amounts, remaining balance and attempt history for an owned order
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Customer-owned payment records } }
 * /api/v1/payments/{id}/reference:
 *   post:
 *     tags: [Checkout]
 *     summary: Submit a bank transaction reference and optional private receipt for manual review
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }, { in: header, name: Idempotency-Key, required: true, schema: { type: string, format: uuid } }]
 *     requestBody: { required: true, content: { application/json: { schema: { type: object, required: [reference, amount, currency], properties: { reference: { type: string }, amount: { type: string }, currency: { type: string }, paidAt: { type: string, format: date-time }, notes: { type: string }, receiptDataUrl: { type: string, description: Private PNG/JPEG/WEBP data URL, maximum decoded size 5 MiB } } } } } }
 *     responses: { 201: { description: Evidence submitted; payment remains unverified }, 401: { description: Authentication required }, 404: { description: Payment is not owned by this customer } }
 * /api/v1/payments/{id}/qr:
 *   get:
 *     tags: [Checkout]
 *     summary: Retrieve the original KHQR image for an owned payment attempt, including after method deactivation
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Original merchant QR image data URL }, 404: { description: Payment or QR image unavailable } }
 * /api/v1/payments/{id}/receipt:
 *   get:
 *     tags: [Checkout]
 *     summary: Retrieve a receipt for a successfully verified payment only
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Verified payment receipt }, 409: { description: Payment has not succeeded } }
 */
router.get("/payment-methods",controller.publicMethods);
router.get("/payment-methods/:code/qr",controller.publicQr);
router.get("/orders/:id/payments",authenticate,authorize("CUSTOMER"),validate(v.idSchema),controller.customerPayments);
router.get("/payments/:id/receipt",authenticate,authorize("CUSTOMER"),validate(v.idSchema),controller.customerReceipt);
router.get("/payments/:id/qr",authenticate,authorize("CUSTOMER"),validate(v.idSchema),controller.customerPaymentQr);
router.get("/payments/:id/evidence/:verificationId",authenticate,authorize("CUSTOMER"),validate(v.evidenceSchema),controller.customerEvidence);
router.post("/payments/:id/reference",authenticate,authorize("CUSTOMER"),createRateLimiter({prefix:"payment:evidence",windowMs:15*60*1000,max:8}),validate(v.customerSubmitSchema),controller.customerSubmitVerification);
module.exports=router;
