# MilletConnect — Phase 7, Milestone 6
# Admin Financial Analytics, Accounting Definitions & Operational Reporting

## 1. Overview

Milestone 6 delivers an **ADMIN-only** financial operations, analytics, reconciliation monitoring, and CSV reporting module across existing Phase 7 M1–M5 PostgreSQL ledgers:

- `Payment`, `PaymentAttempt`, `PaymentTransaction`, `PaymentWebhookEvent`
- `Refund`, `RefundAttempt`
- `FarmerBankAccount`, `FarmerEarning`, `FarmerSettlement`, `SettlementLineItem`, `PayoutAttempt`, `FinancialAdjustment`
- `AuditLog`

**Strict Non-Negotiables:**
- All monetary figures are persisted and aggregated as integer **paise** (`BigInt`), formatted cleanly into **INR (`₹`)** on presentation and CSV exports.
- Every date filter (`current_month`, `7d`, `30d`, `90d`, `12m`, `custom`) resolves explicitly in **`Asia/Kolkata`** (`+05:30`) using `AT TIME ZONE 'Asia/Kolkata'` in SQL trend bucketing.
- Platform commission & statutory taxes (`PLATFORM_FEE_BPS = 0`) explicitly display `feePolicyStatus: PENDING_OWNER_APPROVAL` — never inventing commercial percentages or silent zero-revenue claims.
- Read-only cross-ledger consistency checks report `MATCH` or `DISCREPANCY_DETECTED` and link directly to Admin action queues without auto-mutating financial records.

---

## 2. Authoritative KPI & Accounting Definitions (Single Source of Truth)

| Domain | Metric | Authoritative Data Source | Explicit Exclusion / Double-Count Guard |
| :--- | :--- | :--- | :--- |
| **Buyer Payments** | `totalInitiatedPaise` | `SUM(Payment.expectedAmountPaise)` | Excludes `PaymentAttempt` rows so retries never inflate initiated volume. |
| | `totalCapturedPaise` | `SUM(Payment.capturedAmountPaise)` where `paymentStatus IN ('CAPTURED','PARTIALLY_REFUNDED','REFUNDED')` | Strictly excludes `PENDING`, `CREATED`, `AUTHORIZED`, and `FAILED` payments. |
| | `totalFailedPaise` | `SUM(Payment.expectedAmountPaise)` where `paymentStatus = 'FAILED'` | Kept separate from captured revenue. |
| | `totalAuthorizedUncapturedPaise` | `SUM(Payment.expectedAmountPaise)` where `paymentStatus = 'AUTHORIZED'` | Distinct from captured funds until gateway capture is verified. |
| | `paymentSuccessRatePercent` | `(CAPTURED + PARTIALLY_REFUNDED + REFUNDED) / totalPaymentRecords * 100` | Computed from authoritative `Payment` records in period. |
| **Refunds** | `processedPaise` | `SUM(Refund.amountPaise)` where `refundStatus = 'PROCESSED'` | Excludes rejected, cancelled, and failed refunds. |
| | `pendingRefundLiabilityPaise` | `SUM(Refund.amountPaise)` where `refundStatus IN ('CREATED','PENDING_APPROVAL','APPROVED','PROCESSING')` | Tracks active in-flight refund commitments separately from settled refunds. |
| | `remainingRefundableBalancePaise` | Authoritative `Payment` captured pool minus refunded and in-flight reserved amounts | Floor-bounded at `0` paise; computed from `Payment` + in-flight `Refund` sums without join inflation. |
| **Farmer Earnings** | `totalGrossPaise`, `totalDeductionsPaise`, `totalNetPaise` | `FarmerEarning` grouped by `eligibilityStatus` | Kept completely distinct from buyer payment GMV. |
| | `eligiblePaise`, `blockedDisputePaise`, `blockedRefundPaise`, `reservedInSettlementPaise`, `settledPaise` | `SUM(FarmerEarning.netPayablePaise)` per `EarningEligibilityStatus` | Reflects lifecycle state transitions accurately. |
| **Settlements & Payouts** | `totalActuallyPaidToFarmersPaise` | `SUM(FarmerSettlement.netAmountPaise)` where `settlementStatus = 'COMPLETED'` | Never counts `PENDING`, `APPROVED`, `PROCESSING`, `ON_HOLD`, `REJECTED`, or `FAILED` settlements as paid. |
| | `outstandingEligibleSettlementPaise` | `SUM(FarmerEarning.netPayablePaise)` where `eligibilityStatus = 'ELIGIBLE'` | Measures current payable backlog awaiting settlement batching. |
| **Platform Revenue** | `platformFeesRecordedPaise` | Completed `SettlementLineItem` `PLATFORM_FEE` signed magnitudes (fallback to non-reversed `FarmerEarning.platformFeePaise`) | Displays `feePolicyStatus` + `platformFeeBps`; never conflates buyer collection or farmer proceeds as platform revenue. |
| | `netFinancialAdjustmentsPaise` | Credit minus debit `FinancialAdjustment` records | Reported separately alongside refund outflows. |

---

## 3. Read-Only Cross-Module Consistency Checks

`GET /api/v1/admin/finance/exceptions` runs 4 deterministic read-only integrity queries:

1. `PAYMENT_CAPTURE_LEDGER_CHECK`: Compares settled `Payment.capturedAmountPaise` vs `SUM(PaymentTransaction)` for `PAYMENT_CAPTURED`.
2. `REFUND_TOTALS_SYNC_CHECK`: Compares `Payment.refundedAmountPaise` vs `SUM(Refund.amountPaise)` where `refundStatus = 'PROCESSED'`.
3. `SETTLEMENT_LINE_ITEM_CHECK`: Compares `FarmerSettlement.netAmountPaise` vs `SUM(SettlementLineItem.signedAmountPaise)`.
4. `PAYOUT_COMPLETED_LEDGER_CHECK`: Compares `COMPLETED` `FarmerSettlement.netAmountPaise` vs `SUM(PaymentTransaction)` for `SETTLEMENT_COMPLETED`.

All checks operate in read-only mode: any inequality emits `DISCREPANCY_DETECTED` with `affectedReferences` and direct links to `/dashboard/admin/reconciliation`, `/dashboard/admin/refunds`, or `/dashboard/admin/settlements`.

---

## 4. Security, Privacy & CSV Export Controls

- Every endpoint under `/api/v1/admin/finance/*` requires valid JWT authentication and `UserRole.ADMIN` RBAC enforcement (`401` / `403` otherwise).
- All bank account identifiers returned in tables or CSV reports are strictly masked (`XXXXXX<last4>`). Raw bank account numbers, KYC documents, gateway secrets, and webhook signatures are never exposed.
- CSV exports (`payments`, `refunds`, `earnings`, `settlements`, `platform_fees`, `exceptions`):
  - Bound to `1..1000` rows (UI defaults to `500`), respecting date range & status filters.
  - Sanitize every cell with `escapeCsvCell` to neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`).
  - Record an immutable `AuditLog` event (`FINANCE_CSV_REPORT_EXPORTED`) with actor ID, report type, IST date range, status filter, and row count.
