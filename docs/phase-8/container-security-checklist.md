# MilletConnect — Container & Staging Image Security Checklist

| Check | Status | Verification Evidence |
| :--- | :--- | :--- |
| **Non-root runtime user (Backend)** | Passed | `backend/Dockerfile` creates `appuser:appgroup` and switches via `USER appuser` (`uid=100(appuser)` verified via `docker run`). |
| **Non-root runtime user (Frontend)** | Passed | `frontend/Dockerfile` creates `nextjs:nodejs` and switches via `USER nextjs` (`uid=100(nextjs)` verified via `docker run`). |
| **No `.env` or secrets baked into images** | Passed | `backend/.dockerignore` & `frontend/.dockerignore` exclude `.env` and `.env.*`; verified via `test ! -f /app/.env && test ! -f /app/.env.local`. |
| **No host `node_modules` or test artifacts copied** | Passed | `.dockerignore` files exclude `node_modules/`, `tests/`, `storage/`, `coverage/`, `test-results/`; deps installed reproducibly via `npm ci`. |
| **Dev dependencies excluded from production runtime** | Passed | Backend runs `npm prune --omit=dev` after `prisma generate` and `tsc`; Frontend runner stage copies `.next/standalone`, `.next/static`, and `public/` only. |
| **Private database network isolation** | Passed | `docker-compose.staging.yml` places `postgres` solely on `milletconnect_internal` (`internal: true`) with zero published host ports. |
| **Reverse proxy hides internal ports** | Passed | Only `reverse-proxy` exposes an edge port; `frontend:3000` and `backend:5000` bind within Docker bridge networks. |
| **Trusted proxy hop bounding** | Passed | `app.ts` enables `app.set("trust proxy", env.TRUST_PROXY_HOPS)` only when `TRUST_PROXY_HOPS > 0` (`1` in staging behind single Nginx proxy). |
| **Fail-closed startup on placeholder secrets** | Passed | Confirmed `milletconnect-backend:m2-test` exits non-zero if `APP_ENV=production` lacks distinct `BANK_ACCOUNT_ENCRYPTION_KEY` or uses placeholder secrets (`tests/env-config.test.ts`). |
| **Financial gateway safety in container defaults** | Passed | Staging Compose hard-sets `RAZORPAY_MODE=test` and `PAYOUTS_ENABLED=false`. |
| **Container healthchecks & restart policies** | Passed | PostgreSQL (`pg_isready`), Backend (`/api/v1/health`), and Frontend (`/`) healthchecks configured with `restart: unless-stopped` and CPU/memory resource caps. |
