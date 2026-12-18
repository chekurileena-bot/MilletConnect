# MilletConnect — CI/CD & Repository Security Checklist

| Security Control | Status | Implementation / Evidence |
| :--- | :--- | :--- |
| **Root `.gitignore` Coverage** | Implemented & Verified | Excludes `.env`, `.env.*`, `.env.staging`, `.env.production`, `.env.local`, `node_modules/`, `.next/`, `dist/`, `coverage/`, `test-results/`, `playwright-report/`, `storage/`, `*.enc`, `*.pem/*.key/*.crt`, `*.log`, `tmp/`, OS files; preserves `*.example` templates cleanly. |
| **Repository Secret Scan** | Passed (`0` real secret leaks) | Local regex scan across `326` trackable files found `0` unexpected credentials (only intentional mock strings in `backend/tests/` and `change_me` placeholder in `.env.example`). CI workflow integrates `gitleaks/gitleaks-action@v2` with `fetch-depth: 0`. |
| **Dependency Vulnerability Policy** | Triaged (0 Critical) | `npm audit --omit=dev --audit-level=critical` passes (`exit 0`) on both `backend` and `frontend`. `5 high` backend advisories (`prisma 6.19.3` nested `@prisma/config` deps `deepmerge-ts`/`effect` + `zod <4.6.6`) and `2` frontend advisories (`next 15.x` internal `postcss <=8.5.22`) require breaking major upgrades (Prisma 7, Zod 4, Next 16) scheduled for a controlled upgrade milestone — not silently suppressed. |
| **Container Registry & Deploy Guardrails** | Enforced | `ci.yml` sets `push: false` and scans images locally with `aquasecurity/trivy-action@0.28.0`. Zero deployment or registry push workflows exist in M3. |
| **CI Financial Safety Guard** | Enforced | `security.yml` `static-policy-checks` verifies `RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false` in staging & prod `.example` templates and fails if `.env` or `.enc` files enter tracked files. |
| **Minimal Workflow Token Permissions** | Enforced | Both `.github/workflows/ci.yml` and `.github/workflows/security.yml` restrict top-level `permissions` to `contents: read`. |
