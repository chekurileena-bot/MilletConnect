-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('CREATED', 'PARTNER_ASSIGNED', 'PICKUP_SCHEDULED', 'PICKED_UP', 'AT_ORIGIN_WAREHOUSE', 'IN_TRANSIT', 'AT_DESTINATION_WAREHOUSE', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RETURN_INITIATED', 'RETURNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ShipmentDocumentType" AS ENUM ('PICKUP_PROOF', 'DELIVERY_PROOF', 'DISPATCH_MANIFEST', 'WAYBILL', 'RETURN_RECEIPT', 'EXCEPTION_EVIDENCE');

-- CreateEnum
CREATE TYPE "ProofStage" AS ENUM ('PICKUP', 'DELIVERY');

-- CreateEnum
CREATE TYPE "ShipmentExceptionType" AS ENUM ('DAMAGE', 'DELAY', 'MISSING_ITEMS', 'DELIVERY_FAILED', 'QUALITY_ISSUE', 'ROUTE_DISRUPTION', 'OTHER');

-- CreateEnum
CREATE TYPE "ExceptionSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ShipmentExceptionStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_CREATED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_PARTNER_ASSIGNED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_PICKUP_SCHEDULED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_PICKED_UP';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_DISPATCHED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_IN_TRANSIT';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_DELAYED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_OUT_FOR_DELIVERY';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_DELIVERED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_DELIVERY_FAILED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_RETURN_INITIATED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_RETURNED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_EXCEPTION_RAISED';
ALTER TYPE "NotificationType" ADD VALUE 'SHIPMENT_EXCEPTION_RESOLVED';

-- CreateTable
CREATE TABLE "Shipment" (
    "id" TEXT NOT NULL,
    "shipmentNumber" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "farmerProfileId" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "logisticsProfileId" TEXT,
    "createdById" TEXT NOT NULL,
    "originWarehouseId" TEXT,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'CREATED',
    "originLabel" TEXT NOT NULL,
    "originDistrict" TEXT NOT NULL,
    "originState" TEXT NOT NULL,
    "originPinCode" TEXT,
    "dispatchAddress" TEXT,
    "destinationLabel" TEXT NOT NULL,
    "destinationCity" TEXT NOT NULL,
    "destinationState" TEXT NOT NULL,
    "destinationPinCode" TEXT NOT NULL,
    "deliveryAddress" TEXT NOT NULL,
    "vehicleNumber" TEXT,
    "driverName" TEXT,
    "driverPhoneMasked" TEXT,
    "ewayBillNumber" TEXT,
    "totalWeightKg" DECIMAL(14,3) NOT NULL,
    "weightUnit" "WeightUnit" NOT NULL DEFAULT 'QUINTAL',
    "estimatedPickupAt" TIMESTAMP(3),
    "actualPickupAt" TIMESTAMP(3),
    "estimatedDeliveryAt" TIMESTAMP(3),
    "actualDeliveryAt" TIMESTAMP(3),
    "isDelayed" BOOLEAN NOT NULL DEFAULT false,
    "delayReason" TEXT,
    "failureReason" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "notes" TEXT,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentItem" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "milletType" "MilletType" NOT NULL,
    "varietyName" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "weightUnit" "WeightUnit" NOT NULL,
    "quantityKg" DECIMAL(14,3) NOT NULL,
    "deliveredQuantityKg" DECIMAL(14,3) NOT NULL DEFAULT 0,

    CONSTRAINT "ShipmentItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentAssignment" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "logisticsProfileId" TEXT NOT NULL,
    "assignedById" TEXT NOT NULL,
    "previousLogisticsProfileId" TEXT,
    "reason" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unassignedAt" TIMESTAMP(3),

    CONSTRAINT "ShipmentAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentStatusHistory" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "previousStatus" "ShipmentStatus",
    "newStatus" "ShipmentStatus" NOT NULL,
    "updatedById" TEXT NOT NULL,
    "location" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentTrackingEvent" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "eventType" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "city" TEXT,
    "state" TEXT,
    "description" TEXT NOT NULL,
    "estimatedDeliveryAt" TIMESTAMP(3),
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentTrackingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentDocument" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "documentType" "ShipmentDocumentType" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "sha256Checksum" TEXT NOT NULL,
    "encryptionIv" TEXT NOT NULL,
    "encryptionTag" TEXT NOT NULL,
    "scanStatus" "MalwareScanStatus" NOT NULL DEFAULT 'PENDING',
    "scanDetails" TEXT,
    "notes" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryProof" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "proofStage" "ProofStage" NOT NULL,
    "documentId" TEXT,
    "recordedById" TEXT NOT NULL,
    "receiverName" TEXT,
    "receiverRoleOrRelation" TEXT,
    "deliveredQuantityKg" DECIMAL(14,3),
    "conditionNotes" TEXT,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentException" (
    "id" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "raisedById" TEXT NOT NULL,
    "resolvedById" TEXT,
    "exceptionType" "ShipmentExceptionType" NOT NULL,
    "severity" "ExceptionSeverity" NOT NULL DEFAULT 'MEDIUM',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "affectedQuantityKg" DECIMAL(14,3),
    "status" "ShipmentExceptionStatus" NOT NULL DEFAULT 'OPEN',
    "resolutionNotes" TEXT,
    "resolutionAction" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShipmentException_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_shipmentNumber_key" ON "Shipment"("shipmentNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_idempotencyKey_key" ON "Shipment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Shipment_orderId_status_idx" ON "Shipment"("orderId", "status");

-- CreateIndex
CREATE INDEX "Shipment_farmerProfileId_status_idx" ON "Shipment"("farmerProfileId", "status");

-- CreateIndex
CREATE INDEX "Shipment_buyerProfileId_status_idx" ON "Shipment"("buyerProfileId", "status");

-- CreateIndex
CREATE INDEX "Shipment_logisticsProfileId_status_idx" ON "Shipment"("logisticsProfileId", "status");

-- CreateIndex
CREATE INDEX "Shipment_status_createdAt_idx" ON "Shipment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ShipmentItem_shipmentId_idx" ON "ShipmentItem"("shipmentId");

-- CreateIndex
CREATE INDEX "ShipmentItem_orderItemId_idx" ON "ShipmentItem"("orderItemId");

-- CreateIndex
CREATE INDEX "ShipmentItem_batchId_idx" ON "ShipmentItem"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentItem_shipmentId_orderItemId_key" ON "ShipmentItem"("shipmentId", "orderItemId");

-- CreateIndex
CREATE INDEX "ShipmentAssignment_shipmentId_assignedAt_idx" ON "ShipmentAssignment"("shipmentId", "assignedAt");

-- CreateIndex
CREATE INDEX "ShipmentAssignment_logisticsProfileId_isActive_idx" ON "ShipmentAssignment"("logisticsProfileId", "isActive");

-- CreateIndex
CREATE INDEX "ShipmentStatusHistory_shipmentId_createdAt_idx" ON "ShipmentStatusHistory"("shipmentId", "createdAt");

-- CreateIndex
CREATE INDEX "ShipmentTrackingEvent_shipmentId_occurredAt_idx" ON "ShipmentTrackingEvent"("shipmentId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentDocument_storageKey_key" ON "ShipmentDocument"("storageKey");

-- CreateIndex
CREATE INDEX "ShipmentDocument_shipmentId_documentType_idx" ON "ShipmentDocument"("shipmentId", "documentType");

-- CreateIndex
CREATE INDEX "ShipmentDocument_uploadedById_idx" ON "ShipmentDocument"("uploadedById");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryProof_documentId_key" ON "DeliveryProof"("documentId");

-- CreateIndex
CREATE INDEX "DeliveryProof_shipmentId_idx" ON "DeliveryProof"("shipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryProof_shipmentId_proofStage_key" ON "DeliveryProof"("shipmentId", "proofStage");

-- CreateIndex
CREATE INDEX "ShipmentException_shipmentId_status_idx" ON "ShipmentException"("shipmentId", "status");

-- CreateIndex
CREATE INDEX "ShipmentException_status_createdAt_idx" ON "ShipmentException"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_logisticsProfileId_fkey" FOREIGN KEY ("logisticsProfileId") REFERENCES "LogisticsProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_originWarehouseId_fkey" FOREIGN KEY ("originWarehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentItem" ADD CONSTRAINT "ShipmentItem_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentItem" ADD CONSTRAINT "ShipmentItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "PurchaseOrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentItem" ADD CONSTRAINT "ShipmentItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentAssignment" ADD CONSTRAINT "ShipmentAssignment_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentAssignment" ADD CONSTRAINT "ShipmentAssignment_logisticsProfileId_fkey" FOREIGN KEY ("logisticsProfileId") REFERENCES "LogisticsProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentAssignment" ADD CONSTRAINT "ShipmentAssignment_previousLogisticsProfileId_fkey" FOREIGN KEY ("previousLogisticsProfileId") REFERENCES "LogisticsProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentAssignment" ADD CONSTRAINT "ShipmentAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentStatusHistory" ADD CONSTRAINT "ShipmentStatusHistory_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentStatusHistory" ADD CONSTRAINT "ShipmentStatusHistory_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentTrackingEvent" ADD CONSTRAINT "ShipmentTrackingEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentTrackingEvent" ADD CONSTRAINT "ShipmentTrackingEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentDocument" ADD CONSTRAINT "ShipmentDocument_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentDocument" ADD CONSTRAINT "ShipmentDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryProof" ADD CONSTRAINT "DeliveryProof_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryProof" ADD CONSTRAINT "DeliveryProof_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ShipmentDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryProof" ADD CONSTRAINT "DeliveryProof_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentException" ADD CONSTRAINT "ShipmentException_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentException" ADD CONSTRAINT "ShipmentException_raisedById_fkey" FOREIGN KEY ("raisedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentException" ADD CONSTRAINT "ShipmentException_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Phase 6 CHECK constraints
ALTER TABLE "Shipment"
  ADD CONSTRAINT "Shipment_positive_weight_chk" CHECK ("totalWeightKg" > 0),
  ADD CONSTRAINT "Shipment_dates_chk" CHECK ("estimatedPickupAt" IS NULL OR "estimatedDeliveryAt" IS NULL OR "estimatedDeliveryAt" >= "estimatedPickupAt");

ALTER TABLE "ShipmentItem"
  ADD CONSTRAINT "ShipmentItem_qty_chk" CHECK ("quantity" > 0 AND "quantityKg" > 0 AND "deliveredQuantityKg" >= 0 AND "deliveredQuantityKg" <= "quantityKg");

ALTER TABLE "ShipmentAssignment"
  ADD CONSTRAINT "ShipmentAssignment_dates_chk" CHECK ("unassignedAt" IS NULL OR "unassignedAt" >= "assignedAt");

ALTER TABLE "ShipmentDocument"
  ADD CONSTRAINT "ShipmentDocument_size_chk" CHECK ("fileSizeBytes" > 0 AND "fileSizeBytes" <= 5242880);

ALTER TABLE "DeliveryProof"
  ADD CONSTRAINT "DeliveryProof_qty_chk" CHECK ("deliveredQuantityKg" IS NULL OR "deliveredQuantityKg" > 0);

ALTER TABLE "ShipmentException"
  ADD CONSTRAINT "ShipmentException_qty_chk" CHECK ("affectedQuantityKg" IS NULL OR "affectedQuantityKg" > 0);
