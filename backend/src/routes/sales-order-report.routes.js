const express = require("express");
const { z } = require("zod");
const validate = require("../middleware/validate.middleware");
const controller = require("../controllers/sales-order-report.controller");

const querySchema = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  search: z.string().trim().max(120).optional(),
  brandId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  variantId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.enum(["label", "gross_units", "net_units", "gross_sales", "net_sales", "orders", "contribution"]).optional(),
  direction: z.enum(["asc", "desc"]).default("desc"),
  groupBy: z.enum(["day", "week", "month", "year"]).default("day"),
  report: z.enum(["transactions", "products", "variants", "brands", "categories", "slow-products", "discounts"]).default("transactions"),
}).refine(({ from, to }) => !from || !to || from <= to, { message: "from must be on or before to" });
const schema = z.object({ body: z.object({}).optional(), params: z.object({}).optional(), query: querySchema });
const router = express.Router();
const get = (path, action) => router.get(path, validate(schema), action);

/**
 * @swagger
 * tags:
 *   - name: Admin Sales and Order Reports
 *     description: Admin-only sales and order analytics using historical order-line snapshots.
 * /api/v1/admin/reports/sales/summary:
 *   get:
 *     summary: Get delivered sales summary and previous-period comparison
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: from, schema: { type: string, format: date } }, { in: query, name: to, schema: { type: string, format: date } }]
 *     responses: { 200: { description: Sales measures in USD with definitions }, 401: { description: Authentication required }, 403: { description: Admin role required }, 422: { description: Invalid filters } }
 * /api/v1/admin/reports/sales/trends:
 *   get:
 *     summary: Get daily, weekly, monthly or yearly sales trends
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: from, schema: { type: string, format: date } }, { in: query, name: to, schema: { type: string, format: date } }, { in: query, name: groupBy, schema: { type: string, enum: [day, week, month, year] } }]
 *     responses: { 200: { description: Time-series report }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/products:
 *   get:
 *     summary: Get paginated product sales performance
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: page, schema: { type: integer, minimum: 1 } }, { in: query, name: pageSize, schema: { type: integer, minimum: 1, maximum: 100 } }, { in: query, name: search, schema: { type: string } }, { in: query, name: brandId, schema: { type: string, format: uuid } }, { in: query, name: categoryId, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Historical product-line performance and pagination }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/variants:
 *   get:
 *     summary: Get paginated variant sales performance
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Historical variant-line performance }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/brands:
 *   get:
 *     summary: Get paginated brand sales performance
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Brand sales performance }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/categories:
 *   get:
 *     summary: Get direct category sales performance without descendant rollup
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Direct category performance }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/slow-products:
 *   get:
 *     summary: Identify low-selling active products that currently have available stock
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Slow-selling candidates with stock and listing age }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/discounts:
 *   get:
 *     summary: Get unattributed order-level discount records
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Discount report and pagination }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/transactions:
 *   get:
 *     summary: Get historical order-line sales transactions
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Historical order item snapshots and pagination }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/sales/export.csv:
 *   get:
 *     summary: Export filtered historical sales transactions to CSV
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Audited CSV export }, 401: { description: Authentication required }, 403: { description: Admin role required }, 422: { description: Export exceeds maximum rows } }
 * /api/v1/admin/reports/orders/summary:
 *   get:
 *     summary: Get order status cohort analytics
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Order metrics and previous-period comparison }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/orders/trends:
 *   get:
 *     summary: Get order creation cohort trends by day, week, month, or year
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Current order statuses for each creation cohort }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/orders/breakdowns:
 *   get:
 *     summary: Group the order cohort by payment and delivery method
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Payment and delivery method counts }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/orders/cancellations:
 *   get:
 *     summary: Get paginated cancellation events
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Cancellation details and pagination }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 * /api/v1/admin/reports/orders/cancellations/summary:
 *   get:
 *     summary: Get cancellation rates, reasons, values, and payment-method comparison
 *     tags: [Admin Sales and Order Reports]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Cancellation analytics for an order creation cohort }, 401: { description: Authentication required }, 403: { description: Admin role required } }
 */
get("/sales/summary", controller.salesOverview);
get("/sales/trends", controller.salesTrends);
get("/sales/breakdowns", controller.salesBreakdowns);
get("/sales/products", controller.salesProducts);
get("/sales/variants", controller.salesVariants);
get("/sales/brands", controller.salesBrands);
get("/sales/categories", controller.salesCategories);
get("/sales/slow-products", controller.slowProducts);
get("/sales/discounts", controller.discounts);
get("/sales/transactions", controller.transactions);
get("/sales/export.csv", controller.exportSalesTransactions);
get("/orders/summary", controller.ordersOverview);
get("/orders/trends", controller.orderTrends);
get("/orders/breakdowns", controller.orderBreakdowns);
get("/orders/cancellations", controller.cancellations);
get("/orders/cancellations/summary", controller.cancellationSummary);
module.exports = router;
