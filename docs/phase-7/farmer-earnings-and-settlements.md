# MilletConnect — Phase 7 M5 Farmer Earnings, Settlements & Payouts

**Currency:** INR (`BigInt` paise) | **Timezone:** `Asia/Kolkata` | **Mode:** `TEST ONLY` (`PAYOUTS_ENABLED=false` by default)  
**Scope:** Milestone 5 only. Admin Financial Analytics (`M6`) and Final Security Audit (`M7`) remain out of scope.

---

## 1. Accounting Separation
MilletConnect strictly separates:
1. Buyer payment capture (`Payment`, `PaymentAttempt`, `PaymentTransaction: PAYMENT_CAPTURED`).
2. Buyer refunds (`Refund`, `RefundAttempt`, `PaymentTransaction: REFUND_PROCESSED`).
3. Farmer earnings ledger (`FarmerEarning`).
4. Settlement requests (`FarmerSettlement`, `SettlementLineItem`).
5. Gateway payout instructions (`PayoutAttempt`, `PaymentTransaction: SETTLEMENT_INITIATED / SETTLEMENT_COMPLETED / SETTLEMENT_FAILED`).

Buyer capture is **never** treated as proof that the farmer has received money, and HTTP payout dispatch is **never** treated as completion without authoritative gateway `processed` confirmation (webhook `payout.processed` or reconciliation fetch).

---

## 2. Earnings Eligibility & Ledger Rules
Implemented in `backend/src/modules/settlements/earnings.service.ts`:
- An order item's `FarmerEarning` entry (`ORDER_PROCEEDS`) becomes `ELIGIBLE` **only** when ALL conditions pass:
  1. Linked `Payment` is authoritatively `CAPTURED` or `PARTIALLY_REFUNDED` (`capturedAmountPaise > 0`).
  2. `PurchaseOrder.status === DELIVERED` (neither `CANCELLED` nor pre-delivery).
  3. Zero `OPEN` or `UNDER_REVIEW` `OrderDispute` records on the order.
  4. Zero `OPEN` or `UNDER_REVIEW` `ShipmentException` records and no unresolved `RETURN_INITIATED`/`RETURNED` shipments.
  5. Zero active pending `Refund` reservations (`CREATED`, `PENDING_APPROVAL`, `APPROVED`, `PROCESSING`).
  6. Remaining payable balance after `PROCESSED` refunds > `0`, and `FarmerProfile.verificationStatus === VERIFIED`.
- **Duplicate Protection:** PostgreSQL partial unique indexes (`FarmerEarning_unique_item_order_proceeds`, `FarmerEarning_unique_order_level_proceeds`) prevent duplicate ledger creation.
- **Compensating Adjustments:** Admin financial adjustments write immutable `FinancialAdjustment` + `PaymentTransaction (ADJUSTMENT)` + `COMPENSATING_ADJUSTMENT` `FarmerEarning` entries without deleting historical entries.

---

## 3. Bank Account Security
Implemented in `backend/src/modules/settlements/bank-accounts.service.ts`:
- Account numbers are encrypted at rest with **AES-256-GCM** using `BANK_ACCOUNT_ENCRYPTION_KEY` (falling back to `KYC_ENCRYPTION_KEY` if left empty in local dev).
- Duplicates on a farmer profile are detected via HMAC-SHA256 fingerprint (`accountFingerprintHash`) without exposing raw account numbers.
- All HTTP responses, `AuditLog` entries, and notifications expose only `maskedAccountNumber` (`XXXXXX1234`), `ifscCode`, `bankName`, and `accountHolderName`.
- Decryption occurs strictly server-side inside `getVerifiedPayoutBeneficiaryForExecution()` for outbound gateway calls.

---

## 4. Settlement Lifecycle, Idempotency & Payout Provider Status
`PENDING` → `APPROVED` → `PROCESSING` → `COMPLETED` (with `ON_HOLD`, `REJECTED`, `FAILED`, `CANCELLED` transitions).

- **Payout Gateway Inspection (`razorpay` v2.9.8):**
  - The standard Razorpay PG Node.js SDK does not include **RazorpayX Payouts (`POST /v1/payouts`)**, which requires a separate **RazorpayX business account** and `RAZORPAYX_ACCOUNT_NUMBER`.
  - `RazorpayXPayoutAdapter` (`backend/src/modules/settlements/payout.adapter.ts`) implements the official RazorpayX REST contract (`POST /v1/payouts` with `X-Payout-Idempotency`, `GET /v1/payouts/:id`) in **TEST MODE ONLY** and **fails closed (`503 PAYOUT_PROVIDER_NOT_CONFIGURED`)** whenever `PAYOUTS_ENABLED=false` or credentials/`RAZORPAYX_ACCOUNT_NUMBER` are absent.
- **Reconciliation & Timeout Safety:**
  - Timeouts (`504 GATEWAY_TIMEOUT`) keep `FarmerSettlement` in `PROCESSING` until `POST /api/v1/admin/settlements/reconcile` (`SELECT ... FOR UPDATE SKIP LOCKED`) queries authoritative payout status.
  - Failed payout retries reuse **the exact persisted `FarmerSettlement.idempotencyKey`**.
- **Webhooks:** Reuses M3 raw-body HMAC `POST /api/v1/webhooks/razorpay` for `payout.initiated`, `payout.processed`, `payout.failed`, and `payout.reversed`.

---

## 5. Outstanding Business & Regulatory Decisions (Pending Owner Sign-Off)
> **Important:** Per M5 rules, no unapproved fee percentages or statutory tax withholdings have been hardcoded:

1. **Platform Commission Rate (`PLATFORM_FEE_BPS`):** Currently defaults to `0` (`feePolicyStatus = "PENDING_OWNER_APPROVAL"`). Project owner must ratify exact bps commission % and farmer vs buyer split.
2. **GST on Platform Service Fee (SAC 998599):** Tax counsel must confirm `18%` GST treatment and invoicing structure (`gstOnFeeStatus = "PENDING_TAX_OPINION"`).
3. **Income Tax Act Section 194-O (E-Commerce TDS):** Finance/tax sign-off required for `0.1%` / threshold TDS withholding applicability across Individual/HUF/FPO suppliers (`tds194OStatus = "PENDING_TAX_OPINION"`).
4. **Post-Delivery Return / Cooling Window:** Confirm whether `ELIGIBLE` settlement unlock should add an `N`-day post-`DELIVERED` holding window before allowing settlement creation.
5. **RazorpayX Activation:** External test/sandbox RazorpayX `account_number` (`RAZORPAYX_ACCOUNT_NUMBER`) and beneficiary fund-account webhook secret activation are required before real external payout execution.
