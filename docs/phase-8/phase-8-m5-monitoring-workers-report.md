# MilletConnect — Phase 8, Milestone 5 Completion Report
## Monitoring, Structured Logging, Alerting & Scheduled Workers

**Milestone:** Phase 8 — Milestone 5 ONLY (`M1–M4` complete & approved; `M6/M7` not started)  
**Project Stack:** Next.js 15 App Router + React 19 + Tailwind CSS | Node.js + Express + TypeScript | PostgreSQL 16 + Prisma 6.19.3  
**Safety Posture Maintained:** `RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`, `ENABLE_KYC_RETENTION_PURGE=false`, `ALERT_PROVIDER=local`, no public deployment, no live financial payouts or external gateway certification.

---

## 1. Existing Architecture & Baseline Summary

Before implementing M5, MilletConnect already had:
- Express API entrypoint (`backend/src/server.ts`) and app wiring (`backend/src/app.ts`) with CORS, Helmet security headers, rate limiters, centralized `error.middleware.ts`, and a single `/api/v1/health` probe.
- Phase 7 reconciliation primitives (`reconcilePendingPayments`, webhook recovery, `reconcilePendingRefunds` using `SKIP LOCKED`, `reconcilePendingPayouts` fail-closed when `PAYOUT_PROVIDER_NOT_CONFIGURED`).
- Storage provider abstraction (`backend/src/services/fileSecurity.ts` + M4 storage providers), ClamAV malware validation hooks, and `AuditLog` persistence.
- `docker-compose.staging.yml` running isolated `postgres`, `backend`, `frontend`, and `nginx` containers without a dedicated worker service or structured JSON log aggregation format.

M5 closes these operational gaps strictly within Phase 8 M5 boundaries without modifying financial formulas or starting M6/M7.

---

## 2. Database Schema & Additive Migration

- Added enum `JobRunStatus` (`STARTED`, `SUCCEEDED`, `SKIPPED_LOCKED`, `FAILED`) and model `ScheduledJobRun` in `backend/prisma/schema.prisma`.
- Applied additive migration `backend/prisma/migrations/20261215200000_phase8_m5_workers/migration.sql` cleanly (`11 migrations found in prisma/migrations`, `Database schema is up to date!`).
- Preserved all existing user, batch, order, payment, refund, settlement, and shipment tables without destructive operations.

---

## 3. Structured Logging, Redaction & Request Correlation

- Implemented `backend/src/utils/logger.ts`:
  - Emits structured JSON logs automatically when `LOG_FORMAT=json` or `APP_ENV !== "local"` / `NODE_ENV === "production"`; emits readable pretty logs in `APP_ENV=local`.
  - Separates streams cleanly (`debug`/`info` -> `stdout`, `warn`/`error` -> `stderr`) with optional size-based log rotation (`LOG_TO_FILE=true`, `LOG_MAX_BYTES`, `LOG_RETENTION_DAYS=30`).
  - Records `timestamp`, `severity`, `service` (`milletconnect-backend`), `environment`, `timezone` (`Asia/Kolkata`), `requestId`, `correlationId`, `method`, `path`, `statusCode`, `durationMs`, `errorCode`, `actorId`, and `jobName`.
  - Redacts sensitive fields (`redactSensitiveData` & `redactString`) covering passwords, Bearer JWTs, cookies, Razorpay/webhook keys (`rzp_*`, `whsec_*`), bank/IFSC details, PAN/Aadhaar, and PostgreSQL credential strings.
- Added `backend/src/middleware/requestContext.middleware.ts` to validate/generate `X-Request-Id` and `X-Correlation-Id`, echo headers on responses, record high-resolution latency metrics, and tag API logs.
- Updated `frontend/src/lib/api.ts` (`apiFetch`, `apiDownloadBlob`) to propagate `X-Correlation-Id` (`mc-fe-<uuid>`) across browser-to-backend API requests.

---

## 4. Distinct Health Checks, Metrics & Alerting

- **Liveness (`GET /api/v1/health/live`):** Process/event-loop responsiveness (`200 OK`) without querying PostgreSQL.
- **Readiness (`GET /api/v1/health/ready`):** Evaluates critical vs optional subsystems without leaking credentials, internal hostnames, or storage paths:
  - Critical (`503` if degraded): `postgresql` (`SELECT 1`), `storage`.
  - Conditional/Optional: `malwareScanner` (critical in `staging`/`production`, optional locally), `razorpayTestGateway` and `razorpayXTestPayouts` (never return `503` when disabled/unconfigured in test mode).
- **Backward Compatibility (`GET /api/v1/health`):** Preserved (`200`).
- **Admin Ops & Monitoring (`ADMIN` RBAC protected under `/api/v1/admin/ops`):**
  - `GET /api/v1/admin/ops/health`: Readiness + `ScheduledJobRun` worker history + runtime `MetricsCollector` snapshot (`2xx`/`4xx`/`5xx`, `401`/`403`, `429`, avg/max latency ms, DB/storage/malware/webhook counters).
  - `POST /api/v1/admin/ops/alerts/evaluate`: Evaluates thresholds (`ALERT_ERROR_RATE_PERCENT`, `ALERT_AVG_LATENCY_MS`, `ALERT_AUTH_429_THRESHOLD`, `ALERT_FAILED_WEBHOOK_THRESHOLD`, `ALERT_FAILED_SETTLEMENT_THRESHOLD`, `ALERT_WORKER_MISS_MINUTES`) via `AlertNotifier` (`LocalConsoleAlertNotifier` with `externalDelivered: false` locally, or TLS `https://` `WebhookAlertNotifier` when configured).
  - `GET /api/v1/admin/ops/workers` & `POST /api/v1/admin/ops/workers/:jobName/run`: List recent job runs and trigger locked manual execution with `ADMIN_WORKER_JOB_EXECUTED` audit logging.

---

## 5. Scheduled Workers & Distributed Locking

Implemented `backend/src/modules/workers/workers.service.ts` and standalone runner `backend/src/worker.ts` (`npm run start:worker`, isolated `worker` service in `docker-compose.staging.yml` with zero published ports and `256M` memory cap):

1. `payment_reconciliation` (`WORKER_RECON_INTERVAL_MINUTES`, default `15m`) — runs `reconcilePendingPayments`; safely no-ops when Razorpay test keys are unconfigured.
2. `webhook_recovery` (`15m`) — retries retryable failed `PaymentWebhookEvent`s with terminal-state guards.
3. `settlement_status_monitor` (`30m`) — read-only backlog check while `PAYOUTS_ENABLED=false`; **never creates settlements or initiates payouts**.
4. `shipment_exception_monitor` (`30m`) — counts delayed active shipments & `OPEN`/`UNDER_REVIEW` exceptions read-only.
5. `kyc_retention_check` (`360m`) — read-only expired KYC `retentionUntil` backlog count while `ENABLE_KYC_RETENTION_PURGE=false` pending owner DPDP sign-off.
6. `temp_artifact_cleanup` (`360m`) — cleans expired `RefreshToken` rows older than 7 days; never touches KYC or financial ledgers.

- **Concurrency & Recovery:** Protected by PostgreSQL `pg_try_advisory_xact_lock(hashtext(lockKey))` + `ScheduledJobRun` `STARTED` lease (`10m` crash-recovery window) + bounded exponential backoff retries (`WORKER_MAX_RETRIES=3`, `WORKER_RETRY_BASE_MS=500`), preventing overlapping executions (`SKIPPED_LOCKED`).
- **Graceful Shutdown:** `drainWorkerAndExit` handles `SIGINT`/`SIGTERM`, clears intervals, drains in-flight jobs (up to 15s grace window), disconnects Prisma, and exits cleanly (`0`).

---

## 6. Verification Results

- **Docker Compose & Prisma:**
  - `docker compose config --quiet` & `docker compose -f docker-compose.staging.yml config --quiet`: Passed cleanly (`COMPOSE_VALID`).
  - `npx prisma validate` & `npx prisma migrate status`: `11 migrations found in prisma/migrations`, `Database schema is up to date!`.
- **Backend Automated Tests & Builds:**
  - `npm run typecheck` & `npm run build`: Passed.
  - `npm test` (`vitest run`): **19 / 19 files passed, 66 / 66 tests passed, 0 failed** (including `backend/tests/monitoring-workers.test.ts` `4/4`).
  - Worker Runner Smoke Test (`backend/dist/worker.js`, `WORKERS_ENABLED=true`, `LOG_FORMAT=json`): Started cleanly, executed startup reconciliation/monitor passes (`38ms` & `62ms`), drained cleanly on `SIGTERM` (`exit code 0`).
- **Frontend Verification:**
  - `npm run typecheck` & `npm run lint` (`0` errors/warnings): Passed.
  - `npm run build`: Passed (`46` routes compiled).
- **Live PostgreSQL & Browser E2E Regression:**
  - `e2e-phase8-m5-live.mjs`: Passed (`PHASE 8 M5 LIVE POSTGRESQL MONITORING & WORKERS E2E: ALL CHECKS PASSED!`).
  - Regression suites passed: `e2e-phase7-m6-live.mjs`, `e2e-phase7-m5-live.mjs`, `e2e-phase6-m7-audit.mjs`, `e2e-phase5-live.mjs`.
  - Playwright Full UI Suite (`run-playwright.mjs`): **11 / 11 specs passed (`49.9s`)**, including end-to-end `X-Correlation-Id` (`mc-fe-...`) header propagation observed in Express HTTP logs.
- **Post-Test Cleanup Verified:**
  - Removed temporary Playwright/E2E records & orphaned `backend/storage/private-kyc/` test `.enc` files (`0` remaining).
  - Final DB counts verified: `User=4`, `MilletVariety=6`, `Warehouse=3`, `CropListing=0`, `PurchaseOrder=0`, `ScheduledJobRun=0`.

---

## 7. Operational Companion Documentation Created

- [monitoring-and-alerting-guide.md](monitoring-and-alerting-guide.md)
- [structured-logging-and-redaction-guide.md](structured-logging-and-redaction-guide.md)
- [scheduled-workers-runbook.md](scheduled-workers-runbook.md)
- [health-checks-and-operations-guide.md](health-checks-and-operations-guide.md)

---

## 8. Unresolved External Dependencies (Pre-M6/Go-Live)

1. External alert receiver (`ALERT_PROVIDER=webhook` + TLS `ALERT_WEBHOOK_URL` for Slack/PagerDuty/SNS) must be provisioned in staging/production before external paging occurs.
2. External container log sink (CloudWatch / Cloud Logging / OpenSearch via Docker `stdout`/`stderr`) should be attached in the target cloud runtime.
3. `ENABLE_KYC_RETENTION_PURGE` remains `false` until owner legal/DPDP retention sign-off.
4. `RAZORPAY_MODE=test` and `PAYOUTS_ENABLED=false` remain enforced pending Phase 8 Milestone 6 sandbox certification.
