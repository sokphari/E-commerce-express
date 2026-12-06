const { z } = require("zod");

const variantStatusSchema = z.enum(["DRAFT", "ACTIVE", "INACTIVE", "OUT_OF_STOCK"]);
const stockStatusSchema = z.enum(["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK"]);
const movementStatusSchema = z.enum(["STOCK_IN", "STOCK_OUT", "ADJUSTMENT", "DAMAGED"]);
const priceSchema = z.union([z.string(), z.number()]).transform(String)
  .refine((value) => /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value), "Price must be a non-negative amount with up to two decimal places");

const listVariantsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    productId: z.string().uuid().optional(),
    status: variantStatusSchema.optional(),
    lowStockOnly: z.coerce.boolean().optional(),
    stockStatus: stockStatusSchema.optional(),
    search: z.string().trim().max(100).optional(),
    sort: z.enum(["newest", "name_asc", "name_desc", "stock_asc", "stock_desc", "updated"]).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }),
});

const productVariantProductIdSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({
    productId: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

const productVariantIdSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({
    id: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

const stockAdjustmentFields = z.object({
  delta: z.coerce.number().int().min(-1000000).max(1000000).refine((value) => value !== 0),
  note: z.string().trim().min(3).max(255),
  type: movementStatusSchema.optional(),
  referenceCode: z.string().trim().min(1).max(150),
});
function validateMovementDirection(value, context) {
  const positiveTypes = ["STOCK_IN"];
  const negativeTypes = ["STOCK_OUT", "DAMAGED"];
  if (value.type && positiveTypes.includes(value.type) && value.delta < 0) context.addIssue({ code: "custom", path: ["delta"], message: `${value.type} must increase stock` });
  if (value.type && negativeTypes.includes(value.type) && value.delta > 0) context.addIssue({ code: "custom", path: ["delta"], message: `${value.type} must reduce stock` });
}

const adjustVariantStockSchema = z.object({
  body: stockAdjustmentFields.superRefine(validateMovementDirection),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

const createVariantSchema = z.object({
  body: z.object({
    sku: z.string().trim().min(1).max(100),
    color: z.string().trim().max(80).optional(),
    storage: z.string().trim().max(80).optional(),
    ram: z.string().trim().max(80).optional(),
    price: priceSchema,
    salePrice: priceSchema.optional(),
    salePriceExpiresAt: z.string().datetime({ offset: true }).nullable().optional(),
    stockQuantity: z.coerce.number().int().min(0).optional(),
    lowStockThreshold: z.coerce.number().int().min(0).optional(),
    status: variantStatusSchema.optional(),
    barcode: z.string().trim().max(100).optional(),
    weight: z.coerce.number().min(0).optional(),
    condition: z.string().trim().max(50).optional(),
  }),
  params: z.object({
    productId: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

const updateVariantSchema = z.object({
  body: z
    .object({
      sku: z.string().trim().min(1).max(100).optional(),
      color: z.string().trim().max(80).optional(),
      storage: z.string().trim().max(80).optional(),
      ram: z.string().trim().max(80).optional(),
      price: priceSchema.optional(),
      salePrice: priceSchema.optional(),
      salePriceExpiresAt: z.string().datetime({ offset: true }).nullable().optional(),
      lowStockThreshold: z.coerce.number().int().min(0).optional(),
      status: variantStatusSchema.optional(),
      barcode: z.string().trim().max(100).optional(),
      weight: z.coerce.number().min(0).optional(),
      condition: z.string().trim().max(50).optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "At least one field is required",
    }),
  params: z.object({
    id: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

module.exports = {
  listVariantsSchema,
  productVariantProductIdSchema,
  productVariantIdSchema,
  adjustVariantStockSchema,
  stockAdjustmentFields,
  validateMovementDirection,
  createVariantSchema,
  updateVariantSchema,
};
