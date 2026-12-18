# MilletConnect — Phase 7 M4 Refund Architecture, Approval & Reconciliation

**Currency:** INR (`BigInt` paise — zero floating-point arithmetic)  
**Gateway Mode:** Razorpay **TEST MODE ONLY** (`rzp_test_*`)  
**Scope:** Milestone 4 covers buyer refund requests, admin approval/rejection, Razorpay refund API integration, signed M3 refund webhooks, and refund reconciliation. Farmer settlements/payouts belong exclusively to Milestone 5.

---

## 1. Database Architecture (`Refund` & `RefundAttempt`)
Additive migration: `backend/prisma/migrations/20261215150000_phase7_m4_refunds/migration.sql`

- **`Refund`**:
  - Tracks full and multiple partial refunds (`RFD-YYYY-XXXXXXXX`) linked to `Payment`, `PurchaseOrder`, optional `OrderDispute`, `requestedById`, `approvedById`, and `rejectedById` (`ON DELETE RESTRICT` on all financial relations).
  - Enforces database constraints: `CHECK ("amountPaise" > 0)`, `CHECK ("currency" = 'INR')`, `CHECK ("reconciliationAttempts" >= 0)`, unique `refundNumber`, unique `gatewayRefundId`, and unique `idempotencyKey`.
- **`RefundAttempt`**:
  - Append-only gateway call tracking (`INITIATED`, `PROCESSING`, `PROCESSED`, `FAILED`), `gatewayRequestRef`, `gatewayRefundId`, `retryCount`, and categorized error reporting (`TRANSIENT` vs `PERMANENT_VALIDATION` vs `GATEWAY_FAILED`).
- **`PaymentTransaction` & `PaymentWebhookEvent`**:
  - Extended with `refundId` and partial unique index `PaymentTransaction_unique_refund_processed` ensuring at most one `REFUND_PROCESSED` ledger transaction per `Refund`.

---

## 2. Refund State Lifecycle
`PENDING_APPROVAL` → `APPROVED` → `PROCESSING` → `PROCESSED`  
- Buyers may cancel only while `PENDING_APPROVAL` (`CANCELLED`).
- Admins may reject `PENDING_APPROVAL` or `APPROVED` requests with a mandatory `rejectedReason` (`REJECTED`).
- Maker-checker rule: `requestedById === approvedById` is rejected (`403 SELF_APPROVAL_FORBIDDEN`). Future threshold overrides remain configurable via `REFUND_MAKER_CHECKER_THRESHOLD_PAISE` in `backend/src/config/env.ts`.
- Explicit execution confirmation (`confirmExecution: true`) is enforced before calling Razorpay.

---

## 3. Razorpay Refund Integration & Idempotency
- Executed via `RazorpayGatewayAdapter.createGatewayRefund` (`POST /v1/payments/:paymentId/refund` in TEST MODE) passing header `X-Refund-Idempotency: <refund.idempotencyKey>`.
- Because the installed Razorpay Node SDK strips custom headers inside `api.post`, the adapter dispatches through the authenticated SDK `api.rq` Axios client when present (with safe fallback to `client.payments.refund` for unit-test mocks).
- `Refund` transitions to `PROCESSING` and persists `RefundAttempt` **before** the gateway call.
- On `504 GATEWAY_TIMEOUT` or `502`/`503` uncertain responses, `Refund` stays `PROCESSING` and retries are blocked until `reconcilePendingRefunds` queries `fetchGatewayRefund` or `fetchGatewayPaymentRefunds` (`receipt` / `notes.milletconnect_refund_id`) so a second refund is never issued blindly.
- Retries of a confirmed-not-created `FAILED` refund reuse **the exact same persisted `refund.idempotencyKey`**.

---

## 4. M3 Webhook Extension & Reconciliation
- `POST /api/v1/webhooks/razorpay` (exact raw-body HMAC-SHA256 + `crypto.timingSafeEqual`) handles:
  - `refund.created`
  - `refund.processed` (verifies `fetchGatewayRefund`, payment ID, amount, and `INR` currency before committing `Payment.refundedAmountPaise`, `PARTIALLY_REFUNDED`/`REFUNDED`, `OrderPaymentRecord`, and single `REFUND_PROCESSED` ledger row)
  - `refund.failed` (out-of-order guarded: never downgrades `PROCESSED`)
- `POST /api/v1/admin/refunds/reconcile` and `POST /api/v1/admin/refunds/:refundId/reconcile` use PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED` over bounded batches (`<= 50`) for safe manual recovery (intended for periodic cron execution in production deployments).

---

## 5. Known Limitations (M4 Scope)
- No automated background cron scheduler is installed in the backend container; admins trigger refund reconciliation manually via `POST /api/v1/admin/refunds/reconcile` or `/dashboard/admin/refunds`.
- Automated external Razorpay calls depend on configuring valid `rzp_test_*` keys and `RAZORPAY_WEBHOOK_SECRET` in `backend/.env`; repository automated tests verify adapter serialization and state transitions deterministically without storing real credentials.
