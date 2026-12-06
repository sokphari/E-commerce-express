const ApiError = require("../utils/api-error");
const { getPagination, buildPaginationMeta } = require("../utils/pagination");
const { sanitizeOrder, sanitizeOrderDetail } = require("../utils/order");
const orderRepository = require("../repositories/order.repository");
const adminOrderOperations = require("../repositories/admin-order-operations.repository");

async function listCustomerOrders(userId, query) {
  const pagination = getPagination(query);
  const { rows, total } = await orderRepository.listOrders({
    userId,
    status: query.status,
    limit: pagination.limit,
    offset: pagination.offset,
  });

  return {
    data: rows.map(sanitizeOrder),
    pagination: buildPaginationMeta({
      page: pagination.page,
      limit: pagination.limit,
      total,
    }),
  };
}

async function listAdminOrders(query) {
  const pagination = getPagination(query);
  const { rows, total } = await orderRepository.listOrders({
    status: query.status,
    lifecycleStatus: query.lifecycleStatus,
    fulfillmentStatus: query.fulfillmentStatus,
    paymentStatus: query.paymentStatus,
    paymentMethod: query.paymentMethod,
    search: query.search,
    createdFrom: query.createdFrom,
    createdTo: query.createdTo,
    sort: query.sort,
    limit: pagination.limit,
    offset: pagination.offset,
  });

  return {
    data: rows.map(sanitizeOrder),
    pagination: buildPaginationMeta({
      page: pagination.page,
      limit: pagination.limit,
      total,
    }),
  };
}

async function getCustomerOrder(userId, orderId) {
  const order = await orderRepository.findOrderByIdForUser(orderId, userId);

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  const items = await orderRepository.listItems(order.id);
  const payments = await orderRepository.listPayments(order.id);
  return sanitizeOrderDetail({ order, items, payments });
}

async function getAdminOrder(orderId) {
  const order = await orderRepository.findOrderById(orderId);

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  const items = await orderRepository.listItems(order.id);
  const payments = await orderRepository.listPayments(order.id);
  const paymentHistory = await orderRepository.listPaymentHistory(order.id);
  const statusHistory = await orderRepository.listStatusHistory(order.id);
  const [notes, refundObligations] = await Promise.all([
    adminOrderOperations.listNotes(order.id),
    orderRepository.listRefundObligations(order.id),
  ]);
  return {
    ...sanitizeOrderDetail({ order, items, payments }),
    statusHistory: statusHistory.map((h) => ({ fromStatus:h.from_status, toStatus:h.to_status, action:h.action, fromLifecycleStatus:h.from_lifecycle_status, toLifecycleStatus:h.to_lifecycle_status, fromFulfillmentStatus:h.from_fulfillment_status, toFulfillmentStatus:h.to_fulfillment_status, reason:h.reason, changedByName:h.actor_name, createdAt:h.created_at })),
    paymentHistory: paymentHistory.map((h) => ({ paymentId:h.payment_id, fromStatus:h.from_status, toStatus:h.to_status, amount:h.amount, reference:h.reference, reason:h.reason, changedByName:h.actor_name || "System", createdAt:h.created_at })),
    internalNotes: notes.map((n) => ({ id:n.id, note:n.note, authorName:n.author_name || n.author_email || "Former administrator", createdAt:n.created_at })),
    refundObligations: refundObligations.map((r) => ({ id:r.id, paymentId:r.payment_id, amount:r.amount, reason:r.reason, status:r.status, createdAt:r.created_at, settledAt:r.settled_at })),
  };
}

async function cancelCustomerOrder(userId, orderId) {
  const order = await orderRepository.findOrderByIdForUser(orderId, userId);

  if (!order) {
    throw new ApiError(404, "Order not found");
  }

  if (!["PENDING", "CONFIRMED"].includes(order.order_status)) {
    throw new ApiError(400, "Order cannot be cancelled at this status");
  }

  const updatedOrder = await orderRepository.cancelOrderAndRestoreStock(order.id, userId);
  return sanitizeOrder(updatedOrder);
}

async function getAdminOrderStats() {
  return orderRepository.getStats();
}

async function getAdminOrderHistory(orderId) {
  const order = await orderRepository.findOrderById(orderId);
  if (!order) throw new ApiError(404, "Order not found");
  const [orderHistory, paymentHistory] = await Promise.all([
    orderRepository.listStatusHistory(orderId),
    orderRepository.listPaymentHistory(orderId),
  ]);
  return {
    order: orderHistory.map((entry) => ({ type: "order", action: entry.action, fromStatus: entry.from_status, toStatus: entry.to_status, fromLifecycleStatus: entry.from_lifecycle_status, toLifecycleStatus: entry.to_lifecycle_status, fromFulfillmentStatus: entry.from_fulfillment_status, toFulfillmentStatus: entry.to_fulfillment_status, reason: entry.reason, actor: entry.actor_name || "System", createdAt: entry.created_at })),
    payments: paymentHistory.map((entry) => ({ type: "payment", paymentId: entry.payment_id, fromStatus: entry.from_status, toStatus: entry.to_status, amount: entry.amount, reference: entry.reference, reason: entry.reason, actor: entry.actor_name || "System", createdAt: entry.created_at })),
  };
}

async function getAdminAvailableActions(orderId) {
  const order = await orderRepository.findOrderById(orderId);
  if (!order) throw new ApiError(404, "Order not found");
  const choices = ["confirm", "process", "pack", "unpack", "deliver", "delivery-failed", "retry-delivery", "return-to-warehouse-pending", "returned-to-warehouse", "complete", "cancel"];
  const available = choices.filter((action) => adminOrderOperations.actionAllowed(order, action));
  if (order.inventory_mode === "RESERVED" && !(await adminOrderOperations.reservationsMatch(orderId))) {
    return available.filter((action) => action !== "confirm");
  }
  return available;
}

async function performAdminOrderAction(orderId, action, adminId, idempotencyKey, body = {}) {
  if (action === "cancel" && !body.reason?.trim()) throw new ApiError(400, "A cancellation reason is required");
  const result = await adminOrderOperations.applyAction({ orderId, action, actorId: adminId, idempotencyKey, body });
  if (!result) throw new ApiError(404, "Order not found");
  return { order: sanitizeOrder(result.order), replayed: result.replayed };
}

async function updateAdminOrderStatus(orderId, status, adminId, reason = null, idempotencyKey) {
  const actionByStatus = { CONFIRMED: "confirm", PROCESSING: "process", SHIPPED: "ship", DELIVERED: "deliver", CANCELLED: "cancel" };
  const action = actionByStatus[status];
  if (!action) throw new ApiError(400, "Direct order status updates are not supported; use an explicit business action");
  return performAdminOrderAction(orderId, action, adminId, idempotencyKey, { reason });
}

async function updateAdminOrderFulfillment(orderId,actorId,input){
  const order=await orderRepository.updateFulfillment(orderId,actorId,input);
  if(!order)throw new ApiError(404,"Order not found");
  return sanitizeOrder(order);
}

async function addAdminOrderNote(orderId, actorId, note) {
  const created = await adminOrderOperations.addNote(orderId, actorId, note);
  if (!created) throw new ApiError(404, "Order not found");
  return { id: created.id, note: created.note, authorName: created.author_name || created.author_email || "Administrator", createdAt: created.created_at };
}

async function getAdminOrderInvoice(orderId) {
  const order = await getAdminOrder(orderId);
  const cents = (value) => Math.round(Number(value || 0) * 100);
  const paidCents = order.payments.filter((payment) => payment.status === "PAID").reduce((sum, payment) => sum + cents(payment.amount), 0);
  const refundedCents = order.payments.filter((payment) => payment.status === "REFUNDED").reduce((sum, payment) => sum + cents(payment.amount), 0);
  return { ...order, amountPaid: (paidCents / 100).toFixed(2), outstandingAmount: (Math.max(0, cents(order.totalAmount) - paidCents) / 100).toFixed(2), refundedAmount: (refundedCents / 100).toFixed(2), invoiceReference: `INV-${order.orderNumber}` };
}

module.exports = {
  listCustomerOrders,
  listAdminOrders,
  getCustomerOrder,
  getAdminOrder,
  cancelCustomerOrder,
  updateAdminOrderStatus,
  updateAdminOrderFulfillment,
  getAdminOrderStats,
  getAdminOrderHistory,
  getAdminAvailableActions,
  performAdminOrderAction,
  addAdminOrderNote,
  getAdminOrderInvoice,
};
