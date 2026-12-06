const orderService = require("../services/order.service");

async function listCustomerOrders(req, res, next) {
  try {
    const result = await orderService.listCustomerOrders(req.user.id, req.validated.query);

    res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

async function listAdminOrders(req, res, next) {
  try {
    const result = await orderService.listAdminOrders(req.validated.query);

    res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

async function getAdminOrderStats(req, res, next) {
  try { res.status(200).json({ success: true, data: { stats: await orderService.getAdminOrderStats() } }); }
  catch (error) { next(error); }
}

async function getAdminOrderHistory(req, res, next) {
  try { res.status(200).json({ success: true, data: { history: await orderService.getAdminOrderHistory(req.validated.params.id) } }); }
  catch (error) { next(error); }
}

async function getCustomerOrder(req, res, next) {
  try {
    const order = await orderService.getCustomerOrder(req.user.id, req.validated.params.id);

    res.status(200).json({
      success: true,
      data: {
        order,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getAdminOrder(req, res, next) {
  try {
    const order = await orderService.getAdminOrder(req.validated.params.id);

    res.status(200).json({
      success: true,
      data: {
        order,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function cancelCustomerOrder(req, res, next) {
  try {
    const order = await orderService.cancelCustomerOrder(req.user.id, req.validated.params.id);

    res.status(200).json({
      success: true,
      message: "Order cancelled successfully",
      data: {
        order,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function updateAdminOrderStatus(req, res, next) {
  try {
    const order = await orderService.updateAdminOrderStatus(
      req.validated.params.id,
      req.validated.body.status,
      req.user.id,
      req.validated.body.reason,
      requireIdempotencyKey(req)
    );

    res.status(200).json({
      success: true,
      message: "Order status updated successfully",
      data: order,
    });
  } catch (error) {
    next(error);
  }
}

function requireIdempotencyKey(req) {
  const key = req.get("Idempotency-Key");
  if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
    const error = new Error("A UUID Idempotency-Key header is required"); error.statusCode = 400; throw error;
  }
  return key;
}

async function performAdminOrderAction(req, res, next) {
  try {
    const idempotencyKey = requireIdempotencyKey(req);
    const result = await orderService.performAdminOrderAction(req.validated.params.id, req.validated.params.action, req.user.id, idempotencyKey, req.validated.body);
    res.status(200).json({ success: true, replayed: result.replayed, message: result.replayed ? "Original order action result returned" : "Order action completed", data: { order: result.order } });
  } catch (error) { next(error); }
}

async function getAdminOrderAvailableActions(req, res, next) {
  try { res.status(200).json({ success: true, data: { actions: await orderService.getAdminAvailableActions(req.validated.params.id) } }); }
  catch (error) { next(error); }
}

async function addAdminOrderNote(req, res, next) {
  try { res.status(201).json({ success: true, message: "Internal note added", data: { note: await orderService.addAdminOrderNote(req.validated.params.id, req.user.id, req.validated.body.note) } }); }
  catch (error) { next(error); }
}

async function getAdminOrderInvoice(req, res, next) {
  try { res.status(200).json({ success: true, data: { invoice: await orderService.getAdminOrderInvoice(req.validated.params.id) } }); }
  catch (error) { next(error); }
}

async function updateAdminOrderFulfillment(req,res,next){
  try { const order=await orderService.updateAdminOrderFulfillment(req.validated.params.id,req.user.id,req.validated.body); res.status(200).json({success:true,message:"Fulfillment details updated",data:{order}}); }
  catch(error){next(error);}
}

module.exports = {
  listCustomerOrders,
  listAdminOrders,
  getAdminOrderStats,
  getAdminOrderHistory,
  getCustomerOrder,
  getAdminOrder,
  cancelCustomerOrder,
  updateAdminOrderStatus,
  performAdminOrderAction,
  getAdminOrderAvailableActions,
  addAdminOrderNote,
  getAdminOrderInvoice,
  updateAdminOrderFulfillment,
};
