# MilletConnect — Razorpay Webhooks, Idempotency & Payment Reconciliation (M3)

**Milestone:** Phase 7 — Milestone 3  
**Mode:** Razorpay **TEST MODE** only  
**Currency & Accounting:** `INR` | `BigInt` integer paise | `100%` full-payment model

---

## 1. Webhook Endpoint & Middleware Isolation

- **Endpoint:** `POST /api/v1/webhooks/razorpay` (publicly reachable by Razorpay; bypasses user JWT middleware; rate limited at `240` requests per `15` minutes in non-test environments).
- **Exact Raw-Body Verification:** Mounted in [app.ts](../../backend/src/app.ts#L42-L46) **before** global `express.json({ limit: "1mb" })`, using `express.raw({ type: "application/json", limit: "512kb" })`.
- **HMAC-SHA256 Security:** [verifyWebhookSignature](../../backend/src/modules/payments/razorpay.adapter.ts#L195-L217) computes `HMAC-SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)` over the untouched request bytes and validates via constant-time `crypto.timingSafeEqual`. Fails closed (`503 WEBHOOK_SECRET_NOT_CONFIGURED`) if the secret is missing or placeholder. Secrets and full signatures are never stored or logged.

---

## 2. Razorpay Dashboard Setup (TEST MODE)

1. Switch Razorpay Dashboard toggle to **Test Mode**.
2. Navigate to **Account & Settings → Webhooks → + Add New Webhook**.
3. Configure URL: `https://<your-public-or-tunnel-host>/api/v1/webhooks/razorpay`.
4. Generate a strong secret and place it in server-side `backend/.env` (`RAZORPAY_WEBHOOK_SECRET=...`, never in frontend `.env`).
5. Subscribe to the M3 events:
   - `payment.authorized`
   - `payment.captured`
   - `payment.failed`
   - `order.paid`

---

## 3. Event Processing Lifecycle & Idempotency

Implemented in [webhooks.service.ts](../../backend/src/modules/payments/webhooks.service.ts) and [payment-transitions.ts](../../backend/src/modules/payments/payment-transitions.ts):

1. **Deduplication Key:** Uses `x-razorpay-event-id` (or deterministic `SHA-256(eventType|paymentId|orderId|payloadHash)` fallback) enforced by PostgreSQL `UNIQUE (gatewayProvider, gatewayEventId)` on `PaymentWebhookEvent`.
2. **Minimal Safe Metadata:** Persists `payloadHash` (`SHA-256`) and strictly sanitized metadata (`gatewayStatus`, `method`, `amountPaise`, `currency`, `errorCode`) without retaining cardholder data.
3. **Authoritative Evidence Rule:** On `payment.captured` and `order.paid`, queries Razorpay via `fetchGatewayPayment()` / `fetchGatewayOrderPayments()`, verifies `status === "captured"`, `currency === "INR"`, `orderId`, and `amountPaise === Payment.expectedAmountPaise`, then acquires `SELECT ... FOR UPDATE` on `"Payment"` to transition `Payment`, `PaymentAttempt`, `OrderPaymentRecord` (`PAID`), single immutable `PaymentTransaction`, `AuditLog`, and Buyer/Farmer `Notification`.
4. **Out-of-Order & Unsupported Event Guards:**
   - `payment.authorized` marks `AUTHORIZED` + logs `PAYMENT_AUTHORIZED`, leaving `OrderPaymentRecord` pending rather than `PAID` — and ignores downgrades if already `CAPTURED`.
   - `payment.failed` records failed attempts without ever overwriting confirmed `CAPTURED`/`AUTHORIZED` payments.
   - Unknown/unsupported events are saved safely as `IGNORED` (`isRetryable: false`) without altering payment or order state.

---

## 4. Reconciliation & Safe Retry Recovery

Implemented in [reconciliation.service.ts](../../backend/src/modules/payments/reconciliation.service.ts) and exposed to `ADMIN` on `/api/v1/payments/reconciliation/*` and [reconciliation/page.tsx](../../frontend/src/app/dashboard/admin/reconciliation/page.tsx):

- **`reconcilePendingPayments`:** Scans bounded batches (`<= 50`) of `PENDING` / `AUTHORIZED` payments using `SELECT ... FOR UPDATE SKIP LOCKED` so overlapping jobs never process the same payment concurrently. Recovers dropped checkout tabs when Razorpay holds an authoritative capture.
- **`retryFailedWebhookEvents`:** Retries bounded batches (`retryCount < maxRetries`, default `5`) strictly for `signatureVerified = true` and `isRetryable = true` transient failures (never retries invalid signatures or permanent mismatch rejections).
- **Future Scheduler Wiring:** Since Milestone 3 intentionally avoids adding external job-queue dependencies, production deployments can invoke `reconcilePendingPayments()` and `retryFailedWebhookEvents()` cleanly from an external cron trigger or Admin UI **Run Reconciliation Batch** / **Retry Failed Webhooks** actions (`POST /api/v1/payments/reconciliation/run` and `/webhooks/retry`).
