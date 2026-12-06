# PhoneHub Phase 3.1 — Static KHQR

## Scope

Reuse the current order/payment, reservation, RBAC, audit and admin verification workflows. Add merchant KHQR configuration and audited activation; validated QR and private receipt image storage; checkout idempotency and per-attempt merchant/deadline snapshots; an authenticated customer KHQR instruction/status page; evidence submission; manual verification of the actual received amount; late-payment review without reservation recreation; partial/overpayment accounting; secure receipt access; documentation and regression tests. No Bakong API, dynamic QR, webhook, bank API, or automatic refund is included.

## Schedule and resources

Estimate: 15–22 engineer-days, approximately 3–5 weeks for one full-stack engineer with QA and finance review. Sequence: schema/media foundation (3–4 days); idempotent checkout and payment-attempt/deadline integration (3–4); customer page and secure evidence submission (3–4); admin configuration/verification and partial/late-payment handling (4–6); tests, docs, security review and visual QA (2–4). Required resources are the existing Node/PostgreSQL/Redis/frontend environment, a QA reviewer, a finance operator, and a real merchant-issued KHQR image plus approved recipient details. No gateway credentials or new runtime dependencies are expected. Cost is `15–22 × the agreed engineer-day rate`; no rate was supplied, so no currency total is assumed.

## Acceptance criteria

- Only a complete, authorized, audited KHQR configuration can be activated; customer QR is the authentic uploaded merchant image, never generated or mocked.
- Image uploads accept PNG/JPEG/WEBP with size and content validation; public QR and private receipts have separate storage/access. Existing attempts keep immutable destination snapshots.
- KHQR checkout calculates server-side, creates one order/payment attempt per idempotency key, reserves stock once, and does not deduct physical stock.
- Customer payment/status and evidence APIs enforce ownership, rate limits, attempt/deadline eligibility and private receipt access. Submission never marks payment paid.
- Only finance/admin verification of independently checked reference, recipient, amount and currency records received funds. Partial/overpayment is recorded as actual, discrepancies remain visible, and fulfillment requires full order balance. Late funds do not restore reservations.
- Concurrent/replayed checkout and verification cannot duplicate orders or successful references. All finance/config changes remain auditable.
- Existing regression suite, new tests, lint and production build pass; browser workflow is checked when available.

## Risks, dependencies and recovery

- Merchant must supply and verify the genuine KHQR image, recipient, currency and operating instructions before activation. Current product prices use USD and no exchange-rate source exists; KHQR must therefore be USD for this phase unless the business introduces an approved pricing conversion policy.
- Receipt/QR files require persistent storage. Docker/local deployments must mount the configured media directory and back it up; private receipt data must never be placed under public static hosting.
- Manual confirmation can still be fraudulent or mistaken; require finance review, an actual bank ledger check, a reason and unique provider/merchant-scoped references.
- Late or partial funds may need human resolution/refund. Do not recreate reservations or represent submitted evidence as a receipt.
- Apply a forward-only migration with verified backup. Recovery is feature disablement; retain payment/audit/media history, and use reviewed forward corrections instead of dropping financial records.
- Production remains gated on the prior physical inventory/ledger reconciliation and finance acceptance.
