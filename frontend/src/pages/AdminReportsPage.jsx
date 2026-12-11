import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Download, RefreshCw } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import { api } from "../api/client";
import { money } from "../lib/format";

const reports = [
  ["overview", "Business overview", "/admin/reports"],
  ["sales", "Sales", "/admin/reports/sales"],
  ["orders", "Orders", "/admin/reports/orders"],
  ["financial", "Financial", "/admin/reports/financial"],
  ["profit", "Profit & loss", "/admin/reports/profit"],
  ["inventory", "Inventory", "/admin/reports/inventory"],
  ["fulfillment", "Fulfillment", "/admin/reports/fulfillment"],
  ["customers", "Customers", "/admin/reports/customers"],
  ["after-sales", "After-sales", "/admin/reports/after-sales"],
  ["reviews", "Reviews", "/admin/reports/reviews"],
];

function localDate(daysAgo = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Date.now() - daysAgo * 86400000));
  return `${parts.find((part) => part.type === "year").value}-${parts.find((part) => part.type === "month").value}-${parts.find((part) => part.type === "day").value}`;
}
function safeCsv(value) {
  const text = String(value ?? "");
  const protectedText = /^[=+@\-\t\r]/.test(text) ? `'${text}` : text;
  return `"${protectedText.replaceAll('"', '""')}"`;
}
function exportCsv(report) {
  const rows = [["Product", "SKU", "Units sold", "Historical line revenue"], ...(report.topProducts || []).map((row) => [row.product_name, row.sku, row.units_sold, row.revenue])];
  const content = rows.map((row) => row.map(safeCsv).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = "phonehub-sales-report.csv"; anchor.click(); URL.revokeObjectURL(url);
}
function summaryRows(section, report) {
  const map = {
    overview: [["Order value", report.sales.gross_sales, "money"], ["Discounts", report.sales.discounts, "money"], ["Units sold", report.sales.units_sold], ["Completed orders", report.sales.delivered_orders], ["Net customer payments", report.payments.net_collected, "money"], ["Current low stock", report.inventory.low_stock]],
    sales: [["Gross merchandise/order subtotal", report.sales.gross_sales, "money"], ["Discounts", report.sales.discounts, "money"], ["Units sold", report.sales.units_sold], ["Delivered orders", report.sales.delivered_orders], ["Delivered order value", report.sales.delivered_sales, "money"], ["Average delivered order value", report.sales.average_delivered_order_value, "money"]],
    orders: [["All eligible orders", report.sales.orders], ["Delivered", statusCount(report, "DELIVERED")], ["Processing", statusCount(report, "PROCESSING")], ["Pending", statusCount(report, "PENDING")], ["Cancelled", statusCount(report, "CANCELLED")], ["Average delivered order value", report.sales.average_delivered_order_value, "money"]],
    financial: [["Succeeded customer payments · USD", report.payments.paid_amount, "money"], ["Successful refunds · USD", report.payments.refunded_amount, "money"], ["Net customer payments · USD", report.payments.net_collected, "money"], ["Pending payments · USD", report.payments.pending_amount, "money"], ["COD awaiting collection", report.cod.cod_not_collected, "money"], ["COD awaiting settlement", report.cod.cod_pending_settlement, "money"]],
    profit: [["Gross profit", null, "unavailable"], ["Net profit", null, "unavailable"], ["Inventory cost valuation", null, "unavailable"]],
    inventory: [["Products", report.inventory.products], ["Variants", report.inventory.variants], ["On-hand units · current snapshot", report.inventory.units], ["Reserved units · current", report.inventory.reserved_units], ["Unavailable units · current", report.inventory.unavailable_units], ["Available units · current", report.inventory.available_units], ["Low-stock variants", report.inventory.low_stock], ["Out-of-stock variants", report.inventory.out_of_stock]],
    fulfillment: [["Shipments", report.fulfillment.shipments], ["Awaiting dispatch", report.fulfillment.awaiting_dispatch], ["In transit", report.fulfillment.in_transit], ["Delivered", report.fulfillment.delivered], ["Failed shipments", report.fulfillment.failed_shipments], ["Average delivery · hours", report.fulfillment.avg_delivery_hours ?? "—"]],
    customers: [["Registered customers", report.customers.total_customers], ["New registrations in range", report.customers.new_customers], ["Customers with delivered orders in range", report.customers.customers_with_delivered_orders]],
    "after-sales": [["Return requests", report.afterSales.returns], ["Open returns", report.afterSales.open_returns], ["Completed returns", report.afterSales.completed_returns], ["Active warranty claims", report.afterSales.active_warranty_claims], ["Completed warranty claims", report.afterSales.completed_warranty_claims]],
    reviews: [["Reviews in range", report.reviews.total_reviews], ["Published", report.reviews.published], ["Pending moderation", report.reviews.pending_moderation], ["Hidden/rejected/withdrawn", report.reviews.hidden_or_rejected], ["Average published rating", report.reviews.average_published_rating ?? "—"], ["Verified purchase reviews", report.reviews.verified_purchase_reviews]],
  };
  return map[section] || map.overview;
}
function statusCount(report, status) { return report.orderStatuses.find((row) => row.order_status === status)?.orders ?? 0; }

export default function AdminReportsPage() {
  const location = useLocation();
  const section = reports.find(([, , path]) => path === location.pathname)?.[0] || "overview";
  const title = reports.find(([key]) => key === section)?.[1] || "Business overview";
  const [period, setPeriod] = useState("30");
  const [range, setRange] = useState({ from: localDate(29), to: localDate() });
  const [report, setReport] = useState(null); const [metrics, setMetrics] = useState({});
  const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const requestVersion = useRef(0);
  const load = useCallback(async () => {
    const version = ++requestVersion.current; setLoading(true); setError("");
    try {
      const query = new URLSearchParams(range); const result = await api.getAdminReports(`?${query}`);
      if (version === requestVersion.current) { setReport(result.data.report); setMetrics(result.data.metrics || {}); }
    } catch (requestError) { if (version === requestVersion.current) setError(requestError.message); }
    finally { if (version === requestVersion.current) setLoading(false); }
  }, [range]);
  useEffect(() => { load(); return () => { requestVersion.current += 1; }; }, [load]);
  const cards = useMemo(() => report ? summaryRows(section, report) : [], [report, section]);
  const chartPoints = useMemo(() => {
    const rows = report?.daily || []; const max = Math.max(1, ...rows.map((row) => Number(row.sales)));
    return rows.map((row, index) => `${rows.length < 2 ? 50 : index * 100 / (rows.length - 1)},${100 - Number(row.sales) / max * 90}`).join(" ");
  }, [report]);
  function selectPeriod(value) {
    setPeriod(value); if (value === "custom") return;
    const days = Number(value); setRange({ from: localDate(days - 1), to: localDate() });
  }
  const actions = <>{(section === "overview" || section === "sales") && <button className="button button-secondary" disabled={!report || loading} onClick={() => exportCsv(report)}><Download size={16}/> Export CSV</button>}<button className="admin-icon-action" aria-label="Refresh report" onClick={load}><RefreshCw size={16}/></button></>;
  return <AdminManagementLayout title={title} actions={actions}>
    <nav className="admin-report-tabs" aria-label="Reports navigation">{reports.map(([key, label, path]) => <Link className={section === key ? "active" : ""} key={key} to={path}>{label}</Link>)}</nav>
    <div className="admin-filter-panel admin-ops-filters">
      <label>Period<select value={period} onChange={(event) => selectPeriod(event.target.value)}><option value="1">Today</option><option value="2">Yesterday + today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="custom">Custom range</option></select></label>
      <label>From<input type="date" disabled={period !== "custom"} value={range.from} max={range.to} onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))}/></label>
      <label>To<input type="date" disabled={period !== "custom"} value={range.to} min={range.from} max={localDate()} onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))}/></label>
      <button className="button button-secondary" onClick={() => { setPeriod("30"); setRange({ from: localDate(29), to: localDate() }); }}>Reset</button>
    </div>
    {error && <Notice tone="danger">Unable to load report data: {error}</Notice>}
    {loading && <div className="admin-panel" role="status" aria-live="polite">Loading report data…</div>}
    {!loading && !error && report && <>
      <div className="admin-stat-grid admin-ops-stats">{cards.map(([label, value, type]) => <article className="admin-panel admin-ops-stat" key={label}><small>{label}</small><strong>{type === "unavailable" ? "Unavailable" : type === "money" ? money(value) : value ?? "—"}</strong>{type === "unavailable" && <p>Historical product costs and complete expense data are not recorded.</p>}</article>)}</div>
      {(section === "overview" || section === "sales") && <section className="admin-panel"><header><h2>Order value by local date · USD</h2><p>Order total including delivery/tax; cancelled orders excluded. This is not net recognized merchandise sales.</p></header>{report.daily.length ? <div className="admin-report-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Daily order value trend"><polyline points={chartPoints} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/></svg><div className="admin-report-chart-labels">{report.daily.map((row) => <span key={row.day}>{row.day.slice(5)}</span>)}</div></div> : <p>No order activity in this date range.</p>}<p className="admin-inline-note">Reporting timezone: Asia/Phnom_Penh. {metrics.grossProfit?.limitations}</p></section>}
      {(section === "overview" || section === "sales") && <section className="admin-panel"><h2>Best-selling product lines</h2><DataTable rows={report.topProducts} emptyMessage="No product sales in this date range." columns={[{ key: "product_name", header: "Product" }, { key: "sku", header: "SKU" }, { key: "units_sold", header: "Units sold" }, { key: "revenue", header: "Historical line total", render: (row) => money(row.revenue) }]}/></section>}
      {(section === "overview" || section === "orders") && <section className="admin-panel"><h2>Order status distribution</h2><DataTable rows={report.orderStatuses} emptyMessage="No orders in this date range." columns={[{ key: "order_status", header: "Status" }, { key: "orders", header: "Orders" }]}/><p className="admin-inline-note">Statuses are grouped by order creation date, so every row belongs to the same selected order cohort.</p></section>}
      {section === "overview" && <section className="admin-panel"><h2>Needs attention · current snapshot</h2><DataTable rows={[["Orders awaiting confirmation", report.alerts.awaiting_confirmation, "/admin/orders"], ["Payments awaiting verification", report.alerts.payments_awaiting_verification, "/admin/payments/verification"], ["Low-stock variants", report.alerts.low_stock_variants, "/admin/inventory"], ["Out-of-stock variants", report.alerts.out_of_stock_variants, "/admin/inventory"]].map(([label, count, href]) => ({ label, count, href }))} columns={[{ key: "label", header: "Attention item" }, { key: "count", header: "Count" }, { key: "href", header: "Open", render: (row) => <Link to={row.href}>View →</Link> }]}/></section>}
      {(section === "overview" || section === "inventory") && <section className="admin-panel"><h2>Inventory movement history</h2><DataTable rows={report.movements} emptyMessage="No inventory movements in this date range." columns={[{ key: "type", header: "Movement type" }, { key: "movements", header: "Events" }, { key: "quantity", header: "Units moved" }]}/><p className="admin-inline-note">On-hand units are a current snapshot, independent of the selected date range. Historic valuation is unavailable without cost layers.</p></section>}
      {(section === "overview" || section === "financial") && <section className="admin-panel"><h2>Payment activity · USD</h2><DataTable rows={[{ status: "Succeeded", count: report.payments.paid_count, amount: report.payments.paid_amount }, { status: "Pending / verifying", count: report.payments.pending_count, amount: report.payments.pending_amount }, { status: "Failed", count: report.payments.failed_count, amount: report.payments.failed_amount }, { status: "Successful refunds", count: report.payments.refunded_count, amount: report.payments.refunded_amount }]} columns={[{ key: "status", header: "Event status" }, { key: "count", header: "Transactions" }, { key: "amount", header: "Amount", render: (row) => money(row.amount) }]}/><p className="admin-inline-note">COD collection is customer cash; COD settlement is remittance to the store. Settlement is not counted as another customer payment.</p></section>}
      {(section === "overview" || section === "fulfillment") && <section className="admin-panel"><h2>Fulfillment and delivery</h2><p>Delivery duration is calculated only for delivered shipments with both dispatch and delivery timestamps. Failed attempts are not equivalent to failed shipments.</p><p>Average completed delivery time: <strong>{report.fulfillment.avg_delivery_hours == null ? "Unavailable" : `${report.fulfillment.avg_delivery_hours} hours`}</strong></p></section>}
      {section === "profit" && <section className="admin-panel"><h2>Profit reporting unavailable</h2><p>PhoneHub does not yet record historical acquisition cost or complete operating expenses. Gross profit, margin, inventory valuation and net profit cannot be calculated accurately. Add purchase receipt cost layers and expense records before enabling these measures.</p></section>}
      {(section === "overview" || section === "customers") && <section className="admin-panel"><h2>Customer definitions</h2><p>New customers are non-deleted customer accounts created in the selected date range. This is not a purchasing-customer or conversion count.</p></section>}
    </>}
  </AdminManagementLayout>;
}
