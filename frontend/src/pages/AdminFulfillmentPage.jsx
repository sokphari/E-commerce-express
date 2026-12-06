import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, PackageCheck, RefreshCw, Truck, Users, Wallet, Warehouse } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import Notice from "../components/Notice";
import { api } from "../api/client";

const metrics=[
  ["Awaiting fulfillment","awaitingFulfillment","/admin/fulfillment/picking",Warehouse],
  ["Awaiting picking","awaitingPicking","/admin/fulfillment/picking",ClipboardList],
  ["Being prepared","beingPrepared","/admin/fulfillment/picking",PackageCheck],
  ["Awaiting packing","awaitingPacking","/admin/fulfillment/packing",PackageCheck],
  ["Packed","packed","/admin/fulfillment/shipments",PackageCheck],
  ["Awaiting assignment","awaitingAssignment","/admin/fulfillment/shipments",Users],
  ["In transit","inTransit","/admin/fulfillment/shipments",Truck],
  ["Delivered","delivered","/admin/fulfillment/shipments?status=DELIVERED",Truck],
  ["Failed deliveries","failedDeliveries","/admin/fulfillment/failed-deliveries",ClipboardList],
  ["Warehouse returns","pendingWarehouseReturns","/admin/fulfillment/failed-deliveries?status=RETURN_TO_WAREHOUSE_PENDING",Warehouse],
  ["COD to collect","outstandingCodCollection","/admin/fulfillment/cod-collections",Wallet],
  ["COD to settle","outstandingCodSettlement","/admin/fulfillment/cod-settlements",Wallet],
];

export default function AdminFulfillmentPage(){
  const [stats,setStats]=useState(null);const [loadedRefresh,setLoadedRefresh]=useState(-1);const loading=loadedRefresh!==refresh;const [error,setError]=useState("");const [refresh,setRefresh]=useState(0);
  useEffect(()=>{let live=true;api.getAdminFulfillmentStats().then((r)=>{if(live){setStats(r.data||{});setError("");}}).catch((e)=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoadedRefresh(refresh);});return()=>{live=false;};},[refresh]);
  return <AdminManagementLayout title="Fulfillment overview" actions={<button className="admin-icon-action" onClick={()=>setRefresh((n)=>n+1)} aria-label="Refresh fulfillment statistics"><RefreshCw size={16}/></button>}>
    {error?<Notice tone="error">{error}</Notice>:null}
    <section className="admin-panel fulfillment-intro"><div><p className="admin-eyebrow">Warehouse and delivery operations</p><h2>Fulfillment overview</h2><p>Pick and inspect reserved orders, pack verified items, and follow shipments through delivery or warehouse receipt.</p></div><div className="fulfillment-shortcuts"><Link className="button" to="/admin/fulfillment/picking">Open picking queue</Link><Link className="button button-secondary" to="/admin/fulfillment/shipments">View shipments</Link></div></section>
    <div className="fulfillment-metric-grid">{metrics.map(([label,key,to,Icon])=><Link className="admin-panel fulfillment-metric" to={to} key={key}><span><Icon size={18}/>{label}</span><strong>{loading?"—":key.toLowerCase().includes("cod")?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(stats?.[key]||0)):Number(stats?.[key]||0)}</strong></Link>)}</div>
    <section className="admin-panel fulfillment-notes"><h2>Operating controls</h2><ul><li>Picking and packing do not change on-hand stock.</li><li>Dispatch consumes an active reservation once, in the same transaction as the shipment history.</li><li>Failed delivery does not restock items. Warehouse receipt requires a complete item inspection.</li><li>COD collection and finance settlement are separate records; short transfers remain visible as discrepancies.</li></ul></section>
  </AdminManagementLayout>;
}
