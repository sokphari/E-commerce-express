import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Notice from "../components/Notice";
import ProductCard from "../components/ProductCard";
import { api, isLocalPersonalizationEnabled } from "../api/client";

const presets = [
  { label: "Under $100", maxPrice: "99.99" },
  { label: "$100–$300", minPrice: "100", maxPrice: "300" },
  { label: "$300–$500", minPrice: "300", maxPrice: "500" },
  { label: "$500–$1,000", minPrice: "500", maxPrice: "1000" },
  { label: "$1,000–$1,500", minPrice: "1000", maxPrice: "1500" },
  { label: "Over $1,500", minPrice: "1500" },
];

export default function ProductDiscoveryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [brands, setBrands] = useState([]);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 12, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState(() => Object.fromEntries(searchParams.entries()));
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => { document.title = "Shop products | PhoneHub"; }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.getBrands("?limit=100"), api.getCategories("?limit=100")])
      .then(([brandResult, categoryResult]) => {
        if (!active) return;
        setBrands(brandResult.data || []);
        setCategories(categoryResult.data || []);
      }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setFilters(Object.fromEntries(searchParams.entries()));
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    setStatus("loading");
    setError("");
    api.getProducts(`?${searchParams.toString()}`)
      .then((result) => {
        if (!active) return;
        setProducts(result.data || []);
        setPagination(result.pagination || { page: 1, limit: 12, total: (result.data || []).length, totalPages: 1 });
        setStatus("ready");
      })
      .catch((err) => { if (active) { setError(err.message || "Products could not be loaded."); setStatus("error"); } });
    return () => { active = false; };
  }, [searchParams]);

  const activeChips = useMemo(() => {
    const labels = { search: "Search", minPrice: "From", maxPrice: "Up to", categoryId: "Category", brandId: "Brand", color: "Color", storage: "Storage", ram: "RAM", minRating: "Rating", availability: "Availability", discountedOnly: "Discounts" };
    return Object.entries(filters).filter(([key, value]) => value && labels[key]).map(([key, value]) => {
      const match = [...brands, ...categories].find((item) => item.id === value);
      return { key, label: `${labels[key]}: ${match?.name || (key === "minRating" ? `${value}+ stars` : value)}` };
    });
  }, [filters, brands, categories]);

  function update(key, value) {
    setFilters((current) => {
      const next = { ...current };
      if (!value) delete next[key]; else next[key] = value;
      if (key === "minPrice" && value && next.maxPrice && Number(value) > Number(next.maxPrice)) next.maxPrice = value;
      if (key === "maxPrice" && value && next.minPrice && Number(value) < Number(next.minPrice)) next.minPrice = value;
      if (key !== "page") next.page = "1";
      return next;
    });
  }

  function apply(event) {
    event.preventDefault();
    if (isLocalPersonalizationEnabled()) api.trackInteraction({ interactionType: "PRODUCT_SEARCH", categoryId: filters.categoryId || undefined, brandId: filters.brandId || undefined, eventId: crypto.randomUUID(), metadata: { searchKind: filters.categoryId ? "category" : filters.brandId ? "brand" : "catalog" } }).catch(() => {});
    const next = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value !== "") next.set(key, value); });
    next.set("limit", filters.limit || "12");
    next.set("page", "1");
    setSearchParams(next);
    setMobileFiltersOpen(false);
  }

  function clear() {
    setFilters({ limit: "12" });
    setSearchParams({ limit: "12", page: "1" });
  }

  function applyPreset(preset) {
    setFilters((current) => ({ ...current, minPrice: preset.minPrice || "", maxPrice: preset.maxPrice || "", page: "1" }));
  }

  function goToPage(page) {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(page));
    setSearchParams(next);
    setFilters(Object.fromEntries(next.entries()));
  }

  const rangeMin = Math.min(2000, Math.max(0, Number(filters.minPrice || 0)));
  const rangeMax = Math.min(2000, Math.max(rangeMin, Number(filters.maxPrice || 2000)));

  return <section className="discovery-page">
    <nav className="detail-breadcrumbs" aria-label="Breadcrumb"><Link to="/">Home</Link><span>/</span><span aria-current="page">All products</span></nav>
    <header className="discovery-heading"><div><p className="eyebrow">PhoneHub catalog</p><h1>Find your next device</h1><p>Compare products and narrow the catalog to the features and price that work for you.</p></div><Link className="button button-secondary" to="/#shop-by-brand">Shop by brand</Link></header>
    <form className="discovery-layout" onSubmit={apply}>
      <aside className={mobileFiltersOpen ? "discovery-filters is-open" : "discovery-filters"} aria-label="Product filters">
        <div className="discovery-filter-heading"><h2>Filters</h2><div><button type="button" onClick={clear}>Clear all</button><button className="discovery-filter-close" type="button" onClick={() => setMobileFiltersOpen(false)}>Close</button></div></div>
        <label>Search<input value={filters.search || ""} onChange={(e) => update("search", e.target.value)} placeholder="Name, brand or keyword" /></label>
        <label>Category<select value={filters.categoryId || ""} onChange={(e) => update("categoryId", e.target.value)}><option value="">All categories</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Brand<select value={filters.brandId || ""} onChange={(e) => update("brandId", e.target.value)}><option value="">All brands</option>{brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <fieldset><legend>Price range</legend><div className="budget-presets">{presets.map((preset) => <button type="button" key={preset.label} className="filter-preset" onClick={() => applyPreset(preset)}>{preset.label}</button>)}</div><div className="price-range-slider" aria-label="Price range"><input aria-label="Minimum price range" type="range" min="0" max="2000" step="10" value={rangeMin} onChange={(e) => update("minPrice", e.target.value === "0" ? "" : e.target.value)} /><input aria-label="Maximum price range" type="range" min="0" max="2000" step="10" value={rangeMax} onChange={(e) => update("maxPrice", e.target.value === "2000" ? "" : e.target.value)} /></div><div className="price-input-row"><label>Min<input inputMode="decimal" value={filters.minPrice || ""} onChange={(e) => update("minPrice", e.target.value)} placeholder="$0.00" /></label><label>Max<input inputMode="decimal" value={filters.maxPrice || ""} onChange={(e) => update("maxPrice", e.target.value)} placeholder="No limit" /></label></div></fieldset>
        <div className="price-input-row"><label>Color<input value={filters.color || ""} onChange={(e) => update("color", e.target.value)} placeholder="Any color" /></label><label>Storage<input value={filters.storage || ""} onChange={(e) => update("storage", e.target.value)} placeholder="e.g. 256GB" /></label></div>
        <label>RAM<input value={filters.ram || ""} onChange={(e) => update("ram", e.target.value)} placeholder="e.g. 8GB" /></label>
        <label>Minimum rating<select value={filters.minRating || ""} onChange={(e) => update("minRating", e.target.value)}><option value="">Any rating</option>{[4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}+ stars</option>)}</select></label>
        <label>Availability<select value={filters.availability || ""} onChange={(e) => update("availability", e.target.value)}><option value="">All products</option><option value="in_stock">In stock</option><option value="out_of_stock">Out of stock</option></select></label>
        <label>Sort by<select value={filters.sort || "newest"} onChange={(e) => update("sort", e.target.value)}><option value="newest">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="rating_high">Top rated</option></select></label>
        <label className="discovery-check"><input type="checkbox" checked={filters.discountedOnly === "true"} onChange={(e) => update("discountedOnly", e.target.checked ? "true" : "")} />Discounted items only</label>
        <button className="button button-primary discovery-apply" type="submit">Apply filters</button>
      </aside>
      <div className="discovery-results">
        <div className="discovery-results-head"><div><h2>Products</h2><p>{pagination.total ?? 0} matching products</p></div><div className="discovery-result-controls"><button className="discovery-mobile-filter-button" type="button" aria-expanded={mobileFiltersOpen} onClick={() => setMobileFiltersOpen(true)}>Filters</button><label>Per page<select value={filters.limit || "12"} onChange={(e) => update("limit", e.target.value)}><option value="12">12</option><option value="24">24</option><option value="48">48</option></select></label></div></div>
        {activeChips.length ? <div className="active-filter-chips">{activeChips.map((chip) => <button type="button" key={chip.key} onClick={() => update(chip.key, "")}>{chip.label} <span aria-hidden="true">×</span></button>)}</div> : null}
        {status === "loading" ? <div className="discovery-grid" aria-label="Loading products">{Array.from({ length: 8 }, (_, i) => <div className="showcase-card skeleton" key={i} />)}</div> : null}
        {status === "error" ? <Notice tone="danger">{error}</Notice> : null}
        {status === "ready" && !products.length ? <div className="discovery-empty"><h3>No products match these filters</h3><p>Try a wider budget or remove one of the selected filters.</p><button className="button button-secondary" type="button" onClick={clear}>Clear filters</button></div> : null}
        {status === "ready" && products.length ? <div className="discovery-grid">{products.map((product) => <ProductCard product={product} key={product.id} />)}</div> : null}
        {pagination.totalPages > 1 ? <nav className="discovery-pagination" aria-label="Product pages"><button type="button" disabled={pagination.page <= 1} onClick={() => goToPage(pagination.page - 1)}>Previous</button><span>Page {pagination.page} of {pagination.totalPages}</span><button type="button" disabled={pagination.page >= pagination.totalPages} onClick={() => goToPage(pagination.page + 1)}>Next</button></nav> : null}
      </div>
    </form>
  </section>;
}
