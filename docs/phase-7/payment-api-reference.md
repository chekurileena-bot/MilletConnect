# MilletConnect — Phase 7 M2 Payment API Reference

Base URL: `/api/v1/payments` (all endpoints require `Authorization: Bearer <accessToken>` and enforce backend RBAC + rate limiting).

---

## 1. Initiate Order Payment
- **Endpoint:** `POST /api/v1/payments/orders/:orderId/initiate`
- **Roles:** `BUYER` (must own `PurchaseOrder`)
- **Request Body:** `{ "idempotencyKey": "optional-min-8-char-key" }` *(Client amounts/currencies are never accepted.)*
- **Success Response (`201 Created` or `200 OK` on session reuse):**
```json
{
  "success": true,
  "message": "Payment checkout initiated",
  "data": {
    "reused": false,
    "payment": {
      "id": "uuid",
      "paymentNumber": "PAY-2026-AABBCC11",
      "expectedAmountPaise": "1320000",
      "currency": "INR",
      "paymentStatus": "PENDING"
    },
    "checkoutSession": {
      "provider": "RAZORPAY",
      "mode": "test",
      "keyId": "rzp_test_...",
      "gatewayOrderId": "order_...",
      "amountPaise": "1320000",
      "currency": "INR",
      "orderNumber": "PO-2026-...",
      "paymentNumber": "PAY-2026-AABBCC11"
    }
  }
}
```
- **Error Responses:** `403 FORBIDDEN`, `404 ORDER_NOT_FOUND`, `409 ORDER_NOT_ELIGIBLE_FOR_PAYMENT`, `409 ORDER_ALREADY_PAID`, `503 PAYMENT_GATEWAY_NOT_CONFIGURED`, `504 GATEWAY_TIMEOUT`.

---

## 2. Verify Razorpay Checkout Callback
- **Endpoint:** `POST /api/v1/payments/verify-checkout`
- **Roles:** `BUYER` (must own `Payment`)
- **Request Body:**
```json
{
  "paymentId": "uuid",
  "razorpay_order_id": "order_...",
  "razorpay_payment_id": "pay_...",
  "razorpay_signature": "64-char-hex-hmac-sha256"
}
```
- **Success Response (`200 OK`):**
  - `verificationState`: `"CAPTURED"` (only after authoritative server gateway confirmation + amount/order/INR check), `"PENDING_CONFIRMATION"`, or `"FAILED"`.
- **Error Responses:** `400 INVALID_PAYMENT_SIGNATURE`, `400 GATEWAY_ORDER_MISMATCH`, `409 PAYMENT_ALREADY_CAPTURED`, `422 PAYMENT_VERIFICATION_MISMATCH`.

---

## 3. Record Checkout Cancellation / Failure
- **Endpoint:** `POST /api/v1/payments/checkout-failure`
- **Roles:** `BUYER`
- **Request Body:** `{ "paymentId": "uuid", "razorpay_order_id": "order_...", "cancelledByUser": true, "failureCode": "...", "failureReason": "..." }`

---

## 4. Payment Listing, Order Summary & Details
- `GET /api/v1/payments?status=&orderId=&page=1&limit=20` (`BUYER`, `FARMER`, `ADMIN`; `LOGISTICS_PARTNER` receives `403`)
- `GET /api/v1/payments/orders/:orderId` (`BUYER`, `FARMER`, `ADMIN`)
- `GET /api/v1/payments/:paymentId` (`BUYER`, `FARMER`, `ADMIN`)

*(Note: `FARMER` responses redact buyer `attempts`, `transactions`, `paymentMethod`, and `activeGatewayOrderId`.)*

---

## 5. Phase 7 M3 — Razorpay Webhook Ingestion
- **Endpoint:** `POST /api/v1/webhooks/razorpay`
- **Auth:** Public (no JWT), verified via `X-Razorpay-Signature` HMAC-SHA256 over exact **raw request body bytes** (`express.raw({ type: "application/json", limit: "512kb" })`) + `crypto.timingSafeEqual`. Fails closed (`503`) if `RAZORPAY_WEBHOOK_SECRET` is missing.
- **Supported Events:** `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid` (unsupported events are recorded as `IGNORED`).
- **Deduplication:** `@@unique([gatewayProvider, gatewayEventId])` + row-locked `Payment` & single `PAYMENT_CAPTURED` ledger transaction guarantee.
- **Success Response (`200 OK`):** `{ "success": true, "message": "Webhook processed" | "Duplicate webhook event acknowledged" | "Unsupported webhook event ignored", "data": { "eventId": "uuid", "status": "PROCESSED" | "IGNORED", "duplicate": boolean } }`
- **Error Responses:** `401 INVALID_WEBHOOK_SIGNATURE`, `503 WEBHOOK_SECRET_NOT_CONFIGURED` / `503 WEBHOOK_TRANSIENT_FAILURE` (retryable by Razorpay).

---

## 6. Phase 7 M3 — Admin Reconciliation & Webhook Recovery
- **Overview (`ADMIN` only):** `GET /api/v1/payments/reconciliation/overview?paymentPage=1&webhookPage=1&limit=20&webhookStatus=`
  - Returns live reconciliation metrics (`totalPayments`, `pendingPayments`, `capturedPayments`, `failedPayments`, `reconciliationIssues`, `failedWebhooks`, `retryableFailedWebhooks`), paginated payments (with `lastReconciledAt`, `lastReconciliationResult`, `reconciliationAttempts`, `lastReconciliationError`), and sanitized `PaymentWebhookEvent` logs.
- **Run Reconciliation (`ADMIN` only):** `POST /api/v1/payments/reconciliation/run`
  - Body: `{ "batchSize": 25, "olderThanMinutes": 5, "paymentId": "optional-uuid" }`
  - Uses `SELECT ... FOR UPDATE SKIP LOCKED` on candidate `PENDING` / `INITIATED` payments, queries authoritative Razorpay order payments + payment details, recovers captured payments (dropped-tab flow), flags mismatches (`NEEDS_REVIEW`), and updates `OrderPaymentRecord` transactionally.
- **Retry Failed Webhooks (`ADMIN` only):** `POST /api/v1/payments/reconciliation/webhooks/retry`
  - Body: `{ "batchSize": 20, "maxRetries": 5 }`
  - Retries only `FAILED` events with `signatureVerified = true` and `retryCount < maxRetries` (never retries unverified events).

---

## 7. Phase 7 M4 — Buyer & Admin Refund Management
- **Request Refund (`BUYER`, order owner):** `POST /api/v1/payments/:paymentId/refunds`
  - Body: `{ "amountPaise": "50000", "reason": "...", "orderDisputeId": "optional-uuid", "idempotencyKey": "optional" }`
  - Checks authoritative `CAPTURED` / `PARTIALLY_REFUNDED` status and transactional remaining balance (`capturedAmountPaise - committedRefundsPaise`).
- **List Refunds (`BUYER`, `FARMER`, `ADMIN`):** `GET /api/v1/refunds?status=&orderId=&paymentId=&fromDate=&toDate=&page=1&limit=20` *(Farmer responses omit gateway references, attempts, transactions, and internal admin notes; `LOGISTICS_PARTNER` receives `403`)*
- **Refund Details:** `GET /api/v1/refunds/:refundId`
- **Order Refunds Summary:** `GET /api/v1/orders/:orderId/refunds`
- **Cancel Pending Request (`BUYER`):** `POST /api/v1/refunds/:refundId/cancel` *(Only `PENDING_APPROVAL`)*
- **Admin Refund Management (`ADMIN` only):**
  - `GET /api/v1/admin/refunds`
  - `GET /api/v1/admin/refunds/:refundId`
  - `POST /api/v1/admin/refunds/:refundId/approve` (`{ "internalAdminNotes": "...", "buyerMessage": "..." }`)
  - `POST /api/v1/admin/refunds/:refundId/reject` (`{ "rejectedReason": "mandatory min 5 chars", "internalAdminNotes": "..." }`)
  - `POST /api/v1/admin/refunds/:refundId/execute` (`{ "confirmExecution": true, "internalAdminNotes": "..." }`)
  - `POST /api/v1/admin/refunds/:refundId/reconcile`
  - `POST /api/v1/admin/refunds/reconcile` (`{ "batchSize": 20, "refundId": "optional-uuid" }`)

---

## 8. Phase 7 M5 — Farmer Bank Accounts, Earnings & Settlements
- **Farmer Bank Accounts (`FARMER`):**
  - `POST /api/v1/settlements/bank-accounts` (AES-256-GCM encrypted account number, IFSC, explicit consent; masked `XXXXXX1234` response)
  - `GET /api/v1/settlements/bank-accounts`
- **Farmer Earnings Workspace & Sync (`FARMER`, `ADMIN`):**
  - `GET /api/v1/settlements/earnings/workspace?farmerProfileId=optional`
  - `POST /api/v1/settlements/earnings/orders/:orderId/sync`
- **Settlement Requests & Details (`FARMER`, `ADMIN`; `BUYER` & `LOGISTICS_PARTNER` denied `403`):**
  - `POST /api/v1/settlements` (`{ "bankAccountId": "uuid", "earningIds": ["uuid"], "idempotencyKey": "optional" }`)
  - `GET /api/v1/settlements`
  - `GET /api/v1/settlements/:settlementId`
- **Admin Bank Verification, Settlements, Payouts & Adjustments (`ADMIN` only):**
  - `GET /api/v1/admin/bank-accounts`
  - `PATCH /api/v1/admin/bank-accounts/:bankAccountId/verify`
  - `GET /api/v1/admin/settlements`
  - `GET /api/v1/admin/settlements/:settlementId`
  - `POST /api/v1/admin/settlements/:settlementId/approve`
  - `POST /api/v1/admin/settlements/:settlementId/hold`
  - `POST /api/v1/admin/settlements/:settlementId/release`
  - `POST /api/v1/admin/settlements/:settlementId/reject`
  - `POST /api/v1/admin/settlements/:settlementId/execute` (`{ "confirmExecution": true, "mode": "IMPS" | "NEFT" }`; fails closed `503` if RazorpayX not enabled)
  - `POST /api/v1/admin/settlements/:settlementId/reconcile`
  - `POST /api/v1/admin/settlements/reconcile`
  - `POST /api/v1/admin/adjustments` (`{ "farmerProfileId": "uuid", "isCredit": boolean, "amountPaise": "...", "reason": "..." }`)

## 10. Phase 7 M6 — Admin Financial Analytics, Consistency & CSV Reporting (`ADMIN` Only)
All routes enforce `authenticate` and `authorize(UserRole.ADMIN)` and accept `Asia/Kolkata` date filter params (`preset=current_month|7d|30d|90d|12m|custom`, optional `fromDate=YYYY-MM-DD`, `toDate=YYYY-MM-DD`, max 366 days):
- `GET /api/v1/admin/finance/overview` — Payment collection, refunds, farmer earnings, settlements, platform fee/adjustments KPIs + `feePolicy` & `payoutCapabilities` metadata.
- `GET /api/v1/admin/finance/trends` — Grouped IST bucket series (`granularity=daily|monthly`).
- `GET /api/v1/admin/finance/payments` — Paginated payment ledger (`status`, `page`, `limit`).
- `GET /api/v1/admin/finance/refunds` — Paginated refund ledger (`status`, `page`, `limit`).
- `GET /api/v1/admin/finance/earnings` — Paginated farmer earnings ledger (`status`, `page`, `limit`).
- `GET /api/v1/admin/finance/settlements` — Paginated settlements ledger with masked bank account numbers (`status`, `page`, `limit`).
- `GET /api/v1/admin/finance/transactions` — Paginated immutable `PaymentTransaction` log (`transactionType`, `page`, `limit`).
- `GET /api/v1/admin/finance/exceptions` — 14 operational exception queues + 4 read-only cross-ledger consistency checks (`MATCH` / `DISCREPANCY_DETECTED`).
- `GET /api/v1/admin/finance/reports` — Formula-injection-safe downloadable CSV (`Content-Type: text/csv; charset=utf-8`, `reportType=payments|refunds|earnings|settlements|platform_fees|exceptions`, `limit <= 1000`, creates `FINANCE_CSV_REPORT_EXPORTED` audit log).
