# Phase 6.0 Core Reports & Analytics — Implementation Report

Date: 2026-12-07

## Delivered in this implementation slice

- Central `/api/v1/admin/reports` read API, behind the existing global admin JWT/RBAC guard.
- Range validation for ISO local dates, invalid calendar days, and inverted ranges; PostgreSQL converts dates using `Asia/Phnom_Penh` and start-inclusive / end-exclusive predicates.
- Server-side PostgreSQL summaries for order subtotal/value, discounts, delivered orders/value/AOV, actual order-item units, local-day order-value trend, top product lines, category totals, payment attempts, succeeded payments, succeeded refunds, net customer payment amount, current stock and active reservations, movement totals, customer accounts, shipments/delivery time, return and warranty queues, published reviews, COD, and current operational alerts.
- Report screens/routes for overview, sales, orders, financial, profit, inventory, fulfillment, customers, after-sales and reviews. Reports navigation expands automatically when a report route is active.
- Dashboard revenue/units/chart now use server-side aggregates rather than a paginated recent-order result or fabricated chart fallback.
- CSV export for the displayed top product lines, with spreadsheet formula-prefix neutralization.
- Initial metric dictionary, plan/schedule/acceptance criteria/risk notes, and Swagger documentation.
- No operational data migration was needed; reporting is read-only.

## Calculation and data limitations

- Original non-cancelled sales remain in the sales cohort even if a later refund exists. Refunds are separately recognized on successful `refunds.processed_at`; returned merchandise is not subtracted from units or net merchandise sales until a consistent return recognition policy is approved and fully tested.
- Successful payment amounts are restricted to USD and use `paid_at`. Pending/failed attempts use creation date. Successful refunds use processing date. Current checkout is USD; multi-currency reporting needs currency-specific presentation and reconciliation.
- COD collections are cash received from customers. COD settlements are remittances and are never counted as additional customer payments. Outstanding COD is a current balance, independent of selected historical dates.
- Inventory on-hand/reserved/unavailable/available and stock alerts are current snapshots. Historical stock snapshots are not stored, so a past inventory balance cannot be claimed.
- Profit, margin, COGS and inventory acquisition valuation are unavailable because reliable historical purchase cost layers and complete expense records do not exist.
- Active warranty claims and outstanding COD are current-state counts/balances; other cards use their documented event/creation cohorts.

## Not delivered yet / remaining risks

- Phase 6.0 is not complete for production. Date comparison, the full requested preset set, URL persistence, report-specific filtering by product/SKU/brand/category/payment/order/delivery/customer, detailed sales by variant/brand, returns-adjusted merchandise reporting, all report-level breakdown tables/charts, export audit history, full financial permissions separate from operational admin, Redis/cache policy, and large-data query-plan benchmarking remain open.
- Report summaries currently issue a bounded set of independent aggregate queries in parallel; they avoid N+1 row fetching and avoid multiplying financial rows through joins, but representative production-volume `EXPLAIN (ANALYZE, BUFFERS)` and connection-pool impact still need review.
- No browser-based visual QA was available in this run. Oxlint has repository warnings; production bundling succeeds but the JavaScript chunk exceeds Vite's 500 kB advisory threshold.
- There is no accounting/expense/purchase-cost subsystem and none was introduced. Campaign metrics remain a Phase 7+ extension; no campaign attribution is inferred from current discounts.

## Validation

- Backend Jest: 9 suites, 59 tests passed, including the report integration path, role rejection, inverted dates, and actual units / report shape checks.
- Frontend tests: 4 passed.
- Oxlint: exit 0; existing warnings remain, including effect-related warnings.
- Frontend production build: passed; Vite bundle-size advisory remains.
- `git diff --check`: passed.
- No database migration applied.

## Acceptance decision

**NOT READY for the next detailed reporting phase or production analytics sign-off.** The server aggregate foundation is implemented and regression checks pass, but comparisons, full report filters/breakdowns, export governance, cache/performance measurement, and business sign-off of return recognition and payment cohort definitions remain outstanding.
