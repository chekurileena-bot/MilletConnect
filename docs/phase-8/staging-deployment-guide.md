# MilletConnect — Staging Deployment Guide (`docker-compose.staging.yml`)

**Purpose:** Step-by-step operator runbook for building and running the containerized MilletConnect staging stack cleanly in `RAZORPAY_MODE=test` and `PAYOUTS_ENABLED=false`.

---

## 1. Prerequisites
- Docker Engine & Docker Compose v2 (`docker --version` verified on v29+)
- Clean environment files derived from templates (never commit actual `.env.staging` files):
  - `backend/.env.staging` (copied from `backend/.env.staging.example`)
  - `frontend/.env.staging` (copied from `frontend/.env.staging.example`)
- Required host variables exported or placed in a root staging `.env`:
  - `STAGING_POSTGRES_USER`
  - `STAGING_POSTGRES_PASSWORD` (strong password without `change_me`)
  - `STAGING_POSTGRES_DB=milletconnect_staging`
  - `STAGING_EDGE_PORT=8080`

## 2. Generate Staging Secrets
Generate distinct cryptographic values on a trusted host (never copy `.env.example` strings):
```bash
openssl rand -hex 32  # JWT_ACCESS_SECRET
openssl rand -hex 32  # JWT_REFRESH_SECRET
openssl rand -hex 32  # KYC_ENCRYPTION_KEY
openssl rand -hex 32  # BANK_ACCOUNT_ENCRYPTION_KEY
```
Populate `DATABASE_URL` inside `backend/.env.staging` pointing at internal service `postgres:5432` matching `STAGING_POSTGRES_USER` / `STAGING_POSTGRES_PASSWORD`.

## 3. Build & Run Staging Stack
1. **Validate compose configuration:**
   ```bash
   docker compose -f docker-compose.staging.yml config --quiet
   ```
2. **Build multi-stage backend & frontend images:**
   ```bash
   docker compose -f docker-compose.staging.yml build
   ```
3. **Start PostgreSQL first & apply Prisma migrations cleanly:**
   ```bash
   docker compose -f docker-compose.staging.yml up -d postgres
   docker compose -f docker-compose.staging.yml --profile migrate run --rm migrator
   ```
4. **Bring up backend, frontend, and reverse proxy:**
   ```bash
   docker compose -f docker-compose.staging.yml up -d backend frontend reverse-proxy
   ```
5. **Verify container health & unified origin routing:**
   ```bash
   docker compose -f docker-compose.staging.yml ps
   curl -fsS http://127.0.0.1:8080/api/v1/health
   curl -I http://127.0.0.1:8080/
   ```

## 4. TLS Termination Responsibility
- `infra/nginx/staging.conf` listens on HTTP container port `80` (`STAGING_EDGE_PORT:80`) inside the Docker bridge network and preserves `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`.
- Because `auth.controller.ts` sets `mc_refresh_token` with `secure: env.NODE_ENV === "production"`, **an upstream TLS terminator (cloud ALB, Cloudflare, or host TLS Nginx/Caddy forwarding `X-Forwarded-Proto: https`) is required in live internet staging** so browsers accept and transmit `httpOnly` + `Secure` refresh cookies over HTTPS cleanly.

## 5. Limitations Pending M3–M5
- Uploaded `.enc` documents and crop images persist to a single-host Docker volume (`milletconnect_staging_storage`), not yet S3/GCS (M4).
- External ClamAV daemon (`CLAMAV_HOST`) and scheduled cron reconciliation workers are deferred to M4/M5.
- Financial operations remain strictly `RAZORPAY_MODE=test` and `PAYOUTS_ENABLED=false`.
