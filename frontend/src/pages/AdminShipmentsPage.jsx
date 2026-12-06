import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ExternalLink, RefreshCw } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import StatusPill from "../components/StatusPill";
import { api } from "../api/client";
import { formatDateTime, money } from "../lib/format";

export default function AdminShipmentsPage({failedOnly=false}){
  const [params,setParams]=useSearchParams();const [search,setSearch]=useState(params.get("search")||"");const [status,setStatus]=useState(failedOnly?(params.get("status")||"DELIVERY_FAILED"):(params.get("status")||""));const [page,setPage]=useState(Number(params.get("page")||1));const [limit,setLimit]=useState(Number(params.get("limit")||25));const [fromDate,setFromDate]=useState(params.get("fromDate")||"");const [toDate,setToDate]=useState(params.get("toDate")||"");const [sort,setSort]=useState("newest");const [rows,setRows]=useState([]);const [pagination,setPagination]=useState(null);const [loading,setLoading]=useState(true);const [error,setError]=useState("");const [refresh,setRefresh]=useState(0);
  const load=useCallback(async()=>{setLoading(true);setError("");try{const q=new URLSearchParams({page:String(page),limit:String(limit),sort});if(search.trim())q.set("search",search.trim());if(status)q.set("status",status);if(fromDate)q.set("fromDate",fromDate);if(toDate)q.set("toDate",toDate);const r=await api.getAdminShipments(`?${q}`);setRows(r.data||[]);setPagination(r.pagination||null);setParams(q,{replace:true});}catch(e){setError(e.message);}finally{setLoading(false);}},[page,limit,search,status,fromDate,toDate,sort,setParams]);
  useEffect(()=>{const t=setTimeout(()=>load(),search?250:0);return()=>clearTimeout(t);},[load,refresh,search]);
  const columns=[
    {key:"shipmentNumber",header:"Shipment",render:(r)=><Link to={`/admin/fulfillment/shipments/${r.id}`}><strong>{r.shipmentNumber}</strong><small className="admin-cell-subtitle">{r.trackingNumber||"No tracking number"}</small></Link>},
    {key:"orderNumber",header:"Order",render:(r)=><Link to={`/admin/orders/${r.orderId}`}>{r.orderNumber}</Link>},
    {key:"customerName",header:"Customer"},
    {key:"driverName",header:"Delivery assigned",render:(r)=>r.driverName||r.deliveryProvider||"Unassigned"},
    {key:"codAmount",header:"COD",render:(r)=>Number(r.codAmount)>0?money(r.codAmount):"—"},
    {key:"status",header:"Shipment status",render:(r)=><StatusPill status={r.status}/>},
    {key:"createdAt",header:"Created",render:(r)=>formatDateTime(r.createdAt)},
    {key:"action",header:"Action",render:(r)=><Link className="admin-icon-action" to={`/admin/fulfillment/shipments/${r.id}`} aria-label={`Open shipment ${r.shipmentNumber}`}><ExternalLink size={16}/></Link>},
  ];
  const title=failedOnly?"Failed deliveries":"Shipments";
  return <AdminManagementLayout title={title} actions={<button className="admin-icon-action" type="button" onClick={()=>setRefresh(n=>n+1)} aria-label="Refresh shipments"><RefreshCw size={16}/></button>}>
    {error?<Notice tone="error">{error}</Notice>:null}
    <section className="admin-panel"><header className="admin-panel-header"><div><p className="admin-eyebrow">Dispatch, delivery and returns</p><h2>{title}</h2><p>Shipment history stays separate from order payment and COD settlement status.</p></div><Link className="button button-secondary" to="/admin/fulfillment/packing">Open packing queue</Link></header>
      <div className="fulfillment-toolbar"><label>Search shipments<input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Shipment, tracking number, order or customer"/></label><label>Status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">All statuses</option>{["PACKED","ASSIGNED","SHIPPED","OUT_FOR_DELIVERY","DELIVERED","DELIVERY_FAILED","RETURN_TO_WAREHOUSE_PENDING","RETURNED_TO_WAREHOUSE","CANCELLED"].map(v=><option key={v}>{v}</option>)}</select></label><label>Sort<select value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest</option><option value="oldest">Oldest</option></select></label><label>From<input type="date" value={fromDate} onChange={e=>{setFromDate(e.target.value);setPage(1);}}/></label><label>To<input type="date" value={toDate} onChange={e=>{setToDate(e.target.value);setPage(1);}}/></label><label>Rows<select value={limit} onChange={e=>{setLimit(Number(e.target.value));setPage(1);}}>{[10,25,50,100].map(v=><option key={v}>{v}</option>)}</select></label><button className="button button-secondary" type="button" onClick={()=>{setSearch("");setStatus(failedOnly?"DELIVERY_FAILED":"");setFromDate("");setToDate("");setSort("newest");setPage(1);}}>Reset</button></div>
      <DataTable columns={columns} rows={rows} loading={loading} emptyMessage="No shipments match these filters." pagination={pagination} onPageChange={setPage}/>
    </section>
  </AdminManagementLayout>;
}
