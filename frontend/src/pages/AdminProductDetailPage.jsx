import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ArrowLeft, Clock3, Pencil, Plus, RotateCcw, Trash2, Warehouse } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import ProductThumb from "../components/ProductThumb";
import StatusPill from "../components/StatusPill";
import TextField from "../components/TextField";
import { api } from "../api/client";
import { formatDateTime, money } from "../lib/format";

const blankVariant = { sku: "", color: "", storage: "", ram: "", price: "", salePrice: "", salePriceExpiresAt: "", stockQuantity: "0", lowStockThreshold: "5", status: "ACTIVE", condition: "NEW" };

function toLocalDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function AdminProductDetailPage() {
  const { id } = useParams();
  const [product, setProduct] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [success, setSuccess] = useState(""); const [reload, setReload] = useState(0);
  const [variantForm, setVariantForm] = useState(null); const [saving, setSaving] = useState(false); const [stockVariant, setStockVariant] = useState(null); const [delta, setDelta] = useState(""); const [note, setNote] = useState(""); const [stockReference, setStockReference] = useState(""); const [stockOperationKey, setStockOperationKey] = useState(() => crypto.randomUUID()); const [history, setHistory] = useState(null);
  const load = useCallback(async () => { setLoading(true); try { const response = await api.getAdminProduct(id); setProduct(response.data.product); setError(""); } catch (e) { setError(e.message); } finally { setLoading(false); } }, [id]);
  useEffect(() => { load(); }, [load, reload]);

  async function archiveProduct() {
    if (!window.confirm(`Archive ${product.name}? This hides it from the store but preserves order references.`)) return;
    try { await api.archiveAdminProduct(id); setSuccess("Product archived. Order history is retained."); setReload((n) => n + 1); } catch (e) { setError(e.message); }
  }
  async function archiveVariant(variant) {
    if (!window.confirm(`Disable variant ${variant.sku}?`)) return;
    try { await api.archiveAdminVariant(variant.id); setSuccess(`Variant ${variant.sku} disabled.`); setReload((n) => n + 1); } catch (e) { setError(e.message); }
  }
  async function submitVariant(event) {
    event.preventDefault(); setSaving(true); setError("");
    const payload = { ...variantForm, price: Number(variantForm.price), salePrice: variantForm.salePrice === "" ? undefined : Number(variantForm.salePrice), salePriceExpiresAt: variantForm.salePrice === "" ? null : variantForm.salePriceExpiresAt ? new Date(variantForm.salePriceExpiresAt).toISOString() : null, lowStockThreshold: Number(variantForm.lowStockThreshold || 0) };
    if (variantForm.id) { delete payload.id; delete payload.stockQuantity; }
    else payload.stockQuantity = Number(variantForm.stockQuantity || 0);
    try {
      if (variantForm.id) await api.updateAdminVariant(variantForm.id, payload); else await api.createAdminVariant(id, payload);
      setSuccess(variantForm.id ? "Variant updated." : "Variant added; initial stock is audited."); setVariantForm(null); setReload((n) => n + 1);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }
  async function submitStock(event) {
    event.preventDefault(); setSaving(true);
    try {
      await api.adjustAdminVariantStock(stockVariant.id, { delta: Number(delta), note, referenceCode: stockReference, type: Number(delta) > 0 ? "STOCK_IN" : "ADJUSTMENT" }, stockOperationKey);
      setSuccess(`Stock changed by ${Number(delta) > 0 ? "+" : ""}${delta}; inventory history was recorded.`);
      setStockVariant(null); setDelta(""); setNote(""); setStockReference(""); setStockOperationKey(crypto.randomUUID()); setReload((n) => n + 1);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }
  async function showHistory(variant) {
    setHistory({ variant, rows: [], loading: true });
    try { const response = await api.getAdminVariantMovements(variant.id, "?limit=10"); setHistory({ variant, rows: response.data || [], loading: false }); }
    catch (e) { setError(e.message); setHistory({ variant, rows: [], loading: false }); }
  }

  const columns = [
    { key: "sku", header: "SKU" },
    { key: "options", header: "Color / storage / RAM", render: (v) => [v.color, v.storage, v.ram].filter(Boolean).join(" · ") || "Standard" },
    { key: "price", header: "Price", render: (v) => money(v.effectivePrice || v.price) },
    { key: "stock", header: "On hand · available", render: (v) => <span><strong className={Number(v.availableQuantity) <= Number(v.lowStockThreshold) ? "admin-stock-low" : ""}>{v.stockQuantity} · {v.availableQuantity}</strong><small className="admin-cell-subtitle">{v.reservedQuantity} reserved · {v.unavailableQuantity} unavailable</small></span> },
    { key: "status", header: "Status", render: (v) => <StatusPill status={v.status}/> },
    { key: "actions", header: "Actions", render: (v) => <div className="admin-row-actions"><button type="button" title="Adjust stock" aria-label={`Adjust stock for ${v.sku}`} onClick={() => { setStockVariant(v); setStockOperationKey(crypto.randomUUID()); }}><Warehouse size={17}/></button><button type="button" title="Edit" aria-label={`Edit ${v.sku}`} onClick={() => setVariantForm({ ...v, price: String(v.price), salePrice: v.salePrice == null ? "" : String(v.salePrice), salePriceExpiresAt: toLocalDateTime(v.salePriceExpiresAt), stockQuantity: String(v.stockQuantity) })}><Pencil size={17}/></button><button type="button" title="History" aria-label={`Inventory history for ${v.sku}`} onClick={() => showHistory(v)}><Clock3 size={17}/></button>{v.status === "ACTIVE" ? <button type="button" className="is-danger" title="Disable" aria-label={`Disable ${v.sku}`} onClick={() => archiveVariant(v)}><Trash2 size={17}/></button> : <button type="button" title="Activate" onClick={() => api.updateAdminVariant(v.id, { status: "ACTIVE" }).then(() => setReload((n) => n + 1)).catch((e) => setError(e.message))} aria-label={`Activate ${v.sku}`}><RotateCcw size={17}/></button>}</div> },
  ];
  return <AdminManagementLayout title="Product details" actions={<><Button to={`/admin/products/${id}/edit`} variant="secondary"><Pencil size={16}/> Edit</Button><Button to="/admin/products" variant="ghost"><ArrowLeft size={16}/> Products</Button></>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}{success ? <Notice tone="success">{success}</Notice> : null}
    {loading ? <div className="admin-form-skeleton"><span className="skeleton"/><span className="skeleton"/></div> : product ? <>
      <section className="admin-panel admin-product-summary"><ProductThumb name={product.name} imageUrl={product.imageUrl} className="admin-product-large-thumb"/><div className="admin-product-summary-copy"><div className="admin-product-summary-title"><div><p className="eyebrow">{product.brand?.name || "No brand"} · {product.category?.name || "No category"}</p><h2>{product.name}</h2></div><StatusPill status={product.deletedAt ? "ARCHIVED" : product.status}/></div><p>{product.description || product.shortDescription || "No description provided."}</p><strong>{money(product.minEffectivePrice ?? product.basePrice)}</strong><span>{product.totalStockQuantity || 0} total stock · {product.variants?.length || 0} variants</span><div className="admin-row-actions">{product.deletedAt || product.status !== "ACTIVE" ? <Button size="sm" onClick={() => api.updateAdminProduct(id, { status: "ACTIVE" }).then(() => { setSuccess("Product activated."); setReload((n) => n + 1); }).catch((e) => setError(e.message))}><RotateCcw size={15}/> Activate</Button> : <Button size="sm" variant="dangerGhost" onClick={archiveProduct}><Trash2 size={15}/> Archive</Button>}</div></div></section>
      {product.images?.length ? <section className="admin-panel"><h2>Product images</h2><div className="admin-image-list">{product.images.map((image) => <figure key={image.id}><img src={image.url} alt={image.altText || product.name}/><figcaption>{image.isPrimary ? "Primary image" : "Gallery image"}</figcaption></figure>)}</div></section> : null}
      <section className="admin-panel"><header className="admin-panel-header"><div><h2>Variants and stock</h2><p>Stock updates create inventory audit records.</p></div><Button onClick={() => setVariantForm({ ...blankVariant })}><Plus size={16}/> Add variant</Button></header><DataTable columns={columns} rows={product.variants || []} emptyMessage="No variants. Add one to make the product available."/></section>
      {variantForm ? <section className="admin-panel"><header className="admin-panel-header"><h2>{variantForm.id ? "Edit variant" : "New variant"}</h2><button className="admin-icon-action" type="button" aria-label="Close" onClick={() => setVariantForm(null)}>×</button></header><form onSubmit={submitVariant}><div className="admin-form-grid"><TextField label="SKU *" required value={variantForm.sku} onChange={(e) => setVariantForm({ ...variantForm, sku: e.target.value })} placeholder="S24-256-BLK"/><TextField label="Color" value={variantForm.color || ""} onChange={(e) => setVariantForm({ ...variantForm, color: e.target.value })} placeholder="Black"/><TextField label="Storage" value={variantForm.storage || ""} onChange={(e) => setVariantForm({ ...variantForm, storage: e.target.value })} placeholder="256GB"/><TextField label="RAM" value={variantForm.ram || ""} onChange={(e) => setVariantForm({ ...variantForm, ram: e.target.value })} placeholder="12GB"/><TextField label="Price *" type="number" required min="0" step="0.01" value={variantForm.price} onChange={(e) => setVariantForm({ ...variantForm, price: e.target.value })}/><TextField label="Sale price" type="number" min="0" step="0.01" value={variantForm.salePrice ?? ""} onChange={(e) => setVariantForm({ ...variantForm, salePrice: e.target.value })}/><TextField label="Sale price expires at" type="datetime-local" value={variantForm.salePriceExpiresAt || ""} onChange={(e) => setVariantForm({ ...variantForm, salePriceExpiresAt: e.target.value })}/>{!variantForm.id ? <><TextField label="Initial stock" type="number" min="0" value={variantForm.stockQuantity} onChange={(e) => setVariantForm({ ...variantForm, stockQuantity: e.target.value })}/><TextField label="Low stock threshold" type="number" min="0" value={variantForm.lowStockThreshold} onChange={(e) => setVariantForm({ ...variantForm, lowStockThreshold: e.target.value })}/></> : <label><span>Status</span><select value={variantForm.status} onChange={(e) => setVariantForm({ ...variantForm, status: e.target.value })}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="OUT_OF_STOCK">Out of stock</option><option value="DRAFT">Draft</option></select></label>}</div><div className="admin-form-footer"><button type="button" onClick={() => setVariantForm(null)}>Cancel</button><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save variant"}</Button></div></form></section> : null}
      {stockVariant ? <section className="admin-panel"><header><h2>Adjust stock · {stockVariant.sku}</h2><p>On-hand: {stockVariant.stockQuantity} · Reserved: {stockVariant.reservedQuantity} · Available: {stockVariant.availableQuantity}. Every manual movement needs a reason and a reference.</p></header><form onSubmit={submitStock}><div className="admin-form-grid"><TextField label="Quantity change *" type="number" required step="1" value={delta} onChange={(e) => { setDelta(e.target.value); setStockOperationKey(crypto.randomUUID()); }} placeholder="12 or -2"/><TextField label="Reason *" required minLength={3} maxLength={255} value={note} onChange={(e) => { setNote(e.target.value); setStockOperationKey(crypto.randomUUID()); }} placeholder="Delivery or count correction"/><TextField label="Reference *" required value={stockReference} onChange={(e) => { setStockReference(e.target.value); setStockOperationKey(crypto.randomUUID()); }} placeholder="Supplier receipt or stock count"/></div><div className="admin-form-footer"><button type="button" onClick={() => setStockVariant(null)}>Cancel</button><Button type="submit" disabled={saving}>Record adjustment</Button></div></form></section> : null}
      {history ? <section className="admin-panel"><header className="admin-panel-header"><div><h2>Inventory history · {history.variant.sku}</h2></div><button type="button" className="admin-icon-action" aria-label="Close history" onClick={() => setHistory(null)}>×</button></header><DataTable columns={[{ key: "date", header: "Date", render: (m) => formatDateTime(m.createdAt) }, { key: "type", header: "Type" }, { key: "quantity", header: "Quantity" }, { key: "reason", header: "Reason", render: (m) => m.note || m.referenceType || "—" }]} rows={history.rows} loading={history.loading} emptyMessage="No movement history."/></section> : null}
      {product.specifications?.length ? <section className="admin-panel"><h2>Specifications</h2><div className="admin-spec-readonly">{product.specifications.map((s) => <div key={`${s.key}-${s.value}`}><small>{s.key}</small><strong>{s.value}</strong></div>)}</div></section> : null}
    </> : null}
  </AdminManagementLayout>;
}
