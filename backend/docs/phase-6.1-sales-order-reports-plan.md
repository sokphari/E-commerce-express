# Phase 6.1 Sales & Order Reports — Plan

## Phase 6.0 gate audit
The report at `docs/phase-6.0-reports-implementation-report.md` records NOT READY. The shared API and date handling exist, but period comparison, comprehensive filters, report exports, and production query/cache validation do not. This phase will build the sales/order reporting subset on that base; it does not silently reclassify Phase 6.0 as accepted.

## Scope
Implement server-side, admin-only sales summary/trends, product and variant performance, brand/direct-category performance, best/slow selling lists, order-level discount reporting, order analytics, cancellation analytics, historical line transactions, comparisons, filtered CSV export, corresponding page routes and subnavigation. Reuse the existing date validation, admin layout/API authentication and numeric PostgreSQL aggregates. Add read-oriented indexes only if needed.

## Schedule and resources
Estimate 8–12 engineering days: 1 full-stack engineer (6–8 days), QA/data analyst (2–3 days), business owner for return and metric sign-off (0.5–1 day). This is an engineering effort estimate, not a monetary quote; rates are not available. Current implementation will deliver the core subset and identify any remaining acceptance gaps.

1. Schema and metric audit: 1 day.
2. Aggregate/repository/API work, filters, pagination and comparison: 3–4 days.
3. Dedicated report pages and CSV export: 2–3 days.
4. Deterministic accuracy/security/regression validation and docs: 2–4 days.

## Acceptance criteria
- Sales only use delivered original sale orders, excluding cancelled, pending and replacement fulfillment orders.
- Historical order-item unit price, quantity, line total, SKU/name snapshot are used; current prices never recalculate history.
- Only completed return cases with physical receipt, refund resolution and succeeded linked refund count as recognized merchandise returns; recognition uses refund processed timestamp.
- Order-level discounts remain unattributed; no product/variant/brand/category discount allocation is fabricated. Product contribution and rankings use clearly labelled gross sales until item allocation exists.
- Order completion/cancellation rates share the same created-order cohort and are labelled as current status of that cohort.
- Filters, allowlisted sorting, server pagination, comparison and exports use the same validated filter contract. CSV protects spreadsheet formulas; export activity is audited.
- Brand/category labels use current catalog relations because historical brand/category snapshots do not exist; direct category rows do not roll child values into parents.
- No N+1 reads; SQL aggregates prior to joining one-to-many data; tests assert exact values with deterministic PostgreSQL fixtures.

## Dependencies and risks
- `order_items` preserve SKU, name, variant text, historical unit price, quantity and line total, but not product/variant reference snapshots beyond nullable FKs. Deleted products can be grouped by snapshots; variant attributes and brand/category may disappear/change.
- `orders.discount_amount` is order-level. There is no allocation per order item, no discount type/source, and current checkout writes zero discounts. Item-level/brand/category net sales after discounts are unavailable until attribution exists.
- Return item receipt, approved resolution, linked refund and processed status exist. This plan uses fully completed, physically received refund-resolution items with a succeeded linked refund; replacement/repair is excluded from sales return revenue. Business owner must sign off this policy.
- Historical order status records have legacy backfill limitations. Status analytics are current status for orders created in selected dates, not a point-in-time historical status reconstruction.
- Multi-currency transaction data exists, but checkout product prices are USD and orders lack currency. Sales/order report money remains USD; other currencies are never converted or mixed.
- Additive indexes can be rolled back by dropping the named indexes; no data rewrite or reset. Existing API `/api/v1/admin/reports` remains compatible.
- Redis caching is deferred unless clear invalidation is available; stale financial reporting is riskier than uncached reads. Measure query plans before adding cache semantics.

## Implementation status (2026-12-07)

Core implementation now includes admin-only sales summaries/trends, product/variant/brand/direct-category performance, discounts, historical transaction rows with bounded CSV export, slow-selling inventory candidates, order cohort analytics, and cancellation analysis. Dedicated React routes are under `/admin/reports/sales/*` and `/admin/reports/orders/*`. The API inherits existing JWT/RBAC protection. Additive indexes are defined in migration `025_sales_order_reporting_indexes.sql` and should be applied through normal migrations after backup and rollback review.

Acceptance gaps remain pending validation: business owner approval of the return recognition policy; order-level discount allocation and historical brand/category snapshots are absent from the schema; product/variant/category filters currently accept UUID values rather than catalog selectors; performance plans and production-scale pagination require validation; gross profit cannot be calculated without historical acquisition costs. Phase 6.0 remains NOT READY according to its own implementation report.
