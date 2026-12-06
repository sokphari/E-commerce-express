function sanitizeOrder(order) {
  if (!order) return null;

  return {
    id: order.id,
    userId: order.user_id,
    orderNumber: order.order_number,
    shippingAddressSnapshot: order.shipping_address_snapshot,
    subtotal: order.subtotal,
    discountAmount: order.discount_amount,
    shippingFee: order.shipping_fee,
    taxAmount: order.tax_amount,
    totalAmount: order.total_amount,
    paymentStatus: order.payment_status,
    orderStatus: order.order_status,
    orderLifecycleStatus: order.lifecycle_status || (order.order_status === "SHIPPED" || order.order_status === "DELIVERED" ? "PROCESSING" : order.order_status),
    fulfillmentStatus: order.fulfillment_status || (order.order_status === "DELIVERED" ? "DELIVERED" : order.order_status === "SHIPPED" ? "SHIPPED" : order.order_status === "PROCESSING" ? "PREPARING" : "UNFULFILLED"),
    inventoryMode: order.inventory_mode,
    notes: order.notes,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    customerName: order.customer_name,
    customerEmail: order.customer_email,
    customerPhone: order.customer_phone,
    itemCount: order.item_count,
    totalQuantity: order.total_quantity,
    paymentMethod: order.payment_method,
    shippingCarrier: order.shipping_carrier,
    trackingNumber: order.tracking_number,
  };
}

function sanitizeOrderItem(item) {
  return {
    id: item.id,
    orderId: item.order_id,
    productId: item.product_id,
    productVariantId: item.product_variant_id,
    productName: item.product_name,
    sku: item.sku,
    variantDescription: item.variant_description,
    unitPrice: item.unit_price,
    quantity: item.quantity,
    lineTotal: item.line_total,
    imageUrl: item.image_url,
    reservationStatus: item.reservation_status || (item.inventory_mode === "LEGACY_DEDUCTED" ? "LEGACY_DEDUCTED" : "NONE"),
    activeReservedQuantity: Number(item.active_reserved_quantity || 0),
    consumedReservedQuantity: Number(item.consumed_reserved_quantity || 0),
  };
}

function sanitizePayment(payment) {
  if (!payment) return null;

  return {
    id: payment.id,
    orderId: payment.order_id,
    paymentReference: payment.payment_reference,
    paymentMethod: payment.payment_method,
    transactionReference: payment.transaction_reference,
    externalReference: payment.external_reference,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    transactionStatus: payment.transaction_status,
    verificationStatus: payment.verification_status,
    paidAt: payment.paid_at,
    createdAt: payment.created_at,
    updatedAt: payment.updated_at,
    customerName: payment.first_name ? `${payment.first_name} ${payment.last_name || ""}`.trim() : null,
    customerEmail: payment.email,
  };
}

function sanitizeOrderDetail({ order, items = [], payments = [] }) {
  return {
    ...sanitizeOrder(order),
    items: items.map(sanitizeOrderItem),
    payments: payments.map(sanitizePayment),
  };
}

module.exports = {
  sanitizeOrder,
  sanitizeOrderItem,
  sanitizePayment,
  sanitizeOrderDetail,
};
