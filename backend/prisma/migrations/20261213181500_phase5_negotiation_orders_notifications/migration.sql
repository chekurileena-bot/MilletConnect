-- CreateEnum
CREATE TYPE "QuotationRequestStatus" AS ENUM ('OPEN', 'NEGOTIATING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "NegotiationActionType" AS ENUM ('INITIAL_OFFER', 'COUNTER_OFFER', 'ACCEPT_OFFER', 'REJECT_OFFER', 'WITHDRAW_OFFER', 'EXPIRE_OFFER');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('ACTIVE', 'ACCEPTED', 'EXPIRED', 'CONVERTED_TO_ORDER', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_CONFIRMATION', 'CONFIRMED', 'PROCESSING', 'READY_FOR_DISPATCH', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('NEW_QUOTATION_REQUEST', 'COUNTEROFFER_RECEIVED', 'OFFER_ACCEPTED', 'OFFER_REJECTED', 'QUOTATION_EXPIRED', 'BULK_ORDER_CREATED', 'ORDER_CONFIRMED', 'ORDER_DISPATCHED', 'ORDER_DELIVERED', 'ORDER_CANCELLED', 'DISPUTE_RAISED');

-- CreateTable
CREATE TABLE "QuotationRequest" (
    "id" TEXT NOT NULL,
    "requestNumber" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "farmerProfileId" TEXT NOT NULL,
    "cropListingId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "requestedQuantity" DECIMAL(12,3) NOT NULL,
    "weightUnit" "WeightUnit" NOT NULL DEFAULT 'QUINTAL',
    "requestedQtyKg" DECIMAL(14,3) NOT NULL,
    "proposedPricePerUnitInr" DECIMAL(12,2) NOT NULL,
    "proposedPricePerKgInr" DECIMAL(12,2) NOT NULL,
    "currentQuantity" DECIMAL(12,3) NOT NULL,
    "currentQtyKg" DECIMAL(14,3) NOT NULL,
    "currentPricePerUnitInr" DECIMAL(12,2) NOT NULL,
    "currentPricePerKgInr" DECIMAL(12,2) NOT NULL,
    "lastOfferByUserId" TEXT NOT NULL,
    "deliveryCity" TEXT NOT NULL,
    "deliveryState" TEXT NOT NULL,
    "deliveryPinCode" TEXT NOT NULL,
    "preferredDeliveryDate" TIMESTAMP(3) NOT NULL,
    "buyerRequirements" TEXT,
    "validityExpiresAt" TIMESTAMP(3) NOT NULL,
    "status" "QuotationRequestStatus" NOT NULL DEFAULT 'OPEN',
    "acceptedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuotationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NegotiationOffer" (
    "id" TEXT NOT NULL,
    "quotationRequestId" TEXT NOT NULL,
    "senderUserId" TEXT NOT NULL,
    "receiverUserId" TEXT NOT NULL,
    "action" "NegotiationActionType" NOT NULL,
    "offeredPricePerUnitInr" DECIMAL(12,2) NOT NULL,
    "offeredPricePerKgInr" DECIMAL(12,2) NOT NULL,
    "offeredQuantity" DECIMAL(12,3) NOT NULL,
    "offeredQtyKg" DECIMAL(14,3) NOT NULL,
    "notes" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NegotiationOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NegotiationMessage" (
    "id" TEXT NOT NULL,
    "quotationRequestId" TEXT NOT NULL,
    "senderUserId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NegotiationMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quotation" (
    "id" TEXT NOT NULL,
    "quotationNumber" TEXT NOT NULL,
    "quotationRequestId" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "farmerProfileId" TEXT NOT NULL,
    "cropListingId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "weightUnit" "WeightUnit" NOT NULL,
    "quantityKg" DECIMAL(14,3) NOT NULL,
    "agreedPricePerUnitInr" DECIMAL(12,2) NOT NULL,
    "agreedPricePerKgInr" DECIMAL(12,2) NOT NULL,
    "subtotalInr" DECIMAL(14,2) NOT NULL,
    "taxInr" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalAmountInr" DECIMAL(14,2) NOT NULL,
    "totalAmountPaise" BIGINT NOT NULL,
    "deliveryTerms" TEXT NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "status" "QuotationStatus" NOT NULL DEFAULT 'ACCEPTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "farmerProfileId" TEXT NOT NULL,
    "deliveryAddress" TEXT NOT NULL,
    "deliveryCity" TEXT NOT NULL,
    "deliveryState" TEXT NOT NULL,
    "deliveryPinCode" TEXT NOT NULL,
    "deliveryInstructions" TEXT,
    "expectedDeliveryDate" TIMESTAMP(3) NOT NULL,
    "subtotalInr" DECIMAL(14,2) NOT NULL,
    "taxInr" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "platformChargeInr" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalAmountInr" DECIMAL(14,2) NOT NULL,
    "totalAmountPaise" BIGINT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    "cancelledAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "cropListingId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "milletType" "MilletType" NOT NULL,
    "varietyName" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "weightUnit" "WeightUnit" NOT NULL,
    "quantityKg" DECIMAL(14,3) NOT NULL,
    "agreedUnitPriceInr" DECIMAL(12,2) NOT NULL,
    "agreedPricePerKgInr" DECIMAL(12,2) NOT NULL,
    "lineTotalInr" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "PurchaseOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderStatusHistory" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "previousStatus" "OrderStatus",
    "newStatus" "OrderStatus" NOT NULL,
    "updatedById" TEXT NOT NULL,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderPaymentRecord" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_INITIATED',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "expectedAmountPaise" BIGINT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderPaymentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderDispute" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "raisedByUserId" TEXT NOT NULL,
    "resolvedById" TEXT,
    "reason" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolutionNotes" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderDispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QuotationRequest_requestNumber_key" ON "QuotationRequest"("requestNumber");

-- CreateIndex
CREATE INDEX "QuotationRequest_buyerProfileId_status_idx" ON "QuotationRequest"("buyerProfileId", "status");

-- CreateIndex
CREATE INDEX "QuotationRequest_farmerProfileId_status_idx" ON "QuotationRequest"("farmerProfileId", "status");

-- CreateIndex
CREATE INDEX "QuotationRequest_validityExpiresAt_idx" ON "QuotationRequest"("validityExpiresAt");

-- CreateIndex
CREATE INDEX "NegotiationOffer_quotationRequestId_createdAt_idx" ON "NegotiationOffer"("quotationRequestId", "createdAt");

-- CreateIndex
CREATE INDEX "NegotiationMessage_quotationRequestId_createdAt_idx" ON "NegotiationMessage"("quotationRequestId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Quotation_quotationNumber_key" ON "Quotation"("quotationNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Quotation_quotationRequestId_key" ON "Quotation"("quotationRequestId");

-- CreateIndex
CREATE INDEX "Quotation_buyerProfileId_status_idx" ON "Quotation"("buyerProfileId", "status");

-- CreateIndex
CREATE INDEX "Quotation_farmerProfileId_status_idx" ON "Quotation"("farmerProfileId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_orderNumber_key" ON "PurchaseOrder"("orderNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_quotationId_key" ON "PurchaseOrder"("quotationId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_buyerProfileId_status_idx" ON "PurchaseOrder"("buyerProfileId", "status");

-- CreateIndex
CREATE INDEX "PurchaseOrder_farmerProfileId_status_idx" ON "PurchaseOrder"("farmerProfileId", "status");

-- CreateIndex
CREATE INDEX "PurchaseOrder_status_createdAt_idx" ON "PurchaseOrder"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PurchaseOrderItem_orderId_idx" ON "PurchaseOrderItem"("orderId");

-- CreateIndex
CREATE INDEX "PurchaseOrderItem_batchId_idx" ON "PurchaseOrderItem"("batchId");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_orderId_createdAt_idx" ON "OrderStatusHistory"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrderPaymentRecord_orderId_key" ON "OrderPaymentRecord"("orderId");

-- CreateIndex
CREATE INDEX "OrderDispute_orderId_status_idx" ON "OrderDispute"("orderId", "status");

-- CreateIndex
CREATE INDEX "OrderDispute_status_createdAt_idx" ON "OrderDispute"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt");

-- AddForeignKey
ALTER TABLE "QuotationRequest" ADD CONSTRAINT "QuotationRequest_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationRequest" ADD CONSTRAINT "QuotationRequest_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationRequest" ADD CONSTRAINT "QuotationRequest_cropListingId_fkey" FOREIGN KEY ("cropListingId") REFERENCES "CropListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationRequest" ADD CONSTRAINT "QuotationRequest_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NegotiationOffer" ADD CONSTRAINT "NegotiationOffer_quotationRequestId_fkey" FOREIGN KEY ("quotationRequestId") REFERENCES "QuotationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NegotiationOffer" ADD CONSTRAINT "NegotiationOffer_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NegotiationOffer" ADD CONSTRAINT "NegotiationOffer_receiverUserId_fkey" FOREIGN KEY ("receiverUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NegotiationMessage" ADD CONSTRAINT "NegotiationMessage_quotationRequestId_fkey" FOREIGN KEY ("quotationRequestId") REFERENCES "QuotationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NegotiationMessage" ADD CONSTRAINT "NegotiationMessage_senderUserId_fkey" FOREIGN KEY ("senderUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_quotationRequestId_fkey" FOREIGN KEY ("quotationRequestId") REFERENCES "QuotationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_cropListingId_fkey" FOREIGN KEY ("cropListingId") REFERENCES "CropListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_cropListingId_fkey" FOREIGN KEY ("cropListingId") REFERENCES "CropListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderPaymentRecord" ADD CONSTRAINT "OrderPaymentRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderDispute" ADD CONSTRAINT "OrderDispute_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderDispute" ADD CONSTRAINT "OrderDispute_raisedByUserId_fkey" FOREIGN KEY ("raisedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderDispute" ADD CONSTRAINT "OrderDispute_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CheckConstraints (Phase 5 Commercial Integrity)
ALTER TABLE "QuotationRequest" ADD CONSTRAINT "QuotationRequest_positive_chk" CHECK ("requestedQuantity" > 0 AND "requestedQtyKg" > 0 AND "currentQuantity" > 0 AND "currentQtyKg" > 0 AND "proposedPricePerUnitInr" > 0 AND "currentPricePerUnitInr" > 0);
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_positive_chk" CHECK ("quantity" > 0 AND "quantityKg" > 0 AND "agreedPricePerUnitInr" > 0 AND "totalAmountPaise" > 0);
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_positive_chk" CHECK ("subtotalInr" > 0 AND "totalAmountInr" > 0 AND "totalAmountPaise" > 0);
