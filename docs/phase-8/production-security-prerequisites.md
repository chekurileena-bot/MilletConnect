# MilletConnect — Production Security & Compliance Prerequisites

**Purpose:** Actionable pre-deployment security gates derived strictly from the current MilletConnect codebase audit. Do not enable live payments or public production traffic until critical items below are completed.

---

## 1. Critical Technical Prerequisites (Code & Infrastructure)

1. **Secrets Manager & Distinct Encryption Keys:**
   - Provision dedicated secrets in cloud Secrets Manager / KMS (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `KYC_ENCRYPTION_KEY`, **separate** `BANK_ACCOUNT_ENCRYPTION_KEY`, Razorpay keys, DB credentials).
   - Fail startup if `NODE_ENV === "production"` encounters `replace_with_*` placeholder strings or missing `BANK_ACCOUNT_ENCRYPTION_KEY` (remove fallback sharing of `KYC_ENCRYPTION_KEY` in production).
   - Add `kid` / key-version metadata handling & re-encryption script for rotating AES-256-GCM and JWT signing keys safely.
2. **Reverse Proxy & Cookie Hardening:**
   - Configure bounded `app.set("trust proxy", 1)` in `backend/src/app.ts` when hosted behind ALB/Nginx so rate limits (`express-rate-limit`) track client IPs accurately.
   - Lock `frontend/next.config.ts` `images.remotePatterns` to production hostnames (remove `http://localhost` for production builds) and enable `output: "standalone"`.
   - Support multi-origin or strict exact-origin CORS validation alongside reverse-proxy same-origin cookie routing (`httpOnly: true`, `sameSite: "lax"`, `secure: true`).
3. **Private Durable File Storage & Mandatory Malware Daemon:**
   - Replace local container disk (`./storage/private-kyc` and `./storage/crop-images`) with private encrypted EFS (staging) / KMS-encrypted S3/GCS storage (production) so files survive container restarts and scaling.
   - Deploy internal **ClamAV daemon** (`CLAMAV_HOST`, `CLAMAV_PORT` validated in `env.ts`) and configure fail-closed malware scanning (`fail on daemon unreachable` in production instead of silent signature-only fallback).
   - Implement scheduled retention & `secureDeleteEncryptedFile` cleanup adhering to `KYC_RETENTION_DAYS` (`1825` days default).
4. **PostgreSQL Isolation, Backups & Pooling:**
   - Enforce TLS (`sslmode=require`), dedicated non-superuser app DB role (with migration role isolated to deployment steps), bounded Prisma pool sizes, daily encrypted snapshots, continuous WAL **Point-in-Time Recovery (PITR)**, and documented restore test verification.
5. **Containers, Non-Root Runtimes & CI/CD Security:**
   - Build multi-stage Docker images running as non-root Linux users (`node` UID/GID) with `.dockerignore` excluding `.env*`, `storage/`, and test artifacts.
   - Implement CI gates: dependency audit triage, Prisma migration drift validation, TypeScript/lint/unit/E2E gates, container image vulnerability scanning (`Trivy`), and mandatory human approval before production deployment.
   - Plan controlled dependency upgrades (Prisma `6 -> 7`, Zod `3 -> 4`, Next.js `15 -> 16`) to resolve transitive `npm audit` findings (`deepmerge-ts`, `effect`, `postcss`, `zod`) safely without unverified breaking changes.

---

## 2. External Gateway, Commercial Policy & Regulatory Prerequisites

| Prerequisite | Current State in Repo | Owner / Reviewer |
| :--- | :--- | :--- |
| **Razorpay Test Sandbox E2E Verification** | Adapter implemented; keys are placeholders (`isConfigured: false`) | Engineering + Authorized Razorpay Test Merchant Account |
| **RazorpayX Onboarding & Payout Validation** | Adapter implemented; `PAYOUTS_ENABLED=false` | Finance Operations + RazorpayX Account Activation |
| **Platform Commission (`PLATFORM_FEE_BPS`)** | `0` (`PENDING_OWNER_APPROVAL`) | Project Owner / Commercial Lead |
| **GST & Section 194-O TDS Policy** | `PENDING_TAX_OPINION` | Qualified Indian Chartered Accountant / Tax Counsel |
| **Settlement Cooling Window & Maker-Checker Threshold** | `REFUND_MAKER_CHECKER_THRESHOLD_PAISE=0` | Project Owner + Risk/Finance Team |
| **DPDP Privacy & Bank/KYC Retention Sign-off** | Encryption + audit logs live; retention policy review pending | Legal / Compliance Counsel |
| **External VAPT / Penetration Test** | Internal M7 audit & RBAC tests passed | Independent Security Assessor |
