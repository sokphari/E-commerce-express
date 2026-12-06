const pool = require('../config/database');

async function getSettings() {
  const result = await pool.query('SELECT * FROM recommendation_settings WHERE id=1');
  return result.rows[0];
}

async function getPreferences(userId) {
  const result = await pool.query('SELECT * FROM customer_recommendation_preferences WHERE user_id=$1', [userId]);
  return result.rows[0] || { user_id: userId, personalization_enabled: false, preferred_brand_ids: [], preferred_category_ids: [], saved_budget: null, budget_saved_by_choice: false };
}

async function updatePreferences(userId, input) {
  const before = await getPreferences(userId);
  const enabled = input.personalizationEnabled ?? before.personalization_enabled;
  const budgetSaved = input.budgetSavedByChoice ?? before.budget_saved_by_choice;
  const savedBudget = budgetSaved && input.savedBudget !== undefined ? input.savedBudget : budgetSaved ? before.saved_budget : null;
  const brands = input.preferredBrandIds === undefined ? JSON.stringify(before.preferred_brand_ids || []) : JSON.stringify(input.preferredBrandIds);
  const categories = input.preferredCategoryIds === undefined ? JSON.stringify(before.preferred_category_ids || []) : JSON.stringify(input.preferredCategoryIds);
  const result = await pool.query(`INSERT INTO customer_recommendation_preferences(user_id,personalization_enabled,preferred_brand_ids,preferred_category_ids,saved_budget,budget_saved_by_choice,updated_at)
    VALUES($1,$2,$3::jsonb,$4::jsonb,$5,$6,NOW()) ON CONFLICT(user_id) DO UPDATE SET
    personalization_enabled=EXCLUDED.personalization_enabled,
    preferred_brand_ids=COALESCE($3::jsonb,customer_recommendation_preferences.preferred_brand_ids),
    preferred_category_ids=COALESCE($4::jsonb,customer_recommendation_preferences.preferred_category_ids),
    saved_budget=$5,budget_saved_by_choice=$6,updated_at=NOW() RETURNING *`, [userId, enabled, brands, categories, savedBudget, budgetSaved]);
  return result.rows[0];
}

async function track({ userId, sessionId, actorKey, eventId, interactionType, productId, variantId, categoryId, brandId, metadata }) {
  const bucket = interactionType === 'PRODUCT_VIEW' ? "to_timestamp(floor(extract(epoch FROM NOW())/1800)*1800)" : 'NULL';
  const result = await pool.query(`INSERT INTO customer_product_interactions(user_id,session_id,actor_key,event_id,interaction_type,product_id,variant_id,category_id,brand_id,metadata,dedupe_bucket)
    SELECT $1,$2,$3,$4,$5,p.id,$7,COALESCE($8,p.category_id),COALESCE($9,p.brand_id),$10::jsonb,${bucket}
    FROM (SELECT 1) seed LEFT JOIN products p ON p.id=$6 AND p.status='ACTIVE' AND p.deleted_at IS NULL
    WHERE ($6::uuid IS NULL OR p.id IS NOT NULL)
      AND ($7::uuid IS NULL OR EXISTS(SELECT 1 FROM product_variants v WHERE v.id=$7 AND v.product_id=$6 AND v.status='ACTIVE'))
      AND ($8::uuid IS NULL OR EXISTS(SELECT 1 FROM categories c WHERE c.id=$8 AND c.status='ACTIVE'))
      AND ($9::uuid IS NULL OR EXISTS(SELECT 1 FROM brands b WHERE b.id=$9 AND b.status='ACTIVE'))
    ON CONFLICT DO NOTHING RETURNING id,created_at`,
  [userId, sessionId, actorKey, eventId, interactionType, productId, variantId, categoryId, brandId, JSON.stringify(metadata || {})]);
  if (!result.rowCount && (productId || variantId || categoryId || brandId)) return { accepted: false, reason: 'The selected catalog item is unavailable or the event was already recorded' };
  return { accepted: true, duplicate: result.rowCount === 0 };
}

async function actorEventCount(actorKey) {
  const result = await pool.query('SELECT COUNT(*)::int AS count FROM customer_product_interactions WHERE actor_key=$1 AND created_at>NOW()-INTERVAL \'24 hours\'', [actorKey]);
  return result.rows[0].count;
}

async function profileSignals({ userId, sessionId, actorKey, limit = 200 }) {
  const result = await pool.query(`WITH ranked_events AS (
      SELECT i.*,ROW_NUMBER() OVER(PARTITION BY i.actor_key,i.interaction_type,COALESCE(i.product_id,i.category_id,i.brand_id),DATE(i.created_at) ORDER BY i.created_at DESC) AS event_rank
      FROM customer_product_interactions i CROSS JOIN recommendation_settings rs
      WHERE i.actor_key=$1 AND i.created_at>NOW()-make_interval(days=>rs.retention_days)
    ),
    signal_rows AS (
      SELECT i.product_id,p.category_id,p.brand_id,
        COALESCE((s.interaction_weights->>i.interaction_type)::numeric,5) * POWER(0.5, GREATEST(0,EXTRACT(EPOCH FROM (NOW()-i.created_at))/86400)/s.recency_half_life_days) AS score
      FROM ranked_events i JOIN products p ON p.id=i.product_id CROSS JOIN recommendation_settings s
      WHERE i.event_rank<=CASE WHEN i.interaction_type='PRODUCT_VIEW' THEN 3 ELSE 5 END
      UNION ALL
      SELECT NULL,i.category_id,i.brand_id,
        COALESCE((s.interaction_weights->>i.interaction_type)::numeric,5) * POWER(0.5,GREATEST(0,EXTRACT(EPOCH FROM(NOW()-i.created_at))/86400)/s.recency_half_life_days)
      FROM ranked_events i CROSS JOIN recommendation_settings s
      WHERE i.product_id IS NULL AND i.event_rank<=5 AND (i.category_id IS NOT NULL OR i.brand_id IS NOT NULL)
      UNION ALL
      SELECT NULL,p.category_id,p.brand_id,COALESCE((s.interaction_weights->>'WISHLIST')::numeric,25) FROM wishlists w JOIN products p ON p.id=w.product_id CROSS JOIN recommendation_settings s WHERE $2::uuid IS NOT NULL AND w.user_id=$2
      UNION ALL
      SELECT NULL,p.category_id,p.brand_id,COALESCE((s.interaction_weights->>'CART')::numeric,20) FROM carts c JOIN cart_items ci ON ci.cart_id=c.id JOIN product_variants v ON v.id=ci.product_variant_id JOIN products p ON p.id=v.product_id CROSS JOIN recommendation_settings s WHERE $2::uuid IS NOT NULL AND c.user_id=$2
      UNION ALL
      SELECT NULL,p.category_id,p.brand_id,COALESCE((s.interaction_weights->>'PURCHASE')::numeric,40) FROM orders o JOIN order_items oi ON oi.order_id=o.id JOIN products p ON p.id=oi.product_id CROSS JOIN recommendation_settings s WHERE $2::uuid IS NOT NULL AND o.user_id=$2 AND o.fulfillment_status='DELIVERED' AND o.lifecycle_status<>'CANCELLED'
    ),
    categories AS (SELECT category_id AS id,SUM(score) AS score FROM signal_rows WHERE category_id IS NOT NULL GROUP BY category_id ORDER BY score DESC LIMIT 20),
    brands AS (SELECT brand_id AS id,SUM(score) AS score FROM signal_rows WHERE brand_id IS NOT NULL GROUP BY brand_id ORDER BY score DESC LIMIT 20),
    product_signals AS (SELECT i.product_id AS id,SUM(COALESCE((s.interaction_weights->>i.interaction_type)::numeric,5) * POWER(0.5,GREATEST(0,EXTRACT(EPOCH FROM(NOW()-i.created_at))/86400)/s.recency_half_life_days)) AS score
      FROM ranked_events i CROSS JOIN recommendation_settings s WHERE i.product_id IS NOT NULL AND i.event_rank<=CASE WHEN i.interaction_type='PRODUCT_VIEW' THEN 3 ELSE 5 END GROUP BY i.product_id ORDER BY score DESC LIMIT $3)
    SELECT 'category' AS kind,id,score FROM categories UNION ALL SELECT 'brand',id,score FROM brands UNION ALL SELECT 'product',id,score FROM product_signals`,
  [actorKey, userId, limit]);
  return result.rows;
}

async function getCandidates({ limit=180, budget=null, categoryId=null, excludeIds=[] }) {
  const result = await pool.query(`SELECT p.id,p.slug,p.name,p.short_description,p.description,p.base_price,p.is_featured,p.created_at,
      b.id AS brand_id,b.name AS brand_name,b.slug AS brand_slug,c.id AS category_id,c.name AS category_name,c.slug AS category_slug,
      price.min_effective_price,price.max_effective_price,price.total_stock_quantity,price.active_variant_count,
      price.variants,COALESCE((SELECT image_url FROM product_images i WHERE i.product_id=p.id ORDER BY i.is_primary DESC,i.sort_order,i.created_at LIMIT 1),'') AS image_url,
      COALESCE(rs.rating_sum::numeric/NULLIF(rs.review_count,0),0)::numeric AS average_rating,COALESCE(rs.review_count,0)::int AS review_count,
      COALESCE(specs.items,'[]'::jsonb) AS specifications,COALESCE(attrs.items,'[]'::jsonb) AS attribute_definitions,
      COALESCE(popularity.actors,0)::int AS recent_interactors
    FROM products p LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id
    LEFT JOIN review_rating_summaries rs ON rs.product_id=p.id
    JOIN LATERAL (SELECT MIN(CASE WHEN v.sale_price IS NOT NULL AND (v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS min_effective_price,
      MAX(CASE WHEN v.sale_price IS NOT NULL AND (v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS max_effective_price,
      SUM(v.stock_quantity-v.unavailable_quantity-COALESCE(reserved.quantity,0))::int AS total_stock_quantity,COUNT(*)::int AS active_variant_count,
      jsonb_agg(jsonb_build_object('id',v.id,'sku',v.sku,'color',v.color,'storage',v.storage,'ram',v.ram,'price',v.price,'salePrice',v.sale_price,'effectivePrice',CASE WHEN v.sale_price IS NOT NULL AND (v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END,'availableQuantity',v.stock_quantity-v.unavailable_quantity-COALESCE(reserved.quantity,0)) ORDER BY v.price,v.sku) AS variants
      FROM product_variants v LEFT JOIN LATERAL(SELECT SUM(r.reserved_quantity)::int AS quantity FROM inventory_reservations r WHERE r.product_variant_id=v.id AND r.status='ACTIVE') reserved ON true
      WHERE v.product_id=p.id AND v.status='ACTIVE' AND v.stock_quantity-v.unavailable_quantity-COALESCE(reserved.quantity,0)>0) price ON true
    LEFT JOIN LATERAL(SELECT jsonb_agg(jsonb_build_object('code',lower(regexp_replace(s.spec_key,'[^a-zA-Z0-9]+','_','g')),'label',s.spec_key,'value',s.spec_value) ORDER BY s.sort_order,s.spec_key) AS items FROM product_specifications s WHERE s.product_id=p.id) specs ON true
    LEFT JOIN LATERAL(SELECT jsonb_agg(jsonb_build_object('code',a.code,'label',a.label,'unit',a.unit,'groupName',a.group_name,'dataType',a.data_type,'direction',a.comparison_direction) ORDER BY a.display_order) AS items FROM category_comparison_attributes a WHERE a.category_id=p.category_id AND a.is_enabled AND a.is_comparable) attrs ON true
    LEFT JOIN LATERAL(SELECT COUNT(DISTINCT i.actor_key)::int AS actors FROM customer_product_interactions i CROSS JOIN recommendation_settings s WHERE i.product_id=p.id AND i.created_at>NOW()-make_interval(days=>s.trending_window_days)) popularity ON true
    WHERE p.status='ACTIVE' AND p.deleted_at IS NULL AND (b.status IS NULL OR b.status='ACTIVE') AND (c.status IS NULL OR c.status='ACTIVE')
      AND ($1::numeric IS NULL OR price.min_effective_price<=$1::numeric)
      AND ($2::uuid IS NULL OR p.category_id=$2 OR c.parent_id=$2)
      AND NOT (p.id=ANY($3::uuid[]))
    ORDER BY p.is_featured DESC,p.created_at DESC LIMIT $4`, [budget,categoryId,excludeIds,limit]);
  return result.rows;
}

async function getRecentlyViewed(actorKey, limit=8) {
  const result = await pool.query(`WITH recent AS (SELECT DISTINCT ON (p.id) p.id,p.slug,p.name,p.short_description,p.base_price,p.status,p.is_featured,p.created_at,b.id AS brand_id,b.name AS brand_name,b.slug AS brand_slug,c.id AS category_id,c.name AS category_name,c.slug AS category_slug,
      i.created_at AS viewed_at
    FROM customer_product_interactions i JOIN products p ON p.id=i.product_id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id
    WHERE i.actor_key=$1 AND i.interaction_type='PRODUCT_VIEW' AND i.created_at>NOW()-INTERVAL '90 days' AND p.status='ACTIVE' AND p.deleted_at IS NULL ORDER BY p.id,i.created_at DESC)
    SELECT recent.*,
      price.min_effective_price,price.max_effective_price,price.total_stock_quantity,price.active_variant_count,
      (price.total_stock_quantity>0) AS in_stock,COALESCE((SELECT image_url FROM product_images i WHERE i.product_id=recent.id ORDER BY i.is_primary DESC,i.sort_order,i.created_at LIMIT 1),'') AS image_url,COALESCE(rs.rating_sum::numeric/NULLIF(rs.review_count,0),0)::numeric AS average_rating,COALESCE(rs.review_count,0)::int AS review_count
    FROM recent
    LEFT JOIN review_rating_summaries rs ON rs.product_id=recent.id
    LEFT JOIN LATERAL(SELECT MIN(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS min_effective_price,
      SUM(v.stock_quantity-v.unavailable_quantity-COALESCE((SELECT SUM(r.reserved_quantity) FROM inventory_reservations r WHERE r.product_variant_id=v.id AND r.status='ACTIVE'),0))::int AS total_stock_quantity,
      MAX(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS max_effective_price,COUNT(*)::int AS active_variant_count FROM product_variants v WHERE v.product_id=recent.id AND v.status='ACTIVE') price ON true
    ORDER BY recent.viewed_at DESC LIMIT $2`,[actorKey,limit]);
  return result.rows;
}

async function getProductsByIds(ids) {
  if(!ids.length)return [];
  const result=await pool.query(`SELECT p.id,p.slug,p.name,p.short_description,p.base_price,p.status,p.is_featured,p.created_at,b.id AS brand_id,b.name AS brand_name,b.slug AS brand_slug,c.id AS category_id,c.name AS category_name,c.slug AS category_slug,
    price.min_effective_price,price.max_effective_price,price.total_stock_quantity,price.active_variant_count,COALESCE((SELECT image_url FROM product_images i WHERE i.product_id=p.id ORDER BY i.is_primary DESC,i.sort_order,i.created_at LIMIT 1),'') AS image_url,COALESCE(r.rating_sum::numeric/NULLIF(r.review_count,0),0)::numeric AS average_rating,COALESCE(r.review_count,0)::int AS review_count
    FROM unnest($1::uuid[]) WITH ORDINALITY requested(id,ord) JOIN products p ON p.id=requested.id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN review_rating_summaries r ON r.product_id=p.id
    LEFT JOIN LATERAL(SELECT MIN(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS min_effective_price,MAX(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS max_effective_price,SUM(v.stock_quantity-v.unavailable_quantity-COALESCE((SELECT SUM(ir.reserved_quantity) FROM inventory_reservations ir WHERE ir.product_variant_id=v.id AND ir.status='ACTIVE'),0))::int AS total_stock_quantity,COUNT(*)::int AS active_variant_count FROM product_variants v WHERE v.product_id=p.id AND v.status='ACTIVE') price ON true
    WHERE p.status='ACTIVE' AND p.deleted_at IS NULL ORDER BY requested.ord`,[ids]);return result.rows;
}

async function specificationsForProducts(ids){if(!ids.length)return[];const r=await pool.query(`SELECT product_id,spec_key,spec_value FROM product_specifications WHERE product_id=ANY($1::uuid[]) ORDER BY product_id,sort_order,spec_key`,[ids]);return r.rows;}

async function listWishlistProductIds(userId) {
  const result=await pool.query('SELECT product_id FROM wishlists WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100',[userId]);return result.rows.map(r=>r.product_id);
}

async function purchasedProductIds(userId) {
  if (!userId) return [];
  const result = await pool.query(`SELECT DISTINCT oi.product_id
    FROM orders o JOIN order_items oi ON oi.order_id=o.id
    WHERE o.user_id=$1 AND o.fulfillment_status='DELIVERED' AND o.lifecycle_status<>'CANCELLED'`, [userId]);
  return result.rows.map((row) => row.product_id);
}

async function clearHistory(actorKey) { await pool.query('DELETE FROM customer_product_interactions WHERE actor_key=$1',[actorKey]); }

async function trending({limit=8,windowDays=7}) {
  const result=await pool.query(`WITH signals AS (
    SELECT product_id,COUNT(DISTINCT actor_key)::int AS unique_interactors FROM customer_product_interactions WHERE created_at>NOW()-make_interval(days=>$2) AND product_id IS NOT NULL GROUP BY product_id
  ),
  purchases AS (SELECT oi.product_id,COUNT(DISTINCT o.id)::int AS completed_orders FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.fulfillment_status='DELIVERED' AND o.lifecycle_status<>'CANCELLED' AND o.created_at>NOW()-make_interval(days=>$2) AND oi.product_id IS NOT NULL GROUP BY oi.product_id),
  wishlist_signals AS (SELECT w.product_id,COUNT(DISTINCT w.user_id)::int AS wishlist_users FROM wishlists w WHERE w.created_at>NOW()-make_interval(days=>$2) GROUP BY w.product_id)
  SELECT p.id,p.slug,p.name,p.short_description,p.base_price,p.is_featured,p.created_at,b.name AS brand_name,b.slug AS brand_slug,c.name AS category_name,c.slug AS category_slug,
    price.min_effective_price,price.max_effective_price,price.total_stock_quantity,price.active_variant_count,COALESCE(s.unique_interactors,0)::int AS real_interest,COALESCE(x.completed_orders,0)::int AS completed_orders,COALESCE(w.wishlist_users,0)::int AS wishlist_users,
    COALESCE((SELECT image_url FROM product_images i WHERE i.product_id=p.id ORDER BY i.is_primary DESC,i.sort_order,i.created_at LIMIT 1),'') AS image_url,COALESCE(r.rating_sum::numeric/NULLIF(r.review_count,0),0)::numeric AS average_rating,COALESCE(r.review_count,0)::int AS review_count
  FROM products p JOIN LATERAL(SELECT MIN(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS min_effective_price,MAX(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS max_effective_price,SUM(v.stock_quantity-v.unavailable_quantity-COALESCE(res.quantity,0))::int AS total_stock_quantity,COUNT(*)::int AS active_variant_count FROM product_variants v LEFT JOIN LATERAL(SELECT SUM(ir.reserved_quantity)::int AS quantity FROM inventory_reservations ir WHERE ir.product_variant_id=v.id AND ir.status='ACTIVE') res ON true WHERE v.product_id=p.id AND v.status='ACTIVE' AND v.stock_quantity-v.unavailable_quantity-COALESCE(res.quantity,0)>0) price ON true
  LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN signals s ON s.product_id=p.id LEFT JOIN purchases x ON x.product_id=p.id LEFT JOIN wishlist_signals w ON w.product_id=p.id LEFT JOIN review_rating_summaries r ON r.product_id=p.id
  WHERE p.status='ACTIVE' AND p.deleted_at IS NULL AND (COALESCE(s.unique_interactors,0)>0 OR COALESCE(x.completed_orders,0)>0 OR COALESCE(w.wishlist_users,0)>0) ORDER BY (COALESCE(s.unique_interactors,0)+COALESCE(x.completed_orders,0)*3+COALESCE(w.wishlist_users,0)*2) DESC,p.id LIMIT $1`,[limit,windowDays]);return result.rows;
}

async function updateSettings(input, actorId) {
  const map={enabled:'enabled',interactionWeights:'interaction_weights',recencyHalfLifeDays:'recency_half_life_days',maxResults:'max_results',trendingWindowDays:'trending_window_days',minimumAssociationOrders:'minimum_association_orders',retentionDays:'retention_days'};
  const fields=Object.entries(input).filter(([key])=>map[key]);if(!fields.length)return getSettings();
  const values=fields.map(([key,value])=>map[key]==='interaction_weights'?JSON.stringify(value):value);const sets=fields.map(([key],i)=>`${map[key]}=$${i+1}${map[key]==='interaction_weights'?'::jsonb':''}`);values.push(actorId);
  const result=await pool.query(`UPDATE recommendation_settings SET ${sets.join(',')},updated_by=$${values.length},updated_at=NOW() WHERE id=1 RETURNING *`,values);return result.rows[0];
}

async function listAssociations(){const r=await pool.query(`SELECT a.*,p.name AS product_name,r.name AS related_product_name FROM recommendation_product_associations a JOIN products p ON p.id=a.product_id JOIN products r ON r.id=a.related_product_id ORDER BY a.created_at DESC`);return r.rows;}
async function createAssociation(input,actorId){const r=await pool.query(`INSERT INTO recommendation_product_associations(product_id,related_product_id,association_type,is_enabled,created_by) SELECT p.id,r.id,$3,$4,$5 FROM products p JOIN products r ON r.id=$2 WHERE p.id=$1 AND p.id<>r.id AND p.status='ACTIVE' AND r.status='ACTIVE' AND p.deleted_at IS NULL AND r.deleted_at IS NULL ON CONFLICT(product_id,related_product_id,association_type) DO UPDATE SET is_enabled=EXCLUDED.is_enabled RETURNING *`,[input.productId,input.relatedProductId,input.associationType,input.isEnabled,actorId]);return r.rows[0]||null;}
async function deleteAssociation(id){const r=await pool.query('DELETE FROM recommendation_product_associations WHERE id=$1 RETURNING id',[id]);return Boolean(r.rowCount);}
async function configuredRelated(productId, type='COMPLEMENTARY',limit=8){const r=await pool.query(`SELECT p.id,p.slug,p.name,p.short_description,p.base_price,p.is_featured,p.created_at,b.name AS brand_name,b.slug AS brand_slug,c.name AS category_name,c.slug AS category_slug,
  price.min_effective_price,price.max_effective_price,price.total_stock_quantity,price.active_variant_count,COALESCE((SELECT image_url FROM product_images i WHERE i.product_id=p.id ORDER BY i.is_primary DESC,i.sort_order,i.created_at LIMIT 1),'') AS image_url
  FROM recommendation_product_associations a JOIN products p ON p.id=a.related_product_id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id
  JOIN LATERAL(SELECT MIN(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS min_effective_price,SUM(v.stock_quantity-v.unavailable_quantity-COALESCE((SELECT SUM(ir.reserved_quantity) FROM inventory_reservations ir WHERE ir.product_variant_id=v.id AND ir.status='ACTIVE'),0))::int AS total_stock_quantity,MAX(v.price)::numeric AS max_effective_price,COUNT(*)::int AS active_variant_count FROM product_variants v WHERE v.product_id=p.id AND v.status='ACTIVE') price ON true
  WHERE a.product_id=$1 AND a.association_type=$2 AND a.is_enabled AND p.status='ACTIVE' AND p.deleted_at IS NULL AND price.total_stock_quantity>0 ORDER BY a.created_at DESC LIMIT $3`,[productId,type,limit]);return r.rows;}

async function frequentlyBought(productId,minimumOrders,limit=8){const r=await pool.query(`WITH current_product AS (
  SELECT p.id,ARRAY[lower(p.slug),lower(trim(p.name))]::text[] || COALESCE((SELECT array_agg(lower(trim(s.spec_value))) FROM product_specifications s WHERE s.product_id=p.id AND lower(regexp_replace(s.spec_key,'[^a-z]','','g')) IN ('model','modelname','modelnumber')),ARRAY[]::text[]) AS compatibility_keys
  FROM products p WHERE p.id=$1 AND p.status='ACTIVE' AND p.deleted_at IS NULL
),
co AS(
  SELECT other.product_id,COUNT(DISTINCT o.id)::int AS support
  FROM order_items current
  JOIN orders o ON o.id=current.order_id
  JOIN order_items other ON other.order_id=o.id AND other.product_id<>current.product_id
  CROSS JOIN current_product cp
  JOIN products accessory ON accessory.id=other.product_id
  LEFT JOIN categories ac ON ac.id=accessory.category_id
  WHERE current.product_id=$1 AND o.fulfillment_status='DELIVERED' AND o.lifecycle_status<>'CANCELLED'
    AND (
      lower(COALESCE(ac.name,'')) LIKE '%accessor%' OR lower(COALESCE(ac.name,'')) LIKE '%charger%' OR lower(COALESCE(ac.name,'')) LIKE '%case%' OR lower(COALESCE(ac.name,'')) LIKE '%cable%' OR lower(COALESCE(ac.name,'')) LIKE '%earbud%' OR
      lower(COALESCE(ac.slug,'')) LIKE '%accessor%' OR lower(COALESCE(ac.slug,'')) LIKE '%charger%' OR lower(COALESCE(ac.slug,'')) LIKE '%case%' OR lower(COALESCE(ac.slug,'')) LIKE '%cable%' OR lower(COALESCE(ac.slug,'')) LIKE '%earbud%'
    )
    AND EXISTS (
      SELECT 1 FROM product_specifications compatibility WHERE compatibility.product_id=accessory.id
      AND lower(regexp_replace(compatibility.spec_key,'[^a-z]','','g')) IN ('compatiblewith','compatibility','workswith')
      AND cp.compatibility_keys && ARRAY(SELECT trim(value) FROM unnest(regexp_split_to_array(lower(compatibility.spec_value),'[,;|]')) AS split_values(value))
    )
  GROUP BY other.product_id HAVING COUNT(DISTINCT o.id)>=$2
)
  SELECT p.id,p.slug,p.name,p.short_description,p.base_price,p.is_featured,p.created_at,b.name AS brand_name,b.slug AS brand_slug,c.name AS category_name,c.slug AS category_slug,co.support AS association_support,
  price.min_effective_price,price.max_effective_price,price.total_stock_quantity,price.active_variant_count,COALESCE((SELECT image_url FROM product_images i WHERE i.product_id=p.id ORDER BY i.is_primary DESC,i.sort_order,i.created_at LIMIT 1),'') AS image_url
  FROM co JOIN products p ON p.id=co.product_id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id JOIN LATERAL(SELECT MIN(CASE WHEN v.sale_price IS NOT NULL AND(v.sale_price_expires_at IS NULL OR v.sale_price_expires_at>NOW()) THEN v.sale_price ELSE v.price END)::numeric AS min_effective_price,MAX(v.price)::numeric AS max_effective_price,SUM(v.stock_quantity-v.unavailable_quantity-COALESCE((SELECT SUM(ir.reserved_quantity) FROM inventory_reservations ir WHERE ir.product_variant_id=v.id AND ir.status='ACTIVE'),0))::int AS total_stock_quantity,COUNT(*)::int AS active_variant_count FROM product_variants v WHERE v.product_id=p.id AND v.status='ACTIVE') price ON true WHERE p.status='ACTIVE' AND p.deleted_at IS NULL AND price.total_stock_quantity>0 ORDER BY co.support DESC LIMIT $3`,[productId,minimumOrders,limit]);return r.rows;}

async function preferenceEntitiesExist({brandIds=[],categoryIds=[]}){const [brands,categories]=await Promise.all([pool.query('SELECT id FROM brands WHERE id=ANY($1::uuid[]) AND status=\'ACTIVE\'',[brandIds]),pool.query('SELECT id FROM categories WHERE id=ANY($1::uuid[]) AND status=\'ACTIVE\'',[categoryIds])]);return brands.rows.length===brandIds.length&&categories.rows.length===categoryIds.length;}
async function pruneExpiredEvents(){const r=await pool.query(`DELETE FROM customer_product_interactions WHERE created_at < NOW()-make_interval(days=COALESCE((SELECT retention_days FROM recommendation_settings WHERE id=1),90))`);return r.rowCount;}
async function adminStats(){const r=await pool.query(`SELECT COUNT(*) FILTER(WHERE created_at>NOW()-INTERVAL '30 days')::int AS events_30d,COUNT(DISTINCT actor_key) FILTER(WHERE created_at>NOW()-INTERVAL '30 days')::int AS active_actors_30d,COUNT(*) FILTER(WHERE interaction_type='PRODUCT_VIEW' AND created_at>NOW()-INTERVAL '30 days')::int AS product_views_30d,(SELECT COUNT(*)::int FROM recommendation_product_associations WHERE is_enabled) AS enabled_associations FROM customer_product_interactions`);return r.rows[0];}

module.exports={getSettings,getPreferences,updatePreferences,track,actorEventCount,profileSignals,getCandidates,getRecentlyViewed,getProductsByIds,specificationsForProducts,listWishlistProductIds,purchasedProductIds,clearHistory,trending,updateSettings,listAssociations,createAssociation,deleteAssociation,configuredRelated,frequentlyBought,preferenceEntitiesExist,pruneExpiredEvents,adminStats};
