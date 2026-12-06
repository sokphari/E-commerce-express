const { z } = require("zod");

const listReservationsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    status: z.enum(["ACTIVE", "CONSUMED", "RELEASED", "EXPIRED"]).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }),
});

const receiveReturnSchema = z.object({
  body: z.object({
    orderId: z.string().uuid(),
    returnReference: z.string().trim().min(1).max(120),
    items: z.array(z.object({
      orderItemId: z.string().uuid(),
      quantity: z.coerce.number().int().positive().max(100000),
      condition: z.enum(["SELLABLE", "DAMAGED", "QUARANTINED"]),
      restockEligible: z.coerce.boolean(),
      reason: z.string().trim().min(3).max(255),
    })).min(1).max(50),
  }).superRefine((body, context) => {
    const ids = body.items.map((item) => item.orderItemId);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: "custom", path: ["items"], message: "Each order item can appear only once per return reference" });
    }
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

module.exports = { listReservationsSchema, receiveReturnSchema };
