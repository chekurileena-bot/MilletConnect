# MilletConnect — Recommended Cloud Deployment Architecture (Staging & Production)

**Design Principle:** Preserve the verified **Next.js App Router + Node.js/Express TypeScript + PostgreSQL 16 (Prisma 6.19.3)** stack with minimal operational complexity, strict network segmentation for financial workloads, same-origin refresh cookie alignment, and zero-trust private file storage.

---

## 1. High-Level Topology

```
                       [ Cloudflare / WAF + DDoS + TLS 1.3 ]
                                        |
                       [ Application Load Balancer (HTTPS) ]
                         /                             \
      Path: /*  (Default)                               Path: /api/v1/*
           |                                                  |
 [ Next.js Container Service ]                  [ Express API Container Service ]
   (Standalone Node.js, non-root)                 (Private Subnet, trust proxy=1)
                                                    /        |         \
                                                   /         |          \
               [ Private S3 / GCS Bucket ] <------+          |           +--> [ ClamAV Daemon ]
                 (KMS Encrypted Docs)                        |                  (Internal VPC :3310)
                                                             v
                                            [ Managed PostgreSQL 16 (Multi-AZ) ]
                                              (PgBouncer / RDS Proxy + PITR)
                                                             ^
                                                             |
                                            [ Scheduled Worker / Cron Job ]
                                              (Payment / Refund / Payout Recon)
```

---

## 2. Why This Topology Matches Actual Repository Requirements

1. **Unified Origin Routing (`/*` -> Frontend, `/api/v1/*` -> Backend):**
   - `auth.controller.ts` sets `mc_refresh_token` with `httpOnly: true`, `sameSite: "lax"`, `secure: true` (in production), and `path: "/api/v1/auth"`.
   - Terminating HTTPS on a single ALB/CloudFront distribution (`https://app.milletconnect.in` -> `/*`, `https://app.milletconnect.in/api/v1/*` -> Express) guarantees cookies work reliably across Safari/Chrome without weakening `sameSite` to `"none"`.
2. **Backend Reverse Proxy & Rate Limiting (`trust proxy`):**
   - Express `app.ts` uses `express-rate-limit` on `/api/v1/auth` (`400`), `/login` & `/register` (`80`), `/webhooks` (`240`), `/payments` (`120`), `/refunds` (`120`), `/settlements` (`120`), and `/admin/finance` (`180`). Behind an ALB/Cloudflare proxy, **M2 must configure `app.set("trust proxy", 1)`** (controlled cleanly) so client IPs resolve from `X-Forwarded-For` rather than blocking the load balancer IP.
3. **Private Network Isolation & Managed PostgreSQL 16:**
   - Place Express API containers, PostgreSQL 16, and optional ClamAV daemon inside private VPC subnets with no public DB port (`5432` inaccessible from internet).
   - Configure **PgBouncer / RDS Proxy** or bounded Prisma pool sizes (`connection_limit=10-20` per task) with SSL (`sslmode=require`), automated daily snapshots + **Point-in-Time Recovery (PITR)** WAL archiving (`>= 7–35 days`), and restricted DB roles (migrator role vs least-privilege app role).
4. **Shared Private Object Storage for Replicas:**
   - Currently `fileSecurity.ts` writes encrypted `.enc` buffers and `crops.service.ts` writes `.jpg`/`.png` images to local container folders (`./storage/private-kyc`, `./storage/crop-images`).
   - For multi-instance scaling:
     - **Option A (Minimal M2 Staging Step):** Mount an encrypted persistent volume (AWS EFS / Azure Files / GCP Filestore) at `/app/storage` across tasks for immediate horizontal compatibility without changing application storage interfaces.
     - **Option B (Recommended Production M4+ Hardening):** Upgrade `fileSecurity.ts` to store encrypted blobs in a private S3/GCS bucket with bucket-level KMS SSE + IAM least privilege + retention lifecycle rules, and serve `crop-images` via signed/CDN read-only routes.
5. **Reconciliation Worker Separation:**
   - Move `reconcilePendingPayments`, `retryFailedWebhooks`, `reconcilePendingRefunds`, and `reconcilePendingPayouts` (`SKIP LOCKED`) onto a scheduled container task / EventBridge cron (every 5–15 min) or dedicated lightweight worker process sharing the Prisma schema so webhooks dropped during transient outages self-heal automatically.
6. **Staging vs Production Parity:**
   - Provision isolated AWS/GCP projects or accounts (`staging` vs `production`) with separate DB clusters, separate KMS keys, separate JWT secrets, and **staging locked permanently to Razorpay Test Mode** (`rzp_test_*`).
