const { z } = require("zod");

const productStatusSchema = z.enum(["DRAFT", "ACTIVE", "INACTIVE", "OUT_OF_STOCK"]);
const sortSchema = z.enum(["newest", "price_asc", "price_desc", "name_asc", "name_desc", "rating_high", "rating_low"]);
const availabilitySchema = z.enum(["in_stock", "out_of_stock"]);
const priceSchema = z.union([z.string(), z.number()]).transform(String).refine((value) => /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value), "Price must be a non-negative amount with up to two decimal places");
function toMinorUnits(value) {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
const productSpecificationSchema = z.object({
  key: z.string().trim().min(1).max(100),
  value: z.string().trim().min(1).max(1000),
});
const productImageSchema = z.object({
  url: z.string().trim().url().max(2000),
  altText: z.string().trim().max(255).optional(),
});

const listProductsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z
    .object({
      search: z.string().trim().max(100).optional(),
      brandId: z.string().uuid().optional(),
      categoryId: z.string().uuid().optional(),
      status: productStatusSchema.optional(),
      isFeatured: z.coerce.boolean().optional(),
      color: z.string().trim().max(80).optional(),
      storage: z.string().trim().max(80).optional(),
      ram: z.string().trim().max(80).optional(),
      minPrice: priceSchema.optional(),
      maxPrice: priceSchema.optional(),
      availability: availabilitySchema.optional(),
      minRating: z.coerce.number().int().min(1).max(5).optional(),
      discountedOnly: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
      sort: sortSchema.optional(),
      page: z.coerce.number().int().positive().optional(),
      limit: z.coerce.number().int().positive().max(100).optional(),
    })
    .refine(
      (value) =>
        value.minPrice === undefined ||
        value.maxPrice === undefined ||
        toMinorUnits(value.minPrice) <= toMinorUnits(value.maxPrice),
      {
        message: "minPrice cannot be greater than maxPrice",
        path: ["minPrice"],
      }
    ),
});

const productSlugSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({
    slug: z.string().trim().min(1).max(220),
  }),
  query: z.object({}).optional(),
});

const productIdSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({
    id: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

const productRecommendationsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({ slug: z.string().trim().min(1).max(220) }),
  query: z.object({ recentIds: z.string().max(300).optional() }).optional(),
});

const budgetRecommendationsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    budget: priceSchema,
    categoryId: z.string().uuid().optional(),
    brandId: z.string().uuid().optional(),
    color: z.string().trim().max(80).optional(),
    storage: z.string().trim().max(80).optional(),
    ram: z.string().trim().max(80).optional(),
    minRating: z.coerce.number().int().min(1).max(5).optional(),
    excludeProductId: z.string().uuid().optional(),
    sort: z.enum(["best_match", "closest_price"]).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }),
});

const createProductSchema = z.object({
  body: z.object({
    brandId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(200),
    slug: z.string().trim().min(1).max(220).optional(),
    shortDescription: z.string().trim().max(1000).optional(),
    description: z.string().trim().max(10000).optional(),
    basePrice: z.coerce.number().min(0),
    status: productStatusSchema.optional(),
    isFeatured: z.boolean().optional(),
    manufacturerUrl: z.string().url().refine((value) => value.startsWith("https://"), "Manufacturer URL must use HTTPS").optional(),
    specifications: z.array(productSpecificationSchema).max(50).optional(),
    images: z.array(productImageSchema).max(12).optional(),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

const updateProductSchema = z.object({
  body: z
    .object({
      brandId: z.string().uuid().optional(),
      categoryId: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(200).optional(),
      slug: z.string().trim().min(1).max(220).optional(),
      shortDescription: z.string().trim().max(1000).optional(),
      description: z.string().trim().max(10000).optional(),
      basePrice: z.coerce.number().min(0).optional(),
      status: productStatusSchema.optional(),
      isFeatured: z.boolean().optional(),
      manufacturerUrl: z.string().url().refine((value) => value.startsWith("https://"), "Manufacturer URL must use HTTPS").optional(),
      specifications: z.array(productSpecificationSchema).max(50).optional(),
      images: z.array(productImageSchema).max(12).optional(),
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
  listProductsSchema,
  productSlugSchema,
  productRecommendationsSchema,
  budgetRecommendationsSchema,
  productIdSchema,
  createProductSchema,
  updateProductSchema,
};
