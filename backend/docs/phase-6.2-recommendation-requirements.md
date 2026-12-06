# Phase 6.2 Functional Requirements

- Record only PRODUCT_VIEW, PRODUCT_SEARCH, CATEGORY_VIEW, BRAND_VIEW, PRODUCT_COMPARE, and BUDGET_SEARCH as client-originated events. Purchase, wishlist, and cart preferences come from authoritative order/wishlist/cart tables; never trust client purchase claims.
- Bind each event to the authenticated JWT subject or a random UUID guest session. Reject event fields that try to provide user identity, price, payment, address, or order data. Deduplicate product views by actor/product/time window and repeated client event IDs.
- Preferences support a personalization toggle and explicit brand/category choices. Budget is request-scoped by default; persistence requires an explicit user choice.
- Personalized recommendations use a bounded pool and deterministic category/brand/spec/price/availability/content ranking, capped decayed interaction signals, diversity, and evidence-based reason strings. Hard filters are applied before scoring.
- Endpoints: interaction intake; personalized, trending, recent, continue-shopping, wishlist, similar and accessory recommendations; authenticated preference get/update/history clear; admin settings and curated product associations.
- Recommendations never reserve stock, add to cart, create orders, change prices, or bypass checkout validation. Recommendation attribution is not causal sales analytics.
- Guest state is scoped by random local session UUID. Registered history and preferences are owner-scoped. Opt-out disables optional tracking and personalized history output; non-personalized contextual recommendations remain available.
