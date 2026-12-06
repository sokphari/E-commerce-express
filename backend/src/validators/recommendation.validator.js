const { z } = require('zod');
const uuid = z.string().uuid();
const decimal = z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/);
const pagination = { limit: z.coerce.number().int().min(1).max(24).optional() };

const interactionSchema = z.object({
  body: z.object({
    interactionType: z.enum(['PRODUCT_VIEW','PRODUCT_SEARCH','CATEGORY_VIEW','BRAND_VIEW','PRODUCT_COMPARE','BUDGET_SEARCH']),
    eventId: uuid.optional(),
    productId: uuid.optional(),
    variantId: uuid.optional(),
    categoryId: uuid.optional(),
    brandId: uuid.optional(),
    metadata: z.object({ searchKind: z.enum(['brand','category','catalog']).optional() }).strict().optional(),
  }).strict().refine((v)=>!['PRODUCT_VIEW','PRODUCT_COMPARE'].includes(v.interactionType)||Boolean(v.productId),'This interaction requires a productId').refine((v)=>!v.variantId||Boolean(v.productId),'A variantId requires its productId'),
  params: z.object({}).optional(), query: z.object({}).optional(),
});
const recommendationQuerySchema = z.object({
  body: z.object({}).optional(), params: z.object({}).optional(),
  query: z.object({ ...pagination, budget: decimal.optional(), categoryId: uuid.optional(), excludeProductId: uuid.optional(), productIds: z.string().max(320).optional() }).optional(),
});
const productRecommendationSchema = z.object({ body: z.object({}).optional(), params: z.object({ productId: uuid }), query: z.object({ ...pagination, budget: decimal.optional() }).optional() });
const preferencesSchema = z.object({
  body: z.object({
    personalizationEnabled: z.boolean().optional(),
    preferredBrandIds: z.array(uuid).max(20).optional(),
    preferredCategoryIds: z.array(uuid).max(20).optional(),
    savedBudget: decimal.nullable().optional(),
    budgetSavedByChoice: z.boolean().optional(),
  }).strict().refine((v) => Object.keys(v).length > 0, 'At least one preference is required'),
  params: z.object({}).optional(), query: z.object({}).optional(),
});
const adminSettingsSchema = z.object({
  body: z.object({ enabled: z.boolean().optional(), interactionWeights: z.record(z.string(), z.coerce.number().min(0).max(100)).optional(), recencyHalfLifeDays: z.coerce.number().int().min(1).max(365).optional(), maxResults: z.coerce.number().int().min(1).max(24).optional(), trendingWindowDays: z.coerce.number().int().min(1).max(90).optional(), minimumAssociationOrders: z.coerce.number().int().min(2).max(1000).optional(), retentionDays: z.coerce.number().int().min(30).max(730).optional() }).strict().refine((v) => Object.keys(v).length > 0),
  params: z.object({}).optional(), query: z.object({}).optional(),
});
const associationSchema = z.object({ body: z.object({ productId: uuid, relatedProductId: uuid, associationType: z.enum(['COMPLEMENTARY','RELATED']).default('COMPLEMENTARY'), isEnabled: z.boolean().default(true) }).strict(), params: z.object({}).optional(), query: z.object({}).optional() });
const associationIdSchema = z.object({ body: z.object({}).optional(), params: z.object({ id: uuid }), query: z.object({}).optional() });

module.exports = { interactionSchema, recommendationQuerySchema, productRecommendationSchema, preferencesSchema, adminSettingsSchema, associationSchema, associationIdSchema };
