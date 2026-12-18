import crypto from "node:crypto";
import {
  CultivationPractice,
  MalwareScanStatus,
  QualityCertificationStatus,
  TraceabilityStage,
  UserRole,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  computeSha256,
  decryptBufferAtRest,
  detectAllowedFileSignature,
  encryptBufferAtRest,
  readEncryptedFile,
  sanitizeDownloadFilename,
  secureDeleteEncryptedFile,
  writeEncryptedFile,
} from "../../utils/fileSecurity";
import { scanDocumentBuffer } from "../../utils/malwareScanner";
import type { AdminQualityDecisionInput, SubmitQualityCertInput } from "./quality.schema";

const safeQualityCertSelect = {
  id: true,
  batchId: true,
  moisturePercent: true,
  grainPurityPercent: true,
  foreignMatterPercent: true,
  grainGrade: true,
  inspectionDate: true,
  labName: true,
  certificationRef: true,
  isOrganicCert: true,
  reportOriginalName: true,
  reportMimeType: true,
  reportFileSizeBytes: true,
  reportSha256: true,
  status: true,
  adminRemarks: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
};

export async function submitQualityCertification(
  userId: string,
  input: SubmitQualityCertInput,
  file?: Express.Multer.File
) {
  if (!file) {
    throw new AppError(
      "Supporting quality inspection report file (PDF, JPEG, or PNG) is required.",
      400,
      "QUALITY_REPORT_REQUIRED"
    );
  }

  const batch = await prisma.inventoryBatch.findUnique({
    where: { id: input.batchId },
    include: {
      farmerProfile: { select: { userId: true, district: true, state: true } },
      cropListing: { select: { id: true, cultivationPractice: true } },
    },
  });

  if (!batch) {
    throw new AppError("Inventory batch not found", 404, "BATCH_NOT_FOUND");
  }

  if (batch.farmerProfile.userId !== userId) {
    throw new AppError(
      "You can only submit quality certifications for your own batches",
      403,
      "FORBIDDEN"
    );
  }

  const sig = detectAllowedFileSignature(file.buffer, file.mimetype);
  const scanResult = await scanDocumentBuffer(file.buffer);
  if (scanResult.status !== MalwareScanStatus.CLEAN) {
    throw new AppError(
      `Quality report failed security scan: ${scanResult.details}`,
      422,
      "MALWARE_DETECTED"
    );
  }

  const reportSha256 = computeSha256(file.buffer);
  const { ciphertext, ivHex, authTagHex } = encryptBufferAtRest(file.buffer);
  const reportStorageKey = `${crypto.randomUUID()}.enc`;

  await writeEncryptedFile(reportStorageKey, ciphertext);

  try {
    const cert = await prisma.$transaction(async (tx) => {
      const created = await tx.qualityCertification.create({
        data: {
          batchId: batch.id,
          submittedById: userId,
          moisturePercent: input.moisturePercent,
          grainPurityPercent: input.grainPurityPercent,
          foreignMatterPercent: input.foreignMatterPercent,
          grainGrade: input.grainGrade,
          inspectionDate: input.inspectionDate,
          labName: input.labName,
          certificationRef: input.certificationRef,
          isOrganicCert: input.isOrganicCert,
          reportStorageKey,
          reportOriginalName: sanitizeDownloadFilename(file.originalname),
          reportMimeType: sig.mime,
          reportFileSizeBytes: file.size,
          reportSha256,
          reportIv: ivHex,
          reportTag: authTagHex,
          status: QualityCertificationStatus.UNDER_REVIEW,
        },
        select: safeQualityCertSelect,
      });

      await tx.batchTraceabilityEvent.create({
        data: {
          batchId: batch.id,
          stage: TraceabilityStage.QUALITY_TESTED,
          title: `Lab Quality Report Submitted (${input.labName})`,
          location: `${batch.farmerProfile.district}, ${batch.farmerProfile.state}`,
          details: `Ref: ${input.certificationRef} • Moisture ${input.moisturePercent}%, Purity ${input.grainPurityPercent}%`,
          isPublic: true,
          recordedById: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: "QUALITY_CERTIFICATION_SUBMITTED",
          resource: "QualityCertification",
          resourceId: created.id,
          metadata: { batchId: batch.id, labName: input.labName, isOrganicCert: input.isOrganicCert },
        },
      });

      return created;
    });

    return cert;
  } catch (err) {
    await secureDeleteEncryptedFile(reportStorageKey);
    throw err;
  }
}

export async function listFarmerQualityCertifications(userId: string) {
  return prisma.qualityCertification.findMany({
    where: { submittedById: userId },
    select: {
      ...safeQualityCertSelect,
      batch: {
        select: {
          id: true,
          batchCode: true,
          cropListing: { select: { title: true, milletType: true, varietyName: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function listAdminQualityCertifications(status?: QualityCertificationStatus) {
  return prisma.qualityCertification.findMany({
    where: status ? { status } : undefined,
    select: {
      ...safeQualityCertSelect,
      submittedBy: {
        select: { id: true, fullName: true, email: true },
      },
      batch: {
        select: {
          id: true,
          batchCode: true,
          farmerProfile: { select: { farmOrFpoName: true, state: true, district: true } },
          cropListing: {
            select: {
              id: true,
              title: true,
              milletType: true,
              varietyName: true,
              cultivationPractice: true,
              organicVerified: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function reviewQualityCertification(
  certId: string,
  adminUserId: string,
  input: AdminQualityDecisionInput
) {
  const existing = await prisma.qualityCertification.findUnique({
    where: { id: certId },
    include: {
      batch: {
        include: {
          farmerProfile: { select: { district: true, state: true } },
          cropListing: { select: { id: true } },
        },
      },
    },
  });

  if (!existing) {
    throw new AppError("Quality certification record not found", 404, "CERT_NOT_FOUND");
  }

  const nextStatus =
    input.decision === "APPROVE"
      ? QualityCertificationStatus.APPROVED
      : QualityCertificationStatus.REJECTED;

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.qualityCertification.update({
      where: { id: certId },
      data: {
        status: nextStatus,
        reviewedById: adminUserId,
        reviewedAt: new Date(),
        adminRemarks: input.adminRemarks || null,
      },
      select: safeQualityCertSelect,
    });

    if (nextStatus === QualityCertificationStatus.APPROVED) {
      if (existing.isOrganicCert) {
        await tx.cropListing.update({
          where: { id: existing.batch.cropListing.id },
          data: {
            organicVerified: true,
            cultivationPractice: CultivationPractice.ORGANIC_VERIFIED,
          },
        });
      }

      await tx.batchTraceabilityEvent.create({
        data: {
          batchId: existing.batchId,
          stage: TraceabilityStage.QUALITY_CERTIFIED,
          title: `Quality Verified (${existing.grainGrade.replace(/_/g, " ")})`,
          location: `${existing.batch.farmerProfile.district}, ${existing.batch.farmerProfile.state}`,
          details: `Verified by MilletConnect Compliance • Lab: ${existing.labName} • Ref: ${existing.certificationRef}`,
          isPublic: true,
          recordedById: adminUserId,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: `ADMIN_QUALITY_${input.decision}`,
        resource: "QualityCertification",
        resourceId: certId,
        metadata: { batchId: existing.batchId, nextStatus },
      },
    });

    return saved;
  });

  return updated;
}

export async function downloadQualityReport(
  certId: string,
  requesterId: string,
  requesterRole: UserRole
) {
  const cert = await prisma.qualityCertification.findUnique({
    where: { id: certId },
    include: {
      batch: {
        include: { farmerProfile: { select: { userId: true } } },
      },
    },
  });

  if (!cert || !cert.reportStorageKey || !cert.reportIv || !cert.reportTag) {
    throw new AppError("Quality report attachment not found", 404, "REPORT_NOT_FOUND");
  }

  if (requesterRole !== UserRole.ADMIN && cert.batch.farmerProfile.userId !== requesterId) {
    throw new AppError("You are not authorized to download this quality report", 403, "FORBIDDEN");
  }

  const ciphertext = await readEncryptedFile(cert.reportStorageKey);
  const plaintext = decryptBufferAtRest(ciphertext, cert.reportIv, cert.reportTag);

  if (cert.reportSha256 && computeSha256(plaintext) !== cert.reportSha256) {
    throw new AppError("Quality report integrity verification failed", 500, "INTEGRITY_MISMATCH");
  }

  await prisma.auditLog.create({
    data: {
      actorId: requesterId,
      action: "QUALITY_REPORT_DOWNLOADED",
      resource: "QualityCertification",
      resourceId: certId,
    },
  });

  return {
    buffer: plaintext,
    mimeType: cert.reportMimeType || "application/pdf",
    fileName: sanitizeDownloadFilename(cert.reportOriginalName || "quality-report.pdf"),
  };
}
