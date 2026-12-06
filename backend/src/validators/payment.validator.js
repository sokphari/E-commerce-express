const { z } = require("zod");

const paymentStatusSchema = z.enum(["PENDING", "PAID", "FAILED", "CANCELLED", "REFUNDED"]);

const paymentIdSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({
    id: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

const listPaymentsSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    orderId: z.string().uuid().optional(),
    status: paymentStatusSchema.optional(),
    paymentMethod: z.string().trim().max(80).optional(),
    search: z.string().trim().max(120).optional(),
    createdFrom: z.string().date().optional(),
    createdTo: z.string().date().optional(),
    sort: z.enum(["newest", "oldest", "amount_asc", "amount_desc"]).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }),
});

const updatePaymentStatusSchema = z.object({
  body: z.object({
    status: z.enum(["PAID", "FAILED", "CANCELLED", "REFUNDED"]),
    reason: z.string().trim().min(3).max(500),
    reference: z.string().trim().max(150).optional(),
  }),
  params: z.object({
    id: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

module.exports = {
  paymentIdSchema,
  listPaymentsSchema,
  updatePaymentStatusSchema,
};
