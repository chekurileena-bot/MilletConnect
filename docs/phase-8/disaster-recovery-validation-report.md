# MilletConnect — Disaster Recovery & Backup Validation Report

**Validation Date:** 2026-12-18 (Asia/Kolkata)  
**Target Scope:** Local Docker PostgreSQL 16 (`milletconnect-postgres`), storage abstraction (`storage.provider.ts`), and documented cloud RPO/RTO readiness gap analysis.

---

## 1. Local Isolated Backup & Restore Verification Drill (M7)

Executed live inside `milletconnect-postgres` without modifying the active `milletconnect` database:

1. **Consistent Dump Creation:**
   - Command: `pg_dump -U millet_user -d milletconnect --no-owner --no-acl -f /tmp/m7_backup.sql`
   - Verified dump size: **`1,512,392` bytes**
   - Verified `sha256sum`: **`dfe0c7916c769d5d0a16697e993db447a32ab056d5ab4555fa188dd083779993`**
2. **Isolated Database Restore (`ON_ERROR_STOP=1`):**
   - Created fresh isolated target DB: `createdb -U millet_user milletconnect_m7_restore_verify`
   - Restored cleanly: `psql -U millet_user -d milletconnect_m7_restore_verify -v ON_ERROR_STOP=1 -f /tmp/m7_backup.sql` (`exit code 0`, zero errors)
3. **Data & Migration Parity Check:**
   - Verified restored row parity: `restored_users = 4`, `restored_varieties = 6`, `restored_warehouses = 3` (matching live `milletconnect`).
   - Verified Prisma migration history parity: `restored_migrations = 11` (`_prisma_migrations` with `finished_at IS NOT NULL`), matching `npx prisma migrate status` (`11 migrations found in prisma/migrations`).
4. **Cleanup:** Dropped `milletconnect_m7_restore_verify` and deleted `/tmp/m7_backup.sql`. Output: **`RESTORE_DRILL_M7_OK`**.

---

## 2. Cloud PITR & Storage Object Recovery Assumptions vs Current State

| Layer | Current Local State | Required Cloud Production Architecture | Target RPO / RTO (Cloud Target — **Not Active Locally**) |
| :--- | :--- | :--- | :--- |
| **PostgreSQL Database** | Local Docker volume (`milletconnect_pgdata`) + manual `pg_dump` verified. **Managed continuous WAL PITR is NOT active locally.** | Managed RDS PostgreSQL 16 / Cloud SQL Multi-AZ with automated encrypted daily snapshots (`>=35` days) + continuous WAL archiving every `<=5m` + quarterly automated restore + ledger consistency verification drills. | **RPO `<= 5 minutes`** / **RTO `< 30 minutes`** |
| **Encrypted KYC / Proof / Crop Objects** | Local disk `./storage` (`LocalStorageProvider`) cleared cleanly (`0` test files left); `S3ObjectStorageProvider` & non-destructive migration script (`migrate-storage-to-object.ts`) verified via mocks. | Private KMS-encrypted AWS S3 (or S3-compatible bucket) with **Bucket Versioning enabled**, Object Lock / WORM retention on financial & KYC evidence buckets, and cross-region replication where required. | **RPO `~0` (Bucket Versioning + Multi-AZ `99.999999999%` durability)** / **RTO `< 30 minutes`** |
| **Secrets & KMS Keys** | Local `.env` keys (never committed). **Do not rotate active encryption keys without a verified ciphertext re-encryption migration run.** | Cloud Secrets Manager + Customer Managed CMKs with IAM separation between app runtime (`Encrypt`/`Decrypt` only) and backup/audit operators. | Immutable key alias versioning (`kid`) |

> **Honest Caveat:** Managed PostgreSQL PITR, S3 Bucket Versioning, and automated scheduled snapshot drills are **Pending infrastructure** — local verification proves schema portability and clean SQL dump/restore integrity, not automated cloud failover.
