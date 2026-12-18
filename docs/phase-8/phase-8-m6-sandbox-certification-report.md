# MilletConnect — Phase 8, Milestone 6 Completion Report
## External Razorpay / RazorpayX Sandbox Certification & Business Prerequisites

**Report Date:** 2026-12-15 (Asia/Kolkata)  
**Milestone Completed:** Phase 8 — Milestone 6 ONLY (`M7` NOT started)  
**Current Mode:** `RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`, `ENABLE_KYC_RETENTION_PURGE=false`, no public deployment, no live financial transactions.

---

## 1. Existing Integration Inspection
- **Gateway Payment Adapter ([razorpay.adapter.ts](../../backend/src/modules/payments/razorpay.adapter.ts)):** Enforces `rzp_test_*` keys (`LIVE_KEY_REJECTED` on `rzp_live_*`), fails closed (`503 PAYMENT_GATEWAY_NOT_CONFIGURED`) when credentials are empty/placeholders, requires `INR` and strictly positive `BigInt` paise, sets `partial_payment: false`, enforces `4–40` char receipt bounds, enforces `RAZORPAY_TIMEOUT_MS`, sends `X-Refund-Idempotency` (`1–64` chars), and performs `crypto.timingSafeEqual` HMAC-SHA256 verification on Checkout & Webhook signatures.
- **Payout Adapter ([payout.adapter.ts](../../backend/src/modules/settlements/payout.adapter.ts)):** Defaults `PAYOUTS_ENABLED=false` (`503 PAYOUT_PROVIDER_NOT_CONFIGURED`), requires `RAZORPAYX_ACCOUNT_NUMBER`, rejects `rzp_live_*`, attaches `X-Payout-Idempotency`, and handles timeout uncertainty safely (`PROCESSING` + reconciliation).
- **Webhooks & Reconciliation ([webhooks.controller.ts](../../backend/src/modules/payments/webhooks.controller.ts), [webhooks.service.ts](../../backend/src/modules/payments/webhooks.service.ts), [reconciliation.service.ts](../../backend/src/modules/payments/reconciliation.service.ts)):** Preserves exact raw request bytes before `express.json()`, enforces raw-body `Buffer` validation, deduplicates via `(gatewayProvider, gatewayEventId)`, claims events with `FOR UPDATE`, prevents terminal state downgrades on out-of-order deliveries, persists transient errors for `SKIP LOCKED` retry/recovery, and logs no raw secrets.

---

## 2. Credential Availability Status
Inspected `backend/.env` safely without exposing secrets:
- `RAZORPAY_MODE`: defaults to `test` (`z.enum(["test"])` enforced by `backend/src/config/env.ts`).
- `PAYOUTS_ENABLED`: defaults to `false`.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`: **Not configured** (empty).
- `RAZORPAYX_KEY_ID`, `RAZORPAYX_KEY_SECRET`, `RAZORPAYX_ACCOUNT_NUMBER`, `RAZORPAYX_WEBHOOK_SECRET`: **Not configured** (empty).

---

## 3. Razorpay & RazorpayX External Sandbox Certification Outcome
- **External Sandbox Calls (`RP-01`..`RP-12`, `RX-01`..`RX-05`):** **BLOCKED / NOT RUN** due to absence of authorized merchant `rzp_test_*` keys, webhook secrets, public staging webhook tunnel, and RazorpayX test source account number.
- **Local Adapter Contracts & Live PostgreSQL Simulation:** **VERIFIED** via [sandbox-certification.test.ts](../../backend/tests/sandbox-certification.test.ts) (`5/5`), [payments.test.ts](../../backend/tests/payments.test.ts), [webhooks-reconciliation.test.ts](../../backend/tests/webhooks-reconciliation.test.ts), [refunds.test.ts](../../backend/tests/refunds.test.ts), [settlements.test.ts](../../backend/tests/settlements.test.ts), and 8 live PostgreSQL E2E suites.
- Detailed test matrices recorded in [razorpay-sandbox-test-results.md](razorpay-sandbox-test-results.md) and [razorpayx-sandbox-readiness.md](razorpayx-sandbox-readiness.md).

---

## 4. Webhook Security & Financial Invariants Verified
- Raw `Buffer` preservation via `express.raw()` mounted before `express.json()` in `backend/src/app.ts` (`400 RAW_BODY_REQUIRED` otherwise).
- Fail-closed HMAC-SHA256 verification using `crypto.timingSafeEqual`; invalid signatures return `401` and audit logs without leaking payloads.
- Full-payment checkout (`partial_payment: false`), integer `BigInt` paise (`INR`), separation of buyer capture from farmer payouts, duplicate refund/settlement batch prevention, no post-refund auto-restocking, `PLATFORM_FEE_BPS=0` (`PENDING_OWNER_APPROVAL`), `gstOnFeeStatus=PENDING_TAX_OPINION`, `tds194OStatus=PENDING_TAX_OPINION`, and maker-checker refund controls (`explicitAdminApprovalRequiredForAll: true`, `selfApprovalBlocked: true`) verified intact.

---

## 5. Business, Legal & Operational Prerequisites + Readiness Checklists
- Full 17-item classified prerequisites register retained locally (`business-legal-prerequisites-register.md`, excluded from public repository history) covering `Verified`, `Pending provider`, `Pending owner approval`, `Pending legal/accounting review`, `Pending infrastructure`, and `Not applicable` items.
- Go-live technical/compliance gate checklist documented in [payment-production-readiness-checklist.md](payment-production-readiness-checklist.md).

---

## 6. Executed Commands & Post-Test Database Integrity
- Backend: `tsc --noEmit` (pass), `tsc` (pass), `vitest run` (**20/20 files, 71/71 tests passed**).
- Frontend: `tsc --noEmit` (pass), `next lint` (**0 warnings/errors**), `next build` (**46 routes compiled**).
- Docker Compose: `COMPOSE_VALID` across root & `docker-compose.staging.yml`.
- Live PostgreSQL E2E (`8/8` passed cleanly): `e2e-phase5-live`, `e2e-phase6-m7-audit`, `e2e-phase7-m2..m6`, `e2e-phase8-m5-live`.
- Playwright UI Suite: **11 / 11 specs passed (`46.4s`)**.
- Final Cleanup & Schema Integrity: Test records & orphaned encrypted test files removed (`0` test files remaining); `npx prisma migrate status` confirms `11 migrations found in prisma/migrations`, `Database schema is up to date!`; PostgreSQL seeded baseline counts confirmed (`User=4`, `MilletVariety=6`, `Warehouse=3`, `CropListing=0`, `PurchaseOrder=0`, `Payment=0`, `Refund=0`, `FarmerSettlement=0`, `ScheduledJobRun=0`, `KycDocument=0`).
