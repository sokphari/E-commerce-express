import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import AdminManagementLayout from "../components/AdminManagementLayout";
import DataTable from "../components/DataTable";
import Notice from "../components/Notice";
import StatusPill from "../components/StatusPill";
import Button from "../components/Button";
import { api } from "../api/client";
import { formatDateTime, money } from "../lib/format";

export default function AdminOrderInvoicePage() {
  const { id } = useParams();
  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.getAdminOrderInvoice(id).then((response) => { if (active) setInvoice(response.data?.invoice || null); })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  const address = invoice?.shippingAddressSnapshot || {};
  const pendingRefund = invoice?.refundObligations?.some((obligation) => obligation.status === "PENDING");
  const columns = [
    { key: "productName", header: "Product" , render: (item) => <span><strong>{item.productName}</strong><small className="admin-cell-subtitle">{item.sku} · {item.variantDescription || "Standard"}</small></span> },
    { key: "quantity", header: "Qty" },
    { key: "unitPrice", header: "Unit price", render: (item) => money(item.unitPrice) },
    { key: "lineTotal", header: "Line total", render: (item) => money(item.lineTotal) },
  ];

  return <AdminManagementLayout title="Invoice preview" actions={<><Link className="button button-secondary" to={`/admin/orders/${id}`}><ArrowLeft size={16}/> Order</Link><Button type="button" onClick={() => window.print()} disabled={!invoice}><Printer size={16}/> Print</Button></>}>
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {loading ? <section className="admin-panel admin-order-loading"><div/><div/><div/></section> : invoice ? <article className="admin-panel admin-invoice-sheet">
      <header className="admin-invoice-header"><div><span className="admin-invoice-brand-mark">P</span><div><strong>PhoneHub</strong><small>Smartphones and everyday technology</small></div></div><div className="admin-invoice-heading"><p className="admin-eyebrow">{pendingRefund ? "Cancellation · refund pending" : Number(invoice.outstandingAmount) === 0 && Number(invoice.amountPaid) > 0 ? "Payment receipt" : "Invoice · balance due"}</p><h2>{invoice.invoiceReference}</h2><p>{formatDateTime(invoice.createdAt)}</p></div></header>
      <div className="admin-invoice-state"><span><b>Order</b><StatusPill status={invoice.orderLifecycleStatus}/></span><span><b>Fulfillment</b><StatusPill status={invoice.fulfillmentStatus}/></span><span><b>Payment</b><StatusPill status={invoice.paymentStatus}/></span></div>
      <section className="admin-invoice-parties"><div><h3>Bill to</h3><strong>{invoice.customerName || "Customer"}</strong><span>{invoice.customerEmail || "—"}</span><span>{invoice.customerPhone || "—"}</span><small>Customer reference: {invoice.userId}</small></div><div><h3>Deliver to</h3><strong>{address.recipientName || invoice.customerName || "—"}</strong><span>{address.phone || invoice.customerPhone || "—"}</span><span>{address.addressLine || address.address_line || "—"}</span><span>{[address.city, address.province, address.postalCode || address.postal_code].filter(Boolean).join(", ")}</span><span>{address.country || ""}</span></div></section>
      <section className="admin-invoice-lines"><DataTable columns={columns} rows={invoice.items || []} emptyMessage="No order items."/></section>
      <section className="admin-invoice-summary"><div><span>Subtotal</span><strong>{money(invoice.subtotal)}</strong></div><div><span>Discount</span><strong>− {money(invoice.discountAmount)}</strong></div><div><span>Delivery fee</span><strong>{money(invoice.shippingFee)}</strong></div>{Number(invoice.taxAmount) > 0 ? <div><span>Tax</span><strong>{money(invoice.taxAmount)}</strong></div> : null}<div className="is-total"><span>Total</span><strong>{money(invoice.totalAmount)}</strong></div><div><span>Amount paid</span><strong>{money(invoice.amountPaid)}</strong></div><div className="is-balance"><span>Outstanding balance</span><strong>{money(invoice.outstandingAmount)}</strong></div></section>
      <section className="admin-invoice-payment"><h3>Payment records</h3>{invoice.payments?.length ? invoice.payments.map((payment) => <div key={payment.id}><span>{payment.paymentMethod.replaceAll("_", " ")} · {payment.transactionReference || "No reference"}</span><span><StatusPill status={payment.status}/> {money(payment.amount)}</span></div>) : <p>No payment has been recorded.</p>}</section>
      <footer className="admin-invoice-footer">This document reflects the order and payment records currently stored by PhoneHub. An unpaid invoice is not a payment receipt.</footer>
    </article> : <section className="admin-panel"><h2>Invoice unavailable</h2><p>Order records could not be loaded for printing.</p><Link className="button" to="/admin/orders">Back to orders</Link></section>}
  </AdminManagementLayout>;
}
