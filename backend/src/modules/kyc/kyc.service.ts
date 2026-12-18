import crypto from "node:crypto";
import { KycDocumentType, MalwareScanStatus, UserRole, VerificationStatus } from "@prisma/client";
import { env } from "../../config/env";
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

const ROLE_ALLOWED_DOC_TYPES: Record<UserRole, KycDocumentType[]> = {
  FARMER: [
    KycDocumentType.FPO_REGISTRATION,
    KycDocumentType.LAND_RECORD_7_12,
    KycDocumentType.BANK_CANCELLED_CHEQUE,
    KycDocumentType.FARMER_DECLARATION,
    KycDocumentType.PAN_CARD_MASKED,
  ],
  BUYER: [
    KycDocumentType.GST_CERTIFICATE,
    KycDocumentType.FSSAI_LICENSE,
    KycDocumentType.INCORPORATION_CERTIFICATE,
    KycDocumentType.PAN_CARD_MASKED,
  ],
  LOGISTICS_PARTNER: [
    KycDocumentType.VEHICLE_RC,
    KycDocumentType.TRANSPORT_LICENSE,
    KycDocumentType.INSURANCE_CERTIFICATE,
    KycDocumentType.GST_CERTIFICATE,
    KycDocumentType.PAN_CARD_MASKED,
  ],
  ADMIN: [],
};

const safeDocumentSelect = {
  id: true,
  userId: true,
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

export async function uploadKycDocument(params: {
  userId: string;
  role: UserRole;
  documentType: KycDocumentType;
  maskedIdentifier?: string;
  file: Express.Multer.File;
}) {
  const { userId, role, documentType, maskedIdentifier, file } = params;

  const allowedTypes = ROLE_ALLOWED_DOC_TYPES[role] ?? [];
  if (!allowedTypes.includes(documentType)) {
    throw new AppError(
      `Document type ${documentType} is not applicable for role ${role}.`,
      400,
      "INVALID_DOCUMENT_TYPE"
    );
  }

  // 1. Validate magic bytes & MIME match
  const signature = detectAllowedFileSignature(file.buffer, file.mimetype);

  // 2. Malware scan before document enters review workflow
  const scanResult = await scanDocumentBuffer(file.buffer);
  if (scanResult.status !== MalwareScanStatus.CLEAN) {
    await prisma.auditLog.create({
      data: {
        actorId: userId,
        action: "KYC_MALWARE_BLOCKED",
        resource: "KycDocument",
        metadata: {
          documentType,
          scanStatus: scanResult.status,
          scanDetails: scanResult.details,
        },
      },
    });
    throw new AppError(
      `Uploaded file failed security scan: ${scanResult.details}`,
      422,
      "MALWARE_DETECTED"
    );
  }

  // 3. Compute SHA-256 checksum & encrypt at rest (AES-256-GCM)
  const sha256Checksum = computeSha256(file.buffer);
  const { ciphertext, ivHex, authTagHex } = encryptBufferAtRest(file.buffer);
  const storageKey = `${crypto.randomUUID()}.enc`;

  await writeEncryptedFile(storageKey, ciphertext);

  const retentionUntil = new Date(Date.now() + env.KYC_RETENTION_DAYS * 24 * 60 * 60 * 1000);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const doc = await tx.kycDocument.create({
        data: {
          userId,
          role,
          documentType,
          maskedIdentifier: maskedIdentifier || null,
          storageKey,
          originalFileName: sanitizeDownloadFilename(file.originalname),
          mimeType: signature.mime,
          fileSizeBytes: file.size,
          sha256Checksum,
          encryptionIv: ivHex,
          encryptionTag: authTagHex,
          scanStatus: scanResult.status,
          scanDetails: scanResult.details,
          status: VerificationStatus.UNDER_REVIEW,
          retentionUntil,
        },
        select: safeDocumentSelect,
      });

      await tx.auditLog.create({
        data: {
          actorId: userId,
          action: "KYC_DOCUMENT_UPLOADED",
          resource: "KycDocument",
          resourceId: doc.id,
          metadata: {
            documentType,
            mimeType: signature.mime,
            fileSizeBytes: file.size,
            sha256Checksum,
          },
        },
      });

      return doc;
    });

    return created;
  } catch (err) {
    await secureDeleteEncryptedFile(storageKey);
    throw err;
  }
}

export async function listUserKycDocuments(userId: string) {
  return prisma.kycDocument.findMany({
    where: { userId, deletedAt: null },
    select: safeDocumentSelect,
    orderBy: { uploadedAt: "desc" },
  });
}

export async function downloadKycDocument(params: {
  documentId: string;
  requesterId: string;
  requesterRole: UserRole;
}) {
  const doc = await prisma.kycDocument.findUnique({
    where: { id: params.documentId },
  });

  if (!doc || doc.deletedAt) {
    throw new AppError("KYC document not found", 404, "DOCUMENT_NOT_FOUND");
  }

  // Strict authorization: owner OR Admin only
  if (params.requesterRole !== UserRole.ADMIN && doc.userId !== params.requesterId) {
    await prisma.auditLog.create({
      data: {
        actorId: params.requesterId,
        action: "KYC_UNAUTHORIZED_DOWNLOAD_ATTEMPT",
        resource: "KycDocument",
        resourceId: doc.id,
      },
    });
    throw new AppError("You are not authorized to access this document", 403, "FORBIDDEN");
  }

  if (doc.scanStatus !== MalwareScanStatus.CLEAN) {
    throw new AppError("Document is quarantined and cannot be downloaded", 403, "DOCUMENT_QUARANTINED");
  }

  const ciphertext = await readEncryptedFile(doc.storageKey);
  const plaintext = decryptBufferAtRest(ciphertext, doc.encryptionIv, doc.encryptionTag);

  if (computeSha256(plaintext) !== doc.sha256Checksum) {
    throw new AppError("Document integrity verification failed", 500, "INTEGRITY_MISMATCH");
  }

  await prisma.auditLog.create({
    data: {
      actorId: params.requesterId,
      action: "KYC_DOCUMENT_DOWNLOADED",
      resource: "KycDocument",
      resourceId: doc.id,
      metadata: {
        requesterRole: params.requesterRole,
        ownerId: doc.userId,
      },
    },
  });

  return {
    buffer: plaintext,
    mimeType: doc.mimeType,
    fileName: sanitizeDownloadFilename(doc.originalFileName),
  };
}

export async function deleteKycDocument(params: {
  documentId: string;
  requesterId: string;
  requesterRole: UserRole;
}) {
  const doc = await prisma.kycDocument.findUnique({
    where: { id: params.documentId },
  });

  if (!doc || doc.deletedAt) {
    throw new AppError("KYC document not found", 404, "DOCUMENT_NOT_FOUND");
  }

  if (params.requesterRole !== UserRole.ADMIN && doc.userId !== params.requesterId) {
    throw new AppError("You are not authorized to delete this document", 403, "FORBIDDEN");
  }

  if (doc.status === VerificationStatus.VERIFIED && params.requesterRole !== UserRole.ADMIN) {
    throw new AppError("Verified documents cannot be deleted by applicant", 400, "CANNOT_DELETE_VERIFIED");
  }

  await secureDeleteEncryptedFile(doc.storageKey);

  await prisma.$transaction([
    prisma.kycDocument.update({
      where: { id: doc.id },
      data: { deletedAt: new Date() },
    }),
    prisma.auditLog.create({
      data: {
        actorId: params.requesterId,
        action: "KYC_DOCUMENT_DELETED",
        resource: "KycDocument",
        resourceId: doc.id,
      },
    }),
  ]);
}

export async function purgeExpiredKycDocuments(): Promise<number> {
  const expired = await prisma.kycDocument.findMany({
    where: {
      deletedAt: null,
      retentionUntil: { lte: new Date() },
    },
    select: { id: true, storageKey: true },
  });

  let purged = 0;
  for (const doc of expired) {
    await secureDeleteEncryptedFile(doc.storageKey);
    await prisma.kycDocument.update({
      where: { id: doc.id },
      data: { deletedAt: new Date() },
    });
    purged += 1;
  }
  return purged;
}
