# Phase 6.2 — Recommendation Data Design

## Schema additions

Migration `023_personalized_recommendations.sql` adds three bounded, additive tables:

- `customer_recommendation_preferences` stores account-owned opt-in, preferred brand/category IDs, and an optional budget only when `budget_saved_by_choice` is true.
- `customer_product_interactions` stores only the six permitted client interaction types. Each row is scoped to either an authenticated user or a random guest session, has an opaque actor key for aggregate/cache isolation, and retains no raw search query or personal details. `event_id` deduplicates client retries; a unique 30-minute product-view bucket prevents refresh inflation. A user deletion cascades its interaction history.
- `recommendation_settings` stores scoring weights, recency half-life, result/trending caps, association support threshold, and retention period.
- `recommendation_product_associations` contains admin-curated complementary or related product relationships. Product references cascade only when those catalog records are removed.

Migration `024_recommendation_history_user_cascade.sql` adjusts account deletion behavior for installations that already applied migration 023. It prevents a user deletion from leaving an interaction that violates the exclusive user/session ownership check.

## Query and retention strategy

Indexes cover user/session chronological reads, product activity, event-id deduplication, 30-minute view deduplication, and association lookup. Profile queries cap repeated signals per actor/entity/day and apply database-side recency decay. Candidate selection is bounded to 180 products and performs exact numeric budget filtering, active/published visibility, active available variant checks, sale-expiry rules, and active brand/category checks in PostgreSQL.

Wishlist, cart, and delivered purchase signals are read from their authoritative tables rather than accepting client claims. Durable delivered purchases are excluded from a customer's generic personalized candidates; accessory category purchases can recur. Trending aggregates distinct interaction actors, wishlist owners, and delivered orders in the configured window. Frequently Bought Together requires both the configured distinct delivered-order support and a matching `Compatible With`/equivalent specification. If that evidence is absent, only compatible or admin-curated products are returned with the “Related accessories” label.

Preference signals are cached in Redis for 60 seconds using a SHA-256 actor-key digest. Cache invalidation runs after tracked events and preference edits. Candidate products, effective prices, and sellable inventory are queried live, so product data is never trusted from a recommendation cache. PostgreSQL remains the fallback when Redis is unavailable.

Run `npm run recommendations:prune` daily (or on the deployment's existing scheduler) to delete interaction rows older than the admin-configured retention interval. The current deployment has no background worker, so retention cleanup is an operator-scheduled command.

## Privacy boundaries

- The backend derives account ownership from the verified JWT; clients cannot send an owner ID.
- Guest sessions are isolated and never merged into accounts.
- Guest browsing snapshots that do not have consent remain in browser session storage; IDs are sent to the server as a fallback only when the visitor enables personalization.
- Disabling personalization blocks new optional event writes. Customers can clear interaction history without changing orders, carts, or wishlists.
- Budgets are request-only unless the customer explicitly asks to save one to their account.
