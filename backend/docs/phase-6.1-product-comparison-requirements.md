# Phase 6.1 Functional Requirements

- Customers can add eligible products and variants to a comparison tray, compare two to four items, replace or remove items, clear the tray, and resume after refresh/navigation.
- Products must be published and undeleted. Selected variants must belong to the product. Comparisons are limited to the same category tree. Duplicate product/variant pairs are forbidden.
- The comparison page shows current product and variant identity, SKU, brand, category, price/discount, availability, rating/review count, warranty when present, and dynamic comparable specifications.
- Difference filtering compares normalized values. Missing data is explicit. Best-value highlights use lowest effective price or category attribute metadata with an explicit numeric direction.
- Customers can enter a private budget, see remaining amount/shortage for every item, and optionally filter to within-budget products. Budget is excluded from share URLs by default.
- Customers can select another eligible variant, add available variants to cart, use wishlist, open product detail, and share a validated comparison URL.
- Comparison is read-only for price, inventory, checkout, and orders. Only identifiers and optional preferences are persisted client-side.
- Admins can define category-scoped comparison attribute label/code/type/unit/group/order/comparable/filterable/direction using existing RBAC.
