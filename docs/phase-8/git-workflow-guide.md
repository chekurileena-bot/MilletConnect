# MilletConnect — Git Workflow & Environment Governance Guide

## 1. Repository Root & Branch Strategy
- **Default Branch:** `main` (protected — direct unreviewed pushes disabled once pushed to GitHub).
- **Feature / Fix Branches:**
  - `feat/<phase-or-ticket>-<short-slug>` (e.g., `feat/phase8-m4-object-storage`)
  - `fix/<area>-<short-slug>` (e.g., `fix/finance-csv-delimiter`)
  - `chore/<scope>-<short-slug>` (e.g., `chore/deps-prisma-7-upgrade`)
  - `docs/<scope>`
- **Pull Requests:** Every merge into `main` must arrive via Pull Request with minimum `1–2` maintainer reviews (finance/auth changes require strict security review).
- **Commit Message Conventions:** Conventional Commits (`feat(finance): ...`, `fix(auth): ...`, `ci(workflows): ...`, `docs(phase8): ...`).
- **Release Tagging:** Semantic versioning tags on verified `main` commits (`v1.0.0-staging`, `v1.0.0`) after full CI + Playwright gates pass.
- **Rollback Strategy:**
  - Stateless app rollbacks deploy the previous verified container image tag cleanly.
  - Database schema changes use forward-fix additive migrations whenever financial tables are active (never destructive `migrate reset` or column drops on audited ledgers).

---

## 2. GitHub Repository Environment Protection Setup

Create three strictly separated GitHub Environments under **Settings -> Environments**:

| GitHub Environment | Trigger Policy | Secret Boundary & Restrictions |
| :--- | :--- | :--- |
| **`development`** | Branch `develop` or manual dispatch | Local/dev non-sensitive flags only; `RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`. |
| **`staging`** | Manual dispatch / approved staging release branch after green CI | Dedicated staging PostgreSQL credentials, `APP_ENV=staging`, `TRUST_PROXY_HOPS=1`, permanently **TEST** Razorpay keys (`rzp_test_*`), `PAYOUTS_ENABLED=false`. |
| **`production`** | Protected `main` branch + **Required Manual Reviewer Approval** (wait timer + designated approvers) | Zero automated production pushes. Separate cloud KMS/Secrets Manager references, separate `BANK_ACCOUNT_ENCRYPTION_KEY`, approved commercial/GST/TDS settings only after M6 go-live sign-off. |

---

## 3. Initial Commit & Remote Checklist (Before Pushing)
1. Confirm `git status` contains zero `.env`, `.env.local`, `.env.staging`, `.env.production`, `.enc`, or `storage/` entries.
2. Add user-verified private remote only after explicit approval (`git remote add origin <verified-github-url>`).
3. Stage tracked files cleanly (`git add .`), re-verify `git status --short`, commit, and push `main` only when authorized.
4. Immediately configure GitHub Branch Protection Rules on `main`:
   - Require Pull Request reviews (`>= 1`).
   - Require status checks to pass before merging (`Backend Typecheck, Prisma, Unit Tests & Build`, `Frontend Typecheck, ESLint & Next.js Build`, `PostgreSQL 16 Migration & Seeding Check`, `Full-Stack Playwright E2E Verification`, `Docker Compose & Multi-Stage Image Validation`, `Gitleaks Repository Secret Scan`, `Production Dependency Vulnerability Audit`).
   - Disallow force-pushes and branch deletion.
