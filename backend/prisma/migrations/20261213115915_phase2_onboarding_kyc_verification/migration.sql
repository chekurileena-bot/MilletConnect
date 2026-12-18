-- CreateEnum
CREATE TYPE "KycDocumentType" AS ENUM ('FPO_REGISTRATION', 'LAND_RECORD_7_12', 'BANK_CANCELLED_CHEQUE', 'FARMER_DECLARATION', 'GST_CERTIFICATE', 'FSSAI_LICENSE', 'INCORPORATION_CERTIFICATE', 'PAN_CARD_MASKED', 'VEHICLE_RC', 'TRANSPORT_LICENSE', 'INSURANCE_CERTIFICATE');

-- CreateEnum
CREATE TYPE "VerificationAction" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'RESUBMISSION_REQUESTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MalwareScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED', 'FAILED');

-- AlterTable
ALTER TABLE "BuyerProfile" ADD COLUMN     "addressLine" TEXT,
ADD COLUMN     "fssaiNumber" TEXT,
ADD COLUMN     "lastSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "panMasked" TEXT,
ADD COLUMN     "pinCode" TEXT,
ADD COLUMN     "resubmissionCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "verificationConsentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "FarmerProfile" ADD COLUMN     "addressLine" TEXT,
ADD COLUMN     "farmingExperienceYears" INTEGER,
ADD COLUMN     "identityReferenceLast4" TEXT,
ADD COLUMN     "lastSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "pinCode" TEXT,
ADD COLUMN     "resubmissionCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "verificationConsentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "LogisticsProfile" ADD COLUMN     "addressLine" TEXT,
ADD COLUMN     "lastSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "pinCode" TEXT,
ADD COLUMN     "registrationNumber" TEXT,
ADD COLUMN     "resubmissionCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "verificationConsentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "KycDocument" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "documentType" "KycDocumentType" NOT NULL,
    "maskedIdentifier" TEXT,
    "storageKey" TEXT NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "sha256Checksum" TEXT NOT NULL,
    "encryptionIv" TEXT NOT NULL,
    "encryptionTag" TEXT NOT NULL,
    "scanStatus" "MalwareScanStatus" NOT NULL DEFAULT 'PENDING',
    "scanDetails" TEXT,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "retentionUntil" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KycDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationHistory" (
    "id" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "role" "UserRole" NOT NULL,
    "action" "VerificationAction" NOT NULL,
    "previousStatus" "VerificationStatus" NOT NULL,
    "newStatus" "VerificationStatus" NOT NULL,
    "reason" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "KycDocument_storageKey_key" ON "KycDocument"("storageKey");

-- CreateIndex
CREATE INDEX "KycDocument_userId_status_idx" ON "KycDocument"("userId", "status");

-- CreateIndex
CREATE INDEX "KycDocument_role_documentType_idx" ON "KycDocument"("role", "documentType");

-- CreateIndex
CREATE INDEX "KycDocument_retentionUntil_idx" ON "KycDocument"("retentionUntil");

-- CreateIndex
CREATE INDEX "VerificationHistory_targetUserId_createdAt_idx" ON "VerificationHistory"("targetUserId", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationHistory_reviewerId_idx" ON "VerificationHistory"("reviewerId");

-- AddForeignKey
ALTER TABLE "KycDocument" ADD CONSTRAINT "KycDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationHistory" ADD CONSTRAINT "VerificationHistory_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationHistory" ADD CONSTRAINT "VerificationHistory_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
