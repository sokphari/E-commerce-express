import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Eye, MoreHorizontal, Pencil, Plus, RotateCcw, Search, ToggleLeft, Trash2 } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import ProductThumb from "../components/ProductThumb";
import { api } from "../api/client";
import { formatDateTime } from "../lib/format";

const configs = {
  brand: { label: "Brand", plural: "Brands", get: "getAdminBrands", update: "updateAdminBrand", archive: "archiveAdminBrand", route: "/admin/brands" },
  category: { label: "Category", plural: "Categories", get: "getAdminCategories", update: "updateAdminCategory", archive: "archiveAdminCategory", route: "/admin/categories" },
};

export default function AdminTaxonomyListPage({ kind }) {
  const location = useLocation();
  const config = configs[kind];
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(location.state?.notice || "");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(async () => {
      setLoading(true); setError("");
      const params = new URLSearchParams({ page: String(page), limit: String(limit), sort });
      if (search.trim()) params.set("search", search.trim());
      if (status) params.set("status", status);
      try {
        const response = await api[config.get](`?${params}`);
        if (alive) { setRows(response.data || []); setPagination(response.pagination || { page, limit, total: 0, totalPages: 1 }); }
      } catch (requestError) {
        if (alive) { setRows([]); setError(requestError.message || `${config.plural} could not be loaded.`); }
      } finally { if (alive) setLoading(false); }
    }, search.trim() ? 250 : 0);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [config, page, limit, search, sort, status, reload]);

  function changeFilter(setter, value) { setter(value); setPage(1); }
  async function setStatusFor(row, nextStatus) {
    const verb = nextStatus === "ACTIVE" ? "activate" : "deactivate";
    if (!window.confirm(`${verb[0].toUpperCase()}${verb.slice(1)} ${row.name}?`)) return;
    try { await api[config.update](row.id, { status: nextStatus }); setNotice(`${row.name} ${nextStatus === "ACTIVE" ? "activated" : "deactivated"}.`); setReload((n) => n + 1); }
    catch (requestError) { setError(requestError.message); }
  }
  async function archive(row) {
    if (!window.confirm(`Archive ${row.name}? This keeps product and category references in the database.`)) return;
    try { await api[config.archive](row.id); setNotice(`${row.name} archived.`); setReload((n) => n + 1); }
    catch (requestError) { setError(requestError.message); }
  }

  const columns = kind === "brand" ? [
    { key: "logo", header: "Logo", render: (item) => <ProductThumb name={item.name} imageUrl={item.logoUrl} className="admin-taxonomy-image"/> },
    { key: "name", header: "Brand", render: (item) => <span className="admin-row-main"><strong>{item.name}</strong><small>{item.slug}</small></span> },
    { key: "productCount", header: "Products", render: (item) => item.productCount ?? 0 },
    { key: "status", header: "Status", render: (item) => <CatalogStatus status={item.status}/> },
    { key: "createdAt", header: "Created", render: (item) => formatDateTime(item.createdAt) },
    { key: "actions", header: "Actions", render: (item) => <TaxonomyActions item={item} config={config} setStatusFor={setStatusFor} archive={archive}/> },
  ] : [
    { key: "image", header: "Image", render: (item) => <ProductThumb name={item.name} imageUrl={item.imageUrl} className="admin-taxonomy-image"/> },
    { key: "name", header: "Category", render: (item) => <span className={`admin-row-main ${item.parentId ? "is-child-category" : ""}`}><strong>{item.parentId ? "↳ " : ""}{item.name}</strong><small>{item.slug}</small></span> },
    { key: "parentName", header: "Parent", render: (item) => item.parentName || "—" },
    { key: "productCount", header: "Products", render: (item) => item.productCount ?? 0 },
    { key: "status", header: "Status", render: (item) => <CatalogStatus status={item.status}/> },
    { key: "createdAt", header: "Created", render: (item) => formatDateTime(item.createdAt) },
    { key: "actions", header: "Actions", render: (item) => <TaxonomyActions item={item} config={config} setStatusFor={setStatusFor} archive={archive}/> },
  ];

  return <AdminManagementLayout title={config.plural} actions={<Button to={`${config.route}/create`}><Plus size={17}/> Create {config.label}</Button>}>
    {notice ? <Notice tone="success">{notice}</Notice> : null}
    {error ? <div className="admin-taxonomy-error"><Notice tone="danger">{error}</Notice><Button variant="secondary" size="sm" onClick={() => setReload((n) => n + 1)}>Retry</Button></div> : null}
    <section className="admin-panel admin-taxonomy-panel">
      <div className="admin-taxonomy-toolbar">
        <label className="admin-search-field"><span>Search {config.plural.toLowerCase()}</span><span className="admin-search-input"><Search size={17}/><input value={search} onChange={(event) => changeFilter(setSearch, event.target.value)} placeholder={`Search ${config.plural.toLowerCase()} by name or slug…`}/></span></label>
        <label><span>Status</span><select value={status} onChange={(event) => changeFilter(setStatus, event.target.value)}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="ARCHIVED">Archived</option></select></label>
        <label><span>Sort</span><select value={sort} onChange={(event) => changeFilter(setSort, event.target.value)}><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="name_asc">Name A–Z</option><option value="name_desc">Name Z–A</option><option value="products_desc">Most products</option></select></label>
        <label><span>Rows</span><select value={limit} onChange={(event) => changeFilter(setLimit, Number(event.target.value))}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label>
        <Button variant="secondary" size="sm" onClick={() => { setSearch(""); setStatus(""); setSort("newest"); setLimit(10); setPage(1); }}>Reset</Button>
      </div>
      {error ? null : <DataTable columns={columns} rows={rows} loading={loading} emptyMessage={`No ${config.plural.toLowerCase()} match these filters.`} pagination={pagination} onPageChange={setPage}/>}
    </section>
  </AdminManagementLayout>;
}

function TaxonomyActions({ item, config, setStatusFor, archive }) {
  return <details className="admin-action-menu"><summary aria-label={`Actions for ${item.name}`}><MoreHorizontal size={18}/></summary><div className="admin-action-menu-list">
    <Link to={`${config.route}/${item.id}`}><Eye size={15}/> View</Link>
    <Link to={`${config.route}/${item.id}/edit`}><Pencil size={15}/> Edit</Link>
    {item.status === "ACTIVE" ? <button type="button" onClick={(event) => { event.currentTarget.closest("details").open = false; setStatusFor(item, "INACTIVE"); }}><ToggleLeft size={15}/> Deactivate</button> : <button type="button" onClick={(event) => { event.currentTarget.closest("details").open = false; setStatusFor(item, "ACTIVE"); }}><RotateCcw size={15}/> Activate</button>}
    {item.status !== "ARCHIVED" ? <button className="is-danger" type="button" onClick={(event) => { event.currentTarget.closest("details").open = false; archive(item); }}><Trash2 size={15}/> Archive</button> : null}
  </div></details>;
}

function CatalogStatus({ status }) {
  return <span className={`admin-catalog-status is-${String(status || "INACTIVE").toLowerCase()}`}><i/>{status}</span>;
}
