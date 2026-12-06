import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ExternalLink, FileText, RefreshCw } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import StatusPill from "../components/StatusPill";
import { api } from "../api/client";
import { formatDateTime, money } from "../lib/format";

const emptyStats = { total: 0, pending: 0, confirmed: 0, processing: 0, packed: 0, shipped: 0, delivered: 0, completed: 0, cancelled: 0 };
const defaults = { search: "", lifecycleStatus: "", fulfillmentStatus: "", paymentStatus: "", paymentMethod: "", createdFrom: "", createdTo: "", sort: "newest", page: "1", limit: "25" };
const filterKeys = Object.keys(defaults);

function initialFilters(params) {
  return Object.fromEntries(filterKeys.map((key) => [key, params.get(key) || defaults[key]]));
}

export default function AdminOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => initialFilters(searchParams));
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, totalItems: 0, totalPages: 1 });
  const [stats, setStats] = useState(emptyStats);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== ""));
      const [orders, summary] = await Promise.all([api.getAdminOrders(`?${params}`), api.getAdminOrderStats()]);
      setRows(orders.data || []);
      setPagination(orders.pagination || { page: Number(query.page), limit: Number(query.limit), totalItems: 0, totalPages: 1 });
      setStats(summary.data?.stats || emptyStats);
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => { load(); }, query.search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, query.search, refresh]);

  function updateQuery(changes) {
    const next = { ...query, ...changes };
    setQuery(next);
    const params = new URLSearchParams(Object.entries(next).filter(([key, value]) => key !== "search" && value !== "" && value !== defaults[key]));
    if (next.search.trim()) params.set("search", next.search.trim());
    setSearchParams(params, { replace: true });
  }

  const statusCards = [
    ["All orders", "total", ""], ["Pending", "pending", "PENDING"], ["Confirmed", "confirmed", "CONFIRMED"],
    ["Processing", "processing", "PROCESSING"], ["Packed", "packed", "PACKED"], ["Shipped", "shipped", "SHIPPED"],
    ["Delivered", "delivered", "DELIVERED"], ["Completed", "completed", "COMPLETED"], ["Cancelled", "cancelled", "CANCELLED"],
  ];
  const columns = [
    { key: "orderNumber", header: "Order", render: (row) => <span><Link to={`/admin/orders/${row.id}`}><strong>{row.orderNumber}</strong></Link><small className="admin-cell-subtitle">{formatDateTime(row.createdAt)}</small></span> },
    { key: "customerName", header: "Customer", render: (row) => <span>{row.customerName || "Customer"}<small className="admin-cell-subtitle">{row.customerEmail || row.customerPhone || "—"}</small></span> },
    { key: "totalQuantity", header: "Items / qty", render: (row) => <span>{row.itemCount} lines<small className="admin-cell-subtitle">{row.totalQuantity} units</small></span> },
    { key: "totalAmount", header: "Amount", render: (row) => money(row.totalAmount) },
    { key: "paymentMethod", header: "Payment", render: (row) => <span>{(row.paymentMethod || "—").replaceAll("_", " ")}<small className="admin-cell-subtitle"><StatusPill status={row.paymentStatus}/></small></span> },
    { key: "fulfillmentStatus", header: "Fulfillment", render: (row) => <StatusPill status={row.fulfillmentStatus}/> },
    { key: "orderLifecycleStatus", header: "Order", render: (row) => <StatusPill status={row.orderLifecycleStatus}/> },
    { key: "actions", header: "Actions", render: (row) => <span className="admin-row-actions"><Link className="admin-icon-action" to={`/admin/orders/${row.id}`} title="View order" aria-label={`View ${row.orderNumber}`}><ExternalLink size={16}/></Link><Link className="admin-icon-action" to={`/admin/orders/${row.id}/invoice`} title="Invoice" aria-label={`Invoice ${row.orderNumber}`}><FileText size={16}/></Link></span> },
  ];

  return <AdminManagementLayout title="Orders" actions={<button className="admin-icon-action" type="button" onClick={() => setRefresh((value) => value + 1)} aria-label="Refresh orders"><RefreshCw size={16}/></button>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}
    <div className="admin-stat-grid admin-order-stat-grid">{statusCards.map(([label, field, status]) => <button key={field} type="button" className={`admin-panel admin-ops-stat admin-order-stat ${query.lifecycleStatus === status || query.fulfillmentStatus === status ? "is-selected" : ""}`} onClick={() => updateQuery({ lifecycleStatus: ["PACKED", "SHIPPED", "DELIVERED"].includes(status) ? "" : status, fulfillmentStatus: ["PACKED", "SHIPPED", "DELIVERED"].includes(status) ? status : "", page: "1" })}><small>{label}</small><strong>{loading ? "—" : stats[field]}</strong></button>)}</div>
    <section className="admin-panel">
      <header className="admin-panel-header"><div><h2>Order management</h2><p>Manage order decisions, payments and fulfillment through validated business actions.</p></div></header>
      <div className="admin-filter-panel admin-ops-filters">
        <label className="admin-search-field">Search order or customer<input placeholder="Order number, name, email or phone" value={query.search} onChange={(event) => updateQuery({ search: event.target.value, page: "1" })}/></label>
        <label>Order lifecycle<select value={query.lifecycleStatus} onChange={(event) => updateQuery({ lifecycleStatus: event.target.value, page: "1" })}><option value="">All order states</option>{["PENDING", "CONFIRMED", "PROCESSING", "COMPLETED", "CANCELLED", "REFUNDED"].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label>Fulfillment<select value={query.fulfillmentStatus} onChange={(event) => updateQuery({ fulfillmentStatus: event.target.value, page: "1" })}><option value="">All fulfillment states</option>{["UNFULFILLED", "PREPARING", "PACKED", "SHIPPED", "DELIVERED", "DELIVERY_FAILED", "RETURN_TO_WAREHOUSE_PENDING", "RETURNED_TO_WAREHOUSE"].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label>Payment status<select value={query.paymentStatus} onChange={(event) => updateQuery({ paymentStatus: event.target.value, page: "1" })}><option value="">All payment states</option>{["PENDING", "PAID", "FAILED", "CANCELLED", "REFUNDED"].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label>Payment method<select value={query.paymentMethod} onChange={(event) => updateQuery({ paymentMethod: event.target.value, page: "1" })}><option value="">All methods</option>{["CASH_ON_DELIVERY", "MOCK_CARD", "MOCK_QR"].map((method) => <option key={method}>{method}</option>)}</select></label>
        <label>Received from<input type="date" value={query.createdFrom} onChange={(event) => updateQuery({ createdFrom: event.target.value, page: "1" })}/></label>
        <label>Received to<input type="date" value={query.createdTo} onChange={(event) => updateQuery({ createdTo: event.target.value, page: "1" })}/></label>
        <label>Sort by<select value={query.sort} onChange={(event) => updateQuery({ sort: event.target.value, page: "1" })}><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="total_desc">Highest amount</option><option value="total_asc">Lowest amount</option></select></label>
        <label>Rows<select value={query.limit} onChange={(event) => updateQuery({ limit: event.target.value, page: "1" })}>{[10, 25, 50, 100].map((size) => <option key={size}>{size}</option>)}</select></label>
        <button type="button" className="button button-secondary" onClick={() => updateQuery(defaults)}>Reset filters</button>
      </div>
      <DataTable columns={columns} rows={rows} loading={loading} emptyMessage="No orders match these filters." pagination={pagination} onPageChange={(page) => updateQuery({ page: String(page) })}/>
    </section>
  </AdminManagementLayout>;
}
