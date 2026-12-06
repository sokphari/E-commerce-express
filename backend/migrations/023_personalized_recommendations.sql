BEGIN;

CREATE TABLE customer_recommendation_preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  personalization_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  preferred_brand_ids JSONB NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(preferred_brand_ids)='array'),
  preferred_category_ids JSONB NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(preferred_category_ids)='array'),
  saved_budget NUMERIC(12,2) CHECK(saved_budget IS NULL OR saved_budget>=0),
  budget_saved_by_choice BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK(saved_budget IS NULL OR budget_saved_by_choice=TRUE)
);

CREATE TABLE customer_product_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  session_id UUID,
  actor_key VARCHAR(48) NOT NULL,
  event_id UUID,
  interaction_type VARCHAR(32) NOT NULL CHECK(interaction_type IN ('PRODUCT_VIEW','PRODUCT_SEARCH','CATEGORY_VIEW','BRAND_VIEW','PRODUCT_COMPARE','BUDGET_SEARCH')),
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(metadata)='object'),
  dedupe_bucket TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK((user_id IS NOT NULL AND session_id IS NULL) OR (user_id IS NULL AND session_id IS NOT NULL)),
  CHECK(interaction_type NOT IN ('PRODUCT_VIEW','PRODUCT_COMPARE') OR product_id IS NOT NULL)
);
CREATE UNIQUE INDEX uq_recommendation_event_id ON customer_product_interactions(actor_key,event_id) WHERE event_id IS NOT NULL;
CREATE UNIQUE INDEX uq_recommendation_view_window ON customer_product_interactions(actor_key,product_id,dedupe_bucket) WHERE interaction_type='PRODUCT_VIEW' AND dedupe_bucket IS NOT NULL;
CREATE INDEX idx_recommendation_user_recent ON customer_product_interactions(user_id,created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX idx_recommendation_session_recent ON customer_product_interactions(session_id,created_at DESC) WHERE session_id IS NOT NULL;
CREATE INDEX idx_recommendation_product_recent ON customer_product_interactions(product_id,created_at DESC) WHERE product_id IS NOT NULL;
CREATE INDEX idx_recommendation_trending ON customer_product_interactions(interaction_type,created_at DESC,product_id);

CREATE TABLE recommendation_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK(id=1),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  interaction_weights JSONB NOT NULL DEFAULT '{"PRODUCT_VIEW":5,"PRODUCT_SEARCH":10,"CATEGORY_VIEW":5,"BRAND_VIEW":5,"PRODUCT_COMPARE":15,"WISHLIST":25,"CART":20,"PURCHASE":40}'::jsonb,
  recency_half_life_days INTEGER NOT NULL DEFAULT 30 CHECK(recency_half_life_days BETWEEN 1 AND 365),
  max_results INTEGER NOT NULL DEFAULT 8 CHECK(max_results BETWEEN 1 AND 24),
  trending_window_days INTEGER NOT NULL DEFAULT 7 CHECK(trending_window_days BETWEEN 1 AND 90),
  minimum_association_orders INTEGER NOT NULL DEFAULT 3 CHECK(minimum_association_orders BETWEEN 2 AND 1000),
  retention_days INTEGER NOT NULL DEFAULT 90 CHECK(retention_days BETWEEN 30 AND 730),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO recommendation_settings(id) VALUES(1) ON CONFLICT(id) DO NOTHING;

CREATE TABLE recommendation_product_associations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  related_product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  association_type VARCHAR(24) NOT NULL DEFAULT 'COMPLEMENTARY' CHECK(association_type IN ('COMPLEMENTARY','RELATED')),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK(product_id<>related_product_id),
  UNIQUE(product_id,related_product_id,association_type)
);
CREATE INDEX idx_recommendation_association_source ON recommendation_product_associations(product_id,is_enabled,association_type);

COMMIT;
