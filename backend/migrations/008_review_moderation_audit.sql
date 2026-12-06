CREATE TABLE IF NOT EXISTS review_moderation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES reviews(id) ON DELETE RESTRICT,
  changed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  from_status review_status,
  to_status review_status NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_review_moderation_history_review_created ON review_moderation_history(review_id,created_at DESC);
INSERT INTO review_moderation_history(review_id,from_status,to_status,reason)
SELECT id,NULL,status,'Initial state (migration backfill)' FROM reviews
WHERE NOT EXISTS(SELECT 1 FROM review_moderation_history h WHERE h.review_id=reviews.id);
