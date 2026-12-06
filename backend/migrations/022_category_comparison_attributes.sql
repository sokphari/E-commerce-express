CREATE TABLE category_comparison_attributes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  code VARCHAR(100) NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  label VARCHAR(120) NOT NULL,
  data_type VARCHAR(20) NOT NULL DEFAULT 'text' CHECK (data_type IN ('text', 'number', 'decimal', 'boolean', 'enum', 'measurement')),
  unit VARCHAR(40),
  group_name VARCHAR(100) NOT NULL DEFAULT 'Specifications',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_comparable BOOLEAN NOT NULL DEFAULT TRUE,
  is_filterable BOOLEAN NOT NULL DEFAULT FALSE,
  comparison_direction VARCHAR(10) NOT NULL DEFAULT 'neutral' CHECK (comparison_direction IN ('higher', 'lower', 'neutral')),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (category_id, code)
);

CREATE INDEX idx_category_comparison_attributes_order
  ON category_comparison_attributes (category_id, is_enabled, display_order);
