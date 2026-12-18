-- Phase 7 Milestone 2: Minimal Additive Razorpay Payment Schema
-- Preserves all existing Phase 1-6 tables, PurchaseOrder totals, and OrderPaymentRecord rows.

-- CreateEnum
CREATE TYPE "PaymentGatewayProvider" AS ENUM ('RAZORPAY', 'MANUAL_OFFLINE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'EXPIRED', 'PARTIALLY_REFUNDED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('INITIATED', 'PENDING_GATEWAY', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'EXPIRED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "PaymentTransactionType" AS ENUM ('PAYMENT_AUTHORIZED', 'PAYMENT_CAPTURED', 'PAYMENT_FAILED', 'REFUND_INITIATED', 'REFUND_PROCESSED', 'REFUND_FAILED', 'SETTLEMENT_INITIATED', 'SETTLEMENT_COMPLETED', 'SETTLEMENT_FAILED', 'ADJUSTMENT');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT_INITIATED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT_VERIFICATION_PENDING';
ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT_CAPTURED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT_FAILED';

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "paymentNumber" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "expectedAmountPaise" BIGINT NOT NULL,
    "capturedAmountPaise" BIGINT NOT NULL DEFAULT 0,
    "refundedAmountPaise" BIGINT NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "paymentMethod" TEXT,
    "gatewayProvider" "PaymentGatewayProvider" NOT NULL DEFAULT 'RAZORPAY',
    "activeGatewayOrderId" TEXT,
    "capturedGatewayPaymentId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "gatewayProvider" "PaymentGatewayProvider" NOT NULL DEFAULT 'RAZORPAY',
    "gatewayOrderId" TEXT NOT NULL,
    "gatewayPaymentId" TEXT,
    "attemptStatus" "PaymentAttemptStatus" NOT NULL DEFAULT 'INITIATED',
    "amountPaise" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "idempotencyKey" TEXT NOT NULL,
    "failureCode" TEXT,
    "failureReason" TEXT,
    "initiatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" TEXT NOT NULL,
    "transactionNumber" TEXT NOT NULL,
    "transactionType" "PaymentTransactionType" NOT NULL,
    "paymentId" TEXT,
    "paymentAttemptId" TEXT,
    "orderPaymentRecordId" TEXT,
    "amountPaise" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "gatewayRef" TEXT,
    "actorId" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_paymentNumber_key" ON "Payment"("paymentNumber");
CREATE UNIQUE INDEX "Payment_activeGatewayOrderId_key" ON "Payment"("activeGatewayOrderId");
CREATE UNIQUE INDEX "Payment_capturedGatewayPaymentId_key" ON "Payment"("capturedGatewayPaymentId");
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");
CREATE INDEX "Payment_purchaseOrderId_paymentStatus_idx" ON "Payment"("purchaseOrderId", "paymentStatus");
CREATE INDEX "Payment_buyerProfileId_createdAt_idx" ON "Payment"("buyerProfileId", "createdAt");
CREATE INDEX "Payment_paymentStatus_expiresAt_idx" ON "Payment"("paymentStatus", "expiresAt");

-- Prevent concurrent duplicate active or captured full-payment obligations per PurchaseOrder
CREATE UNIQUE INDEX "Payment_one_open_or_captured_per_order_idx"
  ON "Payment"("purchaseOrderId")
  WHERE "paymentStatus" IN ('CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'PARTIALLY_REFUNDED');

CREATE UNIQUE INDEX "PaymentAttempt_gatewayOrderId_key" ON "PaymentAttempt"("gatewayOrderId");
CREATE UNIQUE INDEX "PaymentAttempt_gatewayPaymentId_key" ON "PaymentAttempt"("gatewayPaymentId");
CREATE UNIQUE INDEX "PaymentAttempt_idempotencyKey_key" ON "PaymentAttempt"("idempotencyKey");
CREATE INDEX "PaymentAttempt_paymentId_createdAt_idx" ON "PaymentAttempt"("paymentId", "createdAt");
CREATE INDEX "PaymentAttempt_attemptStatus_initiatedAt_idx" ON "PaymentAttempt"("attemptStatus", "initiatedAt");
CREATE UNIQUE INDEX "PaymentAttempt_paymentId_attemptNumber_key" ON "PaymentAttempt"("paymentId", "attemptNumber");

CREATE UNIQUE INDEX "PaymentTransaction_transactionNumber_key" ON "PaymentTransaction"("transactionNumber");
CREATE INDEX "PaymentTransaction_paymentId_createdAt_idx" ON "PaymentTransaction"("paymentId", "createdAt");
CREATE INDEX "PaymentTransaction_paymentAttemptId_createdAt_idx" ON "PaymentTransaction"("paymentAttemptId", "createdAt");
CREATE INDEX "PaymentTransaction_orderPaymentRecordId_createdAt_idx" ON "PaymentTransaction"("orderPaymentRecordId", "createdAt");
CREATE INDEX "PaymentTransaction_transactionType_createdAt_idx" ON "PaymentTransaction"("transactionType", "createdAt");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_paymentAttemptId_fkey" FOREIGN KEY ("paymentAttemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_orderPaymentRecordId_fkey" FOREIGN KEY ("orderPaymentRecordId") REFERENCES "OrderPaymentRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Financial Data Integrity CHECK Constraints
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_expectedAmountPaise_positive" CHECK ("expectedAmountPaise" > 0),
  ADD CONSTRAINT "Payment_capturedAmountPaise_bounds" CHECK ("capturedAmountPaise" >= 0 AND "capturedAmountPaise" <= "expectedAmountPaise"),
  ADD CONSTRAINT "Payment_refundedAmountPaise_bounds" CHECK ("refundedAmountPaise" >= 0 AND "refundedAmountPaise" <= "capturedAmountPaise"),
  ADD CONSTRAINT "Payment_currency_inr_only" CHECK ("currency" = 'INR');

ALTER TABLE "PaymentAttempt"
  ADD CONSTRAINT "PaymentAttempt_attemptNumber_positive" CHECK ("attemptNumber" > 0),
  ADD CONSTRAINT "PaymentAttempt_amountPaise_positive" CHECK ("amountPaise" > 0),
  ADD CONSTRAINT "PaymentAttempt_currency_inr_only" CHECK ("currency" = 'INR');

ALTER TABLE "PaymentTransaction"
  ADD CONSTRAINT "PaymentTransaction_amountPaise_positive" CHECK ("amountPaise" > 0),
  ADD CONSTRAINT "PaymentTransaction_currency_inr_only" CHECK ("currency" = 'INR');
