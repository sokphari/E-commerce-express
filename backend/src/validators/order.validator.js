const { z } = require("zod");

const orderStatusSchema = z.enum([
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
]);
const lifecycleStatusSchema = z.enum(["PENDING", "CONFIRMED", "PROCESSING", "COMPLETED", "CANCELLED", "REFUNDED"]);
const fulfillmentStatusSchema = z.enum(["UNFULFILLED", "PREPARING", "PACKED", "SHIPPED", "DELIVERED", "DELIVERY_FAILED", "RETURN_TO_WAREHOUSE_PENDING", "RETURNED_TO_WAREHOUSE"]);
const orderActionSchema = z.enum(["confirm", "process", "pack", "unpack", "ship", "deliver", "delivery-failed", "retry-delivery", "return-to-warehouse-pending", "returned-to-warehouse", "complete", "cancel"]);

const orderIdSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({
    id: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

const listOrdersSchema = z.object({
  body: z.object({}).optional(),
  params: z.object({}).optional(),
  query: z.object({
    status: orderStatusSchema.optional(),
    lifecycleStatus: lifecycleStatusSchema.optional(),
    fulfillmentStatus: fulfillmentStatusSchema.optional(),
    paymentStatus: z.enum(["PENDING", "PAID", "FAILED", "CANCELLED", "REFUNDED"]).optional(),
    paymentMethod: z.string().trim().max(60).optional(),
    search: z.string().trim().max(120).optional(),
    createdFrom: z.string().date().optional(),
    createdTo: z.string().date().optional(),
    sort: z.enum(["newest", "oldest", "total_asc", "total_desc"]).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }),
});

const orderActionRequestSchema = z.object({
  body: z.object({ reason: z.string().trim().min(3).max(500).optional() }).default({}),
  params: z.object({ id: z.string().uuid(), action: orderActionSchema }),
  query: z.object({}).optional(),
});

const orderNoteSchema = z.object({
  body: z.object({ note: z.string().trim().min(1).max(5000) }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

const updateOrderStatusSchema = z.object({
  body: z.object({
    status: orderStatusSchema,
    reason: z.string().trim().min(3).max(500),
  }),
  params: z.object({
    id: z.string().uuid(),
  }),
  query: z.object({}).optional(),
});

const updateOrderFulfillmentSchema = z.object({
  body: z.object({
    shippingCarrier: z.string().trim().max(100).optional(),
    trackingNumber: z.string().trim().max(150).optional(),
  }).refine((value) => Object.keys(value).length > 0, { message: "At least one fulfillment field is required" }),
  params: z.object({ id: z.string().uuid() }),
  query: z.object({}).optional(),
});

module.exports = {
  orderIdSchema,
  listOrdersSchema,
  updateOrderStatusSchema,
  updateOrderFulfillmentSchema,
  orderActionRequestSchema,
  orderNoteSchema,
};
