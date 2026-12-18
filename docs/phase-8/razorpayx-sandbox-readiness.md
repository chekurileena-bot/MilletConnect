# MilletConnect — RazorpayX Sandbox Payout Readiness Assessment

**Assessment Date:** 2026-12-15 (Asia/Kolkata)  
**Milestone:** Phase 8 — Milestone 6  
**External RazorpayX Sandbox Status:** **BLOCKED / NOT RUN** (Provider credentials and RazorpayX source account number are not configured; `PAYOUTS_ENABLED=false`)

---

## 1. Environment & Credential Inspection Summary

Inspected `backend/.env` and `backend/src/config/env.ts` without exposing secret values:

| Variable | Configured State | Safety Behavior Enforced |
| :--- | :--- | :--- |
| `RAZORPAY_MODE` | `(unset)` -> defaults to `test` | `env.ts` `z.enum(["test"])` rejects `"live"` at boot |
| `PAYOUTS_ENABLED` | `(unset)` -> defaults to `"false"` | `RazorpayXPayoutAdapter.isPayoutEnabled()` returns `false` |
| `RAZORPAY_KEY_ID` | Empty (`0` chars) | Adapter throws `503 PAYOUT_PROVIDER_NOT_CONFIGURED` / `PAYMENT_GATEWAY_NOT_CONFIGURED` |
| `RAZORPAY_KEY_SECRET` | Empty (`0` chars) | Blocks Basic auth header construction |
| `RAZORPAYX_KEY_ID` / `RAZORPAYX_KEY_SECRET` | Empty (`0` chars) | Not configured (`RazorpayXPayoutAdapter` currently shares `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` via config) |
| `RAZORPAYX_ACCOUNT_NUMBER` | Empty (`0` chars) | Adapter explicitly blocks execution (`RAZORPAYX_ACCOUNT_NUMBER is missing`) |
| `RAZORPAYX_WEBHOOK_SECRET` | Empty (`0` chars) | Separate RazorpayX webhook secret not set (`ingestRazorpayWebhook` verifies `RAZORPAY_WEBHOOK_SECRET`) |

---

## 2. Implemented Adapter & Settlement Safety Controls (Verified Locally)

The following code controls in `backend/src/modules/settlements/` were inspected and contract-tested locally (`settlements.test.ts` + `sandbox-certification.test.ts`):

1. **Fail-Closed Gate (`payout.adapter.ts`):**
   - When `PAYOUTS_ENABLED=false`, credentials are missing, or `RAZORPAYX_ACCOUNT_NUMBER` is absent, `getProviderCapabilities()` returns `enabled: false` and `createPayout()` / `fetchPayoutStatus()` throw `503 PAYOUT_PROVIDER_NOT_CONFIGURED`.
   - `rzp_live_*` keys are strictly rejected (`500 LIVE_KEY_REJECTED`); non-`rzp_test_*` keys are rejected (`500 INVALID_TEST_KEY_ID`).
2. **Idempotency & Payload Contract (`RazorpayXPayoutAdapter`):**
   - Sends `POST https://api.razorpay.com/v1/payouts` with `X-Payout-Idempotency: input.idempotencyKey`, `currency: "INR"`, positive integer paise `amount`, `purpose: "payout"`, `queue_if_low_balance: false`, and `reference_id: input.settlementNumber`.
   - Enforces HTTP timeout (`RAZORPAY_TIMEOUT_MS`), leaving settlements in `PROCESSING` on gateway timeout (`504 GATEWAY_TIMEOUT`) until reconciliation resolves final status.
3. **Encrypted Bank Beneficiary & Maker-Checker Workflow:**
   - Bank accounts (`FarmerBankAccount`) encrypt account numbers with AES-256-GCM (`BANK_ACCOUNT_ENCRYPTION_KEY`), mask outputs as `XXXXXX<last4>`, deduplicate via fingerprint hash, and require Admin verification before settlement inclusion.
   - Farmer earnings release (`evaluateAndSyncOrderEarnings`) requires captured full payment + `DELIVERED` order + no active disputes or pending refunds.
   - Settlement creation reserves earnings (`RESERVED_IN_SETTLEMENT`), requires Admin approval + explicit `confirmExecution: true`, and preserves previous earnings safely if payout fails.
4. **Webhook Event Support (`webhooks.service.ts`):**
   - Handles `payout.initiated`, `payout.processed`, `payout.failed`, and `payout.reversed` via raw-body HMAC verification, `settlementId` lookup, amount/currency matching, and reconciliation fallback when `fetchPayoutStatus` is enabled.

---

## 3. External RazorpayX Sandbox Certification Checklist (NOT RUN — Pending Account & Keys)

| Test ID | Scenario | Status | Exact Blocker / Prerequisite |
| :--- | :--- | :--- | :--- |
| `RX-01` | RazorpayX account authentication & `GET /v1/payouts` read probe | **NOT RUN** | Missing RazorpayX sandbox `rzp_test_*` keys & activated RazorpayX sandbox |
| `RX-02` | Synthetic bank account beneficiary & contact / fund-account creation | **NOT RUN** | Missing RazorpayX sandbox access (`Contact` / `Fund Account` API test account) |
| `RX-03` | Sandbox `POST /v1/payouts` IMPS/NEFT execution with `X-Payout-Idempotency` | **BLOCKED** | `PAYOUTS_ENABLED=false` & missing `RAZORPAYX_ACCOUNT_NUMBER` |
| `RX-04` | Sandbox payout `processed` / `reversed` / `failed` webhook verification & UTR capture | **NOT RUN** | Requires live RazorpayX sandbox webhook secret & HTTPS tunnel |
| `RX-05` | Duplicate payout webhook replay & `reconcilePendingPayouts` recovery | **NOT RUN** (Verified only via local mocks/PG unit checks) | Requires external RazorpayX sandbox payout IDs |

---

## 4. Required Prerequisites Before Any RazorpayX Execution

1. **Provider Activation (`Pending provider`):** Enable RazorpayX Business Banking / Payouts on the merchant account and obtain sandbox test `RAZORPAYX_ACCOUNT_NUMBER`.
2. **Webhook Secret Alignment (`Pending provider` / `Pending infrastructure`):** Confirm whether RazorpayX payout webhooks share `RAZORPAY_WEBHOOK_SECRET` or use a separate `RAZORPAYX_WEBHOOK_SECRET` (if separate, wire dual secret support before turning on live RazorpayX webhooks).
3. **Separate Sandbox Payout Test Gate (`Pending owner approval`):** Obtain explicit owner approval before temporarily setting `PAYOUTS_ENABLED=true` solely inside a staging sandbox environment with synthetic bank details.
4. **Production Flag Lock (`Verified`):** Keep `PAYOUTS_ENABLED=false` locally and in staging/production templates until M6 external certification + tax/legal prerequisites are signed off.
