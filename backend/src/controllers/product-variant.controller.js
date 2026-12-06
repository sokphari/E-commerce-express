const variantService = require("../services/product-variant.service");

async function listAdminVariants(req, res, next) {
  try {
    const result = await variantService.listAdminVariants(req.validated.query);

    res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

async function listProductVariants(req, res, next) {
  try {
    const result = await variantService.listProductVariants(
      req.validated.params.productId,
      req.validated.query
    );

    res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

async function createVariant(req, res, next) {
  try {
    const variant = await variantService.createVariant(
      req.validated.params.productId,
      req.validated.body,
      req.user.id
    );

    res.status(201).json({
      success: true,
      message: "Product variant created successfully",
      data: {
        variant,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function adjustVariantStock(req, res, next) {
  try {
    const idempotencyKey = req.get("Idempotency-Key");
    if (!idempotencyKey || !/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
      const error = new Error("A UUID Idempotency-Key header is required"); error.statusCode = 400; throw error;
    }
    const variant = await variantService.adjustVariantStock(req.validated.params.id, { ...req.validated.body, idempotencyKey }, req.user.id);
    res.status(200).json({ success: true, message: "Inventory adjusted and recorded", data: { variant } });
  } catch (error) { next(error); }
}

async function updateVariant(req, res, next) {
  try {
    const variant = await variantService.updateVariant(req.validated.params.id, req.validated.body);

    res.status(200).json({
      success: true,
      message: "Product variant updated successfully",
      data: {
        variant,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function archiveVariant(req, res, next) {
  try {
    const variant = await variantService.archiveVariant(req.validated.params.id);

    res.status(200).json({
      success: true,
      message: "Product variant archived successfully",
      data: {
        variant,
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listAdminVariants,
  listProductVariants,
  createVariant,
  adjustVariantStock,
  updateVariant,
  archiveVariant,
};
