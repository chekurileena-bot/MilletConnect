import { Prisma, UserRole, VerificationAction, VerificationStatus } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { maskLast4 } from "../../utils/masking";
import type { AdminVerificationDecisionInput, ListVerificationsQuery } from "./admin.schema";

function resolveProfileSummary(user: {
  role: UserRole;
  farmerProfile: {
    farmOrFpoName: string;
    state: string;
    district: string;
    verificationStatus: VerificationStatus;
    resubmissionCount: number;
    lastSubmittedAt: Date | null;
  } | null;
  buyerProfile: {
    organizationName: string;
    state: string;
    city: string;
    verificationStatus: VerificationStatus;
    resubmissionCount: number;
    lastSubmittedAt: Date | null;
  } | null;
  logisticsProfile: {
    companyName: string;
    serviceStates: string[];
    verificationStatus: VerificationStatus;
    resubmissionCount: number;
    lastSubmittedAt: Date | null;
  } | null;
}) {
  if (user.role === UserRole.FARMER && user.farmerProfile) {
    return {
      entityName: user.farmerProfile.farmOrFpoName,
      location: `${user.farmerProfile.district}, ${user.farmerProfile.state}`,
      verificationStatus: user.farmerProfile.verificationStatus,
      resubmissionCount: user.farmerProfile.resubmissionCount,
      lastSubmittedAt: user.farmerProfile.lastSubmittedAt,
    };
  }
  if (user.role === UserRole.BUYER && user.buyerProfile) {
    return {
      entityName: user.buyerProfile.organizationName,
      location: `${user.buyerProfile.city}, ${user.buyerProfile.state}`,
      verificationStatus: user.buyerProfile.verificationStatus,
      resubmissionCount: user.buyerProfile.resubmissionCount,
      lastSubmittedAt: user.buyerProfile.lastSubmittedAt,
    };
  }
  if (user.role === UserRole.LOGISTICS_PARTNER && user.logisticsProfile) {
    return {
      entityName: user.logisticsProfile.companyName,
      location: user.logisticsProfile.serviceStates.slice(0, 2).join(", ") || "Pan-India",
      verificationStatus: user.logisticsProfile.verificationStatus,
      resubmissionCount: user.logisticsProfile.resubmissionCount,
      lastSubmittedAt: user.logisticsProfile.lastSubmittedAt,
    };
  }
  return null;
}

export async function listVerificationApplications(query: ListVerificationsQuery) {
  const allowedRoles: UserRole[] = query.role
    ? [query.role]
    : [UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER];

  const where: Prisma.UserWhereInput = {
    role: { in: allowedRoles },
  };

  if (query.search) {
    const q = query.search;
    where.OR = [
      { fullName: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { farmerProfile: { is: { farmOrFpoName: { contains: q, mode: "insensitive" } } } },
      { buyerProfile: { is: { organizationName: { contains: q, mode: "insensitive" } } } },
      { logisticsProfile: { is: { companyName: { contains: q, mode: "insensitive" } } } },
    ];
  }

  if (query.status) {
    where.AND = [
      {
        OR: [
          { farmerProfile: { is: { verificationStatus: query.status } } },
          { buyerProfile: { is: { verificationStatus: query.status } } },
          { logisticsProfile: { is: { verificationStatus: query.status } } },
        ],
      },
    ];
  }

  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      createdAt: true,
      farmerProfile: {
        select: {
          farmOrFpoName: true,
          state: true,
          district: true,
          verificationStatus: true,
          resubmissionCount: true,
          lastSubmittedAt: true,
        },
      },
      buyerProfile: {
        select: {
          organizationName: true,
          state: true,
          city: true,
          verificationStatus: true,
          resubmissionCount: true,
          lastSubmittedAt: true,
        },
      },
      logisticsProfile: {
        select: {
          companyName: true,
          serviceStates: true,
          verificationStatus: true,
          resubmissionCount: true,
          lastSubmittedAt: true,
        },
      },
      _count: {
        select: {
          kycDocuments: { where: { deletedAt: null } },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return users
    .map((u) => {
      const summary = resolveProfileSummary(u);
      if (!summary) return null;
      return {
        userId: u.id,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone,
        role: u.role,
        entityName: summary.entityName,
        location: summary.location,
        verificationStatus: summary.verificationStatus,
        resubmissionCount: summary.resubmissionCount,
        lastSubmittedAt: summary.lastSubmittedAt,
        documentCount: u._count.kycDocuments,
        createdAt: u.createdAt,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

export async function getVerificationApplicationDetail(targetUserId: string) {
  const user = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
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
        select: {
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
        },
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
              email: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!user || user.role === UserRole.ADMIN) {
    throw new AppError("Applicant not found", 404, "APPLICANT_NOT_FOUND");
  }

  return {
    applicant: {
      ...user,
      farmerProfile: user.farmerProfile
        ? {
            ...user.farmerProfile,
            identityReferenceMasked: maskLast4(user.farmerProfile.identityReferenceLast4),
          }
        : null,
    },
  };
}

export async function applyVerificationDecision(params: {
  targetUserId: string;
  adminUserId: string;
  input: AdminVerificationDecisionInput;
}) {
  const { targetUserId, adminUserId, input } = params;

  const user = await prisma.user.findUnique({
    where: { id: targetUserId },
    include: {
      farmerProfile: true,
      buyerProfile: true,
      logisticsProfile: true,
    },
  });

  if (!user || user.role === UserRole.ADMIN) {
    throw new AppError("Applicant not found", 404, "APPLICANT_NOT_FOUND");
  }

  const currentStatus =
    user.role === UserRole.FARMER
      ? user.farmerProfile?.verificationStatus
      : user.role === UserRole.BUYER
        ? user.buyerProfile?.verificationStatus
        : user.logisticsProfile?.verificationStatus;

  if (!currentStatus) {
    throw new AppError("Applicant profile has not been initialized yet", 400, "PROFILE_MISSING");
  }

  const newStatus =
    input.decision === "APPROVE" ? VerificationStatus.VERIFIED : VerificationStatus.REJECTED;

  const historyAction =
    input.decision === "APPROVE"
      ? VerificationAction.APPROVED
      : input.decision === "REQUEST_RESUBMISSION"
        ? VerificationAction.RESUBMISSION_REQUESTED
        : VerificationAction.REJECTED;

  const combinedNotes = [input.reason, input.notes].filter(Boolean).join(" — ") || null;
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    if (user.role === UserRole.FARMER) {
      await tx.farmerProfile.update({
        where: { userId: targetUserId },
        data: {
          verificationStatus: newStatus,
          verificationNotes: combinedNotes,
          reviewedById: adminUserId,
          verifiedAt: newStatus === VerificationStatus.VERIFIED ? now : null,
        },
      });
    } else if (user.role === UserRole.BUYER) {
      await tx.buyerProfile.update({
        where: { userId: targetUserId },
        data: {
          verificationStatus: newStatus,
          verificationNotes: combinedNotes,
          reviewedById: adminUserId,
          verifiedAt: newStatus === VerificationStatus.VERIFIED ? now : null,
        },
      });
    } else if (user.role === UserRole.LOGISTICS_PARTNER) {
      await tx.logisticsProfile.update({
        where: { userId: targetUserId },
        data: {
          verificationStatus: newStatus,
          verificationNotes: combinedNotes,
          reviewedById: adminUserId,
          verifiedAt: newStatus === VerificationStatus.VERIFIED ? now : null,
        },
      });
    }

    await tx.kycDocument.updateMany({
      where: { userId: targetUserId, deletedAt: null },
      data: { status: newStatus },
    });

    const historyEntry = await tx.verificationHistory.create({
      data: {
        targetUserId,
        reviewerId: adminUserId,
        role: user.role,
        action: historyAction,
        previousStatus: currentStatus,
        newStatus,
        reason: input.reason || null,
        notes: input.notes || null,
      },
      include: {
        reviewer: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: `ADMIN_VERIFICATION_${input.decision}`,
        resource: "User",
        resourceId: targetUserId,
        metadata: {
          targetRole: user.role,
          previousStatus: currentStatus,
          newStatus,
          reason: input.reason || null,
        },
      },
    });

    return {
      userId: targetUserId,
      role: user.role,
      previousStatus: currentStatus,
      newStatus,
      historyEntry,
    };
  });

  return result;
}
