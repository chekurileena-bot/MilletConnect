# MilletConnect — Production Readiness Matrix

**Assessment Date:** 2026-12-18 (Asia/Kolkata)  
**Milestone:** Phase 8 — Milestone 7  
**Classification Standard:** Strict single-category classification per row (exact allowed statuses: `Verified locally`, `Verified against external sandbox`, `Verified in cloud staging`, `Pending owner approval`, `Pending legal/accounting review`, `Pending external provider`, `Pending infrastructure`, `Not verified`).

> **Scope Disclaimer:** Local tests, local Docker PostgreSQL drills, and mocked provider/storage adapters do **not** constitute live cloud staging, external Razorpay/RazorpayX certification, or live production authorization.

---

| # | Capability / Control Area | Classification | Evidence / Exact Gap |
| :---: | :--- | :--- | :--- |
| 1 | Authentication, bcrypt hashing, JWT rotation & RBAC middleware | **Verified locally** | `auth-rbac.test.ts`, `e2e-phase2-live`, `run-playwright.mjs` (`11/11` UI specs) |
| 2 | Farmer, Buyer & Logistics onboarding + encrypted KYC storage (`AES-256-GCM`) | **Verified locally** | `kyc-security.test.ts`, `e2e-phase2-live.mjs`, `phase2-ui.spec.ts` |
| 3 | Crop listings, inventory batches, concurrency locks & public QR traceability | **Verified locally** | `crops.test.ts`, `batches.test.ts`, `e2e-phase3-live.mjs`, `e2e-phase8-m7-sim.mjs` (`5/12` orders allowed, `0` oversell) |
| 4 | B2B Marketplace search, filters, sorting, favourites, compare & supplier privacy | **Verified locally** | `marketplace.test.ts`, `e2e-phase4-live.mjs`, `phase4-ui.spec.ts` |
| 5 | Quotation negotiation, PDF generation, bulk order lifecycle & disputes | **Verified locally** | `negotiations-orders.test.ts`, `e2e-phase5-live.mjs`, `phase5-ui.spec.ts` |
| 6 | Shipment creation, carrier assignment, tracking, exceptions & encrypted POD | **Verified locally** | `shipments.test.ts`, `e2e-phase6-m7-audit.mjs`, `phase6-ui.spec.ts` |
| 7 | Payment checkout logic, `BigInt` INR paise precision & `OrderPaymentRecord` sync | **Verified locally** | `payments.test.ts`, `e2e-phase7-m2-live.mjs`, `phase7-m2-ui.spec.ts` (mocked gateway) |
| 8 | Raw-body HMAC webhook processing, replay protection & `SKIP LOCKED` reconciliation | **Verified locally** | `webhooks-reconciliation.test.ts`, `e2e-phase7-m3-live.mjs` (synthetic HMAC payloads) |
| 9 | Refund maker-checker workflow, over-refund locks & partial/full ledger math | **Verified locally** | `refunds.test.ts`, `e2e-phase7-m4-live.mjs`, `phase7-m4-ui.spec.ts` (mocked gateway) |
| 10 | Farmer earnings eligibility, bank AES-256-GCM masking & settlement batching | **Verified locally** | `settlements.test.ts`, `e2e-phase7-m5-live.mjs`, `phase7-m5-ui.spec.ts` (`PAYOUTS_ENABLED=false`) |
| 11 | Admin financial analytics, IST bucketing, consistency checks & safe CSV exports | **Verified locally** | `finance.test.ts`, `e2e-phase7-m6-live.mjs`, `phase7-m6-ui.spec.ts` |
| 12 | Storage abstraction (`S3ObjectStorageProvider`), SigV4 contract & key separation | **Verified locally** | `storage-kms.test.ts` (`5/5` incl. empty `endpoint: ""` fix via mocked `fetch`) |
| 13 | Structured JSON logging, redaction, correlation IDs, `/health/live`, `/health/ready`, alerts & workers | **Verified locally** | `monitoring-workers.test.ts`, `e2e-phase8-m5-live.mjs`, `e2e-phase8-m7-sim.mjs` |
| 14 | Local PostgreSQL 16 `pg_dump` backup & isolated restore row/migration parity | **Verified locally** | `milletconnect_m7_restore_verify` (`1,512,392` bytes, `4` users, `6` varieties, `3` warehouses, `11` migrations) |
| 15 | Docker Compose YAML validation & staging `worker` healthcheck query | **Verified locally** | `docker compose config --quiet`, `docker-compose.staging.yml` `COMPOSE_VALID`, `WORKER_HEALTHCHECK_OK` |
| 16 | External Razorpay Checkout, webhook origin & refund API sandbox suite (`RP-01`..`RP-12`) | **Pending external provider** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` unset in `.env` |
| 17 | External RazorpayX virtual payout account & test payout/webhook suite (`RX-01`..`RX-05`) | **Pending external provider** | `PAYOUTS_ENABLED=false`; `RAZORPAYX_ACCOUNT_NUMBER` & RazorpayX access absent |
| 18 | Commercial platform fee (`PLATFORM_FEE_BPS`), cooling window, refund policy & maker-checker threshold | **Pending owner approval** | `PLATFORM_FEE_BPS=0` (`PENDING_OWNER_APPROVAL`); SLA/cooling rules require owner sign-off |
| 19 | GST on platform commission & Section 194-O TDS applicability opinion | **Pending legal/accounting review** | `gstOnFeeStatus=PENDING_TAX_OPINION`, `tds194OStatus=PENDING_TAX_OPINION` |
| 20 | Farmer & Buyer Terms of Service, DPDP Act 2023 compliance & KYC purge activation | **Pending legal/accounting review** | `ENABLE_KYC_RETENTION_PURGE=false`; legal counsel sign-off required |
| 21 | Cloud staging runtime deployment (S3 private bucket, Cloud KMS CMKs, RDS WAL PITR, ClamAV, HTTPS TLS & log sink) | **Pending infrastructure** | Cloud accounts, Secrets Manager/KMS CMKs, and TLS domain not provisioned locally |
| 22 | Hosted GitHub repository remote push & CI/CD runner execution (`.github/workflows/ci.yml`, `security.yml`) | **Pending infrastructure** | Local Git `main` has `0` commits and `0` remotes by M3/M7 governance freeze |
| 23 | External HTTPS alerting delivery (`ALERT_PROVIDER=webhook` -> Slack/PagerDuty/SNS) | **Pending infrastructure** | `ALERT_PROVIDER=local` (`LOCAL_LOG_ONLY`, `externalDelivered: false`) |
| 24 | Independent Third-Party Penetration Testing (VAPT) | **Not verified** | Requires deployed cloud staging environment before commissioning independent assessor |
| 25 | Cloud auto-scaling capacity & multi-AZ failover under production internet traffic | **Not verified** | Local single-host benchmark only (`40` concurrent); cannot claim cloud-scale capacity |
