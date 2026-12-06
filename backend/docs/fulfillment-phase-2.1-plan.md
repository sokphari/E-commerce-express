# PhoneHub Fulfillment & Delivery Management — Phase 2.1 Plan

## Scope and deliverables

- Warehouse queue with picking, quantity validation, inspection notes, packing data and printable pick/pack documents.
- One complete shipment per packed order, driver/provider assignment, validated shipment status history, delivery attempts and text proof of delivery.
- Failed delivery and return-to-warehouse tracking. Physical receipt delegates restocking to the existing inventory return service.
- Full COD collection records and batched driver/provider settlements with preserved variance; partial collection is not enabled.
- Admin pages and customer-owned shipment tracking. A driver login portal is excluded until the project adds a DELIVERY_DRIVER role and account provisioning flow.
- Swagger, migrations, regression tests, roadmap and risk register updates.

## Schedule and resources

Estimated effort: 15–22 engineering days for one full-stack engineer: domain review and migration (2–3d), transactional backend and APIs (6–8d), responsive admin/customer interfaces (4–6d), integration/concurrency QA and documentation (3–5d). Required resources are one full-stack engineer, an administrator/warehouse operator for workflow review, and a PostgreSQL test database. Direct labor cost depends on the assigned engineer's rate; no vendor, carrier, media storage or new dependency cost is introduced in this phase.

## Acceptance criteria

- Picking and packing never alter stock. Picked quantity cannot exceed reserved quantity.
- A packed eligible order has at most one complete shipment. Dispatch, reservation consumption, stock movement and status history commit atomically and are idempotent.
- Delivery, failure and retry do not deduct or restore stock. Only confirmed warehouse receipt can call the inventory return service, and duplicate/over-quantity receipts are rejected.
- Drivers/providers cannot receive conflicting active assignments; inactive drivers cannot be newly assigned. Assignment and reassignment are audited.
- COD collection is distinct from shipment delivery and driver settlement. Full collection updates the existing payment record through the payment audit path; settlements preserve actual received amounts and variance and cannot include a collection twice.
- Customer tracking is scoped to the authenticated customer's own order and omits internal notes, driver financial data and administrative audit fields.
- Lists are server paginated, filtered and sorted. All operations enforce backend authorization and provide stable loading, empty and error states.
- Existing Phase 1.2/2.0 regression suite and added tests pass; frontend lint exits successfully and production build passes. Browser QA is reported only if performed.

## Dependencies and risks

- Phase 1.2's core reservation tests and Phase 2.0's order tests pass, but the last recorded local ledger reconciliation still requires physical counts and audited corrections before production. No stock reset or inferred correction is allowed.
- User roles currently contain only ADMIN and CUSTOMER. A protected driver portal requires a separately reviewed role/account provisioning change; this phase uses admin-managed driver/provider profiles and does not create insecure shared logins.
- No media upload service exists. Proof of delivery is text/code evidence only; photos and signatures require a later secure media-storage integration.
- No carrier, route planner, warehouse-bin master, tax identity, or payment gateway exists. Provider/tracking references are recorded manually; warehouse location is optional text; no GPS, tax claims, or fake provider state is introduced.
- COD partial collection is excluded. A collection is all-or-nothing and finance settlement variance remains explicit for investigation.
- A returned parcel's customer payment/refund resolution remains a business decision; physical stock inspection/restocking is separate from refund success.

## Migration and rollback

Migration 011 is additive: create fulfillment, shipment, driver-profile, delivery-attempt/proof and COD settlement tables with restrictive history FKs and indexes. Existing orders remain unchanged; fulfillment rows are created idempotently when eligible queues are read or actions begin. Deploy schema before code. Roll back by disabling Phase 2.1 routes and restoring the prior app version while retaining all new operational records. Never delete fulfillment history or reverse stock movements during rollback.
