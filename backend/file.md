# PhoneHub Backend Progress

This file explains what has already been completed so teammates can quickly understand the current project state.

## Project Scope Read

We reviewed `PHONEHUB_PROJECT_SCOPE.md`.

PhoneHub is planned as a production-style e-commerce REST API for phones and accessories.

Main backend stack:

- Node.js
- Express.js
- PostgreSQL
- `pg`
- JWT
- bcrypt
- Zod
- Redis later
- Swagger later
- Docker later

The project should follow this structure:

- routes
- controllers
- services
- repositories
- middleware
- validators
- utils
- migrations

## Backend Foundation Completed

Basic Express backend foundation has been created.

Completed files:

- `server.js`
- `src/app.js`
- `src/config/env.js`
- `src/config/database.js`
- `src/routes/health.routes.js`
- `src/middleware/not-found.middleware.js`
- `src/middleware/error.middleware.js`
- `.env.example`
- `.gitignore`

Current foundation features:

- Express app setup
- JSON request parsing
- Helmet security headers
- CORS setup
- Morgan request logging
- Central 404 handler
- Central error handler
- PostgreSQL pool config
- Environment config wrapper

Available health endpoints:

```http
GET /
GET /api/v1/health
GET /api/v1/health/db
```

## Database Schema Completed

Initial PostgreSQL schema and migration runner have been created.

Completed files:

- `migrations/001_initial_schema.sql`
- `scripts/migrate.js`
- `docs/DATABASE_SCHEMA.md`

Package script added:

```bash
npm run migrate
```

Migration was successfully applied to PostgreSQL.

Created tables:

- `users`
- `refresh_tokens`
- `addresses`
- `brands`
- `categories`
- `products`
- `product_variants`
- `product_images`
- `product_specifications`
- `carts`
- `cart_items`
- `orders`
- `order_items`
- `payments`
- `inventory_movements`
- `schema_migrations`

Important database decisions:

- UUID primary keys are used.
- Money fields use `NUMERIC(12,2)`.
- Timestamps use `TIMESTAMPTZ`.
- User roles use `ADMIN` and `CUSTOMER`.
- Product stock belongs to `product_variants`, not `products`.
- Order items store product snapshots for historical accuracy.
- Refresh tokens are stored as hashes, not raw tokens.

## Authentication Completed

Authentication module has been implemented.

Completed files:

- `src/routes/auth.routes.js`
- `src/controllers/auth.controller.js`
- `src/services/auth.service.js`
- `src/repositories/user.repository.js`
- `src/repositories/refresh-token.repository.js`
- `src/validators/auth.validator.js`
- `src/middleware/auth.middleware.js`
- `src/middleware/validate.middleware.js`
- `src/utils/api-error.js`
- `src/utils/password.js`
- `src/utils/jwt.js`
- `src/utils/user.js`
- `src/controllers/user.controller.js`
- `src/routes/user.routes.js`

Available auth endpoints:

```http
POST /api/v1/auth/register
POST /api/v1/auth/login
POST /api/v1/auth/refresh
POST /api/v1/auth/logout
GET  /api/v1/users/me
```

Authentication features:

- Customer registration
- Login
- bcrypt password hashing
- JWT access tokens
- JWT refresh tokens
- Refresh token rotation
- Logout by revoking refresh token
- Protected route middleware
- Role authorization helper
- Zod request validation
- Safe user response without `password_hash`

Security notes:

- Passwords are never stored as plain text.
- Password hashes are never returned in API responses.
- Refresh tokens are stored as SHA-256 hashes.
- JWTs include a random `jti` so tokens stay unique even when generated quickly.
- In production, real secrets must be set in `.env`.

Required `.env` values:

```env
JWT_ACCESS_SECRET=your_real_access_secret
JWT_REFRESH_SECRET=your_real_refresh_secret
```

## Verification Already Done

The following checks passed:

- App loads successfully.
- Database migration runs successfully.
- Running migration again skips already-applied migration.
- Register endpoint works.
- Login endpoint works.
- Protected `GET /api/v1/users/me` works with Bearer token.
- Refresh token endpoint works.
- Logout endpoint works.
- Temporary auth test users were cleaned up.

## Authorization and Admin Setup Completed

Admin role protection has been added.

Completed files:

- `src/routes/admin.routes.js`
- `src/controllers/admin.controller.js`
- `scripts/create-admin.js`

Updated files:

- `src/app.js`
- `package.json`
- `.env.example`

Available admin test endpoint:

```http
GET /api/v1/admin/me
```

This endpoint requires:

- Valid Bearer access token
- User role must be `ADMIN`
- User status must be `ACTIVE`

Admin creation command:

```bash
npm run create-admin -- --email=admin@example.com --password=password --firstName=PhoneHub --lastName=Admin
```

The command can also use environment variables:

```env
ADMIN_FIRST_NAME=PhoneHub
ADMIN_LAST_NAME=Admin
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change_me_admin_password
```

Authorization verification already done:

- Customer token calling `GET /api/v1/admin/me` returns `403`.
- Admin token calling `GET /api/v1/admin/me` returns `200`.
- Admin creation script refuses to run without email/password.

## Brand Module Completed

Brand management has been implemented.

Completed files:

- `src/routes/brand.routes.js`
- `src/routes/admin-brand.routes.js`
- `src/controllers/brand.controller.js`
- `src/services/brand.service.js`
- `src/repositories/brand.repository.js`
- `src/validators/brand.validator.js`
- `src/utils/brand.js`
- `src/utils/slug.js`
- `src/utils/pagination.js`

Updated files:

- `src/app.js`
- `src/routes/admin.routes.js`

Public brand endpoints:

```http
GET /api/v1/brands
GET /api/v1/brands/:slug
```

Admin brand endpoints:

```http
GET    /api/v1/admin/brands
POST   /api/v1/admin/brands
PATCH  /api/v1/admin/brands/:id
DELETE /api/v1/admin/brands/:id
```

Brand features:

- Public users can list active brands.
- Public users can view active brand details by slug.
- Admins can list all brands.
- Admins can create brands.
- Admins can update brands.
- Admins can archive brands by setting status to `INACTIVE`.
- Brand slugs are generated automatically from the name if not provided.
- Duplicate brand slugs return `409`.
- List endpoints support pagination.
- List endpoints support search.
- Admin list endpoint can filter by status.

Brand verification already done:

- Admin can create a brand.
- Public list can see an active brand.
- Public detail can see an active brand by slug.
- Duplicate brand slug is rejected with `409`.
- Admin can update a brand.
- Customer is blocked from admin brand creation with `403`.
- Admin can archive a brand.
- Archived brand is hidden from public detail route.

## Category Module Completed

Category management has been implemented.

Completed files:

- `src/routes/category.routes.js`
- `src/routes/admin-category.routes.js`
- `src/controllers/category.controller.js`
- `src/services/category.service.js`
- `src/repositories/category.repository.js`
- `src/validators/category.validator.js`
- `src/utils/category.js`

Updated files:

- `src/app.js`
- `src/routes/admin.routes.js`

Public category endpoints:

```http
GET /api/v1/categories
GET /api/v1/categories/:slug
```

Admin category endpoints:

```http
GET    /api/v1/admin/categories
POST   /api/v1/admin/categories
PATCH  /api/v1/admin/categories/:id
DELETE /api/v1/admin/categories/:id
```

Category features:

- Public users can list active categories.
- Public users can view active category details by slug.
- Admins can list all categories.
- Admins can create categories.
- Admins can update categories.
- Admins can archive categories by setting status to `INACTIVE`.
- Categories can be nested with `parentId`.
- Category slugs are generated automatically from the name if not provided.
- Duplicate category slugs return `409`.
- A category cannot be its own parent.
- Missing parent categories are rejected.
- List endpoints support pagination.
- List endpoints support search.
- List endpoints can filter by `parentId`.
- Admin list endpoint can filter by status.

Category verification already done:

- Admin can create a root category.
- Admin can create a child category with `parentId`.
- Public list can see active root categories.
- Public detail can see an active category by slug.
- Duplicate category slug is rejected with `409`.
- Admin can update a category.
- Self-parent update is rejected with `400`.
- Customer is blocked from admin category creation with `403`.
- Admin can archive a category.
- Archived category is hidden from public detail route.

## Product Module Completed

Product management has been implemented.

Completed files:

- `src/routes/product.routes.js`
- `src/routes/admin-product.routes.js`
- `src/controllers/product.controller.js`
- `src/services/product.service.js`
- `src/repositories/product.repository.js`
- `src/validators/product.validator.js`
- `src/utils/product.js`

Updated files:

- `src/app.js`
- `src/routes/admin.routes.js`

Public product endpoints:

```http
GET /api/v1/products
GET /api/v1/products/:slug
```

Admin product endpoints:

```http
GET    /api/v1/admin/products
POST   /api/v1/admin/products
PATCH  /api/v1/admin/products/:id
DELETE /api/v1/admin/products/:id
```

Product features:

- Public users can list active, non-archived products.
- Public users can view active product details by slug.
- Admins can list products.
- Admins can create products.
- Admins can update products.
- Admins can archive products by setting status to `INACTIVE` and `deleted_at`.
- Products can reference brands and categories.
- Product slugs are generated automatically from the name if not provided.
- Duplicate product slugs return `409`.
- Missing brand/category references are rejected.
- Inactive brand/category references are rejected.
- List endpoints support pagination.
- List endpoints support search.
- List endpoints support brand and category filters.
- List endpoints support featured filter.
- List endpoints support sorting by newest, price, and name.

Product verification already done:

- Admin can create a product linked to a brand and category.
- Public list can filter and see active products.
- Public detail can see an active product by slug.
- Duplicate product slug is rejected with `409`.
- Admin can update a product.
- Customer is blocked from admin product creation with `403`.
- Missing brand reference is rejected with `404`.
- Admin can archive a product.
- Archived product is hidden from public detail route.

## Product Variant Module Completed

Product variant management has been implemented.

Completed files:

- `src/routes/admin-product-variant.routes.js`
- `src/controllers/product-variant.controller.js`
- `src/services/product-variant.service.js`
- `src/repositories/product-variant.repository.js`
- `src/validators/product-variant.validator.js`
- `src/utils/product-variant.js`

Updated files:

- `src/routes/admin.routes.js`

Admin product variant endpoints:

```http
GET    /api/v1/admin/variants
GET    /api/v1/admin/products/:productId/variants
POST   /api/v1/admin/products/:productId/variants
PATCH  /api/v1/admin/variants/:id
DELETE /api/v1/admin/variants/:id
```

Variant features:

- Admins can list variants.
- Admins can list variants for one product.
- Admins can create variants for a product.
- Admins can update variant SKU, attributes, price, sale price, stock, threshold, and status.
- Admins can archive variants by setting status to `INACTIVE`.
- SKU must be unique.
- Variant belongs to a valid, non-archived product.
- Sale price cannot be greater than price.
- Stock quantity cannot be negative.
- Low stock threshold cannot be negative.
- List endpoint supports pagination.
- List endpoint supports product filter.
- List endpoint supports status filter.
- List endpoint supports low-stock filter.

Variant verification already done:

- Admin can create a variant for a product.
- Admin can list variants by product.
- Admin can list all variants with product filter.
- Duplicate SKU is rejected with `409`.
- Admin can update stock, price, and sale price.
- Low-stock filter can find a variant below threshold.
- Customer is blocked from admin variant creation with `403`.
- Invalid sale price is rejected with `400`.
- Admin can archive a variant.

## Search, Filter, and Pagination Improvements Completed

Product browsing filters have been improved to use product variant data.

Updated files:

- `src/repositories/product.repository.js`
- `src/services/product.service.js`
- `src/validators/product.validator.js`
- `src/utils/product.js`

Improved product list endpoint:

```http
GET /api/v1/products
GET /api/v1/admin/products
```

New/expanded product query filters:

```text
search
brandId
categoryId
isFeatured
color
storage
ram
minPrice
maxPrice
availability=in_stock
availability=out_of_stock
sort=newest
sort=price_asc
sort=price_desc
sort=name_asc
sort=name_desc
page
limit
```

Product list responses now include variant-derived summary fields:

```text
minEffectivePrice
maxEffectivePrice
totalStockQuantity
activeVariantCount
```

Search/filter verification already done:

- Product list can filter by variant color.
- Product list can filter by variant storage.
- Product list can filter by variant RAM.
- Product list can filter by variant effective price range.
- Product list can filter by in-stock availability.
- Product list can filter by out-of-stock availability.
- Product list can sort by variant effective price.
- Pagination metadata still works.
- Invalid price ranges are rejected with `422`.

## Address Module Completed

Customer address management has been implemented.

Completed files:

- `src/routes/address.routes.js`
- `src/controllers/address.controller.js`
- `src/services/address.service.js`
- `src/repositories/address.repository.js`
- `src/validators/address.validator.js`
- `src/utils/address.js`

Updated files:

- `src/app.js`

Customer address endpoints:

```http
GET    /api/v1/addresses
POST   /api/v1/addresses
PATCH  /api/v1/addresses/:id
PATCH  /api/v1/addresses/:id/default
DELETE /api/v1/addresses/:id
```

Address features:

- Customers can list their own addresses.
- Customers can create addresses.
- Customers can update their own addresses.
- Customers can delete their own addresses.
- Customers can set one address as default.
- First customer address automatically becomes default.
- Only one default address is kept per customer.
- Address ownership is enforced.
- Unauthenticated users cannot access address routes.

Address verification already done:

- Missing auth is rejected with `401`.
- First created address becomes default.
- Creating another default address unsets the previous default.
- Listing addresses returns only the current customer's addresses.
- Customer can update their own address.
- Cross-user address update is rejected with `404`.
- Customer can set an address as default.
- Customer can delete their own address.

## Cart Module Completed

Customer cart management has been implemented.

Completed files:

- `src/routes/cart.routes.js`
- `src/controllers/cart.controller.js`
- `src/services/cart.service.js`
- `src/repositories/cart.repository.js`
- `src/validators/cart.validator.js`
- `src/utils/cart.js`

Updated files:

- `src/app.js`

Customer cart endpoints:

```http
GET    /api/v1/cart
POST   /api/v1/cart/items
PATCH  /api/v1/cart/items/:id
DELETE /api/v1/cart/items/:id
DELETE /api/v1/cart
```

Cart features:

- Customers can view their cart.
- Cart is created automatically for a customer when needed.
- Customers can add product variants to cart.
- Adding the same variant again increases the existing cart item quantity.
- Customers can update cart item quantity.
- Customers can remove one cart item.
- Customers can clear the whole cart.
- Cart totals are calculated on the backend.
- Cart uses variant effective price: `sale_price` when present, otherwise `price`.
- Product must be active.
- Variant must be active.
- Quantity must be positive.
- Quantity cannot exceed available variant stock.
- Cart item ownership is enforced.

Cart verification already done:

- Missing auth is rejected with `401`.
- Customer can add a variant to cart.
- Duplicate add merges into one cart item.
- Over-stock add is rejected with `400`.
- Customer can update cart item quantity.
- Cross-user cart item delete is rejected with `404`.
- Customer can remove a cart item.
- Customer can clear cart.

## Checkout and Orders Module Completed

Checkout and order management has been implemented.

Completed files:

- `src/routes/checkout.routes.js`
- `src/routes/order.routes.js`
- `src/routes/admin-order.routes.js`
- `src/controllers/checkout.controller.js`
- `src/controllers/order.controller.js`
- `src/services/checkout.service.js`
- `src/services/order.service.js`
- `src/repositories/checkout.repository.js`
- `src/repositories/order.repository.js`
- `src/validators/checkout.validator.js`
- `src/validators/order.validator.js`
- `src/utils/order.js`

Updated files:

- `src/app.js`
- `src/routes/admin.routes.js`

Customer checkout/order endpoints:

```http
POST /api/v1/checkout
GET  /api/v1/orders
GET  /api/v1/orders/:id
POST /api/v1/orders/:id/cancel
```

Admin order endpoints:

```http
GET   /api/v1/admin/orders
GET   /api/v1/admin/orders/:id
PATCH /api/v1/admin/orders/:id/status
```

Checkout features:

- Checkout validates the customer's address.
- Checkout validates the cart is not empty.
- Checkout validates products and variants are active.
- Checkout validates stock is still enough.
- Checkout calculates totals on the backend.
- Checkout creates order and order item snapshots.
- Checkout reduces variant stock.
- Checkout creates inventory movement records.
- Checkout creates a payment record.
- Checkout clears the cart after success.
- Checkout runs inside a PostgreSQL transaction.

Order features:

- Customers can list their own orders.
- Customers can view their own order details.
- Customers can cancel eligible orders.
- Admins can list all orders.
- Admins can view any order details.
- Admins can update order status through legal transitions.
- Cancelling an order restores variant stock and creates `ORDER_CANCEL` inventory movements.

Checkout/order verification already done:

- Checkout creates an order from cart.
- Checkout creates order item snapshot.
- Checkout creates payment record.
- Variant stock is reduced.
- Cart is cleared after checkout.
- Customer can list orders.
- Customer can view order detail.
- Admin can list orders.
- Admin can update status from `PENDING` to `CONFIRMED`.
- Invalid status transition is rejected with `400`.
- App and order modules load successfully after stock-restore cancellation update.

## Payment and Inventory Audit Endpoints Completed

Admin payment and inventory movement visibility has been implemented.

Completed files:

- `src/routes/admin-payment.routes.js`
- `src/routes/admin-inventory-movement.routes.js`
- `src/controllers/payment.controller.js`
- `src/controllers/inventory-movement.controller.js`
- `src/services/payment.service.js`
- `src/services/inventory-movement.service.js`
- `src/repositories/payment.repository.js`
- `src/repositories/inventory-movement.repository.js`
- `src/validators/payment.validator.js`
- `src/validators/inventory-movement.validator.js`
- `src/utils/inventory-movement.js`

Updated files:

- `src/routes/admin.routes.js`

Admin payment endpoints:

```http
GET   /api/v1/admin/payments
GET   /api/v1/admin/payments/:id
PATCH /api/v1/admin/payments/:id/status
```

Admin inventory movement endpoints:

```http
GET /api/v1/admin/inventory-movements
GET /api/v1/admin/variants/:variantId/inventory-movements
```

Payment features:

- Admins can list payments.
- Admins can filter payments by order, status, and payment method.
- Admins can view payment detail.
- Admins can update payment status.
- Updating payment status also updates the related order payment status.

Inventory movement features:

- Admins can list inventory movements.
- Admins can filter by variant, type, reference type, and reference id.
- Admins can view movement history for one variant.
- Movement responses include basic variant and product context.

Payment/inventory verification already done:

- Checkout creates a payment and inventory movement.
- Admin can list pending payments.
- Admin can view payment detail.
- Admin can update payment status to `PAID`.
- Admin can list inventory movements by order reference id.
- Admin can list movements for one variant.
- Temporary test records were cleaned up in the same test script.

## Wishlist Module Completed

Customer wishlist management has been implemented.

Completed files:

- `migrations/002_create_wishlists.sql`
- `src/routes/wishlist.routes.js`
- `src/controllers/wishlist.controller.js`
- `src/services/wishlist.service.js`
- `src/repositories/wishlist.repository.js`
- `src/validators/wishlist.validator.js`
- `src/utils/wishlist.js`

Updated files:

- `src/app.js`

Customer wishlist endpoints:

```http
GET    /api/v1/wishlist
POST   /api/v1/wishlist/:productId
DELETE /api/v1/wishlist/:productId
```

Wishlist features:

- Customers can list saved products.
- Customers can add active products to wishlist.
- Customers can remove products from wishlist.
- Wishlist stores products, not variants.
- Duplicate wishlist items are rejected with `409`.
- Inactive products are rejected.
- Wishlist ownership is enforced by logged-in user.
- `wishlists` table has unique `user_id + product_id` protection.

Wishlist verification already done:

- Missing auth is rejected with `401`.
- Customer can add an active product.
- Duplicate add is rejected with `409`.
- Customer can list own wishlist.
- Another customer cannot see the first customer's wishlist.
- Inactive product add is rejected with `400`.
- Customer can remove wishlist item.
- Removing missing item returns `404`.
- Temporary test records were cleaned up in the same test script.

## Reviews Module Completed

Customer product reviews and admin moderation have been implemented.

Completed files:

- `migrations/003_create_reviews.sql`
- `src/routes/review.routes.js`
- `src/routes/admin-review.routes.js`
- `src/controllers/review.controller.js`
- `src/services/review.service.js`
- `src/repositories/review.repository.js`
- `src/validators/review.validator.js`
- `src/utils/review.js`

Updated files:

- `src/app.js`
- `src/routes/admin.routes.js`

Public/customer review endpoints:

```http
GET    /api/v1/products/:productId/reviews
POST   /api/v1/products/:productId/reviews
PATCH  /api/v1/reviews/:id
DELETE /api/v1/reviews/:id
```

Admin review endpoints:

```http
GET   /api/v1/admin/reviews
PATCH /api/v1/admin/reviews/:id/status
```

Review features:

- Public users can list approved reviews for a product.
- Customers can review active products after a delivered purchase.
- Customers can update their own reviews.
- Updating a review resets status to `PENDING`.
- Customers can delete their own reviews.
- Admins can list reviews by product, user, and status.
- Admins can approve, reject, or return reviews to pending.
- Rating is limited to 1 through 5.
- One customer can only review a product once.

Review verification already done:

- Customer without delivered purchase is rejected with `403`.
- Customer with delivered purchase can create review.
- New review starts as `PENDING`.
- Duplicate review is rejected with `409`.
- Admin can list pending reviews.
- Admin can approve review.
- Public review list shows approved reviews.
- Customer update resets review status to `PENDING`.
- Cross-user delete is rejected with `404`.
- Owner can delete review.
- Temporary test records were cleaned up in the same test script.

## Automated Tests Completed

Core integration tests have been added with Jest and Supertest.

Completed files:

- `jest.config.js`
- `tests/setup-env.js`
- `tests/integration/core-flow.test.js`

Updated files:

- `package.json`
- `package-lock.json`
- `src/app.js`
- `src/config/env.js`

New test commands:

```bash
npm test
npm run test:watch
```

Test coverage currently includes:

- Customer registration.
- Admin login.
- Customer blocked from admin route.
- Admin brand/category/product/variant setup.
- Public product listing with stock availability.
- Add variant to cart.
- Reject cart quantity above stock.
- Create address.
- Checkout order from cart.
- Cart cleared after checkout.
- Wishlist add and duplicate rejection.
- Review blocked before delivered purchase.
- Admin order status transitions to delivered.
- Review creation after delivered purchase.
- Admin review approval.
- Public approved review listing.
- Cross-user review delete blocked.

Test verification already done:

```text
Test Suites: 1 passed, 1 total
Tests:       7 passed, 7 total
```

The test suite creates temporary `jest_*` data and cleans it up after the run.

## Swagger Documentation Completed

Swagger/OpenAPI documentation has been added.

Completed files:

- `src/docs/swagger.js`

Updated files:

- `src/app.js`
- route files under `src/routes/` with OpenAPI annotations
- `package.json`
- `package-lock.json`

Installed dependencies:

- `swagger-jsdoc`
- `swagger-ui-express`

Swagger endpoints:

```http
GET /api-docs
GET /api-docs.json
```

Swagger features:

- Browser API documentation page.
- OpenAPI JSON spec.
- Bearer token authorization support.
- Request body examples for core modules.
- Documented auth, catalog, cart, checkout, orders, wishlist, reviews, admin payments, and inventory endpoints.

Swagger verification already done:

- App loads successfully.
- OpenAPI spec generates successfully.
- Spec currently documents 46 paths.
- `GET /api-docs.json` returns `200` with OpenAPI `3.0.0`.
- Automated tests still pass.

## Docker Setup

Docker setup is now available for local development and teammate onboarding.

Docker files added:

- `Dockerfile` builds the Node.js backend image.
- `.dockerignore` keeps local files like `node_modules`, `.env`, logs, and Git metadata out of the image.
- `docker-compose.yml` runs PostgreSQL and the backend together.

Docker behavior:

- PostgreSQL runs inside Docker with database `phonehub_db`.
- PostgreSQL is exposed on local port `5433` to avoid conflicts with a local PostgreSQL on `5432`.
- Backend runs on `http://localhost:5000`.
- Backend waits for PostgreSQL health check before starting.
- Backend runs migrations automatically before starting.
- Swagger remains available at `http://localhost:5000/api-docs`.

Docker commands:

```bash
npm run docker:up
npm run docker:down
npm run docker:logs
```

Create admin inside Docker after the stack is running:

```bash
docker compose exec backend npm run create-admin -- --email=admin@example.com --password=Password123
```

## README Documentation Completed

README documentation has been added for teammate onboarding.

Completed file:

- `README.md`

README includes:

- Project overview.
- Tech stack.
- Local environment setup.
- Local run commands.
- Docker run commands.
- Admin creation commands.
- Swagger documentation links.
- Main public, customer, and admin modules.
- Common API URLs.
- Bearer token authorization note.
- Test commands.
- Database migration notes.
- Current recommended next task.

## Automated Test Coverage Expanded

More integration coverage has been added for important backend flows.

Updated file:

- `tests/integration/core-flow.test.js`

New coverage added:

- Customer order list and order detail after checkout.
- Cross-user order protection.
- Admin payment list, payment detail, and payment status update.
- Admin inventory movement history for a purchased variant.
- Wishlist list, duplicate protection, cross-user isolation, and removal.
- Review duplicate protection and owner update flow.

Verification result:

```text
Test Suites: 1 passed, 1 total
Tests:       8 passed, 8 total
```

## Redis Setup Completed

Redis has been added as the first temporary-data service for the backend.

Updated files:

- `package.json`
- `package-lock.json`
- `.env.example`
- `docker-compose.yml`
- `src/config/env.js`
- `src/config/redis.js`
- `src/middleware/rate-limit.middleware.js`
- `src/routes/auth.routes.js`
- `README.md`

Redis behavior added:

- Docker Compose now starts a Redis service.
- Backend uses `REDIS_URL` to connect to Redis.
- Auth rate limiting protects register, login, and refresh token endpoints.
- Rate limit is 20 attempts per 15 minutes per IP, route, and email when available.
- If the limit is exceeded, API returns `429 Too Many Requests`.
- Automated tests skip Redis rate limiting to stay deterministic.
- Development requests fail open if Redis is unavailable, so local auth is not blocked by a missing Redis service.

Verification result:

```text
docker compose config passed
Test Suites: 1 passed, 1 total
Tests:       8 passed, 8 total
```

## Frontend Foundation Started

A separate React frontend project has been created beside the backend.

Frontend folder:

- `/home/phari/Desktop/phoneHub/frontend`

Frontend stack:

- React
- Vite
- React Router
- Lucide React icons

Completed frontend files/features:

- Product catalog page.
- Product detail page.
- Login page.
- Register page.
- Cart page foundation.
- Account page foundation.
- Shared app layout and navigation.
- API client using `VITE_API_BASE_URL`.
- Auth context with token storage.
- Demo product fallback when backend is not running.
- Frontend README and env example.

Verification result:

```text
npm run build passed
```

Frontend run command:

```bash
cd /home/phari/Desktop/phoneHub/frontend
npm run dev
```

## Frontend Cart And Checkout Flow Completed

The customer cart and checkout browser flow has been connected to backend endpoints.

Updated frontend files:

- `src/api/client.js`
- `src/pages/CartPage.jsx`
- `src/pages/CheckoutPage.jsx`
- `src/App.jsx`
- `src/components/AppLayout.jsx`
- `src/index.css`
- `README.md`

Completed frontend behavior:

- Cart loads from `GET /api/v1/cart`.
- Customer can increase/decrease cart item quantity.
- Customer can remove one cart item.
- Customer can clear the cart.
- Checkout loads cart and addresses.
- Customer can create a shipping address.
- Customer can select an existing address.
- Customer can select payment method.
- Customer can add checkout notes.
- Customer can place order through `POST /api/v1/checkout`.
- Success screen shows backend order number and total.

Verification result:

```text
frontend npm run lint passed
frontend npm run build passed
```

## Frontend Tailwind CSS Migration Completed

Frontend styling has been migrated to Tailwind CSS for reusable UX patterns and faster page development.

Updated frontend files:

- `package.json`
- `package-lock.json`
- `vite.config.js`
- `src/index.css`
- `src/components/ui.js`
- `README.md`

Tailwind behavior:

- Vite now uses the official `@tailwindcss/vite` plugin.
- `src/index.css` imports Tailwind.
- Existing frontend UI classes are now powered by Tailwind `@apply`.
- Future frontend work should use Tailwind utility classes or reusable Tailwind component classes.

Verification result:

```text
frontend npm run lint passed
frontend npm run build passed
```

## Frontend Wishlist And Order History Completed

Customer wishlist and order history screens have been connected to backend endpoints.

Updated frontend files:

- `src/api/client.js`
- `src/App.jsx`
- `src/components/AppLayout.jsx`
- `src/pages/ProductDetailPage.jsx`
- `src/pages/AccountPage.jsx`
- `src/pages/WishlistPage.jsx`
- `src/pages/OrdersPage.jsx`
- `src/pages/OrderDetailPage.jsx`
- `src/index.css`
- `README.md`

Completed frontend behavior:

- Product detail can add real backend products to wishlist.
- Customer can view wishlist products.
- Customer can remove products from wishlist.
- Customer can view order history.
- Customer can open order detail.
- Order detail shows order items, payment summary, statuses, and total.
- Customer can cancel eligible orders.
- Navbar and account page link to wishlist and orders.
- New UI uses Tailwind CSS component classes.

Verification result:

```text
frontend npm run lint passed
frontend npm run build passed
```

## Frontend Review Submission Flow Completed

Customer review display and submission flow has been connected to backend review endpoints.

Updated frontend files:

- `src/api/client.js`
- `src/pages/ProductDetailPage.jsx`
- `src/pages/OrderDetailPage.jsx`
- `src/index.css`
- `README.md`

Completed frontend behavior:

- Product detail loads approved reviews from `GET /api/v1/products/:productId/reviews`.
- Product detail shows average rating, review count, review cards, and empty review state.
- Delivered order detail shows review form for each purchased product.
- Customer can choose 1 to 5 star rating.
- Customer can submit optional review comment.
- Review submits through `POST /api/v1/products/:productId/reviews`.
- Success message explains the review is pending admin approval.
- Review UI uses Tailwind CSS component classes.

UI check:

- Frontend build passed.
- Frontend lint passed.
- Headless browser loaded the running Vite app without Tailwind/Vite runtime errors after the CSS fix.
- A 1440x1000 screenshot was captured for the storefront route during validation.

Verification result:

```text
frontend npm run lint passed
frontend npm run build passed
```

## Frontend Account Dashboard And Address Management Completed

The account page has been upgraded from a small profile card into a customer dashboard.

Updated frontend files:

- `src/api/client.js`
- `src/pages/AccountPage.jsx`
- `src/index.css`
- `README.md`

Completed frontend behavior:

- Account page shows profile summary.
- Account page shows wishlist, orders, and address counts.
- Account page loads recent orders.
- Customer can list saved addresses.
- Customer can create a shipping address.
- Customer can set a default address.
- Customer can delete saved addresses.
- Admin role gets a visible admin note until the admin dashboard is created.
- UI now fills the page more naturally and uses Tailwind CSS component classes.

Verification result:

```text
frontend npm run lint passed
frontend npm run build passed
```

## Frontend Admin Dashboard Foundation Completed

The frontend now has a separate admin workspace for store operations.

Updated frontend files:

- `src/App.jsx`
- `src/api/client.js`
- `src/components/AppLayout.jsx`
- `src/pages/AccountPage.jsx`
- `src/pages/AdminDashboardPage.jsx`
- `src/index.css`
- `README.md`

Completed frontend behavior:

- `/admin` route was added.
- Guest users see a login prompt before accessing admin dashboard.
- Logged-in non-admin users see an admin-only access message.
- Admin users see a store operations dashboard with header, sidebar, metric cards, chart area, and recent orders.
- Admin navigation link appears only for `ADMIN` users.
- Account page admin note now links to the admin dashboard.
- Dashboard loads admin summaries for products, variants, orders, payments, inventory movements, and reviews.
- Dashboard has dark/light toggle, notification button, admin profile link, logout, metric cards, sales chart, recent order list, payment list, inventory movement list, review queue, and catalog snapshot.
- Dashboard refresh button reloads admin data without leaving the page.
- Admin UI uses Tailwind CSS component classes and the existing light/dark theme tokens.

Verification result:

```text
frontend npm run lint passed with one non-blocking React effect warning
frontend npm run build passed
```

## Demo Product Seed Data Completed

Local fake product data has been added for storefront testing.

Completed files:

- `scripts/seed-products.js`
- `package.json`

Seed command:

```bash
npm run seed:products
```

What the seed creates:

- 20 active products
- Active brands for the products
- Active product categories
- One active variant per seeded product
- Stock quantities for each seeded variant
- Inventory `STOCK_IN` movement records for seed stock

Seed verification result:

```text
products: 20
variants: 21
brands: 9
categories: 5
```

## Useful Commands

Start development server:

```bash
npm run dev
```

Start normal server:

```bash
npm start
```

Run migrations:

```bash
npm run migrate
```

Create admin:

```bash
npm run create-admin -- --email=admin@example.com --password=Password123
```

Run tests:

```bash
npm test
```

Open Swagger docs:

```http
http://localhost:5000/api-docs
```

## Admin Business Operations Phase

### Scope and exclusions

Build standalone admin pages for Inventory, Orders, Payments, Reviews, and Reports using existing JWT/RBAC, database entities, APIs, and shared admin UI. The work includes audited inventory operations, validated order/payment transitions, review moderation history, and database-backed reports. Real payment gateway integration, reserved-stock support, product cost accounting/profit, and an Excel/PDF engine remain excluded because the current project has no provider integration, reservation model, reliable cost fields, or export dependency.

### Schedule and resources

Estimated schedule: 8–12 engineering days for one full-stack engineer, including schema review, implementation, QA, and documentation. No paid infrastructure or new application dependency is required. Existing Postgres/Redis, backend, frontend, and Jest/oxlint/Vite toolchain are reused. Actual completion may shift with migration review and local database availability.

Suggested phases and dependencies:

1. Inventory pages, audited adjustments and movement list (depends on migration 007).
2. Order search/details, safe status transitions, fulfillment data and history.
3. Payment search/details, manual verification rules and audit trail.
4. Review filters, moderation reasons and history.
5. Sales/inventory/payment/customer aggregations, charts and CSV output.

### Acceptance criteria

- All lists use real backend data, server-side pagination and validated filters; API errors are shown as errors rather than empty data.
- Admin endpoints remain behind JWT and ADMIN RBAC.
- Every manual stock change stores before/after, movement kind, quantity, admin, reason/reference and time in one transaction; negative stock is rejected.
- Order and payment state transitions are validated and written to audit history. Repeated cancellation cannot restore stock twice.
- Public reviews continue to show approved content only; administrator moderation records a reason and actor without changing the customer's text/rating.
- Report monetary figures come from PostgreSQL numeric aggregates and include written definitions; no revenue-derived profit metric is presented.
- Admin surfaces remain responsive, support existing themes and use square corners.
- Existing and new backend tests, frontend lint, and production build pass in an environment with Postgres and writable build caches.

### Key risks and dependencies

- Migration files 004–008 must be applied in order against the project database before using screens that depend on their columns/tables/enums. Migration 007 adds audit and fulfillment columns; 008 adds review moderation history.
- Inventory checkout currently deducts stock immediately rather than reserving it. Existing row locks and conditional updates protect against overselling; reserved quantity is not exposed.
- The current payment table represents one status per payment and has no partial refund ledger. Refund action is therefore full-payment only; true gateway reconciliation is a later phase.
- Existing order state history is backfilled with migration 007. Cancellation is transactional and only eligible nonterminal orders restore stock.
- Reports depend on current status records; historical status changes before migration 007 cannot be reconstructed.
- Automated integration tests require local PostgreSQL. Vite build writes a cache under node_modules, which may require a writable execution context.

### Implementation progress (2026-12-06)

- Inventory: created dedicated overview, movement history and audited adjustment screens. Added stock status/search/sort query support and physical-stock summary. Stock movement stores before/after, admin and external reference. Existing variant detail adjustment form now sends required reference data. Reservations and valuation are clearly unavailable.
- Orders: added independent list/detail routes, search/filter/sort inputs, transition history, fulfillment fields and internal notes. Cancellation now locks and checks the prior status before returning inventory, preventing duplicate restores. Checkout movements record before/after values.
- Payments: added list/detail screens and transactional status audit. New checkout payment records now remain PENDING until collection is verified. PAID before gateway integration is restricted to verified cash-on-delivery; refund is full amount only and requires reason.
- Reviews: added moderation reason history table and reason-required moderation endpoint. Admin review query supports search/rating/date/sort and includes product image and verified-purchase metadata.
- Reports: added SQL aggregation endpoint and dedicated report subroutes for sales, inventory, payments and customer views, plus real-data sales trend and CSV export. Gross sales, delivered sales, payment collected/refunds and limitations are defined in the response/UI.
- Validation so far: backend JavaScript syntax checks pass; frontend oxlint completes with existing and new React hook warnings. A production build was attempted but Vite could not write its temporary cache in the restricted checkout. Jest ran but PostgreSQL access was blocked (`EPERM`), so integration behavior still requires verification.

### Historical follow-up notes before Inventory Phase 1.2 (superseded)

- Complete API parameter coverage (including payment/review date/search controls in all screens), order status count cards and report export coverage for each report type.
- Update Swagger detail for added search/filter fields, required payment/review audit reasons, fulfillment and report endpoints.
- Add focused automated tests for inventory idempotency/concurrency, status state machines, refunds, review history and report calculations.
- Apply migrations 007 and 008 with `npm run migrate` after review, then run full Jest, lint, frontend build and manual browser QA.
- Resolve warnings in newly added screens and review generated production pages at desktop/mobile sizes.

### Inventory Management Phase 1.2 (2026-12-06)

- Added additive migration 009. Existing orders retain the `LEGACY_DEDUCTED` mode; new orders default to `RESERVED`. No business rows are deleted or backfilled into fake reservations.
- Added `inventory_reservations`; active reservation rows are the sole source of reserved quantity. On-hand remains `product_variants.stock_quantity`; unavailable units are stored separately; available is derived as on-hand minus active reservations minus unavailable.
- Checkout now reserves inventory atomically without decreasing on-hand. It locks the cart, locks variant rows in ascending order, then reads reservation totals in a new statement snapshot to prevent overselling across carts.
- Cart add, quantity update, removal and clearing now lock the cart row before reload/validation/mutation. There is no guest-cart merge endpoint in the current architecture.
- Order confirmation and processing leave stock untouched. Shipping consumes active reservations and writes one `SALE` movement. Delivery does not deduct again. Cancellation releases reservation-mode stock and preserves the existing restore behavior for legacy deducted orders.
- Added expiry processing for unpaid pending non-COD orders. COD reservations are excluded. Payment status transitions and expiry acquire the order lock before the payment lock.
- Manual stock adjustments require a UUID `Idempotency-Key`; fingerprint and original result are stored transactionally in PostgreSQL. Duplicate requests replay the stored result, conflicting payloads return 409.
- Added an order-linked inspected-return service contract. Sellable returns become available; non-eligible/damaged receipts increase on-hand and unavailable quantities, preventing them from becoming sellable. Quantity and operation replay checks prevent duplicate restocking.
- Admin inventory now displays on-hand, reserved, available and unavailable quantities and has a reservation history view linked to order details. Square-corner styling and responsive table layout reuse the current admin system.
- Added a read-only `npm run inventory:reconcile` report. Physical stock that cannot be proven from complete movement history still requires manual count; the script does not mutate balances.
- Backend integration suite: 2 suites, 22 tests passed against the configured PostgreSQL test database. Coverage includes checkout/cart races, last-unit contention, expiry/COD policy, shipment/cancellation contention, idempotency, legacy cancellation and returns.
- Frontend production build passed. `npm run lint` exits successfully with existing React warnings in data-loading effects and unrelated admin/storefront pages; browser visual QA was not available and remains unverified.
- Read-only reconciliation completed. It flagged 27 of 27 local variants for manual review because historical movement rows have null before/after balances, plus one legacy order movement mismatch. The mismatching order references an old `jest_...` integration-test fixture, while other incomplete movement rows prevent proving stock balances from the ledger alone. No balances were changed; perform a physical count and audited correction before production rollout.
- Final decision: NOT READY for Core Order Management rollout until physical counts/manual corrections resolve the ledger review items and the legacy test fixture is removed through an explicitly reviewed cleanup.

Next phase after this work is validated: real media upload/storage, then a separately scoped payment provider integration.

### Core Order Management Phase 2.0 (2026-12-06)

- Added an additive migration that introduces separate canonical order lifecycle and fulfillment states while preserving the legacy `order_status` for existing API consumers. Historical SHIPPED/DELIVERED records are mapped to PROCESSING lifecycle with their fulfillment stage retained.
- Added action-specific order state transitions for confirmation, processing, packing/unpacking, shipping, delivery, delivery failure/retry, warehouse-return tracking, completion and cancellation. The backend locks the order, validates payment/reservation rules and performs inventory changes, history writes and persistent action-idempotency in one transaction.
- COD orders may proceed unpaid, but completion requires a recorded paid status. Non-COD orders cannot enter processing until their trusted payment record is PAID. Refund cancellation creates a pending obligation without pretending to execute a refund.
- Added private administrator note history, order/payment timeline details, refund obligations, real order summary counts, enhanced server filters and historical line image snapshots. Customer order serialization does not expose private notes.
- Added an invoice data API and responsive printer-friendly admin page. It distinguishes due invoices, paid receipts and pending-refund cancellations and uses the configured Asia/Phnom_Penh default timezone.
- Updated order admin list/detail pages with independent states, context-sensitive actions, retry-safe idempotency keys, notes, shipment references, totals and print access.
- Phase 2.0 validation: PostgreSQL/Jest suite passes 25 tests across 3 suites. Frontend `npm run lint` exits 0 with React hook and JSX-key warnings (including existing warnings elsewhere in the admin/storefront); Vite production build passes (1,951 modules). The order-detail loading state is derived from the requested order ID to avoid a synchronous loading-state update. Browser visual QA was not available and remains unverified.
- Test reliability follow-up: the last-unit contention integration test now clears the losing customer's cart after checking oversell prevention. Without this, the unavailable SKU remained in the cart and caused unrelated later checkout fixtures to fail. No production inventory rows or stock balances were changed by this test fix.
- Phase 1.2 reconciliation remains NOT READY for production until physical stock is counted and historical evidence gaps are handled through audited corrections.

### Fulfillment & Delivery Phase 2.1 (2026-12-06)

- Added migrations 011–012 for fulfillment/picking work, shipment snapshots and status history, delivery profiles and assignment history, delivery attempts and text proof, COD collection and settlement batches. Migrations were applied without resetting the database.
- Added transactional warehouse picking/inspection/packing, complete shipment creation, assignment/reassignment, dispatch, delivery, failed attempt/retry, warehouse receipt, COD collection and settlement APIs. Dispatch uses the shared order transition and reservation service. Returns use the existing inspected inventory-return implementation.
- Added responsive admin pages for warehouse queues, shipments, delivery profiles, COD collections and settlements, plus owner-scoped customer delivery tracking. Driver login remains unavailable because the existing RBAC supports ADMIN/CUSTOMER only. POD supports text/code but not photo/signature uploads.
- Validation: Jest passes 26 tests across 3 suites; frontend lint exits 0 with existing React hook/JSX-key warnings; production build passes with a large-chunk advisory. Browser visual QA was unavailable. The Phase 1.2 historical ledger and physical-count gate remains open for production use.

### Payment Management Phase 3.0 (2026-12-06)

- Added migrations 013–015 additively for payment attempts/events, verification records, refund obligations and audit history, reconciliation sessions/items, payment-method readiness, and refund linkage to order cancellation obligations. Existing payment/order records are retained; BANK_TRANSFER remains unavailable until configured with real finance instructions.
- Added payment transaction search/filter/sort/pagination, currency-scoped SQL statistics, daily/monthly trends, attempt outcomes, method summaries, CSV export, transaction detail/timeline, and printable verified receipts. Customer payment history, transfer-reference submission, and receipts require customer authentication and ownership checks.
- Added manual bank-transfer verification with exact amount/currency/order/reservation validation, administrator audit events, idempotency, and external-reference uniqueness. Checkout persists precise decimal strings rather than JS floating-point totals. Existing COD collection remains the only customer-payment record for COD; settlements link to that fulfillment record.
- Added refund obligations with reserved-balance checks, request/approval, manual execution, confirmation only after an actual external reference, failed transfer/retry, rejection/reopen, and prevention of duplicate obligations for cancellation-linked refunds. Retries use the same refund row and preserve every transition in audit history.
- Added manual reconciliation with internal payment/refund matching, currency and status validation, idempotent statement rows, discrepancy resolution and guarded completion. Added configurable supported payment instructions and payment-management routes in the admin sidebar.
- Updated payment API/OpenAPI and backend usage documentation. The planning document records scope, schedule, cost formula, acceptance criteria, dependencies, risks and recovery approach.
- Migrations 014–015 were applied to the configured local database after migration 013. Automatic review rejected dropping the refund-obligation unique link; the application retains that integrity constraint and returns a controlled conflict when a linked refund already exists.
- Validation: backend integration tests pass (26 tests across 3 suites); frontend oxlint exits 0 with React hook warnings, including existing patterns in the payment admin pages; Vite production build succeeds with a 589 KB main-chunk advisory. JavaScript syntax checks pass. No browser visual QA or TypeScript typecheck was available.
- Remaining release gate: the prior Phase 1.2 inventory reconciliation still requires physical count/manual review (28 of 29 variants flagged and one legacy movement mismatch). Finance must also approve bank instructions, refund approval policy and operating procedures before real financial operation. No live payment gateway is included.

### Static KHQR Phase 3.1 (2026-12-06)

- Added additive migrations 016–017 for an inactive-by-default `KHQR_STATIC` method, payment destination snapshots, configurable submission/verification windows, verified received amounts, partial/overpayment/late-payment states, submitted transaction time and private receipt metadata, persistent checkout idempotency, and merchant-scoped transfer-reference uniqueness.
- Added a built-in media validator/storage service for PNG, JPEG and WEBP. It checks signatures, image structure/dimensions and size; merchant QR files are publicly readable only while the method is active, while receipt evidence remains private and owner/admin authorized. Docker Compose mounts a persistent named media volume.
- Added audited admin KHQR setup, image upload/preview/replacement and activation controls. Activation requires merchant, provider, QR image, customer instructions, and USD currency. Existing payment attempts snapshot their original destination and deadlines.
- Added KHQR checkout selection and stable browser idempotency keys, a customer scan/instructions/status page, copy/save QR actions, reference and amount submission, optional private receipt upload, and owner-scoped evidence/status/verified-receipt access.
- Extended the existing manual verification queue to require actual amount/currency, recipient confirmation, reference confirmation, reviewer note, and idempotency. Actual bank-received amounts are stored on attempts; partial payments keep the balance due, overpayments create a pending excess-refund obligation, and verified late payments create a refund/resolution obligation without restoring reservations or reopening cancelled orders.
- Added split-payment, duplicate-checkout, RBAC, image-validation, evidence-ownership and no-stock-deduction coverage. The original merchant QR is now served through an owner-scoped payment endpoint from the attempt snapshot, so deactivating KHQR does not break existing checkouts; another customer cannot access that image.
- Validation: full backend suite passes (4 suites, 30 tests); frontend `npm run lint` exits 0 with existing React hook warnings; frontend production build passes (1,958 modules) with a 610 KB main-chunk advisory; backend JavaScript syntax checks pass. Browser visual QA was unavailable.
- No live bank gateway, dynamic QR generation, automated bank confirmation, webhook, or automated refund is included. See `docs/payment-management-phase-3.1-plan.md` for estimates, acceptance criteria and recovery notes.

### Returns, Refunds & Warranty Phase 4.0 (2026-12-06)

- Added additive migrations 018–019 for checkout-time return/warranty policy snapshots, policy tables, return cases/items/status history, receipt quarantine/inspection records, replacement records, warranty records/claims/repair logs, after-sales idempotency, refund-to-return linkage fields, and a one-open-claim constraint. Migrations were applied to the configured local database without reset.
- Implemented owner-checked return eligibility/creation/cancellation; admin review, approval/rejection, warehouse receipt, inspection, status history and policy management. Returned units enter unavailable inventory on receipt; inspection releases only verified sealed/sellable items to available inventory.
- Implemented warranty policy setup and records issued atomically during delivery from the order-item policy snapshot. Added owner-scoped warranty listing and claim creation, duplicate-open-claim protection, admin intake/approval/diagnosis/repair/quality workflow, and customer confirmation of repaired-device receipt. Customer warranty routes no longer intercept admin routes; the integration suite caught and verified this routing correction.
- Added responsive customer warranty and admin after-sales pages, policy controls, sidebar entries and API client methods. Added basic customer/admin after-sales OpenAPI definitions.
- Validation: migration 019 applied; backend Jest passes 4 suites and 32 tests, including return quarantine/release and warranty ownership/idempotency/full claim lifecycle. Backend JS syntax checks pass. Frontend oxlint exits 0 with existing React hook/set-state warnings on several pre-existing screens; Vite production build succeeds, with the existing large-main-chunk advisory. Browser visual QA was unavailable.
- Linked eligible, received and inspected return items to the existing Phase 3.0 manual refund flow. Full refunds must match inspected returned value; partial refunds are bounded by that value. Return cases complete only after finance confirms the real manual transfer, and each return item can have only one linked refund.
- Added customer claim detail/history and customer confirmation after the repaired device is physically returned.
- Phase status: PARTIAL / NOT READY for Phase 5.0 or production after-sales use. Replacement-order fulfillment is not implemented; secure after-sales evidence upload and warranty coverage analytics remain unavailable; operational policy values require business/finance/legal approval. Existing Phase 1.2 physical stock reconciliation is still a production blocker. No policy defaults were seeded.
- Scope and effort estimate, acceptance criteria, dependencies, risks and migration recovery are documented in `docs/after-sales-phase-4.0-plan.md`. No real payment gateway, manufacturer integration or repair-provider integration is included; Phase 5.0 progress is recorded below.

### Review Management Phase 5.0 (2026-12-06)

- Added migration `020_review_management.sql` and applied it to the configured local PostgreSQL database. Historical reviews are retained and are not marked verified unless attached to an eligible delivered order item.
- Review submission validates customer ownership, product/order-item match, delivery of the original order, replacement exclusion and configurable eligibility period. A PostgreSQL uniqueness constraint enforces one review per order item. Edits preserve revisions; pending edits retain the previously published revision/rating until approval. Withdrawal, moderation, votes, reports and settings changes are audited.
- Added transactional product rating summaries and reconciliation, public rating/distribution APIs, customer review history, admin overview/list/detail/moderation/report/settings endpoints, ProductCard rating display, and customer/admin review pages.
- Review images use isolated persistent storage, JPEG/PNG/WebP signature checks, a 2 MB limit, supported metadata removal and owner/admin access for private files. Upload defaults off and submitted images remain private pending moderation. Docker Compose has a dedicated review-media volume.
- Validation: migration applied; backend tests pass (4 suites, 32 tests); frontend lint exits 0 with warnings; production build passes. Browser visual QA and TypeScript checks are unavailable/not configured.
- Remaining gaps: image previews are not fully surfaced in customer/admin detail pages; admin list UI lacks brand/category/product/date-range controls supported by the backend API; rejected-review editing is accepted by backend but disabled in one customer UI control; no notification-delivery infrastructure exists; analytics do not yet cover all planned Phase 6 metrics. Review-media backup/retention and final moderation policy need business/deployment approval. Phase status: NOT READY for production/Phase 6 rollout.
- See `docs/review-management-phase-5.0-plan.md` for scope, effort, acceptance criteria, rollback, dependencies and risks.

### Smart Product Discovery & Budget Recommendations Phase 6.0 (2026-12-06)

- Added migration `021_variant_sale_expiry.sql` with a nullable sale expiry and catalog indexes; applied it to the configured local PostgreSQL database. Existing unexpired/null-expiry sale prices were preserved.
- Added exact-decimal query validation for budget and public price filters, active/available budget recommendation endpoint, deterministic ranking, effective sale prices, reservation-aware stock checks, and combined same-variant filter constraints. Budget results include original/effective price, remaining budget, available quantity, labels and pagination.
- Applied effective sale expiry consistently to product/variant reads, catalog filters, cart totals and checkout price snapshots. Cart arithmetic now sums integer minor units. Admin variant management can set or clear the sale expiry.
- Added `/products` discovery page with URL-backed search/category/brand/attribute/price/rating/discount/availability/sort filters, presets, range controls, chips, reset, pagination, loading/error/empty states and mobile filter drawer. Added homepage budget entry with optional category/brand and a detail-page Budget Assistant with shortage/remaining calculations and active in-stock alternatives.
- Documented endpoint and variant expiry in OpenAPI. Added unit and integration coverage for exact budget boundaries, decimals/invalid ranges, combined same-variant filters, available stock, expired discounts and cent-exact cart arithmetic.
- Validation: 6 backend suites / 41 tests pass; frontend lint exits 0 with React hook and JSX-key warnings; production build succeeds with Vite's advisory large main chunk warning; changed backend modules pass `node -c`. Browser visual QA and frontend component tests remain unverified because there is no frontend test runner configured.
- Phase status: IMPLEMENTED; automated checks pass. Complete manual desktop/tablet/mobile visual QA before calling the storefront release-ready. Do not infer promotion expiry beyond the configured per-variant timestamp or alter checkout revalidation.
- Scope, effort, criteria, dependencies and rollback are recorded in `docs/smart-product-discovery-phase-6.0-plan.md`. Phase 6.1 Smart Product Discovery has been implemented; see the reports below for later reporting work.


## Phase 6.1 — Advanced Product Comparison Management

Status: Implemented. Plan, acceptance criteria, functional requirements, and risk register are documented in `docs/phase-6.1-product-comparison-*`. No Phase 6.2 work is included.

- Added migration `022_category_comparison_attributes.sql` and applied it to the configured local PostgreSQL database. Category comparison attributes support inherited category metadata, units, groups, ordering, and directional ranking.
- Added public `POST /api/v1/products/compare` using one batched repository query for live product/variant prices, reservation-aware availability, images, ratings, specs, and warranty. Products outside the same category root are rejected; stale products/variants are returned as unavailable. Admin-only category comparison-attribute CRUD uses existing JWT/RBAC.
- Added ID-only local comparison persistence, maximum-four validation, compatible product checks, comparison tray, replacement/removal/clear, URL sharing, and current variant selection. Comparison page includes live price/stock, budget status, discounts, difference filtering, configured best-value hints, dynamic specification rows, cart/wishlist actions, and loading/error/unavailable states.
- Added category attribute management UI and OpenAPI documentation. Updated backend README with endpoint details.
- Validation: backend Jest 7 suites / 46 tests pass; frontend comparison unit tests, lint and Vite production build pass; changed backend JavaScript syntax checks and `git diff --check` pass. Lint has warnings and the frontend bundle exceeds Vite’s 500 kB advisory. Browser visual QA remains to be completed.


### Core Reports & Analytics Phase 6.0 (2026-12-07)

- Audited the paginated dashboard calculation and found revenue was summed only from the loaded order page and the sales count was based on item/variant counts. Replaced dashboard totals/chart source with the server report aggregate.
- Added Phnom Penh date-range validation, an initial centralized metric dictionary, and an initial Phase 6.0 scope/schedule/risks/acceptance plan.
- Reporting now separates non-cancelled order value, payment successes, successful refunds, current inventory snapshot, customer registrations, fulfillment, after-sales, reviews, COD and operational alerts. No profit or inventory value is claimed without historical cost data.
- Validation passed (backend 9 suites / 59 tests; frontend 4 tests; lint and build exit 0). Phase 6.0 status remains NOT READY because comparison periods, full report filters/breakdowns, export audit governance, cache/performance measurements, browser visual QA, and business sign-off are incomplete. See `docs/phase-6.0-reports-implementation-report.md`.

### Sales & Order Reports Phase 6.1 (2026-12-07)

- Added admin-only summary, time trends, product/variant/brand/category performance, slow-selling products, unattributed discounts, historical transactions, order cohort analytics, payment/delivery method breakdowns, and cancellation analysis.
- Added validated range/filter/sort/pagination query contracts and CSV exports for sales detail reports with formula-injection escaping, 10,000-row maximum, and admin audit log entries.
- Added a `025_sales_order_reporting_indexes.sql` additive migration and dedicated React routes and pages for sales and order reports. Existing reports navigation stays grouped, with report page tabs for detail views.
- Updated the reporting metric dictionary and Phase 6.1 plan. See the current Phase 6.0 implementation report: status remains NOT READY; Phase 6.1 still requires business-policy sign-off, production query-plan review, and browser QA.

## Phase 6.2 Financial & Payment Reports — planning

- Scope and delivery plan recorded in `docs/phase-6.2-financial-payment-reports-plan.md`.
- Schedule estimate: 10–15 engineering days plus business/QA review; monetary cost unavailable without a billing rate.
- Key limits found during source audit: no general payment allocation ledger or full cash ledger; KHQR is manually verified; COD collections are driver-held funds until verified settlement; no cross-currency conversion source.
- Phase 6.0 and 6.1 remain NOT READY according to their implementation reports. Their existing acceptance gates remain open.
