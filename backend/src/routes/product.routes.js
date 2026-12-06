/**
 * @openapi
 * /api/v1/products:
 *   get:
 *     tags: [Products]
 *     summary: List active products
 *     parameters:
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: brandId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: categoryId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: color
 *         schema: { type: string }
 *       - in: query
 *         name: storage
 *         schema: { type: string }
 *       - in: query
 *         name: minPrice
 *         schema: { type: number }
 *       - in: query
 *         name: maxPrice
 *         schema: { type: number }
 *       - in: query
 *         name: minRating
 *         schema: { type: integer, minimum: 1, maximum: 5 }
 *       - in: query
 *         name: discountedOnly
 *         schema: { type: boolean }
 *       - in: query
 *         name: availability
 *         schema: { type: string, enum: [in_stock, out_of_stock] }
 *     responses:
 *       200:
 *         description: Product list
 * /api/v1/products/budget-recommendations:
 *   get:
 *     tags: [Products]
 *     summary: Find active, available products within a customer budget
 *     parameters:
 *       - in: query
 *         name: budget
 *         required: true
 *         schema: { type: number, minimum: 0, multipleOf: 0.01 }
 *       - in: query
 *         name: categoryId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: brandId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: color
 *         schema: { type: string }
 *       - in: query
 *         name: storage
 *         schema: { type: string }
 *       - in: query
 *         name: ram
 *         schema: { type: string }
 *       - in: query
 *         name: excludeProductId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: sort
 *         schema: { type: string, enum: [best_match, closest_price] }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100 }
 *     responses:
 *       200:
 *         description: Paginated available recommendations at or under the submitted budget
 *       422:
 *         description: Invalid budget or filter values
 * /api/v1/products/compare:
 *   post:
 *     tags: [Products]
 *     summary: Compare up to four currently published products and variants
 *     description: Public guest-accessible comparison. Product IDs and optional variant IDs are validated; products must share a category tree. A single item may be submitted to hydrate the floating tray.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [items]
 *             properties:
 *               budget: { type: string, pattern: '^\\d+(\\.\\d{1,2})?$' }
 *               items:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 4
 *                 items:
 *                   type: object
 *                   required: [productId]
 *                   properties:
 *                     productId: { type: string, format: uuid }
 *                     variantId: { type: string, format: uuid }
 *     responses:
 *       200: { description: Current prices, stock, product data and comparison attributes }
 *       422: { description: Invalid variant selection or incompatible category tree }
 * /api/v1/products/{slug}:
 *   get:
 *     tags: [Products]
 *     summary: Get active product by slug
 *     parameters:
 *       - in: path
 *         name: slug
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Product detail
 */

const express = require("express");
const productController = require("../controllers/product.controller");
const comparisonController = require("../controllers/product-comparison.controller");
const validate = require("../middleware/validate.middleware");
const { listProductsSchema, productSlugSchema, productRecommendationsSchema, budgetRecommendationsSchema } = require("../validators/product.validator");
const { compareProductsSchema } = require("../validators/product-comparison.validator");

const router = express.Router();

router.get("/", validate(listProductsSchema), productController.listProducts);
router.post("/compare", validate(compareProductsSchema), comparisonController.compare);
router.get("/budget-recommendations", validate(budgetRecommendationsSchema), productController.findBudgetRecommendations);
router.get("/:slug/recommendations", validate(productRecommendationsSchema), productController.getProductRecommendations);
router.get("/:slug", validate(productSlugSchema), productController.getProductBySlug);

module.exports = router;
