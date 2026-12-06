const express=require('express');
const c=require('../controllers/recommendation.controller');
const validate=require('../middleware/validate.middleware');
const {authenticate,authenticateIfPresent}=require('../middleware/auth.middleware');
const {createRateLimiter}=require('../middleware/rate-limit.middleware');
const v=require('../validators/recommendation.validator');
const router=express.Router();
const sessionKey=req=>req.user?.id||req.headers['x-phonehub-session-id']||req.ip;
const eventsLimit=createRateLimiter({prefix:'rate_limit:recommendation_events',windowMs:60*60*1000,max:90,keyGenerator:sessionKey});
const recommendationLimit=createRateLimiter({prefix:'rate_limit:recommendation_reads',windowMs:60*60*1000,max:300,keyGenerator:sessionKey});

/**
 * @openapi
 * /api/v1/interactions:
 *   post:
 *     tags: [Recommendations]
 *     summary: Record a permitted recommendation interaction
 *     description: Uses the authenticated user or X-PhoneHub-Session-Id. Client-supplied purchase, wishlist, and cart events are not accepted.
 *     parameters:
 *       - in: header
 *         name: X-PhoneHub-Session-Id
 *         schema: { type: string, format: uuid }
 *       - in: header
 *         name: X-PhoneHub-Personalization
 *         schema: { type: string, enum: [enabled] }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [interactionType]
 *             properties:
 *               interactionType: { type: string, enum: [PRODUCT_VIEW, PRODUCT_SEARCH, CATEGORY_VIEW, BRAND_VIEW, PRODUCT_COMPARE, BUDGET_SEARCH] }
 *               eventId: { type: string, format: uuid }
 *               productId: { type: string, format: uuid }
 *               variantId: { type: string, format: uuid }
 *               categoryId: { type: string, format: uuid }
 *               brandId: { type: string, format: uuid }
 *     responses:
 *       202: { description: Interaction accepted }
 *       400: { description: Invalid event or anonymous session }
 *       429: { description: Interaction rate limit reached }
 * /api/v1/recommendations/personalized:
 *   get:
 *     tags: [Recommendations]
 *     summary: Get contextual or personalized product recommendations
 *     parameters:
 *       - { in: header, name: X-PhoneHub-Session-Id, schema: { type: string, format: uuid } }
 *       - { in: header, name: X-PhoneHub-Personalization, schema: { type: string, enum: [enabled] } }
 *       - { in: query, name: budget, schema: { type: string, pattern: '^[0-9]+(\\.[0-9]{1,2})?$' } }
 *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 24 } }
 *     responses:
 *       200: { description: Ranked eligible product list }
 *       400: { description: Invalid anonymous session }
 * /api/v1/recommendations/recently-viewed:
 *   get:
 *     tags: [Recommendations]
 *     summary: Get the current customer's permitted recently viewed products
 *     parameters:
 *       - { in: header, name: X-PhoneHub-Session-Id, schema: { type: string, format: uuid } }
 *       - { in: header, name: X-PhoneHub-Personalization, schema: { type: string, enum: [enabled] } }
 *     responses:
 *       200: { description: Recently viewed active products }
 * /api/v1/recommendations/trending:
 *   get:
 *     tags: [Recommendations]
 *     summary: Get trending products from real customer interactions, wishlists, and delivered orders
 *     responses:
 *       200: { description: Non-personalized trending product list }
 * /api/v1/recommendations/continue-shopping:
 *   get:
 *     tags: [Recommendations]
 *     summary: Resume a customer's recent browsing
 *     parameters:
 *       - { in: header, name: X-PhoneHub-Session-Id, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Recently viewed available and unavailable products }
 * /api/v1/recommendations/wishlist:
 *   get:
 *     tags: [Recommendations]
 *     summary: Get recommendations based on the authenticated customer's wishlist
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Wishlist-based alternatives }
 *       401: { description: Authentication required }
 * /api/v1/products/{productId}/similar:
 *   get:
 *     tags: [Recommendations]
 *     summary: Get similar active products for a product detail page
 *     parameters:
 *       - { in: path, name: productId, required: true, schema: { type: string, format: uuid } }
 *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 24 } }
 *     responses:
 *       200: { description: Similar products excluding the current product }
 *       404: { description: Product not found or inactive }
 * /api/v1/products/{productId}/frequently-bought-together:
 *   get:
 *     tags: [Recommendations]
 *     summary: Get supported compatible accessories for a product
 *     parameters:
 *       - { in: path, name: productId, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Supported frequently bought or verified related accessories }
 * /api/v1/account/preferences:
 *   get:
 *     tags: [Recommendations]
 *     summary: Get the authenticated customer's recommendation preferences
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Customer-owned preference settings }
 *       401: { description: Authentication required }
 *   patch:
 *     tags: [Recommendations]
 *     summary: Update recommendation consent and explicit preferences
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Updated customer-owned preferences }
 * /api/v1/account/browsing-history:
 *   delete:
 *     tags: [Recommendations]
 *     summary: Clear the current customer's or permitted guest session's recommendation history
 *     parameters:
 *       - { in: header, name: X-PhoneHub-Session-Id, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Browsing history cleared }
 */
router.post('/interactions',authenticateIfPresent,eventsLimit,validate(v.interactionSchema),c.track);
router.get('/recommendations/personalized',authenticateIfPresent,recommendationLimit,validate(v.recommendationQuerySchema),c.personalized);
router.get('/recommendations/recently-viewed',authenticateIfPresent,recommendationLimit,validate(v.recommendationQuerySchema),c.recent);
router.get('/recommendations/trending',recommendationLimit,validate(v.recommendationQuerySchema),c.trending);
router.get('/recommendations/continue-shopping',authenticateIfPresent,recommendationLimit,validate(v.recommendationQuerySchema),c.continueShopping);
router.get('/recommendations/wishlist',authenticate,recommendationLimit,validate(v.recommendationQuerySchema),c.wishlist);
router.get('/products/:productId/similar',recommendationLimit,validate(v.productRecommendationSchema),c.similar);
router.get('/products/:productId/frequently-bought-together',recommendationLimit,validate(v.productRecommendationSchema),c.accessories);
router.get('/account/preferences',authenticate,c.preferences);
router.patch('/account/preferences',authenticate,validate(v.preferencesSchema),c.updatePreferences);
router.delete('/account/browsing-history',authenticateIfPresent,c.clearHistory);
module.exports=router;
