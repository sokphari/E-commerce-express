const ApiError = require("../utils/api-error");
const { sanitizeProduct } = require("../utils/product");
const { createSlug } = require("../utils/slug");
const { getPagination, buildPaginationMeta } = require("../utils/pagination");
const productRepository = require("../repositories/product.repository");
const variantRepository = require("../repositories/product-variant.repository");
const brandRepository = require("../repositories/brand.repository");
const categoryRepository = require("../repositories/category.repository");
const { sanitizeProductVariant } = require("../utils/product-variant");

async function ensureUniqueSlug(slug, currentProductId = null) {
  const existingProduct = await productRepository.findBySlug(slug);

  if (existingProduct && existingProduct.id !== currentProductId) {
    throw new ApiError(409, "Product slug already exists");
  }
}

async function ensureValidBrand(brandId) {
  if (!brandId) return;

  const brand = await brandRepository.findById(brandId);

  if (!brand) {
    throw new ApiError(404, "Brand not found");
  }

  if (brand.status !== "ACTIVE") {
    throw new ApiError(400, "Brand is not active");
  }
}

async function ensureValidCategory(categoryId) {
  if (!categoryId) return;

  const category = await categoryRepository.findById(categoryId);

  if (!category) {
    throw new ApiError(404, "Category not found");
  }

  if (category.status !== "ACTIVE") {
    throw new ApiError(400, "Category is not active");
  }
}

async function listProducts(query) {
  const pagination = getPagination(query);
  const { rows, total } = await productRepository.listProducts({
    search: query.search,
    brandId: query.brandId,
    categoryId: query.categoryId,
    status: "ACTIVE",
    isFeatured: query.isFeatured,
    color: query.color,
    storage: query.storage,
    ram: query.ram,
    minPrice: query.minPrice,
    maxPrice: query.maxPrice,
    availability: query.availability,
    minRating: query.minRating,
    discountedOnly: query.discountedOnly,
    includeDeleted: false,
    sort: query.sort,
    limit: pagination.limit,
    offset: pagination.offset,
  });

  return {
    data: rows.map(sanitizeProduct),
    pagination: buildPaginationMeta({
      page: pagination.page,
      limit: pagination.limit,
      total,
    }),
  };
}

async function listAdminProducts(query) {
  const pagination = getPagination(query);
  const { rows, total } = await productRepository.listProducts({
    search: query.search,
    brandId: query.brandId,
    categoryId: query.categoryId,
    status: query.status,
    isFeatured: query.isFeatured,
    color: query.color,
    storage: query.storage,
    ram: query.ram,
    minPrice: query.minPrice,
    maxPrice: query.maxPrice,
    availability: query.availability,
    minRating: query.minRating,
    discountedOnly: query.discountedOnly,
    includeDeleted: true,
    sort: query.sort,
    limit: pagination.limit,
    offset: pagination.offset,
  });

  return {
    data: rows.map(sanitizeProduct),
    pagination: buildPaginationMeta({
      page: pagination.page,
      limit: pagination.limit,
      total,
    }),
  };
}

async function getProductBySlug(slug) {
  const product = await productRepository.findBySlug(slug);

  if (!product || product.status !== "ACTIVE" || product.deleted_at) {
    throw new ApiError(404, "Product not found");
  }

  const [{ rows }, specifications] = await Promise.all([
    variantRepository.listVariants({
      productId: product.id,
      status: "ACTIVE",
      limit: 100,
      offset: 0,
    }),
    productRepository.listSpecifications(product.id),
  ]);

  return {
    ...sanitizeProduct(product),
    variants: rows.map(sanitizeProductVariant),
    specifications: specifications.map((specification) => ({
      key: specification.spec_key,
      value: specification.spec_value,
    })),
  };
}

async function getAdminProductById(id) {
  const product = await productRepository.findById(id);
  if (!product) throw new ApiError(404, "Product not found");
  const [variantResult, specifications, images] = await Promise.all([
    variantRepository.listVariants({ productId: id, limit: 100, offset: 0 }),
    productRepository.listSpecifications(id),
    productRepository.listImages(id),
  ]);
  return {
    ...sanitizeProduct(product),
    variants: variantResult.rows.map(sanitizeProductVariant),
    specifications: specifications.map(({ spec_key: key, spec_value: value }) => ({ key, value })),
    images: images.map(({ id: imageId, image_url: url, alt_text: altText, is_primary: isPrimary }) => ({ id: imageId, url, altText, isPrimary })),
  };
}

async function getProductRecommendations(slug, recentIds = []) {
  const product = await productRepository.findBySlug(slug);
  if (!product || product.status !== "ACTIVE" || product.deleted_at) {
    throw new ApiError(404, "Product not found");
  }

  const validRecentIds = recentIds
    .filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
    .slice(0, 8)
    .filter((id) => id !== product.id);
  const rows = await productRepository.getRecommendations(product.id, validRecentIds);
  const groups = { related: [], compatible: [], recent: [] };

  for (const row of rows) {
    if (groups[row.recommendation_type]) groups[row.recommendation_type].push(sanitizeProduct(row));
  }

  return {
    relatedProducts: groups.related,
    compatibleAccessories: groups.compatible,
    recentlyViewed: groups.recent,
  };
}

async function findBudgetRecommendations(query) {
  const pagination = getPagination(query);
  const result = await productRepository.findBudgetRecommendations({
    budget: query.budget,
    categoryId: query.categoryId,
    brandId: query.brandId,
    color: query.color,
    storage: query.storage,
    ram: query.ram,
    minRating: query.minRating,
    excludeProductId: query.excludeProductId,
    sort: query.sort,
    limit: pagination.limit,
    offset: pagination.offset,
  });
  const products = result.rows.map((row, index) => ({
    ...sanitizeProduct({
      ...row,
      min_effective_price: row.effective_price,
      total_stock_quantity: row.available_quantity,
      active_variant_count: 1,
    }),
    originalPrice: String(row.original_price),
    effectivePrice: String(row.effective_price),
    remainingBudget: String(row.remaining_budget),
    withinBudget: true,
    inStock: Number(row.available_quantity) > 0,
    availableQuantity: Number(row.available_quantity),
    recommendationLabel: index === 0
      ? "Best Match"
      : query.brandId
        ? "Same Brand"
        : Number(row.discount_amount) > 0
          ? "Best Value"
          : "Within Your Budget",
  }));
  return {
    budget: query.budget,
    currency: "USD",
    data: products,
    pagination: buildPaginationMeta({ page: pagination.page, limit: pagination.limit, total: result.total }),
  };
}

async function createProduct(input) {
  const slug = createSlug(input.slug || input.name);
  await ensureUniqueSlug(slug);
  await ensureValidBrand(input.brandId);
  await ensureValidCategory(input.categoryId);

  const product = await productRepository.createProduct({
    ...input,
    slug,
  });

  if (input.specifications) {
    await productRepository.replaceSpecifications(product.id, input.specifications);
  }
  if (input.images) await productRepository.replaceImages(product.id, input.images);

  return {
    ...sanitizeProduct(product),
    specifications: (input.specifications || []).map(({ key, value }) => ({ key, value })),
    images: (input.images || []).map((image, index) => ({ ...image, isPrimary: index === 0 })),
  };
}

async function updateProduct(id, input) {
  const existingProduct = await productRepository.findById(id);

  if (!existingProduct) {
    throw new ApiError(404, "Product not found");
  }

  const values = { ...input };

  if (input.name || input.slug) {
    values.slug = createSlug(input.slug || input.name);
    await ensureUniqueSlug(values.slug, id);
  }

  if (input.brandId) {
    await ensureValidBrand(input.brandId);
  }

  if (input.categoryId) {
    await ensureValidCategory(input.categoryId);
  }

  const product = await productRepository.updateProduct(id, values);
  if (input.specifications) {
    await productRepository.replaceSpecifications(id, input.specifications);
  }
  if (input.images) await productRepository.replaceImages(id, input.images);
  const specifications = await productRepository.listSpecifications(id);
  const images = await productRepository.listImages(id);
  return {
    ...sanitizeProduct(product),
    specifications: specifications.map(({ spec_key: key, spec_value: value }) => ({ key, value })),
    images: images.map(({ id: imageId, image_url: url, alt_text: altText, is_primary: isPrimary }) => ({ id: imageId, url, altText, isPrimary })),
  };
}

async function archiveProduct(id) {
  const product = await productRepository.archiveProduct(id);

  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  return sanitizeProduct(product);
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
