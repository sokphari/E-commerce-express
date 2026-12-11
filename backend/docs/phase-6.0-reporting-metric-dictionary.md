# Phase 6.0 Reporting Metric Dictionary (initial)

Business timezone: `Asia/Phnom_Penh`. Store timestamps remain UTC. Date filters select local calendar dates and are applied as inclusive local start / exclusive day-after-end UTC instants. Unless described otherwise, the cohort date is the source record's created/requested timestamp.

| Metric | Source / formula | Status policy | Limitations |
|---|---|---|---|
| Gross merchandise subtotal | `orders.subtotal`; aggregate original order cohort | Excludes CANCELLED; refunded remains in original sales cohort | Merchandise subtotal; does not include shipping/tax |
| Gross order total trend | `orders.total_amount` by local created date | Excludes CANCELLED | Includes shipping/tax where populated; is not recognized net sales |
| Discounts | `orders.discount_amount` | Excludes CANCELLED | Current checkout does not allocate historic discounts to individual items |
| Units sold | `order_items.quantity` joined to orders | Excludes CANCELLED; retains refunded until return recognition rules are signed off | Return quantities not deducted; replacement shipments are not orders in this source |
| Delivered order sales | `orders.total_amount` where DELIVERED | DELIVERED | Includes shipping/tax; returns/refunds are separate events |
| Average delivered order value | Delivered `total_amount` / delivered orders in same created-order cohort | DELIVERED | Null where denominator is zero |
| Successful payments (USD) | `payments.amount`, `transaction_status=SUCCEEDED`, USD | Succeeded only | Uses payment creation date for cohort in initial query; successful transaction date should be standardized if payment timestamps differ |
| Successful refunds (USD) | `refunds.amount`, `status=SUCCEEDED`, USD | Succeeded only | Uses `processed_at`; pending obligations are not cash refunded |
| Net customer payments (USD) | successful USD payments minus successful USD refunds | Same respective event cohorts | Window is event-based and may not reconcile to order cohort in mixed-date views |
| Pending payment amount | USD payment amount where transaction is PENDING or VERIFYING | Excludes failures | Balance is payment attempt amount, not necessarily unique order balance |
| Inventory on-hand / reserved / unavailable / available | Current `product_variants` and active `inventory_reservations`; available = on-hand − reserved − unavailable, floored at zero | Current active reservations and current variant quantities | Ignores report range; no historical snapshots or unit costs |
| Customers | `users` role CUSTOMER, not deleted; new customers use user created date | Excludes admin/staff roles | Purchasing cohorts need first/returning-purchase definitions and are not inferred from account counts |
| Fulfillment | `shipments` status and timestamps | Status values from shipment lifecycle | Delivery-duration average uses delivered rows with actual dispatched/delivered timestamps |
| Returns / warranty | `return_requests`, `warranty_claims` | Status lifecycle | Return request counts are not physical returned quantities; returns are not yet subtracted from sales |
| Published rating | average individual `reviews.rating` with status APPROVED | APPROVED only | Verified review count is based on `order_item_id` presence |
| COD outstanding | `cod_collections` and settlement items | Collection/settlement lifecycle | Collection is customer cash event; settlement is remittance and never a second customer payment |
| Gross profit / net profit / inventory valuation | No authoritative historical COGS/expense source | Unavailable | Requires purchase receipts/cost layers and complete operating expenses; do not estimate from retail prices |

## Phase 6.1 Sales & Order Reports

Business timezone: `Asia/Phnom_Penh`; bounds are inclusive local `from` and exclusive the day after local `to`.

| Metric | Formula / source | Recognition and cohort | Limitations |
|---|---|---|---|
| Gross merchandise sales | Sum historical `order_items.line_total` | Current DELIVERED original orders in their `orders.created_at` cohort | USD; excludes delivery fees/tax and replacement fulfillment orders |
| Merchandise discounts | Sum order `discount_amount` on delivered orders | Same order-created cohort as sales | Stored at order level; item/brand/category/campaign attribution is unavailable |
| Recognized merchandise returns | Lesser of successful refund and received quantity × historical return item price | `refunds.processed_at`; successful USD refund, physical receipt, completed return, FULL_REFUND/PARTIAL_REFUND | Requires business approval; unrelated refunds, shipping, replacement and repair are excluded |
| Net merchandise sales | Gross merchandise sales − order-level discounts − recognized merchandise returns | Sales by delivered order cohort; returns by refund-processed event date | Returns may refer to prior-period sales; item/dimension discount allocation is unavailable |
| Gross / returned / net units | Historical item quantity less eligible received quantity | Sales: delivered original order cohort; returns: eligible return event | Net units can be negative in a period with prior-period returns and no current sales |
| Completed sales orders | Count current DELIVERED original orders | Current status among orders created in the selected range | Current-state cohort, not historical status snapshot |
| Average order value | `(subtotal - discount_amount) / delivered order count` | Delivered orders in the same created-order cohort | Merchandise only; excludes shipping/tax; null when no completed orders |
| Sales contribution | Dimension sales before unallocated item discounts divided by eligible dimension total | Same filters/date range as dimension query | Current brand/category relations; historical relationships are not snapshotted |
| Growth | `(current - previous equal-length period) / previous × 100` | Adjacent local date ranges | Null percentage when previous amount is zero |
| Completion/cancellation rate | Current delivered or cancelled count divided by all orders in the same created-order cohort | Same cohort | Not a historical as-of status reconstruction |
| Slow-selling status | Completed sales plus current stock/listing age | Selected completed-sales period | Out-of-stock products excluded; newly listed products shown separately |

Discount and transaction exports keep discounts unattributed instead of inventing line allocations or campaign references. Category reports count products assigned directly to that category; children are not rolled into parents, avoiding double counting. Future campaign attribution requires campaign/coupon identifiers and checkout-time order-line allocation records.
