import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Ban, PackageCheck, ReceiptText, Send } from "lucide-react";
import Button from "../components/Button";
import Notice from "../components/Notice";
import StarRating from "../components/StarRating";
import StatusPill from "../components/StatusPill";
import { api } from "../api/client";
import { formatDateTime, money } from "../lib/format";

export default function OrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewDrafts, setReviewDrafts] = useState({});
  const [reviewingProductId, setReviewingProductId] = useState("");
  const [reviewEligibility, setReviewEligibility] = useState([]);
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentEvidence, setPaymentEvidence] = useState("");

  useEffect(() => {
    let active = true;

    api.getOrder(id)
      .then((response) => {
        if (!active) return;
        setOrder(response.data.order);
        api.getOrderReviewEligibility(id).then((eligible) => { if (active) setReviewEligibility(eligible.data?.items || []); }).catch(() => { if (active) setReviewEligibility([]); });
        setMessage("");
      })
      .catch((error) => {
        if (!active) return;
        setMessage(error.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  function updateReviewDraft(productId, changes) {
    setReviewDrafts((current) => ({
      ...current,
      [productId]: {
        rating: current[productId]?.rating || 5,
        comment: current[productId]?.comment || "",
        ...changes,
      },
    }));
  }

  async function submitReview(item) {
    const draft = reviewDrafts[item.id] || { rating: 5, title: "", comment: "" };

    try {
      setReviewingProductId(item.productId);
      await api.createReview(item.productId, {
        orderItemId: item.id,
        rating: draft.rating,
        title: draft.title.trim() || undefined,
        comment: draft.comment.trim(),
      });
      setMessage("Review submitted. Its moderation status is shown in your review history.");
      setReviewDrafts((current) => ({
        ...current,
        [item.id]: { rating: 5, title: "", comment: "" },
      }));
      const eligible = await api.getOrderReviewEligibility(id);
      setReviewEligibility(eligible.data?.items || []);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setReviewingProductId("");
    }
  }

  async function cancelOrder() {
    try {
      setSaving(true);
      const response = await api.cancelOrder(id);
      setOrder(response.data.order);
      setMessage("Order cancelled.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function submitTransferReference(payment) {
    if (!paymentReference.trim()) { setMessage("Enter the bank transaction reference."); return; }
    try {
      setSaving(true);
      await api.submitPaymentReference(payment.id, { reference: paymentReference.trim(), amount: payment.amount, currency: payment.currency || "USD", evidenceReference: paymentEvidence.trim() || undefined });
      const response = await api.getOrder(id);
      setOrder(response.data.order);
      setPaymentReference(""); setPaymentEvidence("");
      setMessage("Transfer reference submitted. Payment remains pending until the store verifies it against the bank record.");
    } catch (error) { setMessage(error.message); }
    finally { setSaving(false); }
  }

  const canCancel = order && ["PENDING", "CONFIRMED"].includes(order.orderStatus);
  return (
    <section className="checkout-page">
      <Link className="back-link" to="/orders"><ArrowLeft size={16} /> Back to orders</Link>
      {message ? <Notice>{message}</Notice> : null}

      {loading ? (
        <div className="cart-card skeleton" />
      ) : order ? (
        <div className="checkout-layout">
          <div className="checkout-main">
            <section className="cart-card checkout-section">
              <div className="section-heading"><PackageCheck size={22} className="text-brand" /><h1>{order.orderNumber}</h1></div>
              <p className="muted">Created {formatDateTime(order.createdAt)}</p>
              <div className="flex flex-wrap gap-3">
                <StatusPill status={order.orderStatus} />
                <StatusPill status={order.paymentStatus} />
                {order.fulfillmentStatus && order.fulfillmentStatus !== "UNFULFILLED" ? <StatusPill status={order.fulfillmentStatus} /> : null}
              </div>
              {order.fulfillmentStatus && order.fulfillmentStatus !== "UNFULFILLED" ? <Link className="button button-secondary order-tracking-link" to={`/orders/${id}/tracking`}><PackageCheck size={16}/> Track delivery</Link> : null}
              {canCancel ? <Button variant="danger" type="button" disabled={saving} onClick={cancelOrder}><Ban size={18} /> Cancel order</Button> : null}
              {order.fulfillmentStatus === "DELIVERED" ? <Button variant="secondary" to={`/account/returns/create/${id}`}>Request a return</Button> : null}
            </section>

            <section className="cart-card checkout-section" id="reviews">
              <h2>Items</h2>
              {order.fulfillmentStatus === "DELIVERED" ? <p className="muted">You can submit one review for each delivered order item.</p> : <p className="muted">Review forms appear after this order is delivered.</p>}
              <div className="cart-items-panel">
                {order.items?.map((item) => (
                  <article className="cart-item" key={item.id}>
                    <div className="cart-item-image" aria-hidden="true">{item.productName?.slice(0, 2).toUpperCase()}</div>
                    <div className="cart-item-copy">
                      <h2>{item.productName}</h2>
                      <p>{item.variantDescription || item.sku}</p>
                    </div>
                    <strong>x {item.quantity}</strong>
                    <div className="cart-item-total">
                      <strong>{money(item.lineTotal)}</strong>
                      <small>{money(item.unitPrice)} each</small>
                    </div>
                    {reviewEligibility.some((eligible) => eligible.order_item_id === item.id && eligible.eligible) ? (
                      <div className="review-form-row">
                        <StarRating
                          value={reviewDrafts[item.id]?.rating || 5}
                          onChange={(rating) => updateReviewDraft(item.id, { rating })}
                          ariaLabel={`Review rating for ${item.productName}`}
                        />
                        <input maxLength={120} value={reviewDrafts[item.id]?.title || ""} onChange={(event) => updateReviewDraft(item.id, { title: event.target.value })} placeholder="Review title (optional)" />
                        <textarea
                          value={reviewDrafts[item.id]?.comment || ""}
                          onChange={(event) => updateReviewDraft(item.id, { comment: event.target.value })}
                          rows={3}
                          maxLength={2000}
                          required
                          placeholder="Share your experience with this product"
                        />
                        <Button type="button" disabled={reviewingProductId === item.id} onClick={() => submitReview(item)}>
                          <Send size={16} /> Submit review
                        </Button>
                      </div>
                    ) : reviewEligibility.some((eligible) => eligible.order_item_id === item.id && eligible.review_id) ? <p className="muted">A review has already been submitted for this purchase. <Link to="/account/reviews">View your reviews</Link></p> : null}
                  </article>
                ))}
              </div>
            </section>
          </div>

          <aside className="cart-card order-summary">
            <ReceiptText size={24} className="text-brand" />
            <h2>Payment</h2>
            <div className="summary-line"><span>Subtotal</span><strong>{money(order.subtotal)}</strong></div>
            <div className="summary-line"><span>Shipping</span><strong>{money(order.shippingFee)}</strong></div>
            <div className="summary-line"><span>Tax</span><strong>{money(order.taxAmount)}</strong></div>
            <div className="summary-line total"><span>Total</span><strong>{money(order.totalAmount)}</strong></div>
            {order.payments?.map((payment) => (
              <div className="payment-note" key={payment.id}>
                <strong>{payment.paymentMethod.replaceAll("_", " ")}</strong>
                <StatusPill status={payment.transactionStatus || payment.status} />
                {payment.paymentMethod === "BANK_TRANSFER" && ["PENDING","REJECTED"].includes(payment.transactionStatus) ? <div className="order-payment-reference"><p>Transfer {money(payment.amount,payment.currency)}. Enter the bank reference; the store will verify the actual transaction.</p><label>Bank transaction reference<input value={paymentReference} onChange={e=>setPaymentReference(e.target.value)} maxLength={150} placeholder="Reference shown by your bank"/></label><label>Evidence reference (optional)<input value={paymentEvidence} onChange={e=>setPaymentEvidence(e.target.value)} maxLength={500} placeholder="Secure upload is not available yet"/></label><Button disabled={saving} onClick={()=>submitTransferReference(payment)}>Submit for verification</Button></div>:null}
                {payment.transactionStatus === "SUCCEEDED" ? <Link to={`/payments/${payment.id}/receipt`}>Print payment receipt</Link>:null}
              </div>
            ))}
          </aside>
        </div>
      ) : (
        <div className="simple-panel empty-state">
          <h2>Order not found</h2>
          <Button to="/orders">Back to orders</Button>
        </div>
      )}
    </section>
  );
}
