# Inventory Management Phase 1.2 Plan

## Scope and deliverables

- Replace checkout-time stock deductions for new orders with durable, order-linked reservations.
- Preserve legacy orders as already physically deducted; never backfill them as active reservations.
- Serialize all cart mutations and checkout through a consistent cart-row lock, and lock variant rows in ascending ID order.
- Add transactional shipment consumption, cancellation release, pending-unpaid reservation expiry, and a tested return/restocking service contract.
- Add database-backed, actor-scoped idempotency for manual inventory movements.
- Expose on-hand, reserved, unavailable, and available quantities plus reservation and movement inspection to admins.
- Update API documentation, operator guidance, and integration tests without implementing customer returns/refunds UI or unrelated order features.

## Phases and schedule estimate

| Phase | Deliverable | Estimate |
| --- | --- | ---: |
| 1. Schema and legacy protection | Add reservation, return, idempotency records and explicit legacy/new inventory mode; non-destructive migration and reconciliation query | 1 day |
| 2. Transactions and lifecycle | Cart serialization, checkout reservations, payment/expiry coordination, shipping consumption and cancellation compatibility | 1–2 days |
| 3. Operations and UI | Idempotent adjustments, inventory quantities, reservation inspection, return service endpoint/contract | 1–2 days |
| 4. QA and documentation | PostgreSQL concurrency tests, rollback tests, frontend lint/build, runbook and acceptance review | 1–2 days |

Total estimate: 4–7 engineering days for one full-stack engineer with PostgreSQL and browser QA access.

## Cost and resources

No new paid service or dependency is planned. Cost is approximately 4–7 internal engineering person-days plus an existing PostgreSQL test database and browser QA. A staging database backup and an administrator available for physical stock reconciliation are required before production rollout.

## Quality acceptance criteria

- New checkout creates active reservations and leaves on-hand stock unchanged.
- Available stock is `on_hand - active_reserved - unavailable`; competing carts cannot reserve more than available.
- Shipping consumes each active reservation once, decreases on-hand once, and emits one audited movement; delivery makes no inventory change.
- Cancellation releases an active reservation once and never restores stock for a reserved-mode order.
- Legacy orders remain marked as already deducted and retain their legacy cancellation restoration behavior.
- Expiration only affects eligible unpaid pending orders; COD confirmation, shipping, and expiration serialize safely.
- Cart mutations reload and validate state after acquiring the cart lock.
- Duplicate adjustment keys replay the original result; conflicting payloads return 409; concurrent duplicates produce one movement.
- Returns cannot exceed shipped quantity; sellable stock is restored only after inspection, damaged units are tracked unavailable, and duplicate returns cannot restock twice.
- Admin endpoints enforce JWT/RBAC, all changes are transactional, and backend/frontend tests and production build pass.

## Technical and business risks

- Existing stock balances already reflect immediate checkout deductions. Historical orders must be marked `LEGACY_DEDUCTED`; inferring missing movements or reconstructing physical stock from order rows alone is unsafe.
- Historic return, damage, and manual adjustment evidence may be incomplete. Reconcile against available movement records and require an administrator's physical count where balances cannot be proven.
- Reservation expiry may conflict with asynchronous payment collection. Expiration must be restricted to eligible unpaid pending orders and coordinate through order-first row locking.
- The current order status model permits COD collection after delivery. Payment confirmation and expiry policy need to keep COD orders exempt from automatic expiry unless policy explicitly changes.
- Cart operations and stock adjustments can contend with checkout; use a single lock order and bounded transactions.
- Rolling deployment must not run new checkout code before the migration is applied. Keep rollback forward-safe: stop new writes, retain reservations/audit rows, and deploy a compatibility code version; do not drop data or reverse physical stock movements automatically.

## Migration and rollback strategy

1. Take and verify a PostgreSQL backup; inspect current order statuses, `SALE` and `ORDER_CANCEL` movements, and stock totals.
2. Apply an additive migration only. Add an inventory mode to orders and set every pre-existing order to `LEGACY_DEDUCTED`; create new orders as `RESERVED`.
3. Add reservation/return/idempotency tables, unavailable quantity with a nonnegative check, indexes, and constraints. Do not synthesize active reservations for historical orders.
4. Run read-only reconciliation reports comparing legacy sale and cancellation movements to order items and current stock. Flag discrepancies for manual physical reconciliation.
5. Deploy code after migration, monitor reservation totals, expiration failures, movement deltas, and adjustment key conflicts.
6. If rollback is needed, disable new checkout/shipping reservation paths and deploy compatibility code while preserving rows. Do not drop tables or automatically re-add stock; reconcile and use audited corrective movements.
