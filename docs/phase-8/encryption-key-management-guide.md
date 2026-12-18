# MilletConnect — Encryption & KMS Key Management Guide

## 1. Strict Key Separation (Enforced in Code)
- **`KYC_ENCRYPTION_KEY`** (`fileSecurity.ts`): AES-256-GCM encryption for `KycDocument`, `QualityCertification` lab attachments, and `ShipmentDocument` proofs/receipts (`12`-byte random IV + `16`-byte GCM auth tag persisted per record).
- **`BANK_ACCOUNT_ENCRYPTION_KEY`** (`bank-accounts.service.ts`): Dedicated AES-256-GCM key for farmer beneficiary account numbers.
- **Zero Silent Fallback in Deployed Environments:** Both `backend/src/config/env.ts` and `getBankEncryptionKey()` strictly forbid blank or KYC-identical `BANK_ACCOUNT_ENCRYPTION_KEY` when `APP_ENV=staging` or `APP_ENV=production` (`MISSING_BANK_ENCRYPTION_KEY`).

---

## 2. Cloud KMS Envelope Architecture (Target Cloud Setup)
1. Store master encryption secrets in **AWS KMS + Secrets Manager** (or GCP KMS) with separate Customer-Managed Keys (CMKs):
   - `alias/milletconnect-kyc-cmk` (used for bucket KMS SSE `x-amz-server-side-encryption-aws-kms-key-id` + application envelope data keys)
   - `alias/milletconnect-bank-cmk` (dedicated solely to bank-account ciphertext)
2. Never place encryption keys inside `.dockerignore`-excluded images, Docker build `ARG`s, or GitHub Actions logs.
3. Preserve authenticated encryption (`AES-256-GCM`) and checksum verification (`sha256Checksum`); wrong keys immediately fail `crypto.createDecipheriv.setAuthTag` validation cleanly.

---

## 3. Key Rotation & Recovery Policy (Do Not Run Unapproved)
- Existing rows store `encryptionKeyVersion` (`FarmerBankAccount`) alongside unique per-record IV and authTag metadata.
- Planned rotation procedure (separate approved maintenance window):
  1. Register new CMK/data-key version (`keyVersion = N + 1`) while retaining read-only decrypt access to version `N`.
  2. Route new writes to version `N + 1`.
  3. Run batched background re-encryption job updating DB ciphertext + IV + tag + `keyVersion` inside serializable row locks.
  4. Verify sample SHA-256 / plaintext parity before scheduling soft deletion (`30`-day wait) on version `N`.

---

## 4. Malware Scanning Fail-Closed Guarantee
- Updated `backend/src/utils/malwareScanner.ts`: in `APP_ENV=staging` or `APP_ENV=production`, omitted `CLAMAV_HOST` or unreachable ClamAV TCP socket (`clamd:3310`) returns `MalwareScanStatus.FAILED` cleanly rather than marking files `CLEAN`.
