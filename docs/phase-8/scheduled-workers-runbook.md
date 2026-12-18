# MilletConnect — Scheduled Workers Runbook

**Worker Entrypoint:** `backend/src/worker.ts` (`npm run start:worker` / Compose `worker` service)  
**Timezone:** `Asia/Kolkata` | **Concurrency Control:** PostgreSQL `pg_try_advisory_xact_lock` + `ScheduledJobRun` `STARTED` lease (`10m` crash-recovery window) + bounded exponential backoff retries (`WORKER_MAX_RETRIES=3`, `WORKER_RETRY_BASE_MS=500`).

---

## 1. Job Inventory & Financial Safety Guarantees

| Job Name | Schedule Env / Default | Behavior & Financial Safety Guard |
| :--- | :--- | :--- |
| **`payment_reconciliation`** | `WORKER_RECON_INTERVAL_MINUTES` (`15m`) | Calls `reconcilePendingPayments` (`SKIP LOCKED`); **no-ops safely if Razorpay test keys unconfigured**. |
| **`webhook_recovery`** | `WORKER_RECON_INTERVAL_MINUTES` (`15m`) | Retries retryable failed `PaymentWebhookEvent`s cleanly with terminal-state guards; skips gateway fetch when unconfigured. |
| **`settlement_status_monitor`** | `WORKER_MONITOR_INTERVAL_MINUTES` (`30m`) | Read-only check of `PROCESSING`/`FAILED` settlements while `PAYOUTS_ENABLED=false`; **never creates settlements or auto-triggers payouts**. |
| **`shipment_exception_monitor`** | `WORKER_MONITOR_INTERVAL_MINUTES` (`30m`) | Counts delayed active shipments & `OPEN`/`UNDER_REVIEW` exceptions cleanly without altering statuses. |
| **`kyc_retention_check`** | `WORKER_HOUSEKEEPING_INTERVAL_MINUTES` (`360m`) | **Deletion disabled (`ENABLE_KYC_RETENTION_PURGE=false`)**: reports expired `retentionUntil` backlog read-only pending owner DPDP approval. |
| **`temp_artifact_cleanup`** | `WORKER_HOUSEKEEPING_INTERVAL_MINUTES` (`360m`) | Deletes stale expired `RefreshToken` rows (`expiresAt < 7d ago`) only; preserves financial & KYC records. |

---

## 2. Manual Admin Operations & Graceful Shutdown
- List job status & recent runs (`ADMIN` only): `GET /api/v1/admin/ops/workers`
- Manually execute a job with distributed lock + audit log (`ADMIN` only):
  ```bash
  POST /api/v1/admin/ops/workers/<jobName>/run
  ```
- Non-admin callers (`BUYER`, `FARMER`, `LOGISTICS_PARTNER`) receive `403 FORBIDDEN`.
- On `SIGTERM` / `SIGINT`, `worker.ts` clears intervals, drains in-flight jobs (up to 15s grace window), disconnects Prisma, and exits `0`.
