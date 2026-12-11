const repository = require("../../repositories/sales-order-report.repository");
const { previousPeriod, compareAmount } = require("../../utils/report-period");
const pool = require("../../config/database");

async function salesOverview(range) {
  const current = await repository.salesSummary(range);
  const previousRange = previousPeriod(range);
  if (!previousRange) return { ...current, comparison: null };
  const previous = await repository.salesSummary(previousRange);
  return {
    ...current,
    comparison: {
      range: previousRange,
      grossMerchandiseSales: compareAmount(current.gross_merchandise_sales, previous.gross_merchandise_sales),
      discounts: compareAmount(current.discounts, previous.discounts),
      recognizedReturns: compareAmount(current.recognized_returns, previous.recognized_returns),
      netMerchandiseSales: compareAmount(current.net_merchandise_sales, previous.net_merchandise_sales),
      completedOrders: { current: current.completed_orders, previous: previous.completed_orders, absoluteChange: Number(current.completed_orders) - Number(previous.completed_orders), percentageChange: Number(previous.completed_orders) === 0 ? null : (Number(current.completed_orders) - Number(previous.completed_orders)) / Number(previous.completed_orders) * 100 },
    },
  };
}
function salesPerformance(range, filters, options) { return repository.performance(range, filters, options.dimension, options); }
function salesTrend(range, groupBy) { return repository.salesTrends(range, groupBy); }
function salesBreakdown(range) { return repository.salesBreakdowns(range); }
function salesDiscounts(range, filters, options) { return repository.discounts(range, filters, options); }
function salesTransactions(range, filters, options) { return repository.transactions(range, filters, options); }
async function ordersOverview(range) {
  const current = await repository.orderSummary(range);
  const previousRange = previousPeriod(range);
  if (!previousRange) return { ...current, comparison: null };
  const previous = await repository.orderSummary(previousRange);
  const percent = (now, before) => Number(before) === 0 ? null : (Number(now) - Number(before)) / Number(before) * 100;
  return { ...current, comparison: { range: previousRange, totalOrders: { current: current.total_orders, previous: previous.total_orders, absoluteChange: Number(current.total_orders)-Number(previous.total_orders), percentageChange: percent(current.total_orders, previous.total_orders) }, completedOrders: { current: current.completed_orders, previous: previous.completed_orders, absoluteChange: Number(current.completed_orders)-Number(previous.completed_orders), percentageChange: percent(current.completed_orders, previous.completed_orders) }, cancelledOrders: { current: current.cancelled_orders, previous: previous.cancelled_orders, absoluteChange: Number(current.cancelled_orders)-Number(previous.cancelled_orders), percentageChange: percent(current.cancelled_orders, previous.cancelled_orders) } } };
}
function orderTrend(range, groupBy) { return repository.orderTrends(range, groupBy); }
function orderBreakdown(range) { return repository.orderBreakdowns(range); }
function orderCancellations(range, filters, options) { return repository.cancellations(range, filters, options); }
function cancellationSummary(range) { return repository.cancellationSummary(range); }
function slowProducts(range, filters, options) { return repository.slowProducts(range, filters, options); }

function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}
async function exportSalesReport(range, filters, actorId, reportType = "transactions") {
  const options = { page: 1, pageSize: 10001, export: true };
  const dimensions = ["products", "variants", "brands", "categories"];
  let report;
  let headers;
  let rows;
  if (dimensions.includes(reportType)) {
    report = await repository.performance(range, filters, reportType, options);
    if (reportType === "products") {
      headers = ["Product", "Product reference", "Brand", "Category", "SKU snapshot", "Gross units", "Returned units", "Net units", "Gross sales USD", "Recognized returns USD", "Net sales before unallocated discounts USD", "Orders", "Sales contribution percent"];
      rows = report.data.map((row) => [row.product_name, row.product_reference, row.brand_name, row.category_name, row.sku, row.gross_units, row.returned_units, row.net_units, row.gross_sales, row.recognized_returns, row.net_sales_before_unallocated_discounts, row.orders, row.sales_contribution_pct]);
    } else if (reportType === "variants") {
      headers = ["Product", "SKU", "Variant", "Color", "Storage", "RAM", "Available stock now", "Gross units", "Returned units", "Net units", "Gross sales USD", "Recognized returns USD", "Net sales before unallocated discounts USD", "Orders", "Sales contribution percent"];
      rows = report.data.map((row) => [row.product_name, row.sku, row.variant_description, row.color, row.storage, row.ram, row.current_available_stock, row.gross_units, row.returned_units, row.net_units, row.gross_sales, row.recognized_returns, row.net_sales_before_unallocated_discounts, row.orders, row.sales_contribution_pct]);
    } else if (reportType === "brands") {
      headers = ["Brand", "Products represented", "Gross units", "Returned units", "Net units", "Gross sales USD", "Recognized returns USD", "Net sales before unallocated discounts USD", "Orders", "Sales contribution percent"];
      rows = report.data.map((row) => [row.label, row.product_count, row.gross_units, row.returned_units, row.net_units, row.gross_sales, row.recognized_returns, row.net_sales_before_unallocated_discounts, row.orders, row.sales_contribution_pct]);
    } else {
      headers = ["Category", "Parent category", "Products represented", "Gross units", "Returned units", "Net units", "Gross sales USD", "Recognized returns USD", "Net sales before unallocated discounts USD", "Orders", "Sales contribution percent"];
      rows = report.data.map((row) => [row.label, row.parent_category, row.product_count, row.gross_units, row.returned_units, row.net_units, row.gross_sales, row.recognized_returns, row.net_sales_before_unallocated_discounts, row.orders, row.sales_contribution_pct]);
    }
  } else if (reportType === "slow-products") {
    report = await repository.slowProducts(range, filters, options);
    headers = ["Product", "Reference", "Brand", "Category", "Units sold", "Gross sales USD", "Available stock", "Days listed", "Classification"];
    rows = report.data.map((row) => [row.name, row.product_reference, row.brand_name, row.category_name, row.gross_units, row.gross_sales, row.available_stock, row.days_since_listed, row.sales_classification]);
  } else if (reportType === "discounts") {
    report = await repository.discounts(range, filters, options);
    headers = ["Order", "Products", "SKUs", "Discount source", "Discount type", "Order discount USD", "Subtotal USD", "Order status", "Order date"];
    rows = report.data.map((row) => [row.order_number, row.product_names, row.skus, row.discount_source, row.discount_type, row.discount_amount, row.subtotal, row.order_status, row.created_at]);
  } else if (reportType === "transactions") {
    report = await repository.transactions(range, filters, options);
    headers = ["Order", "Order item reference", "Customer reference", "Product", "Variant", "SKU", "Quantity", "Historical unit price USD", "Historical line total USD", "Returned quantity", "Recognized return USD", "Net sales before unattributed order discount USD", "Order discount USD", "Sales date"];
    rows = report.data.map((row) => [row.order_number, row.order_item_id, row.customer_reference, row.product_name, row.variant_description, row.sku, row.quantity, row.unit_price, row.line_total, row.returned_units, row.recognized_return_amount, row.net_sales_before_unallocated_discounts, row.unallocated_order_discount, row.sales_recognition_date]);
  } else {
    const error = new Error("Unsupported sales report export"); error.statusCode = 422; throw error;
  }
  if (report.pagination.totalItems > 10000) {
    const error = new Error("This export exceeds 10,000 rows. Narrow the date range or filters."); error.statusCode = 422; throw error;
  }
  const content = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  await pool.query("INSERT INTO admin_audit_logs(actor_user_id,action,details) VALUES($1,'SALES_REPORT_EXPORTED',$2::jsonb)", [actorId, JSON.stringify({ format: "CSV", report: reportType, rows: rows.length, from: range.from || null, to: range.to || null, filters })]);
  return { filename: `phonehub-${reportType}-report.csv`, mimeType: "text/csv;charset=utf-8", content: "\uFEFF" + content, rowCount: rows.length };
}
module.exports = { salesOverview, salesPerformance, salesTrend, salesBreakdown, salesDiscounts, salesTransactions, ordersOverview, orderTrend, orderBreakdown, orderCancellations, cancellationSummary, slowProducts, exportSalesReport };
