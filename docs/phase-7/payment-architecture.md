# MilletConnect — Phase 7 Payment Architecture

**Status:** Milestone 1 Design Specification (Pre-Implementation)  
**Scope:** Payment Architecture, Gateway Isolation, Order Integration & RBAC Overview  
**Platform Defaults:** Country `IN` | Currency `INR (₹)` | Timezone `Asia/Kolkata` | Exact `BigInt` paise accounting

---

## 1. Existing Architecture & Gap Assessment

A full inspection of [schema.prisma](../../backend/prisma/schema.prisma), [orders.service.ts](../../backend/src/modules/orders/orders.service.ts), [negotiations.service.ts](../../backend/src/modules/negotiations/negotiations.service.ts), and [shipments.service.ts](../../backend/src/modules/shipments/shipments.service.ts) shows the following existing financial foundation and gaps:

### What Already Exists
| Component | Observed Implementation | Reusable Value for Phase 7 |
| :--- | :--- | :--- |
| **`PurchaseOrder` Monetary Fields** | `subtotalInr`, `taxInr`, `platformChargeInr` (`Decimal(14,2)`), `totalAmountInr` (`Decimal(14,2)`), and `totalAmountPaise` (`BigInt`). | Authoritative payable baseline computed on accepted `Quotation` (`BigInt(Math.round(quantity * pricePerUnitInr * 100))`). |
| **`OrderPaymentRecord`** | `1:1` record per `PurchaseOrder` created during `createBulkOrder()` with `status: "NOT_INITIATED"`, `currency: "INR"`, `expectedAmountPaise: BigInt`, `notes`. | Preserved as the order-level financial summary read by Phase 5 APIs and `OrderSummary.tsx` (`order.paymentRecord`). |
| **Order Lifecycle** | `OrderStatus` enum (`PENDING_CONFIRMATION` -> `CONFIRMED` -> `PROCESSING` -> `READY_FOR_DISPATCH` -> `DISPATCHED` -> `IN_TRANSIT` -> `DELIVERED`, plus `CANCELLED`, `DISPUTED`) with `OrderStatusHistory` and `OrderDispute`. | Provides lifecycle gates for payment eligibility, dispute freezes, and settlement unlock criteria. |
| **Return & Inventory Safety** | Returned shipments (`ShipmentStatus.RETURNED`) do **not** auto-restore stock or alter `PurchaseOrder` / `OrderPaymentRecord`. Admin adjustment is explicit and single-shot (`adjustReturnedShipmentInventory`). | Prevents financial corruption when partial/full returns trigger refund review separately from inventory restocking. |
| **KYC Bank Evidence** | `KycDocumentType` includes `BANK_CANCELLED_CHEQUE`, encrypted at rest with AES-256-GCM + SHA-256 checksums + malware scan. | Existing verified farmer KYC artifact can back Phase 7 beneficiary onboarding checks. |
| **Locking, Audit & Notifications** | Row locking via PostgreSQL `SELECT ... FOR UPDATE` inside `prisma.$transaction`, `AuditLog` (`actorId`, `action`, `resource`, `resourceId`, `metadata`), and `Notification` + `NotificationType`. | Exact concurrency, audit, and notification primitives to extend without reinventing infrastructure. |

### Observed Gaps (Why New Financial Models Are Required)
1. **No Multi-Attempt Tracking:** `OrderPaymentRecord` is strictly `1:1` per order (`orderId @unique`) with a free-form `String status`, offering no history of failed attempts, retries, gateway IDs, or expiration.
2. **No Append-Only Financial Ledger:** Updating a summary field leaves no immutable double-entry trail for payment authorizations, captures, refunds, settlements, or manual corrections.
3. **No Webhook Persistence / Replay Defense:** No persistent `gatewayEventId` deduplication or payload hash audit record exists for asynchronous gateway callbacks.
4. **No Full / Partial Refund Workflow:** No structured request, Admin approval, concurrent balance guard, or refund-attempt record exists.
5. **No Farmer Settlement Separation:** Captured buyer funds must never be conflated with completed payouts to Farmers/FPOs; no settlement ledger, fee breakdown (`SettlementLineItem`), payout state machine, or verified beneficiary account model currently exists.
6. **No Gateway Signature & Idempotency Boundaries:** No `idempotencyKey` constraints on payment/refund/payout creation or dedicated webhook middleware isolated from user JWT authentication.

---

## 2. Coexistence Strategy for `OrderPaymentRecord`

- **`OrderPaymentRecord` stays intact** as a **backward-compatible order summary projection** (`1:1` with `PurchaseOrder`). Existing Phase 5 endpoints (`orders.service.ts`) and Phase 5 UI (`OrderSummary.tsx`, `admin/orders/page.tsx`) continue reading `order.paymentRecord` without breaking changes.
- Once Phase 7 collection begins (Milestone 2+), `OrderPaymentRecord.status` and `notes` are updated **only** inside PostgreSQL transactions synchronized with authoritative `Payment` / `Refund` state transitions (e.g., `NOT_INITIATED` -> `PAYMENT_PENDING` -> `PAID` / `PARTIALLY_REFUNDED` / `REFUNDED` / `FAILED`).
- Detailed gateway obligations, retry attempts, immutable ledger entries, refunds, and farmer settlements live in dedicated Phase 7 tables rather than overloading `OrderPaymentRecord`.

---

## 3. High-Level Payment & Settlement System Architecture

```mermaid
flowchart LR
    Buyer["Buyer (Web App)"] -->|"1. Create Payment & Attempt (JWT + RBAC)"| PayAPI["Payments Service (Express)"]
    PayAPI -->|"2. Lock PurchaseOrder FOR UPDATE & Read totalAmountPaise"| PG[("PostgreSQL 16 (Prisma + Paise Ledgers)")]
    PayAPI -->|"3. Create Gateway Order (Idempotency Key)"| GW["Payment Gateway Adapter (Razorpay Interface)"]
    Buyer -->|"4. Authorized Checkout Modal"| GW
    GW -->|"5. Signed Webhook POST"| WH["Webhook Verifier Middleware (HMAC-SHA256)"]
    WH -->|"6. Store Event & Lock Payment FOR UPDATE"| PG
    PG -->|"7. Append PaymentTransaction + Update OrderPaymentRecord"| PG
    Admin["Admin"] -->|"8. Approve Refund / Settlement / Adjustment"| FinOps["Refund & Settlement Services"]
    FinOps -->|"9. Execute Gateway Refund / Payout Adapter"| GW
    FinOps -->|"10. Notify Buyer & Farmer + Write AuditLog"| Notify["Audit & Notification Services"]
```

### Module Boundaries (Planned for Milestones 2–6)
1. **Gateway Adapter Layer (`PaymentGatewayProvider` interface):** Decouples MilletConnect domain logic from vendor SDK specifics (Razorpay implementation behind an explicit interface, keeping testing and future multi-provider routing clean).
2. **`payments` Module:** Payment obligation management, attempt creation, server-side order amount verification, and receipt generation.
3. **`webhooks` Ingestion Pipeline:** Dedicated unauthenticated-by-JWT route secured strictly by HMAC-SHA256 signature verification, timestamp validation, and unique `gatewayEventId` ingestion.
4. **`refunds` Module:** Full and partial refund initiation, Admin maker-checker / approval workflow, concurrency-safe refundable balance checks, and gateway refund tracking.
5. **`settlements` Module:** Farmer payout eligibility checks (KYC + verified bank beneficiary + order delivery/dispute clearance), itemized commission/deduction calculation (`SettlementLineItem`), approval, payout execution, and reconciliation.
6. **`adjustments` / `reconciliation` Module:** Auditable `FinancialAdjustment` workflows and ledger vs gateway settlement report comparison.

---

## 4. Role-Based Access Control (RBAC) Matrix

| Action / Resource | `BUYER` | `FARMER` | `LOGISTICS_PARTNER` | `ADMIN` | Gateway Webhook |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Initiate Payment / Retry for Own `PurchaseOrder` | Allowed (Own only) | Denied (`403`) | Denied (`403`) | Support/View Only | N/A |
| View Buyer Payment & Attempt History | Own Orders Only | Summary Status Only (No Gateway/Method Credentials) | Denied (`403`) | All Orders | N/A |
| Download Payment / Refund Receipt | Own Orders Only | Denied (`403`) | Denied (`403`) | All Orders | N/A |
| Process / Mutate Payment Capture via Client | Denied | Denied | Denied | Denied | Allowed (Verified HMAC Signature Only) |
| Request Refund on Eligible Paid Order | Allowed (Own Orders) | Denied (`403`) | Denied (`403`) | Allowed | N/A |
| Approve / Reject Refund Request | Denied (`403`) | Denied (`403`) | Denied (`403`) | Allowed (`AuditLog` Required) | N/A |
| View Farmer Settlement & Line Items | Denied (`403`) | Own Settlements Only | Denied (`403`) | All Settlements | N/A |
| Submit / Verify Farmer Bank Beneficiary | Denied (`403`) | Submit Own Only | Denied (`403`) | Verify / Reject | N/A |
| Approve / Release / Hold / Retry Settlement | Denied (`403`) | Denied (`403`) | Denied (`403`) | Allowed (`AuditLog` Required) | N/A |
| Create / Approve `FinancialAdjustment` | Denied (`403`) | Denied (`403`) | Denied (`403`) | Allowed (Dual-Actor Where Configured) | N/A |
| Access Reconciliation Reports & Webhook Logs | Denied (`403`) | Denied (`403`) | Denied (`403`) | Allowed (Masked Payloads) | N/A |

---

## 5. Planned Phase 7 Milestone Dependencies

| Milestone | Scope | Prerequisite from Milestone 1 |
| :--- | :--- | :--- |
| **Milestone 2** | Additive Prisma Migration & Core Payment Obligation / Attempt APIs | Sign-off on Entity Design (`payment-database-design.md`) & Order-to-Payment Model. |
| **Milestone 3** | Razorpay Adapter, Checkout Integration & Verified Webhook Processor | Sign-off on Lifecycle & Webhook Idempotency (`payment-lifecycle.md`) + Env Secrets. |
| **Milestone 4** | Refund Workflow & Automated Order/Return Guardrails | Sign-off on Refund Approval Rules & Concurrency Invariants. |
| **Milestone 5** | Farmer Bank Beneficiary KYC, Settlement Ledger & Payout Workflow | **Sign-off on Unresolved Fee, Tax/TDS & Settlement Timing Decisions.** |
| **Milestone 6** | Buyer/Farmer/Admin Financial Dashboards, Receipts & Reconciliation Reports | Completion of Milestones 2–5 & Privacy Sanitization Verification. |

---

## 6. Unresolved Architectural Decisions Requiring Approval Before Milestone 2

1. **Payment Tranches vs Single Order Obligation:** Should bulk orders collect **100% single-payment obligation** (`PurchaseOrder` -> 1 active `Payment`), or support split milestones (e.g., `30%` Booking Advance upon `CONFIRMED` + `70%` Balance before `DISPATCHED`)? *(Schema below supports multiple `Payment` records per `PurchaseOrder` cleanly without limiting future milestones to 1:1.)*
2. **Fee, GST & Section 194-O TDS Policy:** Confirmed percentage/structure for MilletConnect platform commission, whether buyer-side `platformChargeInr` stays `0`, GST rate/treatment on platform fees, and Section 194-O e-commerce TDS withholding rules for Farmers vs FPOs.
3. **Settlement Unlock Trigger & Return Window:** Exact condition that turns a `FarmerSettlement` eligible for Admin approval (e.g., `PurchaseOrder.status == DELIVERED` + all active shipments `DELIVERED` + zero `OPEN`/`UNDER_REVIEW` `OrderDispute` or `ShipmentException` + optional `N`-day cooling period).
4. **Refund Maker-Checker Threshold:** Whether refunds require two distinct `ADMIN` actors (`requestedById != approvedById`) unconditionally or above a configurable INR threshold, and whether Farmers can initiate goodwill refunds or only Buyers/Admins.
5. **Farmer Bank Storage Policy:** Storing encrypted bank account/IFSC locally (reusing AES-256-GCM from Phase 2) paired with `BANK_CANCELLED_CHEQUE` KYC vs storing only tokenized payout-provider fund-account references (recommended for minimal PCI/PII footprint).
