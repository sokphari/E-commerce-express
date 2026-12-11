# Phase 6.1 Sales & Order Reports — Implementation Report

Date: 2026-12-07

## Status

Core code and automated checks are implemented. Business and production acceptance remains **NOT READY** until the return recognition policy is approved, migration 025 is applied through the deployment process, query plans are reviewed against realistic data volume, and desktop/tablet/mobile browser QA is completed. Phase 6.0 remains separately **NOT READY** per its existing report.

## Scope delivered

- Admin-only sales summary, daily/weekly/monthly/yearly trends, previous equal-length period comparison, gross/discount/return/net measures, units, AOV, and weekday/hour breakdowns.
- Paginated, searchable, sortable product, variant, brand, category, and slow-selling reports using historical order-item line snapshots.
- Current variant available stock included alongside variant sales; slow-selling candidates exclude out-of-stock products and distinguish newly listed products.
- Unattributed order-level discount report; transaction-level historic order-line report.
- Filtered CSV exports for products, variants, brands, categories, discounts, slow products, and transactions, capped at 10,000 rows, spreadsheet-formula escaped, and audit logged.
- Order-created cohort status metrics and trends, payment/delivery method grouping, cancellations with event details, cancellation reasons, method rates and cancellation duration.
- Dedicated React routes and report tabs. Existing JWT authentication and ADMIN authorization protect all API requests through the current admin router.
- SQL indexes for the main report filters; no data rewrite or destructive migration.

## Metrics and known data limits

- Sales use historical `order_items` name/SKU/variant text, unit price, quantity and line total. Only currently DELIVERED original orders count as sales; replacement fulfillment orders are excluded.
- Discounts are stored at order level. They are not allocated to lines, brands, or categories; reports label them unattributed and do not manufacture campaign attribution.
- Return value is recognized at successful linked USD refund processing after physical receipt and completed return resolution, capped at historical returned item value. The business owner must approve this policy.
- Brand and category grouping uses current catalog relationships because historical snapshots are absent. Category totals are direct-assignment only, with no parent roll-up.
- Completion/cancellation rates use current status for orders created in the selected cohort. Legacy status history is not a reliable historical as-of snapshot.
- Profit/margin remains unavailable without historical acquisition cost and operating expense data. Order value is not revenue collected and canceled order value is not a financial loss.

## API and database changes

New paths are nested under `/api/v1/admin/reports`:

- `/sales/summary`, `/sales/trends`, `/sales/breakdowns`
- `/sales/products`, `/sales/variants`, `/sales/brands`, `/sales/categories`, `/sales/slow-products`
- `/sales/discounts`, `/sales/transactions`, `/sales/export.csv`
- `/orders/summary`, `/orders/trends`, `/orders/breakdowns`
- `/orders/cancellations`, `/orders/cancellations/summary`

Common query fields include local `from`/`to`, search, relevant UUID dimensions, pagination, allowlisted sorting, direction, and trend grouping. Existing `/api/v1/admin/reports` remains available.

Migration `025_sales_order_reporting_indexes.sql` adds indexes only. It was not applied as part of this change. Apply it with `cd backend && npm run migrate` only in the intended environment after database backup and migration review. Rollback is to drop the six named indexes; no data changes need reversal.

## Modified files

- Backend routes/controllers: `src/routes/admin-report.routes.js`, new `src/routes/sales-order-report.routes.js`, new `src/controllers/sales-order-report.controller.js`.
- Backend reports: new `src/repositories/sales-order-report.repository.js`, new `src/services/reports/sales-order-report.service.js`, new `src/utils/report-period.js`.
- Database: new `migrations/025_sales_order_reporting_indexes.sql`.
- Tests: `tests/integration/core-flow.test.js`, new `tests/unit/report-period.test.js`.
- Frontend: `src/App.jsx`, `src/api/client.js`, new `src/pages/SalesOrderReportsPage.jsx`, `src/index.css`.
- Documentation: `docs/phase-6.1-sales-order-reports-plan.md`, `docs/phase-6.0-reporting-metric-dictionary.md`, `file.md`.

## Validation

- Backend: 10 suites passed, 63 tests passed.
- Frontend: 4 tests passed.
- Frontend lint: exits successfully; existing repository lint warnings remain, including a React effect warning on the new report page.
- Frontend production build: passed. Vite reports the main JavaScript bundle exceeds its 500 kB advisory threshold.
- Backend JavaScript syntax and `git diff --check`: passed.
- No TypeScript project/type-check script is configured. Manual browser visual QA and realistic-data query-plan validation were not run.

## Planning, resources and risks

Planning estimate remains 8–12 engineering days across one full-stack engineer, part-time QA/data review, and business owner policy sign-off. This is effort rather than a monetary estimate; no billing rate was provided. The implementation is complete for a core phase, with final acceptance tasks listed above. Migration strategy is additive and reversible by dropping its indexes. Redis caching is intentionally deferred until invalidation and freshness rules are defined.

## Recommended next phase

Obtain business sign-off for return recognition and discount treatment, apply the indexes in a staging database, review `EXPLAIN (ANALYZE, BUFFERS)` on representative large data, and finish responsive browser QA. Then add historical discount allocations and campaign attribution as part of a later promotion/marketing data model rather than backfilling invented data.
