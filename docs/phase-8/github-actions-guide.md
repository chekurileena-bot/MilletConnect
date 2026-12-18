# MilletConnect — GitHub Actions CI/CD Guide

**Workflow Files:**
- `.github/workflows/ci.yml` — Build, Lint, Prisma, Postgres 16 Integration, Playwright E2E & Multi-Stage Container Verification
- `.github/workflows/security.yml` — Gitleaks Secret Scanning, Production Dependency Audit & Financial Policy Checks

---

## 1. Execution Matrix (`ci.yml`)

| Job | Runner | Purpose & Exact Commands |
| :--- | :--- | :--- |
| **`backend-quality`** | `ubuntu-latest` | `npm ci`, `npx prisma generate`, `npx prisma validate`, `npm run typecheck`, `npm run build`, `npm test` (`17` files, `57` tests). |
| **`frontend-quality`** | `ubuntu-latest` | `npm ci`, `npm run typecheck`, `npm run lint`, `npm run build` (`output: "standalone"` with `NEXT_PUBLIC_API_URL=/api/v1`, `ALLOW_LOCALHOST_IMAGES=false`). |
| **`postgres-integration`** | `ubuntu-latest` + `postgres:16-alpine` service | Runs `npx prisma migrate deploy`, `npx prisma migrate status`, and double-runs `npm run db:seed` against an isolated ephemeral DB to guarantee idempotency. |
| **`playwright-e2e`** | `ubuntu-latest` + `postgres:16-alpine` service | Installs Chromium (`playwright install --with-deps chromium`), provisions ephemeral throwaway CI `.env` inside runner VM (`RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`), starts `node dist/server.js` + `node .next/standalone/server.js`, runs all `11` Playwright specs (`CI=true`), and uploads traces/reports only on failure. |
| **`container-validation`** | `ubuntu-latest` + Docker Buildx | Validates `docker compose config --quiet` and `docker compose -f docker-compose.staging.yml config --quiet`, builds backend & frontend images (`push: false`), asserts non-root UID (`!= 0`) & zero `.env` files in images, and scans both images with Trivy (`CRITICAL,HIGH`). |

---

## 2. Verification Boundary Note
- Local checks validated both YAML files with Python `yaml.safe_load`, Compose config syntax, local `docker build` images, backend Vitest, frontend build, and Playwright locally.
- **Remote GitHub Actions execution** has **not** run yet because the repository is newly initialized locally with no remote GitHub repository configured. First PR/push after adding the approved remote will exercise the hosted `ubuntu-latest` runners.
