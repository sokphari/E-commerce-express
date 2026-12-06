# Phase 6.1 — Product Comparison Implementation Plan

## Audit and existing architecture

- Storefront: React 19, Vite, React Router, Tailwind 4, Lucide. `ProductCard` is shared by catalog, recommendations, and wishlist; `ProductDetailPage` owns variant choice and Phase 6.0 Budget Assistant. `api/client.js` centralizes requests and session handling.
- Backend: Express 5, PostgreSQL, Zod validation, routes → controllers → services → repositories. Public product endpoints are guest accessible; admin routes use existing JWT/RBAC middleware.
- Products have category/brand, product variants with SKU, prices, sale expiry, stock and reservation data, and product images. Price authority is the existing SQL effective-price expression. Inventory availability subtracts active reservations.
- Specifications currently are product-level `(spec_key, spec_value, sort_order)` strings. They have no data types, units, category configuration, group, or comparison direction. Variant values include color, storage, RAM, price, SKU and stock.
- No existing comparison state, API, route, category compatibility policy, or admin attribute catalog exists. The category parent tree is the existing administrator-configured compatibility basis; compare only products in the same category tree. No new external services are needed.

## Scope

1. Add guest/authenticated comparison state in localStorage containing IDs only; hydrate current product/variant data from one public API request.
2. Add compare actions to shared product cards and product details, a floating tray, max-four limit, replacement/removal/clear, and shareable product+variant URL.
3. Add a responsive comparison page with dynamic rows from stored product specifications and variant fields, budget status, difference filtering, price-based best value, variant changes, wishlist/cart actions, and unavailable product handling.
4. Add validated public comparison endpoint, one batched PostgreSQL query, same-category-tree validation, and current price/stock calculations.
5. Add category comparison-attribute definitions (type, unit, group, order, comparable/filterable flags, and direction) and admin-only management endpoints. Use configured direction only to mark objectively best numeric values; unknown attributes remain neutral.
6. Add migration, Swagger docs, tests, risk record, functional requirements and roadmap update.

## Schedule, resources and cost

Estimate: 2–4 engineering days: audit and API/schema (0.5–1 day), comparison state/API/UI (1–2 days), admin attribute setup, test and responsive refinement (0.5–1 day). Resources: one full-stack engineer, existing PostgreSQL/Jest/Vite toolchain, product owner review for category compatibility and attribute direction. Cost: existing infrastructure only; no paid API, AI, or new runtime dependency.

## Acceptance criteria

- Only 2–4 items can enter comparison; the tray may show one pending item. Duplicate product+variant pairs and incompatible category trees are rejected. Users can replace, remove, clear, change variant, and share ordered identifiers.
- Guest and authenticated sessions work without authentication; storage contains identifiers and optional budget only, never authoritative prices or stock. Refresh rehydrates current data and stale/unpublished items are handled visibly.
- One bounded API request returns products, selected variants, current effective price, sellable quantity, published rating and specs. Invalid variants and over-limit payloads are rejected; variant ownership is checked.
- Budget calculations use integer cents and do not hide over-budget items unless the user enables that filter. Shipping and tax are excluded and labeled.
- Specs are data-driven; missing values display “Not specified”; differences use normalized values where units are explicitly configured. “Best” is only marked for configured higher/lower attributes and lowest current price.
- Add-to-cart and wishlist reuse current APIs. Out-of-stock variants remain viewable but cannot be added to cart. Comparison has no inventory/order side effects.
- UI supports keyboard access, light/dark themes, narrow screens with table-only horizontal scrolling, loading/error/empty states, and no whole-page horizontal overflow.
- Backend and frontend tests cover comparison validation, variant pricing/stock, hierarchy compatibility, attribute rendering, budgets, persistence, share URLs, and existing checkout/inventory regressions. Swagger and roadmap are current.

## Risks and mitigations

- Variant price/stock can change after hydration: compare output is informational; cart/checkout revalidate through existing authoritative services.
- Product specification strings are incomplete/inconsistent: show missing values plainly; do not infer data. Admin-defined metadata controls grouping, units, and numeric direction.
- Category hierarchy may be too broad for some product groups: use same root category by default, keep compatibility logic centralized, and allow future explicit compatibility mapping without frontend hardcoding.
- LocalStorage may be disabled or stale: catch storage failures, validate identifiers server-side, and provide clear invalid-item feedback.
- Comparison URL length/abuse: cap at four items, validate UUIDs, rate-limit with existing public API middleware, and omit budget from share links by default.
- New admin attribute definitions must not affect catalog/checkout: isolate new tables/endpoints and keep price, inventory, and order services untouched.

## Data and API design

- Add `category_comparison_attributes`; index `(category_id, display_order)` and unique `(category_id, code)`.
- `POST /api/v1/products/compare` accepts 1–4 `{productId, variantId?}` items and optional decimal-string budget. One item supports tray hydration; the comparison view requires two.
- Admin CRUD routes are under `/api/v1/admin/categories/:categoryId/comparison-attributes` and use existing administrator authorization.
- Share URL: `/compare?items=<product-uuid>.<variant-uuid>,...`; budget stays in local state unless the customer explicitly selects “include budget in link”.

## Rollback

Disable comparison routes and UI; leave the additive attribute table in place. No existing product, order, cart, or inventory data is rewritten.

## Implementation and verification

- Implemented public comparison endpoint, category attribute administration, local identifier-only comparison state, tray, shareable comparison page, variant controls, budget/difference/best-value views, and shared product-card/detail actions.
- Migration `022_category_comparison_attributes.sql` was applied to the configured local PostgreSQL database. No product, cart, order, or inventory rows were rewritten.
- Backend Jest: 7 suites, 46 tests passed. Frontend Node test runner: comparison URL serialization/parsing tests. Frontend lint exits 0 with warnings, including existing application warnings and hook warnings in newly touched comparison screens. Vite production build passed; the main JavaScript chunk exceeds Vite’s 500 kB advisory threshold.
- `git diff --check` and `node -c` checks for changed backend modules passed. Browser/device visual QA was not available; responsive behavior still needs manual review.
- Status: IMPLEMENTED; automated validation passes after the frontend tests pass. Production release remains contingent on visual QA and normal deployment review.
