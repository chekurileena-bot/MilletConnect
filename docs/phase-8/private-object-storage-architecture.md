# MilletConnect — Private Object Storage Architecture

**Implemented Adapter:** `backend/src/modules/storage/storage.provider.ts`  
**Namespaces:** `private-kyc` (`<uuid>.enc` encrypted KYC, Quality Reports, Shipment Proofs / Return Receipts) and `crop-images` (`<uuid>.jpg|png` Crop Listing Images).

---

## 1. Existing Callers Audited & Integrated

| Caller Module | Operations | Authorization & Integrity Controls |
| :--- | :--- | :--- |
| **`kyc.service.ts` + `fileSecurity.ts`** | `writeEncryptedFile`, `readEncryptedFile`, `secureDeleteEncryptedFile` | Owner or `ADMIN` only; SHA-256 verified on download; magic-byte + AV scan; AES-256-GCM at rest. |
| **`quality.service.ts`** | `writeEncryptedFile`, `readEncryptedFile`, `secureDeleteEncryptedFile` | Farmer owner or `ADMIN` only; SHA-256 verified; AES-256-GCM. |
| **`shipments.service.ts`** | `writeEncryptedFile`, `readEncryptedFile`, `secureDeleteEncryptedFile` | Role-scoped shipment participant or `ADMIN`; private dispatch & KYC documents stay isolated. |
| **`crops.service.ts`** | `saveCropImage`, `readCropImage` | `JPEG`/`PNG` signature check; immutable UUID keys under `crop-images`. |

---

## 2. `StorageProvider` Implementations

- **`LocalStorageProvider` (`STORAGE_PROVIDER=local`, default for dev):** Preserves zero-external-dependency local workflows under `./storage/private-kyc` (`0o600` + overwrite-before-unlink `secureDeleteEncryptedFile`) and `./storage/crop-images`.
- **`S3ObjectStorageProvider` (`STORAGE_PROVIDER=s3`, AWS S3 / R2 / GCS S3-interop / MinIO):**
  - Uses native Node `node:crypto` AWS Signature Version 4 (`AWS4-HMAC-SHA256`) + TLS-verified HTTPS requests (`INSECURE_STORAGE_ENDPOINT` rejected on `http://` in staging & production).
  - Enforces `x-amz-acl: private`, no public URLs, and explicit `x-amz-server-side-encryption` (`aws:kms` when `STORAGE_KMS_KEY_ID` is provided, else `AES256`).
  - Maps missing objects to `404 STORED_OBJECT_NOT_FOUND` and connectivity/outage errors to `503 STORAGE_PROVIDER_UNAVAILABLE`.

---

## 3. Consistency Between PostgreSQL & Object Storage

- **Upload Succeeds, DB Transaction Fails:** Callers wrap `prisma.$transaction` in `try/catch` and invoke `secureDeleteEncryptedFile(key)` rollback cleanup cleanly.
- **DB Metadata Exists, Object Missing:** `readEncryptedFile` returns `404 STORED_OBJECT_NOT_FOUND` cleanly without crashing or exposing internal paths.
- **Interrupted Upload / Outage:** Returns `503 STORAGE_PROVIDER_UNAVAILABLE` without writing orphan DB records (`AuditLog` & financial records remain intact).
- **Orphan / Interrupted Deletion:** Document deletion calls storage delete idempotently (`404` treated as already cleaned). Reconciliation compares DB `storageKey` inventory against object storage via `headObject` without auto-deleting DB audit history.
