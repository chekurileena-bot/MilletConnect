import crypto from "node:crypto";
import { KycDocumentType, Prisma, VerificationStatus } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";

function getBankEncryptionKey(): Buffer {
  const explicitKey = env.BANK_ACCOUNT_ENCRYPTION_KEY.trim();
  if (
    (env.APP_ENV === "staging" || env.APP_ENV === "production") &&
    !explicitKey
  ) {
    throw new AppError(
      "BANK_ACCOUNT_ENCRYPTION_KEY must be explicitly configured in staging and production",
      500,
      "MISSING_BANK_ENCRYPTION_KEY"
    );
  }
  const hex = (explicitKey || env.KYC_ENCRYPTION_KEY).trim();
  return Buffer.from(hex, "hex");
}

function encryptAccountNumber(accountNumber: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getBankEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(accountNumber, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertextHex: ciphertext.toString("hex"),
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
  };
}

function decryptAccountNumber(
  ciphertextHex: string,
  ivHex: string,
  authTagHex: string
): string {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getBankEncryptionKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

function computeAccountFingerprint(accountNumber: string, ifscCode: string): string {
  return crypto
    .createHmac("sha256", getBankEncryptionKey())
    .update(`${ifscCode.toUpperCase()}|${accountNumber}`)
    .digest("hex");
}

export function sanitizeBankAccount(account: {
  id: string;
  farmerProfileId: string;
  accountHolderName: string;
  bankName: string;
  ifscCode: string;
  accountNumberLast4: string;
  consentAcceptedAt: Date;
  payoutBeneficiaryId: string | null;
  cancelledChequeDocId: string | null;
  verificationStatus: VerificationStatus;
  verificationNotes: string | null;
  verifiedAt: Date | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: account.id,
    farmerProfileId: account.farmerProfileId,
    accountHolderName: account.accountHolderName,
    bankName: account.bankName,
    ifscCode: account.ifscCode,
    maskedAccountNumber: `XXXXXX${account.accountNumberLast4}`,
    accountNumberLast4: account.accountNumberLast4,
    consentAcceptedAt: account.consentAcceptedAt,
    payoutBeneficiaryId: account.payoutBeneficiaryId,
    cancelledChequeDocId: account.cancelledChequeDocId,
    verificationStatus: account.verificationStatus,
    verificationNotes: account.verificationNotes,
    verifiedAt: account.verifiedAt,
    isDefault: account.isDefault,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

export async function submitFarmerBankAccount(
  farmerUserId: string,
  input: {
    accountHolderName: string;
    bankName: string;
    ifscCode: string;
    accountNumber: string;
    confirmAccountNumber?: string;
    cancelledChequeDocId?: string;
    isDefault?: boolean;
    consentAccepted: true;
  }
) {
  if (input.confirmAccountNumber && input.confirmAccountNumber !== input.accountNumber) {
    throw new AppError(
      "Bank account number and confirmation do not match",
      400,
      "ACCOUNT_NUMBER_MISMATCH"
    );
  }

  const normalizedIfsc = input.ifscCode.trim().toUpperCase();
  const cleanAccountNumber = input.accountNumber.trim();
  const last4 = cleanAccountNumber.slice(-4);
  const fingerprintHash = computeAccountFingerprint(cleanAccountNumber, normalizedIfsc);
  const encrypted = encryptAccountNumber(cleanAccountNumber);

  const created = await prisma.$transaction(async (tx) => {
    const profile = await tx.farmerProfile.findUnique({
      where: { userId: farmerUserId },
    });
    if (!profile) {
      throw new AppError("Complete your Farmer onboarding profile first", 404, "PROFILE_NOT_FOUND");
    }

    if (input.cancelledChequeDocId) {
      const chequeDoc = await tx.kycDocument.findUnique({
        where: { id: input.cancelledChequeDocId },
      });
      if (
        !chequeDoc ||
        chequeDoc.userId !== farmerUserId ||
        chequeDoc.documentType !== KycDocumentType.BANK_CANCELLED_CHEQUE
      ) {
        throw new AppError(
          "Cancelled cheque reference must belong to your own uploaded BANK_CANCELLED_CHEQUE KYC document",
          400,
          "INVALID_CHEQUE_DOCUMENT"
        );
      }
    }

    if (input.isDefault !== false) {
      await tx.farmerBankAccount.updateMany({
        where: { farmerProfileId: profile.id, isDefault: true },
        data: { isDefault: false },
      });
    }

    let account;
    try {
      account = await tx.farmerBankAccount.create({
        data: {
          farmerProfileId: profile.id,
          accountHolderName: input.accountHolderName.trim(),
          bankName: input.bankName.trim(),
          ifscCode: normalizedIfsc,
          accountNumberCiphertext: encrypted.ciphertextHex,
          accountNumberIv: encrypted.ivHex,
          accountNumberAuthTag: encrypted.authTagHex,
          accountNumberLast4: last4,
          accountFingerprintHash: fingerprintHash,
          consentAcceptedAt: new Date(),
          cancelledChequeDocId: input.cancelledChequeDocId ?? null,
          verificationStatus: VerificationStatus.PENDING,
          isDefault: input.isDefault !== false,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new AppError(
          "This bank account & IFSC combination is already registered on your profile",
          409,
          "DUPLICATE_BANK_ACCOUNT"
        );
      }
      throw err;
    }

    await tx.auditLog.create({
      data: {
        actorId: farmerUserId,
        action: "FARMER_BANK_ACCOUNT_SUBMITTED",
        resource: "FarmerBankAccount",
        resourceId: account.id,
        metadata: {
          farmerProfileId: profile.id,
          ifscCode: normalizedIfsc,
          maskedLast4: `XXXXXX${last4}`,
        },
      },
    });

    return account;
  });

  return sanitizeBankAccount(created);
}

export async function listFarmerOwnBankAccounts(farmerUserId: string) {
  const profile = await prisma.farmerProfile.findUnique({
    where: { userId: farmerUserId },
    select: { id: true },
  });
  if (!profile) {
    throw new AppError("Farmer profile not found", 404, "PROFILE_NOT_FOUND");
  }

  const rows = await prisma.farmerBankAccount.findMany({
    where: { farmerProfileId: profile.id },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });

  return rows.map(sanitizeBankAccount);
}

export async function listAdminBankAccounts(status?: VerificationStatus) {
  const rows = await prisma.farmerBankAccount.findMany({
    where: status ? { verificationStatus: status } : {},
    include: {
      farmerProfile: {
        select: {
          id: true,
          farmOrFpoName: true,
          verificationStatus: true,
          state: true,
          district: true,
          user: { select: { id: true, fullName: true } },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 50,
  });

  return rows.map((row) => ({
    ...sanitizeBankAccount(row),
    farmerProfile: row.farmerProfile,
  }));
}

export async function adminVerifyFarmerBankAccount(
  adminUserId: string,
  bankAccountId: string,
  input: { decision: "VERIFIED" | "REJECTED"; verificationNotes: string }
) {
  const updated = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "FarmerBankAccount" WHERE id = ${bankAccountId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Farmer bank account not found", 404, "BANK_ACCOUNT_NOT_FOUND");
    }

    const existing = await tx.farmerBankAccount.findUniqueOrThrow({
      where: { id: bankAccountId },
      include: {
        farmerProfile: { select: { userId: true, farmOrFpoName: true } },
      },
    });

    if (existing.farmerProfile.userId === adminUserId) {
      throw new AppError(
        "Requester cannot verify their own bank account",
        403,
        "SELF_VERIFICATION_FORBIDDEN"
      );
    }

    const saved = await tx.farmerBankAccount.update({
      where: { id: bankAccountId },
      data: {
        verificationStatus: input.decision,
        verificationNotes: input.verificationNotes.trim(),
        verifiedById: adminUserId,
        verifiedAt: new Date(),
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action:
          input.decision === VerificationStatus.VERIFIED
            ? "FARMER_BANK_ACCOUNT_VERIFIED"
            : "FARMER_BANK_ACCOUNT_REJECTED",
        resource: "FarmerBankAccount",
        resourceId: saved.id,
        metadata: {
          ifscCode: saved.ifscCode,
          maskedLast4: `XXXXXX${saved.accountNumberLast4}`,
          notes: input.verificationNotes.trim(),
        },
      },
    });

    return saved;
  });

  return sanitizeBankAccount(updated);
}

/**
 * Internal server-only decryption strictly for outbound PayoutGatewayAdapter calls.
 * Never expose return values on HTTP responses, AuditLog, or notifications.
 */
export async function getVerifiedPayoutBeneficiaryForExecution(bankAccountId: string) {
  const account = await prisma.farmerBankAccount.findUnique({
    where: { id: bankAccountId },
    include: { farmerProfile: { select: { verificationStatus: true, farmOrFpoName: true } } },
  });
  if (!account) {
    throw new AppError("Linked bank account not found", 404, "BANK_ACCOUNT_NOT_FOUND");
  }
  if (account.verificationStatus !== VerificationStatus.VERIFIED) {
    throw new AppError(
      "Cannot execute payout to an unverified farmer bank account",
      409,
      "UNVERIFIED_BANK_ACCOUNT"
    );
  }
  if (account.farmerProfile.verificationStatus !== VerificationStatus.VERIFIED) {
    throw new AppError(
      "Farmer KYC verification is not VERIFIED",
      409,
      "FARMER_NOT_VERIFIED"
    );
  }

  return {
    accountId: account.id,
    beneficiaryName: account.accountHolderName,
    bankName: account.bankName,
    ifscCode: account.ifscCode,
    accountNumber: decryptAccountNumber(
      account.accountNumberCiphertext,
      account.accountNumberIv,
      account.accountNumberAuthTag
    ),
    payoutBeneficiaryId: account.payoutBeneficiaryId,
  };
}
