import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Save } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import Notice from "../components/Notice";
import TextField from "../components/TextField";
import { api } from "../api/client";

const settings = {
  brand: { label: "Brand", route: "/admin/brands", load: "getAdminBrand", create: "createAdminBrand", update: "updateAdminBrand", empty: { name: "", slug: "", description: "", logoUrl: "", status: "ACTIVE" } },
  category: { label: "Category", route: "/admin/categories", load: "getAdminCategory", create: "createAdminCategory", update: "updateAdminCategory", empty: { name: "", slug: "", description: "", imageUrl: "", parentId: "", status: "ACTIVE" } },
};

export default function AdminTaxonomyFormPage({ kind }) {
  const config = settings[kind];
  const { id } = useParams();
  const navigate = useNavigate();
  const editing = Boolean(id);
  const [form, setForm] = useState(config.empty);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const requests = [];
    if (editing) requests.push(api[config.load](id).then((response) => response.data[kind]));
    if (kind === "category") requests.push(api.getAdminCategories("?limit=100&sort=name_asc").then((response) => response.data || []));
    Promise.all(requests).then((values) => {
      if (!alive) return;
      let at = 0;
      if (editing) { const item = values[at++]; setForm({ ...config.empty, ...item, logoUrl: item.logoUrl || "", imageUrl: item.imageUrl || "", parentId: item.parentId || "" }); }
      if (kind === "category") setCategories(values[at] || []);
    }).catch((requestError) => { if (alive) setError(requestError.message || `${config.label} could not be loaded.`); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [config, editing, id, kind]);

  const parentOptions = useMemo(() => categories.filter((item) => item.id === form.parentId || (item.id !== id && item.status === "ACTIVE")), [categories, form.parentId, id]);
  async function submit(event) {
    event.preventDefault(); setSaving(true); setError("");
    const input = { ...form, slug: form.slug.trim() || undefined };
    if (kind === "brand") input.logoUrl = form.logoUrl.trim() || undefined;
    else { input.imageUrl = form.imageUrl.trim() || undefined; input.parentId = form.parentId || null; }
    try {
      if (editing) await api[config.update](id, input); else await api[config.create](input);
      navigate(config.route, { replace: true, state: { notice: `${config.label} ${editing ? "updated" : "created"}.` } });
    } catch (requestError) { setError(requestError.message || `${config.label} could not be saved.`); }
    finally { setSaving(false); }
  }

  const title = `${editing ? "Edit" : "Create"} ${config.label}`;
  return <AdminManagementLayout title={title} actions={<Button to={config.route} variant="secondary"><ArrowLeft size={16}/> Back to {config.label.toLowerCase()}s</Button>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {loading ? <div className="admin-form-skeleton"><span className="skeleton"/><span className="skeleton"/></div> : error && editing ? null : <form className="admin-panel admin-taxonomy-form-page" onSubmit={submit}>
      <header><h2>{title}</h2><p>{kind === "category" ? "Manage category details and choose a parent for this branch." : "Manage the brand name, logo and storefront details."}</p></header>
      <div className="admin-form-grid">
        <TextField label={`${config.label} name *`} required maxLength={150} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={kind === "brand" ? "Apple" : "Smartphones"}/>
        <TextField label="Slug (optional)" maxLength={180} value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} placeholder={kind === "brand" ? "apple" : "smartphones"}/>
        {kind === "brand" ? <TextField label="Logo URL" type="url" value={form.logoUrl} onChange={(event) => setForm({ ...form, logoUrl: event.target.value })} placeholder="https://cdn.example.com/brand.svg"/> : <>
          <label><span>Parent category</span><select value={form.parentId} onChange={(event) => setForm({ ...form, parentId: event.target.value })}><option value="">Top-level category</option>{parentOptions.map((item) => <option key={item.id} value={item.id}>{item.parentName ? `↳ ${item.name}` : item.name}</option>)}</select></label>
          <TextField label="Category image URL" type="url" value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} placeholder="https://cdn.example.com/smartphones.webp"/>
        </>}
        <label><span>Status</span><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>{editing ? <option value="ARCHIVED">Archived</option> : null}</select></label>
        <TextField className="admin-taxonomy-description" label="Description (optional)" multiline rows={4} maxLength={1000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder={`A short description for this ${config.label.toLowerCase()}…`}/>
      </div>
      <footer className="admin-form-footer"><Link to={config.route}>Cancel</Link><Button type="submit" disabled={saving}><Save size={16}/>{saving ? "Saving…" : editing ? "Save changes" : `Create ${config.label.toLowerCase()}`}</Button></footer>
    </form>}
  </AdminManagementLayout>;
}
