import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import StatusPill from "../components/StatusPill";
import { api } from "../api/client";
import { formatDateTime } from "../lib/format";

export default function AdminInventoryReservationsPage() {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, totalItems: 0, totalPages: 1 });
  const [filters, setFilters] = useState({ search: "", status: "", limit: "25", page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ""));
      const result = await api.getAdminInventoryReservations(`?${query}`);
      setRows(result.data || []); setPagination(result.pagination || { page: filters.page, limit: Number(filters.limit), totalItems: 0, totalPages: 1 });
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [filters, reload]);
  useEffect(() => { load(); }, [load, reload]);
  const columns = [
    { key: "orderNumber", header: "Order", render: (row) => <span><Link to={`/admin/orders/${row.orderId}`}><strong>{row.orderNumber}</strong></Link><small className="admin-cell-subtitle">{row.customerEmail}</small></span> },
    { key: "productName", header: "Product / SKU", render: (row) => <span>{row.productName}<small className="admin-cell-subtitle">{row.sku} · {row.variant}</small></span> },
    { key: "quantity", header: "Units" },
    { key: "status", header: "Reservation", render: (row) => <StatusPill status={row.status}/> },
    { key: "orderStatus", header: "Order status", render: (row) => <StatusPill status={row.orderStatus}/> },
    { key: "createdAt", header: "Reserved", render: (row) => formatDateTime(row.createdAt) },
    { key: "expiresAt", header: "Expires", render: (row) => row.expiresAt ? formatDateTime(row.expiresAt) : "No expiry (COD)" },
    { key: "releasedAt", header: "Completed", render: (row) => row.consumedAt ? `Consumed · ${formatDateTime(row.consumedAt)}` : row.releasedAt ? `${row.status.toLowerCase()} · ${formatDateTime(row.releasedAt)}` : "—" },
  ];
  return <AdminManagementLayout title="Inventory reservations" actions={<button className="admin-icon-action" type="button" onClick={() => setReload((value) => value + 1)} aria-label="Refresh reservations"><RefreshCw size={16}/></button>}>
    {error ? <Notice tone="error">{error}</Notice> : null}
    <section className="admin-panel">
      <header className="admin-panel-header"><div><h2>Order-linked reservations</h2><p>Active rows reduce available stock. Consumed, released and expired records remain in the audit history.</p></div></header>
      <div className="admin-filter-panel admin-ops-filters">
        <label className="admin-search-field">Search order, product or SKU<input value={filters.search} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value, page: 1 }))} placeholder="Order number, email, product, SKU…"/></label>
        <label>Status<select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value, page: 1 }))}><option value="">All reservation states</option><option value="ACTIVE">Active</option><option value="CONSUMED">Consumed</option><option value="RELEASED">Released</option><option value="EXPIRED">Expired</option></select></label>
        <label>Rows<select value={filters.limit} onChange={(event) => setFilters((current) => ({ ...current, limit: event.target.value, page: 1 }))}>{[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
      </div>
      <DataTable columns={columns} rows={rows} loading={loading} emptyMessage="No reservations match these filters." pagination={pagination} onPageChange={(page) => setFilters((current) => ({ ...current, page }))}/>
    </section>
  </AdminManagementLayout>;
}
