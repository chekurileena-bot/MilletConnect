import { Router } from "express";
import { BatchStatus, QualityCertificationStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import { buildTraceabilityUrl, generateBatchQrDataUrl } from "../batches/batches.service";

export const traceabilityRouter = Router();

/**
 * Public QR Traceability endpoint.
 * Strictly returns ONLY approved, non-sensitive provenance details.
 * Never exposes identity documents, private street addresses, emails, phones, or raw file keys.
 */
traceabilityRouter.get("/:batchCode", async (req, res, next) => {
  try {
    const batchCode = String(req.params.batchCode).trim();
    const batch = await prisma.inventoryBatch.findUnique({
      where: { batchCode },
      select: {
        batchCode: true,
        status: true,
        initialQtyKg: true,
        availableQtyKg: true,
        createdAt: true,
        cropListing: {
          select: {
            milletType: true,
            varietyName: true,
            title: true,
            harvestDate: true,
            harvestSeason: true,
            cultivationState: true,
            cultivationDistrict: true,
            cultivationPractice: true,
            organicVerified: true,
            imageUrls: true,
          },
        },
        farmerProfile: {
          select: {
            farmOrFpoName: true,
            isFpo: true,
            district: true,
            state: true,
            verificationStatus: true,
          },
        },
        warehouse: {
          select: {
            code: true,
            name: true,
            city: true,
            district: true,
            state: true,
            storageType: true,
          },
        },
        certifications: {
          where: { status: QualityCertificationStatus.APPROVED },
          select: {
            id: true,
            moisturePercent: true,
            grainPurityPercent: true,
            foreignMatterPercent: true,
            grainGrade: true,
            inspectionDate: true,
            labName: true,
            certificationRef: true,
            isOrganicCert: true,
            reviewedAt: true,
          },
          orderBy: { reviewedAt: "desc" },
        },
        movements: {
          select: {
            id: true,
            movementType: true,
            quantityKg: true,
            locationLabel: true,
            movedAt: true,
          },
          orderBy: { movedAt: "asc" },
        },
        traceabilityEvents: {
          where: { isPublic: true },
          select: {
            id: true,
            stage: true,
            title: true,
            location: true,
            details: true,
            occurredAt: true,
          },
          orderBy: { occurredAt: "asc" },
        },
      },
    });

    if (!batch || batch.status === BatchStatus.ARCHIVED) {
      throw new AppError("Batch traceability record not found", 404, "BATCH_NOT_FOUND");
    }

    const qrCodeDataUrl = await generateBatchQrDataUrl(batch.batchCode);

    return sendSuccess(
      res,
      {
        traceability: {
          batchCode: batch.batchCode,
          status: batch.status,
          initialQtyKg: batch.initialQtyKg,
          availableQtyKg: batch.availableQtyKg,
          registeredAt: batch.createdAt,
          traceabilityUrl: buildTraceabilityUrl(batch.batchCode),
          qrCodeDataUrl,
          crop: batch.cropListing,
          origin: {
            farmOrFpoName: batch.farmerProfile.farmOrFpoName,
            isFpo: batch.farmerProfile.isFpo,
            district: batch.farmerProfile.district,
            state: batch.farmerProfile.state,
            isVerifiedSupplier: batch.farmerProfile.verificationStatus === "VERIFIED",
          },
          warehouse: batch.warehouse,
          approvedCertifications: batch.certifications,
          movements: batch.movements,
          timeline: batch.traceabilityEvents,
        },
      },
      "Public batch traceability record fetched"
    );
  } catch (error) {
    return next(error);
  }
});
