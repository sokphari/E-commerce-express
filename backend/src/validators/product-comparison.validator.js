const { z } = require('zod');

const itemSchema = z.object({ productId: z.string().uuid(), variantId: z.string().uuid().optional() });
const compareProductsSchema = z.object({
  body: z.object({
    items: z.array(itemSchema).min(1).max(4).superRefine((items, ctx) => {
      const seen = new Set();
      items.forEach((item, index) => {
        const key = `${item.productId}:${item.variantId || 'default'}`;
        if (seen.has(key)) ctx.addIssue({ code: 'custom', path: [index], message: 'Duplicate product and variant selection' });
        seen.add(key);
      });
    }),
    budget: z.union([z.string(), z.number()]).transform(String).refine((value) => /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value), 'Budget must be non-negative and use up to two decimal places').optional(),
  }),
  params: z.object({}).optional(), query: z.object({}).optional(),
});

const attributeFields = {
  code: z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{0,99}$/),
  label: z.string().trim().min(1).max(120),
  dataType: z.enum(['text', 'number', 'decimal', 'boolean', 'enum', 'measurement']),
  unit: z.string().trim().max(40).nullable().optional(),
  groupName: z.string().trim().min(1).max(100).optional(),
  displayOrder: z.coerce.number().int().min(0).max(10000).optional(),
  isComparable: z.boolean().optional(),
  isFilterable: z.boolean().optional(),
  comparisonDirection: z.enum(['higher', 'lower', 'neutral']).optional(),
  isEnabled: z.boolean().optional(),
};
const attributeSchema = z.object({
  body: z.object(attributeFields),
  params: z.object({ categoryId: z.string().uuid(), id: z.string().uuid().optional() }),
  query: z.object({}).optional(),
});
const updateAttributeSchema = z.object({
  body: z.object(attributeFields).partial().refine((body) => Object.keys(body).length > 0, 'At least one attribute field is required'),
  params: z.object({ categoryId: z.string().uuid(), id: z.string().uuid() }), query: z.object({}).optional(),
});
const categoryAttributesSchema = z.object({ body: z.object({}).optional(), params: z.object({ categoryId: z.string().uuid() }), query: z.object({}).optional() });
const attributeIdSchema = z.object({ body: z.object({}).optional(), params: z.object({ categoryId: z.string().uuid(), id: z.string().uuid() }), query: z.object({}).optional() });

module.exports = { compareProductsSchema, attributeSchema, updateAttributeSchema, categoryAttributesSchema, attributeIdSchema };
