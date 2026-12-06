import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, PackagePlus, Pencil, RotateCcw, Search, Trash2 } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import ProductThumb from "../components/ProductThumb";
import StatusPill from "../components/StatusPill";
import { api } from "../api/client";
import { money } from "../lib/format";

export default function AdminProductsPage() {
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, totalItems: 0 });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      setLoading(true); setError("");
      const params = new URLSearchParams({ page: String(page), limit: "12", sort });
      if (search.trim()) params.set("search", search.trim());
      if (status) params.set("status", status);
      try {
        const response = await api.getAdminProducts(`?${params}`);
        if (alive) { setProducts(response.data || []); setPagination(response.pagination || { page, totalPages: 1, totalItems: response.data?.length || 0 }); }
      } catch (requestError) { if (alive) setError(requestError.message || "Products could not be loaded."); }
      finally { if (alive) setLoading(false); }
    }, search ? 250 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [page, search, sort, status, reload]);

  const setFilter = (setter, value) => { setter(value); setPage(1); };
  async function archive(product) {
    if (!window.confirm(`Archive “${product.name}”? This hides it from customers while retaining order history.`)) return;
    try { await api.archiveAdminProduct(product.id); setNotice(`${product.name} archived.`); setReload((value) => value + 1); }
    catch (requestError) { setError(requestError.message); }
  }
  async function activate(product) {
    try { await api.updateAdminProduct(product.id, { status: "ACTIVE" }); setNotice(`${product.name} activated.`); setReload((value) => value + 1); }
    catch (requestError) { setError(requestError.message); }
  }

  const columns = [
    { key: "product", header: "Product", render: (item) => <span className="admin-product-cell"><ProductThumb name={item.name} imageUrl={item.imageUrl} className="admin-product-thumb"/><span><strong>{item.name}</strong><small>{item.brand?.name || "Unbranded"} · {item.category?.name || "Uncategorized"}</small></span></span> },
    { key: "variants", header: "Variants", render: (item) => `${item.activeVariantCount || 0} active` },
    { key: "price", header: "From", render: (item) => money(item.minEffectivePrice ?? item.basePrice) },
    { key: "stock", header: "Stock", render: (item) => Number(item.totalStockQuantity || 0).toLocaleString() },
    { key: "status", header: "Status", render: (item) => <StatusPill status={item.deletedAt ? "ARCHIVED" : item.status}/> },
    { key: "actions", header: "Actions", render: (item) => <div className="admin-row-actions"><Link to={`/admin/products/${item.id}`} title="View" aria-label={`View ${item.name}`}><Eye size={17}/></Link><Link to={`/admin/products/${item.id}/edit`} title="Edit" aria-label={`Edit ${item.name}`}><Pencil size={17}/></Link>{item.deletedAt || item.status !== "ACTIVE" ? <button type="button" onClick={() => activate(item)} title="Activate" aria-label={`Activate ${item.name}`}><RotateCcw size={17}/></button> : <button type="button" className="is-danger" onClick={() => archive(item)} title="Archive" aria-label={`Archive ${item.name}`}><Trash2 size={17}/></button>}</div> },
  ];

  return <AdminManagementLayout title="Products" actions={<Button to="/admin/products/new"><PackagePlus size={17}/> Add product</Button>}>
    {notice ? <Notice tone="success">{notice}</Notice> : null}{error ? <Notice tone="danger">{error}</Notice> : null}
    <section className="admin-filter-panel"><label className="admin-search-field"><span>Search products</span><span className="admin-search-input"><Search size={17}/><input value={search} onChange={(event) => setFilter(setSearch, event.target.value)} placeholder="Name, description, brand…"/></span></label><label><span>Status</span><select value={status} onChange={(event) => setFilter(setStatus, event.target.value)}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="DRAFT">Draft</option><option value="INACTIVE">Inactive</option><option value="OUT_OF_STOCK">Out of stock</option></select></label><label><span>Sort</span><select value={sort} onChange={(event) => setFilter(setSort, event.target.value)}><option value="newest">Newest</option><option value="name_asc">Name A–Z</option><option value="name_desc">Name Z–A</option><option value="price_asc">Price low to high</option><option value="price_desc">Price high to low</option></select></label></section>
    <section className="admin-panel"><header className="admin-panel-header"><div><h2>Catalog</h2><p>{pagination.totalItems} products</p></div><Button variant="secondary" size="sm" onClick={() => setReload((value) => value + 1)}>Refresh</Button></header><DataTable columns={columns} rows={products} loading={loading} emptyMessage={error ? "Could not load products." : "No products match these filters."} pagination={pagination} onPageChange={setPage}/></section>
  </AdminManagementLayout>;
}
