import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ArrowLeft, Pencil } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Button from "../components/Button";
import Notice from "../components/Notice";
import ProductThumb from "../components/ProductThumb";
import { api } from "../api/client";
import { formatDateTime } from "../lib/format";

const config = {
  brand: { label: "Brand", route: "/admin/brands", get: "getAdminBrand" },
  category: { label: "Category", route: "/admin/categories", get: "getAdminCategory" },
};

export default function AdminTaxonomyDetailPage({ kind }) {
  const { id } = useParams();
  const itemConfig = config[kind];
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    api[itemConfig.get](id).then((response) => { if (alive) setItem(response.data[kind]); })
      .catch((requestError) => { if (alive) setError(requestError.message || `${itemConfig.label} could not be loaded.`); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id, itemConfig, kind]);

  return <AdminManagementLayout title={`${itemConfig.label} details`} actions={<>{kind === "category" ? <Button to={`/admin/categories/${id}/comparison-attributes`} variant="secondary">Comparison attributes</Button> : null}<Button to={`${itemConfig.route}/${id}/edit`}><Pencil size={16}/> Edit</Button><Button to={itemConfig.route} variant="secondary"><ArrowLeft size={16}/> Back to list</Button></>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {loading ? <div className="admin-form-skeleton"><span className="skeleton"/><span className="skeleton"/></div> : item ? <section className="admin-panel admin-taxonomy-detail"><ProductThumb name={item.name} imageUrl={kind === "brand" ? item.logoUrl : item.imageUrl} className="admin-taxonomy-detail-image"/><div><p className="eyebrow">{itemConfig.label} record</p><h2>{item.name}</h2><code>{item.slug}</code><span className={`admin-catalog-status is-${String(item.status || "INACTIVE").toLowerCase()}`}><i/>{item.status}</span></div><dl>
      {kind === "category" ? <><div><dt>Parent</dt><dd>{item.parentName || "Top-level category"}</dd></div><div><dt>Child categories</dt><dd>{item.childCount ?? 0}</dd></div></> : null}
      <div><dt>Products</dt><dd>{item.productCount ?? 0}</dd></div><div><dt>Created</dt><dd>{formatDateTime(item.createdAt)}</dd></div><div><dt>Last updated</dt><dd>{formatDateTime(item.updatedAt)}</dd></div>
      {item.description ? <div className="admin-taxonomy-full-description"><dt>Description</dt><dd>{item.description}</dd></div> : null}
    </dl></section> : error ? null : <Notice tone="danger">{itemConfig.label} not found.</Notice>}
  </AdminManagementLayout>;
}
