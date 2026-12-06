BEGIN;

ALTER TYPE review_status ADD VALUE IF NOT EXISTS 'HIDDEN';
ALTER TYPE review_status ADD VALUE IF NOT EXISTS 'WITHDRAWN';

ALTER TABLE reviews
  ADD COLUMN IF NOT EXISTS order_item_id UUID REFERENCES order_items(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS product_variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS title VARCHAR(120),
  ADD COLUMN IF NOT EXISTS editing_published BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS rejection_reason VARCHAR(500),
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE reviews DROP CONSTRAINT IF EXISTS reviews_user_id_product_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_reviews_customer_order_item
  ON reviews(user_id, order_item_id) WHERE order_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reviews_product_public_created
  ON reviews(product_id, created_at DESC) WHERE status='APPROVED';
CREATE INDEX IF NOT EXISTS idx_reviews_moderation_rating_created
  ON reviews(status, rating, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_order_item ON reviews(order_item_id) WHERE order_item_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS review_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE RESTRICT,
  revision_number INTEGER NOT NULL CHECK(revision_number>0),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  title VARCHAR(120),
  comment TEXT,
  was_published BOOLEAN NOT NULL DEFAULT FALSE,
  submitted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(review_id,revision_number)
);
CREATE INDEX IF NOT EXISTS idx_review_revisions_review ON review_revisions(review_id,revision_number DESC);

CREATE TABLE IF NOT EXISTS review_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL UNIQUE REFERENCES reviews(id) ON DELETE RESTRICT,
  reply TEXT NOT NULL CHECK(length(reply) BETWEEN 1 AND 2000),
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  updated_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS review_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE RESTRICT,
  uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  storage_key VARCHAR(180) NOT NULL UNIQUE,
  mime_type VARCHAR(40) NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','image/webp')),
  file_size INTEGER NOT NULL CHECK(file_size BETWEEN 1 AND 2097152),
  visibility VARCHAR(16) NOT NULL DEFAULT 'PRIVATE' CHECK(visibility IN ('PRIVATE','PUBLIC','REMOVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_review_media_review ON review_media(review_id,created_at);

CREATE TABLE IF NOT EXISTS review_votes (
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(review_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_review_votes_review ON review_votes(review_id);

CREATE TABLE IF NOT EXISTS review_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE RESTRICT,
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason_code VARCHAR(40) NOT NULL CHECK(reason_code IN ('SPAM','ABUSE','HARASSMENT','INAPPROPRIATE_IMAGE','PERSONAL_INFORMATION','MISLEADING','ADVERTISEMENT','OTHER')),
  explanation VARCHAR(1000),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','UNDER_REVIEW','RESOLVED','DISMISSED')),
  moderator_id UUID REFERENCES users(id) ON DELETE SET NULL,
  resolution_reason VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  UNIQUE(review_id,reporter_id)
);
CREATE INDEX IF NOT EXISTS idx_review_reports_status_created ON review_reports(status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_review_reports_review ON review_reports(review_id,created_at DESC);

CREATE TABLE IF NOT EXISTS review_rating_summaries (
  product_id UUID PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  review_count INTEGER NOT NULL DEFAULT 0 CHECK(review_count>=0),
  rating_sum INTEGER NOT NULL DEFAULT 0 CHECK(rating_sum>=0),
  one_star INTEGER NOT NULL DEFAULT 0 CHECK(one_star>=0),
  two_star INTEGER NOT NULL DEFAULT 0 CHECK(two_star>=0),
  three_star INTEGER NOT NULL DEFAULT 0 CHECK(three_star>=0),
  four_star INTEGER NOT NULL DEFAULT 0 CHECK(four_star>=0),
  five_star INTEGER NOT NULL DEFAULT 0 CHECK(five_star>=0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS review_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK(id=1),
  submissions_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  verified_purchase_required BOOLEAN NOT NULL DEFAULT TRUE,
  manual_moderation_required BOOLEAN NOT NULL DEFAULT TRUE,
  allow_editing BOOLEAN NOT NULL DEFAULT TRUE,
  eligibility_days INTEGER CHECK(eligibility_days IS NULL OR eligibility_days>0),
  max_title_length INTEGER NOT NULL DEFAULT 120 CHECK(max_title_length BETWEEN 1 AND 300),
  max_comment_length INTEGER NOT NULL DEFAULT 2000 CHECK(max_comment_length BETWEEN 20 AND 10000),
  image_uploads_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  max_images INTEGER NOT NULL DEFAULT 0 CHECK(max_images BETWEEN 0 AND 10),
  helpful_voting_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reporting_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  admin_replies_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO review_settings(id) VALUES(1) ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS review_settings_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  before_values JSONB NOT NULL,
  after_values JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE review_moderation_history ADD COLUMN IF NOT EXISTS action VARCHAR(32) NOT NULL DEFAULT 'STATUS_CHANGE';
ALTER TABLE review_moderation_history ADD COLUMN IF NOT EXISTS revision_id UUID REFERENCES review_revisions(id) ON DELETE SET NULL;

INSERT INTO review_rating_summaries(product_id,review_count,rating_sum,one_star,two_star,three_star,four_star,five_star,updated_at)
SELECT product_id,COUNT(*)::int,SUM(rating)::int,
       COUNT(*) FILTER(WHERE rating=1)::int,COUNT(*) FILTER(WHERE rating=2)::int,
       COUNT(*) FILTER(WHERE rating=3)::int,COUNT(*) FILTER(WHERE rating=4)::int,
       COUNT(*) FILTER(WHERE rating=5)::int,NOW()
FROM reviews WHERE status='APPROVED' GROUP BY product_id
ON CONFLICT(product_id) DO UPDATE SET review_count=EXCLUDED.review_count,rating_sum=EXCLUDED.rating_sum,
  one_star=EXCLUDED.one_star,two_star=EXCLUDED.two_star,three_star=EXCLUDED.three_star,
  four_star=EXCLUDED.four_star,five_star=EXCLUDED.five_star,updated_at=NOW();

COMMIT;
