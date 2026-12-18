# MilletConnect — PostgreSQL 16 Backup & Recovery Guide

## 1. Current Local State vs Cloud PITR Status
- **Local Docker (`milletconnect-postgres`):** Data persists to Docker volume `milletconnect_pgdata`. Continuous WAL Point-in-Time Recovery (PITR) is **NOT active** in local Docker dev.
- **Verified Local Backup & Restore Drill (M4):**
  - Executed `pg_dump -U millet_user -d milletconnect --no-owner --no-acl -f /tmp/m4_backup.sql`.
  - Verified SHA-256 digest (`b533dece...453199`), created isolated verification database `milletconnect_restore_verify`, restored with `-v ON_ERROR_STOP=1`, verified row parity (`restored_users=4`, `restored_varieties=6`, `restored_warehouses=3`), and cleaned temporary database/file safely.

---

## 2. Production Cloud PostgreSQL Backup Architecture (AWS RDS / Cloud SQL Target)
- **Automated Daily Snapshots:** Encrypted with dedicated backup KMS key (`>= 35`-day retention in production, `7–14` days in staging).
- **Continuous WAL Archiving & PITR:** Enable automated WAL shipping every `<= 5` minutes to cross-AZ encrypted backup storage (`RPO <= 5 minutes`).
- **Recovery Objectives:**
  - **RPO (Recovery Point Objective):** `<= 5 minutes` (via managed WAL PITR for database) and multi-AZ object durability (`99.999999999%` via S3/GCS bucket versioning + object lock/retention).
  - **RTO (Recovery Time Objective):** `< 30 minutes` to restore/promote healthy standby DB + verify consistency checks.
- **Least-Privilege Separation:** Backup/restore IAM roles cannot read application KMS keys directly for decrypted plaintext PII exports; app runtime roles cannot delete snapshots or disable PITR.
- **Integrity Verification:** Scheduled quarterly automated restore drill restoring latest snapshot + WAL timestamp into an isolated verification DB and executing M6 read-only consistency queries (`Payment`, `Refund`, `FarmerSettlement`).
