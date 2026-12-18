# MilletConnect — Phase 8, Milestone 1
# Production Infrastructure & Environment Audit

**Audit Date:** 2026-12-15 (Asia/Kolkata)  
**Scope:** Infrastructure, environment separation, secrets/encryption, PostgreSQL, file storage, Docker, CI/CD, monitoring, and financial safety assessment across the actual MilletConnect repository.  
**Financial Mode:** **TEST MODE / DISABLED** (`RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`). No live payments, payouts, or deployments were executed.

---

## 1. Existing Repository & Application Architecture

| Layer | Actual Observed Implementation | Notes & Constraints |
| :--- | :--- | :--- |
| **Frontend** | `frontend/` (`Next.js 15.5.x` build / `^15.3.0`, `React 19`, TypeScript, Tailwind CSS) | `next.config.ts` does not yet set `output: "standalone"`; `images.remotePatterns` still allows `http://localhost`. Public env baked via `NEXT_PUBLIC_*`. |
| **Backend API** | `backend/` (`Express 4.21.2`, TypeScript, Zod `3.24.2`, `tsx`/`tsc` compiled to `dist/server.js`) | Clean modular monolith under `src/modules/` (auth, profiles, kyc, admin, crops, batches, warehouses, quality, traceability, analytics, marketplace, buyer, quotations, negotiations, orders, payments, refunds, settlements, shipments, notifications, finance). Graceful shutdown handles `SIGINT`/`SIGTERM`. |
| **Database & ORM** | `PostgreSQL 16` (`postgres:16-alpine` via root `docker-compose.yml`), `Prisma` (`@prisma/client` / `prisma` `^6.6.0` in `package.json`, `6.19.3` locked/installed) | `backend/src/config/prisma.ts` instantiates a `PrismaClient` singleton using `env("DATABASE_URL")`. `10` SQL migrations exist under `backend/prisma/migrations/` covering Phases 1–7 M5. |
| **Auth & Cookies** | JWT access tokens (`15m` default) + opaque refresh tokens in `mc_refresh_token` cookie (`auth.controller.ts`) | `httpOnly: true`, `sameSite: "lax"`, `path: "/api/v1/auth"`, `secure: env.NODE_ENV === "production"`. `app.ts` does **not** set `trust proxy`. |
| **Payments & Payouts** | `RazorpayGatewayAdapter` + `RazorpayXPayoutAdapter` | Test-only mode enforced by `env.RAZORPAY_MODE: z.enum(["test"])` and `PAYOUTS_ENABLED="false"` fail-closed defaults; rejects `rzp_live_*` keys. |
| **Reconciliation Jobs** | On-demand API endpoints (`POST /payments/reconciliation/run`, `/webhooks/retry`, `/admin/refunds/reconcile`, `/admin/settlements/reconcile`) | Uses `FOR UPDATE SKIP LOCKED` safely in SQL, but **no automated scheduler/cron worker process exists** outside admin API calls. |
| **Containers & CI/CD** | Root `docker-compose.yml` (Postgres dev only); no `.github/` CI workflows; no `Dockerfile` or `.dockerignore` in `backend/` or `frontend/` | Build, lint, Vitest (`16` files), Playwright (`11` specs), and live E2E scripts are currently executed locally. |

---

## 2. Environment Separation Assessment

- **Validation (`backend/src/config/env.ts`):** Validates `NODE_ENV` (`development | test | production`), URL/UUID/hex constraints at startup via Zod `loadEnv()`.
- **Strengths:**
  - Strict separation of local `.env` / `.env.local` excluded via root `.gitignore`.
  - Clean separation of gateway test-mode (`RAZORPAY_MODE=test`) and payout switch (`PAYOUTS_ENABLED=false`).
- **Observed Gaps for Staging & Production Separation:**
  1. **No Distinction Between Staging and Production Runtime Modes:** Both staging and production deployments would typically set `NODE_ENV=production` for Next.js/Express performance, yet `env.ts` currently hard-restricts `RAZORPAY_MODE` to `z.enum(["test"])` with no explicit `APP_ENV` (`local | staging | production`) variable to enforce environment-specific guardrails.
  2. **Placeholder Secret Guard Missing at Boot:** `envSchema` validates length/hex syntax (32+ chars / 64 hex), not whether values contain `replace_with_*` placeholders for JWT/KYC keys in production mode.
  3. **Proxy & Cookie Handling:** `app.ts` lacks `app.set("trust proxy", 1)`, causing `express-rate-limit` to throttle all users behind a cloud load balancer under the proxy's single IP. Also, hosting `frontend` and `backend` on separate apex domains vs subdomains affects `sameSite: "lax"` cookie transmission across origins unless routed under a shared site or unified reverse proxy.
  4. **Single-Origin CORS:** `app.ts` accepts only one `env.FRONTEND_URL` string rather than an explicit allowlist parser if staging previews or admin subdomains are added.
  5. **ClamAV Variables Outside `envSchema`:** `malwareScanner.ts` reads `process.env.CLAMAV_HOST` and `process.env.CLAMAV_PORT` directly rather than validated entries in `env.ts`, and silently skips AV daemon scanning if `CLAMAV_HOST` is omitted.

---

## 3. Secrets & Encryption Assessment

- **JWT & Refresh Secrets:** `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (minimum 32 chars) stored as environment variables. Currently single-key verification with no key-ID (`kid`) rotation overlap window.
- **Data-at-Rest Encryption (`AES-256-GCM`):**
  - **KYC Documents / Quality Reports / Shipment Proofs (`fileSecurity.ts`):** Encrypted via 12-byte random IV + `KYC_ENCRYPTION_KEY` (64-hex / 32-byte key) saved with `0o600` POSIX permissions.
  - **Farmer Bank Accounts (`bank-accounts.service.ts`):** Encrypted via `BANK_ACCOUNT_ENCRYPTION_KEY || KYC_ENCRYPTION_KEY`. If `BANK_ACCOUNT_ENCRYPTION_KEY` is left empty, bank data silently shares the KYC document key (`1` blast radius in local dev; **must be prohibited in staging/production**). Account numbers lack an external key-version rotation routine in the current code (no key-version re-encryption job exists, even though `Payment`/`BankAccount` support structured metadata).
- **Gateway Credentials:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `RAZORPAYX_ACCOUNT_NUMBER` are backend-only env variables (only `keyId` public test prefix returns in checkout session payloads).
- **KMS Readiness Recommendation:** Migrate all static environment secrets to cloud KMS / Secrets Manager (AWS Secrets Manager / GCP Secret Manager) and introduce explicit key-versioning + envelope encryption (`KMS Data Encryption Key`) before real PII/banking onboarding.

---

## 4. Database Infrastructure Audit

- **PostgreSQL Engine & Integrity:** PostgreSQL 16 (`Asia/Kolkata` timezone), `10` additive SQL migrations, verified `CHECK` constraints (`currency='INR'`, `capturedAmountPaise <= expectedAmountPaise`, `refundedAmountPaise <= capturedAmountPaise`, `FarmerEarning` & `FarmerSettlement` accounting identities, IFSC/last-4 regexes), and `ON DELETE RESTRICT` across financial FKs.
- **Connection Pooling (`DATABASE_URL` / Prisma):** `prisma.ts` uses default Prisma Client pooling without documented `connection_limit` / `pool_timeout` query tuning or external pooling (e.g., RDS Proxy / PgBouncer transaction mode notes).
- **Locking & Concurrency:** Critical flows acquire explicit `SELECT ... FOR UPDATE` and `FOR UPDATE SKIP LOCKED` row locks cleanly inside `prisma.$transaction`.
- **Backup & Recovery Gaps:** Root `docker-compose.yml` persists only to a local Docker volume (`milletconnect_pgdata`). No automated `pg_dump` off-host backups, continuous WAL archiving / Point-in-Time Recovery (PITR), encrypted backup snapshots, or tested restore drills exist yet.

---

## 5. File Storage Audit

| Asset Category | Storage Service / Path | Encryption & Security Controls | Production Infrastructure Gap |
| :--- | :--- | :--- | :--- |
| **KYC Documents (`KycDocument`), Quality Reports, Shipment Proofs / Return Receipts (`ShipmentDocument`)** | Local disk via `KYC_STORAGE_DIR=./storage/private-kyc` (`<uuid>.enc`) | Signature/MIME magic-byte check (`PDF`/`JPEG`/`PNG`, max `5 MB`), EICAR/embedded script check, optional ClamAV socket scan (`CLAMAV_HOST`), AES-256-GCM encryption at rest, SHA-256 checksum, authorized download endpoints + access logging, `secureDeleteEncryptedFile` overwrite-before-unlink. | **Local disk dependency:** Ephemeral container filesystems lose uploaded encrypted `.enc` files on redeploy/scale-out unless mapped to managed private object storage (S3/GCS with KMS SSE + private IAM) or shared encrypted EFS. ClamAV daemon is not deployed/enforced when `CLAMAV_HOST` is unset. |
| **Crop Images (`CropListing`)** | Local disk at `backend/storage/crop-images` (`<uuid>.jpg|png`) | Signature check (`JPEG`/`PNG` only), served safely via `GET /api/v1/crops/images/:imageKey`. | Local filesystem not shared across backend replicas; no CDN caching layer in front of public crop thumbnails. |

---

## 6. Docker, CI/CD & Monitoring Readiness

- **Docker:** Zero application `Dockerfile`s exist. Multi-stage non-root Alpine/Debian images, `.dockerignore` files, container `HEALTHCHECK` definitions, and separated staging/prod compose/orchestration definitions remain to be created in **M2**.
- **CI/CD:** No `.github/workflows/` directory exists. Automated PR gates (`prisma validate`, backend/frontend `typecheck`, `lint`, `build`, `vitest`, `playwright`, Trivy/npm audit scanning, manual environment approval gates) do not yet exist in source control (**M3**).
- **Monitoring & Operations:** Backend logs only startup line and raw uncaught errors via `console.log`/`console.error` (`app.ts`/`error.middleware.ts`) — no structured JSON logger (e.g., Pino), correlation request IDs, Prometheus `/metrics`, Sentry error tracking, webhook queue lag alerts, or automated reconciliation cron workers exist yet (**M5**).

---

## 7. Production Financial Safety Verification

- `env.RAZORPAY_MODE` is constrained to `"test"` and `RAZORPAY_KEY_ID` throws `500 LIVE_KEY_REJECTED` if prefixed `rzp_live_`.
- `env.PAYOUTS_ENABLED` defaults to `"false"`; `RazorpayXPayoutAdapter` throws `503 PAYOUT_PROVIDER_NOT_CONFIGURED` unless explicitly enabled with non-placeholder test keys and account number.
- `env.PLATFORM_FEE_BPS` defaults to `0`, and both APIs (`settlements`, `finance/overview`) and admin UI explicitly flag `feePolicyStatus: PENDING_OWNER_APPROVAL` and `PENDING_TAX_OPINION` rather than fabricating fee or GST/TDS deductions.
