# MilletConnect — Production Environment & Configuration Matrix

**Scope:** Verified environment variable inventory across root, `backend/`, and `frontend/` (no secret values included).

---

## 1. Environment Matrix Overview

| Variable Name | Validation (`env.ts` / Usage) | Local Dev (`docker-compose`) | Automated Test (`vitest` / E2E) | Staging Target | Production Target | Notes / Gap |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | `development \| test \| production` | `development` | `test` (unit) / `development` (E2E server) | `production` (recommended with `APP_ENV=staging`) | `production` | Introduce explicit `APP_ENV` so staging build optimizations work without conflating with prod keys. |
| `PORT` | Integer > 0 (default `5000`) | `5000` | `0` (ephemeral in unit/live E2E) | `5000` | `5000` (behind ALB) | Map cleanly in container definition. |
| `TZ` / `DEFAULT_TIMEZONE` | Default `Asia/Kolkata` | `Asia/Kolkata` | `Asia/Kolkata` | `Asia/Kolkata` | `Asia/Kolkata` | Verified aligned across Express, Postgres Docker, and SQL queries. |
| `DEFAULT_COUNTRY` / `DEFAULT_CURRENCY` | `IN` / `INR` | `IN` / `INR` | `IN` / `INR` | `IN` / `INR` | `IN` / `INR` | SQL CHECK constraints enforce `'INR'` only. |
| `FRONTEND_URL` | Valid URL | `http://localhost:3000` | `http://localhost:3000` | `https://staging.milletconnect.in` | `https://app.milletconnect.in` | CORS origin in `app.ts`; consider exact reverse-proxy path sharing for `lax` cookies. |
| `DATABASE_URL` | Required string | Docker Postgres (`localhost:5432`) | Local Postgres (`milletconnect`) | Managed Staging RDS (TLS `sslmode=require`) | Managed Prod RDS (TLS + RDS Proxy/PgBouncer + read replica) | Needs explicit connection pool limit params (`connection_limit`, `pool_timeout`). |
| `JWT_ACCESS_SECRET` | `>= 32` chars | Random dev secret | Ephemeral random hex (unit) | Staging Secret Manager | Prod Secret Manager (separate) | Add non-placeholder guard in `production`. |
| `JWT_REFRESH_SECRET` | `>= 32` chars | Random dev secret | Ephemeral random hex (unit) | Staging Secret Manager | Prod Secret Manager (separate) | Must never share value with `JWT_ACCESS_SECRET`. |
| `JWT_ACCESS_EXPIRES_IN` | Default `15m` | `15m` | `15m` | `15m` | `15m` | Used cleanly across auth service. |
| `JWT_REFRESH_EXPIRES_IN` | Default `7d` | `7d` | `7d` | `7d` | `7d` | Controls refresh cookie `maxAge` and DB `RefreshToken` expiry. |
| `KYC_ENCRYPTION_KEY` | 64-char hex (32 bytes) | Random dev hex | Ephemeral random hex | Staging KMS/Secrets Manager | Prod KMS/Secrets Manager | AES-256-GCM key for KYC, quality reports, and shipment proofs. |
| `BANK_ACCOUNT_ENCRYPTION_KEY` | Empty or 64-char hex | Optional (falls back to KYC key) | Optional | **Dedicated** 64-char hex | **Dedicated** KMS/Secrets Manager key | Require strict non-empty separation in staging & production. |
| `KYC_STORAGE_DIR` | Default `./storage/private-kyc` | Local dir (`.gitignore`d) | Local dir | Encrypted EFS / Private S3 adapter | Private S3 + KMS SSE (recommended M2+) | Local container disk is non-portable across ECS/K8s replicas. |
| `KYC_RETENTION_DAYS` | Int `1..3650` (default `1825`) | `1825` | `1825` | `1825` (legal review) | Owner/DPDP approved retention | Requires scheduled purge/archival job before go-live. |
| `CLAMAV_HOST` / `CLAMAV_PORT` | Unvalidated `process.env` in `malwareScanner.ts` | Unset (optional) | Unset | Internal `clamd:3310` sidecar | Managed AV sidecar/service | Add to `env.ts`; require fail-closed AV policy in staging/prod. |
| `RAZORPAY_MODE` | `enum(["test"])` | `test` | `test` | `test` | `live` (**only post M7 checklist sign-off**) | Locked to `test` until M2–M6 & Razorpay KYC complete. |
| `RAZORPAY_KEY_ID` / `KEY_SECRET` | Optional strings | Placeholders | Mock adapters | Real Razorpay **Test** Keys (`rzp_test_*`) | Real Live Keys (`rzp_live_*` in KMS) | Adapter blocks `rzp_live_*` while `RAZORPAY_MODE=test`. |
| `RAZORPAY_WEBHOOK_SECRET` | Optional string | Placeholder | Ephemeral test secret | Razorpay Test Webhook Secret | Razorpay Live Webhook Secret | Endpoint fails closed when unset or placeholder. |
| `RAZORPAY_TIMEOUT_MS` | Int `2000..30000` (default `10000`) | `10000` | `10000` | `10000` | `10000` | Prevents hanging gateway requests during reconciliation. |
| `PAYOUTS_ENABLED` | `"true" \| "false"` (default `"false"`) | `"false"` | `"false"` (adapter disabled test) | `"false"` or RazorpayX Test | `"true"` (**only post RazorpayX sign-off**) | Fail-closed (`503`) unless explicitly enabled + account configured. |
| `RAZORPAYX_ACCOUNT_NUMBER` | Optional string | Empty | Mock / Empty | RazorpayX Test Source Account | RazorpayX Live Escrow/Current Account | External RazorpayX KYC dependency. |
| `REFUND_MAKER_CHECKER_THRESHOLD_PAISE` | Numeric string (default `"0"`) | `"0"` | `"0"` | Owner policy threshold | Owner policy threshold | Enforce dual-control refunds at owner-approved threshold. |
| `PLATFORM_FEE_BPS` | Int `0..5000` (default `0`) | `0` | `0` | `0` (until owner/tax sign-off) | Approved commission bps | Audited transparency banner reports `PENDING_OWNER_APPROVAL` while `0`. |
| `NEXT_PUBLIC_API_URL` | Frontend public env | `http://localhost:5000/api/v1` | `http://localhost:5000/api/v1` | `https://staging.milletconnect.in/api/v1` | `https://app.milletconnect.in/api/v1` | Same-site `/api/v1` proxy path avoids cross-domain `SameSite=Lax` cookie edge cases. |
