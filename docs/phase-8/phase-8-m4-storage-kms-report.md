# MilletConnect — Phase 8, Milestone 4
# Private Cloud Object Storage, KMS & Database Backup/Recovery Report

**Date:** 2026-12-15 (Asia/Kolkata)  
**Status:** **READY WITH LIMITATIONS** *(Storage abstraction, S3 SigV4 adapter, staging/production bank-key separation, fail-closed AV scanning, non-destructive migration script, backup/restore drill, and tests are implemented and verified cleanly via local/mock suites; live AWS S3 / Cloud KMS / RDS WAL PITR execution awaits cloud account credentials.)*

---

## 1. Existing Storage Audit & Refactored Callers

Audited and unified every file write/read/delete caller across the backend:
- **`backend/src/utils/fileSecurity.ts`**: Encrypted `.enc` persistence (`writeEncryptedFile`, `readEncryptedFile`, `secureDeleteEncryptedFile`) used by `kyc.service.ts` (KYC uploads/downloads/deletions), `quality.service.ts` (quality inspection reports), and `shipments.service.ts` (pickup proofs, delivery proofs, exception evidence, return receipts) now route cleanly through `defaultStorageProvider` (`private-kyc` namespace).
- **`backend/src/modules/crops/crops.service.ts`**: Crop image uploads and reads (`saveCropImage`, `readCropImage`) now route through `defaultStorageProvider` (`crop-images` namespace).

---

## 2. New Storage Architecture (`StorageProvider`)

- **File:** `backend/src/modules/storage/storage.provider.ts`
- **Selected Cloud Protocol:** **S3-compatible private object storage** (`S3ObjectStorageProvider`, supporting AWS S3, Cloudflare R2, MinIO, or GCS S3-interop).
- **Cloud Account Credentials:** None available locally (`STORAGE_PROVIDER=local` remains active for local dev; cloud buckets & KMS CMKs remain external prerequisites).
- **Implemented Controls (`S3ObjectStorageProvider`):**
  - Native Node `node:crypto` AWS Signature Version 4 (`AWS4-HMAC-SHA256`) signing — no unpinned external SDK runtime bloat.
  - Rejects `http://` endpoints in `staging` and `production` (`500 INSECURE_STORAGE_ENDPOINT`).
  - Sets `x-amz-acl: private` on uploads (zero public URLs) and enforces server-side encryption (`aws:kms` with `STORAGE_KMS_KEY_ID`, or `AES256`).
  - Fail-closed credential checks (`503 STORAGE_PROVIDER_NOT_CONFIGURED`) and normalized error handling (`404 STORED_OBJECT_NOT_FOUND`, `503 STORAGE_PROVIDER_UNAVAILABLE`).

---

## 3. Encryption Key Separation & Malware Fail-Closed Hardening

- **`backend/src/config/env.ts` & `backend/src/modules/settlements/bank-accounts.service.ts`:**
  - Extended non-empty & distinct `BANK_ACCOUNT_ENCRYPTION_KEY` enforcement to **both `APP_ENV=staging` and `APP_ENV=production`** (eliminating silent fallback to `KYC_ENCRYPTION_KEY`).
  - Updated `backend/.env.staging.example`, `backend/.env.production.example`, and `backend/.env.example` cleanly.
- **`backend/src/utils/malwareScanner.ts`:**
  - Fixed silent bypass: when `APP_ENV=staging` or `APP_ENV=production`, missing `CLAMAV_HOST` or unreachable ClamAV TCP socket returns `MalwareScanStatus.FAILED` cleanly (`422 MALWARE_DETECTED` at upload services) rather than marking files `CLEAN`.

---

## 4. Non-Destructive Storage Migration & Backup/Restore Verification

- **Migration Service & Script:** `backend/src/modules/storage/storage-migration.service.ts` & `backend/scripts/migrate-storage-to-object.ts`:
  - Supports `--dry-run`, inventories DB `storageKey` / crop image references, skips duplicate matching objects (`SKIPPED_EXISTS`), retries transient failures (`attempts <= 3`), verifies destination byte size via `headObject`, and guarantees `sourceFilesDeleted: 0` (original files never deleted).
  - **No real user files were migrated** (verified using synthetic test data only).
- **Database Backup & Isolated Restore Drill (Local Docker Postgres 16):**
  - Executed `pg_dump` to `/tmp/m4_backup.sql`, verified SHA-256 (`b533dece284dfc464918ff08b4350cd08725e26e4dea87ae799c370844453199`), restored cleanly (`-v ON_ERROR_STOP=1`) into isolated DB `milletconnect_restore_verify`, confirmed exact row parity (`restored_users=4`, `restored_varieties=6`, `restored_warehouses=3`), and dropped temporary DB + dump cleanly.
  - Managed WAL PITR (`<= 5` min RPO) requires cloud RDS/Cloud SQL provisioning (not active in local Docker Postgres).

---

## 5. Verification Results (Post-Final-Edit)

| Check | Scope / Execution Location | Outcome |
| :--- | :--- | :--- |
| Backend Typecheck, Build & Unit Tests | Local (`npm run typecheck`, `tsc`, `vitest run`) | **18 / 18 files passed, 62 / 62 tests passed, 0 failed** (includes new `tests/storage-kms.test.ts` `4/4` & updated `tests/env-config.test.ts` `4/4`). |
| Live PostgreSQL Document & Finance E2E | `e2e-phase2-live`, `e2e-phase3-live`, `e2e-phase6-m5-live`, `e2e-phase7-m6-live` | **4 / 4 suites passed** cleanly through `defaultStorageProvider`. |
| Local DB Backup & Restore Drill | `milletconnect-postgres` -> `milletconnect_restore_verify` | **`RESTORE_DRILL_OK`** (`4` users, `6` varieties, `3` warehouses restored cleanly). |
| Frontend Typecheck, Lint & Build | `tsc --noEmit`, `next lint`, `next build` | **0 errors, 0 warnings, 46 routes compiled**. |
| Playwright E2E Suite | `run-playwright.mjs` (all `11` Phase 2–7 specs + showcase) | **11 / 11 specs passed (`47.9s`), 0 failed**. |
| External Cloud S3 / KMS / RDS PITR | Real AWS/GCP Cloud Credentials | **Pending external cloud account** (verified via local provider & mocked SigV4 transport tests only). |
