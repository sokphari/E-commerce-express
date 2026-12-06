# PhoneHub Core Order Management Phase 2.0 Plan

## Scope and deliverables

- Extend existing order list/detail APIs and screens instead of rebuilding them.
- Add a separate fulfillment lifecycle while preserving legacy order status values and customer order compatibility.
- Add explicit, transactionally guarded order actions, persistent idempotency, status history, administrator-only notes, and cancellation/refund-obligation records.
- Integrate confirmation and fulfillment with existing reservations and payment audit records.
- Add real server-side order statistics and filters, invoice preview/print, OpenAPI documentation, and PostgreSQL integration tests.
- Keep delivery-failure/return-to-warehouse states unresolved without restoring stock; driver, carrier, gateway, refunds and after-sales flows remain out of scope.

## Schedule and resources

Estimated effort: 8–12 engineering days for one full-stack engineer: domain/schema review (1–2 days), transactional APIs (3–4 days), admin UI and invoice (2–3 days), tests, migration verification and docs (2–3 days). Uses the existing Node.js, PostgreSQL, React, Vite, Jest and browser tooling; no new paid service or dependency is planned. PostgreSQL test access and browser QA are required.

## Acceptance criteria

- New and legacy orders expose consistent derived lifecycle and fulfillment states without destructive status rewrites.
- Only valid transitions run; COD fulfillment can proceed unpaid, while completion requires delivery and payment confirmation.
- Confirmation verifies active reservations; packing does not change stock; shipping consumes reserved stock once; delivery/completion do not alter stock.
- Cancellation locks/revalidates the order, requires a reason, releases/restores stock correctly, and records an outstanding refund obligation if payment was already collected.
- Duplicate action keys replay the original response; key/payload conflicts return 409. Concurrent conflicting actions cannot both succeed.
- Admin list/filter/statistics, authorized details/history/notes, and historical-data invoice are server-backed and responsive.
- Existing API and customer order behavior remain compatible. Backend regression/concurrency tests, lint and production build pass.

## Risks and dependencies

- Phase 1.2 integration tests pass, but local reconciliation remains NOT READY: historical movements lack before/after evidence and a legacy order mismatch is present. Do not adjust/reset stock from order data; production rollout still requires physical count and audited reconciliation.
- Existing order status enum combines lifecycle and fulfillment. New fields/actions must not reinterpret or rewrite old history; old SHIPPED/DELIVERED values remain accepted as legacy states.
- COD collection is manually audited today; no online provider verification exists. The application must not fabricate successful payments or refunds.
- The existing database has an internal notes field. New authored notes need a separate table to preserve authorship and history; legacy text remains readable.
- Address and item description/price snapshots exist, but historical product imagery may not. Invoice must use stored order facts and avoid claims based on mutable catalog data.
- No delivery carrier, driver, tax identity, or legal invoice address is configured; unsupported details must not be invented.

## Migration and rollback

Use an additive migration only: add fulfillment state, action idempotency, notes and refund-obligation records plus indexes/constraints; backfill derived fulfillment state without rewriting order status or inventory. Deploy migration before code. Roll back by disabling new action routes and deploying compatible code while retaining history/notes/obligations; never reverse stock movements automatically or drop business records.
