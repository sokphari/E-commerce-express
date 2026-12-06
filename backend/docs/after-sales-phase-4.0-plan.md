# Phase 4.0 — Returns, Refunds and Warranty Management

## Scope and deliverables

Implement a policy-configured after-sales workflow: customer-owned RMA requests, eligibility and quantity controls, admin review, warehouse receipt into unavailable stock, inspection-gated stock release, links to the existing refund workflow, warranty policy snapshots, purchase-linked warranty records and owner-scoped claim tracking. Add separate customer/admin routes, admin navigation, audit events, API documentation and PostgreSQL integration coverage.

This phase does not add an external repair center, manufacturer API, dynamic KHQR, automatic refund transfer, accounting ledger, serial/IMEI generation, or new staff identities. Existing ADMIN authorization is used for internal actions. No default return window or warranty duration is assumed; policy records must be configured by the business.

## Schedule and resources

Estimated effort: 30–40 engineer-days over 6–8 calendar weeks for one backend engineer, one frontend engineer, a part-time QA engineer, and business/finance/warehouse reviewers. Cost is rate-dependent: 30–40 engineer-days multiplied by the team’s approved blended day rate; no rate or currency was provided, so a dollar total would be invented.

1. Readiness/schema audit and policy decisions: 3–4 days.
2. Additive schema, policy snapshots, return eligibility/state machine: 6–8 days.
3. Customer RMA and admin review/receiving/inspection UI: 6–8 days.
4. Quarantine inventory and existing refund integration: 4–6 days.
5. Warranty policy, records and customer/admin claims: 5–7 days.
6. Reports, security/concurrency coverage, documentation and regression validation: 6–7 days.

## Acceptance criteria

- No return can exceed delivered order quantities or duplicate an active return claim.
- Only a received return changes on-hand stock; receiving places it in unavailable stock, and a completed sellable inspection transfers it to available without increasing on-hand twice.
- Defective stock remains unavailable; return/refund actions never silently restock.
- Refund amounts use historical order/payment amounts, are capped by collected refundable balances, and use the existing manually verified refund service.
- Historical applicable policy is snapshotted; no invented historical policy or device identity is added.
- Every privileged transition checks RBAC, ownership, allowed state, transaction and durable idempotency; all events identify actor and reason.
- Dedicated responsive pages use live APIs, loading/empty/error/success states and existing zero-radius theme tokens.
- PostgreSQL integration tests cover ownership, eligibility, limits, idempotency, concurrency, stock quarantine/release, refund caps, warranty snapshots and authorization. Existing tests and production build pass.

## Dependencies and unresolved readiness gates

- Business, finance, warehouse and legal review must approve return periods, reasons, fee handling, refund eligibility, warranty scope/duration and exceptions before policies are activated.
- Current authorization supports only ADMIN and CUSTOMER; warehouse, finance, inspection and technician actions therefore remain ADMIN-only until role/permission design is approved.
- Phase 1.2 inventory reconciliation remains NOT READY for production: historical movements lack enough balance snapshots and require physical counts/audited corrections. The after-sales code cannot certify physical inventory.
- Existing inventory return contract can immediately add sellable stock. The new flow must not call it until inspection and must use quarantine quantities transactionally.
- Payment refunds are manual and require actual external transfer evidence and confirmation. No financial transfer is performed by this application.
- Product/device serial-number tracking is not implemented; warranties will be order-item-level, not claims of verified IMEI identity.
- Notification integration and customer evidence viewing need secure, owner-scoped media endpoints.

## Risks, migration and recovery

Risks include issuing refunds against uncollected funds, incorrect policy interpretation, double-restocking, a return/order/payment lock-order deadlock, stale historical catalog data, unauthorized exposure of customer images, and replacement shipments being counted as sales. Use UTC timestamps, preserve original order rows, use exact NUMERIC money, and store policy snapshots. Add schema without resetting data; deploy the migration before application code. Back up PostgreSQL and media storage. Roll back by disabling new after-sales routes/operations; do not drop case/event rows or reverse committed finance/inventory movements automatically. Correct erroneous inventory only through a reviewed idempotent adjustment.

## Readiness decision before work

NOT READY for production after-sales use until the physical inventory reconciliation is signed off and business policies/permissions are approved. Development may proceed with configurable policy records and test-only fixtures; no invented policy defaults are permitted.
