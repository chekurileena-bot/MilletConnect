# MilletConnect — Production Launch & Release Governance Runbook

**Document Purpose:** Step-by-step governance, Git/CI activation, cloud staging verification, and gated pre-launch procedure.  
**Current Safety Defaults Enforced:** `RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`, `ENABLE_KYC_RETENTION_PURGE=false`, local Git `0` commits / `0` remotes.

---

## Stage 1 — Git Repository Review, First Commit & Protected Remote Governance

Per M3 and M7 strict governance rules, the repository remains initialized locally on `main` with **zero commits and zero remotes** until owner review:

1. **Review Candidate File List & Secret Hygiene:**
   ```powershell
   git status --short --ignored
   git ls-files --others --exclude-standard | Measure-Object
   ```
   Verify `backend/.env`, `frontend/.env.local`, `.env`, `storage/`, and `*.enc` appear under `!!` ignored paths only.
2. **Stage & Create Initial Signed/Clean Commit (Explicit User Action):**
   ```powershell
   git add .
   git status --short
   git commit -m "chore: initial MilletConnect platform through Phase 8 M7"
   ```
3. **Attach Confirmed Private GitHub Remote & Push `main` (Explicit User Action):**
   ```powershell
   git remote add origin <USER_CONFIRMED_GITHUB_REPO_URL>
   git push -u origin main
   ```
4. **Configure GitHub Branch & Environment Protections:**
   - Enable branch protection on `main`: require PR review (`>= 1` reviewer), dismiss stale approvals, block force-push and branch deletion.
   - Require passing status checks from `.github/workflows/ci.yml` (`backend-quality`, `frontend-quality`, `postgres-integration`, `playwright-e2e`, `container-validation`) and `.github/workflows/security.yml` (`secret-scan`, `dependency-audit`, `static-policy-checks`).
   - Create GitHub Environments **`staging`** and **`production`** with required manual reviewers and isolated environment secrets (never commit `.env.staging` or `.env.production`).

---

## Stage 2 — Cloud Staging Provisioning & External Sandbox Certification

1. **Provision Isolated Staging Infrastructure:**
   - RDS PostgreSQL 16 (private subnet, `sslmode=require`, daily snapshots + WAL PITR enabled).
   - Private AWS S3 (or S3-compatible) bucket with **Versioning enabled**, Block Public Access ON, and KMS CMK (`STORAGE_KMS_KEY_ID`).
   - Internal ClamAV daemon (`CLAMAV_HOST`, `CLAMAV_PORT=3310`) — verified fail-closed (`MalwareScanStatus.FAILED`) before exposing uploads.
   - Distinct 64-hex AES-256-GCM keys (`KYC_ENCRYPTION_KEY !== BANK_ACCOUNT_ENCRYPTION_KEY`) injected via cloud Secrets Manager.
   - External HTTPS alert webhook (`ALERT_PROVIDER=webhook`, TLS `ALERT_WEBHOOK_URL`) and container log sink (`LOG_FORMAT=json`, `stdout`/`stderr`).
   - TLS termination reverse proxy (ALB / Cloudflare / Certbot Nginx with HTTPS redirect & HSTS).
2. **Deploy Containers & Run Additive Migrations:**
   ```bash
   docker compose -f docker-compose.staging.yml --profile migrate run --rm migrator
   docker compose -f docker-compose.staging.yml up -d backend worker frontend reverse-proxy
   ```
   Verify `GET /api/v1/health/live` -> `200`, `GET /api/v1/health/ready` -> `200` (`postgresql`, `storage`, `malwareScanner` all `healthy`), and `worker` heartbeats cleanly in `ScheduledJobRun`.
3. **Execute External Razorpay & RazorpayX Sandbox Certification (`RP-01`..`RP-12`, `RX-01`..`RX-05`):**
   - Configure merchant **`rzp_test_*`** keys and HTTPS staging webhook in Razorpay Dashboard.
   - Verify all 12 payment/webhook/refund flows (`RP-01`..`RP-12`) cleanly.
   - With separate owner approval and RazorpayX sandbox `RAZORPAYX_ACCOUNT_NUMBER`, test synthetic `RX-01`..`RX-05` payouts and reset staging cleanly afterward.
4. **Commission Independent VAPT & DR Restore Drill:**
   - Execute full external VAPT against staging.
   - Run automated PostgreSQL snapshot + WAL PITR restore drill into isolated verification DB (`-v ON_ERROR_STOP=1`) + consistency checks.

---

## Stage 3 — Commercial, Legal & Production Cutover Prerequisites (Blocked Until M1–M6 Sign-Offs)

Do **not** enable live payments or automated payouts until ALL items below carry written sign-off:
1. Signed owner approval of `PLATFORM_FEE_BPS`, settlement cooling window, cancellation/refund matrix, and `REFUND_MAKER_CHECKER_THRESHOLD_PAISE`.
2. Signed Chartered Accountant & legal counsel opinions on GST on platform fees, Section 194-O TDS, Farmer/Buyer ToS, and DPDP Act 2023 retention purge (`ENABLE_KYC_RETENTION_PURGE`).
3. Controlled upgrade/triage sign-off on high-severity advisories (`Zod 4`, `Prisma 7`, `Next 16`).
4. Explicit multi-approver change ticket authorizing code-schema update from `z.enum(["test"])` when live gateway cutover is approved.
