-- Phase 7, Milestone 4: Refund Management, Approval Workflow & Razorpay Refund Integration
-- Purely additive migration preserving all Phase 1-6 and Phase 7 M2/M3 financial records.

-- 1. Extend NotificationType enum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REFUND_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REFUND_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REFUND_REJECTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REFUND_PROCESSING';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REFUND_PROCESSED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REFUND_FAILED';

-- 2. Create Refund enums
CREATE TYPE "RefundStatus" AS ENUM (
  'CREATED',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'CANCELLED'
);

CREATE TYPE "RefundAttemptStatus" AS ENUM (
  'INITIATED',
  'PROCESSING',
  'PROCESSED',
  'FAILED'
);

-- 3. Create Refund table
CREATE TABLE "Refund" (
  "id" TEXT NOT NULL,
  "refundNumber" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "orderDisputeId" TEXT,
  "amountPaise" BIGINT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "reason" TEXT NOT NULL,
  "internalAdminNotes" TEXT,
  "buyerMessage" TEXT,
  "refundStatus" "RefundStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "gatewayRefundId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "rejectedById" TEXT,
  "rejectedReason" TEXT,
  "failureCode" TEXT,
  "failureReason" TEXT,
  "reconciliationAttempts" INTEGER NOT NULL DEFAULT 0,
  "lastReconciledAt" TIMESTAMP(3),
  "lastReconciliationResult" TEXT,
  "lastReconciliationError" TEXT,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "approvedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "processedAt" TIMESTAMP(3),
  "rejectedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "Refund_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Refund_amountPaise_positive" CHECK ("amountPaise" > 0),
  CONSTRAINT "Refund_currency_inr_only" CHECK ("currency" = 'INR'),
  CONSTRAINT "Refund_reconciliationAttempts_nonneg" CHECK ("reconciliationAttempts" >= 0)
);

-- 4. Create RefundAttempt table
CREATE TABLE "RefundAttempt" (
  "id" TEXT NOT NULL,
  "refundId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "gatewayProvider" "PaymentGatewayProvider" NOT NULL DEFAULT 'RAZORPAY',
  "gatewayRequestRef" TEXT NOT NULL,
  "gatewayRefundId" TEXT,
  "attemptStatus" "RefundAttemptStatus" NOT NULL DEFAULT 'INITIATED',
  "retryCount" INTEGER NOT NULL DEFAULT 0,
  "errorCategory" TEXT,
  "failureCode" TEXT,
  "failureReason" TEXT,
  "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),

  CONSTRAINT "RefundAttempt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RefundAttempt_attemptNumber_positive" CHECK ("attemptNumber" > 0),
  CONSTRAINT "RefundAttempt_retryCount_nonneg" CHECK ("retryCount" >= 0)
);

-- 5. Additive columns on PaymentTransaction & PaymentWebhookEvent
ALTER TABLE "PaymentTransaction"
  ADD COLUMN "refundId" TEXT;

ALTER TABLE "PaymentWebhookEvent"
  ADD COLUMN "gatewayRefundId" TEXT,
  ADD COLUMN "refundId" TEXT;

-- 6. Unique constraints & indexes
CREATE UNIQUE INDEX "Refund_refundNumber_key" ON "Refund"("refundNumber");
CREATE UNIQUE INDEX "Refund_gatewayRefundId_key" ON "Refund"("gatewayRefundId");
CREATE UNIQUE INDEX "Refund_idempotencyKey_key" ON "Refund"("idempotencyKey");
CREATE INDEX "Refund_paymentId_refundStatus_idx" ON "Refund"("paymentId", "refundStatus");
CREATE INDEX "Refund_purchaseOrderId_refundStatus_idx" ON "Refund"("purchaseOrderId", "refundStatus");
CREATE INDEX "Refund_refundStatus_requestedAt_idx" ON "Refund"("refundStatus", "requestedAt");
CREATE INDEX "Refund_requestedById_requestedAt_idx" ON "Refund"("requestedById", "requestedAt");
CREATE INDEX "Refund_orderDisputeId_idx" ON "Refund"("orderDisputeId");

CREATE UNIQUE INDEX "RefundAttempt_gatewayRequestRef_key" ON "RefundAttempt"("gatewayRequestRef");
CREATE UNIQUE INDEX "RefundAttempt_refundId_attemptNumber_key" ON "RefundAttempt"("refundId", "attemptNumber");
CREATE INDEX "RefundAttempt_refundId_attemptNumber_idx" ON "RefundAttempt"("refundId", "attemptNumber");
CREATE INDEX "RefundAttempt_attemptStatus_attemptedAt_idx" ON "RefundAttempt"("attemptStatus", "attemptedAt");

CREATE INDEX "PaymentTransaction_refundId_createdAt_idx" ON "PaymentTransaction"("refundId", "createdAt");
CREATE UNIQUE INDEX "PaymentTransaction_unique_refund_processed" ON "PaymentTransaction"("refundId") WHERE ("transactionType" = 'REFUND_PROCESSED' AND "refundId" IS NOT NULL);

CREATE INDEX "PaymentWebhookEvent_gatewayRefundId_idx" ON "PaymentWebhookEvent"("gatewayRefundId");
CREATE INDEX "PaymentWebhookEvent_refundId_idx" ON "PaymentWebhookEvent"("refundId");

-- 7. Foreign keys (ON DELETE RESTRICT on financial parent relations)
ALTER TABLE "Refund"
  ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Refund_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Refund_orderDisputeId_fkey" FOREIGN KEY ("orderDisputeId") REFERENCES "OrderDispute"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Refund_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Refund_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Refund_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RefundAttempt"
  ADD CONSTRAINT "RefundAttempt_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentTransaction"
  ADD CONSTRAINT "PaymentTransaction_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentWebhookEvent"
  ADD CONSTRAINT "PaymentWebhookEvent_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
