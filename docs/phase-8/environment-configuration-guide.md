# MilletConnect — Environment Configuration Guide

## 1. Environment Separation Templates

| File | Environment | Purpose |
| :--- | :--- | :--- |
| `backend/.env.example` / `frontend/.env.example` | **Local Development** | `NODE_ENV=development`, `APP_ENV=local`, `TRUST_PROXY_HOPS=0`, `http://localhost` ports. |
| `backend/.env.staging.example` / `frontend/.env.staging.example` | **Staging (Docker)** | `NODE_ENV=production`, `APP_ENV=staging`, `TRUST_PROXY_HOPS=1`, `NEXT_PUBLIC_API_URL=/api/v1`, `ALLOW_LOCALHOST_IMAGES=false`, **strictly `RAZORPAY_MODE=test` & `PAYOUTS_ENABLED=false`**. |
| `backend/.env.production.example` / `frontend/.env.production.example` | **Production Target** | `NODE_ENV=production`, `APP_ENV=production`, `TRUST_PROXY_HOPS=1`, KMS-injected distinct JWT & encryption keys (`BANK_ACCOUNT_ENCRYPTION_KEY` required), TLS Postgres (`sslmode=require`). |

---

## 2. Backend Env Validation Rules (`backend/src/config/env.ts`)

1. **`APP_ENV` vs `NODE_ENV`:**
   - `NODE_ENV` stays `production` in both staging and production so Express and Next.js run full production optimizations and set `Secure` refresh cookies.
   - `APP_ENV` (`local | staging | production`) controls environment-specific fail-closed validations cleanly without breaking local dev or Vitest suites (`APP_ENV=local` default).
2. **Staging/Production Secret Guards:**
   - When `APP_ENV` is `staging` or `production`, `loadEnv()` rejects `NODE_ENV !== "production"`, rejects `replace_with_*` / `change_me` / `millet_local_dev_only` placeholders on DB/JWT/encryption secrets, and requires `JWT_ACCESS_SECRET !== JWT_REFRESH_SECRET`.
3. **Explicit Bank Account Encryption Key:**
   - When `APP_ENV=production`, `BANK_ACCOUNT_ENCRYPTION_KEY` **must** be an explicit 64-hex key distinct from `KYC_ENCRYPTION_KEY` (`bank-accounts.service.ts` also blocks fallback at runtime).
4. **Trust Proxy Boundary:**
   - `TRUST_PROXY_HOPS` defaults to `0` locally and `1` behind the single reverse-proxy hop in `docker-compose.staging.yml` (`app.set("trust proxy", env.TRUST_PROXY_HOPS)`).
5. **Financial Safety Locks:**
   - `RAZORPAY_MODE` remains `z.enum(["test"])` and `PAYOUTS_ENABLED` defaults to `"false"`.
   - Never copy real or example `.env*` secrets into images or commit `.env`, `.env.local`, `.env.staging`, or `.env.production` (all ignored in `.gitignore`).
