const pool = require("../config/database");
const effectivePrice = (alias) => `CASE WHEN ${alias}.sale_price IS NOT NULL AND (${alias}.sale_price_expires_at IS NULL OR ${alias}.sale_price_expires_at > NOW()) THEN ${alias}.sale_price ELSE ${alias}.price END`;

const productSelect = `
  p.id,
  p.brand_id,
  p.category_id,
  p.name,
  p.slug,
  p.short_description,
  p.description,
  p.manufacturer_url,
  p.base_price,
  p.status,
  p.is_featured,
  p.created_at,
  p.updated_at,
  p.deleted_at,
  COALESCE((SELECT rs.review_count FROM review_rating_summaries rs WHERE rs.product_id=p.id),0)::int AS review_count,
  (SELECT CASE WHEN rs.review_count=0 THEN NULL ELSE ROUND(rs.rating_sum::numeric/rs.review_count,2) END FROM review_rating_summaries rs WHERE rs.product_id=p.id) AS average_rating,
  variant_stats.min_effective_price,
  variant_stats.max_effective_price,
  variant_stats.total_stock_quantity,
  variant_stats.active_variant_count,
  b.name AS brand_name,
  b.slug AS brand_slug,
  c.name AS category_name,
  c.slug AS category_slug,
  (
    SELECT image_url
    FROM product_images
    WHERE product_id = p.id
    ORDER BY is_primary DESC, sort_order ASC, created_at ASC
    LIMIT 1
  ) AS image_url
`;

function getSortClause(sort) {
  const sortMap = {
    newest: "p.created_at DESC",
    price_asc: "COALESCE(variant_stats.min_effective_price, p.base_price) ASC",
    price_desc: "COALESCE(variant_stats.min_effective_price, p.base_price) DESC",
    name_asc: "p.name ASC",
    name_desc: "p.name DESC",
    rating_high: "COALESCE((SELECT rs.rating_sum::numeric/NULLIF(rs.review_count,0) FROM review_rating_summaries rs WHERE rs.product_id=p.id),0) DESC,p.created_at DESC",
    rating_low: "CASE WHEN COALESCE((SELECT rs.review_count FROM review_rating_summaries rs WHERE rs.product_id=p.id),0)=0 THEN 1 ELSE 0 END,COALESCE((SELECT rs.rating_sum::numeric/NULLIF(rs.review_count,0) FROM review_rating_summaries rs WHERE rs.product_id=p.id),0) ASC,p.created_at DESC",
  };

  return sortMap[sort] || sortMap.newest;
}

async function listProducts({
  search,
  brandId,
  categoryId,
  status,
  isFeatured,
  color,
  storage,
  ram,
  minPrice,
  maxPrice,
  availability,
  minRating,
  discountedOnly,
  includeDeleted,
  sort,
  limit,
  offset,
}) {
  const values = [];
  const conditions = [];

  if (!includeDeleted) {
    conditions.push("p.deleted_at IS NULL");
  }

  if (search) {
    values.push(`%${search}%`);
    conditions.push(`(p.name ILIKE $${values.length} OR p.short_description ILIKE $${values.length})`);
  }

  if (brandId) {
    values.push(brandId);
    conditions.push(`p.brand_id = $${values.length}`);
  }

  if (categoryId) {
    values.push(categoryId);
    conditions.push(`p.category_id = $${values.length}`);
  }

  if (status) {
    values.push(status);
    conditions.push(`p.status = $${values.length}`);
  }

  if (typeof isFeatured === "boolean") {
    values.push(isFeatured);
    conditions.push(`p.is_featured = $${values.length}`);
  }

  const variantConditions = ["filter_variants.status = 'ACTIVE'"];
  const addVariantCondition = (condition, value) => {
    values.push(value);
    variantConditions.push(condition(values.length));
  };
  if (color) addVariantCondition((n) => `filter_variants.color ILIKE $${n}`, `%${color}%`);
  if (storage) addVariantCondition((n) => `filter_variants.storage ILIKE $${n}`, `%${storage}%`);
  if (ram) addVariantCondition((n) => `filter_variants.ram ILIKE $${n}`, `%${ram}%`);
  if (minPrice !== undefined) addVariantCondition((n) => `${effectivePrice("filter_variants")} >= $${n}::numeric`, minPrice);
  if (maxPrice !== undefined) addVariantCondition((n) => `${effectivePrice("filter_variants")} <= $${n}::numeric`, maxPrice);
  if (discountedOnly === true) variantConditions.push(`filter_variants.sale_price IS NOT NULL AND (filter_variants.sale_price_expires_at IS NULL OR filter_variants.sale_price_expires_at > NOW()) AND filter_variants.sale_price < filter_variants.price`);
  if (discountedOnly === false) variantConditions.push(`(filter_variants.sale_price IS NULL OR filter_variants.sale_price_expires_at <= NOW() OR filter_variants.sale_price >= filter_variants.price)`);
  if (variantConditions.length > 1) conditions.push(`EXISTS (SELECT 1 FROM product_variants filter_variants WHERE filter_variants.product_id = p.id AND ${variantConditions.join(" AND ")})`);

  if (minRating !== undefined) {
    values.push(minRating);
    conditions.push(`COALESCE((SELECT rs.rating_sum::numeric / NULLIF(rs.review_count, 0) FROM review_rating_summaries rs WHERE rs.product_id = p.id), 0) >= $${values.length}`);
  }

  if (availability === "in_stock") {
    conditions.push(`
      EXISTS (
        SELECT 1
        FROM product_variants filter_variants
        WHERE filter_variants.product_id = p.id
          AND filter_variants.status = 'ACTIVE'
          AND filter_variants.stock_quantity - filter_variants.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = filter_variants.id AND r.status = 'ACTIVE'), 0) > 0
      )
    `);
  }

  if (availability === "out_of_stock") {
    conditions.push(`
      NOT EXISTS (
        SELECT 1
        FROM product_variants filter_variants
        WHERE filter_variants.product_id = p.id
          AND filter_variants.status = 'ACTIVE'
          AND filter_variants.stock_quantity - filter_variants.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = filter_variants.id AND r.status = 'ACTIVE'), 0) > 0
      )
    `);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  values.push(limit);
  const limitPlaceholder = `$${values.length}`;
  values.push(offset);
  const offsetPlaceholder = `$${values.length}`;

  const result = await pool.query(
    `
      SELECT ${productSelect}, COUNT(*) OVER()::int AS total_count
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (
        SELECT
          MIN(${effectivePrice("v")}) AS min_effective_price,
          MAX(${effectivePrice("v")}) AS max_effective_price,
          COALESCE(SUM(v.stock_quantity - v.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'), 0)), 0)::int AS total_stock_quantity,
          COUNT(*)::int AS active_variant_count
        FROM product_variants v
        WHERE v.product_id = p.id
          AND v.status = 'ACTIVE'
      ) variant_stats ON true
      ${whereClause}
      ORDER BY ${getSortClause(sort)}
      LIMIT ${limitPlaceholder}
      OFFSET ${offsetPlaceholder}
    `,
    values
  );

  return {
    rows: result.rows,
    total: result.rows[0]?.total_count || 0,
  };
}

async function findBudgetRecommendations({ budget, categoryId, brandId, color, storage, ram, minRating, excludeProductId, sort = "best_match", limit = 20, offset = 0 }) {
  const values = [budget];
  const filters = [];
  const add = (sql, value) => { values.push(value); filters.push(sql(values.length)); };
  if (categoryId) add((n) => `p.category_id = $${n}`, categoryId);
  if (brandId) add((n) => `p.brand_id = $${n}`, brandId);
  if (excludeProductId) add((n) => `p.id <> $${n}`, excludeProductId);
  if (color) add((n) => `v.color ILIKE $${n}`, `%${color}%`);
  if (storage) add((n) => `v.storage ILIKE $${n}`, `%${storage}%`);
  if (ram) add((n) => `v.ram ILIKE $${n}`, `%${ram}%`);
  if (minRating !== undefined) add((n) => `COALESCE(rs.rating_sum::numeric / NULLIF(rs.review_count, 0), 0) >= $${n}`, minRating);
  values.push(limit, offset);
  const limitPlaceholder = `$${values.length - 1}`;
  const offsetPlaceholder = `$${values.length}`;
  const price = effectivePrice("v");
  const order = sort === "closest_price"
    ? "effective_price DESC, average_rating DESC NULLS LAST, id ASC"
    : "average_rating DESC NULLS LAST, review_count DESC, discount_amount DESC, effective_price DESC, name ASC, id ASC";

  const result = await pool.query(`
    WITH ranked_products AS (
      SELECT DISTINCT ON (p.id) p.id, p.brand_id, p.category_id, p.name, p.slug, p.short_description, p.base_price, p.is_featured,
        b.name AS brand_name, b.slug AS brand_slug, c.name AS category_name, c.slug AS category_slug,
        (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order, pi.created_at LIMIT 1) AS image_url,
        COALESCE(rs.review_count, 0)::int AS review_count,
        CASE WHEN COALESCE(rs.review_count, 0) = 0 THEN NULL ELSE ROUND(rs.rating_sum::numeric / rs.review_count, 2) END AS average_rating,
        v.price AS original_price, ${price} AS effective_price,
        (v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.quantity, 0))::int AS available_quantity,
        GREATEST(v.price - ${price}, 0)::numeric(12,2) AS discount_amount,
        ($1::numeric - ${price})::numeric(12,2) AS remaining_budget
      FROM products p
      JOIN product_variants v ON v.product_id = p.id AND v.status = 'ACTIVE'
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN review_rating_summaries rs ON rs.product_id = p.id
      LEFT JOIN LATERAL (SELECT COALESCE(SUM(ir.reserved_quantity), 0)::int AS quantity FROM inventory_reservations ir WHERE ir.product_variant_id = v.id AND ir.status = 'ACTIVE') reserved ON TRUE
      WHERE p.status = 'ACTIVE' AND p.deleted_at IS NULL
        AND (v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.quantity, 0)) > 0
        AND ${price} <= $1::numeric
        ${filters.length ? `AND ${filters.join(" AND ")}` : ""}
      ORDER BY p.id, ${price} ASC, v.price ASC, v.id ASC
    ),
    matching_products AS (
      SELECT ranked_products.*, COUNT(*) OVER()::int AS total_count FROM ranked_products
    )
    SELECT * FROM matching_products
    ORDER BY ${order}
    LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}
  `, values);

  return { rows: result.rows, total: result.rows[0]?.total_count || 0 };
}

async function findById(id) {
  const result = await pool.query(
    `
      SELECT ${productSelect}
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (
        SELECT
          MIN(${effectivePrice("v")}) AS min_effective_price,
          MAX(${effectivePrice("v")}) AS max_effective_price,
          COALESCE(SUM(v.stock_quantity - v.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'), 0)), 0)::int AS total_stock_quantity,
          COUNT(*)::int AS active_variant_count
        FROM product_variants v
        WHERE v.product_id = p.id
          AND v.status = 'ACTIVE'
      ) variant_stats ON true
      WHERE p.id = $1
    `,
    [id]
  );

  return result.rows[0] || null;
}

async function findBySlug(slug) {
  const result = await pool.query(
    `
      SELECT ${productSelect}
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (
        SELECT
          MIN(${effectivePrice("v")}) AS min_effective_price,
          MAX(${effectivePrice("v")}) AS max_effective_price,
          COALESCE(SUM(v.stock_quantity - v.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'), 0)), 0)::int AS total_stock_quantity,
          COUNT(*)::int AS active_variant_count
        FROM product_variants v
        WHERE v.product_id = p.id
          AND v.status = 'ACTIVE'
      ) variant_stats ON true
      WHERE p.slug = $1
    `,
    [slug]
  );

  return result.rows[0] || null;
}

async function getRecommendations(productId, recentProductIds = []) {
  const result = await pool.query(
    `
      WITH current_product AS (
        SELECT
          p.id,
          p.slug,
          p.name,
          p.brand_id,
          p.category_id,
          c.parent_id AS category_parent_id,
          c.name AS category_name,
          c.slug AS category_slug,
          b.name AS brand_name,
          COALESCE(price_stats.min_price, p.base_price)::numeric AS current_price,
          ARRAY[
            lower(p.slug),
            lower(trim(p.name))
          ]::text[] || COALESCE((
            SELECT array_agg(lower(trim(ps.spec_value)))
            FROM product_specifications ps
            WHERE ps.product_id = p.id
              AND lower(regexp_replace(ps.spec_key, '[^a-z]', '', 'g')) IN ('model', 'modelname', 'modelnumber')
          ), ARRAY[]::text[]) AS compatibility_keys
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN categories parent_category ON parent_category.id = c.parent_id
        LEFT JOIN brands b ON b.id = p.brand_id
        LEFT JOIN LATERAL (
          SELECT MIN(${effectivePrice("v")}) AS min_price
          FROM product_variants v
          WHERE v.product_id = p.id AND v.status = 'ACTIVE'
        ) price_stats ON true
        WHERE p.id = $1 AND p.status = 'ACTIVE' AND p.deleted_at IS NULL
      ),
      active_products AS (
        SELECT
          p.id, p.brand_id, p.category_id, p.name, p.slug, p.short_description,
          p.description, p.base_price, p.status, p.is_featured, p.created_at,
          p.updated_at, p.deleted_at, p.manufacturer_url,
          COALESCE(price_stats.min_effective_price, p.base_price)::numeric AS min_effective_price,
          COALESCE(price_stats.max_effective_price, p.base_price)::numeric AS max_effective_price,
          price_stats.total_stock_quantity, price_stats.active_variant_count,
          b.name AS brand_name, b.slug AS brand_slug,
          c.name AS category_name, c.slug AS category_slug, c.parent_id AS category_parent_id,
          parent_category.name AS parent_category_name, parent_category.slug AS parent_category_slug,
          (SELECT image_url FROM product_images WHERE product_id = p.id
            ORDER BY is_primary DESC, sort_order ASC, created_at ASC LIMIT 1) AS image_url
        FROM products p
        LEFT JOIN brands b ON b.id = p.brand_id
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN categories parent_category ON parent_category.id = c.parent_id
        LEFT JOIN LATERAL (
          SELECT MIN(${effectivePrice("v")}) AS min_effective_price,
            MAX(${effectivePrice("v")}) AS max_effective_price,
            COALESCE(SUM(v.stock_quantity - v.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = v.id AND r.status = 'ACTIVE'), 0)), 0)::int AS total_stock_quantity,
            COUNT(*)::int AS active_variant_count
          FROM product_variants v
          WHERE v.product_id = p.id AND v.status = 'ACTIVE'
        ) price_stats ON true
        WHERE p.status = 'ACTIVE' AND p.deleted_at IS NULL
      ),
      related AS (
        SELECT candidate.*, 'related'::text AS recommendation_type,
          ROW_NUMBER() OVER (ORDER BY
            CASE
              WHEN candidate.category_id = current_product.category_id THEN 100
              WHEN candidate.category_parent_id = current_product.category_id
                OR candidate.category_id = current_product.category_parent_id
                OR (candidate.category_parent_id IS NOT NULL
                  AND candidate.category_parent_id = current_product.category_parent_id) THEN 70
              ELSE 0
            END
            + CASE WHEN candidate.brand_id = current_product.brand_id THEN 30 ELSE 0 END
            + CASE WHEN current_product.current_price > 0 AND candidate.min_effective_price
              BETWEEN current_product.current_price * 0.7 AND current_product.current_price * 1.3 THEN 20 ELSE 0 END DESC,
            candidate.created_at DESC
          ) AS recommendation_rank
        FROM active_products candidate
        CROSS JOIN current_product
        WHERE candidate.id <> current_product.id
          AND (
            candidate.category_id = current_product.category_id
            OR candidate.category_parent_id = current_product.category_id
            OR candidate.category_id = current_product.category_parent_id
            OR (candidate.category_parent_id IS NOT NULL
              AND candidate.category_parent_id = current_product.category_parent_id)
            OR candidate.brand_id = current_product.brand_id
            OR (current_product.current_price > 0 AND candidate.min_effective_price
              BETWEEN current_product.current_price * 0.7 AND current_product.current_price * 1.3)
          )
      ),
      compatible AS (
        SELECT candidate.*, 'compatible'::text AS recommendation_type,
          ROW_NUMBER() OVER (ORDER BY candidate.category_name, candidate.name) AS recommendation_rank
        FROM active_products candidate
        CROSS JOIN current_product
        WHERE candidate.id <> current_product.id
          AND (
            lower(COALESCE(candidate.category_name, '')) LIKE '%accessor%'
            OR lower(COALESCE(candidate.category_name, '')) LIKE '%charger%'
            OR lower(COALESCE(candidate.category_name, '')) LIKE '%case%'
            OR lower(COALESCE(candidate.category_name, '')) LIKE '%cable%'
            OR lower(COALESCE(candidate.category_name, '')) LIKE '%earbud%'
            OR lower(COALESCE(candidate.category_slug, '')) LIKE '%accessor%'
            OR lower(COALESCE(candidate.category_slug, '')) LIKE '%charger%'
            OR lower(COALESCE(candidate.category_slug, '')) LIKE '%case%'
            OR lower(COALESCE(candidate.category_slug, '')) LIKE '%cable%'
            OR lower(COALESCE(candidate.category_slug, '')) LIKE '%earbud%'
            OR lower(COALESCE(candidate.parent_category_name, '')) LIKE '%accessor%'
            OR lower(COALESCE(candidate.parent_category_slug, '')) LIKE '%accessor%'
          )
          AND EXISTS (
            SELECT 1 FROM product_specifications compatibility
            WHERE compatibility.product_id = candidate.id
              AND lower(regexp_replace(compatibility.spec_key, '[^a-z]', '', 'g'))
                IN ('compatiblewith', 'compatibility', 'workswith')
              AND current_product.compatibility_keys && ARRAY(
                SELECT trim(value)
                FROM unnest(regexp_split_to_array(lower(compatibility.spec_value), '[,;|]')) AS split_values(value)
              )
          )
          AND EXISTS (
            SELECT 1 FROM product_variants available_variant
            WHERE available_variant.product_id = candidate.id
              AND available_variant.status = 'ACTIVE'
              AND available_variant.stock_quantity - available_variant.unavailable_quantity - COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id = available_variant.id AND r.status = 'ACTIVE'), 0) > 0
          )
      ),
      recent AS (
        SELECT active_products.*, 'recent'::text AS recommendation_type,
          recent_ids.ordinality::int AS recommendation_rank
        FROM unnest($2::uuid[]) WITH ORDINALITY recent_ids(product_id, ordinality)
        JOIN active_products ON active_products.id = recent_ids.product_id
        CROSS JOIN current_product
        WHERE active_products.id <> current_product.id
      )
      SELECT * FROM (
        SELECT * FROM related WHERE recommendation_rank <= 8
        UNION ALL
        SELECT * FROM compatible WHERE recommendation_rank <= 8
        UNION ALL
        SELECT * FROM recent WHERE recommendation_rank <= 8
      ) recommendations
      ORDER BY recommendation_type, recommendation_rank
    `,
    [productId, recentProductIds]
  );

  return result.rows;
}

async function listSpecifications(productId) {
  const result = await pool.query(
    `SELECT spec_key, spec_value FROM product_specifications WHERE product_id = $1 ORDER BY sort_order ASC, spec_key ASC`,
    [productId]
  );
  return result.rows;
}

async function compareProducts(items) {
  const result = await pool.query(`
    WITH RECURSIVE requested AS (
      SELECT ordinality::int AS position, (item->>'productId')::uuid AS product_id,
        NULLIF(item->>'variantId', '')::uuid AS variant_id
      FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS entry(item, ordinality)
    ), category_roots AS (
      SELECT id AS category_id, id AS root_id, ARRAY[id] AS path FROM categories WHERE parent_id IS NULL
      UNION ALL
      SELECT child.id, roots.root_id, roots.path || child.id FROM categories child JOIN category_roots roots ON child.parent_id=roots.category_id
      WHERE NOT child.id = ANY(roots.path)
    ), category_ancestors AS (
      SELECT id AS selected_category_id, id AS ancestor_id, parent_id, 0 AS depth, ARRAY[id] AS path FROM categories
      UNION ALL
      SELECT ancestors.selected_category_id, parent.id, parent.parent_id, ancestors.depth + 1, ancestors.path || parent.id
      FROM category_ancestors ancestors JOIN categories parent ON parent.id=ancestors.parent_id
      WHERE NOT parent.id = ANY(ancestors.path)
    )
    SELECT requested.position, requested.product_id AS requested_product_id, requested.variant_id AS requested_variant_id,
      p.id, p.name, p.slug, p.short_description, p.base_price,
      p.brand_id, b.name AS brand_name, p.category_id, c.name AS category_name, c.slug AS category_slug,
      roots.root_id AS category_root_id,
      COALESCE(rs.review_count, 0)::int AS review_count,
      CASE WHEN COALESCE(rs.review_count, 0)=0 THEN NULL ELSE ROUND(rs.rating_sum::numeric / rs.review_count, 2) END AS average_rating,
      v.id AS variant_id, v.sku, v.color, v.storage, v.ram, v.price AS original_price,
      ${effectivePrice("v")} AS effective_price, v.status AS variant_status,
      GREATEST(v.stock_quantity - v.unavailable_quantity - COALESCE(reserved.quantity, 0), 0)::int AS available_quantity,
      COALESCE(variant_image.image_url, product_image.image_url) AS image_url,
      COALESCE(specs.items, '[]'::jsonb) AS specifications,
      COALESCE(attribute_defs.items, '[]'::jsonb) AS attribute_definitions,
      COALESCE(variant_options.items, '[]'::jsonb) AS variants,
      warranty.provider AS warranty_provider, warranty.duration_days AS warranty_duration_days
    FROM requested
    LEFT JOIN products p ON p.id=requested.product_id AND p.status='ACTIVE' AND p.deleted_at IS NULL
    LEFT JOIN brands b ON b.id=p.brand_id
    LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN category_roots roots ON roots.category_id=c.id
    LEFT JOIN review_rating_summaries rs ON rs.product_id=p.id
    LEFT JOIN LATERAL (
      SELECT candidate.* FROM product_variants candidate
      WHERE candidate.product_id=p.id
        AND candidate.status NOT IN ('INACTIVE', 'DRAFT')
        AND (requested.variant_id IS NULL OR candidate.id=requested.variant_id)
      ORDER BY CASE WHEN requested.variant_id IS NOT NULL THEN 0
        WHEN candidate.stock_quantity-candidate.unavailable_quantity > 0 THEN 0 ELSE 1 END,
        ${effectivePrice("candidate")} ASC, candidate.id ASC
      LIMIT 1
    ) v ON TRUE
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(ir.reserved_quantity),0)::int AS quantity
      FROM inventory_reservations ir WHERE ir.product_variant_id=v.id AND ir.status='ACTIVE'
    ) reserved ON TRUE
    LEFT JOIN LATERAL (
      SELECT pi.image_url FROM product_images pi WHERE pi.variant_id=v.id
      ORDER BY pi.is_primary DESC, pi.sort_order, pi.created_at LIMIT 1
    ) variant_image ON TRUE
    LEFT JOIN LATERAL (
      SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id AND pi.variant_id IS NULL
      ORDER BY pi.is_primary DESC, pi.sort_order, pi.created_at LIMIT 1
    ) product_image ON TRUE
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('code', lower(regexp_replace(ps.spec_key, '[^a-zA-Z0-9]+', '_', 'g')), 'label', ps.spec_key, 'value', ps.spec_value) ORDER BY ps.sort_order, ps.spec_key) AS items
      FROM product_specifications ps WHERE ps.product_id=p.id
    ) specs ON TRUE
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('code', definitions.code, 'label', definitions.label, 'dataType', definitions.data_type, 'unit', definitions.unit,
        'groupName', definitions.group_name, 'displayOrder', definitions.display_order, 'direction', definitions.comparison_direction)
        ORDER BY definitions.display_order, definitions.label) AS items
      FROM (
        SELECT DISTINCT ON (a.code) a.* FROM category_ancestors ancestors
        JOIN category_comparison_attributes a ON a.category_id=ancestors.ancestor_id
        WHERE ancestors.selected_category_id=p.category_id AND a.is_enabled=TRUE AND a.is_comparable=TRUE
        ORDER BY a.code, ancestors.depth, a.display_order
      ) definitions
    ) attribute_defs ON TRUE
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id', candidate.id, 'sku', candidate.sku, 'color', candidate.color,
        'storage', candidate.storage, 'ram', candidate.ram, 'price', candidate.price,
        'effectivePrice', ${effectivePrice("candidate")}, 'status', candidate.status,
        'availableQuantity', GREATEST(candidate.stock_quantity-candidate.unavailable_quantity-COALESCE(r.quantity,0),0),
        'imageUrl', ci.image_url) ORDER BY candidate.id) AS items
      FROM product_variants candidate
      LEFT JOIN LATERAL (SELECT COALESCE(SUM(ir.reserved_quantity),0)::int AS quantity FROM inventory_reservations ir WHERE ir.product_variant_id=candidate.id AND ir.status='ACTIVE') r ON TRUE
      LEFT JOIN LATERAL (SELECT pi.image_url FROM product_images pi WHERE pi.variant_id=candidate.id ORDER BY pi.is_primary DESC, pi.sort_order, pi.created_at LIMIT 1) ci ON TRUE
      WHERE candidate.product_id=p.id AND candidate.status NOT IN ('INACTIVE','DRAFT')
    ) variant_options ON TRUE
    LEFT JOIN LATERAL (
      SELECT wp.provider, wp.duration_days FROM warranty_policies wp
      WHERE wp.active AND (wp.product_id=p.id OR wp.brand_id=p.brand_id OR wp.category_id=p.category_id)
      ORDER BY CASE WHEN wp.product_id=p.id THEN 0 WHEN wp.brand_id=p.brand_id THEN 1 ELSE 2 END, wp.duration_days DESC
      LIMIT 1
    ) warranty ON TRUE
    ORDER BY requested.position
  `, [JSON.stringify(items)]);
  return result.rows;
}

async function listCategoryComparisonAttributes(categoryId) {
  const result = await pool.query(`SELECT id, category_id, code, label, data_type, unit, group_name, display_order,
    is_comparable, is_filterable, comparison_direction, is_enabled, created_at, updated_at
    FROM category_comparison_attributes WHERE category_id=$1 ORDER BY display_order, label`, [categoryId]);
  return result.rows;
}

async function createCategoryComparisonAttribute(categoryId, input) {
  const result = await pool.query(`INSERT INTO category_comparison_attributes
    (category_id, code, label, data_type, unit, group_name, display_order, is_comparable, is_filterable, comparison_direction, is_enabled)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [categoryId, input.code, input.label, input.dataType,
    input.unit || null, input.groupName || 'Specifications', input.displayOrder ?? 0, input.isComparable ?? true,
    input.isFilterable ?? false, input.comparisonDirection || 'neutral', input.isEnabled ?? true]);
  return result.rows[0];
}

async function updateCategoryComparisonAttribute(categoryId, id, input) {
  const fields = { code: 'code', label: 'label', dataType: 'data_type', unit: 'unit', groupName: 'group_name',
    displayOrder: 'display_order', isComparable: 'is_comparable', isFilterable: 'is_filterable',
    comparisonDirection: 'comparison_direction', isEnabled: 'is_enabled' };
  const values = [];
  const sets = [];
  for (const [key, column] of Object.entries(fields)) {
    if (!Object.hasOwn(input, key)) continue;
    values.push(input[key]);
    sets.push(`${column}=$${values.length}`);
  }
  values.push(categoryId, id);
  const result = await pool.query(`UPDATE category_comparison_attributes SET ${sets.join(', ')}, updated_at=NOW()
    WHERE category_id=$${values.length - 1} AND id=$${values.length} RETURNING *`, values);
  return result.rows[0] || null;
}

async function deleteCategoryComparisonAttribute(categoryId, id) {
  const result = await pool.query('DELETE FROM category_comparison_attributes WHERE category_id=$1 AND id=$2 RETURNING id', [categoryId, id]);
  return Boolean(result.rowCount);
}

async function replaceSpecifications(productId, specifications) {
  await pool.query(
    `
      WITH removed AS (
        DELETE FROM product_specifications WHERE product_id = $1
      )
      INSERT INTO product_specifications (product_id, spec_key, spec_value, sort_order)
      SELECT $1, item->>'key', item->>'value', ordinal::int - 1
      FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS entries(item, ordinal)
    `,
    [productId, JSON.stringify(specifications)]
  );
}

async function listImages(productId) {
  const result = await pool.query(
    `SELECT id, image_url, alt_text, is_primary FROM product_images WHERE product_id = $1 ORDER BY is_primary DESC, sort_order ASC, created_at ASC`,
    [productId]
  );
  return result.rows;
}

async function replaceImages(productId, images) {
  await pool.query(
    `WITH removed AS (DELETE FROM product_images WHERE product_id = $1)
     INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
     SELECT $1, item->>'url', NULLIF(item->>'altText', ''), ordinal::int - 1, ordinal = 1
     FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS entries(item, ordinal)`,
    [productId, JSON.stringify(images)]
  );
}

async function createProduct({
  brandId,
  categoryId,
  name,
  slug,
  shortDescription,
  description,
  basePrice,
  status,
  isFeatured,
  manufacturerUrl,
}) {
  const result = await pool.query(
    `
      INSERT INTO products (
        brand_id,
        category_id,
        name,
        slug,
        short_description,
        description,
        base_price,
        status,
        is_featured,
        manufacturer_url
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING id
    `,
    [
      brandId || null,
      categoryId || null,
      name,
      slug,
      shortDescription || null,
      description || null,
      basePrice,
      status || "DRAFT",
      isFeatured || false,
      manufacturerUrl || null,
    ]
  );

  return findById(result.rows[0].id);
}

async function updateProduct(id, values) {
  const result = await pool.query(
    `
      UPDATE products
      SET
        brand_id = COALESCE($2, brand_id),
        category_id = COALESCE($3, category_id),
        name = COALESCE($4, name),
        slug = COALESCE($5, slug),
        short_description = COALESCE($6, short_description),
        description = COALESCE($7, description),
        base_price = COALESCE($8, base_price),
        status = COALESCE($9, status),
        is_featured = COALESCE($10, is_featured),
        manufacturer_url = COALESCE($11, manufacturer_url),
        deleted_at = CASE WHEN $9 = 'ACTIVE' THEN NULL ELSE deleted_at END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [
      id,
      values.brandId,
      values.categoryId,
      values.name,
      values.slug,
      values.shortDescription,
      values.description,
      values.basePrice,
      values.status,
      values.isFeatured,
      values.manufacturerUrl,
    ]
  );

  if (!result.rows[0]) return null;
  return findById(result.rows[0].id);
}

async function archiveProduct(id) {
  const result = await pool.query(
    `
      UPDATE products
      SET status = 'INACTIVE', deleted_at = COALESCE(deleted_at, NOW()), updated_at = NOW()
      WHERE id = $1
      RETURNING id
    `,
    [id]
  );

  if (!result.rows[0]) return null;
  return findById(result.rows[0].id);
}

module.exports = {
  listProducts,
  findBudgetRecommendations,
  findById,
  findBySlug,
  getRecommendations,
  listSpecifications,
  compareProducts,
  listCategoryComparisonAttributes,
  createCategoryComparisonAttribute,
  updateCategoryComparisonAttribute,
  deleteCategoryComparisonAttribute,
  replaceSpecifications,
  listImages,
  replaceImages,
  createProduct,
  updateProduct,
  archiveProduct,
};
