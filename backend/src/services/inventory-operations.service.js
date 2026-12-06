const { getPagination, buildPaginationMeta } = require("../utils/pagination");
const repository = require("../repositories/inventory-operations.repository");

function apiError(error) {
  if (error.statusCode) {
    const mapped = new Error(error.message);
    mapped.statusCode = error.statusCode;
    return mapped;
  }
  return error;
}

async function listReservations(query) {
  const pagination = getPagination(query);
  const result = await repository.listReservations({
    status: query.status,
    search: query.search,
    limit: pagination.limit,
    offset: pagination.offset,
  });
  return {
    data: result.rows.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      orderNumber: row.order_number,
      orderStatus: row.order_status,
      paymentStatus: row.payment_status,
      orderItemId: row.order_item_id,
      productVariantId: row.product_variant_id,
      productName: row.product_name,
      sku: row.sku,
      variant: [row.color, row.storage].filter(Boolean).join(" · ") || "Standard",
      customerEmail: row.customer_email,
      quantity: Number(row.reserved_quantity),
      status: row.status,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      consumedAt: row.consumed_at,
      releasedAt: row.released_at,
      releaseReason: row.release_reason,
    })),
    pagination: buildPaginationMeta({ page: pagination.page, limit: pagination.limit, total: result.total }),
  };
}

async function expireDueReservations(batchSize = 100) {
  return repository.expireDueReservations(batchSize);
}

async function receiveReturn(input, receivedBy) {
  try { return await repository.receiveReturn({ ...input, receivedBy }); }
  catch (error) { throw apiError(error); }
}

module.exports = { listReservations, expireDueReservations, receiveReturn };
