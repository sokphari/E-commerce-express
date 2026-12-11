# PhoneHub Phase 6.0 — Core Reports & Analytics Plan

## Scope
Audit and correct the existing admin dashboard/reporting calculations; define a central metric dictionary and Phnom Penh date-range contract; provide server-aggregated business summaries for order value, units, payment/refund activity, current inventory, customers, fulfillment, after-sales, reviews and operational attention; expose role-protected reporting API and navigable report pages; document future extensions and validate calculations. No accounting ledger, supplier/expense module, forecasting, campaign analytics or new operational workflows are included.

## Schedule and resources
Estimate: 10–15 engineering days (1 full-stack engineer, 1 QA/data reviewer part time, 1 business owner for metric sign-off). This repository task delivers the first usable Phase 6.0 foundation; complete Phase 6.0 still needs an additional report-by-report UI/export and production-data validation pass. Internal engineering estimate only; monetary cost depends on the team’s rates and is not stated as a fabricated quote.

1. Audit schema and metric rules: 1–2 days.
2. Backend aggregate/date/security tests: 3–4 days.
3. Frontend dashboard/report navigation and states: 3–4 days.
4. Integration, performance, metric sign-off and docs: 3–5 days.

## Acceptance criteria
- No business-wide KPI is derived from paginated API results or sample data.
- Report date boundaries are ISO local dates interpreted in `Asia/Phnom_Penh`, start-inclusive/end-exclusive; invalid and inverted ranges fail validation.
- Financial totals use database numeric arithmetic and separate successful customer payments from successful refunds and COD settlement events.
- Cancelled orders are excluded from sales; fully refunded orders remain in the original sales cohort, with refund events separately reported.
- Current stock is labeled as a current snapshot and is not altered by historical date filters.
- Cost, gross profit, net profit and inventory cost valuation are unavailable until reliable historical COGS and expense data exists.
- Admin JWT/RBAC guard is retained; errors are not represented as zero-result reports.
- Deterministic tests check exact values, date handling and SQL/API authorization; lint and production builds pass.

## Dependencies and risks
- Existing reporting fields have inconsistent history and do not preserve a campaign discount allocation, acquisition cost or expense ledger.
- Refunds and payment events may use different event timestamps; reporting definitions use successful collection timestamps and successful refund `processed_at`.
- Orders are currently USD at checkout; legacy or future non-USD activity must not be summed into USD. Separate currency views are needed before enabling multi-currency checkout reporting.
- Current stock has no historical snapshots; historical balances cannot be reconstructed reliably from incomplete legacy movements.
- Large unbounded date ranges may require indexes, query plans and cache policy after production volume is measured.
- Rollback: disable report routes/navigation; no operational records are changed. No schema migration is required for this foundation.
