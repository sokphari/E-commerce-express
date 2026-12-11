import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, RefreshCw } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import { api, downloadAdminSalesReport } from "../api/client";
import { money } from "../lib/format";

const nav = {
  sales: [
    ["overview", "Overview", "/admin/reports/sales"],
    ["products", "Products", "/admin/reports/sales/products"],
    ["variants", "Variants", "/admin/reports/sales/variants"],
    ["brands", "Brands", "/admin/reports/sales/brands"],
    ["categories", "Categories", "/admin/reports/sales/categories"],
    ["discounts", "Discounts", "/admin/reports/sales/discounts"],
    ["transactions", "Transactions", "/admin/reports/sales/transactions"],
    ["slow-products", "Slow selling", "/admin/reports/sales/slow-products"],
  ],
  orders: [
    ["overview", "Overview", "/admin/reports/orders"],
    ["cancellations", "Cancellations", "/admin/reports/orders/cancellations"],
  ],
};
const titles = {
  overview: "Sales overview", products: "Product sales", variants: "Variant sales",
  brands: "Brand sales", categories: "Category sales", discounts: "Discount reports",
  transactions: "Sales transactions", "slow-products": "Slow-selling products", cancellations: "Order cancellations",
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const defaultStart = () => {
  const date = new Date(Date.now() - 29 * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
};
const params = (filters, extras = {}) => {
  const query = new URLSearchParams();
  Object.entries({ ...filters, ...extras }).forEach(([key, value]) => { if (value !== "" && value != null) query.set(key, value); });
  return query.toString() ? `?${query}` : "";
};
const percent = (value) => value == null ? "—" : `${Number(value).toFixed(2)}%`;
function Stat({ label, value, detail }) {
  return <article className="admin-panel"><small>{label}</small><strong className="admin-report-large-value">{value ?? "—"}</strong>{detail && <p className="admin-inline-note">{detail}</p>}</article>;
}
function moneyValue(value) { return value == null ? "—" : money(value); }

export default function SalesOrderReportsPage({ mode = "sales", report = "overview" }) {
  const isOrders = mode === "orders";
  const title = isOrders ? (report === "cancellations" ? titles.cancellations : "Order analytics") : (titles[report] || titles.overview);
  const [filters, setFilters] = useState({ from: defaultStart(), to: today(), search: "", page: 1, pageSize: 25, groupBy: "day" });
  const [data, setData] = useState(null);
  const [trend, setTrend] = useState([]);
  const [breakdowns, setBreakdowns] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const query = useMemo(() => params(filters), [filters]);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      if (isOrders) {
        if (report === "cancellations") {
          const [rows, totals] = await Promise.all([
            api.getAdminOrderReport("cancellations", query),
            api.getAdminOrderReport("cancellations/summary", params({ from: filters.from, to: filters.to })),
          ]);
          setData(rows.data); setSummary(totals.data);
        } else {
          const [totals, trends, split] = await Promise.all([
            api.getAdminOrderReport("summary", params({ from: filters.from, to: filters.to })),
            api.getAdminOrderReport("trends", params({ from: filters.from, to: filters.to, groupBy: filters.groupBy })),
            api.getAdminOrderReport("breakdowns", params({ from: filters.from, to: filters.to })),
          ]);
          setSummary(totals.data); setTrend(trends.data); setBreakdowns(split.data);
        }
      } else if (report === "overview") {
        const [totals, trends, split, products] = await Promise.all([
          api.getAdminSalesReport("summary", params({ from: filters.from, to: filters.to })),
          api.getAdminSalesReport("trends", params({ from: filters.from, to: filters.to, groupBy: filters.groupBy })),
          api.getAdminSalesReport("breakdowns", params({ from: filters.from, to: filters.to })),
          api.getAdminSalesReport("products", params({ from: filters.from, to: filters.to, page: 1, pageSize: 8, sort: "net_sales" })),
        ]);
        setSummary(totals.data); setTrend(trends.data); setBreakdowns(split.data); setData(products.data);
      } else {
        const endpoint = { products: "products", "slow-products": "slow-products", variants: "variants", brands: "brands", categories: "categories", discounts: "discounts", transactions: "transactions" }[report];
        const result = await api.getAdminSalesReport(endpoint, query);
        setData(result.data);
      }
    } catch (loadError) { setError(loadError.message || "Unable to load report data."); setData(null); setSummary(null); }
    finally { setLoading(false); }
  }, [filters.from, filters.to, filters.groupBy, isOrders, query, report]);
  useEffect(() => { load(); }, [load]);

  const update = (key, value) => setFilters((current) => ({ ...current, [key]: value, ...(key === "page" ? {} : { page: 1 }) }));
  const downloadCsv = async () => {
    try {
      const exportKind = report === "overview" ? "transactions" : report;
      const url = URL.createObjectURL(await downloadAdminSalesReport(params(filters, { report: exportKind })));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `phonehub-${exportKind}-report.csv`; anchor.click(); URL.revokeObjectURL(url);
    } catch (downloadError) { setError(downloadError.message); }
  };
  const actions = <><button className="button button-secondary" type="button" onClick={load}><RefreshCw size={15}/> Refresh</button>{!isOrders && <button className="button button-primary" type="button" onClick={downloadCsv}><Download size={15}/> Export {report === "overview" ? "transactions" : report} CSV</button>}</>;
  const trendMax = Math.max(1, ...trend.map((row) => Number(isOrders ? row.total_orders : row.gross_sales) || 0));
  const trendPoints = trend.map((row, index) => {
    const value = Number(isOrders ? row.total_orders : row.net_merchandise_sales) || 0;
    const x = trend.length < 2 ? 50 : index / (trend.length - 1) * 100;
    return `${x},${100 - value / trendMax * 90}`;
  }).join(" ");
  const productColumns = [
    { key: "image_url", header: "Image", render: (row) => row.image_url ? <img className="admin-report-product-image" src={row.image_url} alt="" loading="lazy"/> : "—" },
    { key: "product_name", header: "Product" },
    { key: "product_reference", header: "Reference", render: (row) => row.product_reference || "Historical product unavailable" },
    { key: "brand_name", header: "Brand", render: (row) => row.brand_name || "Unavailable" },
    { key: "category_name", header: "Category", render: (row) => row.category_name || "Unavailable" },
    { key: "gross_units", header: "Gross units" },
    { key: "returned_units", header: "Returned" },
    { key: "net_units", header: "Net units" },
    { key: "gross_sales", header: "Gross sales", render: (row) => moneyValue(row.gross_sales) },
    { key: "recognized_returns", header: "Returns", render: (row) => moneyValue(row.recognized_returns) },
    { key: "net_sales_before_unallocated_discounts", header: "Net before unallocated discount", render: (row) => moneyValue(row.net_sales_before_unallocated_discounts) },
    { key: "sales_contribution_pct", header: "Contribution", render: (row) => percent(row.sales_contribution_pct) },
  ];
  const dimensionColumns = report === "slow-products" ? [{ key: "name", header: "Product" }, { key: "product_reference", header: "Reference" }, { key: "brand_name", header: "Brand" }, { key: "category_name", header: "Category" }, { key: "gross_units", header: "Units sold" }, { key: "gross_sales", header: "Gross sales", render: (row) => moneyValue(row.gross_sales) }, { key: "available_stock", header: "Available stock" }, { key: "days_since_listed", header: "Days listed" }, { key: "sales_classification", header: "Classification" }] : report === "variants"
    ? [{ key: "product_name", header: "Product" }, { key: "sku", header: "SKU" }, { key: "variant_description", header: "Variant" }, { key: "color", header: "Color", render: (row) => row.color || "—" }, { key: "storage", header: "Storage", render: (row) => row.storage || "—" }, { key: "ram", header: "RAM", render: (row) => row.ram || "—" }, { key: "gross_units", header: "Gross units" }, { key: "returned_units", header: "Returned" }, { key: "net_units", header: "Net units" }, { key: "current_available_stock", header: "Available stock now" }, { key: "net_sales_before_unallocated_discounts", header: "Sales before unallocated discount", render: (row) => moneyValue(row.net_sales_before_unallocated_discounts) }]
    : report === "brands" || report === "categories"
      ? [{ key: "label", header: report === "brands" ? "Brand" : "Category" }, ...(report === "categories" ? [{ key: "parent_category", header: "Parent", render: (row) => row.parent_category || "—" }] : []), { key: "product_count", header: "Products represented" }, { key: "gross_units", header: "Gross units" }, { key: "returned_units", header: "Returned units" }, { key: "net_units", header: "Net units" }, { key: "gross_sales", header: "Gross sales", render: (row) => moneyValue(row.gross_sales) }, { key: "recognized_returns", header: "Returns", render: (row) => moneyValue(row.recognized_returns) }, { key: "net_sales_before_unallocated_discounts", header: "Net before unallocated discount", render: (row) => moneyValue(row.net_sales_before_unallocated_discounts) }, { key: "sales_contribution_pct", header: "Contribution", render: (row) => percent(row.sales_contribution_pct) }]
      : productColumns;
  const discountColumns = [{ key: "order_number", header: "Order" }, { key: "product_names", header: "Products" }, { key: "skus", header: "SKUs" }, { key: "discount_source", header: "Source" }, { key: "discount_type", header: "Type" }, { key: "discount_amount", header: "Order discount", render: (row) => moneyValue(row.discount_amount) }, { key: "subtotal", header: "Subtotal", render: (row) => moneyValue(row.subtotal) }, { key: "order_status", header: "Status" }, { key: "created_at", header: "Order date", render: (row) => new Date(row.created_at).toLocaleDateString() }];
  const transactionColumns = [{ key: "order_number", header: "Order" }, { key: "product_name", header: "Product snapshot" }, { key: "sku", header: "SKU snapshot" }, { key: "variant_description", header: "Variant snapshot" }, { key: "quantity", header: "Qty" }, { key: "unit_price", header: "Historical unit price", render: (row) => moneyValue(row.unit_price) }, { key: "line_total", header: "Line total", render: (row) => moneyValue(row.line_total) }, { key: "returned_units", header: "Returned qty" }, { key: "recognized_return_amount", header: "Recognized return", render: (row) => moneyValue(row.recognized_return_amount) }, { key: "unallocated_order_discount", header: "Unallocated order discount", render: (row) => moneyValue(row.unallocated_order_discount) }, { key: "sales_recognition_date", header: "Sales date", render: (row) => new Date(row.sales_recognition_date).toLocaleDateString() }];
  const cancellationColumns = [{ key: "order_number", header: "Order" }, { key: "cancellation_reason", header: "Reason", render: (row) => row.cancellation_reason || "Not recorded" }, { key: "total_amount", header: "Order value", render: (row) => moneyValue(row.total_amount) }, { key: "payment_methods", header: "Payment method" }, { key: "payment_status_at_cancellation", header: "Payment status at cancellation", render: (row) => row.payment_status_at_cancellation || "Historical audit unavailable" }, { key: "fulfillment_status_at_cancellation", header: "Fulfillment at cancellation" }, { key: "cancelled_by_name", header: "Cancelled by", render: (row) => row.cancelled_by_name || "System / unavailable" }, { key: "ordered_at", header: "Created", render: (row) => new Date(row.ordered_at).toLocaleString() }, { key: "cancelled_at", header: "Cancelled", render: (row) => new Date(row.cancelled_at).toLocaleString() }, { key: "hours_to_cancellation", header: "Hours to cancel" }];

  return <AdminManagementLayout title={title} actions={actions}>
    <nav className="admin-report-tabs" aria-label={isOrders ? "Order reports" : "Sales reports"}>{nav[mode].map(([key, label, href]) => <Link key={key} className={report === key ? "active" : ""} to={href}>{label}</Link>)}</nav>
    <div className="admin-filter-panel admin-ops-filters">
      <label>From<input type="date" value={filters.from} max={filters.to} onChange={(event) => update("from", event.target.value)}/></label>
      <label>To<input type="date" value={filters.to} min={filters.from} max={today()} onChange={(event) => update("to", event.target.value)}/></label>
      {report === "overview" && <label>Group by<select value={filters.groupBy} onChange={(event) => update("groupBy", event.target.value)}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option></select></label>}
      {report !== "overview" && report !== "cancellations" && <label>Search<input type="search" placeholder="Product, SKU or reference" value={filters.search} onChange={(event) => update("search", event.target.value)}/></label>}
      {["products", "slow-products", "variants", "brands", "categories"].includes(report) && <label>Brand ID<input value={filters.brandId || ""} placeholder="Optional brand UUID" onChange={(event) => update("brandId", event.target.value)}/></label>}
      {["products", "variants", "categories"].includes(report) && <label>Category ID<input value={filters.categoryId || ""} placeholder="Optional category UUID" onChange={(event) => update("categoryId", event.target.value)}/></label>}
      <label>Rows<select value={filters.pageSize} onChange={(event) => update("pageSize", Number(event.target.value))}><option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="100">100</option></select></label>
      <button className="button button-secondary" type="button" onClick={() => setFilters({ from: defaultStart(), to: today(), search: "", page: 1, pageSize: 25, groupBy: "day" })}>Reset</button>
    </div>
    {error && <Notice tone="danger">{error}</Notice>}
    {loading && <div className="admin-panel" role="status">Loading report data…</div>}
    {!loading && !error && <>
      {isOrders && report === "overview" && summary && <div className="admin-stat-grid">{[["Total orders", summary.total_orders], ["Completed", summary.completed_orders], ["Cancelled", summary.cancelled_orders], ["Completion rate", percent(summary.completion_rate)], ["Cancellation rate", percent(summary.cancellation_rate)], ["Average order value", moneyValue(summary.average_order_value)], ["Avg order-to-delivery hours", summary.avg_hours_to_delivery ?? "—"]].map(([label, value]) => <Stat key={label} label={label} value={value}/>)}</div>}
      {report === "cancellations" && summary && <><div className="admin-stat-grid">{[["Cancelled orders", summary.cancelled_orders], ["Cancellation rate", percent(summary.cancellation_rate)], ["Cancelled order value", moneyValue(summary.cancelled_order_value), "Order value is not automatically a financial loss"], ["Average time before cancellation", summary.avg_hours_before_cancellation == null ? "—" : `${summary.avg_hours_before_cancellation} hours`]].map(([label, value, detail]) => <Stat key={label} label={label} value={value} detail={detail}/>)}</div><section className="admin-panel"><h2>Cancellation reasons</h2><DataTable rows={summary.reasons || []} columns={[{ key: "reason", header: "Reason" }, { key: "cancellations", header: "Orders" }, { key: "cancelled_order_value", header: "Order value", render: (row) => moneyValue(row.cancelled_order_value) }]}/><h2>Cancellation rate by payment method</h2><DataTable rows={summary.paymentMethods || []} columns={[{ key: "payment_methods", header: "Payment method" }, { key: "orders", header: "Orders" }, { key: "cancelled_orders", header: "Cancelled" }, { key: "cancellation_rate", header: "Rate", render: (row) => percent(row.cancellation_rate) }]}/></section><DataTable rows={data?.data || []} columns={cancellationColumns} loading={false} pagination={data?.pagination} onPageChange={(page) => update("page", page)}/></>}
      {isOrders && report === "overview" && <section className="admin-panel"><h2>Order creation cohort trends</h2><p className="admin-inline-note">Counts reflect the current status of the same orders created in each bucket, not historical status snapshots.</p><DataTable rows={trend} emptyMessage="No order activity in this period." columns={[{ key: "bucket", header: "Date" }, { key: "total_orders", header: "Total" }, { key: "completed_orders", header: "Completed" }, { key: "cancelled_orders", header: "Cancelled" }, { key: "open_orders", header: "Open" }]}/><h2>Orders by payment method</h2><DataTable rows={breakdowns?.paymentMethods || []} columns={[{ key: "payment_method", header: "Payment method" }, { key: "orders", header: "Orders" }, { key: "delivered_orders", header: "Delivered" }]}/><h2>Orders by delivery method</h2><DataTable rows={breakdowns?.deliveryMethods || []} columns={[{ key: "delivery_method", header: "Delivery method" }, { key: "orders", header: "Orders" }, { key: "delivered_orders", header: "Delivered" }]}/><Link to="/admin/reports/orders/cancellations">View cancellation analysis →</Link></section>}
      {!isOrders && report === "overview" && summary && <><div className="admin-stat-grid">{[["Gross merchandise sales", moneyValue(summary.gross_merchandise_sales)], ["Order discounts", moneyValue(summary.discounts), "Order-level; no historical item allocation"], ["Recognized returns", moneyValue(summary.recognized_returns)], ["Net merchandise sales", moneyValue(summary.net_merchandise_sales)], ["Completed sales orders", summary.completed_orders], ["Gross / net units", `${summary.gross_units} / ${summary.net_units_sold}`], ["Average order value", moneyValue(summary.average_order_value)], ["Sales growth", percent(summary.comparison?.netMerchandiseSales?.percentageChange), summary.comparison ? `Previous period: ${moneyValue(summary.comparison.netMerchandiseSales.previous)}` : "Select a bounded date range to compare"]].map(([label, value, detail]) => <Stat key={label} label={label} value={value} detail={detail}/>)}</div><section className="admin-panel"><h2>Merchandise sales trend · USD</h2><p className="admin-inline-note">Line values use delivered order item snapshots. Replacement fulfillment orders are excluded. Returns are recognized when a successful linked refund has been processed after receipt and completion.</p>{trend.length ? <div className="admin-report-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Net merchandise sales by period"><polyline points={trendPoints} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/></svg><div className="admin-report-chart-labels">{trend.map((row) => <span key={row.bucket}>{String(row.bucket).slice(5)}</span>)}</div></div> : <p>No sales in the selected period.</p>}<DataTable rows={trend} columns={[{ key: "bucket", header: "Period" }, { key: "gross_sales", header: "Gross", render: (row) => moneyValue(row.gross_sales) }, { key: "discounts", header: "Discounts", render: (row) => moneyValue(row.discounts) }, { key: "recognized_returns", header: "Returns", render: (row) => moneyValue(row.recognized_returns) }, { key: "net_merchandise_sales", header: "Net", render: (row) => moneyValue(row.net_merchandise_sales) }, { key: "orders", header: "Orders" }, { key: "gross_units", header: "Units" }]}/></section><section className="admin-panel"><h2>Best-selling products</h2><DataTable rows={data?.data || []} columns={productColumns} emptyMessage="No completed sales for this period."/></section>{breakdowns && <section className="admin-panel"><h2>Sales by weekday</h2><DataTable rows={breakdowns.weekdays} columns={[{ key: "weekday_name", header: "Weekday" }, { key: "units", header: "Units" }, { key: "gross_sales", header: "Gross sales", render: (row) => moneyValue(row.gross_sales) }]}/><h2>Sales by hour · ${breakdowns.timezone}</h2><DataTable rows={breakdowns.hourly} columns={[{ key: "local_hour", header: "Local hour" }, { key: "orders", header: "Orders" }, { key: "gross_sales", header: "Gross sales", render: (row) => moneyValue(row.gross_sales) }]}/></section>}</>}
      {!isOrders && ["products", "slow-products", "variants", "brands", "categories"].includes(report) && <><div className="admin-panel"><label>Sort by<select value={filters.sort || "gross_sales"} onChange={(event) => update("sort", event.target.value)}><option value="gross_sales">Gross sales</option><option value="net_sales">Net sales</option><option value="gross_units">Gross units</option><option value="net_units">Net units</option><option value="contribution">Contribution</option></select></label><label>Direction<select value={filters.direction || "desc"} onChange={(event) => update("direction", event.target.value)}><option value="desc">Descending</option><option value="asc">Ascending</option></select></label></div><DataTable rows={data?.data || []} columns={dimensionColumns} emptyMessage="No completed sales or eligible products match these filters." pagination={data?.pagination} onPageChange={(page) => update("page", page)}/></>}
      {!isOrders && report === "discounts" && <><div className="admin-stat-grid">{[["Discounted orders", data?.summary?.discounted_orders], ["Discount total", moneyValue(data?.summary?.total_discounts)], ["Average order discount", moneyValue(data?.summary?.average_discount)]].map(([label, value]) => <Stat key={label} label={label} value={value}/>)}</div><p className="admin-inline-note">Discounts are stored at order level. Item, brand, category and campaign allocations are not recorded and are intentionally shown as unattributed.</p><DataTable rows={data?.data || []} columns={discountColumns} pagination={data?.pagination} onPageChange={(page) => update("page", page)}/></>}
      {!isOrders && report === "transactions" && <><p className="admin-inline-note">Rows use historical order item price, quantity, SKU and product-name snapshots. Discounts remain at the order level; the report does not allocate them to individual lines.</p><DataTable rows={data?.data || []} columns={transactionColumns} pagination={data?.pagination} onPageChange={(page) => update("page", page)}/></>}
      {!isOrders && report === "transactions" && <Link to="/admin/reports/sales/products">Explore product performance →</Link>}
    </>}
  </AdminManagementLayout>;
}
