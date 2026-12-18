import { Router } from "express";
import {
  BatchStatus,
  CropListingStatus,
  MilletType,
  QualityCertificationStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";

export const analyticsRouter = Router();

analyticsRouter.use(authenticate);

analyticsRouter.get("/farmer", authorize(UserRole.FARMER), async (req, res, next) => {
  try {
    const farmerProfile = await prisma.farmerProfile.findUnique({
      where: { userId: req.user!.id },
      select: { id: true },
    });

    if (!farmerProfile) {
      throw new AppError("Farmer profile not found", 404, "FARMER_PROFILE_NOT_FOUND");
    }

    const [listings, batches, approvedCertCount] = await Promise.all([
      prisma.cropListing.findMany({
        where: { farmerProfileId: farmerProfile.id, status: { not: CropListingStatus.ARCHIVED } },
        select: { id: true, status: true, milletType: true },
      }),
      prisma.inventoryBatch.findMany({
        where: { farmerProfileId: farmerProfile.id, status: { not: BatchStatus.ARCHIVED } },
        include: {
          cropListing: { select: { milletType: true, varietyName: true, pricePerKgInr: true } },
          warehouse: { select: { name: true } },
        },
      }),
      prisma.qualityCertification.count({
        where: {
          submittedById: req.user!.id,
          status: QualityCertificationStatus.APPROVED,
        },
      }),
    ]);

    let totalInitialKg = 0;
    let totalAvailableKg = 0;
    let totalReservedKg = 0;
    let totalSoldKg = 0;
    let totalDamagedKg = 0;
    let estimatedInventoryValueInr = 0;

    const byMilletMap = new Map<
      MilletType,
      { milletType: MilletType; availableKg: number; soldKg: number; batchCount: number }
    >();

    const lowStockAlerts: {
      batchId: string;
      batchCode: string;
      varietyName: string;
      availableQtyKg: number;
      lowStockThresholdKg: number;
      warehouseName: string | null;
    }[] = [];

    for (const batch of batches) {
      const avail = Number(batch.availableQtyKg);
      const resv = Number(batch.reservedQtyKg);
      const sold = Number(batch.soldQtyKg);
      const dmg = Number(batch.damagedQtyKg);
      const init = Number(batch.initialQtyKg);
      const pricePerKg = Number(batch.cropListing.pricePerKgInr);

      totalInitialKg += init;
      totalAvailableKg += avail;
      totalReservedKg += resv;
      totalSoldKg += sold;
      totalDamagedKg += dmg;
      estimatedInventoryValueInr += avail * pricePerKg;

      const millet = batch.cropListing.milletType;
      const existing = byMilletMap.get(millet) ?? {
        milletType: millet,
        availableKg: 0,
        soldKg: 0,
        batchCount: 0,
      };
      existing.availableKg = Number((existing.availableKg + avail).toFixed(2));
      existing.soldKg = Number((existing.soldKg + sold).toFixed(2));
      existing.batchCount += 1;
      byMilletMap.set(millet, existing);

      if (batch.isLowStock) {
        lowStockAlerts.push({
          batchId: batch.id,
          batchCode: batch.batchCode,
          varietyName: batch.cropListing.varietyName,
          availableQtyKg: avail,
          lowStockThresholdKg: Number(batch.lowStockThresholdKg),
          warehouseName: batch.warehouse?.name ?? null,
        });
      }
    }

    return sendSuccess(
      res,
      {
        summary: {
          totalListings: listings.length,
          activeListings: listings.filter((l) => l.status === CropListingStatus.ACTIVE).length,
          draftListings: listings.filter((l) => l.status === CropListingStatus.DRAFT).length,
          totalBatches: batches.length,
          lowStockBatches: lowStockAlerts.length,
          approvedCertifications: approvedCertCount,
          totalInitialKg: Number(totalInitialKg.toFixed(2)),
          totalAvailableKg: Number(totalAvailableKg.toFixed(2)),
          totalReservedKg: Number(totalReservedKg.toFixed(2)),
          totalSoldKg: Number(totalSoldKg.toFixed(2)),
          totalDamagedKg: Number(totalDamagedKg.toFixed(2)),
          estimatedInventoryValueInr: Number(estimatedInventoryValueInr.toFixed(2)),
        },
        byMillet: Array.from(byMilletMap.values()),
        lowStockAlerts,
      },
      "Farmer inventory analytics fetched"
    );
  } catch (error) {
    return next(error);
  }
});
