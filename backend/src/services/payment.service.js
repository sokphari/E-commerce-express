const ApiError = require("../utils/api-error");
const { getPagination, buildPaginationMeta } = require("../utils/pagination");
const { sanitizePayment } = require("../utils/order");
const paymentRepository = require("../repositories/payment.repository");

function enrichPayment(payment) {
  const sanitized = sanitizePayment(payment);
  if (!sanitized) return null;

  return {
    ...sanitized,
    orderNumber: payment.order_number,
    customerName: sanitized.customerName,
    customerEmail: sanitized.customerEmail,
  };
}

async function listPayments(query) {
  const pagination = getPagination(query);
  const { rows, total } = await paymentRepository.listPayments({
    orderId: query.orderId,
    status: query.status,
    paymentMethod: query.paymentMethod,
    search: query.search,
    createdFrom: query.createdFrom,
    createdTo: query.createdTo,
    sort: query.sort,
    limit: pagination.limit,
    offset: pagination.offset,
  });

  return {
    data: rows.map(enrichPayment),
    pagination: buildPaginationMeta({
      page: pagination.page,
      limit: pagination.limit,
      total,
    }),
  };
}

async function getPayment(id) {
  const payment = await paymentRepository.findById(id);

  if (!payment) {
    throw new ApiError(404, "Payment not found");
  }

  return { ...enrichPayment(payment), history: await paymentRepository.listAuditHistory(id) };
}

async function updatePaymentStatus(id, input, changedBy) {
  let payment;
  try { payment = await paymentRepository.updateStatus(id, { ...input, changedBy }); }
  catch (error) { if (error.statusCode) throw new ApiError(error.statusCode, error.message); throw error; }

  if (!payment) {
    throw new ApiError(404, "Payment not found");
  }

  return enrichPayment(payment);
}

module.exports = {
  listPayments,
  getPayment,
  updatePaymentStatus,
};
