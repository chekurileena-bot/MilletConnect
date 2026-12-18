-- AlterTable
ALTER TABLE "CropListing" ADD COLUMN     "minOrderQtyKg" DECIMAL(12,3);

-- CreateTable
CREATE TABLE "BuyerFavourite" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "cropListingId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuyerFavourite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerSavedSearch" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT,
    "filters" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuyerSavedSearch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerSearchHistory" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "query" TEXT,
    "filters" JSONB NOT NULL,
    "resultCount" INTEGER NOT NULL DEFAULT 0,
    "searchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuyerSearchHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerRecentlyViewed" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "cropListingId" TEXT NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuyerRecentlyViewed_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BuyerFavourite_buyerProfileId_createdAt_idx" ON "BuyerFavourite"("buyerProfileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BuyerFavourite_buyerProfileId_cropListingId_key" ON "BuyerFavourite"("buyerProfileId", "cropListingId");

-- CreateIndex
CREATE INDEX "BuyerSavedSearch_buyerProfileId_updatedAt_idx" ON "BuyerSavedSearch"("buyerProfileId", "updatedAt");

-- CreateIndex
CREATE INDEX "BuyerSearchHistory_buyerProfileId_searchedAt_idx" ON "BuyerSearchHistory"("buyerProfileId", "searchedAt");

-- CreateIndex
CREATE INDEX "BuyerRecentlyViewed_buyerProfileId_viewedAt_idx" ON "BuyerRecentlyViewed"("buyerProfileId", "viewedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BuyerRecentlyViewed_buyerProfileId_cropListingId_key" ON "BuyerRecentlyViewed"("buyerProfileId", "cropListingId");

-- CreateIndex
CREATE INDEX "CropListing_status_pricePerKgInr_idx" ON "CropListing"("status", "pricePerKgInr");

-- CreateIndex
CREATE INDEX "CropListing_status_createdAt_idx" ON "CropListing"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CropListing_status_organicVerified_idx" ON "CropListing"("status", "organicVerified");

-- CreateIndex
CREATE INDEX "CropListing_status_harvestSeason_idx" ON "CropListing"("status", "harvestSeason");

-- AddForeignKey
ALTER TABLE "BuyerFavourite" ADD CONSTRAINT "BuyerFavourite_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerFavourite" ADD CONSTRAINT "BuyerFavourite_cropListingId_fkey" FOREIGN KEY ("cropListingId") REFERENCES "CropListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerSavedSearch" ADD CONSTRAINT "BuyerSavedSearch_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerSearchHistory" ADD CONSTRAINT "BuyerSearchHistory_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerRecentlyViewed" ADD CONSTRAINT "BuyerRecentlyViewed_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerRecentlyViewed" ADD CONSTRAINT "BuyerRecentlyViewed_cropListingId_fkey" FOREIGN KEY ("cropListingId") REFERENCES "CropListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

