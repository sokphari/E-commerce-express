# PhoneHub Payment Management — Phase 3.0 Plan

## Scope and deliverables

Audit the current `payments` table, checkout, order state machine, COD collections and settlements, then extend them without replacing their existing source records. Phase 3.0 delivers: normalized payment events and attempts; controlled manual bank-transfer verification; live payment statistics and transaction search/export; refund obligations with approval and separately confirmed execution; COD linking and settlement visibility using the existing fulfillment tables; manual reconciliation sessions; configurable supported payment instructions; printable verified receipts; admin/customer payment access; API documentation; and integration/security tests. No live provider, KHQR, card handling, automated bank connection, customer returns, or general ledger is included.

## Schedule and resources

Estimate: 20–28 engineer-days (4–6 weeks for one full-stack engineer plus QA/finance review), with backend, frontend, PostgreSQL, QA, and one business owner/finance reviewer. Suggested sequence: (1) audit/state and money policy, 2–3 days; (2) additive schema/backfill review, 3–4; (3) transaction/verification/COD integration, 4–5; (4) refund and reconciliation workflows, 4–6; (5) payment methods, dashboard, receipts and UI, 3–5; (6) security/concurrency/regression and docs, 4–5. Labor cost is `20–28 × the team’s agreed engineer-day rate`; no vendor or provider fees are expected in Phase 3.0. Rates were not supplied, so a currency total would be invented.

## Dependencies and readiness gates

- Existing JWT/RBAC, PostgreSQL, orders, reservations, and Phase 2.1 COD tables.
- A configured, independently verifiable business bank account/reference process for approving transfers.
- A finance owner to define refund approval limits and business display timezone.
- Before production financial use, resolve the Phase 1.2 physical stock/ledger review. Current read-only result: 28/29 variants flagged for manual review and 1 legacy order movement mismatch. No stock or historical payment will be silently corrected.

## Monetary and state policy

- PostgreSQL `NUMERIC(12,2)` amounts; USD is the current store currency and is stored on every new financial row. Never sum across currencies.
- Decimal arithmetic is performed in PostgreSQL; API amounts remain decimal strings. No JavaScript float is authoritative.
- Existing payment row remains the order’s initial payment transaction. Attempts, verification, refunds, and events are separate child ledgers. Existing `payments.status`/`orders.payment_status` remain compatibility projections for the existing order and fulfillment services.
- A manual transfer succeeds only after an authorized administrator independently confirms the receiving bank record and records a reason/reference. COD collection remains owned by the existing fulfillment collection record; a finance settlement never creates a second customer payment.
- Refund request/approval creates an obligation only. `SUCCEEDED` is recorded only after a human confirms an external/manual transfer reference. Partial refunds are tracked in refund rows; the legacy order payment enum is not rewritten to imply a partial state.
- Historical rows are preserved and backfilled only with stable IDs/currency and a mapping of their already-recorded status; no missing bank evidence or payment success is invented.

## Migration, rollback and recovery

Use a forward-only additive migration with nullable/derived fields and new child tables, unique constraints, and indexes. Apply under a backup and verify counts/sums before and after. Do not delete or re-key historical payments. Rollback is application feature disablement; schema rollback is deliberately not automated because dropping financial history is unsafe. Repair uses a reviewed forward migration and append-only corrective events.

## Acceptance criteria

- All sensitive routes require existing authenticated ADMIN authorization; customer endpoints enforce ownership.
- No unrestricted status mutation, mock success, duplicate external transfer reference, duplicate idempotent operation, excess refund, duplicate COD payment, or cross-currency aggregation.
- Successful payments/refunds, outstanding balances, COD driver obligations and reconciliation variances are derived from persisted records using exact decimal SQL.
- Search/filter/sort/pagination/export are server-side; dashboard numbers come from PostgreSQL; empty/error states are distinct.
- Add tests for ownership, RBAC, state transitions, verification, refund bounds/concurrency, idempotency, COD integration, reconciliation, migration preservation and transaction rollback.
- Existing backend tests, frontend lint/build and available browser flows pass; no provider integration is represented as tested.

## Risks and controls

| Risk | Control |
| --- | --- |
| Legacy `PAID` rows lack independent evidence | Preserve the recorded state, surface historical provenance, never claim newly verified evidence |
| Current schema uses one payment enum for order and transaction state | Add normalized state separately and keep the legacy field as a compatibility projection |
| Duplicate transfer submissions | Scoped unique external references, row locks, persistent idempotency fingerprints |
| Refund double payment or over-refund | Lock original payment, sum successful plus reserved refund obligations, separate approval and confirmation |
| COD double counting | Reuse `cod_collections`/`cod_settlements`; payment read models link to the one collection record |
| Misleading reconciliation | Sessions preserve unmatched/variance rows; completion requires explicit resolution and never mutates old transactions |
| Inventory/order legacy discrepancies | Keep production release NOT READY until the existing stock audit is manually resolved |
| Payment-method configuration enables unsupported provider | Allow only supported manual methods; provider credentials are excluded |

## Phase 3.1 gateway readiness

Phase 3.1 requires Phase 3.0 acceptance, reconciled legacy inventory/orders, finance-approved bank/refund policy, provider sandbox credentials obtained outside source control, signed webhook contract, replay protection, provider idempotency, and tested asynchronous/late payment behavior. No gateway is enabled by this phase.
