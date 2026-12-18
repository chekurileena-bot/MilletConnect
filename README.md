# MilletConnect

**Millets & Climate-Resilient Crop Value-Chain Platform** connecting dryland millet farmers directly with D2C health-food brands and institutional buyers across India.

## Regional & Domain Configuration
- **Country:** India
- **Currency:** INR (`₹`)
- **Timezone:** `Asia/Kolkata` (IST)
- **Weight Units:** `kg`, `quintal` (`100 kg`), and `tonne` (`1,000 kg`)
- **Initial Millet Varieties:**
  - Ragi (Finger Millet)
  - Jowar (Sorghum)
  - Bajra (Pearl Millet)
  - Foxtail Millet
  - Little Millet
  - Kodo Millet

## Tech Stack
- **Frontend:** Next.js (App Router, TypeScript), Tailwind CSS
- **Backend:** Node.js, Express.js (TypeScript), Zod, JWT + RBAC
- **Database:** PostgreSQL 16 (Port 5432 via Docker Compose) + Prisma ORM

## Local Setup (Phase 1)

1. **Start PostgreSQL:**
   ```bash
   cp .env.example .env
   docker compose up -d
   ```

2. **Backend Setup:**
   ```bash
   cd backend
   cp .env.example .env
   npm install
   npx prisma generate
   npx prisma migrate dev --name init
   npm run db:seed
   npm run dev
   ```

3. **Frontend Setup:**
   ```bash
   cd frontend
   cp .env.example .env.local
   npm install
   npm run dev
   ```

> **Prisma CLI Note:** Prisma `6.19.3` is installed inside `backend/`. Always run Prisma commands (`npx prisma validate`, `npx prisma migrate status`, `npx prisma migrate deploy`, `npx prisma generate`) from inside `backend/`.

## Implemented Phases (Phases 1–8)

- **Phase 1 – Foundation & RBAC:** Dockerized PostgreSQL 16 (`Asia/Kolkata`), Express + TypeScript backend, JWT access/refresh token rotation, bcrypt password hashing, RBAC (`FARMER`, `BUYER`, `LOGISTICS_PARTNER`, `ADMIN`), audit logging, and role-specific dashboards.
- **Phase 2 – Role Onboarding & KYC Security:** Farm/Buyer/Logistics onboarding, encrypted KYC upload (`PDF`/`JPEG`/`PNG`, 5 MB max, magic-byte & payload/malware scan, AES-256-GCM storage under private UUID keys, SHA-256 verification), identity masking, and Admin verification workflow.
- **Phase 3 – Crop Inventory, Quality & Traceability:** Farmer crop listings, gram-exact inventory batches, PostgreSQL `SELECT ... FOR UPDATE` transactions preventing negative inventory, quality certification approvals, and public QR traceability (exposing only approved non-sensitive origin & grade metadata).
- **Phase 4 – B2B Millet Marketplace:** Live marketplace search/filtering by variety, location, organic/certified status, grade, price/stock sorting, supplier public profiles, favourites, saved searches, and 4-listing comparison.
- **Phase 5 – Price Negotiation & Bulk Orders:** Structured buyer RFQs, counteroffer history, PDF quotation downloads, purchase orders from accepted quotes, transactional stock reservation/cancellation release, and notifications.
- **Phase 6 – Logistics & Shipment Tracking:** Cumulative partial shipment allocation, idempotent creation, Admin carrier assignment/reassignment, pickup scheduling & confirmation, warehouse/transit tracking, encrypted Proof of Pickup & Delivery (`DeliveryProof`), exception resolution, controlled returns with explicit Admin-only inventory restoration, role dashboards, and `NotificationCenter`.
- **Phase 7 – Payments, Refunds, Farmer Settlements & Analytics (Test Mode):** Authoritative INR `BigInt` paise order checkout (`RazorpayGatewayAdapter`, `RAZORPAY_MODE=test`), raw-body HMAC webhooks & `SKIP LOCKED` reconciliation, partial/full refunds with maker-checker controls, encrypted bank beneficiaries & farmer settlement ledgers (`PAYOUTS_ENABLED=false`), and Admin financial analytics.
- **Phase 8 – Production Readiness Foundations:** Multi-stage non-root Dockerfiles, staging Compose & Nginx reverse proxy, GitHub Actions CI & security workflows, S3-compatible private object storage abstraction, structured redacting JSON logs, `/health/live` & `/health/ready` probes, and distributed advisory-locked scheduled workers.

## Phase 6 Shipment & Logistics APIs (`/api/v1/shipments`)

| Method | Endpoint | Allowed Roles | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/shipments` | `FARMER`, `ADMIN` | Create shipment (`idempotencyKey` & cumulative allocation safe) |
| `GET` | `/shipments` | All 4 roles | Role-scoped, paginated shipment listing (`page`, `limit`, `status`, `orderId`) |
| `GET` | `/shipments/:id` | Participant / `ADMIN` | Role-sanitized shipment details, history, events, documents & exceptions |
| `GET` | `/shipments/partners` | `ADMIN` | List active verified logistics partners |
| `PATCH` | `/shipments/:id/assignment` | `ADMIN` | Assign or reassign logistics partner (requires reason on reassignment) |
| `PATCH` | `/shipments/:id/pickup-schedule` | Assigned Partner, `ADMIN` | Schedule future pickup time and vehicle/driver info |
| `PATCH` | `/shipments/:id/pickup-confirm` | Assigned Partner, `ADMIN` | Confirm pickup -> `PICKED_UP` |
| `PATCH` | `/shipments/:id/tracking-status` | Assigned Partner, `ADMIN` | Validated transition (`AT_ORIGIN_WAREHOUSE`, `IN_TRANSIT`, `AT_DESTINATION_WAREHOUSE`, `OUT_FOR_DELIVERY`) |
| `POST` | `/shipments/:id/tracking-events` | Assigned Partner, `ADMIN` | Record transit/warehouse checkpoint event |
| `PATCH` | `/shipments/:id/estimated-delivery` | Assigned Partner, `ADMIN` | Update ETA and recalculate delay status |
| `POST` | `/shipments/:id/proofs/pickup` | Assigned Partner, `ADMIN` | Upload encrypted Proof of Pickup |
| `POST` | `/shipments/:id/proofs/delivery` | Assigned Partner, `ADMIN` | Upload encrypted Proof of Delivery & transition to `DELIVERED` |
| `GET` | `/shipments/:id/documents` | Participant / `ADMIN` | List permitted documents (`RETURN_RECEIPT` excluded from Buyers) |
| `GET` | `/shipments/:id/documents/:documentId` | Participant / `ADMIN` | Authenticated AES-256-GCM decryption stream |
| `PATCH` | `/shipments/:id/delivery-failure` | Assigned Partner, `ADMIN` | Record `DELIVERY_FAILED` with reason |
| `POST` | `/shipments/:id/exceptions` | Assigned Partner, `ADMIN` | Report `DAMAGE`, `DELAY`, `MISSING_ITEMS`, etc., with optional evidence |
| `GET` | `/shipments/:id/exceptions` | Participant / `ADMIN` | List exceptions on shipment |
| `GET` | `/shipments/exceptions` | `ADMIN` | Platform-wide exception queue |
| `PATCH` | `/shipments/:id/exceptions/:exceptionId` | `ADMIN` | Move to `UNDER_REVIEW`, `RESOLVED`, or `CLOSED` |
| `POST` | `/shipments/:id/return-initiation` | `ADMIN` | Authorize `RETURN_INITIATED` |
| `PATCH` | `/shipments/:id/return-confirm` | Assigned Partner, `ADMIN` | Confirm `RETURNED` (does **not** auto-restore inventory) |
| `POST` | `/shipments/:id/return-inventory-adjustment` | `ADMIN` | Explicit one-time batch `RELEASE_RESERVATION` or `MARK_DAMAGED` |

### Key Security & Integrity Guarantees
- **Role Privacy:** Buyers never receive private farm dispatch addresses or `RETURN_RECEIPT` files; Farmers and Buyers never see internal `ShipmentAssignment` notes; Logistics Partners see only their active assignment (with Admin `reason` masked) and lose access immediately upon reassignment.
- **Return Inventory Safety:** Confirming a return never restores `availableGrams`; stock release requires an explicit `ADMIN` adjustment via `/return-inventory-adjustment`, guarded against duplicate restoration (`409`).
- **Encrypted Evidence Storage:** Files (`<= 5 MB`, `PDF`/`JPEG`/`PNG`) undergo magic-byte validation, payload/malware scanning, SHA-256 hashing, and AES-256-GCM encryption outside public directories.

## Verification Commands

```bash
# Backend (from backend/)
npx prisma validate
npx prisma migrate status
npm run typecheck
npm run build
npm test

# Frontend (from frontend/)
npm run typecheck
npm run lint
npm run build
```
