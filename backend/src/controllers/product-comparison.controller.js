const comparisonService = require('../services/product-comparison.service');
const productRepository = require('../repositories/product.repository');
const categoryRepository = require('../repositories/category.repository');
const ApiError = require('../utils/api-error');

async function compare(req, res, next) {
  try {
    const result = await comparisonService.compare(req.validated.body.items, req.validated.body.budget);
    res.status(200).json({ success: true, data: result });
  } catch (error) { next(error); }
}

async function listAttributes(req, res, next) {
  try {
    if (!await categoryRepository.findById(req.validated.params.categoryId)) throw new ApiError(404, 'Category not found');
    const rows = await productRepository.listCategoryComparisonAttributes(req.validated.params.categoryId);
    res.status(200).json({ success: true, data: rows });
  } catch (error) { next(error); }
}

async function createAttribute(req, res, next) {
  try {
    if (!await categoryRepository.findById(req.validated.params.categoryId)) throw new ApiError(404, 'Category not found');
    const row = await productRepository.createCategoryComparisonAttribute(req.validated.params.categoryId, req.validated.body);
    res.status(201).json({ success: true, data: row });
  } catch (error) { next(error); }
}

async function updateAttribute(req, res, next) {
  try {
    const { categoryId, id } = req.validated.params;
    const row = await productRepository.updateCategoryComparisonAttribute(categoryId, id, req.validated.body);
    if (!row) throw new ApiError(404, 'Comparison attribute not found');
    res.status(200).json({ success: true, data: row });
  } catch (error) { next(error); }
}

async function deleteAttribute(req, res, next) {
  try {
    const removed = await productRepository.deleteCategoryComparisonAttribute(req.validated.params.categoryId, req.validated.params.id);
    if (!removed) throw new ApiError(404, 'Comparison attribute not found');
    res.status(200).json({ success: true, message: 'Comparison attribute removed' });
  } catch (error) { next(error); }
}

module.exports = { compare, listAttributes, createAttribute, updateAttribute, deleteAttribute };
