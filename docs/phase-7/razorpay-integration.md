# MilletConnect — Razorpay Test Mode Gateway Integration

**Milestone:** Phase 7 — Milestone 2  
**Gateway SDK:** `razorpay` (`^2.9.8`)  
**Mode:** Strictly **TEST MODE** (`rzp_test_*` only; `rzp_live_*` keys are blocked at adapter validation).

---

## 1. Environment Configuration

Configured in [env.ts](../../backend/src/config/env.ts) and [backend/.env.example](../../backend/.env.example):

```env
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=rzp_test_replace_with_test_key_id
RAZORPAY_KEY_SECRET=replace_with_razorpay_test_key_secret
RAZORPAY_WEBHOOK_SECRET=replace_with_razorpay_webhook_secret
RAZORPAY_TIMEOUT_MS=10000
```

- **Secret Boundaries:** `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` stay strictly on the Express backend and are never exposed via API responses, frontend env vars, or logs.
- **Fail-Closed Design:** Calling `RazorpayGatewayAdapter` without non-placeholder test keys raises HTTP `503 PAYMENT_GATEWAY_NOT_CONFIGURED`. Using a `rzp_live_*` key raises `500 LIVE_KEY_REJECTED`.

---

## 2. Gateway Adapter Isolation (`razorpay.adapter.ts`)

[razorpay.adapter.ts](../../backend/src/modules/payments/razorpay.adapter.ts) isolates SDK calls behind `PaymentGatewayAdapter`:

- `createGatewayOrder({ amountPaise, currency: "INR", receipt, notes })` — Enforces `BigInt` positive paise, `INR` only, unique `4-40` character receipt, `partial_payment: false` (enforcing the 100% full-payment rule inside Razorpay Checkout), and timeout race guard (`RAZORPAY_TIMEOUT_MS`).
- `fetchGatewayOrder(gatewayOrderId)` — Retrieves authoritative order snapshot.
- `fetchGatewayPayment(gatewayPaymentId)` — Retrieves authoritative payment status (`created`, `authorized`, `captured`, `failed`), method, amount in paise, currency, and Razorpay `order_id`.
- `verifyCheckoutSignature({ gatewayOrderId, gatewayPaymentId, signature })` — Verifies HMAC-SHA256(`${gatewayOrderId}|${gatewayPaymentId}`, `RAZORPAY_KEY_SECRET`) using constant-time `crypto.timingSafeEqual`.

---

## 3. OrderPaymentRecord Synchronization

Legacy `OrderPaymentRecord` stays intact as the `1:1` order-level financial summary:
- Order created (Phase 5): `NOT_INITIATED`
- Gateway order created: `PAYMENT_PENDING`
- Checkout modal dismissed: `PAYMENT_CANCELLED`
- Checkout failed / gateway failed: `FAILED`
- Signature verified, awaiting authoritative capture: `PAYMENT_PENDING_VERIFICATION`
- Authoritative Razorpay fetch confirms `"captured"`: `PAID`

Historical `PurchaseOrder.totalAmountPaise` is **never** mutated by payment retries or verifications.
