-- Phase 7, Milestone 5: Farmer Bank Accounts, Earnings Ledger, Settlements & Payouts
-- Purely additive migration preserving all Phase 1-6 and Phase 7 M2-M4 financial records.

-- 1. Extend NotificationType enum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EARNING_ELIGIBLE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SETTLEMENT_CREATED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SETTLEMENT_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SETTLEMENT_REJECTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SETTLEMENT_ON_HOLD';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PAYOUT_PROCESSING';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PAYOUT_COMPLETED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PAYOUT_FAILED';

-- 2. Create Settlement & Earnings enums
CREATE TYPE "EarningEntryType" AS ENUM (
  'ORDER_PROCEEDS',
  'COMPENSATING_ADJUSTMENT'
);

CREATE TYPE "EarningEligibilityStatus" AS ENUM (
  'PENDING_ELIGIBILITY',
  'ELIGIBLE',
  'BLOCKED_DISPUTE',
  'BLOCKED_REFUND',
  'RESERVED_IN_SETTLEMENT',
  'SETTLED',
  'REVERSED'
);

CREATE TYPE "SettlementStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'ON_HOLD',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'REJECTED',
  'CANCELLED'
);

CREATE TYPE "SettlementLineItemType" AS ENUM (
  'GROSS_ORDER_PROCEEDS',
  'PLATFORM_FEE',
  'FEE_GST',
  'TDS_WITHHOLDING',
  'REFUND_OFFSET',
  'RETURN_DEDUCTION',
  'DISPUTE_HOLD_RELEASE',
  'ADMIN_ADJUSTMENT'
);

CREATE TYPE "PayoutAttemptStatus" AS ENUM (
  'INITIATED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'REVERSED'
);

CREATE TYPE "PayoutProvider" AS ENUM (
  'RAZORPAYX',
  'MANUAL_BANK_TRANSFER'
);

-- 3. FarmerBankAccount table (encrypted at rest; never exposes raw account numbers)
CREATE TABLE "FarmerBankAccount" (
  "id" TEXT NOT NULL,
  "farmerProfileId" TEXT NOT NULL,
  "accountHolderName" TEXT NOT NULL,
  "bankName" TEXT NOT NULL,
  "ifscCode" TEXT NOT NULL,
  "accountNumberCiphertext" TEXT NOT NULL,
  "accountNumberIv" TEXT NOT NULL,
  "accountNumberAuthTag" TEXT NOT NULL,
  "accountNumberLast4" TEXT NOT NULL,
  "accountFingerprintHash" TEXT NOT NULL,
  "consentAcceptedAt" TIMESTAMP(3) NOT NULL,
  "payoutBeneficiaryId" TEXT,
  "cancelledChequeDocId" TEXT,
  "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
  "verificationNotes" TEXT,
  "verifiedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "isDefault" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "FarmerBankAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FarmerBankAccount_ifsc_format" CHECK ("ifscCode" ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  CONSTRAINT "FarmerBankAccount_last4_format" CHECK ("accountNumberLast4" ~ '^[0-9]{4}$')
);

-- 4. FarmerSettlement table
CREATE TABLE "FarmerSettlement" (
  "id" TEXT NOT NULL,
  "settlementNumber" TEXT NOT NULL,
  "farmerProfileId" TEXT NOT NULL,
  "bankAccountId" TEXT,
  "grossAmountPaise" BIGINT NOT NULL,
  "platformFeePaise" BIGINT NOT NULL DEFAULT 0,
  "deductionsPaise" BIGINT NOT NULL DEFAULT 0,
  "netAmountPaise" BIGINT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "settlementStatus" "SettlementStatus" NOT NULL DEFAULT 'PENDING',
  "payoutProvider" "PayoutProvider" NOT NULL DEFAULT 'RAZORPAYX',
  "payoutReference" TEXT,
  "utrNumber" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "rejectedById" TEXT,
  "holdReason" TEXT,
  "rejectedReason" TEXT,
  "internalAdminNotes" TEXT,
  "failureCode" TEXT,
  "failureReason" TEXT,
  "reconciliationAttempts" INTEGER NOT NULL DEFAULT 0,
  "lastReconciledAt" TIMESTAMP(3),
  "lastReconciliationResult" TEXT,
  "lastReconciliationError" TEXT,
  "approvedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "rejectedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "FarmerSettlement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FarmerSettlement_grossAmountPaise_positive" CHECK ("grossAmountPaise" > 0),
  CONSTRAINT "FarmerSettlement_platformFeePaise_nonneg" CHECK ("platformFeePaise" >= 0),
  CONSTRAINT "FarmerSettlement_deductionsPaise_nonneg" CHECK ("deductionsPaise" >= 0),
  CONSTRAINT "FarmerSettlement_netAmountPaise_positive" CHECK ("netAmountPaise" > 0),
  CONSTRAINT "FarmerSettlement_accounting_identity" CHECK (("grossAmountPaise" - "platformFeePaise" - "deductionsPaise") = "netAmountPaise"),
  CONSTRAINT "FarmerSettlement_currency_inr_only" CHECK ("currency" = 'INR'),
  CONSTRAINT "FarmerSettlement_reconciliationAttempts_nonneg" CHECK ("reconciliationAttempts" >= 0)
);

-- 5. FarmerEarning table
CREATE TABLE "FarmerEarning" (
  "id" TEXT NOT NULL,
  "earningNumber" TEXT NOT NULL,
  "entryType" "EarningEntryType" NOT NULL DEFAULT 'ORDER_PROCEEDS',
  "farmerProfileId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "purchaseOrderItemId" TEXT,
  "paymentId" TEXT NOT NULL,
  "grossAmountPaise" BIGINT NOT NULL,
  "refundDeductionPaise" BIGINT NOT NULL DEFAULT 0,
  "platformFeePaise" BIGINT NOT NULL DEFAULT 0,
  "otherDeductionsPaise" BIGINT NOT NULL DEFAULT 0,
  "netPayablePaise" BIGINT NOT NULL,
  "feePolicyStatus" TEXT NOT NULL DEFAULT 'PENDING_OWNER_APPROVAL',
  "platformFeeBps" INTEGER NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "eligibilityStatus" "EarningEligibilityStatus" NOT NULL DEFAULT 'PENDING_ELIGIBILITY',
  "eligibilityReason" TEXT,
  "eligibleAt" TIMESTAMP(3),
  "settlementId" TEXT,
  "parentEarningId" TEXT,
  "auditReference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "FarmerEarning_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FarmerEarning_grossAmountPaise_positive" CHECK ("grossAmountPaise" > 0),
  CONSTRAINT "FarmerEarning_refundDeductionPaise_nonneg" CHECK ("refundDeductionPaise" >= 0),
  CONSTRAINT "FarmerEarning_platformFeePaise_nonneg" CHECK ("platformFeePaise" >= 0),
  CONSTRAINT "FarmerEarning_otherDeductionsPaise_nonneg" CHECK ("otherDeductionsPaise" >= 0),
  CONSTRAINT "FarmerEarning_netPayablePaise_nonneg" CHECK ("netPayablePaise" >= 0),
  CONSTRAINT "FarmerEarning_net_identity" CHECK (("grossAmountPaise" - "refundDeductionPaise" - "platformFeePaise" - "otherDeductionsPaise") = "netPayablePaise"),
  CONSTRAINT "FarmerEarning_platformFeeBps_bounds" CHECK ("platformFeeBps" >= 0 AND "platformFeeBps" <= 10000),
  CONSTRAINT "FarmerEarning_currency_inr_only" CHECK ("currency" = 'INR')
);

-- 6. SettlementLineItem table
CREATE TABLE "SettlementLineItem" (
  "id" TEXT NOT NULL,
  "settlementId" TEXT NOT NULL,
  "earningId" TEXT,
  "lineType" "SettlementLineItemType" NOT NULL,
  "description" TEXT NOT NULL,
  "signedAmountPaise" BIGINT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "SettlementLineItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SettlementLineItem_currency_inr_only" CHECK ("currency" = 'INR')
);

-- 7. PayoutAttempt table
CREATE TABLE "PayoutAttempt" (
  "id" TEXT NOT NULL,
  "settlementId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "payoutProvider" "PayoutProvider" NOT NULL DEFAULT 'RAZORPAYX',
  "gatewayRequestRef" TEXT NOT NULL,
  "payoutReference" TEXT,
  "attemptStatus" "PayoutAttemptStatus" NOT NULL DEFAULT 'INITIATED',
  "retryCount" INTEGER NOT NULL DEFAULT 0,
  "errorCategory" TEXT,
  "failureCode" TEXT,
  "failureReason" TEXT,
  "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),

  CONSTRAINT "PayoutAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PayoutAttempt_attemptNumber_positive" CHECK ("attemptNumber" > 0),
  CONSTRAINT "PayoutAttempt_retryCount_nonneg" CHECK ("retryCount" >= 0)
);

-- 8. FinancialAdjustment table
CREATE TABLE "FinancialAdjustment" (
  "id" TEXT NOT NULL,
  "adjustmentNumber" TEXT NOT NULL,
  "farmerProfileId" TEXT NOT NULL,
  "purchaseOrderId" TEXT,
  "earningId" TEXT,
  "settlementId" TEXT,
  "isCredit" BOOLEAN NOT NULL,
  "amountPaise" BIGINT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "reason" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "FinancialAdjustment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinancialAdjustment_amountPaise_positive" CHECK ("amountPaise" > 0),
  CONSTRAINT "FinancialAdjustment_currency_inr_only" CHECK ("currency" = 'INR')
);

-- 9. Additive columns on PaymentTransaction & PaymentWebhookEvent
ALTER TABLE "PaymentTransaction"
  ADD COLUMN "settlementId" TEXT;

ALTER TABLE "PaymentWebhookEvent"
  ADD COLUMN "gatewayPayoutId" TEXT,
  ADD COLUMN "settlementId" TEXT;

-- 10. Indexes & Uniqueness Constraints
CREATE UNIQUE INDEX "FarmerBankAccount_payoutBeneficiaryId_key" ON "FarmerBankAccount"("payoutBeneficiaryId");
CREATE UNIQUE INDEX "FarmerBankAccount_farmerProfileId_accountFingerprintHash_key" ON "FarmerBankAccount"("farmerProfileId", "accountFingerprintHash");
CREATE INDEX "FarmerBankAccount_farmerProfileId_verificationStatus_idx" ON "FarmerBankAccount"("farmerProfileId", "verificationStatus");
CREATE INDEX "FarmerBankAccount_farmerProfileId_isDefault_idx" ON "FarmerBankAccount"("farmerProfileId", "isDefault");

CREATE UNIQUE INDEX "FarmerSettlement_settlementNumber_key" ON "FarmerSettlement"("settlementNumber");
CREATE UNIQUE INDEX "FarmerSettlement_payoutReference_key" ON "FarmerSettlement"("payoutReference");
CREATE UNIQUE INDEX "FarmerSettlement_idempotencyKey_key" ON "FarmerSettlement"("idempotencyKey");
CREATE INDEX "FarmerSettlement_farmerProfileId_settlementStatus_idx" ON "FarmerSettlement"("farmerProfileId", "settlementStatus");
CREATE INDEX "FarmerSettlement_settlementStatus_createdAt_idx" ON "FarmerSettlement"("settlementStatus", "createdAt");
CREATE INDEX "FarmerSettlement_bankAccountId_idx" ON "FarmerSettlement"("bankAccountId");

CREATE UNIQUE INDEX "FarmerEarning_earningNumber_key" ON "FarmerEarning"("earningNumber");
CREATE UNIQUE INDEX "FarmerEarning_unique_item_order_proceeds" ON "FarmerEarning"("purchaseOrderItemId") WHERE ("entryType" = 'ORDER_PROCEEDS' AND "purchaseOrderItemId" IS NOT NULL);
CREATE UNIQUE INDEX "FarmerEarning_unique_order_level_proceeds" ON "FarmerEarning"("purchaseOrderId") WHERE ("entryType" = 'ORDER_PROCEEDS' AND "purchaseOrderItemId" IS NULL);
CREATE INDEX "FarmerEarning_farmerProfileId_eligibilityStatus_idx" ON "FarmerEarning"("farmerProfileId", "eligibilityStatus");
CREATE INDEX "FarmerEarning_purchaseOrderId_idx" ON "FarmerEarning"("purchaseOrderId");
CREATE INDEX "FarmerEarning_paymentId_idx" ON "FarmerEarning"("paymentId");
CREATE INDEX "FarmerEarning_settlementId_idx" ON "FarmerEarning"("settlementId");
CREATE INDEX "FarmerEarning_createdAt_idx" ON "FarmerEarning"("createdAt");

CREATE INDEX "SettlementLineItem_settlementId_idx" ON "SettlementLineItem"("settlementId");
CREATE INDEX "SettlementLineItem_earningId_idx" ON "SettlementLineItem"("earningId");

CREATE UNIQUE INDEX "PayoutAttempt_gatewayRequestRef_key" ON "PayoutAttempt"("gatewayRequestRef");
CREATE UNIQUE INDEX "PayoutAttempt_settlementId_attemptNumber_key" ON "PayoutAttempt"("settlementId", "attemptNumber");
CREATE INDEX "PayoutAttempt_settlementId_attemptNumber_idx" ON "PayoutAttempt"("settlementId", "attemptNumber");
CREATE INDEX "PayoutAttempt_attemptStatus_attemptedAt_idx" ON "PayoutAttempt"("attemptStatus", "attemptedAt");

CREATE UNIQUE INDEX "FinancialAdjustment_adjustmentNumber_key" ON "FinancialAdjustment"("adjustmentNumber");
CREATE INDEX "FinancialAdjustment_farmerProfileId_createdAt_idx" ON "FinancialAdjustment"("farmerProfileId", "createdAt");
CREATE INDEX "FinancialAdjustment_purchaseOrderId_idx" ON "FinancialAdjustment"("purchaseOrderId");
CREATE INDEX "FinancialAdjustment_settlementId_idx" ON "FinancialAdjustment"("settlementId");

CREATE INDEX "PaymentTransaction_settlementId_createdAt_idx" ON "PaymentTransaction"("settlementId", "createdAt");
CREATE UNIQUE INDEX "PaymentTransaction_unique_settlement_completed" ON "PaymentTransaction"("settlementId") WHERE ("transactionType" = 'SETTLEMENT_COMPLETED' AND "settlementId" IS NOT NULL);

CREATE INDEX "PaymentWebhookEvent_gatewayPayoutId_idx" ON "PaymentWebhookEvent"("gatewayPayoutId");
CREATE INDEX "PaymentWebhookEvent_settlementId_idx" ON "PaymentWebhookEvent"("settlementId");

-- 11. Foreign Keys (ON DELETE RESTRICT on financial parent relations)
ALTER TABLE "FarmerBankAccount"
  ADD CONSTRAINT "FarmerBankAccount_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerBankAccount_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FarmerSettlement"
  ADD CONSTRAINT "FarmerSettlement_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerSettlement_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "FarmerBankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerSettlement_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerSettlement_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerSettlement_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FarmerEarning"
  ADD CONSTRAINT "FarmerEarning_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerEarning_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerEarning_purchaseOrderItemId_fkey" FOREIGN KEY ("purchaseOrderItemId") REFERENCES "PurchaseOrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerEarning_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerEarning_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FarmerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FarmerEarning_parentEarningId_fkey" FOREIGN KEY ("parentEarningId") REFERENCES "FarmerEarning"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "SettlementLineItem"
  ADD CONSTRAINT "SettlementLineItem_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FarmerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SettlementLineItem_earningId_fkey" FOREIGN KEY ("earningId") REFERENCES "FarmerEarning"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PayoutAttempt"
  ADD CONSTRAINT "PayoutAttempt_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FarmerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinancialAdjustment"
  ADD CONSTRAINT "FinancialAdjustment_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinancialAdjustment_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinancialAdjustment_earningId_fkey" FOREIGN KEY ("earningId") REFERENCES "FarmerEarning"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinancialAdjustment_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FarmerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinancialAdjustment_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinancialAdjustment_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentTransaction"
  ADD CONSTRAINT "PaymentTransaction_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FarmerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentWebhookEvent"
  ADD CONSTRAINT "PaymentWebhookEvent_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "FarmerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
