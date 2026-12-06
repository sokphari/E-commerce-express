import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import { api } from "../api/client";
import { formatDateTime } from "../lib/format";

export default function AdminInventoryMovementsPage() {
  const [searchParams] = useSearchParams(); const [rows, setRows] = useState([]); const [pagination, setPagination] = useState({ page: 1, limit: 25, totalItems: 0, totalPages: 1 }); const [filters, setFilters] = useState({ search: "", type: "", createdFrom: "", createdTo: "", limit: "25", page: 1 }); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [refresh, setRefresh] = useState(0);
  const variantId = searchParams.get("variant");
  const load = useCallback(async () => { setLoading(true); setError(""); try { const params = new URLSearchParams(Object.entries({ ...filters, ...(variantId ? { productVariantId: variantId } : {}) }).filter(([, v]) => v !== "")); const result = await api.getAdminInventoryMovements(`?${params}`); setRows(result.data || []); setPagination(result.pagination || { page: filters.page, limit: Number(filters.limit), totalItems: 0, totalPages: 1 }); } catch (e) { setError(e.message); } finally { setLoading(false); } }, [filters, variantId]);
  useEffect(() => { load(); }, [load, refresh]);
  const columns = [
    { key: "createdAt", header: "Date", render: (r) => formatDateTime(r.createdAt) },
    { key: "product", header: "Product / SKU", render: (r) => <span>{r.product?.name || "—"}<small className="admin-cell-subtitle">{r.variant?.sku || "—"}</small></span> },
    { key: "type", header: "Movement" },
    { key: "quantity", header: "Change", render: (r) => <strong className={/OUT|SALE|DAMAGED/.test(r.type) ? "admin-stock-negative" : "admin-stock-positive"}>{/OUT|SALE|DAMAGED/.test(r.type) ? "−" : "+"}{r.quantity}</strong> },
    { key: "quantityBefore", header: "Before", render: (r) => r.quantityBefore ?? "—" },
    { key: "quantityAfter", header: "After", render: (r) => r.quantityAfter ?? "—" },
    { key: "note", header: "Reason / reference", render: (r) => <span>{r.note || "—"}<small className="admin-cell-subtitle">{r.externalReference || r.referenceType || ""}</small></span> },
    { key: "createdByName", header: "Recorded by", render: (r) => r.createdByName || "System" },
  ];
  return <AdminManagementLayout title="Inventory movements" actions={<button className="admin-icon-action" onClick={() => setRefresh((v) => v + 1)} aria-label="Refresh movements"><RefreshCw size={16}/></button>}>
    {error ? <Notice tone="error">{error}</Notice> : null}
    <section className="admin-panel"><header className="admin-panel-header"><div><h2>Movement history</h2><p>Stock-in, sales, returns, damage and manual corrections. Every manual entry is attributed and referenced.</p></div></header>
      <div className="admin-filter-panel admin-ops-filters"><label className="admin-search-field">Search product, SKU or reference<input placeholder="Search movements…" value={filters.search} onChange={(e) => setFilters((q) => ({ ...q, search: e.target.value, page: 1 }))}/></label><label>Movement type<select value={filters.type} onChange={(e) => setFilters((q) => ({ ...q, type: e.target.value, page: 1 }))}><option value="">All types</option>{["STOCK_IN","STOCK_OUT","ADJUSTMENT","DAMAGED","RETURN","SALE","ORDER_CANCEL"].map((t) => <option key={t}>{t}</option>)}</select></label><label>From<input type="date" value={filters.createdFrom} onChange={(e) => setFilters((q) => ({ ...q, createdFrom: e.target.value, page: 1 }))}/></label><label>To<input type="date" value={filters.createdTo} onChange={(e) => setFilters((q) => ({ ...q, createdTo: e.target.value, page: 1 }))}/></label><label>Rows<select value={filters.limit} onChange={(e) => setFilters((q) => ({ ...q, limit: e.target.value, page: 1 }))}>{[10,25,50,100].map((n) => <option key={n}>{n}</option>)}</select></label><button type="button" className="button button-secondary" onClick={() => setFilters({ search: "", type: "", createdFrom: "", createdTo: "", limit: "25", page: 1 })}>Reset filters</button></div>
      <DataTable columns={columns} rows={rows} loading={loading} emptyMessage="No stock movements match these filters." pagination={pagination} onPageChange={(page) => setFilters((q) => ({ ...q, page }))}/>
    </section>
  </AdminManagementLayout>;
}
