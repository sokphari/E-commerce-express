# PhoneHub Backend

PhoneHub is a backend-first REST API for a phone and accessories e-commerce platform. It supports customer authentication, admin catalog management, product variants, addresses, cart, checkout, orders, payments, inventory movement records, wishlist, reviews, Swagger documentation, automated tests, and Docker local setup.

## Tech Stack

- Node.js
- Express.js
- PostgreSQL
- JWT authentication
- bcrypt password hashing
- Zod validation
- Swagger / OpenAPI
- Jest and Supertest
- Docker Compose
- Redis

## Requirements

- Node.js 22 or newer
- npm
- PostgreSQL for local non-Docker development
- Docker and Docker Compose for container development

## Environment Setup

Create a local `.env` file from the example:

```bash
cp .env.example .env
```

Important local values:

```env
PORT=5000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=phonehub_db
DB_USER=postgres
DB_PASSWORD=your_password
JWT_ACCESS_SECRET=change_me
JWT_REFRESH_SECRET=change_me
CLIENT_URL=http://localhost:5173
```

For Docker, the Compose file already provides development environment values and connects the backend to the PostgreSQL container.

## Run Locally

Install dependencies:

```bash
npm install
```

Run database migrations:

```bash
npm run migrate
```

This applies all pending numbered migrations, including catalog archive support. Existing brand and category records are retained when archived; product relationships are not deleted.

Start development server:

```bash
npm run dev
```

Start normal server:

```bash
npm start
```

The backend runs at:

```http
http://localhost:5000
```

## Run With Docker

Start backend and PostgreSQL:

```bash
npm run docker:up
```

Docker behavior:

- Backend runs on `http://localhost:5000`
- PostgreSQL runs in Docker and is exposed locally on port `5433`
- Redis runs in Docker and is exposed locally on port `6379`
- Backend waits for PostgreSQL to be healthy
- Migrations run automatically before the backend starts

Watch backend logs:

```bash
npm run docker:logs
```

Stop Docker services:

```bash
npm run docker:down
```

Create an admin user inside Docker after the stack is running:

```bash
docker compose exec backend npm run create-admin -- --email=admin@example.com --password=Password123
```

## Create Admin Locally

After local migrations are complete:

```bash
npm run create-admin -- --email=admin@example.com --password=Password123
```

Use that admin account to call protected admin endpoints.

## Reset an Admin Password

If you forgot an existing admin password, run this from an interactive terminal. The new password is entered without displaying it or putting it in shell history:

Run `npm run migrate` first if migration `005_admin_user_management.sql` has not yet been applied.

```bash
npm run reset-admin-password -- --email=admin@example.com
```

For Docker, run:

```bash
docker compose exec backend npm run reset-admin-password -- --email=admin@example.com
```

## API Documentation

Swagger UI:

```http
http://localhost:5000/api-docs
```

OpenAPI JSON:

```http
http://localhost:5000/api-docs.json
```

Admin endpoints show a lock icon in Swagger because they require a Bearer token from an admin login.

### Personalized recommendations

Phase 6.2 adds privacy-aware recommendation routes. Anonymous session requests use a random UUID in `X-PhoneHub-Session-Id`; optional guest tracking also requires `X-PhoneHub-Personalization: enabled`. Authenticated customers use their verified JWT identity and must opt in through account preferences before optional interaction events are stored.

- `POST /api/v1/interactions` records validated browsing, search, compare, and budget events. Purchase, wishlist, and cart events are taken from authoritative order/wishlist/cart records and cannot be submitted by the client.
- `GET /api/v1/recommendations/personalized`, `/recently-viewed`, `/continue-shopping`, and `/trending` provide storefront sections.
- `GET /api/v1/recommendations/wishlist` requires customer authentication.
- `GET /api/v1/products/:productId/similar` and `/frequently-bought-together` provide product detail suggestions.
- `GET/PATCH /api/v1/account/preferences` and `DELETE /api/v1/account/browsing-history` manage personalization choices and history.
- `/api/v1/admin/recommendations` settings and association routes require existing ADMIN RBAC.

Apply migrations `023_personalized_recommendations.sql` and `024_recommendation_history_user_cascade.sql` with `npm run migrate`. Configure a scheduled task to run `npm run recommendations:prune` daily; cleanup follows the retention value in the admin settings table. Profile signals expire from Redis after 60 seconds; prices and inventory remain live database reads. Recommendations fall back to PostgreSQL when Redis is unavailable. See `docs/phase-6.2-recommendation-data-design.md` for schema and privacy details.

## Main API Modules

Public and customer modules:

- Auth: register, login, refresh token, logout
- Profile: current user profile
- Brands: list and detail
- Categories: list and detail
- Products: list, detail, search, filters
- Product comparison: compare up to four current products and selected variants with live effective prices, available stock, budget checks, and category-defined specification metadata
- Product variants: variant data for products
- Addresses: customer shipping addresses
- Cart: add, update, remove, view cart items
- Checkout: create order from cart
- Orders: customer order history and details
- Wishlist: save products for later
- Reviews: product reviews from customers

Admin modules:

- Admin auth
- User management, account statistics, session invalidation, and audit records
- Brand management
- Category management
- Product management
- Product variant management
- Category comparison attribute management (admin)
- Order management
- Payment records
- Inventory movement records
- Review moderation

## Common API URLs

```http
GET /api/v1/health
GET /api/v1/products
GET /api/v1/products/{slug}
POST /api/v1/products/compare
GET /api/v1/categories
GET /api/v1/brands
POST /api/v1/auth/register
POST /api/v1/auth/login
POST /api/v1/admin/login
```

`POST /api/v1/products/compare` accepts 1–4 product/variant identifiers and an optional decimal-string budget. Comparison uses current catalog and reservation-aware inventory data; it does not reserve stock or guarantee prices at checkout. Admins configure comparison attributes at `/api/v1/admin/categories/{categoryId}/comparison-attributes`.

Protected requests need this header:

```http
Authorization: Bearer <access_token>
```

## Redis

Redis is configured for fast temporary data. The first implemented use is auth rate limiting for register, login, and refresh token requests.

Local Redis environment values:

```env
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_URL=redis://localhost:6379
```

Docker Compose runs Redis automatically at:

```text
redis://redis:6379
```

Auth rate limit behavior:

- Applies to `POST /api/v1/auth/register`
- Applies to `POST /api/v1/auth/login`
- Applies to `POST /api/v1/auth/refresh`
- Allows 20 attempts per 15 minutes per IP, route, and email when available
- Returns `429 Too Many Requests` after the limit
- Skips rate limiting during automated tests
- Fails open in development if Redis is unavailable

## Tests

Run all tests:

```bash
npm test
```

Run tests in watch mode:

```bash
npm run test:watch
```

Current automated tests cover the core flow and verify the app can run with the documented API behavior.

## Database

Migrations are stored in:

```text
migrations/
```

Run migrations manually:

```bash
npm run migrate
```

Database schema notes are in:

```text
docs/DATABASE_SCHEMA.md
```

## Useful Scripts

```bash
npm run dev
npm start
npm run migrate
npm run create-admin -- --email=admin@example.com --password=Password123
npm test
npm run docker:up
npm run docker:logs
npm run docker:down
```

## Inventory Reservation Lifecycle (Phase 1.2)

Migration `009_inventory_reservations.sql` is additive and preserves existing orders. Existing rows are marked `LEGACY_DEDUCTED` because historical checkout already reduced physical stock. New orders use `RESERVED`; do not manually change an existing order's `inventory_mode` without reconciliation.

For a new environment or after pulling this phase, run:

```bash
npm run migrate
npm run inventory:reconcile
```

The reconciliation command is read-only. It compares movement deltas and legacy order movement quantities, returns exit code `2` when it finds incomplete evidence or mismatches, and never adjusts inventory. Perform a physical count and record corrections through an audited stock movement before production rollout when it flags a variant.

New checkout creates active order-item reservations and leaves on-hand stock unchanged. Available quantity is derived as on-hand minus active reservations and unavailable quantity. Confirmation and processing preserve reservations. Shipping consumes reservations and writes one `SALE` movement transactionally. Delivery does not change inventory. Eligible cancellation releases new reservations; legacy cancellation restores previously deducted stock. The periodic server worker expires unpaid non-COD pending reservations after `INVENTORY_RESERVATION_MINUTES` (default 30; minimum 5). Cash-on-delivery orders do not expire automatically.

Manual stock adjustments require a UUID `Idempotency-Key` header on both `POST /api/v1/admin/inventory/adjustments` and the compatibility endpoint `PATCH /api/v1/admin/variants/:id/stock`. Reuse the same key and payload for a retry. A changed payload with the same key returns `409`.

Administrators can inspect reservations at `GET /api/v1/admin/inventory/reservations` and receive/inspect order-linked returned items through `POST /api/v1/admin/inventory/returns/receive`. Returned sellable items increase available stock only after receipt and inspection; other accepted items enter unavailable stock. Full customer return, refund, replacement and warranty flows remain out of scope.

Rollback is forward-safe: disable the reservation/shipping paths and deploy compatible code while retaining reservation, return, idempotency and movement records. Never drop the new tables or replay physical stock changes automatically.

## Core Order Management (Phase 2.0)

Migration `010_core_order_management.sql` adds canonical `lifecycle_status` and `fulfillment_status` fields while preserving the legacy `order_status` values for existing customer/API compatibility. Historical SHIPPED and DELIVERED orders backfill to lifecycle PROCESSING with the matching fulfillment state. Order items snapshot the selected product image for future invoices; existing rows retain a null image when no historic snapshot exists.

The admin UI uses `GET /api/v1/admin/orders` with `lifecycleStatus`, `fulfillmentStatus`, payment filters, customer/order search, date range, sort and pagination. `GET /admin/orders/stats` returns real lifecycle counts. The order detail endpoint includes address and line-item snapshots, reservation state, payment audit events, order history, refund obligations and private administrator notes. Private notes are stored separately and are never returned from customer order endpoints.

Apply only actions currently offered by `GET /api/v1/admin/orders/:id/available-actions`, through `POST /api/v1/admin/orders/:id/actions/:action` with a UUID `Idempotency-Key`. The database stores request fingerprints and original results. Reusing the key with the same action/payload replays the result; a conflicting payload returns `409`. Actions lock the order and transactionally coordinate fulfillment, reservation consumption/release, status history and refund-obligation records.

New orders move through lifecycle PENDING → CONFIRMED → PROCESSING → COMPLETED or CANCELLED, with fulfillment tracked independently from UNFULFILLED/PREPARING through PACKED, SHIPPED and DELIVERED. Legacy `order_status` remains as a compatibility projection (`SHIPPED`/`DELIVERED` are retained for existing clients). Processing, packing and shipping require verified payment for non-COD methods. COD may be fulfilled unpaid, but completion requires payment confirmation. Delivery failure and warehouse return states do not restore inventory; after-sales handling remains a later phase.

Paid cancellation creates a PENDING refund obligation and leaves the payment marked PAID until an authorized refund operation actually executes. Directly changing a payment to REFUNDED is rejected because no refund executor is configured. `GET /api/v1/admin/orders/:id/invoice` returns historical values and the admin print page distinguishes an unpaid invoice, a paid receipt, and a pending-refund cancellation. No unsupported business address, tax identity, or tax amount is invented.

`BUSINESS_TIMEZONE` defaults to `Asia/Phnom_Penh` and controls order date filtering and frontend date display. See `docs/order-management-phase-2.0-plan.md` for scope, timeline, resources, risks and rollback. Phase 1.2 stock reconciliation remains NOT READY for production: complete physical counts and audited corrections before production rollout.

## Fulfillment & Delivery (Phase 2.1)

Apply additive migrations `011_fulfillment_delivery.sql` and `012_fulfillment_idempotency_scope.sql` with `npm run migrate` before using fulfillment screens. Admin APIs are mounted under `/api/v1/admin/fulfillment`; customer-safe tracking is `GET /api/v1/orders/:id/tracking`. Admin pages cover picking, packing, shipments, delivery assignments, failed attempts, warehouse receipts, COD collections and settlements. List APIs support server-side pagination and filters, including `fromDate`/`toDate` where applicable.

Picking and packing preserve stock. Dispatch consumes the existing order reservation and records the sale movement in the same transaction. Delivery and retry never adjust stock; warehouse receipt delegates to the existing inspected-return inventory service. COD customer collection remains separate from company cash settlement; shortages are preserved as disputed variances. Existing roles are only ADMIN and CUSTOMER, so driver/provider profiles are admin-managed and no driver login was introduced. POD is text/code only until secure media storage exists. See `docs/fulfillment-phase-2.1-plan.md` for scope, effort, acceptance criteria, risks and rollback.

## Payment Management (Phase 3.0)

Run `npm run migrate` to apply additive migrations `013_payment_management.sql` through `015_refund_obligation_link.sql`. These preserve existing payment/order records and add payment attempts/events, manual verification, refund obligations, reconciliation, and payment-method readiness controls. Payment APIs are mounted under `/api/v1/admin/payments`; customer payment records, submitted transfer references, and receipts are owner-scoped. Swagger is available at `/api-docs`.

Payment success is recorded only after an authorized administrator verifies an independently checked bank transfer or the existing fulfillment process records COD collection. A refund request reserves an amount but does not transfer funds; approval, manual execution, failure/retry, and final confirmation with an external transfer reference are separate audited transitions. COD remittance reuses fulfillment collection/settlement records. Reconciliation does not rewrite source transactions. Bank transfer is disabled until finance configures genuine customer instructions; unsupported provider methods remain inactive. No gateway is included.

See `docs/payment-management-phase-3.0-plan.md` for scope, schedule, resources, acceptance criteria, risks, migration recovery, and Phase 3.1 prerequisites. Production financial rollout remains gated on finance policy review and the unresolved Phase 1.2 physical inventory/ledger audit.

## Static KHQR (Phase 3.1)

Apply additive migrations `016_static_khqr.sql` and `017_payment_reference_merchant_scope.sql` with `npm run migrate`. Static KHQR remains inactive until an authorized administrator uploads the merchant-issued QR, verifies the displayed merchant/provider details, sets customer instructions, and activates it at `/admin/payments/methods/khqr`. This phase does not generate a QR or connect to a bank API. Current catalog prices are USD, so KHQR is restricted to USD until an approved currency policy exists. Verified and pending transaction references are unique within the normalized payment-method and merchant destination scope.

Checkout includes the KHQR destination and deadline snapshot in a pending payment attempt. Customers submit a bank transaction reference, reported amount, currency and optional payment timestamp/receipt at the payment page; submissions never mark funds paid. Finance must verify the actual bank ledger, recipient, reference, amount and currency before payment is recorded. Partial amounts remain due; overpayments and verified funds received after cancellation create a pending manual refund/resolution obligation. Late payment verification never recreates an inventory reservation or releases a cancelled order for fulfillment.

QR images and customer evidence are stored beneath `PAYMENT_MEDIA_DIR` (default `./storage/payment-media`); receipt files are in its private subdirectory and only served through owner/admin authorization. Configure this directory on persistent, backed-up storage for deployment. Docker Compose provides a named `payment_media` volume. Replacing the merchant image retains old files so existing attempt snapshots remain resolvable; include media retention in the storage backup/cleanup policy. See `docs/payment-management-phase-3.1-plan.md` for scope, estimates, acceptance criteria, risks and recovery.

## Returns, Refunds & Warranty (Phase 4.0 — in progress)

Apply additive migrations `018_after_sales.sql` and `019_after_sales_claim_concurrency.sql` with `npm run migrate`. The backend provides owner-scoped return eligibility, requests and cancellation; admin review, approval/rejection, warehouse receipt into unavailable stock, inspection and policy management; warranty policy configuration, warranty issuance on delivery from the checkout-time snapshot, customer warranty records and claims; and admin intake, diagnosis, repair and quality transitions. Return and claim mutations require UUID `Idempotency-Key` headers. Warranty coverage begins at the policy's recorded PURCHASE or DELIVERY date. Only ADMIN and CUSTOMER roles exist.

New requests use only policy snapshots stored at checkout. No default return/warranty terms are seeded. Create and activate only business-approved policies. The customer claim path fails closed if evidence is required because after-sales evidence upload is not implemented. Returns require delivered orders; returned inventory is quarantined at physical receipt and becomes sellable only after an explicit sellable/sealed inspection. Warranty serial numbers are not fabricated; item-level warranty records are used until unique-device capture exists.

Return refund resolutions link to the Phase 3.0 manual refund workflow by return request and item. The return is marked complete only after finance confirms the actual transfer through the existing refund process. Replacement-order fulfillment, secure evidence upload, warranty coverage analytics, and browser visual QA remain outstanding. Do not treat a refund request as financially settled. See `docs/after-sales-phase-4.0-plan.md` for scope, schedule, resources, acceptance criteria, dependencies, risks and rollback. Phase 1.2 physical inventory reconciliation remains a separate production gate.

## Smart Product Discovery & Budget Recommendations (Phase 6.0)

Run `npm run migrate` before starting the updated API. Migration `021_variant_sale_expiry.sql` adds optional variant sale-price expiry; old sale prices with no expiry remain active. The public catalog accepts decimal `minPrice`/`maxPrice`, variant filters, availability, `minRating`, `discountedOnly`, sort and pagination. `GET /api/v1/products/budget-recommendations?budget=1299.99&sort=closest_price&page=1&limit=12` returns only active products with sellable, unreserved stock and an effective variant price at or below the submitted budget. Optional `categoryId`, `brandId`, `color`, `storage`, `ram`, `minRating` and `excludeProductId` filters are supported. Prices are compared in PostgreSQL numeric values and cart/checkout amounts use integer cents.

The storefront adds `/products` with shareable query filters and responsive mobile filter drawer, homepage budget entry, and a product-detail Budget Assistant with backend alternatives. Budgets are not persisted. Run `npm test -- --runInBand` from `backend` and `npm run lint` / `npm run build` from `frontend` to verify. Manual browser QA remains recommended; see `docs/smart-product-discovery-phase-6.0-plan.md` for acceptance and known limitations.
