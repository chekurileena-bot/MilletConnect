# MilletConnect — Phase 8 Development & Deployment Roadmap

**Objective:** Systematically bridge the verified Phase 1–7 application from local TEST MODE development to hardened, reproducible staging and production readiness without breaking existing functionality or bypassing financial governance.

---

## Milestone Breakdown

| Milestone | Scope & Deliverables | Exit / Approval Gate |
| :--- | :--- | :--- |
| **M1 — Infrastructure & Environment Audit** *(Current)* | Repository, secret/KMS, DB pooling/backup, storage, proxy/cookie, Docker, CI/CD, and financial safety audit (`5` docs) + full verification check. | All `5` M1 audit docs reviewed; non-destructive checks pass (`READY WITH LIMITATIONS` for prod). |
| **M2 — Production Containerization & Compose Stack** | Multi-stage non-root `backend/Dockerfile` & `frontend/Dockerfile`, `.dockerignore` files, `next.config.ts` `standalone` build, `app.set("trust proxy", 1)` hardening, explicit `env.ts` `APP_ENV` + placeholder-secret fail-closed guard + ClamAV env schema, and staging `docker-compose.staging.yml` with healthchecks & persistent volumes. | Containers build cleanly as non-root, pass healthchecks, and execute `prisma migrate deploy` + full smoke tests cleanly in Dockerized staging. |
| **M3 — CI/CD Pipeline & Automated Quality Gates** | `.github/workflows/` CI/CD pipelines running dependency install (`npm ci`), `prisma validate`, backend/frontend `typecheck`, `lint`, `vitest`, production builds, Playwright smoke checks, dependency/container vulnerability scans, and environment-protected staging deployment approvals. | Green CI run on PR + staging branch with blocked merge on lint/test/schema failures. |
| **M4 — Managed Storage, Secrets, Database Backup & DR** | Object storage / EFS adapter upgrade for `fileSecurity.ts` & crop images (eliminating ephemeral local disk), ClamAV container integration with fail-closed policy, KMS/Secrets Manager wiring, PgBouncer/pooling tuning, automated `pg_dump`/WAL PITR backup verification, and documented restore/rollback drill. | Verified zero-data-loss file persistence across container restarts and successful PostgreSQL restore drill into isolated verification DB. |
| **M5 — Observability, Structured Logging & Worker Automation** | Structured JSON logging (correlation IDs, PII/bank redaction), `/api/v1/health` readiness/liveness split (`DB` connectivity check), Prometheus metrics / error alerting (Sentry/OpenTelemetry), automated cron runner for payment/webhook/refund/payout reconciliation & retention cleanup, and load/capacity validation. | Structured alerts tested for webhook failures, reconciliation lag, DB errors, and 5xx thresholds. |
| **M6 — External Sandbox Certification & Go-Live Readiness Gate** | Controlled staging verification using real Razorpay **TEST** keys & webhook tunnels (`rzp_test_*`), optional RazorpayX test verification, controlled framework advisory upgrades, external VAPT remediation, and owner commercial/GST/TDS sign-off package prior to any production cutover decision. | Final go-live sign-off checklist 100% resolved before flipping `RAZORPAY_MODE` or `PAYOUTS_ENABLED`. |
