import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import Notice from "../components/Notice";
import TextField from "../components/TextField";
import { api } from "../api/client";

const empty = { name: "", slug: "", brandId: "", categoryId: "", shortDescription: "", description: "", basePrice: "", status: "DRAFT", isFeatured: false, manufacturerUrl: "" };
function recommendedSpecs(category = "") {
  if (/phone|smartphone|mobile/i.test(category)) return ["Display", "CPU", "RAM", "Storage", "Camera", "Battery"];
  if (/earbud|headphone|headset|audio/i.test(category)) return ["Connectivity", "Battery Life", "Noise Cancellation", "Charging", "Water Resistance"];
  if (/charg/i.test(category)) return ["Power Output", "Ports", "Charging Protocol", "Compatibility"];
  return [];
}

export default function AdminProductFormPage() {
  const { id } = useParams(); const navigate = useNavigate(); const editing = Boolean(id);
  const [form, setForm] = useState(empty); const [brands, setBrands] = useState([]); const [categories, setCategories] = useState([]);
  const [images, setImages] = useState(""); const [specifications, setSpecifications] = useState([]);
  const [loading, setLoading] = useState(editing); const [saving, setSaving] = useState(false); const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const requests = [api.getAdminBrands("?limit=100&status=ACTIVE"), api.getAdminCategories("?limit=100&status=ACTIVE")];
        if (editing) requests.push(api.getAdminProduct(id));
        const results = await Promise.all(requests);
        if (!alive) return;
        setBrands(results[0].data || []); setCategories(results[1].data || []);
        if (editing) { const product = results[2].data.product; setForm({ ...empty, ...product, basePrice: String(product.basePrice ?? "") }); setImages((product.images || []).map((image) => image.url).join("\n")); setSpecifications(product.specifications || []); }
      } catch (requestError) { if (alive) setError(requestError.message); }
      finally { if (alive) setLoading(false); }
    }
    load(); return () => { alive = false; };
  }, [editing, id]);
  const selectedCategory = useMemo(() => categories.find((category) => category.id === form.categoryId), [categories, form.categoryId]);
  function setField(key, value) { setForm((current) => ({ ...current, [key]: value })); }
  function selectCategory(categoryId) {
    setField("categoryId", categoryId);
    const category = categories.find((item) => item.id === categoryId);
    const current = new Map(specifications.map((item) => [item.key.toLowerCase(), item]));
    const recommended = recommendedSpecs(category?.name).map((key) => current.get(key.toLowerCase()) || { key, value: "" });
    setSpecifications([...recommended, ...specifications.filter((item) => !recommended.some((spec) => spec.key.toLowerCase() === item.key.toLowerCase()))]);
  }
  async function submit(event) {
    event.preventDefault(); setSaving(true); setError("");
    const payload = { ...form, slug: form.slug || undefined, brandId: form.brandId || undefined, categoryId: form.categoryId || undefined, basePrice: Number(form.basePrice), manufacturerUrl: form.manufacturerUrl || undefined, specifications: specifications.filter((item) => item.key.trim() && item.value.trim()), images: images.split("\n").map((url) => url.trim()).filter(Boolean).map((url) => ({ url, altText: form.name })) };
    try { const response = editing ? await api.updateAdminProduct(id, payload) : await api.createAdminProduct(payload); navigate(`/admin/products/${editing ? id : response.data.product.id}`, { replace: true }); }
    catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }
  return <AdminManagementLayout title={editing ? "Edit product" : "Add product"} actions={<Button to={editing ? `/admin/products/${id}` : "/admin/products"} variant="secondary"><ArrowLeft size={16}/> Back</Button>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}{loading ? <div className="admin-form-skeleton"><span className="skeleton"/><span className="skeleton"/></div> : <form className="admin-product-form" onSubmit={submit}>
      <section className="admin-panel"><header><h2>Product information</h2><p>Product status, pricing, description, and category.</p></header><div className="admin-form-grid">
        <TextField label="Product name *" required maxLength={200} value={form.name} onChange={(event) => setField("name", event.target.value)} placeholder="Galaxy S24 Ultra"/><TextField label="Slug (optional)" maxLength={220} value={form.slug || ""} onChange={(event) => setField("slug", event.target.value)} placeholder="galaxy-s24-ultra"/>
        <label><span>Brand</span><select value={form.brandId || ""} onChange={(event) => setField("brandId", event.target.value)}><option value="">No brand</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
        <label><span>Category</span><select value={form.categoryId || ""} onChange={(event) => selectCategory(event.target.value)}><option value="">Choose category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <TextField label="Base price *" type="number" required min="0" step="0.01" value={form.basePrice} onChange={(event) => setField("basePrice", event.target.value)} placeholder="0.00"/><TextField label="Manufacturer reference URL" type="url" value={form.manufacturerUrl || ""} onChange={(event) => setField("manufacturerUrl", event.target.value)} placeholder="https://manufacturer.com/product"/>
        <TextField className="md:col-span-2" label="Short description" multiline rows={2} maxLength={1000} value={form.shortDescription || ""} onChange={(event) => setField("shortDescription", event.target.value)} placeholder="Short catalog description"/>
        <TextField className="md:col-span-2" label="Full description" multiline rows={4} maxLength={10000} value={form.description || ""} onChange={(event) => setField("description", event.target.value)} placeholder="Product details for the storefront"/>
        <label><span>Publication status</span><select value={form.status} onChange={(event) => setField("status", event.target.value)}><option value="DRAFT">Draft</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="OUT_OF_STOCK">Out of stock</option></select></label><label className="admin-checkbox"><input type="checkbox" checked={Boolean(form.isFeatured)} onChange={(event) => setField("isFeatured", event.target.checked)}/> Feature on storefront</label>
      </div></section>
      <section className="admin-panel"><header><h2>Product images</h2><p>One image URL per line; primary image is the first. Upload support can replace these URLs later.</p></header><TextField label="Image URLs" multiline rows={4} value={images} onChange={(event) => setImages(event.target.value)} placeholder="https://cdn.example.com/front.webp\nhttps://cdn.example.com/back.webp"/></section>
      <section className="admin-panel"><header className="admin-panel-header"><div><h2>Specifications</h2><p>{selectedCategory ? `Suggested fields for ${selectedCategory.name}; blank values are omitted.` : "Choose a category for field suggestions."}</p></div><Button type="button" variant="secondary" size="sm" onClick={() => setSpecifications((current) => [...current, { key: "", value: "" }])}><Plus size={15}/> Add field</Button></header>
        <div className="admin-spec-list">{specifications.map((spec, index) => <div className="admin-spec-row" key={`${index}-${spec.key}`}><TextField label="Specification" value={spec.key} onChange={(event) => setSpecifications((list) => list.map((item, at) => at === index ? { ...item, key: event.target.value } : item))} placeholder="Display"/><TextField label="Value" value={spec.value} onChange={(event) => setSpecifications((list) => list.map((item, at) => at === index ? { ...item, value: event.target.value } : item))} placeholder="6.7-inch AMOLED"/><button className="admin-icon-action is-danger" type="button" aria-label="Remove specification" onClick={() => setSpecifications((list) => list.filter((_, at) => at !== index))}><Trash2 size={17}/></button></div>)}</div>
      </section><footer className="admin-form-footer"><Link to={editing ? `/admin/products/${id}` : "/admin/products"}>Cancel</Link><Button type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Create product"}</Button></footer>
    </form>}
  </AdminManagementLayout>;
}
