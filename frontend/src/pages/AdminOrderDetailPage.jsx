import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, FileText, PackageCheck, RefreshCw, Send } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import StatusPill from "../components/StatusPill";
import Button from "../components/Button";
import { api } from "../api/client";
import { formatDateTime, money } from "../lib/format";

const actionLabels = {
  confirm: "Confirm order", process: "Start processing", pack: "Mark packed", unpack: "Unpack order",
  ship: "Mark shipped", deliver: "Mark delivered", "delivery-failed": "Record failed delivery",
  "retry-delivery": "Retry delivery", "return-to-warehouse-pending": "Return to warehouse pending",
  "returned-to-warehouse": "Record warehouse return", complete: "Complete order", cancel: "Cancel order",
};

function cents(value) { return Math.round(Number(value || 0) * 100); }

export default function AdminOrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [availableActions, setAvailableActions] = useState([]);
  const [loadedOrderId, setLoadedOrderId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [fulfillment, setFulfillment] = useState({ shippingCarrier: "", trackingNumber: "" });
  const actionKeys = useRef(new Map());
  const loading = loadedOrderId !== id;

  const load = useCallback(async () => {
    try {
      const [detail, actions] = await Promise.all([api.getAdminOrder(id), api.getAdminOrderActions(id)]);
      const current = detail.data?.order;
      setError("");
      setOrder(current);
      setAvailableActions(actions.data?.actions || []);
      setFulfillment({ shippingCarrier: current.shippingCarrier || "", trackingNumber: current.trackingNumber || "" });
    } catch (requestError) { setError(requestError.message); }
    finally { setLoadedOrderId(id); }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function performAction(action) {
    if (action === "cancel" && reason.trim().length < 3) { setError("Add a cancellation reason before cancelling this order."); return; }
    const prompt = action === "cancel" ? "Cancel this order and release or restore its inventory?" : `${actionLabels[action]}?`;
    if (!window.confirm(prompt)) return;
    setSaving(true); setError(""); setSuccess("");
    try {
      const actionReason = reason.trim();
      const pending = actionKeys.current.get(action);
      const idempotencyKey = pending?.reason === actionReason ? pending.key : window.crypto.randomUUID();
      actionKeys.current.set(action, { key: idempotencyKey, reason: actionReason });
      const result = await api.performAdminOrderAction(id, action, { reason: actionReason || undefined }, idempotencyKey);
      actionKeys.current.delete(action);
      setSuccess(result.replayed ? "This action was already applied; the original result was returned." : `${actionLabels[action]} completed.`);
      setReason(""); await load();
    } catch (requestError) { setError(requestError.message); await load(); }
    finally { setSaving(false); }
  }

  async function addNote(event) {
    event.preventDefault(); if (!note.trim()) return;
    setSaving(true); setError(""); setSuccess("");
    try { await api.addAdminOrderNote(id, note.trim()); setNote(""); setSuccess("Private note added."); await load(); }
    catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function saveShippingDetails(event) {
    event.preventDefault(); setSaving(true); setError(""); setSuccess("");
    try { await api.updateAdminOrderFulfillment(id, fulfillment); setSuccess("Shipment details saved and recorded in order history."); await load(); }
    catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  const timeline = useMemo(() => [
    ...(order?.statusHistory || []).map((entry) => ({ ...entry, kind: "order", title: entry.action ? actionLabels[entry.action] || entry.action.replaceAll("_", " ") : `${entry.fromStatus || "Created"} → ${entry.toStatus}` })),
    ...(order?.paymentHistory || []).map((entry) => ({ ...entry, kind: "payment", title: `Payment ${entry.fromStatus || "created"} → ${entry.toStatus}` })),
  ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)), [order]);

  const paid = (order?.payments || []).filter((payment) => payment.status === "PAID").reduce((sum, payment) => sum + cents(payment.amount), 0);
  const refunded = (order?.payments || []).filter((payment) => payment.status === "REFUNDED").reduce((sum, payment) => sum + cents(payment.amount), 0);
  const outstanding = Math.max(0, cents(order?.totalAmount) - paid);
  const shippingAddress = order?.shippingAddressSnapshot || {};

  const itemColumns = [
    { key: "productName", header: "Product", render: (item) => <span className="admin-order-product">{item.imageUrl ? <img src={item.imageUrl} alt=""/> : <span className="admin-order-product-placeholder"><PackageCheck size={17}/></span>}<span><strong>{item.productName}</strong><small className="admin-cell-subtitle">{item.variantDescription || "Standard"}</small></span></span> },
    { key: "sku", header: "SKU" },
    { key: "quantity", header: "Qty" },
    { key: "unitPrice", header: "Unit price", render: (item) => money(item.unitPrice) },
    { key: "lineTotal", header: "Line total", render: (item) => money(item.lineTotal) },
    { key: "reservationStatus", header: "Inventory", render: (item) => <span><StatusPill status={item.reservationStatus}/><small className="admin-cell-subtitle">{item.activeReservedQuantity ? `${item.activeReservedQuantity} reserved` : item.consumedReservedQuantity ? `${item.consumedReservedQuantity} consumed` : ""}</small></span> },
  ];

  return <AdminManagementLayout title="Order details" actions={<><Link className="button button-secondary" to="/admin/orders"><ArrowLeft size={16}/> Orders</Link>{order ? <Link className="button button-secondary" to={`/admin/orders/${id}/invoice`}><FileText size={16}/> Invoice</Link> : null}<button className="admin-icon-action" type="button" onClick={load} aria-label="Refresh order"><RefreshCw size={16}/></button></>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}{success ? <Notice tone="success">{success}</Notice> : null}
    {loading ? <section className="admin-panel admin-order-loading" aria-label="Loading order"><div/><div/><div/></section> : order ? <>
      <section className="admin-panel">
        <header className="admin-panel-header"><div><p className="admin-eyebrow">Order Management</p><h2>{order.orderNumber}</h2><p>Placed {formatDateTime(order.createdAt)} · Updated {formatDateTime(order.updatedAt)}</p></div><div className="admin-order-statuses"><span>Lifecycle <StatusPill status={order.orderLifecycleStatus}/></span><span>Fulfillment <StatusPill status={order.fulfillmentStatus}/></span><span>Payment <StatusPill status={order.paymentStatus}/></span></div></header>
        <div className="admin-order-action-bar">
          <label>Action reason<input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason for this order action"/></label>
          <div>{availableActions.map((action) => <Button key={action} type="button" variant={action === "cancel" ? "danger" : "primary"} disabled={saving} onClick={() => performAction(action)}>{actionLabels[action] || action}</Button>)}</div>
        </div>
      </section>

      <div className="admin-order-detail-grid">
        <section className="admin-panel"><h2>Customer</h2><dl className="admin-order-definition-list"><dt>Name</dt><dd>{order.customerName || "—"}</dd><dt>Email</dt><dd>{order.customerEmail || "—"}</dd><dt>Phone</dt><dd>{order.customerPhone || "—"}</dd><dt>Customer reference</dt><dd>{order.userId}</dd></dl></section>
        <section className="admin-panel"><h2>Delivery address snapshot</h2><address className="admin-order-address"><strong>{shippingAddress.recipientName || order.customerName || "—"}</strong><span>{shippingAddress.phone || order.customerPhone || "—"}</span><span>{shippingAddress.addressLine || shippingAddress.address_line || "—"}</span><span>{[shippingAddress.city, shippingAddress.province, shippingAddress.postalCode || shippingAddress.postal_code].filter(Boolean).join(", ")}</span><span>{shippingAddress.country || ""}</span></address></section>
        <section className="admin-panel"><h2>Order summary</h2><div className="admin-order-totals"><div><span>Subtotal</span><strong>{money(order.subtotal)}</strong></div><div><span>Discount</span><strong>− {money(order.discountAmount)}</strong></div><div><span>Delivery fee</span><strong>{money(order.shippingFee)}</strong></div><div><span>Tax</span><strong>{money(order.taxAmount)}</strong></div><div className="is-total"><span>Grand total</span><strong>{money(order.totalAmount)}</strong></div><div><span>Amount paid</span><strong>{money((paid / 100).toFixed(2))}</strong></div><div><span>Outstanding</span><strong>{money((outstanding / 100).toFixed(2))}</strong></div><div><span>Refunded</span><strong>{money((refunded / 100).toFixed(2))}</strong></div></div></section>
        <section className="admin-panel"><h2>Shipment details</h2><form onSubmit={saveShippingDetails} className="admin-order-form"><label>Carrier<input value={fulfillment.shippingCarrier} maxLength={100} onChange={(event) => setFulfillment((current) => ({ ...current, shippingCarrier: event.target.value }))} placeholder="Carrier, if assigned"/></label><label>Tracking number<input value={fulfillment.trackingNumber} maxLength={150} onChange={(event) => setFulfillment((current) => ({ ...current, trackingNumber: event.target.value }))} placeholder="Tracking reference"/></label><Button type="submit" disabled={saving || (!fulfillment.shippingCarrier && !fulfillment.trackingNumber)}>Save shipment details</Button></form></section>
      </div>

      <section className="admin-panel"><header className="admin-panel-header"><div><h2>Products</h2><p>Historical names, SKUs, images and purchase prices are retained from checkout.</p></div></header><DataTable columns={itemColumns} rows={order.items || []} emptyMessage="This order has no line items."/></section>
      <div className="admin-order-detail-grid">
        <section className="admin-panel"><h2>Payments</h2><DataTable columns={[{ key: "paymentMethod", header: "Method", render: (payment) => payment.paymentMethod.replaceAll("_", " ") }, { key: "amount", header: "Amount", render: (payment) => money(payment.amount) }, { key: "status", header: "Status", render: (payment) => <StatusPill status={payment.status}/> }, { key: "paidAt", header: "Collected", render: (payment) => formatDateTime(payment.paidAt) }, { key: "transactionReference", header: "Reference", render: (payment) => payment.transactionReference || "—" }]} rows={order.payments || []} emptyMessage="No payment records."/></section>
        <section className="admin-panel"><h2>Refund obligations</h2>{order.refundObligations?.length ? <DataTable columns={[{ key: "amount", header: "Amount", render: (item) => money(item.amount) }, { key: "status", header: "Status", render: (item) => <StatusPill status={item.status}/> }, { key: "reason", header: "Reason" }]} rows={order.refundObligations}/> : <p className="admin-muted">No refund obligation is recorded.</p>}<p className="admin-muted">A pending obligation is not a completed refund. Refund execution remains in the payment workflow.</p></section>
      </div>
      <section className="admin-panel"><h2>Order timeline</h2>{timeline.length ? <ol className="admin-order-timeline">{timeline.map((entry, index) => <li key={`${entry.kind}-${entry.createdAt}-${index}`}><span className={`admin-order-timeline-marker is-${entry.kind}`}/><div><strong>{entry.title}</strong><p>{entry.reason || entry.reference || ""}</p><small>{entry.changedByName || "System"} · {formatDateTime(entry.createdAt)}</small></div></li>)}</ol> : <p className="admin-muted">No history is available for this order.</p>}</section>
      <section className="admin-panel"><header className="admin-panel-header"><div><h2>Internal notes</h2><p>Visible only to authorized administrators. Notes are immutable after creation.</p></div></header><form className="admin-order-note-form" onSubmit={addNote}><label>Add internal note<textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={5000} placeholder="Write an internal update for the order team"/></label><Button type="submit" disabled={saving || !note.trim()}><Send size={16}/> Add note</Button></form>{order.internalNotes?.length ? <ul className="admin-order-notes">{order.internalNotes.map((entry) => <li key={entry.id}><p>{entry.note}</p><small>{entry.authorName} · {formatDateTime(entry.createdAt)}</small></li>)}</ul> : <p className="admin-muted">No internal notes yet.</p>}</section>
    </> : <section className="admin-panel"><h2>Order unavailable</h2><p>The order could not be loaded. Refresh or return to the order list.</p><Link className="button" to="/admin/orders">Back to orders</Link></section>}
  </AdminManagementLayout>;
}
