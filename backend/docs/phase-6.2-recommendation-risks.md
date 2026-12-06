# Phase 6.2 Risk Register

| Risk | Impact | Mitigation |
|---|---|---|
| Guest session identifier leaks or is reused | Cross-guest history exposure | Generate random UUID locally, validate format, scope every query to it, never link guest history to accounts. |
| Event endpoint is abused | Inflated preferences/trending, DB load | Allowlist events, Redis rate limits, product-view time dedupe, per-actor daily caps, bounded metadata. |
| Client forges purchase/wishlist/cart signals | Ranking manipulation | Accept only browsing intent events; derive conversion, wishlist and cart signals from authoritative tables. |
| Explicit budget is inferred or expanded | User sees unaffordable suggestions | Treat only submitted/saved budget as hard ceiling; do not infer affordability from browsing. |
| Stale cache hides price/stock change | Unavailable or misleading offer | Cache only ranking/candidate IDs briefly and hydrate current active variant prices and reserved-aware stock on every response. |
| Accessory match is wrong | Bad customer experience / returns | Require explicit compatibility specs or an admin-authored relation; show “Related accessories” without sufficient order-association support. |
| Sparse history creates false personalization | Misleading reason labels | Cold-start fallback and reasons only when underlying evidence exists. |
| Sensitive information is retained too long | Privacy/compliance exposure | No sensitive trait inference; configurable retention, customer clear-history action, opt-out, indexed cleanup command. |
| Redis unavailable | Recommendations fail | Cache is optional; database path remains correct and rate limiter’s existing failure behavior remains. |
| Higher event query/write volume | Latency and DB pressure | Indexed bounded event history, dedupe/caps, query limits, no catalog-wide in-memory ranking. |
