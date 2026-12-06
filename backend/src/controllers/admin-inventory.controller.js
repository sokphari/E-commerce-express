const variantService = require("../services/product-variant.service");
const inventoryMovementService = require("../services/inventory-movement.service");
const variantRepository = require("../repositories/product-variant.repository");
const operationsService = require("../services/inventory-operations.service");

async function listInventory(req, res, next) {
  try {
    const result = await variantService.listAdminVariants(req.validated.query);
    res.status(200).json({ success: true, data: result.data, pagination: result.pagination });
  } catch (error) { next(error); }
}

async function getInventoryStats(req, res, next) {
  try {
    const stats = await variantRepository.getInventoryStats();
    res.status(200).json({ success: true, data: { stats: {
      totalProducts: Number(stats.total_products), totalVariants: Number(stats.total_variants),
      totalStockUnits: Number(stats.total_stock_units), lowStockVariants: Number(stats.low_stock_variants),
      reservedStockUnits: Number(stats.reserved_stock_units), availableStockUnits: Number(stats.available_stock_units),
      unavailableStockUnits: Number(stats.unavailable_stock_units),
      outOfStockVariants: Number(stats.out_of_stock_variants), reservedStockSupported: true,
      inventoryValuationAvailable: false,
    } } });
  } catch (error) { next(error); }
}

async function listMovements(req, res, next) {
  try {
    const query = req.path === "/adjustments" ? { ...req.validated.query, referenceType: "ADMIN_MANUAL" } : req.validated.query;
    const result = await inventoryMovementService.listMovements(query);
    res.status(200).json({ success: true, data: result.data, pagination: result.pagination });
  } catch (error) { next(error); }
}

async function createAdjustment(req, res, next) {
  try {
    const { variantId, ...input } = req.validated.body;
    const idempotencyKey = req.get("Idempotency-Key");
    if (!idempotencyKey || !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
      const error = new Error("A UUID Idempotency-Key header is required"); error.statusCode = 400; throw error;
    }
    const variant = await variantService.adjustVariantStock(variantId, { ...input, idempotencyKey }, req.user.id);
    res.status(200).json({ success: true, message: "Stock movement recorded", data: { variant } });
  } catch (error) { next(error); }
}

async function listReservations(req, res, next) {
  try {
    const result = await operationsService.listReservations(req.validated.query);
    res.status(200).json({ success: true, data: result.data, pagination: result.pagination });
  } catch (error) { next(error); }
}

async function receiveReturn(req, res, next) {
  try {
    const records = await operationsService.receiveReturn(req.validated.body, req.user.id);
    res.status(201).json({ success: true, message: "Inspected return recorded", data: { returns: records } });
  } catch (error) { next(error); }
}

module.exports = { listInventory, getInventoryStats, listMovements, createAdjustment, listReservations, receiveReturn };
