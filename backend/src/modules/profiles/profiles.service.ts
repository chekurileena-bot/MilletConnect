import { UserRole, VerificationAction, VerificationStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { maskLast4, maskPanNumber } from "../../utils/masking";
import type {
  BuyerOnboardingInput,
  FarmerOnboardingInput,
  LogisticsOnboardingInput,
} from "./profiles.schema";

const safeKycDocumentSelect = {
  id: true,
  role: true,
  documentType: true,
  maskedIdentifier: true,
  originalFileName: true,
  mimeType: true,
  fileSizeBytes: true,
  sha256Checksum: true,
  scanStatus: true,
  status: true,
  retentionUntil: true,
  uploadedAt: true,
  updatedAt: true,
};

function sanitizeFarmerProfile<
  T extends { identityReferenceLast4: string | null } | null,
>(profile: T) {
  if (!profile) return null;
  return {
    ...profile,
    identityReferenceMasked: maskLast4(profile.identityReferenceLast4),
  };
}

export async function getMyOnboardingProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      phone: true,
      fullName: true,
      role: true,
      isActive: true,
      country: true,
      currency: true,
      timezone: true,
      preferredWeightUnit: true,
      createdAt: true,
      farmerProfile: true,
      buyerProfile: true,
      logisticsProfile: true,
      kycDocuments: {
        where: { deletedAt: null },
        select: safeKycDocumentSelect,
        orderBy: { uploadedAt: "desc" },
      },
      targetVerifications: {
        select: {
          id: true,
          action: true,
          previousStatus: true,
          newStatus: true,
          reason: true,
          notes: true,
          createdAt: true,
          reviewer: {
            select: {
              id: true,
              fullName: true,
              role: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!user) {
    throw new AppError("User not found", 404, "USER_NOT_FOUND");
  }

  return {
    user: {
      ...user,
      farmerProfile: sanitizeFarmerProfile(user.farmerProfile),
    },
  };
}

function resolveNextStatus(
  currentStatus: VerificationStatus,
  submitForReview: boolean
): { nextStatus: VerificationStatus; shouldLogSubmission: boolean; isResubmission: boolean } {
  if (!submitForReview) {
    return {
      nextStatus: currentStatus,
      shouldLogSubmission: false,
      isResubmission: false,
    };
  }
  if (currentStatus === VerificationStatus.VERIFIED) {
    return {
      nextStatus: VerificationStatus.VERIFIED,
      shouldLogSubmission: false,
      isResubmission: false,
    };
  }
  const isResubmission = currentStatus === VerificationStatus.REJECTED;
  return {
    nextStatus: VerificationStatus.UNDER_REVIEW,
    shouldLogSubmission: true,
    isResubmission,
  };
}

export async function updateFarmerOnboarding(userId: string, input: FarmerOnboardingInput) {
  const existing = await prisma.farmerProfile.findUnique({ where: { userId } });
  const currentStatus = existing?.verificationStatus ?? VerificationStatus.PENDING;
  const { nextStatus, shouldLogSubmission, isResubmission } = resolveNextStatus(
    currentStatus,
    input.submitForReview
  );

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    if (input.fullName || input.preferredWeightUnit) {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.fullName ? { fullName: input.fullName } : {}),
          ...(input.preferredWeightUnit ? { preferredWeightUnit: input.preferredWeightUnit } : {}),
        },
      });
    }

    const profile = await tx.farmerProfile.upsert({
      where: { userId },
      create: {
        userId,
        farmOrFpoName: input.farmOrFpoName,
        isFpo: input.isFpo,
        state: input.state,
        district: input.district,
        village: input.village || null,
        addressLine: input.addressLine,
        pinCode: input.pinCode,
        landAreaAcres: input.landAreaAcres,
        farmingExperienceYears: input.farmingExperienceYears,
        primaryMillets: input.primaryMillets,
        identityReferenceLast4: input.identityReferenceLast4 || null,
        verificationConsentAt: now,
        verificationStatus: nextStatus,
        lastSubmittedAt: shouldLogSubmission ? now : null,
      },
      update: {
        farmOrFpoName: input.farmOrFpoName,
        isFpo: input.isFpo,
        state: input.state,
        district: input.district,
        village: input.village || null,
        addressLine: input.addressLine,
        pinCode: input.pinCode,
        landAreaAcres: input.landAreaAcres,
        farmingExperienceYears: input.farmingExperienceYears,
        primaryMillets: input.primaryMillets,
        ...(input.identityReferenceLast4
          ? { identityReferenceLast4: input.identityReferenceLast4 }
          : {}),
        verificationConsentAt: now,
        verificationStatus: nextStatus,
        ...(shouldLogSubmission ? { lastSubmittedAt: now } : {}),
        ...(isResubmission ? { resubmissionCount: { increment: 1 } } : {}),
      },
    });

    if (shouldLogSubmission) {
      await tx.verificationHistory.create({
        data: {
          targetUserId: userId,
          role: UserRole.FARMER,
          action: VerificationAction.SUBMITTED,
          previousStatus: currentStatus,
          newStatus: nextStatus,
          notes: isResubmission
            ? "Farmer profile updated and resubmitted for verification"
            : "Farmer onboarding profile submitted for verification",
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: isResubmission ? "FARMER_ONBOARDING_RESUBMITTED" : "FARMER_ONBOARDING_UPDATED",
        resource: "FarmerProfile",
        resourceId: profile.id,
        metadata: {
          state: profile.state,
          district: profile.district,
          verificationStatus: profile.verificationStatus,
        },
      },
    });

    return profile;
  });

  return sanitizeFarmerProfile(updated);
}

export async function updateBuyerOnboarding(userId: string, input: BuyerOnboardingInput) {
  const existing = await prisma.buyerProfile.findUnique({ where: { userId } });
  const currentStatus = existing?.verificationStatus ?? VerificationStatus.PENDING;
  const { nextStatus, shouldLogSubmission, isResubmission } = resolveNextStatus(
    currentStatus,
    input.submitForReview
  );

  const now = new Date();
  const maskedPan = input.panNumber ? maskPanNumber(input.panNumber) : existing?.panMasked ?? null;

  const updated = await prisma.$transaction(async (tx) => {
    if (input.fullName || input.preferredWeightUnit) {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.fullName ? { fullName: input.fullName } : {}),
          ...(input.preferredWeightUnit ? { preferredWeightUnit: input.preferredWeightUnit } : {}),
        },
      });
    }

    const profile = await tx.buyerProfile.upsert({
      where: { userId },
      create: {
        userId,
        organizationName: input.organizationName,
        buyerCategory: input.buyerCategory,
        gstin: input.gstin || null,
        fssaiNumber: input.fssaiNumber || null,
        panMasked: maskedPan,
        state: input.state,
        city: input.city,
        addressLine: input.addressLine,
        pinCode: input.pinCode,
        verificationConsentAt: now,
        verificationStatus: nextStatus,
        lastSubmittedAt: shouldLogSubmission ? now : null,
      },
      update: {
        organizationName: input.organizationName,
        buyerCategory: input.buyerCategory,
        gstin: input.gstin || null,
        fssaiNumber: input.fssaiNumber || null,
        panMasked: maskedPan,
        state: input.state,
        city: input.city,
        addressLine: input.addressLine,
        pinCode: input.pinCode,
        verificationConsentAt: now,
        verificationStatus: nextStatus,
        ...(shouldLogSubmission ? { lastSubmittedAt: now } : {}),
        ...(isResubmission ? { resubmissionCount: { increment: 1 } } : {}),
      },
    });

    if (shouldLogSubmission) {
      await tx.verificationHistory.create({
        data: {
          targetUserId: userId,
          role: UserRole.BUYER,
          action: VerificationAction.SUBMITTED,
          previousStatus: currentStatus,
          newStatus: nextStatus,
          notes: isResubmission
            ? "Buyer profile updated and resubmitted for verification"
            : "Buyer onboarding profile submitted for verification",
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: isResubmission ? "BUYER_ONBOARDING_RESUBMITTED" : "BUYER_ONBOARDING_UPDATED",
        resource: "BuyerProfile",
        resourceId: profile.id,
        metadata: {
          buyerCategory: profile.buyerCategory,
          state: profile.state,
          verificationStatus: profile.verificationStatus,
        },
      },
    });

    return profile;
  });

  return updated;
}

export async function updateLogisticsOnboarding(userId: string, input: LogisticsOnboardingInput) {
  const existing = await prisma.logisticsProfile.findUnique({ where: { userId } });
  const currentStatus = existing?.verificationStatus ?? VerificationStatus.PENDING;
  const { nextStatus, shouldLogSubmission, isResubmission } = resolveNextStatus(
    currentStatus,
    input.submitForReview
  );

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    if (input.fullName) {
      await tx.user.update({
        where: { id: userId },
        data: { fullName: input.fullName },
      });
    }

    const profile = await tx.logisticsProfile.upsert({
      where: { userId },
      create: {
        userId,
        companyName: input.companyName,
        fleetSize: input.fleetSize,
        serviceStates: input.serviceStates,
        vehicleTypes: input.vehicleTypes,
        registrationNumber: input.registrationNumber || null,
        addressLine: input.addressLine,
        pinCode: input.pinCode,
        verificationConsentAt: now,
        verificationStatus: nextStatus,
        lastSubmittedAt: shouldLogSubmission ? now : null,
      },
      update: {
        companyName: input.companyName,
        fleetSize: input.fleetSize,
        serviceStates: input.serviceStates,
        vehicleTypes: input.vehicleTypes,
        registrationNumber: input.registrationNumber || null,
        addressLine: input.addressLine,
        pinCode: input.pinCode,
        verificationConsentAt: now,
        verificationStatus: nextStatus,
        ...(shouldLogSubmission ? { lastSubmittedAt: now } : {}),
        ...(isResubmission ? { resubmissionCount: { increment: 1 } } : {}),
      },
    });

    if (shouldLogSubmission) {
      await tx.verificationHistory.create({
        data: {
          targetUserId: userId,
          role: UserRole.LOGISTICS_PARTNER,
          action: VerificationAction.SUBMITTED,
          previousStatus: currentStatus,
          newStatus: nextStatus,
          notes: isResubmission
            ? "Logistics partner profile updated and resubmitted for verification"
            : "Logistics partner onboarding profile submitted for verification",
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: isResubmission ? "LOGISTICS_ONBOARDING_RESUBMITTED" : "LOGISTICS_ONBOARDING_UPDATED",
        resource: "LogisticsProfile",
        resourceId: profile.id,
        metadata: {
          fleetSize: profile.fleetSize,
          verificationStatus: profile.verificationStatus,
        },
      },
    });

    return profile;
  });

  return updated;
}
