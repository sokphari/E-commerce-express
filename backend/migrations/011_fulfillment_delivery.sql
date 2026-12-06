BEGIN;

CREATE TABLE fulfillments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  status VARCHAR(32) NOT NULL DEFAULT 'AWAITING_PICKING'
    CHECK (status IN ('AWAITING_PICKING','PICKING','INVESTIGATION','PICKED','PACKED','DISPATCHED','COMPLETED','CANCELLED')),
  assigned_warehouse_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  package_count INTEGER CHECK (package_count IS NULL OR package_count > 0),
  package_weight_kg NUMERIC(10,3) CHECK (package_weight_kg IS NULL OR package_weight_kg >= 0),
  packing_notes TEXT,
  picking_started_at TIMESTAMPTZ,
  picked_at TIMESTAMPTZ,
  packed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_fulfillments_status_created ON fulfillments(status, created_at);

CREATE TABLE fulfillment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_id UUID NOT NULL REFERENCES fulfillments(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL UNIQUE REFERENCES order_items(id) ON DELETE RESTRICT,
  product_variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  sku_snapshot VARCHAR(100) NOT NULL,
  product_name_snapshot VARCHAR(200) NOT NULL,
  variant_snapshot TEXT,
  ordered_quantity INTEGER NOT NULL CHECK (ordered_quantity > 0),
  picked_quantity INTEGER NOT NULL DEFAULT 0 CHECK (picked_quantity >= 0 AND picked_quantity <= ordered_quantity),
  warehouse_location VARCHAR(120),
  inspection_status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (inspection_status IN ('PENDING','PASSED','FAILED')),
  product_condition VARCHAR(32),
  inspection_notes TEXT,
  inspected_by UUID REFERENCES users(id) ON DELETE SET NULL,
  inspected_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_fulfillment_items_fulfillment ON fulfillment_items(fulfillment_id, created_at);

CREATE TABLE fulfillment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_id UUID NOT NULL REFERENCES fulfillments(id) ON DELETE RESTRICT,
  fulfillment_item_id UUID REFERENCES fulfillment_items(id) ON DELETE RESTRICT,
  action VARCHAR(40) NOT NULL,
  from_status VARCHAR(32),
  to_status VARCHAR(32),
  quantity INTEGER CHECK (quantity IS NULL OR quantity >= 0),
  reason TEXT,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_fulfillment_events_history ON fulfillment_events(fulfillment_id, created_at, id);

CREATE TABLE delivery_driver_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  driver_reference VARCHAR(60) NOT NULL UNIQUE,
  display_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  provider_name VARCHAR(120),
  driver_type VARCHAR(16) NOT NULL DEFAULT 'INTERNAL' CHECK (driver_type IN ('INTERNAL','EXTERNAL')),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_delivery_driver_status_name ON delivery_driver_profiles(status, display_name);

CREATE TABLE shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_number VARCHAR(48) NOT NULL UNIQUE,
  fulfillment_id UUID NOT NULL UNIQUE REFERENCES fulfillments(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  status VARCHAR(40) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PREPARING','PACKED','ASSIGNED','SHIPPED','OUT_FOR_DELIVERY','DELIVERED','DELIVERY_FAILED','RETURN_TO_WAREHOUSE_PENDING','RETURNED_TO_WAREHOUSE','CANCELLED')),
  delivery_method VARCHAR(40) NOT NULL DEFAULT 'STANDARD',
  delivery_provider VARCHAR(120),
  tracking_number VARCHAR(120) UNIQUE,
  driver_profile_id UUID REFERENCES delivery_driver_profiles(id) ON DELETE SET NULL,
  recipient_snapshot JSONB NOT NULL,
  delivery_instructions TEXT,
  shipping_fee NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  cod_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cod_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  package_count INTEGER NOT NULL CHECK (package_count > 0),
  package_weight_kg NUMERIC(10,3) CHECK (package_weight_kg IS NULL OR package_weight_kg >= 0),
  estimated_delivery_at TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_shipments_status_created ON shipments(status, created_at DESC);
CREATE INDEX idx_shipments_driver_status ON shipments(driver_profile_id, status);
CREATE INDEX idx_shipments_order ON shipments(order_id);

CREATE TABLE shipment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  fulfillment_item_id UUID NOT NULL UNIQUE REFERENCES fulfillment_items(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  sku_snapshot VARCHAR(100) NOT NULL,
  product_name_snapshot VARCHAR(200) NOT NULL,
  variant_snapshot TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_shipment_items_shipment ON shipment_items(shipment_id);

CREATE TABLE shipment_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  from_status VARCHAR(40),
  to_status VARCHAR(40) NOT NULL,
  action VARCHAR(48) NOT NULL,
  reason TEXT,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_shipment_status_history ON shipment_status_history(shipment_id, created_at, id);

CREATE TABLE delivery_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  driver_profile_id UUID NOT NULL REFERENCES delivery_driver_profiles(id) ON DELETE RESTRICT,
  assignment_status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (assignment_status IN ('ACTIVE','REASSIGNED','COMPLETED','CANCELLED')),
  delivery_instructions TEXT,
  estimated_delivery_at TIMESTAMPTZ,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reassignment_reason TEXT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX uq_active_shipment_assignment ON delivery_assignments(shipment_id) WHERE assignment_status='ACTIVE';
CREATE INDEX idx_delivery_assignments_driver ON delivery_assignments(driver_profile_id, assigned_at DESC);

CREATE TABLE delivery_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
  driver_profile_id UUID REFERENCES delivery_driver_profiles(id) ON DELETE SET NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  result VARCHAR(16) NOT NULL CHECK (result IN ('DELIVERED','FAILED')),
  failure_reason VARCHAR(60),
  driver_notes TEXT,
  next_action VARCHAR(32),
  rescheduled_at TIMESTAMPTZ,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(shipment_id, attempt_number)
);
CREATE INDEX idx_delivery_attempts_shipment ON delivery_attempts(shipment_id, attempt_number DESC);

CREATE TABLE delivery_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE RESTRICT,
  recipient_name VARCHAR(150) NOT NULL,
  confirmation_code VARCHAR(32),
  delivery_notes TEXT,
  confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cod_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  expected_amount NUMERIC(12,2) NOT NULL CHECK (expected_amount > 0),
  collected_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (collected_amount >= 0 AND collected_amount <= expected_amount),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status VARCHAR(20) NOT NULL DEFAULT 'NOT_COLLECTED' CHECK (status IN ('NOT_COLLECTED','COLLECTED','DISPUTED')),
  collection_reference VARCHAR(120) UNIQUE,
  collection_method VARCHAR(40),
  collected_by_driver_id UUID REFERENCES delivery_driver_profiles(id) ON DELETE SET NULL,
  collected_at TIMESTAMPTZ,
  evidence_note TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status='COLLECTED' AND collected_amount=expected_amount AND collected_at IS NOT NULL) OR status<>'COLLECTED')
);
CREATE INDEX idx_cod_collections_status ON cod_collections(status, created_at DESC);

CREATE TABLE cod_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_reference VARCHAR(64) NOT NULL UNIQUE,
  driver_profile_id UUID REFERENCES delivery_driver_profiles(id) ON DELETE SET NULL,
  provider_name VARCHAR(120),
  expected_amount NUMERIC(12,2) NOT NULL CHECK (expected_amount > 0),
  received_amount NUMERIC(12,2) NOT NULL CHECK (received_amount >= 0),
  variance_amount NUMERIC(12,2) GENERATED ALWAYS AS (expected_amount - received_amount) STORED,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING_VERIFICATION' CHECK (status IN ('PENDING_VERIFICATION','SETTLED','DISPUTED')),
  settlement_note TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (status<>'SETTLED' OR variance_amount=0)
);
CREATE INDEX idx_cod_settlements_status_created ON cod_settlements(status, created_at DESC);

CREATE TABLE cod_settlement_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id UUID NOT NULL REFERENCES cod_settlements(id) ON DELETE RESTRICT,
  cod_collection_id UUID NOT NULL UNIQUE REFERENCES cod_collections(id) ON DELETE RESTRICT,
  expected_amount NUMERIC(12,2) NOT NULL CHECK (expected_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_cod_settlement_items_settlement ON cod_settlement_items(settlement_id);

CREATE TABLE fulfillment_idempotency (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  operation VARCHAR(100) NOT NULL,
  idempotency_key VARCHAR(100) NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  result_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(actor_user_id, operation, idempotency_key)
);

COMMIT;
