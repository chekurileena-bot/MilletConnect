-- CreateEnum
CREATE TYPE "HarvestSeason" AS ENUM ('KHARIF', 'RABI', 'ZAID', 'PERENNIAL');

-- CreateEnum
CREATE TYPE "CultivationPractice" AS ENUM ('CONVENTIONAL', 'ORGANIC_CLAIMED', 'ORGANIC_VERIFIED', 'NATURAL_ZBNF');

-- CreateEnum
CREATE TYPE "CropListingStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('AVAILABLE', 'LOW_STOCK', 'RESERVED', 'DEPLETED', 'QUARANTINED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InventoryAdjustmentType" AS ENUM ('INITIAL_STOCK', 'ADD_STOCK', 'RESERVE', 'RELEASE_RESERVATION', 'MARK_SOLD', 'MARK_DAMAGED', 'CORRECTION');

-- CreateEnum
CREATE TYPE "GrainGrade" AS ENUM ('GRADE_A', 'GRADE_B', 'EXPORT_GRADE', 'STANDARD');

-- CreateEnum
CREATE TYPE "QualityCertificationStatus" AS ENUM ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BatchMovementType" AS ENUM ('HARVEST_INTAKE', 'WAREHOUSE_IN', 'WAREHOUSE_TRANSFER', 'QUALITY_SAMPLING', 'DISPATCH_OUT');

-- CreateEnum
CREATE TYPE "TraceabilityStage" AS ENUM ('SOWN', 'HARVESTED', 'CLEANED_AND_GRADED', 'WAREHOUSE_STORED', 'QUALITY_TESTED', 'QUALITY_CERTIFIED', 'READY_FOR_DISPATCH', 'DISPATCHED');

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "pinCode" TEXT NOT NULL,
    "capacityTonnes" DECIMAL(10,2) NOT NULL,
    "storageType" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CropListing" (
    "id" TEXT NOT NULL,
    "farmerProfileId" TEXT NOT NULL,
    "milletType" "MilletType" NOT NULL,
    "varietyName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "quantity" DECIMAL(12,3) NOT NULL,
    "weightUnit" "WeightUnit" NOT NULL DEFAULT 'QUINTAL',
    "quantityKg" DECIMAL(14,3) NOT NULL,
    "pricePerUnitInr" DECIMAL(12,2) NOT NULL,
    "pricePerKgInr" DECIMAL(12,2) NOT NULL,
    "harvestDate" TIMESTAMP(3) NOT NULL,
    "harvestSeason" "HarvestSeason" NOT NULL,
    "cultivationState" TEXT NOT NULL,
    "cultivationDistrict" TEXT NOT NULL,
    "cultivationVillage" TEXT,
    "cultivationPractice" "CultivationPractice" NOT NULL DEFAULT 'CONVENTIONAL',
    "organicEvidenceSubmitted" BOOLEAN NOT NULL DEFAULT false,
    "organicVerified" BOOLEAN NOT NULL DEFAULT false,
    "imageUrls" TEXT[],
    "status" "CropListingStatus" NOT NULL DEFAULT 'DRAFT',
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CropListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryBatch" (
    "id" TEXT NOT NULL,
    "batchCode" TEXT NOT NULL,
    "cropListingId" TEXT NOT NULL,
    "farmerProfileId" TEXT NOT NULL,
    "warehouseId" TEXT,
    "initialQtyKg" DECIMAL(14,3) NOT NULL,
    "availableQtyKg" DECIMAL(14,3) NOT NULL,
    "reservedQtyKg" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "soldQtyKg" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "damagedQtyKg" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "lowStockThresholdKg" DECIMAL(14,3) NOT NULL DEFAULT 100,
    "isLowStock" BOOLEAN NOT NULL DEFAULT false,
    "status" "BatchStatus" NOT NULL DEFAULT 'AVAILABLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryAdjustment" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "adjustmentType" "InventoryAdjustmentType" NOT NULL,
    "quantityDeltaKg" DECIMAL(14,3) NOT NULL,
    "previousAvailableKg" DECIMAL(14,3) NOT NULL,
    "newAvailableKg" DECIMAL(14,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityCertification" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "submittedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "moisturePercent" DECIMAL(5,2) NOT NULL,
    "grainPurityPercent" DECIMAL(5,2) NOT NULL,
    "foreignMatterPercent" DECIMAL(5,2) NOT NULL,
    "grainGrade" "GrainGrade" NOT NULL,
    "inspectionDate" TIMESTAMP(3) NOT NULL,
    "labName" TEXT NOT NULL,
    "certificationRef" TEXT NOT NULL,
    "isOrganicCert" BOOLEAN NOT NULL DEFAULT false,
    "reportStorageKey" TEXT,
    "reportOriginalName" TEXT,
    "reportMimeType" TEXT,
    "reportFileSizeBytes" INTEGER,
    "reportSha256" TEXT,
    "reportIv" TEXT,
    "reportTag" TEXT,
    "status" "QualityCertificationStatus" NOT NULL DEFAULT 'UNDER_REVIEW',
    "adminRemarks" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityCertification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BatchMovement" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "fromWarehouseId" TEXT,
    "toWarehouseId" TEXT,
    "actorId" TEXT NOT NULL,
    "movementType" "BatchMovementType" NOT NULL,
    "quantityKg" DECIMAL(14,3) NOT NULL,
    "locationLabel" TEXT NOT NULL,
    "notes" TEXT,
    "movedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BatchMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BatchTraceabilityEvent" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "stage" "TraceabilityStage" NOT NULL,
    "title" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "details" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "recordedById" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BatchTraceabilityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_code_key" ON "Warehouse"("code");

-- CreateIndex
CREATE INDEX "Warehouse_state_district_idx" ON "Warehouse"("state", "district");

-- CreateIndex
CREATE INDEX "Warehouse_isActive_idx" ON "Warehouse"("isActive");

-- CreateIndex
CREATE INDEX "CropListing_farmerProfileId_status_idx" ON "CropListing"("farmerProfileId", "status");

-- CreateIndex
CREATE INDEX "CropListing_milletType_status_idx" ON "CropListing"("milletType", "status");

-- CreateIndex
CREATE INDEX "CropListing_cultivationState_idx" ON "CropListing"("cultivationState");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryBatch_batchCode_key" ON "InventoryBatch"("batchCode");

-- CreateIndex
CREATE INDEX "InventoryBatch_farmerProfileId_status_idx" ON "InventoryBatch"("farmerProfileId", "status");

-- CreateIndex
CREATE INDEX "InventoryBatch_cropListingId_idx" ON "InventoryBatch"("cropListingId");

-- CreateIndex
CREATE INDEX "InventoryBatch_warehouseId_idx" ON "InventoryBatch"("warehouseId");

-- CreateIndex
CREATE INDEX "InventoryBatch_isLowStock_idx" ON "InventoryBatch"("isLowStock");

-- CreateIndex
CREATE INDEX "InventoryAdjustment_batchId_createdAt_idx" ON "InventoryAdjustment"("batchId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryAdjustment_actorId_idx" ON "InventoryAdjustment"("actorId");

-- CreateIndex
CREATE INDEX "QualityCertification_batchId_status_idx" ON "QualityCertification"("batchId", "status");

-- CreateIndex
CREATE INDEX "QualityCertification_status_createdAt_idx" ON "QualityCertification"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BatchMovement_batchId_movedAt_idx" ON "BatchMovement"("batchId", "movedAt");

-- CreateIndex
CREATE INDEX "BatchTraceabilityEvent_batchId_occurredAt_idx" ON "BatchTraceabilityEvent"("batchId", "occurredAt");

-- AddForeignKey
ALTER TABLE "CropListing" ADD CONSTRAINT "CropListing_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_cropListingId_fkey" FOREIGN KEY ("cropListingId") REFERENCES "CropListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_farmerProfileId_fkey" FOREIGN KEY ("farmerProfileId") REFERENCES "FarmerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryAdjustment" ADD CONSTRAINT "InventoryAdjustment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryAdjustment" ADD CONSTRAINT "InventoryAdjustment_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCertification" ADD CONSTRAINT "QualityCertification_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCertification" ADD CONSTRAINT "QualityCertification_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCertification" ADD CONSTRAINT "QualityCertification_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchMovement" ADD CONSTRAINT "BatchMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchMovement" ADD CONSTRAINT "BatchMovement_fromWarehouseId_fkey" FOREIGN KEY ("fromWarehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchMovement" ADD CONSTRAINT "BatchMovement_toWarehouseId_fkey" FOREIGN KEY ("toWarehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchMovement" ADD CONSTRAINT "BatchMovement_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTraceabilityEvent" ADD CONSTRAINT "BatchTraceabilityEvent_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTraceabilityEvent" ADD CONSTRAINT "BatchTraceabilityEvent_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CheckConstraints (Inventory Overselling & Quality Bounds)
ALTER TABLE "CropListing"
  ADD CONSTRAINT "CropListing_positive_qty_price_chk"
  CHECK ("quantity" > 0 AND "quantityKg" > 0 AND "pricePerUnitInr" > 0 AND "pricePerKgInr" > 0);

ALTER TABLE "InventoryBatch"
  ADD CONSTRAINT "InventoryBatch_non_negative_quantities_chk"
  CHECK ("initialQtyKg" > 0 AND "availableQtyKg" >= 0 AND "reservedQtyKg" >= 0 AND "soldQtyKg" >= 0 AND "damagedQtyKg" >= 0 AND "lowStockThresholdKg" >= 0);

ALTER TABLE "QualityCertification"
  ADD CONSTRAINT "QualityCertification_percentages_chk"
  CHECK ("moisturePercent" >= 0 AND "moisturePercent" <= 100 AND "grainPurityPercent" >= 0 AND "grainPurityPercent" <= 100 AND "foreignMatterPercent" >= 0 AND "foreignMatterPercent" <= 100);


