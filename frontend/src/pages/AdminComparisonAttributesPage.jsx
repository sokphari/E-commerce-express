import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import AdminManagementLayout from '../components/AdminManagementLayout';
import Button from '../components/Button';
import Notice from '../components/Notice';
import TextField from '../components/TextField';
import { api } from '../api/client';

const blank = { code: '', label: '', dataType: 'text', unit: '', groupName: 'Specifications', displayOrder: '0', isComparable: true, isFilterable: false, comparisonDirection: 'neutral', isEnabled: true };

function toForm(item) {
  return { code: item.code, label: item.label, dataType: item.data_type, unit: item.unit || '', groupName: item.group_name, displayOrder: String(item.display_order), isComparable: item.is_comparable, isFilterable: item.is_filterable, comparisonDirection: item.comparison_direction, isEnabled: item.is_enabled };
}

export default function AdminComparisonAttributesPage() {
  const { id: categoryId } = useParams();
  const [category, setCategory] = useState(null);
  const [attributes, setAttributes] = useState([]);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [categoryResult, attributesResult] = await Promise.all([api.getAdminCategory(categoryId), api.getAdminCategoryComparisonAttributes(categoryId)]);
      setCategory(categoryResult.data.category);
      setAttributes(attributesResult.data || []);
    } catch (requestError) { setError(requestError.message || 'Comparison attribute configuration could not be loaded.'); }
    finally { setLoading(false); }
  }, [categoryId]);

  useEffect(() => { load(); }, [load]);

  async function save(event) {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    const payload = { ...form, unit: form.unit || null, displayOrder: Number(form.displayOrder) };
    try {
      if (editingId) await api.updateAdminCategoryComparisonAttribute(categoryId, editingId, payload);
      else await api.createAdminCategoryComparisonAttribute(categoryId, payload);
      setForm(blank); setEditingId(''); setMessage(editingId ? 'Comparison attribute updated.' : 'Comparison attribute created.'); await load();
    } catch (requestError) { setError(requestError.message || 'Could not save comparison attribute.'); }
    finally { setSaving(false); }
  }

  async function remove(item) {
    if (!window.confirm(`Delete the “${item.label}” comparison attribute? Existing product specifications will remain unchanged.`)) return;
    try { await api.deleteAdminCategoryComparisonAttribute(categoryId, item.id); setMessage('Comparison attribute deleted.'); await load(); }
    catch (requestError) { setError(requestError.message || 'Could not delete comparison attribute.'); }
  }

  return <AdminManagementLayout title="Comparison attributes" actions={<Button to={`/admin/categories/${categoryId}`} variant="secondary"><ArrowLeft size={16}/> Category</Button>}>
    <div className="admin-page-heading"><div><p className="eyebrow">Catalog / Categories / {category?.name || 'Category'}</p><h1>Comparison attributes</h1><p>Configure which stored specifications are shown and how objective values are compared.</p></div></div>
    {error ? <Notice tone="danger">{error}</Notice> : null}{message ? <Notice>{message}</Notice> : null}
    <div className="comparison-attribute-admin-layout"><section className="admin-panel"><h2>{editingId ? 'Edit attribute' : 'Add attribute'}</h2><form className="admin-form-grid" onSubmit={save}>
      <TextField label="Attribute code *" required pattern="[a-z][a-z0-9_]*" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} placeholder="battery_capacity"/>
      <TextField label="Display label *" required value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} placeholder="Battery capacity"/>
      <label>Data type<select value={form.dataType} onChange={(event) => setForm({ ...form, dataType: event.target.value })}>{['text','number','decimal','boolean','enum','measurement'].map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
      <TextField label="Unit" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} placeholder="mAh, GB, kg"/>
      <TextField label="Specification group" value={form.groupName} onChange={(event) => setForm({ ...form, groupName: event.target.value })} placeholder="Performance"/>
      <TextField label="Display order" type="number" min="0" value={form.displayOrder} onChange={(event) => setForm({ ...form, displayOrder: event.target.value })}/>
      <label>Numeric preference<select value={form.comparisonDirection} onChange={(event) => setForm({ ...form, comparisonDirection: event.target.value })}><option value="neutral">Neutral</option><option value="higher">Higher is better</option><option value="lower">Lower is better</option></select></label>
      <label className="admin-checkbox"><input type="checkbox" checked={form.isComparable} onChange={(event) => setForm({ ...form, isComparable: event.target.checked })}/> Include in comparison</label>
      <label className="admin-checkbox"><input type="checkbox" checked={form.isFilterable} onChange={(event) => setForm({ ...form, isFilterable: event.target.checked })}/> Filterable in catalog</label>
      <label className="admin-checkbox"><input type="checkbox" checked={form.isEnabled} onChange={(event) => setForm({ ...form, isEnabled: event.target.checked })}/> Enabled</label>
      <div className="admin-form-footer"><Button type="submit" disabled={saving}><Plus size={16}/>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create attribute'}</Button>{editingId ? <button type="button" onClick={() => { setForm(blank); setEditingId(''); }}>Cancel edit</button> : null}</div>
    </form></section>
    <section className="admin-panel"><h2>Configured attributes</h2>{loading ? <div className="admin-form-skeleton"><span className="skeleton"/><span className="skeleton"/></div> : attributes.length ? <div className="comparison-attribute-list">{attributes.map((item) => <article key={item.id}><div><strong>{item.label}</strong><small><code>{item.code}</code> · {item.group_name} · {item.unit || item.data_type}</small><small>{item.is_comparable ? 'Comparable' : 'Hidden from comparison'} · {item.comparison_direction}</small></div><span className={item.is_enabled ? 'admin-catalog-status is-active' : 'admin-catalog-status is-inactive'}>{item.is_enabled ? 'Enabled' : 'Disabled'}</span><button type="button" aria-label={`Edit ${item.label}`} onClick={() => { setEditingId(item.id); setForm(toForm(item)); }}><Pencil size={16}/></button><button type="button" className="is-danger" aria-label={`Delete ${item.label}`} onClick={() => remove(item)}><Trash2 size={16}/></button></article>)}</div> : <p className="muted">No category comparison attributes configured yet.</p>}</section></div>
  </AdminManagementLayout>;
}
