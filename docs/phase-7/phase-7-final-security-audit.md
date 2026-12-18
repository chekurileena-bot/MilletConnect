# MilletConnect — Phase 7, Milestone 7
# Final Financial Security Audit

**Audit Date:** 2026-12-15 (Asia/Kolkata)  
**Scope:** End-to-end financial, API, database, RBAC, and operational security review across Phase 7 Milestones 1–6 (plus integration touchpoints in Phases 1–6).  
**Payment & Payout Mode:** **TEST MODE ONLY** (`RAZORPAY_MODE=test`, `PAYOUTS_ENABLED=false`). Production payments/payouts were NOT enabled.

---

## 1. Financial Architecture & Ledger Integrity Audit

- **Monetary Representation:** All authoritative payment, refund, earning, settlement, line-item, and adjustment amounts are stored as PostgreSQL `BIGINT` paise and aggregated with JavaScript `BigInt` (zero floating-point arithmetic in authoritative totals).
- **Currency & Timezone Enforcement:** Currency is strictly `INR` across Zod schemas, gateway adapters (`RazorpayGatewayAdapter`, `RazorpayXPayoutAdapter`), and PostgreSQL `CHECK` constraints (`currency = 'INR'`). Business timestamps and analytics date ranges resolve explicitly in `Asia/Kolkata` (`+05:30`).
- **Immutability & Preservation:**
  - Financial foreign keys use `ON DELETE RESTRICT` across `Payment`, `PaymentAttempt`, `PaymentTransaction`, `PaymentWebhookEvent`, `Refund`, `RefundAttempt`, `FarmerBankAccount`, `FarmerEarning`, `FarmerSettlement`, `SettlementLineItem`, `PayoutAttempt`, and `FinancialAdjustment`.
  - Original `PurchaseOrder` prices/totals, historical `Payment.capturedAmountPaise`, and `PaymentTransaction` append-only ledger rows are preserved.
  - Refunds never automatically restock inventory or overwrite captured totals.
- **Separation of Concerns:** Buyer collections (`Payment`), farmer payable proceeds (`FarmerEarning` / `FarmerSettlement`), and platform fees/adjustments (`SettlementLineItem` / `FinancialAdjustment`) are maintained in isolated tables and reported separately on `/dashboard/admin/finance`. Buyer capture never triggers automatic farmer payout completion.

---

## 2. Payment Security Audit (M2)

- **Server-Authoritative Amount & Ownership:** `POST /api/v1/payments/orders/:orderId/initiate` validates buyer ownership (`buyerProfile.userId === req.user.id`), eligible `PurchaseOrder` status (`CONFIRMED`..`DELIVERED`), and 100% full order payable `totalAmountPaise`. Client payloads only carry an optional `idempotencyKey`.
- **Checkout Verification Guardrails:** `POST /api/v1/payments/verify-checkout` validates `razorpay_order_id`, `razorpay_payment_id`, and 64-hex `razorpay_signature`, checks HMAC-SHA256 using `crypto.timingSafeEqual`, rejects replayed/mismatched `paymentId` or `gatewayOrderId`, and **queries authoritative Razorpay order/payment status (`fetchGatewayPayment`) before applying capture**. Frontend checkout callbacks cannot independently mark a payment captured.
- **Concurrency & Idempotency:** Row-level `SELECT ... FOR UPDATE` on `PurchaseOrder` and `Payment`, unique active gateway constraints, and persisted idempotency keys prevent duplicate active payment obligations or oversettled captures.

---

## 3. Webhook Security Audit (M3)

- **Raw-Body Middleware Ordering:** `backend/src/app.ts` mounts `/api/v1/webhooks` with `express.raw({ type: "application/json", limit: "512kb" })` **before** global `express.json({ limit: "1mb" })`. `razorpayWebhookController` rejects non-`Buffer` bodies (`400 RAW_BODY_REQUIRED`).
- **Cryptographic Verification & Fail-Closed Handling:** Signature verification computes HMAC-SHA256 over exact raw bytes (`RAZORPAY_WEBHOOK_SECRET`), compares via `crypto.timingSafeEqual`, and fails closed when `RAZORPAY_WEBHOOK_SECRET` is absent or placeholder. Invalid signatures are persisted cleanly with `signatureVerified=false` without advancing financial states.
- **Replay Protection, Locks & Out-of-Order Safety:**
  - `PaymentWebhookEvent` enforces uniqueness (`gatewayProvider`, `gatewayEventId`) + `payloadHash` tracking.
  - Workers and manual batch retries (`POST /api/v1/payments/reconciliation/run`, `/webhooks/retry`) acquire `FOR UPDATE SKIP LOCKED` locks and cap retries (`retryCount` / `maxRetries`).
  - Capture/refund/payout transitions verify authoritative state and refuse out-of-order downgrades (e.g., terminal `CAPTURED`, `PROCESSED`, or `COMPLETED` records cannot revert to `FAILED`/`PENDING`/`AUTHORIZED`).

---

## 4. Refund Accounting Audit (M4)

- **Authorization & Eligibility:** Only the owning `BUYER` may initiate `POST /api/v1/payments/:paymentId/refunds`; `FARMER` and `LOGISTICS_PARTNER` are rejected (`403`). Payment must hold `CAPTURED` or `PARTIALLY_REFUNDED` status with `capturedGatewayPaymentId`.
- **Balance Reservation & Concurrency:** `createRefundRequest` and `approveRefundRequest` lock `"Payment"` (`FOR UPDATE`) and subtract both settled (`PROCESSED`) and in-flight (`CREATED`, `PENDING_APPROVAL`, `APPROVED`, `PROCESSING`) refunds from `capturedAmountPaise`, blocking cumulative over-refunding even under concurrent calls.
- **Maker-Checker & Execution Confirmation:** Admin approval rejects self-approval (`SELF_APPROVAL_FORBIDDEN`). Execution requires `POST /api/v1/admin/refunds/:refundId/execute` with explicit `confirmExecution: true` and `X-Refund-Idempotency` header protection against gateway timeouts.

---

## 5. Farmer Earnings, Settlements & Payouts Audit (M5)

- **Controlled Earnings Release:** `evaluateAndSyncOrderEarnings` requires authoritative captured payment + `DELIVERED` order status, withholds earnings during open disputes (`BLOCKED_DISPUTE`) or pending refunds (`BLOCKED_REFUND`), and deduplicates `PurchaseOrder` item ledger entries cleanly.
- **Bank Encryption & Masking:** Beneficiary account numbers are encrypted at rest with AES-256-GCM (`BANK_ACCOUNT_ENCRYPTION_KEY` or `KYC_ENCRYPTION_KEY`), verified for IFSC format & last-4 digits via SQL `CHECK` constraints, deduplicated by `(farmerProfileId, accountFingerprintHash)`, and strictly masked as `XXXXXX<last4>` across API responses, CSV exports, and error messages. Unverified bank accounts block settlement creation and approval.
- **Settlement & Payout Safety:** Line items lock earnings as `RESERVED_IN_SETTLEMENT` inside serialized transactions to prevent double-batching. Failed payouts (`FAILED`) keep underlying earnings safe (`ELIGIBLE` or recoverable) and retry with the same persisted `settlement.idempotencyKey`. `COMPLETED` payouts cannot re-execute. `RazorpayXPayoutAdapter` defaults to `PAYOUTS_ENABLED=false` (returns `503 PAYOUT_PROVIDER_NOT_CONFIGURED`) and rejects `rzp_live_*` keys.

---

## 6. Financial Analytics & Consistency Audit (M6)

- **ADMIN-Only Enforcement:** All 9 `/api/v1/admin/finance/*` routes sit behind `authenticate` + `authorize(UserRole.ADMIN)` (`401`/`403` otherwise) and frontend `<RoleGuard allowedRole="ADMIN">`.
- **Policy Accuracy & No Double Counting:** Fee policy reports `feePolicyStatus: "PENDING_OWNER_APPROVAL"` at `0 bps` alongside `gstOnFeeStatus: "PENDING_TAX_OPINION"` and `tds194OStatus: "PENDING_TAX_OPINION"`. Aggregations separate `groupBy`/`aggregate` calls so retries (`PaymentAttempt`) or line items never multiply order totals.
- **Read-Only Consistency Checks & CSV Formula Safety:** The 4 consistency checks detect discrepancies (`DISCREPANCY_DETECTED`) without auto-mutating records. CSV exports sanitize formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`), bound row counts (`<= 1000`), and record `FINANCE_CSV_REPORT_EXPORTED` audit logs.

---

## 7. M7 Confirmed Findings, Security Fixes & Justified Configurations

### Finding 1 — Auth Rate Limit Scope Review (`backend/src/app.ts` & `auth.routes.ts`)
- **Review of M6 Change:** In M6, `/api/v1/auth` was raised from `max: 100` to `max: 400` per 15-minute window because sequential browser navigation across full multi-role E2E suites invokes `POST /auth/refresh` and `GET /auth/me` > 100 times within 15 minutes. Leaving `400` on `/login` and `/register`, however, expanded the per-IP brute-force budget on credential endpoints.
- **M7 Hardening Applied:** Added a dedicated `credentialAttemptLimiter` (`max: 80` per 15-minute window when `NODE_ENV !== "test"`) specifically on `POST /api/v1/auth/login` and `POST /api/v1/auth/register` in [auth.routes.ts](../../backend/src/modules/auth/auth.routes.ts), while retaining `max: 400` across `/api/v1/auth` in [app.ts](../../backend/src/app.ts) to justify high-frequency `/refresh` & `/me` session lifecycle checks cleanly.

### Finding 2 — Unvalidated Enum Query Parameter on Admin Bank Accounts Endpoint
- **Root Cause & Risk:** `GET /api/v1/admin/bank-accounts` cast `req.query.status` directly to `VerificationStatus | undefined` without Zod schema validation. Supplying an invalid `?status=` string reached Prisma directly and triggered an unhandled 500 `PrismaClientValidationError` instead of a structured `400 VALIDATION_ERROR`.
- **M7 Fix Applied:** Added `listAdminBankAccountsQuerySchema` (`z.object({ status: z.nativeEnum(VerificationStatus).optional() })`) in [settlements.schema.ts](../../backend/src/modules/settlements/settlements.schema.ts) and wired `validateRequest({ query: listAdminBankAccountsQuerySchema })` in [admin.routes.ts](../../backend/src/modules/admin/admin.routes.ts), backed by a new regression test in [settlements.test.ts](../../backend/tests/settlements.test.ts).

### Finding 3 — Dependency Advisory Baseline (`npm audit --omit=dev`)
- **Observed Advisories:**
  - Backend (`5 high`): `deepmerge-ts` and `effect` nested under `prisma 6.19.3` (`@prisma/config`), plus `zod < 4.6.6` (remediation requires breaking upgrade to Prisma 7 / Zod 4).
  - Frontend (`1 high`, `1 moderate`): internal `postcss <= 8.5.22` bundled inside `next` 15.x (remediation requires breaking upgrade to `next@16.5.1`).
- **Disposition:** Preserved pinned Prisma `6.19.3` / Zod `3.x` / Next `15.x` stack per milestone stability rules and recorded upgrade planning in [production-readiness-checklist.md](production-readiness-checklist.md).
