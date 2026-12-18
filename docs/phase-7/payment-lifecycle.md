# MilletConnect — Phase 7 Payment, Refund & Settlement Lifecycles

**Precision Rule:** All monetary amounts, fee deductions, refundable balances, and settlement payouts MUST be computed exclusively using **`BigInt` integer paise** (never IEEE-754 floating-point `number` arithmetic).

---

## 1. Buyer Payment Lifecycle & State Transitions

### End-to-End Flow
1. **Eligibility Validation:** Buyer initiates payment for an eligible `PurchaseOrder` (status in `CONFIRMED`, `PROCESSING`, `READY_FOR_DISPATCH`, `DISPATCHED`, `IN_TRANSIT`, `DELIVERED` — rejected if `PENDING_CONFIRMATION` unless buyer-prepay rule approved, `CANCELLED`, or terminal).
2. **Authoritative Amount Lookup:** Backend locks `"PurchaseOrder"` (`SELECT ... FOR UPDATE`), reads `PurchaseOrder.totalAmountPaise`, never trusting client-submitted totals.
3. **Payment Obligation Creation:** Backend creates/reuses an idempotent `Payment` (`CREATED`, `idempotencyKey`).
4. **Payment Attempt Creation:** Backend locks `"Payment"`, assigns sequential `attemptNumber`, calls Payment Gateway (`Razorpay` in Milestone 3) to obtain a gateway order ID, creates `PaymentAttempt` (`INITIATED` -> `PENDING_GATEWAY`), and transitions `Payment` (`CREATED` -> `PENDING`).
5. **Gateway Checkout & Authoritative Verification:** Buyer completes checkout in UI; **frontend callback is treated strictly as a trigger to poll/refresh**, never as proof of payment.
6. **Signed Webhook Ingestion:** Gateway sends signed webhook (`payment.authorized` / `payment.captured` / `payment.failed`). Webhook controller verifies HMAC-SHA256 signature and records `PaymentWebhookEvent` (`@@unique([gatewayProvider, gatewayEventId])`).
7. **Transactional Ledger Update:** Inside a single PostgreSQL transaction:
   - Lock `Payment` and `PurchaseOrder` rows (`FOR UPDATE`).
   - Validate webhook `amountPaise === Payment.expectedAmountPaise` and `currency === "INR"`.
   - Update `PaymentAttempt` (`CAPTURED`), `Payment` (`capturedAmountPaise`, `paymentStatus = CAPTURED`, `paidAt`), append immutable `PaymentTransaction` (`PAYMENT_CAPTURED`), and update legacy summary `OrderPaymentRecord` (`status = "PAID"`).
   - Emit `Notification` (to Buyer & Farmer) and `AuditLog`.
8. **Settlement Eligibility Unlock:** Buyer capture unlocks downstream settlement eligibility **only** under Milestone 5 delivery/dispute rules — capture alone does **not** settle the Farmer.

### `PaymentStatus` State Machine

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> PENDING : "Attempt initiated"
    CREATED --> CANCELLED : "Order cancelled before pay"
    CREATED --> EXPIRED : "Payment window elapsed"
    PENDING --> AUTHORIZED : "Signed webhook payment.authorized"
    PENDING --> CAPTURED : "Signed webhook payment.captured"
    PENDING --> FAILED : "All active attempts failed / closed"
    PENDING --> CANCELLED : "Order cancelled before capture"
    PENDING --> EXPIRED : "Payment window elapsed"
    FAILED --> PENDING : "Buyer initiates new PaymentAttempt"
    AUTHORIZED --> CAPTURED : "Signed webhook payment.captured"
    AUTHORIZED --> FAILED : "Capture voided / failed"
    CAPTURED --> PARTIALLY_REFUNDED : "Partial Refund PROCESSED"
    CAPTURED --> REFUNDED : "Full Refund PROCESSED"
    PARTIALLY_REFUNDED --> REFUNDED : "Remaining balance Refund PROCESSED"
```

### Payment Edge-Case Safety Matrix

| Edge Case | Deterministic Handling |
| :--- | :--- |
| **Gateway Timeout (`504`)** | Attempt stays `INITIATED` / `PENDING_GATEWAY` under `idempotencyKey`. Reconciliation worker or status poll queries gateway by `gatewayOrderId` before permitting a new attempt. |
| **Buyer Closes Checkout Modal** | `PaymentAttempt` transitions to `ABANDONED` or expires; `Payment` remains `PENDING`/`FAILED` so buyer can retry cleanly. |
| **Duplicate Webhooks** | `INSERT INTO "PaymentWebhookEvent" ... ON CONFLICT (gatewayProvider, gatewayEventId) DO NOTHING` (or unique violation caught -> `IGNORED_DUPLICATE`, return HTTP `200`). Zero double ledger entries. |
| **Out-of-Order Webhooks** | If `payment.captured` arrives before `payment.authorized`, `CAPTURED` is monotonic and newer than `AUTHORIZED`; late `payment.authorized` inspects `Payment.paymentStatus` and marks `PaymentWebhookEvent = IGNORED_DUPLICATE` without regressing `CAPTURED` -> `AUTHORIZED`. |
| **Delayed Capture** | `Payment` stays `AUTHORIZED` (`capturedAmountPaise = 0`) until authoritative `payment.captured` updates `capturedAmountPaise` and unlocks refund/settlement eligibility. |
| **Amount or Currency Mismatch** | Transaction aborts; `PaymentWebhookEvent` flagged `FAILED_PROCESSING` with mismatch reason; `AuditLog` alert written for Admin manual investigation. `Payment` is **never** marked `CAPTURED`. |
| **Duplicate Capture / Concurrent Attempts** | `Payment` row lock serializes captures; once `paymentStatus === CAPTURED`, subsequent capture attempt fails guard (`DUPLICATE_CAPTURE_PREVENTED`), flags Admin alert for automatic gateway void/refund if gateway collected twice. |
| **Payment Expiry** | Scheduled expiry check / pre-checkout guard rejects expired `Payment` (`EXPIRED`) and blocks new attempts until a fresh `Payment` is created if order remains eligible. |
| **Order Cancelled During Payment Processing** | `cancelBulkOrder` acquires row lock on `PurchaseOrder` and `Payment`; if `Payment` already transitioned to `CAPTURED`, simple cancellation is blocked (`REFUND_REQUIRED`) or enters refund flow instead of silently discarding captured funds. |

---

## 2. Refund Lifecycle & Concurrency Controls

### `RefundStatus` State Machine

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> PENDING_APPROVAL : "Submitted for Admin review"
    PENDING_APPROVAL --> APPROVED : "Authorized Admin approves"
    PENDING_APPROVAL --> REJECTED : "Admin rejects with reason"
    CREATED --> CANCELLED : "Requester cancels before review"
    PENDING_APPROVAL --> CANCELLED : "Requester withdraws"
    APPROVED --> PROCESSING : "Gateway refund call dispatched"
    PROCESSING --> PROCESSED : "Gateway confirms refund"
    PROCESSING --> FAILED : "Gateway refund failed"
    FAILED --> PROCESSING : "Admin retries RefundAttempt"
```

### Refund Authorization & Balance Invariant
- **Eligibility:** Buyer (own captured order) or Admin may submit `CREATED` -> `PENDING_APPROVAL`. Only `ADMIN` can move `PENDING_APPROVAL` -> `APPROVED` or `REJECTED` (optional dual-admin enforcement above configurable INR limit).
- **Row-Locked Concurrency Guard:** Before creating or approving a `Refund`:
  1. Lock `"Payment"` (`SELECT ... FOR UPDATE`).
  2. Compute committed refunds:
     $$\text{activeOrCompletedRefunds} = \sum \text{Refund.amountPaise where status } \in \{\text{CREATED}, \text{PENDING\_APPROVAL}, \text{APPROVED}, \text{PROCESSING}, \text{PROCESSED}\}$$
  3. Compute available refundable balance:
     $$\text{refundableRemainingPaise} = \text{Payment.capturedAmountPaise} - \text{activeOrCompletedRefunds}$$
  4. Reject (`409`) if `requestedAmountPaise <= 0` or `requestedAmountPaise > refundableRemainingPaise`.
- **Ledger & Legacy Sync on `PROCESSED`:** Increments `Payment.refundedAmountPaise`, updates `PaymentStatus` (`PARTIALLY_REFUNDED` if `refundedAmountPaise < capturedAmountPaise`, else `REFUNDED`), appends `PaymentTransaction` (`REFUND_PROCESSED`), and updates `OrderPaymentRecord.status`. Historical `PurchaseOrder.totalAmountPaise` is **never mutated**.

---

## 3. Farmer Settlement Lifecycle

### `SettlementStatus` State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> APPROVED : "Admin approves verified payout"
    PENDING --> ON_HOLD : "Dispute / Hold placed"
    PENDING --> REJECTED : "Admin rejects"
    PENDING --> CANCELLED : "Full pre-payout refund / cancel"
    ON_HOLD --> PENDING : "Dispute / Exception cleared"
    ON_HOLD --> CANCELLED : "Resolved in buyer favor"
    APPROVED --> PROCESSING : "Payout request sent"
    PROCESSING --> COMPLETED : "Payout provider confirms UTR"
    PROCESSING --> FAILED : "Bank/IMPS failure"
    FAILED --> APPROVED : "Bank details fixed / Admin re-approves"
```

### Settlement Eligibility, Calculation & Retry Rules
- **Hard Prerequisites Before Payout Approval (`APPROVED`):**
  1. `FarmerProfile.verificationStatus === VERIFIED`.
  2. Selected `FarmerBankAccount.verificationStatus === VERIFIED` (backed by encrypted `BANK_CANCELLED_CHEQUE` KYC review).
  3. Linked `Payment.paymentStatus` has captured funds (`capturedAmountPaise > 0`), minus all `PROCESSED` and in-flight refunds.
  4. No `OPEN` / `UNDER_REVIEW` `OrderDispute` or unresolved `ShipmentException` blocking release.
  5. Maker-checker: Farmer **cannot** approve their own settlement; Admin must approve with mandatory `AuditLog`.
- **Calculation Formula (100% Integer Paise):**
  - $\text{grossAmountPaise} = \text{capturedAmountPaise} - \text{applicableRefundsPaise}$
  - $\text{platformFeePaise} = \lfloor \text{grossAmountPaise} \times \text{feeBasisPoints} / 10000 \rfloor$ (configurable, exact rounding rule approved in Milestone 5)
  - $\text{deductionsPaise} = \text{feeGstPaise} + \text{tds194OPaise} + \text{approvedReturnOrDebitAdjustmentsPaise}$
  - $\text{netAmountPaise} = \text{grossAmountPaise} - \text{platformFeePaise} - \text{deductionsPaise}$
  - Every term MUST appear as a matching `SettlementLineItem` row.
- **Duplicate Payout & Retry Safety:**
  - Unique `FarmerSettlement.idempotencyKey` and `SELECT ... FOR UPDATE` on `(PurchaseOrder, FarmerSettlement)` enforce:
    $$\sum \text{settledOrProcessingGrossPaise} \le (\text{Payment.capturedAmountPaise} - \text{Refund.committedPaise})$$
  - Failed payouts (`FAILED`) keep failure code/UTR trace, can only retry under Admin action (`FAILED -> APPROVED -> PROCESSING`) after verifying payout provider status to eliminate double-disbursement risk.

---

## 4. Database-Enforced Financial Invariants Summary

1. **Positive Principal Amounts:** `CHECK ("expectedAmountPaise" > 0)`, `CHECK (Refund."amountPaise" > 0)`, `CHECK (PaymentTransaction."amountPaise" > 0)`, `CHECK (FinancialAdjustment."amountPaise" > 0)`.
2. **Upper-Bound Capture & Refund Safety:** `CHECK ("capturedAmountPaise" <= "expectedAmountPaise")` and `CHECK ("refundedAmountPaise" <= "capturedAmountPaise")`.
3. **Settlement Accounting Identity:** `CHECK ("grossAmountPaise" - "platformFeePaise" - "deductionsPaise" = "netAmountPaise")` and `netAmountPaise >= 0`.
4. **Currency Lock:** `CHECK ("currency" = 'INR')` across all financial tables.
5. **History Preservation:** `onDelete: Restrict` on financial parent keys (`PurchaseOrder`, `Payment`, `Refund`, `FarmerSettlement`, `FarmerBankAccount`) prevents cascade deletion of financial history.
6. **Strict Idempotency:** Database `UNIQUE` indexes on `Payment.idempotencyKey`, `PaymentAttempt.idempotencyKey`, `PaymentAttempt.gatewayOrderId`, `PaymentWebhookEvent(gatewayProvider, gatewayEventId)`, `Refund.idempotencyKey`, `FarmerSettlement.idempotencyKey`, and `FarmerSettlement.payoutReference`.
