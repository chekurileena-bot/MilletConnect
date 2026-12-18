# MilletConnect — Phase 7 Production-Readiness Gap Assessment & Checklist

**Current Classification:** **NOT PRODUCTION-READY** (Pre-production TEST MODE platform with external gateway, legal/tax, and operational dependencies pending).  
**Last Reviewed:** 2026-12-15 (Asia/Kolkata)

---

## 1. Status Matrix

### A. Implemented and Tested (Automated Unit, Live PostgreSQL & Playwright E2E)
- [x] Authoritative server-side INR `BigInt` paise order checkout (`RazorpayGatewayAdapter`, test-mode enforcement, HMAC signature verification, `applyAuthoritativeCapture`).
- [x] Durable raw-body webhook ingestion (`POST /api/v1/webhooks/razorpay`), `timingSafeEqual` verification, duplicate event suppression, `SKIP LOCKED` reconciliation & retry limits.
- [x] Partial & full refund workflows, balance reservation against concurrent over-refunding, maker-checker approval, explicit execution confirmation, and `OrderPaymentRecord` sync.
- [x] Delivery-based farmer earnings ledger, dispute/refund holds, AES-256-GCM bank account encryption, masked API responses (`XXXXXX<last4>`), concurrent-safe settlement batching, holds/rejects, and reconciliation.
- [x] ADMIN-only financial analytics dashboard (`/dashboard/admin/finance`), `Asia/Kolkata` bucketing, 14 operational exception queues, 4 read-only cross-ledger consistency checks, and formula-safe audited CSV exports.
- [x] PostgreSQL `CHECK` constraints, `UNIQUE` idempotency/gateway keys, and `ON DELETE RESTRICT` financial integrity rules across 10 applied migrations.

### B. Implemented but Externally Unverified
- [ ] **Real Razorpay Test Sandbox Calls:** End-to-end API handshake, Checkout modal token flow, payment capture webhook, and gateway refund calls against real `rzp_test_*` keys from an authorized Razorpay test merchant dashboard (`backend/.env` test keys & webhook URL tunnel verification).
- [ ] **Real RazorpayX Test Payout Execution:** End-to-end contact/fund-account/payout API & `payout.processed` / `payout.reversed` webhook callbacks with `PAYOUTS_ENABLED=true` and an active `RAZORPAYX_ACCOUNT_NUMBER`.
- [ ] **Bank Account Verification Readiness:** Penny-drop / fund-account validation integration or standardized Admin SOP verification against uploaded cancelled cheques (`BANK_CANCELLED_CHEQUE`) in staging.

### C. Awaiting Business Owner Decision
- [ ] **Platform Commission Policy (`PLATFORM_FEE_BPS`):** Currently `0 bps` (`PENDING_OWNER_APPROVAL`). Commercial take-rate, category exemptions, and FPO vs individual farmer fee tiers require signed owner approval before enabling non-zero fees.
- [ ] **Settlement Cooling-Period / Escrow Hold Rule:** Confirm whether an explicit post-delivery settlement cooling window (e.g., 24–72 hours for buyer dispute claims) is required before `FarmerEarning` transitions to `ELIGIBLE`.
- [ ] **Maker-Checker Refund Threshold:** Configure `REFUND_MAKER_CHECKER_THRESHOLD_PAISE` policy and assign distinct Admin operator accounts for high-value refund approvals.

### D. Awaiting External Provider or Regulatory / Tax Review
- [ ] **GST & Statutory Tax Review (`PENDING_TAX_OPINION`):** Qualified Chartered Accountant / tax counsel sign-off on GST treatment of platform fees and Section 194-O e-commerce TDS withholding obligations before charging commissions or running live payouts.
- [ ] **Razorpay & RazorpayX Live Merchant KYC Onboarding:** Business registration, bank settlement account, webhook signing secret provisioning, and live payout whitelisting.
- [ ] **Privacy & Data-Retention Policy Review:** Legal review of DPDP Act compliance, encrypted bank account retention periods, and KYC document archival/purge schedules (`KYC_RETENTION_DAYS`).

### E. Operational & Security Items Outside Phase 7 Code Scope
- [ ] **Secrets Management & Key Rotation:** Migrate `.env` secrets (`JWT_*`, `KYC_ENCRYPTION_KEY`, `BANK_ACCOUNT_ENCRYPTION_KEY`, Razorpay keys) into a cloud KMS / secret manager (AWS Secrets Manager / GCP Secret Manager / HashiCorp Vault) with dedicated separate `BANK_ACCOUNT_ENCRYPTION_KEY` in production.
- [ ] **Monitoring, Alerting & Background Schedulers:** Automate scheduled cron/worker execution of payment, refund, and payout reconciliation endpoints plus webhook dead-letter alerting (`reconciliation`, `exceptions`).
- [ ] **Backup, DR & Rollback Runbook:** Automated PostgreSQL point-in-time recovery (PITR), tested restore drills, and migration rollback/forward-fix runbooks.
- [ ] **Framework Dependency Upgrades:** Schedule controlled testing for Prisma 6 -> 7, Zod 3 -> 4, and Next.js 15 -> 16 updates to resolve nested transitive `npm audit` advisories cleanly.
- [ ] **External Penetration Testing & Production TLS/CORS Hardening:** Independent VAPT, strict production `FRONTEND_URL` origin pinning, CSP tuning, and live-mode credential guard review.
