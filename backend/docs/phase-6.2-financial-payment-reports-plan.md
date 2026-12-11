# Phase 6.2 Financial & Payment Reports — Plan

Date: 2026-12-07

## Scope and deliverables

Implement read-only, admin-authorized financial reporting on existing PostgreSQL payment, payment-attempt, payment-verification, refund, COD collection/settlement and reconciliation records. Deliver a financial overview, transaction/method/KHQR/COD/settlement/driver/customer-balance/refund/reconciliation/discrepancy/cash-receipt report views, consistent Phnom Penh date filters, comparisons, paginated detail queries, audited CSV exports, API documentation, metric dictionary, and deterministic financial tests. Keep payment execution, refund execution, accounting ledger, bank sync, dynamic KHQR, and promotion attribution out of scope.

Reuse Phase 6.0 reporting infrastructure and Phase 6.1 period/filter/export conventions. No report endpoint may update operational financial rows.

## Schedule and resources

Estimate: 10–15 engineering days, plus business and QA review:

| Work | Estimate |
|---|---:|
| Schema, acceptance and metric audit | 1–2 days |
| PostgreSQL aggregates, filters and indexes | 3–4 days |
| API routes, services, exports and Swagger | 2–3 days |
| Admin pages, charts and responsive states | 2–3 days |
| Deterministic tests, regression, query review and docs | 2–3 days |

Resources: one full-stack engineer; part-time QA; business/finance owner to approve definitions for customer obligations, settlement recognition and cash receipt scope. Cost is estimated as effort only; no hourly rate or budget was provided.

## Acceptance criteria

- Financial totals are PostgreSQL numeric aggregates and remain currency-separated; no JS floating-point total is authoritative.
- Each source relationship is aggregated before joins; multiple attempts, verifications, refunds, reconciliation items or settlement items cannot multiply totals.
- Recognition date is explicit per metric; current balances are labeled snapshots and never presented as historical balances.
- Successful payments/refunds and verified COD remittances use their actual completion/verification timestamps; submitted receipts and delivered shipments alone do not imply receipts/collections.
- Filters and exports share the same query semantics, allowlisted sorting, server pagination and limits. CSV escapes formula input and export events are audited.
- Existing admin JWT/RBAC remains in force; 401/403 and invalid filters return correct errors. No private evidence or secrets are exposed.
- Every displayed unsupported/incomplete measure is marked unavailable with its reason; no fabricated zeros or accounting claims.
- New integration tests assert exact known amounts, currency separation, duplicate-join resistance, access control and date boundaries.
- Backend tests, frontend tests/lint/build, Swagger generation, migration review and responsive browser checks complete before readiness.

## Risks and dependencies

- Phase 6.0 and Phase 6.1 are still marked NOT READY in their existing reports. In particular, Phase 6.1 return recognition needs business approval; migration 025, realistic query plans and browser QA remain pending. This work does not change those gates.
- There is no general payment allocation ledger, customer balance snapshot, or complete cash ledger. Outstanding customer balances can only be a current order-level estimate from successful allocations available in source records. Historical balances are unavailable.
- COD settlement rows represent driver remittance, not new customer receipts. Collection and settlement totals must be kept separate.
- KHQR is manually verified; submitted evidence is not proof of funds and automatic bank confirmation is unavailable.
- Payment methods have multiple currencies but historical conversion/rates are absent. Currency totals cannot be combined.
- Store-side direct cash receipts and authorized cash adjustments are not recorded as a complete event ledger; net company cash receipts may be incomplete and must show an availability warning.
- Duplicate reference constraints prevent many duplicates from being recorded. The report can show recorded reconciliation duplicates and suspected duplicate references, not infer unrecorded bank activity.
- Large-table query performance depends on index deployment and production-like data. Redis caching is deferred until every relevant mutation has a reliable invalidation hook; stale financial summaries are a higher risk than an uncached read.

## Database strategy and rollback

Prefer no schema changes for the first implementation. Add only additive, reversible indexes after measuring the actual report predicates. Do not rewrite financial history, reset databases, or add duplicate reporting ledgers. If an index migration is necessary, deploy it separately, inspect it in staging, and roll back by dropping only the new named indexes. No seed or production migration is run by this phase implementation.

## Implementation sequence

1. Confirm phase readiness and audit source semantics.
2. Extend the central metric dictionary with recognition timestamps and limitations.
3. Add read-only repository aggregates and validated admin endpoints.
4. Add period comparisons and server-side CSV exports with audit events.
5. Build responsive financial overview and detail report pages using existing admin components.
6. Add deterministic integration coverage and Swagger.
7. Run regression, frontend checks, inspect SQL/index plans where PostgreSQL is available, and complete browser QA.
8. Publish readiness report; do not start Phase 6.3 until acceptance gates pass.
