# MilletConnect — Razorpay Sandbox Certification & Contract Test Results

**Report Date:** 2026-12-15 (Asia/Kolkata)  
**Milestone:** Phase 8 — Milestone 6  
**External Razorpay Sandbox Status:** **BLOCKED / NOT RUN** (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are unset/empty in `backend/.env`).  
**Local Adapter Contract & Live PostgreSQL Simulation Status:** **VERIFIED** (Clearly distinguished from external sandbox API execution below; zero external claims fabricated).

---

## 1. Credential Availability Check (Sanitized — Secrets Never Printed)

| Env Key | Present | Pattern / Default | Mode Enforcement |
| :--- | :---: | :--- | :--- |
| `RAZORPAY_MODE` | Default | `test` | `env.ts` `z.enum(["test"])` rejects `"live"` |
| `RAZORPAY_KEY_ID` | `false` | empty (`0` chars) | Adapter throws `503 PAYMENT_GATEWAY_NOT_CONFIGURED` |
| `RAZORPAY_KEY_SECRET` | `false` | empty (`0` chars) | Blocks HMAC checkout signature computation |
| `RAZORPAY_WEBHOOK_SECRET` | `false` | empty (`0` chars) | Webhook endpoint throws `503 WEBHOOK_SECRET_NOT_CONFIGURED` |

---

## 2. Official External Razorpay Sandbox Test Matrix (`RP-01`–`RP-12`)

Per M6 strict reporting rules, tests requiring real Razorpay test-merchant API communication against `api.razorpay.com` are recorded accurately as **BLOCKED / NOT RUN**, paired alongside what local adapter & PostgreSQL simulation suites already verified in code:

| Test ID | Scenario | External Sandbox Status | Blocker / Missing Resource | Local Simulation / Contract Evidence |
| :---: | :--- | :---: | :--- | :--- |
| `RP-01` | Create sandbox order (`POST /v1/orders`) | **BLOCKED / NOT RUN** | Missing real `rzp_test_*` `RAZORPAY_KEY_ID` / `SECRET` | `sandbox-certification.test.ts` + `e2e-phase7-m2-live.mjs` verify `partial_payment: false`, `INR` integer paise & receipt bounds via injected mock adapter |
| `RP-02` | Server-side Checkout HMAC signature validation (`order_id\|payment_id`) | **BLOCKED / NOT RUN** | Requires real Checkout modal token from `RP-01` | `payments.test.ts` + `e2e-phase7-m2-live.mjs` verify `crypto.timingSafeEqual` SHA-256 verification |
| `RP-03` | Successful payment capture flow & `OrderPaymentRecord` sync | **BLOCKED / NOT RUN** | Missing external sandbox capture | `e2e-phase7-m2-live.mjs` + `phase7-m2-ui.spec.ts` verify authoritative `fetchGatewayPayment` check & transaction capture |
| `RP-04` | Failed payment handling (`BAD_REQUEST_ERROR` / gateway failure) | **BLOCKED / NOT RUN** | Missing external sandbox test card fail | `e2e-phase7-m2-live.mjs` verifies `applyAuthoritativeFailure` preserves order state & retry safety |
| `RP-05` | Cancelled / abandoned checkout retry handling | **BLOCKED / NOT RUN** | Requires live Razorpay Checkout modal abandon | `e2e-phase7-m2-live.mjs` + `e2e-phase7-m3-live.mjs` verify retry initiation & abandoned capture recovery |
| `RP-06` | Duplicate payment callbacks & concurrent `/initiate` suppression | **BLOCKED / NOT RUN** | Requires external callback | `e2e-phase7-m2-live.mjs` verifies row locks (`FOR UPDATE`) & idempotency key deduplication |
| `RP-07` | Invalid Checkout / tampered signature rejection | **BLOCKED / NOT RUN** | Requires external order/payment pair | `payments.test.ts` + `e2e-phase7-m2-live.mjs` verify rejection without state advancement |
| `RP-08` | Raw-body Webhook HMAC validation (`X-Razorpay-Signature`) | **BLOCKED / NOT RUN** | Requires live Razorpay Dashboard webhook delivery & public HTTPS endpoint | `webhooks-reconciliation.test.ts` + `e2e-phase7-m3-live.mjs` verify exact `express.raw()` byte preservation & `401` on bad/missing signatures |
| `RP-09` | Webhook replay & duplicate delivery idempotency (`X-Razorpay-Event-Id`) | **BLOCKED / NOT RUN** | Requires Razorpay automated webhook delivery | `e2e-phase7-m3-live.mjs` verifies `(gatewayProvider, gatewayEventId)` uniqueness & safe replay acknowledgement |
| `RP-10` | Out-of-order webhook handling (e.g., `payment.authorized` / `payment.failed` arriving after `CAPTURED`) | **BLOCKED / NOT RUN** | Requires out-of-order provider events | `payment-transitions.ts` + `e2e-phase7-m3-live.mjs` + `e2e-phase7-m4-live.mjs` refuse terminal downgrades cleanly |
| `RP-11` | Pending/authorized payment reconciliation (`reconcilePendingPayments`) | **BLOCKED / NOT RUN** | Requires live `client.orders.fetchPayments` API | `e2e-phase7-m3-live.mjs` + `e2e-phase8-m5-live.mjs` verify `SKIP LOCKED` reconciliation & worker retry bounds |
| `RP-12` | Refund creation (`X-Refund-Idempotency`) & status sync (`refund.processed` / `failed`) | **BLOCKED / NOT RUN** | Requires captured sandbox `pay_*` ID for refund API | `refunds.test.ts` + `sandbox-certification.test.ts` + `e2e-phase7-m4-live.mjs` verify idempotency header, maker-checker approval, partial/full ledger math & webhook sync |

---

## 3. Executed Verification Commands (M6 Run Ledger)

| Suite / Check | Scope | Result | Exact Counts |
| :--- | :--- | :--- | :--- |
| Backend Typecheck (`tsc --noEmit`) | All TS sources + tests | **PASSED** (`exit 0`) | 0 errors |
| Backend Build (`tsc`) | Compiled `dist/` | **PASSED** (`exit 0`) | Clean compile |
| Backend Vitest (`npm test`) | Unit, adapter contracts, RBAC, M6 contracts (mocked gateway/Prisma) | **PASSED** (`exit 0`) | **20 / 20 files, 71 / 71 tests** (incl. `sandbox-certification.test.ts` 5/5) |
| Frontend Typecheck + ESLint + Build | App Router Next 15 (`tsc --noEmit`, `next lint`, `next build`) | **PASSED** (`exit 0`) | **0 lint warnings/errors**, **46 routes built** |
| Docker Compose Validation | `docker-compose.yml` & `docker-compose.staging.yml` | **PASSED** (`exit 0`) | `COMPOSE_VALID` |
| Live PostgreSQL E2E Suites | `e2e-phase5-live`, `e2e-phase6-m7-audit`, `e2e-phase7-m2..m6`, `e2e-phase8-m5-live` (mocked gateway adapter + real PostgreSQL 16) | **PASSED** (`exit 0`) | **8 / 8 scripts passed** |
| Playwright Full Browser UI Suite | Real Next 15 + Express + PostgreSQL UI flows across 4 roles | **PASSED** (`exit 0`) | **11 / 11 UI specs passed** (`46.4s`) |
| External Razorpay Sandbox (`RP-01`..`RP-12`) | Live `api.razorpay.com` test APIs & real Razorpay webhook signatures | **NOT RUN (BLOCKED)** | **0 / 12 external API checks run** (credentials missing) |
