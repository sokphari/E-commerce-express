const productService = require("../services/product.service");

async function listProducts(req, res, next) {
  try {
    const result = await productService.listProducts(req.validated.query);

    res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

async function listAdminProducts(req, res, next) {
  try {
    const result = await productService.listAdminProducts(req.validated.query);

    res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

async function getProductBySlug(req, res, next) {
  try {
    const product = await productService.getProductBySlug(req.validated.params.slug);

    res.status(200).json({
      success: true,
      data: {
        product,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function getAdminProductById(req, res, next) {
  try {
    const product = await productService.getAdminProductById(req.validated.params.id);
    res.status(200).json({ success: true, data: { product } });
  } catch (error) { next(error); }
}

async function getProductRecommendations(req, res, next) {
  try {
    const recentIds = req.validated.query.recentIds
      ? req.validated.query.recentIds.split(",").filter(Boolean)
      : [];
    const recommendations = await productService.getProductRecommendations(
      req.validated.params.slug,
      recentIds
    );

    res.status(200).json({ success: true, data: recommendations });
  } catch (error) {
    next(error);
  }
}

async function findBudgetRecommendations(req, res, next) {
  try {
    const result = await productService.findBudgetRecommendations(req.validated.query);
    res.status(200).json({
      success: true,
      data: {
        budget: result.budget,
        currency: result.currency,
        products: result.data,
      },
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

async function createProduct(req, res, next) {
  try {
    const product = await productService.createProduct(req.validated.body);

    res.status(201).json({
      success: true,
      message: "Product created successfully",
      data: {
        product,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function updateProduct(req, res, next) {
  try {
    const product = await productService.updateProduct(req.validated.params.id, req.validated.body);

    res.status(200).json({
      success: true,
      message: "Product updated successfully",
      data: {
        product,
      },
    });
  } catch (error) {
    next(error);
  }
}

async function archiveProduct(req, res, next) {
  try {
    const product = await productService.archiveProduct(req.validated.params.id);

    res.status(200).json({
      success: true,
      message: "Product archived successfully",
      data: {
        product,
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listProducts,
  listAdminProducts,
  getProductBySlug,
  getAdminProductById,
  getProductRecommendations,
  findBudgetRecommendations,
  createProduct,
  updateProduct,
  archiveProduct,
};
