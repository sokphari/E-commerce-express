# Phase 6.2 — Personalized Product Recommendation Plan

## Audit

- Backend follows Express routes → controllers → services → repositories, PostgreSQL via `pg`, Zod validation, JWT/RBAC, and Redis. There is no queue/background worker in the existing deployment; Redis is already used for rate limiting.
- Phase 6.0 supplies effective variant pricing, sale expiry, reservation-aware budget filtering, and a budget recommendation endpoint. Phase 6.1 supplies comparison identifiers/activity in the browser and category comparison metadata. Product specifications remain product-level strings; comparison definitions provide optional typed units and directions.
- Product detail already has a single-query related/compatible/recent endpoint, but its recent history is client-supplied and it is not personalized. The catalog homepage already has reusable ProductCard sections. Wishlist, cart, delivered orders, and review summaries are authoritative existing sources.
- Baseline before Phase 6.2: backend Jest 7 suites / 46 tests passed against the configured local PostgreSQL database. The first sandbox attempt could not connect; rerunning with database access succeeded.
- No external AI/ML service, event queue, or separate analytics infrastructure is present. Event collection will be bounded and asynchronous from the customer’s perspective through a short client request, with strict rate limiting and SQL deduplication; no new worker service is introduced.

## Scope

1. Store minimal permitted browsing/search/compare/budget interaction events with user or random anonymous-session ownership, deduplication, event throttling, and retention.
2. Add privacy preferences and owner-scoped history deletion. Do not persist budgets unless the customer explicitly opts in; default recommendation budget is request/session-only.
3. Build a deterministic rule/content scoring service over a bounded live candidate set, incorporating recency-decayed behavior and authoritative wishlist/purchase data. Enforce active, published, current-price, available-variant, budget, exclusion, and category rules before returning results.
4. Add personalized, trending, wishlist, recent-history, continue-shopping, similar, and supported accessory recommendations. Use purchase association evidence only above a configurable support threshold; otherwise label eligible compatibility results “Related accessories.”
5. Integrate the storefront homepage, product detail, browsing history, account privacy controls, comparison actions, and optional admin settings/curated associations using existing components.
6. Add additive migrations, bounded Redis caching with database fallback and live price/stock validation, OpenAPI documentation, unit/integration/frontend tests, requirements, risk and database docs.

## Estimate and resources

Estimated 3–5 engineering days: schema/API/privacy (1–1.5d), scoring and candidate queries (1–1.5d), UI/admin controls (1–1.5d), tests/security/performance review (0.5–1d). Resources: one full-stack engineer, current PostgreSQL/Redis/Jest/Vite stack, product owner for consent/retention defaults and compatible-product policy. Infrastructure/API cost: no new paid service; no external AI service.

## Acceptance

- Guest sessions are random and isolated; authenticated identity comes only from the verified JWT. Client cannot create purchase events or set a user ID.
- Repeated page refreshes cannot inflate product-view preferences or trends. Events are validated, throttled, capped per actor, and retained only for the configured period.
- Personalization opt-out stops optional collection and returns contextual/non-personalized products. A customer can clear their own history without affecting orders, cart, or wishlist.
- Rankings are deterministic, bounded, diverse, decay with age, cap repeated events, and provide only evidence-backed reasons. Explicit budget/constraints are hard filters, use effective variant prices, and never expand silently.
- Every purchasable recommendation is published, active, has a current price and at least one available variant. Checkout remains authoritative.
- Trending and Frequently Bought Together only use real distinct actors/orders; under-supported accessories are labeled as related and require verified compatibility/curation.
- Existing product, comparison, wishlist, cart, order, review, inventory, and checkout suites remain green. APIs have OpenAPI coverage; admin APIs retain RBAC.
- UI has loading/error/empty states, responsive layouts and light/dark support; no fake ratings, sales, confidence, or popularity values.

## Dependencies and risks

- Consent and retention policy are business/legal decisions; default to personalization enabled only after clear account controls, pseudonymous guest IDs, and 90-day event retention (admin-configurable). No sensitive traits or checkout data are collected.
- Sparse catalog metadata or purchase history reduces similarity evidence; use contextual/cold-start products without claiming personalization.
- Category text/spec inconsistencies can make accessories unsafe; use only explicit compatibility metadata, category rules, or admin-authored associations.
- Preference signals are cached for 60 seconds under a one-way hashed user/session actor key. Candidate prices, active status, and sellable inventory are always read live from PostgreSQL; Redis outage falls back to PostgreSQL.
- Cross-device history requires login and personalization permission. Guest IDs are never merged into user accounts automatically.
- Guest-only browsing snapshots live in session storage. Product IDs are sent to the server as history fallback only after the guest enables personalization.
- Event writes add database traffic; dedupe, rate limits, retention indexes, and bounded candidate queries constrain cost.

## Rollback

Disable the new routes and UI integrations; leave additive tables in place. No existing business records are rewritten or deleted. Existing Phase 6.0/6.1 APIs stay intact.

## Implementation validation

- Migrations 023 and 024 applied to the configured local development database.
- Backend: 8 Jest suites / 57 tests passed, including PostgreSQL integration coverage for guest consent and isolation, duplicate events, browser-history clearing, budget ceilings, similarity/accessory endpoints, and admin/customer RBAC.
- Frontend: 2 Node tests passed; production Vite build passed; oxlint exited successfully with existing React hook/style warnings. The minified JavaScript bundle is above Vite's 500 kB advisory threshold.
- OpenAPI generation was checked for the recommendation/customer/admin routes.

The phase is implemented but still has bounded follow-up work before treating every optional acceptance item as complete: recommendation click-through and conversion attribution are not recorded, the deployment must schedule the retention command, and responsive behavior has been build/lint verified rather than manually exercised in desktop/tablet/mobile browsers.
