/**
 * @openapi
 * /api/v1/admin/categories:
 *   get:
 *     tags: [Admin Catalog]
 *     summary: Admin list categories
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [ACTIVE, INACTIVE, ARCHIVED] }
 *       - in: query
 *         name: parentId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: sort
 *         schema: { type: string, enum: [newest, oldest, name_asc, name_desc, products_desc] }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100 }
 *     responses:
 *       200: { description: Category list }
 *   post:
 *     tags: [Admin Catalog]
 *     summary: Admin create category
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CategoryInput' }
 *     responses:
 *       201: { description: Category created }
 * /api/v1/admin/categories/{id}:
 *   get:
 *     tags: [Admin Catalog]
 *     summary: Admin get category details
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Category details }
 *   patch:
 *     tags: [Admin Catalog]
 *     summary: Admin update category
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CategoryInput' }
 *     responses:
 *       200: { description: Category updated }
 *   delete:
 *     tags: [Admin Catalog]
 *     summary: Admin archive category
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Category archived }
 * /api/v1/admin/categories/{categoryId}/comparison-attributes:
 *   get:
 *     tags: [Admin Catalog]
 *     summary: List comparison attributes configured for a category
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: categoryId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Category comparison attribute definitions }
 *   post:
 *     tags: [Admin Catalog]
 *     summary: Create a category comparison attribute
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ComparisonAttributeInput' }
 *     responses:
 *       201: { description: Comparison attribute created }
 * /api/v1/admin/categories/{categoryId}/comparison-attributes/{id}:
 *   patch:
 *     tags: [Admin Catalog]
 *     summary: Update category comparison attribute metadata
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: categoryId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ComparisonAttributeInput' }
 *     responses:
 *       200: { description: Comparison attribute updated }
 *   delete:
 *     tags: [Admin Catalog]
 *     summary: Delete category comparison attribute metadata
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: categoryId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Comparison attribute deleted }
 */

const express = require("express");
const categoryController = require("../controllers/category.controller");
const validate = require("../middleware/validate.middleware");
const {
  listCategoriesSchema,
  categoryIdSchema,
  createCategorySchema,
  updateCategorySchema,
} = require("../validators/category.validator");

const router = express.Router();
router.use('/:categoryId/comparison-attributes', require('./admin-category-comparison.routes'));

router.get("/", validate(listCategoriesSchema), categoryController.listAdminCategories);
router.get("/:id", validate(categoryIdSchema), categoryController.getAdminCategory);
router.post("/", validate(createCategorySchema), categoryController.createCategory);
router.patch("/:id", validate(updateCategorySchema), categoryController.updateCategory);
router.delete("/:id", validate(categoryIdSchema), categoryController.archiveCategory);

module.exports = router;
