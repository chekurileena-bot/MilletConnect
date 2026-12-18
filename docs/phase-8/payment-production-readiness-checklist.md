# MilletConnect — Payment Production-Readiness Checklist

**Last Updated:** 2026-12-15 (Asia/Kolkata)  
**Milestone:** Phase 8 — Milestone 6  
**Overall Verdict:** **NOT READY FOR LIVE PRODUCTION TRAFFIC** (`TEST MODE ONLY` — external Razorpay/RazorpayX sandbox keys, staging webhook endpoint certification, owner commercial sign-off, tax/legal reviews, KMS CMKs, and VAPT remain open).

---

## 1. Local & Codebase Engineering Controls (Verified)

- [x] **100% Full Payment at Checkout:** No advance, split, partial, or pay-later checkout paths enabled; Razorpay `partial_payment: false` (`Verified` in `payments.service.ts`, `razorpay.adapter.ts`, `sandbox-certification.test.ts`).
- [x] **Integer Paise Precision (`BigInt`):** All authoritative payment, refund, earning, settlement, and analytics totals stored in PostgreSQL `BIGINT` (`currency = 'INR'`) and summed with JS `BigInt` (`Verified`).
- [x] **Test-Mode Only Fail-Closed Enforcement:** `env.ts` restricts `RAZORPAY_MODE=test`; adapters throw `LIVE_KEY_REJECTED` (`500`) on `rzp_live_*` and `503 PAYMENT_GATEWAY_NOT_CONFIGURED` / `PAYOUT_PROVIDER_NOT_CONFIGURED` when keys or `PAYOUTS_ENABLED=true` are missing (`Verified`).
- [x] **Raw-Body Webhook Verification & Replay Protection:** `/api/v1/webhooks` mounted with `express.raw()` prior to `express.json()`, verified via `crypto.timingSafeEqual`, deduplicated via `(gatewayProvider, gatewayEventId)` unique constraint, and claimed with `FOR UPDATE` (`Verified`).
- [x] **Financial Ledger Separation & Maker-Checker Controls:** Refund execution (`confirmExecution: true`, non-self Admin approval) and Farmer Settlements (separate from Buyer Capture, `DELIVERED` + no open dispute/refund gate, encrypted masked bank accounts `XXXXXX<last4>`) tested cleanly (`Verified`).
- [x] **Structured Logging, Correlation & Scheduled Reconciliation Workers (M5):** JSON logs redact tokens, keys, bank details, and URLs; `X-Correlation-Id` propagated across frontend->backend; locked (`pg_try_advisory_xact_lock`) workers cover `payment_reconciliation`, `webhook_recovery`, `settlement_status_monitor`, `shipment_exception_monitor`, `kyc_retention_check`, and `temp_artifact_cleanup` (`Verified`).

---

## 2. External Sandbox Certification Gates (BLOCKED / Pending Credentials)

- [ ] **Configure Authorized Razorpay Test Merchant Keys:** Set valid `rzp_test_*` `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` inside **staging Secrets Manager** (never commit to Git).
- [ ] **Execute All 12 External Razorpay Sandbox Flows (`RP-01`..`RP-12`):** Order creation, Checkout modal signature verification, captured payment, failed/cancelled handling, duplicate callback suppression, invalid signature rejection, live webhook HMAC validation, replay & out-of-order delivery, pending reconciliation, and sandbox refund create/sync.
- [ ] **Configure & Certify RazorpayX Test Sandbox (`RX-01`..`RX-05`):** Activate RazorpayX sandbox virtual account (`RAZORPAYX_ACCOUNT_NUMBER`), temporarily set `PAYOUTS_ENABLED=true` *in staging sandbox only* with synthetic IFSC/account data, and verify `POST /v1/payouts` + `payout.processed`/`reversed`/`failed` webhooks & UTR capture.
- [ ] **Reset Staging Safely Before Go-Live Review:** Purge synthetic sandbox test rows cleanly and confirm `PAYOUTS_ENABLED` posture before M7 release readiness review.

---

## 3. Infrastructure, Security, Legal & Business Gates (Pre-M7 / Pre-Launch)

- [ ] **Owner Sign-Off (`Pending owner approval`):** Approve commercial `PLATFORM_FEE_BPS`, settlement cooling-period duration, cancellation/refund policy matrix, and `REFUND_MAKER_CHECKER_THRESHOLD_PAISE`.
- [ ] **CA & Legal Sign-Off (`Pending legal/accounting review`):** Written tax opinions on GST (exempt produce vs 18% fee GST) and Income Tax Section 194-O TDS; legal approval of Farmer/Buyer B2B Terms and DPDP Act compliance + retention policy (`ENABLE_KYC_RETENTION_PURGE`).
- [ ] **Cloud Infrastructure Hardening (`Pending infrastructure`):** Provision AWS/GCP KMS CMKs (`KYC_ENCRYPTION_KEY`, distinct `BANK_ACCOUNT_ENCRYPTION_KEY`), S3 private object storage, internal ClamAV daemon, PostgreSQL TLS + WAL PITR restore drill, external TLS `ALERT_WEBHOOK_URL`, and cloud container log collection.
- [ ] **Security & Dependency Verification (`Pending infrastructure`):** Commission external VAPT against deployed staging environment and plan controlled major upgrades (Prisma `6 -> 7`, Zod `3 -> 4`, Next `15 -> 16`) for transitive advisory resolution.
