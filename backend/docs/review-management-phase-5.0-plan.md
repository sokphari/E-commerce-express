# Phase 5.0 — Review Management

## Scope and deliverables

Extend the existing `reviews` source of truth instead of creating a duplicate review table. Add order-item verified purchase eligibility, revisions, explicit moderation states and audit history, product rating summaries, helpful votes, reports, store replies, configurable review settings, public summary/list APIs, customer history and dedicated admin management pages. Preserve existing review content and do not infer verified purchase from a matching product/order alone.

The implementation uses PostgreSQL as the authoritative store. Rating summaries are updated transactionally with publication changes and can be reconciled from eligible approved reviews. A separate persistent review-media path validates image formats and size, strips supported metadata, and keeps media private until review approval; upload remains disabled by default pending operational storage and moderation policy approval.

## Schedule and resources

Estimated full-phase effort: 35–50 engineer-days over 7–10 calendar weeks for one backend engineer, one frontend engineer, part-time QA, and product/moderation/privacy reviewers. Cost is the approved blended day rate multiplied by actual effort; a currency/rate was not supplied.

1. Review audit, legacy policy and UX/API decisions: 3–5 days.
2. Additive migration, verified eligibility and lifecycle: 7–10 days.
3. Customer review history, editing and storefront summary/list: 5–7 days.
4. Admin listing, detail, moderation, replies and reports: 6–8 days.
5. Votes, settings, rating reconciliation and cache behavior: 5–7 days.
6. Security, concurrency, docs, regression and browser QA: 9–13 days.

## Acceptance criteria

- New verified reviews reference a delivered original `order_item`; identity comes only from JWT context and one review per eligible order item is enforced by PostgreSQL.
- Existing reviews are retained; migration does not label them verified without an order-item reference.
- Only approved reviews contribute to public rating averages and distributions. Summary writes are transactionally consistent and can be rebuilt from source reviews.
- Customer edits, withdrawal, reports and helpful votes are owner-scoped and constrained by database rules. Moderation and settings actions are admin-only, reasoned where required, audited, and state-transition validated.
- Customer content is rendered as text, inputs are validated, public APIs omit private moderation information, and report submission does not itself unpublish a review.
- Storefront and admin pages use live APIs, responsive zero-radius styles, pagination/filter states, and honest empty/error states.
- PostgreSQL integration tests cover eligibility, ownership, duplicates, moderation, rating calculations, reports, votes, XSS-safe output and authorization. Existing tests, lint and production build pass.

## Legacy review migration policy

Keep existing review IDs, ratings, comments, statuses, authors and timestamps. Set `order_item_id` only for new submissions. Existing rows remain unverified unless purchase evidence can be explicitly and unambiguously bound later; do not synthesize evidence or delete historic feedback. Preserve the existing moderation audit table and extend it for additional lifecycle events.

## Dependencies and risks

- Moderation standards, edit policy, review eligibility window, report handling and customer notice text require business/privacy approval before final production policy activation.
- Review images use separate storage from payment evidence. Upload remains disabled by default pending storage backup/retention configuration and business approval of moderation policy.
- Current RBAC has only ADMIN and CUSTOMER; moderation and store replies therefore use existing ADMIN access.
- High-volume rating reads may require measured Redis caching later. PostgreSQL summary rows remain rebuildable and authoritative review rows remain source of truth.
- Old reviews without order-item evidence must not be used to claim verified purchase.

## Migration and rollback

Use an additive migration in a transaction where supported, retain all legacy review rows, and avoid database reset. Deploy schema before application code. Rebuild rating summaries from approved reviews after migration. If rollback is required, disable new endpoints and pages while retaining revisions/events/reports and summary tables; do not delete review history or reverse moderation decisions automatically.

## Implementation and validation update — 2026-12-06

- Migration `020_review_management.sql` was applied to the configured local PostgreSQL database. It preserves historical reviews without inventing order-item evidence.
- Added order-item verified-purchase eligibility, one-review-per-order-item constraint, revisions, moderation states/history, product rating summaries, replies, votes, reports, settings/audit, and private review-media records.
- Added customer history/edit/withdraw flows; product review summaries and filters; admin overview/list/detail/moderation/reported/settings pages; ProductCard rating summaries; public and private media authorization; and a summary reconciliation endpoint.
- Fixed transaction read-after-write responses, report queue retention for under-review reports, and public caching for private media. Review content is rendered as escaped React text; no raw HTML rendering was introduced.
- Validation: migration succeeded; backend Jest passes 32 tests across 4 suites; frontend Vite build passes. `npm run lint` exits 0 with existing warnings, including state-in-effect and JSX-key warnings in newly added review screens. Browser visual QA and type checking are not configured/performed.
- Known limitations: customer/admin image previews are not fully integrated into the review detail UI; image upload is disabled by default; notification delivery infrastructure is absent; review analytics are limited to dashboard counts, weighted rating summaries, distributions and moderation duration rather than the complete Phase 6 analytics set; admin list UI still needs product/brand/category/date controls although the API accepts these filters; customer rejected-review edit control needs a UI follow-up.

## Readiness

NOT READY for production rollout or Phase 6.0 until the remaining UI/filter/preview gaps are addressed, moderation/report policy is approved, persistent media backup/retention is configured, and browser visual/security workflow checks are completed.
