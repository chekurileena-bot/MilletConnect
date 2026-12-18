-- Phase 7 Milestone 3: Razorpay Webhook Events & Payment Reconciliation
-- Purely additive migration preserving all Phase 1-6 and M2 financial records.

-- CreateEnum
CREATE TYPE "WebhookProcessingStatus" AS ENUM ('RECEIVED', 'VERIFIED', 'PROCESSING', 'PROCESSED', 'FAILED', 'IGNORED');

-- AlterTable: Additive reconciliation metadata on Payment
ALTER TABLE "Payment"
  ADD COLUMN "lastReconciledAt" TIMESTAMP(3),
  ADD COLUMN "lastReconciliationResult" TEXT,
  ADD COLUMN "reconciliationAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastReconciliationError" TEXT;

-- CreateTable: Persistent idempotent webhook event ledger
CREATE TABLE "PaymentWebhookEvent" (
    "id" TEXT NOT NULL,
    "gatewayProvider" "PaymentGatewayProvider" NOT NULL DEFAULT 'RAZORPAY',
    "gatewayEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "gatewayPaymentId" TEXT,
    "gatewayOrderId" TEXT,
    "payloadHash" TEXT NOT NULL,
    "signatureVerified" BOOLEAN NOT NULL DEFAULT false,
    "processingStatus" "WebhookProcessingStatus" NOT NULL DEFAULT 'RECEIVED',
    "isRetryable" BOOLEAN NOT NULL DEFAULT false,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "safeMetadata" JSONB,
    "paymentId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- AlterTable: Optional webhook source link on immutable PaymentTransaction
ALTER TABLE "PaymentTransaction" ADD COLUMN "webhookEventId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookEvent_gatewayProvider_gatewayEventId_key" ON "PaymentWebhookEvent"("gatewayProvider", "gatewayEventId");
CREATE INDEX "PaymentWebhookEvent_processingStatus_receivedAt_idx" ON "PaymentWebhookEvent"("processingStatus", "receivedAt");
CREATE INDEX "PaymentWebhookEvent_eventType_receivedAt_idx" ON "PaymentWebhookEvent"("eventType", "receivedAt");
CREATE INDEX "PaymentWebhookEvent_gatewayPaymentId_idx" ON "PaymentWebhookEvent"("gatewayPaymentId");
CREATE INDEX "PaymentWebhookEvent_gatewayOrderId_idx" ON "PaymentWebhookEvent"("gatewayOrderId");
CREATE INDEX "PaymentWebhookEvent_paymentId_idx" ON "PaymentWebhookEvent"("paymentId");
CREATE INDEX "PaymentTransaction_webhookEventId_idx" ON "PaymentTransaction"("webhookEventId");

-- AddForeignKey
ALTER TABLE "PaymentTransaction"
  ADD CONSTRAINT "PaymentTransaction_webhookEventId_fkey"
  FOREIGN KEY ("webhookEventId") REFERENCES "PaymentWebhookEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentWebhookEvent"
  ADD CONSTRAINT "PaymentWebhookEvent_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Non-negative retry & reconciliation counters
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_reconciliationAttempts_nonneg" CHECK ("reconciliationAttempts" >= 0);

ALTER TABLE "PaymentWebhookEvent"
  ADD CONSTRAINT "PaymentWebhookEvent_retryCount_nonneg" CHECK ("retryCount" >= 0);
