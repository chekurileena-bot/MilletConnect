# MilletConnect — Payment Initiation & Checkout Verification Flow

**Approved Model:** 100% Full Payment at Checkout (no advance, split, or installment payments).

---

## 1. End-to-End Flow

1. Buyer opens an eligible confirmed `PurchaseOrder` (`CONFIRMED` .. `DELIVERED`) on `/dashboard/buyer/orders/[id]/checkout`.
2. Page calls `GET /api/v1/payments/orders/:orderId` to load authoritative order totals (`subtotalInr`, `taxInr`, `platformChargeInr`, `totalAmountPaise`, `totalAmountInr`).
3. Buyer clicks **Pay Full Amount via Razorpay (Test)** -> calls `POST /api/v1/payments/orders/:orderId/initiate`.
4. Backend locks `"PurchaseOrder"` (`FOR UPDATE`), checks ownership and eligibility, rejects `ORDER_ALREADY_PAID` (`409`), reuses unexpired open `PENDING_GATEWAY` attempts or creates the next sequential `PaymentAttempt`, and calls Razorpay outside the lock.
5. Frontend dynamically loads `https://checkout.razorpay.com/v1/checkout.js` ([razorpay.ts](../../frontend/src/lib/razorpay.ts)) using only `keyId` (`rzp_test_*`), `gatewayOrderId`, `amountPaise`, and `currency: "INR"`.
6. **Cancellation / Failure Handling:**
   - Dismissing Razorpay modal calls `POST /api/v1/payments/checkout-failure` (`cancelledByUser: true`), marking the attempt `ABANDONED`.
   - `payment.failed` calls `POST /api/v1/payments/checkout-failure`, marking the attempt `FAILED` and appending `PaymentTransaction(PAYMENT_FAILED)`.
7. **Checkout Response Verification (`POST /api/v1/payments/verify-checkout`):**
   - Validates `BUYER` ownership and matching `PaymentAttempt.gatewayOrderId`.
   - Validates constant-time HMAC-SHA256 signature (`INVALID_PAYMENT_SIGNATURE` -> `400` + `AuditLog`).
   - Queries `gateway.fetchGatewayPayment(razorpay_payment_id)` to check authoritative status, `orderId`, `currency === "INR"`, and `amountPaise === expectedAmountPaise`.
   - Marks `PaymentStatus.CAPTURED` & `OrderPaymentRecord.status = "PAID"` **only** when authoritative capture is confirmed. Otherwise keeps `AUTHORIZED`/`PENDING` (`verificationState: "PENDING_CONFIRMATION"`).

---

## 2. Security Boundaries & Milestone 3 Dependencies

- Raw card numbers, CVVs, and UPI PINs are never handled or stored by MilletConnect.
- `LOGISTICS_PARTNER` is blocked (`403`) on all payment endpoints; `FARMER` sees sanitized order payment summaries only.
- **Milestone 3 Dependencies:** Persistent `PaymentWebhookEvent` ingestion (`POST /api/v1/webhooks/razorpay`), asynchronous capture reconciliation for `PENDING_CONFIRMATION` payments, and scheduled expiry cleanup.
