/**
 * @openapi
 * /api/v1/products/{productId}/reviews:
 *   get:
 *     tags: [Reviews]
 *     summary: List published product reviews
 *     parameters:
 *       - in: path
 *         name: productId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: sort
 *         schema: { type: string, enum: [newest, oldest, highest, lowest, helpful] }
 *       - in: query
 *         name: rating
 *         schema: { type: integer, minimum: 1, maximum: 5 }
 *     responses:
 *       200: { description: Published reviews with pagination }
 *   post:
 *     tags: [Reviews]
 *     summary: Submit a review for a delivered order item
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: productId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ReviewInput' }
 *     responses:
 *       201: { description: Review created pending configured moderation }
 *       403: { description: Purchase is not eligible }
 *       409: { description: Order item already reviewed }
 * /api/v1/products/{productId}/reviews/summary:
 *   get:
 *     tags: [Reviews]
 *     summary: Get the published rating summary and distribution
 *     parameters:
 *       - in: path
 *         name: productId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Product rating summary
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiSuccess'
 *                 - type: object
 *                   properties:
 *                     data: { $ref: '#/components/schemas/ReviewSummary' }
 * /api/v1/reviews/{id}:
 *   patch:
 *     tags: [Reviews]
 *     summary: Edit the authenticated customer's review
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Edited review and current moderation state }
 *       404: { description: Review not found for this customer }
 */
const express=require("express");
const c=require("../controllers/review.controller");
const {authenticate}=require("../middleware/auth.middleware");
const validate=require("../middleware/validate.middleware");
const {createRateLimiter}=require("../middleware/rate-limit.middleware");
const v=require("../validators/review.validator");
const router=express.Router();
const submitLimit=createRateLimiter({prefix:"rate_limit:review-submit",windowMs:60*60*1000,max:5,keyGenerator:req=>req.user?.id||req.ip,message:"Review submission limit reached; try again later"});
const interactionLimit=createRateLimiter({prefix:"rate_limit:review-interaction",windowMs:60*60*1000,max:30,keyGenerator:req=>req.user?.id||req.ip});
const optionalAuth=(req,res,next)=>req.headers.authorization?authenticate(req,res,next):next();

router.get("/products/:productId/reviews/summary",validate(v.productReviewsSchema),c.productSummary);
router.get("/products/:productId/reviews",optionalAuth,validate(v.productReviewsSchema),c.listProductReviews);
router.get("/review-media/:id",optionalAuth,c.getMedia);
router.get("/orders/:id/review-eligibility",authenticate,validate(v.orderEligibilitySchema),c.eligibility);
router.get("/products/:productId/review-eligibility",authenticate,validate(v.productEligibilitySchema),c.productEligibility);
router.get("/account/reviews",authenticate,c.customerReviews);
router.get("/account/reviews/:id",authenticate,validate(v.reviewIdSchema),c.customerDetail);
router.post("/products/:productId/reviews",authenticate,submitLimit,validate(v.createReviewSchema),c.create);
router.post("/reviews/:id/media",authenticate,submitLimit,validate(v.mediaSchema),c.uploadMedia);
router.delete("/review-media/:id",authenticate,validate(v.reviewIdSchema),c.removeMedia);
router.patch("/reviews/:id",authenticate,submitLimit,validate(v.updateReviewSchema),c.edit);
router.post("/reviews/:id/withdraw",authenticate,validate(v.reviewIdSchema),c.withdraw);
router.post("/reviews/:id/helpful",authenticate,interactionLimit,validate(v.reviewIdSchema),c.vote);
router.delete("/reviews/:id/helpful",authenticate,interactionLimit,validate(v.reviewIdSchema),c.unvote);
router.post("/reviews/:id/report",authenticate,interactionLimit,validate(v.reportSchema),c.report);
module.exports=router;
