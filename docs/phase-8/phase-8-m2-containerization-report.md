# MilletConnect — Phase 8, Milestone 2
# Containerization & Staging Infrastructure Implementation Report

**Date:** 2026-12-15 (Asia/Kolkata)  
**Scope:** Milestone 2 ONLY — Dockerfiles, `.dockerignore`, unified-origin Nginx reverse proxy, `docker-compose.staging.yml`, environment separation (`APP_ENV`), fail-closed secret guards, and verification. No M3–M6 or public cloud deployment actions executed.

---

## 1. Repository & Git Inspection Findings

- **Working Directory:** `<repo-root>/MilletConnect`
- **Git Check:** Verified repository root and ancestor directories contain **no prior `.git` repository** (`git status -s` returned `fatal: not a git repository`). No nested `.git` folder existed, and `.git` was **not** auto-initialized without explicit user approval.
- **Root `.gitignore` Hardening:** Updated `.gitignore` to ignore `.env.staging` and `.env.production` alongside `.env` and `.env.local`.
- **Safe Manual Git Initialization Steps (When Approved):**
  1. Run `git init` inside project root `MilletConnect`.
  2. Verify `.gitignore` (`git status --short --ignored`) excludes `.env`, `.env.local`, `.env.staging`, `.env.production`, `node_modules/`, `backend/storage/`, `dist/`, and `.next/`.
  3. Confirm only `.env*.example` templates (zero secrets) are staged before `git commit`.

---

## 2. Container Images Implemented

| Image | Base & Build Strategy | Runtime User & Size | Security & Assets |
| :--- | :--- | :--- | :--- |
| **`backend/Dockerfile`** (`milletconnect-backend:m2-test`) | Multi-stage `node:22-alpine`: `deps` (`npm ci`) -> `builder` (`prisma generate`, `tsc`, `npm prune --omit=dev`) -> `runner` (`openssl`, compiled `dist/`, pruned `node_modules/`, `prisma/`) | `uid=100(appuser)` / `gid=101(appgroup)` · **654 MB** | Excludes `.env*`, `src/`, tests, `storage/` via `backend/.dockerignore`. Built-in Node `fetch` `HEALTHCHECK` on `/api/v1/health`. Handles `SIGTERM`/`SIGINT` via `server.ts`. |
| **`frontend/Dockerfile`** (`milletconnect-frontend:m2-test`) | Multi-stage `node:22-alpine`: `deps` (`npm ci`) -> `builder` (`next build` with `output: "standalone"`) -> `runner` (`.next/standalone`, `.next/static`, `public/`) | `uid=100(nextjs)` / `gid=101(nodejs)` · **378 MB** | Excludes `.env*`, tests, `.next/` via `frontend/.dockerignore`. Built-in Node `fetch` `HEALTHCHECK` on `:3000/`. Bakes `NEXT_PUBLIC_API_URL=/api/v1` and `ALLOW_LOCALHOST_IMAGES=false` cleanly. |

**Compatibility Note (`next start` vs `standalone`):** Enabling `output: "standalone"` in `frontend/next.config.ts` works inside Docker (`CMD ["node", "server.js"]`). Running `npx next start` locally prints a Next.js advisory (`"next start" does not work with "output: standalone"`) but served all `11/11` Playwright specs cleanly in testing. Production/staging runtime uses `node server.js`.

---

## 3. Staging Compose & Reverse-Proxy Architecture

- **Preserved Dev Setup:** Existing `docker-compose.yml` was left intact.
- **Staging Stack (`docker-compose.staging.yml` + `infra/nginx/staging.conf`):**
  - `postgres` (`postgres:16-alpine`): Private `milletconnect_internal` (`internal: true`) network only — **zero published host ports**; `milletconnect_staging_pgdata` volume; `TZ=Asia/Kolkata`.
  - `migrator` (`profiles: ["migrate"]`): On-demand `npx prisma migrate deploy` container isolated from application runtime.
  - `backend`: Connected to `milletconnect_internal` + `milletconnect_edge`, persistent `milletconnect_staging_storage:/app/storage`, `APP_ENV=staging`, `NODE_ENV=production`, `TRUST_PROXY_HOPS=1`, `RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`, memory/CPU limits (`512M` / `1.0`).
  - `frontend`: Connected to `milletconnect_edge`, depends on `backend` healthy, `512M` / `1.0`.
  - `reverse-proxy` (`nginx:1.27-alpine`): Only published edge entrypoint (`${STAGING_EDGE_PORT:-8080}:80`); forwards `/api/v1/*` -> `backend:5000` (with `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, `client_max_body_size 10m`) and `/*` -> `frontend:3000`.
- **Express `trust proxy` Hardening:** `backend/src/app.ts` sets `app.set("trust proxy", env.TRUST_PROXY_HOPS)` only when `TRUST_PROXY_HOPS > 0` (`0` default locally, `1` behind staging single-hop Nginx proxy), avoiding arbitrary header spoofing while keeping per-IP rate limiting accurate.

---

## 4. Environment Separation & Fail-Closed Financial Guards

- Updated `backend/src/config/env.ts` with `APP_ENV` (`local | staging | production`), `TRUST_PROXY_HOPS` (`0..5`), and `CLAMAV_HOST`/`CLAMAV_PORT`.
- Added `.superRefine` guards when `APP_ENV` is `staging` or `production`:
  - Requires `NODE_ENV=production`.
  - Rejects `replace_with_*`, `change_me`, `millet_local_dev_only`, and `dev_only` placeholders on `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `KYC_ENCRYPTION_KEY`.
  - Requires distinct JWT access and refresh secrets.
  - When `APP_ENV=production`: explicitly requires non-empty `BANK_ACCOUNT_ENCRYPTION_KEY` distinct from `KYC_ENCRYPTION_KEY` (verified inside both `env.ts` and `bank-accounts.service.ts` — fails startup cleanly without fallback).
- Payment & Payout switches remain strictly `RAZORPAY_MODE=test` and `PAYOUTS_ENABLED=false`.

---

## 5. Verification Summary

- `docker compose config --quiet` & `docker compose -f docker-compose.staging.yml config --quiet`: Both **VALID**.
- `docker build` & container smoke tests: Both images built (`654 MB` backend, `378 MB` frontend), verified non-root UID `100`, verified zero `.env` files inside containers, verified `/api/v1/health` (`appEnv: "staging"`) and frontend `/` `200 OK`, verified `APP_ENV=production` fail-closed exit when `BANK_ACCOUNT_ENCRYPTION_KEY` is missing.
- `npx prisma validate`: Valid.
- `cd backend; npm run typecheck; npm run build; npm test`: **17 / 17 test files, 57 / 57 tests passed** (including `3/3` in new `tests/env-config.test.ts`).
- `cd frontend; npm run typecheck; npm run lint; npm run build`: **0 errors, 0 warnings, 46 routes compiled**.
- `node ".../scratch/run-playwright.mjs"`: **11 / 11 specs passed (49.4s)**.
- Post-test DB cleanup verified: `users=4`, `varieties=6`, `warehouses=3`, `listings=0`, `orders=0`, `payments=0`, `refunds=0`, `settlements=0`.
