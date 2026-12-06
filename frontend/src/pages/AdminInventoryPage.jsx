import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, RefreshCw, SlidersHorizontal, Warehouse } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import ProductThumb from "../components/ProductThumb";
import StatusPill from "../components/StatusPill";
import { api } from "../api/client";
import { formatDateTime } from "../lib/format";

const emptyStats = { totalProducts: 0, totalVariants: 0, totalStockUnits: 0, reservedStockUnits: 0, availableStockUnits: 0, unavailableStockUnits: 0, lowStockVariants: 0, outOfStockVariants: 0 };
export default function AdminInventoryPage() {
  const [rows, setRows] = useState([]); const [stats, setStats] = useState(emptyStats); const [pagination, setPagination] = useState({ page: 1, limit: 25, totalItems: 0, totalPages: 1 });
  const [query, setQuery] = useState({ search: "", stockStatus: "", sort: "newest", limit: "25", page: 1 }); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [refresh, setRefresh] = useState(0);
  const load = useCallback(async () => { setLoading(true); setError(""); try { const params = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== "")); const [list, summary] = await Promise.all([api.getAdminInventory(`?${params}`), api.getAdminInventoryStats()]); setRows(list.data || []); setPagination(list.pagination || { page: query.page, limit: Number(query.limit), totalItems: 0, totalPages: 1 }); setStats(summary.data?.stats || emptyStats); } catch (e) { setError(e.message); } finally { setLoading(false); } }, [query]);
  useEffect(() => { load(); }, [load, refresh]);
  async function setLowStockThreshold(row) { const value = window.prompt(`Low-stock threshold for ${row.sku}`, String(row.lowStockThreshold)); if (value === null) return; const threshold = Number(value); if (!Number.isInteger(threshold) || threshold < 0) { setError("Threshold must be a whole number zero or greater."); return; } try { await api.updateAdminVariant(row.id, { lowStockThreshold: threshold }); setRefresh((n) => n + 1); } catch (e) { setError(e.message); } }
  const columns = [
    { key: "product", header: "Product", render: (r) => <span className="admin-product-cell"><ProductThumb name={r.productName} imageUrl={r.imageUrl}/><span><strong>{r.productName}</strong><small>{r.brandName || "—"} · {r.categoryName || "—"}</small></span></span> },
    { key: "variant", header: "Variant / SKU", render: (r) => <span>{[r.color, r.storage, r.ram].filter(Boolean).join(" · ") || "Standard"}<small className="admin-cell-subtitle">{r.sku}</small></span> },
    { key: "stockQuantity", header: "On hand" },
    { key: "reservedQuantity", header: "Reserved" },
    { key: "availableQuantity", header: "Available" },
    { key: "unavailableQuantity", header: "Unavailable" },
    { key: "lowStockThreshold", header: "Low stock at" },
    { key: "status", header: "Stock status", render: (r) => <StatusPill status={Number(r.availableQuantity) === 0 ? "OUT_OF_STOCK" : Number(r.availableQuantity) <= Number(r.lowStockThreshold) ? "LOW_STOCK" : "IN_STOCK"}/> },
    { key: "updatedAt", header: "Updated", render: (r) => formatDateTime(r.updatedAt) },
    { key: "actions", header: "Actions", render: (r) => <span className="admin-row-actions"><button type="button" onClick={() => setLowStockThreshold(r)} aria-label={`Set low-stock threshold for ${r.sku}`} title="Set low-stock threshold"><SlidersHorizontal size={16}/></button><Link to={`/admin/inventory/adjustments?variant=${r.id}`} aria-label={`Adjust ${r.sku}`} title="Adjust stock"><Warehouse size={16}/></Link><Link to={`/admin/inventory/movements?variant=${r.id}`} aria-label={`View movements for ${r.sku}`} title="Movement history"><ClipboardList size={16}/></Link></span> },
  ];
  const statItems = [["Products", stats.totalProducts], ["Variants", stats.totalVariants], ["On-hand units", stats.totalStockUnits], ["Reserved units", stats.reservedStockUnits], ["Available units", stats.availableStockUnits], ["Unavailable units", stats.unavailableStockUnits], ["Low stock variants", stats.lowStockVariants], ["Out of stock variants", stats.outOfStockVariants]];
  return <AdminManagementLayout title="Inventory" actions={<button className="admin-icon-action" onClick={() => setRefresh((v) => v + 1)} aria-label="Refresh inventory"><RefreshCw size={16}/></button>}>
    {error ? <Notice tone="error">{error}</Notice> : null}
    <div className="admin-stat-grid admin-ops-stats">{statItems.map(([label, value]) => <article className="admin-panel admin-ops-stat" key={label}><small>{label}</small><strong>{loading ? "—" : value}</strong></article>)}</div>
    <section className="admin-panel"><header className="admin-panel-header"><div><h2><Warehouse size={18}/> Stock by variant</h2><p>Available stock is on-hand less active reservations and unavailable units.</p></div><div className="admin-management-actions"><Link className="button button-secondary" to="/admin/inventory/reservations">View reservations</Link><Link className="button" to="/admin/inventory/adjustments">Record stock movement</Link></div></header>
      <div className="admin-filter-panel admin-ops-filters"><label className="admin-search-field">Search product or SKU<input value={query.search} onChange={(e) => setQuery((q) => ({ ...q, search: e.target.value, page: 1 }))} placeholder="Search product, SKU, barcode…"/></label><label>Stock status<select value={query.stockStatus} onChange={(e) => setQuery((q) => ({ ...q, stockStatus: e.target.value, page: 1 }))}><option value="">All stock statuses</option><option value="IN_STOCK">In stock</option><option value="LOW_STOCK">Low stock</option><option value="OUT_OF_STOCK">Out of stock</option></select></label><label>Sort by<select value={query.sort} onChange={(e) => setQuery((q) => ({ ...q, sort: e.target.value, page: 1 }))}><option value="newest">Recently added</option><option value="updated">Recently updated</option><option value="name_asc">Product A–Z</option><option value="name_desc">Product Z–A</option><option value="stock_asc">Lowest stock</option><option value="stock_desc">Highest stock</option></select></label><label>Rows<select value={query.limit} onChange={(e) => setQuery((q) => ({ ...q, limit: e.target.value, page: 1 }))}>{[10,25,50,100].map((n) => <option key={n}>{n}</option>)}</select></label></div>
      <DataTable columns={columns} rows={rows} loading={loading} emptyMessage="No inventory variants match these filters." pagination={pagination} onPageChange={(page) => setQuery((q) => ({ ...q, page }))}/>
    </section>
  </AdminManagementLayout>;
}
