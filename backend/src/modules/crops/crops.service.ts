import crypto from "node:crypto";
import path from "node:path";
import {
  CropListingStatus,
  CultivationPractice,
  Prisma,
  UserRole,
  VerificationStatus,
  WeightUnit,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { detectAllowedFileSignature } from "../../utils/fileSecurity";
import { toKilograms } from "../../utils/units";
import { defaultStorageProvider } from "../storage/storage.provider";
import type {
  CreateCropListingInput,
  ListMyCropsQuery,
  UpdateCropListingInput,
} from "./crops.schema";

export function computeNormalizedPricing(
  quantity: number,
  weightUnit: WeightUnit,
  pricePerUnitInr: number
): { quantityKg: number; pricePerKgInr: number } {
  const quantityKg = Number(toKilograms(quantity, weightUnit).toFixed(3));
  const factor = toKilograms(1, weightUnit);
  const pricePerKgInr = Number((pricePerUnitInr / factor).toFixed(2));
  return { quantityKg, pricePerKgInr };
}

export async function saveCropImage(userId: string, file: Express.Multer.File) {
  const sig = detectAllowedFileSignature(file.buffer, file.mimetype);
  if (sig.mime !== "image/jpeg" && sig.mime !== "image/png") {
    throw new AppError("Crop images must be JPEG or PNG.", 400, "INVALID_IMAGE_TYPE");
  }

  const imageKey = `${crypto.randomUUID()}${sig.ext}`;
  await defaultStorageProvider.putObject({
    namespace: "crop-images",
    objectKey: imageKey,
    body: file.buffer,
    contentType: sig.mime,
  });

  await prisma.auditLog.create({
    data: {
      actorId: userId,
      action: "CROP_IMAGE_UPLOADED",
      resource: "CropImage",
      resourceId: imageKey,
      metadata: { mimeType: sig.mime, fileSizeBytes: file.size },
    },
  });

  return {
    imageKey,
    imageUrl: `/api/v1/crops/images/${imageKey}`,
  };
}

export async function readCropImage(imageKey: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const safeName = path.basename(imageKey);
  if (safeName !== imageKey || !/^[a-f0-9-]+\.(jpg|png)$/i.test(safeName)) {
    throw new AppError("Invalid crop image key", 400, "INVALID_IMAGE_KEY");
  }
  try {
    const buffer = await defaultStorageProvider.getObject("crop-images", safeName);
    const mimeType = safeName.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
    return { buffer, mimeType };
  } catch (err) {
    if (err instanceof AppError && err.code === "STORED_OBJECT_NOT_FOUND") {
      throw new AppError("Crop image not found", 404, "IMAGE_NOT_FOUND");
    }
    throw err;
  }
}

export async function createCropListing(userId: string, input: CreateCropListingInput) {
  const farmerProfile = await prisma.farmerProfile.findUnique({
    where: { userId },
  });

  if (!farmerProfile) {
    throw new AppError("Farmer profile not found", 404, "FARMER_PROFILE_NOT_FOUND");
  }

  if (input.publishImmediately && farmerProfile.verificationStatus !== VerificationStatus.VERIFIED) {
    throw new AppError(
      "Only verified farmers can publish active crop listings. Save as DRAFT until KYC is verified.",
      403,
      "FARMER_NOT_VERIFIED"
    );
  }

  const { quantityKg, pricePerKgInr } = computeNormalizedPricing(
    input.quantity,
    input.weightUnit,
    input.pricePerUnitInr
  );

  const status = input.publishImmediately
    ? CropListingStatus.ACTIVE
    : CropListingStatus.DRAFT;

  const listing = await prisma.$transaction(async (tx) => {
    const created = await tx.cropListing.create({
      data: {
        farmerProfileId: farmerProfile.id,
        milletType: input.milletType,
        varietyName: input.varietyName,
        title: input.title,
        description: input.description || null,
        quantity: input.quantity,
        weightUnit: input.weightUnit,
        quantityKg,
        pricePerUnitInr: input.pricePerUnitInr,
        pricePerKgInr,
        minOrderQtyKg: input.minOrderQtyKg ?? null,
        harvestDate: input.harvestDate,
        harvestSeason: input.harvestSeason,
        cultivationState: input.cultivationState,
        cultivationDistrict: input.cultivationDistrict,
        cultivationVillage: input.cultivationVillage || null,
        cultivationPractice: input.cultivationPractice,
        organicEvidenceSubmitted:
          input.cultivationPractice === CultivationPractice.ORGANIC_CLAIMED
            ? input.organicEvidenceSubmitted
            : false,
        // Never auto-label organic without admin verification of supporting evidence
        organicVerified: false,
        imageUrls: input.imageUrls,
        status,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: "CROP_LISTING_CREATED",
        resource: "CropListing",
        resourceId: created.id,
        metadata: {
          milletType: created.milletType,
          status: created.status,
          quantityKg,
        },
      },
    });

    return created;
  });

  return listing;
}

export async function listFarmerCropListings(userId: string, query: ListMyCropsQuery) {
  const farmerProfile = await prisma.farmerProfile.findUnique({
    where: { userId },
    select: { id: true, verificationStatus: true },
  });

  if (!farmerProfile) {
    throw new AppError("Farmer profile not found", 404, "FARMER_PROFILE_NOT_FOUND");
  }

  const where: Prisma.CropListingWhereInput = {
    farmerProfileId: farmerProfile.id,
  };

  if (query.milletType) {
    where.milletType = query.milletType;
  }

  if (query.status) {
    where.status = query.status;
  } else if (!query.includeArchived) {
    where.status = { not: CropListingStatus.ARCHIVED };
  }

  const listings = await prisma.cropListing.findMany({
    where,
    include: {
      batches: {
        select: {
          id: true,
          batchCode: true,
          availableQtyKg: true,
          reservedQtyKg: true,
          soldQtyKg: true,
          damagedQtyKg: true,
          isLowStock: true,
          status: true,
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return {
    farmerVerificationStatus: farmerProfile.verificationStatus,
    listings,
  };
}

export async function getCropListingById(
  requesterId: string,
  requesterRole: UserRole,
  cropId: string
) {
  const listing = await prisma.cropListing.findUnique({
    where: { id: cropId },
    include: {
      farmerProfile: {
        select: {
          id: true,
          userId: true,
          farmOrFpoName: true,
          state: true,
          district: true,
          verificationStatus: true,
        },
      },
      batches: {
        include: {
          warehouse: true,
          certifications: {
            select: {
              id: true,
              grainGrade: true,
              moisturePercent: true,
              grainPurityPercent: true,
              foreignMatterPercent: true,
              labName: true,
              certificationRef: true,
              isOrganicCert: true,
              status: true,
              inspectionDate: true,
              reviewedAt: true,
            },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!listing) {
    throw new AppError("Crop listing not found", 404, "CROP_NOT_FOUND");
  }

  if (requesterRole !== UserRole.ADMIN && listing.farmerProfile.userId !== requesterId) {
    throw new AppError("You are not authorized to access this crop listing", 403, "FORBIDDEN");
  }

  return listing;
}

export async function updateCropListing(
  userId: string,
  cropId: string,
  input: UpdateCropListingInput
) {
  const existing = await prisma.cropListing.findUnique({
    where: { id: cropId },
    include: {
      farmerProfile: {
        select: { id: true, userId: true, verificationStatus: true },
      },
    },
  });

  if (!existing) {
    throw new AppError("Crop listing not found", 404, "CROP_NOT_FOUND");
  }

  if (existing.farmerProfile.userId !== userId) {
    throw new AppError("You can only edit your own crop listings", 403, "FORBIDDEN");
  }

  if (existing.status === CropListingStatus.ARCHIVED) {
    throw new AppError("Archived crop listings cannot be edited", 400, "LISTING_ARCHIVED");
  }

  if (
    input.status === CropListingStatus.ACTIVE &&
    existing.farmerProfile.verificationStatus !== VerificationStatus.VERIFIED
  ) {
    throw new AppError(
      "Only verified farmers can publish active crop listings",
      403,
      "FARMER_NOT_VERIFIED"
    );
  }

  const nextQty = input.quantity ?? Number(existing.quantity);
  const nextUnit = input.weightUnit ?? existing.weightUnit;
  const nextPrice = input.pricePerUnitInr ?? Number(existing.pricePerUnitInr);
  const { quantityKg, pricePerKgInr } = computeNormalizedPricing(nextQty, nextUnit, nextPrice);

  const nextPractice = input.cultivationPractice ?? existing.cultivationPractice;

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.cropListing.update({
      where: { id: cropId },
      data: {
        ...(input.milletType ? { milletType: input.milletType } : {}),
        ...(input.varietyName ? { varietyName: input.varietyName } : {}),
        ...(input.title ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description || null } : {}),
        quantity: nextQty,
        weightUnit: nextUnit,
        quantityKg,
        pricePerUnitInr: nextPrice,
        pricePerKgInr,
        ...(input.minOrderQtyKg !== undefined ? { minOrderQtyKg: input.minOrderQtyKg } : {}),
        ...(input.harvestDate ? { harvestDate: input.harvestDate } : {}),
        ...(input.harvestSeason ? { harvestSeason: input.harvestSeason } : {}),
        ...(input.cultivationState ? { cultivationState: input.cultivationState } : {}),
        ...(input.cultivationDistrict ? { cultivationDistrict: input.cultivationDistrict } : {}),
        ...(input.cultivationVillage !== undefined
          ? { cultivationVillage: input.cultivationVillage || null }
          : {}),
        cultivationPractice: nextPractice,
        ...(input.organicEvidenceSubmitted !== undefined
          ? { organicEvidenceSubmitted: input.organicEvidenceSubmitted }
          : {}),
        // Reset organicVerified if cultivation practice changed away from organic
        ...(input.cultivationPractice && input.cultivationPractice !== CultivationPractice.ORGANIC_CLAIMED
          ? { organicVerified: false }
          : {}),
        ...(input.imageUrls ? { imageUrls: input.imageUrls } : {}),
        ...(input.status ? { status: input.status } : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: "CROP_LISTING_UPDATED",
        resource: "CropListing",
        resourceId: saved.id,
        metadata: { status: saved.status, quantityKg },
      },
    });

    return saved;
  });

  return updated;
}

export async function archiveCropListing(userId: string, cropId: string) {
  const existing = await prisma.cropListing.findUnique({
    where: { id: cropId },
    include: {
      farmerProfile: { select: { userId: true } },
    },
  });

  if (!existing) {
    throw new AppError("Crop listing not found", 404, "CROP_NOT_FOUND");
  }

  if (existing.farmerProfile.userId !== userId) {
    throw new AppError("You can only archive your own crop listings", 403, "FORBIDDEN");
  }

  const archived = await prisma.$transaction(async (tx) => {
    const saved = await tx.cropListing.update({
      where: { id: cropId },
      data: {
        status: CropListingStatus.ARCHIVED,
        archivedAt: new Date(),
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: "CROP_LISTING_ARCHIVED",
        resource: "CropListing",
        resourceId: saved.id,
      },
    });

    return saved;
  });

  return archived;
}
