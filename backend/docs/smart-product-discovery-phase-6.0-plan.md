# Phase 6.0 — Smart Product Discovery & Budget Recommendation

## Audit findings

- The public product API already supports search, category/brand, variant attributes, price bounds, stock, rating sort and pagination. It does not yet provide min-rating/discount filtering or a dedicated budget endpoint.
- Product variant prices are PostgreSQL `NUMERIC(12,2)` and checkout converts stored decimal strings to integer cents. Budget filtering should compare numeric values in PostgreSQL and must not calculate authoritative prices with JavaScript floating point.
- Current list price bounds use separate variant `EXISTS` clauses. A multi-variant product can incorrectly match a range when one variant is below the minimum and a different variant is above the maximum. This must be corrected so every required attribute and price bound applies to the same variant.
- Active variant `sale_price` has no expiration column. Add an optional expiration timestamp and use one effective-price expression consistently in catalog, cart, product details, recommendations and checkout. Existing sale prices remain valid when the expiry is null.
- Existing inventory reservations are part of available stock. Budget recommendations must exclude inactive products/variants and only count unreserved, sellable quantity.
- The storefront currently has a home catalog and product details but no paginated discovery page. Add `/products` and preserve existing `/` homepage behavior.

## Scope and deliverables

1. Correct and extend server-side product filters: price range, attributes on a single matching variant, category, brand, availability, minimum published rating, discounts, search, sort and pagination.
2. Add guest-accessible, deterministic budget recommendations, ordered by available-stock status, preference match, published rating, discount, then price proximity; no AI or synthetic popularity data.
3. Add a paginated `/products` discovery page with shareable URL query state, price presets/range inputs, budget entry, active filter chips, responsive controls and honest loading/error/empty states.
4. Add a product-detail Budget Assistant with exact cents-based affordability/shortage display and real backend alternatives. It never changes the user's entered budget or blocks product browsing.
5. Add optional sale-price expiry metadata to variants and use current effective price at read and checkout time.
6. Add API documentation, backend unit/integration coverage, frontend tests where the current toolchain permits, and update roadmap/risk records after validation.

## Schedule, resources and cost

- Estimated schedule: 2–3 development days, matching the requested phase constraint: audit/schema/API (0.5–1 day), discovery UI and detail assistant (1 day), automated regression/security checks and refinements (0.5–1 day).
- Required resources: one full-stack engineer and existing PostgreSQL/Jest/Vite toolchain; product owner review for price preset thresholds and promotion policy.
- Cost: no additional services, AI APIs or infrastructure. Engineering cost is the team's existing internal allocation; no external spend is planned.

## Acceptance criteria

- Decimal prices are validated and compared by PostgreSQL numeric; negative/invalid ranges fail, equal min/max works, and exact max-budget prices are included.
- Every requested variant attribute and price constraint matches the same active variant; variants out of stock, unavailable units, inactive products and deleted products are not recommended.
- Expired sale prices fall back to regular prices in catalog, cart, recommendations and checkout; null expiry preserves existing sale behavior.
- Budget response is paginated, deterministic, and includes original/effective price, remaining budget, stock availability and evidence-based label/rank data without exposing internal costs.
- `/products` filters and search round-trip through URL parameters, reset cleanly, keep pagination server-side, and work responsively without losing light/dark styling.
- Product detail shows an exact remaining amount or shortage and alternatives only when relevant; browsing above budget remains possible.
- Existing order, cart, inventory and checkout regression tests remain passing; OpenAPI is updated; no unresolved critical errors remain.

## Dependencies and risks

- `sale_price` expiration changes checkout price authority. Migration 021 must be additive and safe for existing rows; checkout must re-read the current expiration inside its existing transaction.
- Promotion semantics today are a manual variant sale price, not a campaign engine. Expiry support will apply to that field; coupon/payment behavior stays unchanged.
- Category names and product specifications are inconsistent across seeded products. Attribute matching remains explicit over existing variant fields and queryable product specs, with no inferred compatibility claims.
- Low stock can change immediately. Results are informative only; checkout continues to revalidate stock and price under its existing transaction.
- Search inputs and query parameters are guest-accessible; schemas bound their length, decimal precision, enum values and pagination.

## Migration and recovery

- Create additive `021_variant_sale_expiry.sql`, nullable `sale_price_expires_at TIMESTAMPTZ`; do not rewrite existing prices or seed fake expiry dates.
- Deploy migration before API code. Existing sale prices with a null expiry remain active until an administrator changes the variant.
- Rollback by disabling the new budget endpoint/UI and reverting code while retaining the nullable column. Do not remove or rewrite product/checkout history.

## Implementation status

IMPLEMENTED; automated validation passed on 2026-12-06. Migration 021 was applied to the configured local PostgreSQL database. Backend Jest: 6 suites, 41 tests passed, including exact-budget boundary, combined same-variant filters, stock availability, and expired-sale scenarios. Frontend Oxlint exits 0; it reports existing React effect/JSX-key warnings, with no lint errors. Vite production build succeeds; Vite reports the current main bundle exceeds its advisory 500 kB threshold. `node -c` passed for changed backend modules.

Manual browser QA on desktop/tablet/mobile and dedicated frontend component tests remain outstanding because the current frontend package has no browser/component test runner. No new testing dependency was introduced. The UI is responsive by CSS breakpoints and the API suite verifies the server behavior, but those checks do not replace visual/device QA.
