# MilletConnect — Storage Migration Runbook (`Local Disk` -> `Private S3/GCS`)

**Script:** `backend/scripts/migrate-storage-to-object.ts` (uses `migrateObjectsNonDestructively`)  
**Rule:** Source `.enc` and crop image files are **never deleted automatically** after migration (`sourceFilesDeleted: 0`).

---

## 1. Safe Execution Procedure

1. **Pre-Flight Check:** Confirm destination private bucket has **Block All Public Access = ON**, bucket versioning enabled, and TLS + KMS SSE active (`STORAGE_PROVIDER=s3` configured in staging/prod runtime environment).
2. **Step 1 — Read-Only Dry-Run Inventory:**
   ```bash
   cd backend
   npx tsx scripts/migrate-storage-to-object.ts --dry-run
   ```
   Inspect `totalScanned`, `missingSource` (DB references missing local file), and total `migrated` candidates. Resolve any unexpected `missingSource` entries before proceeding.
3. **Step 2 — Non-Destructive Copy Execution (Idempotent):**
   ```bash
   npx tsx scripts/migrate-storage-to-object.ts
   ```
   - Checks `headObject` at destination first: skips objects with matching byte length cleanly (`SKIPPED_EXISTS`).
   - Retries transient HTTP/network failures up to `3` times per object.
   - Re-checks uploaded byte length via `headObject` post-upload.
   - Leaves every original local file untouched on disk.
4. **Step 3 — Post-Migration Audit & Validation:**
   - Re-run with `--dry-run` (must report `migrated: 0`, `skippedExisting == sourceTotal`, `failed: 0`).
   - Switch staging/production container config to `STORAGE_PROVIDER=s3` and verify authenticated KYC/quality/shipment download checksums (`sha256Checksum`).
5. **Rollback Plan:** Because source local volume files and DB `storageKey`s remain 100% intact and unmodified, rollback is instantaneous by reverting `STORAGE_PROVIDER=local`. Retain archived local backup snapshot cleanly for `>= 30` days before decommissioning old volumes.
