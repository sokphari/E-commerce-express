BEGIN;

CREATE SEQUENCE IF NOT EXISTS rma_reference_seq;
CREATE SEQUENCE IF NOT EXISTS warranty_reference_seq;
CREATE SEQUENCE IF NOT EXISTS warranty_claim_reference_seq;
CREATE SEQUENCE IF NOT EXISTS replacement_reference_seq;
CREATE TABLE after_sales_idempotency (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  operation VARCHAR(60) NOT NULL, idempotency_key UUID NOT NULL, request_fingerprint CHAR(64) NOT NULL,
  result_json JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(actor_user_id,operation,idempotency_key)
);
ALTER TABLE order_items ADD COLUMN return_policy_snapshot JSONB;
ALTER TABLE order_items ADD COLUMN warranty_policy_snapshot JSONB;

CREATE TABLE return_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  product_id UUID REFERENCES products(id) ON DELETE RESTRICT,
  brand_id UUID REFERENCES brands(id) ON DELETE RESTRICT,
  category_id UUID REFERENCES categories(id) ON DELETE RESTRICT,
  return_window_days INTEGER NOT NULL CHECK(return_window_days BETWEEN 0 AND 3650),
  eligible_reasons TEXT[] NOT NULL CHECK(cardinality(eligible_reasons)>0),
  eligible_resolutions TEXT[] NOT NULL CHECK(cardinality(eligible_resolutions)>0),
  condition_requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  refund_shipping_fee BOOLEAN NOT NULL DEFAULT FALSE,
  customer_pays_return_shipping BOOLEAN NOT NULL DEFAULT FALSE,
  evidence_required BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  policy_version INTEGER NOT NULL DEFAULT 1 CHECK(policy_version>0),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK(num_nonnulls(product_id,brand_id,category_id)<=1)
);
CREATE INDEX idx_return_policies_active_scope ON return_policies(active,product_id,brand_id,category_id);

CREATE TABLE warranty_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  product_id UUID REFERENCES products(id) ON DELETE RESTRICT,
  brand_id UUID REFERENCES brands(id) ON DELETE RESTRICT,
  category_id UUID REFERENCES categories(id) ON DELETE RESTRICT,
  provider VARCHAR(32) NOT NULL CHECK(provider IN ('STORE','MANUFACTURER','DISTRIBUTOR')),
  duration_days INTEGER NOT NULL CHECK(duration_days BETWEEN 1 AND 36500),
  start_policy VARCHAR(24) NOT NULL CHECK(start_policy IN ('PURCHASE','DELIVERY')),
  coverage TEXT[] NOT NULL DEFAULT '{}',
  exclusions TEXT[] NOT NULL DEFAULT '{}',
  evidence_required BOOLEAN NOT NULL DEFAULT TRUE,
  repair_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  replacement_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  policy_version INTEGER NOT NULL DEFAULT 1 CHECK(policy_version>0),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK(num_nonnulls(product_id,brand_id,category_id)<=1)
);
CREATE INDEX idx_warranty_policies_active_scope ON warranty_policies(active,product_id,brand_id,category_id);

CREATE TABLE return_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rma_reference VARCHAR(32) NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status VARCHAR(32) NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','AWAITING_RECEIPT','RECEIVED','INSPECTING','RESOLUTION_PENDING','RESOLUTION_IN_PROGRESS','COMPLETED','CANCELLED')),
  customer_note TEXT,
  admin_note TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  idempotency_key UUID NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(customer_id,idempotency_key)
);
CREATE INDEX idx_return_requests_status_date ON return_requests(status,requested_at DESC);
CREATE INDEX idx_return_requests_order ON return_requests(order_id,created_at DESC);

CREATE TABLE return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_request_id UUID NOT NULL REFERENCES return_requests(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_variant_id UUID REFERENCES product_variants(id) ON DELETE RESTRICT,
  requested_quantity INTEGER NOT NULL CHECK(requested_quantity>0),
  received_quantity INTEGER NOT NULL DEFAULT 0 CHECK(received_quantity>=0 AND received_quantity<=requested_quantity),
  reason VARCHAR(48) NOT NULL,
  description TEXT NOT NULL,
  preferred_resolution VARCHAR(24) NOT NULL CHECK(preferred_resolution IN ('FULL_REFUND','PARTIAL_REFUND','REPLACEMENT','REPAIR','RETURN_TO_CUSTOMER')),
  approved_resolution VARCHAR(24) CHECK(approved_resolution IN ('FULL_REFUND','PARTIAL_REFUND','REPLACEMENT','REPAIR','RETURN_TO_CUSTOMER','REJECTED')),
  unit_price_snapshot NUMERIC(12,2) NOT NULL CHECK(unit_price_snapshot>=0),
  quantity_snapshot INTEGER NOT NULL CHECK(quantity_snapshot>0),
  policy_snapshot JSONB NOT NULL,
  eligible_until TIMESTAMPTZ,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(return_request_id,order_item_id)
);
CREATE INDEX idx_return_items_order_item ON return_items(order_item_id);

CREATE TABLE return_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_request_id UUID NOT NULL REFERENCES return_requests(id) ON DELETE RESTRICT,
  from_status VARCHAR(32), to_status VARCHAR(32) NOT NULL, action VARCHAR(40) NOT NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_return_history ON return_status_history(return_request_id,created_at,id);

CREATE TABLE return_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_item_id UUID NOT NULL UNIQUE REFERENCES return_items(id) ON DELETE RESTRICT,
  inventory_return_id UUID UNIQUE REFERENCES inventory_returns(id) ON DELETE RESTRICT,
  received_quantity INTEGER NOT NULL CHECK(received_quantity>0),
  serial_number VARCHAR(120),
  accessories JSONB NOT NULL DEFAULT '[]'::jsonb,
  packaging_condition VARCHAR(32),
  receiving_notes TEXT,
  received_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE return_inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_item_id UUID NOT NULL UNIQUE REFERENCES return_items(id) ON DELETE RESTRICT,
  condition VARCHAR(32) NOT NULL CHECK(condition IN ('SEALED','SELLABLE','OPEN_BOX','DAMAGED','DEFECTIVE','MISSING_PARTS','NOT_MATCHED','PENDING_FURTHER_INSPECTION')),
  checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
  reported_defect TEXT,
  findings TEXT NOT NULL,
  recommended_resolution VARCHAR(32) NOT NULL,
  restock_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  inspector_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  inspected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  correction_of UUID REFERENCES return_inspections(id) ON DELETE RESTRICT,
  UNIQUE(correction_of)
);

CREATE TABLE replacement_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  replacement_reference VARCHAR(32) NOT NULL UNIQUE,
  return_request_id UUID NOT NULL REFERENCES return_requests(id) ON DELETE RESTRICT,
  return_item_id UUID NOT NULL UNIQUE REFERENCES return_items(id) ON DELETE RESTRICT,
  original_order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  original_order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  replacement_variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK(quantity>0),
  price_difference NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','RESERVED','PREPARING','DISPATCHED','COMPLETED','CANCELLED')),
  fulfillment_order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  replacement_shipment_id UUID REFERENCES shipments(id) ON DELETE RESTRICT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX idx_replacements_status ON replacement_orders(status,created_at DESC);

CREATE TABLE product_warranties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warranty_reference VARCHAR(32) NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_variant_id UUID REFERENCES product_variants(id) ON DELETE SET NULL,
  sku_snapshot VARCHAR(100) NOT NULL,
  product_snapshot VARCHAR(240) NOT NULL,
  policy_id UUID REFERENCES warranty_policies(id) ON DELETE SET NULL,
  policy_snapshot JSONB NOT NULL,
  serial_number VARCHAR(120),
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','EXPIRED','VOIDED','REPLACED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(order_item_id), CHECK(expires_at>starts_at)
);
CREATE INDEX idx_product_warranties_customer_expiry ON product_warranties(customer_id,status,expires_at DESC);

CREATE TABLE warranty_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_reference VARCHAR(32) NOT NULL UNIQUE,
  warranty_id UUID NOT NULL REFERENCES product_warranties(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status VARCHAR(32) NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED','UNDER_REVIEW','APPROVED','AWAITING_DEVICE','DEVICE_RECEIVED','DIAGNOSING','REPAIRING','AWAITING_PARTS','REPLACEMENT_PENDING','READY_FOR_RETURN','COMPLETED','REJECTED','CANCELLED')),
  reported_issue TEXT NOT NULL,
  customer_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  diagnosis TEXT,
  rejection_reason TEXT,
  assigned_technician_id UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  idempotency_key UUID NOT NULL,
  request_fingerprint CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(customer_id,idempotency_key)
);
CREATE INDEX idx_warranty_claims_status_date ON warranty_claims(status,requested_at DESC);
CREATE INDEX idx_warranty_claims_customer ON warranty_claims(customer_id,created_at DESC);

CREATE TABLE warranty_claim_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id UUID NOT NULL REFERENCES warranty_claims(id) ON DELETE RESTRICT,
  action VARCHAR(40) NOT NULL, from_status VARCHAR(32), to_status VARCHAR(32),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_warranty_claim_events ON warranty_claim_events(claim_id,created_at,id);

CREATE TABLE repair_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repair_reference VARCHAR(32) NOT NULL UNIQUE,
  claim_id UUID NOT NULL UNIQUE REFERENCES warranty_claims(id) ON DELETE RESTRICT,
  technician_id UUID REFERENCES users(id) ON DELETE SET NULL,
  diagnosis TEXT,
  repair_actions TEXT,
  parts_used JSONB NOT NULL DEFAULT '[]'::jsonb,
  repair_cost NUMERIC(12,2) CHECK(repair_cost IS NULL OR repair_cost>=0),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  quality_result VARCHAR(16) CHECK(quality_result IN ('PASS','FAIL')),
  customer_returned_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE refunds ADD COLUMN return_request_id UUID REFERENCES return_requests(id) ON DELETE RESTRICT;
ALTER TABLE refunds ADD COLUMN return_item_id UUID REFERENCES return_items(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX uq_refunds_return_item ON refunds(return_item_id) WHERE return_item_id IS NOT NULL;

COMMIT;
