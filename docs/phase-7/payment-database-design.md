# MilletConnect — Phase 7 Database Design & Migration Strategy

**Database Engine:** PostgreSQL 16 (`Asia/Kolkata`)  
**ORM Target:** Prisma CLI `6.19.3` & `@prisma/client 6.19.3`  
**Monetary Convention:** Integer Paise (`BigInt`) + explicit `String currency @default("INR")`

---

## 1. Design Evaluation of Core Financial Entities

### Separating Obligation (`Payment`) from Execution (`PaymentAttempt`)
- **`Payment`** represents the commercial payment obligation for a `PurchaseOrder` (or tranche, e.g., `PAY-2026-XXXXXX`), tracking `expectedAmountPaise`, `capturedAmountPaise`, `refundedAmountPaise`, and lifecycle status (`CREATED`..`REFUNDED`).
- **`PaymentAttempt`** represents each checkout initiation against a `Payment` (`attemptNumber = 1, 2, ...`), holding the per-attempt `gatewayOrderId`, `gatewayPaymentId`, `attemptStatus`, and gateway failure codes.
- **Why separated:** A buyer closing the checkout modal or suffering a UPI timeout creates a failed/aborted `PaymentAttempt` without mutating or duplicating the order obligation. Concurrent retry attempts are locked via `SELECT ... FOR UPDATE` on `Payment` so only **one** attempt can transition the `Payment` to `CAPTURED`.

### Immutable Append-Only Transaction Ledger (`PaymentTransaction`)
- Every real or authoritative state-changing money movement writes an append-only row to **`PaymentTransaction`** with `transactionType` (`PAYMENT_AUTHORIZED`, `PAYMENT_CAPTURED`, `PAYMENT_FAILED`, `REFUND_INITIATED`, `REFUND_PROCESSED`, `REFUND_FAILED`, `SETTLEMENT_INITIATED`, `SETTLEMENT_COMPLETED`, `SETTLEMENT_FAILED`, `ADJUSTMENT`), signed/unsigned `amountPaise`, `balanceAfterPaise`, `gatewayRef`, and `actorId` (`NULL` for signed webhook events).
- Records are never updated or deleted (`onDelete: Restrict` across parent financial references).

### Refund & RefundAttempt Evaluation
- **`Refund`** tracks full/partial refund authorization (`refundNumber`, `amountPaise`, `reason`, `refundStatus`, `requestedById`, `approvedById`).
- **`RefundAttempt`** is **included as a small companion table** (1:N from `Refund`) rather than overloading `Refund` columns because gateway refund API calls can time out (`504`) or fail transiently and require safe idempotent retry tracking (`gatewayRefundId`, `attemptNumber`, `attemptStatus`, `failureReason`).

### Farmer Settlement, Line Items & Beneficiary Prerequisites
- **`FarmerBankAccount`** (suggested KYC-backed companion table referencing existing `KycDocument` / `BANK_CANCELLED_CHEQUE`) holds masked last-4 account digits, verified IFSC, account-holder name, verification status, and tokenized payout beneficiary ID. **Never stores raw unencrypted bank account credentials if tokenized, or encrypts via Phase 2 AES-256-GCM (`fileSecurity.ts`) where local retention is approved.**
- **`FarmerSettlement`** records the obligation to pay the verified `FarmerProfile` (`grossAmountPaise`, `platformFeePaise`, `taxDeductionPaise`, `otherDeductionsPaise`, `netAmountPaise`). Never equated with buyer capture.
- **`SettlementLineItem`** decomposes every rupee of `FarmerSettlement` into itemized audit rows (`GROSS_ORDER_PROCEEDS`, `PLATFORM_FEE`, `FEE_GST`, `TDS_194O`, `REFUND_DEDUCTION`, `RETURN_DEDUCTION`, `ADMIN_ADJUSTMENT`), ensuring `SUM(signed line items) == netAmountPaise`.
- **`FinancialAdjustment`** records manual Admin corrections (e.g., dispute partial resolution, shipping/damage offset) with `reason`, `amountPaise`, `direction` (`CREDIT`/`DEBIT`), `requestedById`, and `approvedById`.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    PurchaseOrder ||--o| OrderPaymentRecord : "1:1 legacy summary"
    PurchaseOrder ||--o{ Payment : "has payment obligations"
    BuyerProfile ||--o{ Payment : "pays"
    Payment ||--o{ PaymentAttempt : "has retry attempts"
    Payment ||--o{ PaymentTransaction : "records ledger events"
    Payment ||--o{ Refund : "has full/partial refunds"
    Payment ||--o{ FarmerSettlement : "funds settlement"
    Refund ||--o{ RefundAttempt : "tracks gateway retries"
    Refund ||--o{ PaymentTransaction : "records refund entries"
    PaymentWebhookEvent ||--o{ PaymentTransaction : "evidences webhook event"
    FarmerProfile ||--o{ FarmerBankAccount : "owns payout bank accounts"
    FarmerProfile ||--o{ FarmerSettlement : "receives settlements"
    PurchaseOrder ||--o{ FarmerSettlement : "settles order"
    FarmerBankAccount ||--o{ FarmerSettlement : "receives transfer"
    FarmerSettlement ||--o{ SettlementLineItem : "itemizes calculation"
    FarmerSettlement ||--o{ PaymentTransaction : "records payout entries"
    PurchaseOrder ||--o{ FinancialAdjustment : "receives adjustments"
    FarmerSettlement ||--o{ FinancialAdjustment : "links adjustments"
    User ||--o{ AuditLog : "audits actions"
```

---

## 3. Proposed Enums

| Enum Name | Values |
| :--- | :--- |
| `PaymentGatewayProvider` | `RAZORPAY`, `MANUAL_OFFLINE` |
| `PaymentStatus` | `CREATED`, `PENDING`, `AUTHORIZED`, `CAPTURED`, `FAILED`, `CANCELLED`, `EXPIRED`, `PARTIALLY_REFUNDED`, `REFUNDED` |
| `PaymentAttemptStatus` | `INITIATED`, `PENDING_GATEWAY`, `AUTHORIZED`, `CAPTURED`, `FAILED`, `EXPIRED`, `ABANDONED` |
| `PaymentTransactionType` | `PAYMENT_AUTHORIZED`, `PAYMENT_CAPTURED`, `PAYMENT_FAILED`, `REFUND_INITIATED`, `REFUND_PROCESSED`, `REFUND_FAILED`, `SETTLEMENT_INITIATED`, `SETTLEMENT_COMPLETED`, `SETTLEMENT_FAILED`, `ADJUSTMENT` |
| `WebhookProcessingStatus` | `RECEIVED`, `PROCESSED`, `IGNORED_DUPLICATE`, `FAILED_VERIFICATION`, `FAILED_PROCESSING` |
| `RefundStatus` | `CREATED`, `PENDING_APPROVAL`, `APPROVED`, `PROCESSING`, `PROCESSED`, `REJECTED`, `FAILED`, `CANCELLED` |
| `RefundAttemptStatus` | `INITIATED`, `PROCESSING`, `PROCESSED`, `FAILED` |
| `SettlementStatus` | `PENDING`, `APPROVED`, `ON_HOLD`, `PROCESSING`, `COMPLETED`, `REJECTED`, `FAILED`, `CANCELLED` |
| `SettlementLineItemType` | `GROSS_ORDER_PROCEEDS`, `PLATFORM_FEE`, `FEE_GST`, `TDS_WITHHOLDING`, `REFUND_OFFSET`, `RETURN_DEDUCTION`, `DISPUTE_HOLD_RELEASE`, `ADMIN_ADJUSTMENT` |
| `AdjustmentTargetType` | `PURCHASE_ORDER`, `PAYMENT`, `FARMER_SETTLEMENT` |
| `AdjustmentDirection` | `CREDIT`, `DEBIT` |

---

## 4. Proposed Model Specifications

### 4.1 `Payment` (`"Payment"`)
- **Primary Key:** `id` (`UUID` `@id @default(uuid())`)
- **Fields:**
  - `paymentNumber` (`String @unique`, e.g., `PAY-2026-XXXXXX`)
  - `purchaseOrderId` (`String`, FK -> `"PurchaseOrder"."id"`, `onDelete: Restrict`)
  - `buyerProfileId` (`String`, FK -> `"BuyerProfile"."id"`, `onDelete: Restrict`)
  - `expectedAmountPaise` (`BigInt`) — authoritative order/tranche payable in paise
  - `capturedAmountPaise` (`BigInt @default(0)`) — cumulative captured paise
  - `refundedAmountPaise` (`BigInt @default(0)`) — cumulative `PROCESSED` refund paise
  - `currency` (`String @default("INR")`)
  - `paymentStatus` (`PaymentStatus @default(CREATED)`)
  - `paymentMethod` (`String?`) — masked descriptor only (`upi`, `netbanking`, `card_last4`, never PAN/CVV)
  - `gatewayProvider` (`PaymentGatewayProvider @default(RAZORPAY)`)
  - `activeGatewayOrderId` (`String? @unique`)
  - `capturedGatewayPaymentId` (`String? @unique`)
  - `idempotencyKey` (`String @unique`)
  - `expiresAt` (`DateTime?`)
  - `paidAt` (`DateTime?`)
  - `createdById` (`String`, FK -> `"User"."id"`, `onDelete: Restrict`)
  - `createdAt`, `updatedAt` (`DateTime`)
- **Check Constraints (PostgreSQL):**
  - `CHECK ("expectedAmountPaise" > 0)`
  - `CHECK ("capturedAmountPaise" >= 0 AND "capturedAmountPaise" <= "expectedAmountPaise")`
  - `CHECK ("refundedAmountPaise" >= 0 AND "refundedAmountPaise" <= "capturedAmountPaise")`
  - `CHECK ("currency" = 'INR')`
- **Indexes:** `[purchaseOrderId, paymentStatus]`, `[buyerProfileId, createdAt]`, `[paymentStatus, expiresAt]`.
- **Cardinality:** `PurchaseOrder` `1:N` `Payment` (guarded in service logic when single-payment mode is configured).

### 4.2 `PaymentAttempt` (`"PaymentAttempt"`)
- **Primary Key:** `id` (`UUID`)
- **Fields:** `paymentId` (FK `Restrict`), `attemptNumber` (`Int`), `gatewayProvider` (`PaymentGatewayProvider`), `gatewayOrderId` (`String @unique`), `gatewayPaymentId` (`String? @unique`), `attemptStatus` (`PaymentAttemptStatus @default(INITIATED)`), `amountPaise` (`BigInt`), `currency` (`String @default("INR")`), `idempotencyKey` (`String @unique`), `failureCode` (`String?`), `failureReason` (`String?`), `initiatedAt`, `completedAt` (`DateTime?`), `createdAt`.
- **Unique Constraints:** `@@unique([paymentId, attemptNumber])`.
- **Check Constraints:** `CHECK ("attemptNumber" > 0)`, `CHECK ("amountPaise" > 0)`.
- **Indexes:** `[paymentId, createdAt]`, `[attemptStatus, initiatedAt]`.

### 4.3 `PaymentWebhookEvent` (`"PaymentWebhookEvent"`)
- **Primary Key:** `id` (`UUID`)
- **Fields:** `gatewayProvider` (`PaymentGatewayProvider`), `gatewayEventId` (`String`), `eventType` (`String`), `payloadHash` (`String` SHA-256 hex), `sanitizedSummary` (`Json?` — strictly free of PAN/CVV/bank secrets), `signatureVerified` (`Boolean @default(false)`), `processingStatus` (`WebhookProcessingStatus @default(RECEIVED)`), `relatedPaymentId` (`String?`), `relatedRefundId` (`String?`), `retryCount` (`Int @default(0)`), `receivedAt` (`DateTime @default(now())`), `processedAt` (`DateTime?`), `failureReason` (`String?`).
- **Unique Constraints:** `@@unique([gatewayProvider, gatewayEventId])` (prevents duplicate delivery ingestion atomically).
- **Indexes:** `[processingStatus, receivedAt]`, `[eventType, receivedAt]`.

### 4.4 `PaymentTransaction` (`"PaymentTransaction"`) — Immutable Ledger
- **Primary Key:** `id` (`UUID`)
- **Fields:** `transactionNumber` (`String @unique`), `transactionType` (`PaymentTransactionType`), `paymentId` (`String?`, FK `Restrict`), `paymentAttemptId` (`String?`, FK `Restrict`), `orderPaymentRecordId` (`String?`, FK `Restrict`), `refundId` (`String?`, FK `Restrict`), `settlementId` (`String?`, FK `Restrict`), `webhookEventId` (`String?`, FK `Restrict`), `amountPaise` (`BigInt`), `currency` (`String @default("INR")`), `gatewayRef` (`String?`), `actorId` (`String?`, FK `SetNull`), `remarks` (`String?`), `createdAt` (`DateTime @default(now())`).
- **Check Constraints:** `CHECK ("amountPaise" > 0)`, `CHECK ("currency" = 'INR')`.
- **Indexes:** `[paymentId, createdAt]`, `[refundId, createdAt]`, `[settlementId, createdAt]`, `[transactionType, createdAt]`.

### 4.5 `Refund` (`"Refund"`) & `RefundAttempt` (`"RefundAttempt"`)
- **`Refund` Fields:** `id` (`UUID`), `refundNumber` (`String @unique`), `paymentId` (FK `Restrict`), `purchaseOrderId` (FK `Restrict`), `orderDisputeId` (`String?`, FK `SetNull`), `shipmentId` (`String?`, FK `SetNull`), `amountPaise` (`BigInt`), `currency` (`String @default("INR")`), `reason` (`String`), `refundStatus` (`RefundStatus @default(CREATED)`), `gatewayRefundId` (`String? @unique`), `idempotencyKey` (`String @unique`), `requestedById` (FK -> `User`, `Restrict`), `approvedById` (`String?`, FK -> `User`, `Restrict`), `approvedAt`, `rejectedReason`, `requestedAt` (`DateTime @default(now())`), `processedAt` (`DateTime?`), `failureReason` (`String?`), `updatedAt`.
- **Check Constraints:** `CHECK ("amountPaise" > 0)`, `CHECK ("currency" = 'INR')`.
- **Indexes:** `[paymentId, refundStatus]`, `[purchaseOrderId, refundStatus]`, `[refundStatus, requestedAt]`.
- **`RefundAttempt` Fields:** `id`, `refundId` (FK `Restrict`), `attemptNumber`, `attemptStatus` (`RefundAttemptStatus`), `gatewayRefundId` (`String?`), `failureCode`, `failureReason`, `attemptedAt`, `completedAt` (`@@unique([refundId, attemptNumber])`, `CHECK ("attemptNumber" > 0)`).

### 4.6 `FarmerBankAccount` (`"FarmerBankAccount"`) — Settlement Prerequisite
- **Fields:** `id`, `farmerProfileId` (FK -> `FarmerProfile`, `Restrict`), `accountHolderName`, `bankName`, `ifscCode` (`String`, uppercase regex), `accountNumberEncrypted` (`String`), `accountNumberLast4` (`String`), `verificationStatus` (`VerificationStatus @default(PENDING)`), `cancelledChequeDocId` (`String?`, FK -> `KycDocument`, `SetNull`), `payoutBeneficiaryId` (`String? @unique`), `isDefault` (`Boolean @default(false)`), `verifiedById` (`String?`), `verifiedAt`, `createdAt`, `updatedAt`.
- **Indexes:** `[farmerProfileId, verificationStatus]`.

### 4.7 `FarmerSettlement` (`"FarmerSettlement"`) & `SettlementLineItem` (`"SettlementLineItem"`)
- **`FarmerSettlement` Fields:** `id` (`UUID`), `settlementNumber` (`String @unique`), `farmerProfileId` (FK `Restrict`), `purchaseOrderId` (FK `Restrict`), `paymentId` (FK `Restrict`), `bankAccountId` (`String?`, FK -> `FarmerBankAccount`, `Restrict`), `grossAmountPaise` (`BigInt`), `platformFeePaise` (`BigInt @default(0)`), `deductionsPaise` (`BigInt @default(0)`), `netAmountPaise` (`BigInt`), `currency` (`String @default("INR")`), `settlementStatus` (`SettlementStatus @default(PENDING)`), `holdReason` (`String?`), `payoutProvider` (`String?`), `payoutReference` (`String? @unique`), `idempotencyKey` (`String @unique`), `approvedById` (`String?`, FK `Restrict`), `approvedAt`, `initiatedAt`, `completedAt`, `failureReason`, `createdAt`, `updatedAt`.
- **Check Constraints:**
  - `CHECK ("grossAmountPaise" > 0)`
  - `CHECK ("platformFeePaise" >= 0)`
  - `CHECK ("deductionsPaise" >= 0)`
  - `CHECK ("netAmountPaise" >= 0)`
  - `CHECK ("grossAmountPaise" - "platformFeePaise" - "deductionsPaise" = "netAmountPaise")`
  - `CHECK ("currency" = 'INR')`
- **Indexes:** `[farmerProfileId, settlementStatus]`, `[purchaseOrderId, settlementStatus]`, `[settlementStatus, createdAt]`.
- **`SettlementLineItem` Fields:** `id`, `settlementId` (FK `Restrict`), `lineType` (`SettlementLineItemType`), `description`, `signedAmountPaise` (`BigInt`), `referenceEntityType` (`String?`), `referenceEntityId` (`String?`), `createdAt`.
- **Indexes:** `[settlementId]`.

### 4.8 `FinancialAdjustment` (`"FinancialAdjustment"`)
- **Fields:** `id`, `adjustmentNumber` (`String @unique`), `targetType` (`AdjustmentTargetType`), `purchaseOrderId` (`String?`, FK `Restrict`), `paymentId` (`String?`, FK `Restrict`), `settlementId` (`String?`, FK `Restrict`), `direction` (`AdjustmentDirection`), `amountPaise` (`BigInt`), `currency` (`String @default("INR")`), `reason` (`String`), `requestedById` (FK -> `User`, `Restrict`), `approvedById` (`String?`, FK -> `User`, `Restrict`), `approvedAt`, `createdAt`.
- **Check Constraints:** `CHECK ("amountPaise" > 0)`, `CHECK ("currency" = 'INR')`.
- **Indexes:** `[purchaseOrderId]`, `[settlementId]`, `[createdAt]`.

---

## 5. Non-Destructive Migration & Backward Compatibility Strategy

1. **Purely Additive Migration Only (Milestone 2 / Milestone 5):**
   - No `DROP TABLE`, no `DROP COLUMN`, no `RENAME COLUMN`, no `TRUNCATE`, and no destructive status backfill on existing `OrderPaymentRecord` or `PurchaseOrder` rows.
   - All existing `OrderPaymentRecord` rows (`NOT_INITIATED` or completed Phase 5/6 records) remain valid and readable without downtime.
   - New foreign keys referencing `PurchaseOrder`, `BuyerProfile`, `FarmerProfile`, `OrderPaymentRecord`, `User` use additive tables with optional back-relations on existing Prisma models and `onDelete: Restrict` on financial tables so parent profiles or orders with financial history cannot be accidentally cascade-deleted.
2. **Staged Deployment Order:**
   - Step 1: Deploy additive PostgreSQL migration (`npx prisma migrate deploy` from `backend/`).
   - Step 2: Deploy new backend API routes disabled behind feature flags (`PAYMENTS_ENABLED`, `PAYOUTS_ENABLED`) until gateway credentials & webhook secrets are verified.
   - Step 3: Enable payment collection, then refund workflow, then farmer settlements once fee/TDS rules are ratified.
3. **Rollback Plan (Pre-Traffic vs Post-Traffic):**
   - If a deployment issue occurs **before** live payment traffic: disable `PAYMENTS_ENABLED` at runtime and leave additive tables unused (application code Phase 1–6 remains 100% functional). Never run `prisma migrate reset` in shared/production environments.
   - If a regression occurs **after** live transactions exist: disable gateway/payout write routes immediately while keeping read/reconciliation queries intact, fix forward via additive correction migration rather than dropping financial ledgers.
