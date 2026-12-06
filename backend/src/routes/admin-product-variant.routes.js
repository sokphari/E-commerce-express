/**
 * @openapi
 * /api/v1/admin/variants:
 *   get:
 *     tags: [Admin Catalog]
 *     summary: Admin list variants
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Variant list }
 * /api/v1/admin/products/{productId}/variants:
 *   get:
 *     tags: [Admin Catalog]
 *     summary: Admin list variants for product
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: productId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Variant list }
 *   post:
 *     tags: [Admin Catalog]
 *     summary: Admin create product variant
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: productId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/VariantInput' }
 *     responses:
 *       201: { description: Variant created }
 * /api/v1/admin/variants/{id}:
 *   patch:
 *     tags: [Admin Catalog]
 *     summary: Admin update variant
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/VariantInput' }
 *     responses:
 *       200: { description: Variant updated }
 *   delete:
 *     tags: [Admin Catalog]
 *     summary: Admin archive variant
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Variant archived }
 * /api/v1/admin/variants/{id}/stock:
 *   patch:
 *     tags: [Admin Catalog]
 *     summary: Adjust variant stock and create an inventory audit record
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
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
 *             required: [delta, note]
 *             properties:
 *               delta: { type: integer, description: Positive adds stock; negative records a correction }
 *               note: { type: string, minLength: 3, maxLength: 255 }
 *     responses:
 *       200: { description: Stock adjusted and movement recorded }
 *       400: { description: Invalid adjustment or resulting stock below zero }
 */

const express = require("express");
const variantController = require("../controllers/product-variant.controller");
const validate = require("../middleware/validate.middleware");
const {
  listVariantsSchema,
  createVariantSchema,
  updateVariantSchema,
  productVariantIdSchema,
  productVariantProductIdSchema,
  adjustVariantStockSchema,
} = require("../validators/product-variant.validator");

const router = express.Router();

router.get("/variants", validate(listVariantsSchema), variantController.listAdminVariants);
router.get(
  "/products/:productId/variants",
  validate(productVariantProductIdSchema),
  variantController.listProductVariants
);
router.post(
  "/products/:productId/variants",
  validate(createVariantSchema),
  variantController.createVariant
);
router.patch("/variants/:id", validate(updateVariantSchema), variantController.updateVariant);
router.patch("/variants/:id/stock", validate(adjustVariantStockSchema), variantController.adjustVariantStock);
router.delete("/variants/:id", validate(productVariantIdSchema), variantController.archiveVariant);

module.exports = router;
