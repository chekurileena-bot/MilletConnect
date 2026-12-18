# MilletConnect — Phase 7 Financial Security, Compliance & Audit Requirements

**Security Principle:** MilletConnect delegates card/UPI credential collection to a PCI-DSS compliant payment aggregator (planned: Razorpay) and never stores raw PAN card numbers, card expiry dates, CVV/CVC values, UPI PINs, or unencrypted bank credentials.

---

## 1. Gateway Credentials & Environment Boundaries

- **Secret Storage:** All gateway credentials live strictly in server-side `.env` variables (never `NEXT_PUBLIC_*`, never committed to Git, validated in `backend/src/config/env.ts` on startup):
  - `PAYMENT_GATEWAY_PROVIDER` (`RAZORPAY`)
  - `RAZORPAY_KEY_ID` (public key ID — safe to send to authenticated frontend checkout only; never secret)
  - `RAZORPAY_KEY_SECRET` (server-only, used for server API Basic Auth + signature validation)
  - `RAZORPAY_WEBHOOK_SECRET` (server-only, separate from API key secret)
  - `BANK_ACCOUNT_ENCRYPTION_KEY` (dedicated 32-byte AES-256-GCM key, or isolated KMS key)
- **Fail-Closed Startup:** Gateway write operations refuse to start or return `503 SERVICE_UNAVAILABLE` cleanly if required secrets are missing when `PAYMENTS_ENABLED=true`.

---

## 2. Webhook Security & Replay Defense

1. **Raw-Body HMAC Verification:** Express webhook route captures exact raw request bytes (`express.raw({ type: "application/json" })`) **before** JSON parsing and verifies `X-Razorpay-Signature` against `HMAC-SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)` using constant-time `crypto.timingSafeEqual`.
2. **Unauthenticated Session Boundary:** Webhook endpoint MUST bypass JWT cookie/Bearer middleware (authenticated solely via cryptographic gateway signature), with strict IP/rate limiting and `401`/`403` audit logging on invalid signatures.
3. **Replay Protection:**
   - Primary defense: PostgreSQL unique constraint `(gatewayProvider, gatewayEventId)` on `PaymentWebhookEvent`.
   - Secondary defense: Payload SHA-256 hash (`payloadHash`) comparison + `Payment` state validation (e.g., ignoring late events for already-terminal states) and optional webhook timestamp drift window where provided by the gateway.
4. **Minimal Payload Retention:** Raw webhook payloads may contain masked card/UPI identifiers; persist `payloadHash` + strictly sanitized structured summary (`sanitizedSummary`) rather than unbounded raw third-party JSON dumps.

---

## 3. Sensitive Data & PCI-DSS Boundaries

| Data Category | Permitted Storage / Display | Strictly Prohibited |
| :--- | :--- | :--- |
| **Card / UPI Checkout Data** | Gateway reference IDs (`order_...`, `pay_...`), coarse `paymentMethod` (`upi`, `netbanking`, `card`), card last-4/network if needed on receipt | Full card PAN, CVV/CVC, expiry, MPIN, netbanking passwords, raw UPI handles in unmasked public logs |
| **Farmer Banking Details** | AES-256-GCM encrypted account number (or tokenized beneficiary ID), IFSC, `accountNumberLast4` (`XXXXXX1234`), verified `BANK_CANCELLED_CHEQUE` KYC document | Plaintext bank account numbers in API responses, `AuditLog.metadata`, notifications, or frontend logs |
| **Tax / Identity (`PAN`/`GSTIN`)** | Existing Phase 2 `panMasked`, `identityReferenceLast4`, Buyer `gstin` on authorized invoices | Full Aadhaar numbers, unmasked farmer PAN in buyer/logistics responses |
| **Gateway Secrets & Keys** | Server environment variables only | API responses, frontend JS bundles, stack traces, `console.log`, error messages |

---

## 4. Access Control & Privacy Sanitization

- **Buyer Isolation:** Buyers retrieve `Payment`, `PaymentAttempt`, and `Refund` records strictly where `buyerProfile.userId === req.user.id`. Ownership checked inside database query/transaction (`403` on IDOR).
- **Farmer Isolation:** Farmers view order-level payment status (`PAID`/`PENDING`/`REFUNDED`) and their own `FarmerSettlement` + `SettlementLineItem` records where `farmerProfile.userId === req.user.id`. Buyers' gateway payment tokens/methods are hidden from Farmers.
- **Logistics Partner Isolation:** `LOGISTICS_PARTNER` receives **zero** access to payment obligations, gateway transactions, refunds, buyer payment methods, or farmer settlement amounts (`403 FORBIDDEN`).
- **Admin Governance:** Admins have read access across ledgers and write access strictly to approval/hold/adjustment workflows. All Admin financial approvals require non-empty remarks and create immutable `AuditLog` entries.

---

## 5. Immutable Auditing, Logging & Retention

- **Dual Audit Layer:**
  1. `PaymentTransaction` (append-only double-entry financial ledger).
  2. `AuditLog` (existing actor/resource/timestamp governance trail for every payment initiation override, refund approval/rejection, settlement approval/hold/retry, bank verification, and `FinancialAdjustment`).
- **Retention:** Indian GST & Income Tax commercial record rules typically mandate retaining invoices, payment ledgers, and settlement records for up to **8 years** (`Financial` retention must NOT rely on short-lived KYC auto-purge jobs). Exact legal retention window must be confirmed before archiving/purging automation is written.
- **Monitoring & Alerting Triggers:** Failed webhook signature bursts, amount/currency mismatches, duplicate gateway capture attempts, stuck `PROCESSING` payouts (>24h), and reconciliation deltas (`gateway_settled != sum(PaymentTransaction)`).

---

## 6. India Regulatory & Compliance Verification Checklist (Required Before Production Launch)

> **Important:** The items below are pre-production legal/finance verification gates — **do not** encode unverified tax percentages or compliance claims in code without formal sign-off:

1. **RBI Payment Aggregator / Nodal Settlement Compliance:** Confirm whether MilletConnect collects buyer funds through an authorized RBI-licensed Payment Aggregator (e.g., Razorpay Marketplace / Route / RazorpayX escrow-nodal flow) vs direct merchant settlement so marketplace split payouts do not trigger unlicensed PA/escrow restrictions.
2. **GST Invoicing & Platform Service Fee Tax (SAC 998599):** Verify B2B GST applicability between Farmer/FPO and Buyer (raw vs processed/packaged millets under HSN classifications) and mandatory GST invoicing on MilletConnect's platform commission fee.
3. **Income Tax Act Section 194-O (TDS on E-Commerce Participants):** Verify statutory TDS withholding obligation (`0.1%` / current Finance Act rate & exemption thresholds for individual/HUF/FPO agricultural suppliers) prior to coding `TDS_WITHHOLDING` deductions into `FarmerSettlement`.
4. **DPDP Act 2023 (India):** Ensure explicit user consent logging (`verificationConsentAt` pattern already in Phase 2), data minimization on bank/tax credentials, encrypted storage, and role-scoped access enforcement.
5. **Reconciliation SLA & Chargeback Handling:** Define dispute/chargeback hold windows against pending `FarmerSettlement` batches when buyers raise card/UPI chargebacks with issuing banks.
