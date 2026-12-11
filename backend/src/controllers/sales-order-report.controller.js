const service = require("../services/reports/sales-order-report.service");
const { normalizeRange } = require("../utils/report-date-range");

function args(req) {
  const query = req.validated.query;
  return {
    range: normalizeRange(query),
    filters: {
      search: query.search,
      brandId: query.brandId,
      categoryId: query.categoryId,
      productId: query.productId,
      variantId: query.variantId,
    },
    options: {
      page: query.page,
      pageSize: query.pageSize,
      sort: query.sort,
      direction: query.direction,
    },
  };
}
function handler(work) {
  return async (req, res, next) => {
    try {
      const input = args(req);
      res.status(200).json({ success: true, data: await work(req, input) });
    } catch (error) { next(error); }
  };
}
const salesOverview = handler((req, { range }) => service.salesOverview(range));
const salesTrends = handler((req, { range }) => service.salesTrend(range, req.validated.query.groupBy));
const salesBreakdowns = handler((req, { range }) => service.salesBreakdown(range));
const salesPerformance = (dimension) => handler((req, input) => service.salesPerformance(input.range, input.filters, { ...input.options, dimension }));
const slowProducts = handler((req, input) => service.slowProducts(input.range, input.filters, input.options));
const discounts = handler((req, input) => service.salesDiscounts(input.range, input.filters, input.options));
const transactions = handler((req, input) => service.salesTransactions(input.range, input.filters, input.options));
const ordersOverview = handler((req, { range }) => service.ordersOverview(range));
const orderTrends = handler((req, { range }) => service.orderTrend(range, req.validated.query.groupBy));
const orderBreakdowns = handler((req, { range }) => service.orderBreakdown(range));
const cancellations = handler((req, input) => service.orderCancellations(input.range, input.filters, input.options));
const cancellationSummary = handler((req, { range }) => service.cancellationSummary(range));

async function exportSalesTransactions(req, res, next) {
  try {
    const input = args(req);
    const file = await service.exportSalesReport(input.range, input.filters, req.user.id, req.validated.query.report);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(file.content);
  } catch (error) { next(error); }
}
module.exports = {
  salesOverview, salesTrends, salesBreakdowns, salesProducts: salesPerformance("products"),
  salesVariants: salesPerformance("variants"), salesBrands: salesPerformance("brands"),
  salesCategories: salesPerformance("categories"), slowProducts, discounts, transactions,
  ordersOverview, orderTrends, orderBreakdowns, cancellations, cancellationSummary, exportSalesTransactions,
};
