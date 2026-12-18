# MilletConnect — Operational Resilience, Performance & Load Report

**Test Date:** 2026-12-18 (Asia/Kolkata)  
**Test Environment:** Local Windows host (`Node.js v22`), single Express worker process (`backend/dist`), local Docker PostgreSQL 16 container (`milletconnect-postgres`), `LOG_FORMAT=json`.

> **Benchmark Boundary Disclaimer:** These numbers measure single-node local development behavior using synthetic test records. They must **not** be extrapolated as cloud production throughput or multi-AZ capacity guarantees.

---

## 1. Operational Resilience Simulation Results (`e2e-phase8-m7-sim.mjs`)

| Resilience Scenario | Test Method & Fault Injected | Observed Safe Outcome |
| :--- | :--- | :--- |
| **PostgreSQL Outage & Recovery** | Simulated `$queryRaw` `ECONNREFUSED` with credentials in error string on `/health/live` & `/health/ready`, then restored DB. | `/health/live` returned `200`; `/health/ready` returned `503` without leaking credentials; recovered to `200` on restore. |
| **Unconfigured S3 / Empty Endpoint** | Instantiated `S3ObjectStorageProvider` with empty credentials and `endpoint: ""`. | Cleanly fell back to default AWS endpoint format and threw `503 STORAGE_PROVIDER_NOT_CONFIGURED` (verified post-M7 constructor fix). |
| **Malware Scanner Outage & Payload Detection** | Scanned `EICAR` test string + scanned PDF with unreachable ClamAV socket (`127.0.0.1:59998`) in `staging`. | Blocked `EICAR` (`INFECTED`); unreachable ClamAV failed closed (`FAILED`) in staging/production without marking `CLEAN`. |
| **Payment Gateway Timeout** | Injected stalled `fetchGatewayOrder` promise against `timeoutMs: 30`. | Rejected cleanly with `504 GATEWAY_TIMEOUT` without advancing payment state. |
| **Webhook Duplicate Replay & Retry Recovery** | Verified via `e2e-phase7-m3-live.mjs` & `webhooks-reconciliation.test.ts`. | Duplicate `(gatewayProvider, gatewayEventId)` safely acknowledged (`duplicate: true`); transient failure recovered via `SKIP LOCKED`. |
| **Worker Crash Lease Reclamation & Advisory Lock** | Seeded stale `STARTED` `ScheduledJobRun` (`15m` old) for `kyc_retention_check`, then triggered 2 overlapping `runScheduledJobWithLock` runs (`handlerOverride` 180ms + 40ms offset). | M7 fix reclaimed stale `STARTED` lease to `FAILED` (`Execution lease expired before completion (worker crash recovery)`); concurrent run yielded `["SKIPPED_LOCKED", "SUCCEEDED"]` with `0` stale `STARTED` rows left. |
| **Error Log Redaction** | Emitted `logger.error` containing Bearer JWT, PostgreSQL URL with password, `password`, and `accountNumber`. | Scrubbed cleanly to `Bearer [REDACTED_JWT]`, `postgresql://[REDACTED]:[REDACTED]@localhost:5432/milletconnect`, and `"[REDACTED]"`. |
| **Alert Evaluation & Graceful Worker Shutdown** | Called `evaluateAndDispatchAlerts()` after reclaimed stale worker failure; verified `drainWorkerAndExit("SIGTERM")` in M5. | Triggered `[ALERT:CRITICAL] SCHEDULED_WORKER_FAILURES` (`provider: "LOCAL_LOG_ONLY"`, `externalDelivered: false`); worker drains in-flight jobs and exits `0`. |

---

## 2. Controlled Performance & Concurrency Load Results

| Workload | Concurrency / Scale | HTTP Outcomes | Wall Time (ms) | Min / Avg / p95 / Max (ms) | Notes |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **`GET /api/v1/health/live`** | `40` concurrent requests | `40 / 40` (`200`) | `51.50` | `39.52` / `43.84` / `46.09` / `46.22` | Zero DB overhead on event loop |
| **`GET /api/v1/marketplace/listings?search=P7+M7`** | `40` concurrent requests | `40 / 40` (`200`) | `133.61` | `94.93` / `120.34` / `131.90` / `131.93` | Live PostgreSQL text search + joins |
| **`GET /api/v1/millets/varieties`** | `20` concurrent requests | `20 / 20` (`200`) | `25.17` | `24.09` / `24.24` / `24.52` / `24.52` | Seeded catalog query |
| **`POST /api/v1/orders` Overselling Contention** | `12` concurrent orders (`100 kg` each) against `500 kg` batch | `5` (`201`), `7` (`409 INSUFFICIENT_STOCK`) | `187.92` | `83.64` / `159.30` / `186.78` / `186.78` | Serialized via `SELECT ... FOR UPDATE` on `InventoryBatch`; final batch `availableQtyKg = 0`, `reservedQtyKg = 500` |
| **Scheduled Worker Pass** | `shipment_exception_monitor` | `SUCCEEDED` | `14.00` | `14.00 ms` | Advisory lock + DB count queries |

- **Memory & CPU Footprint During Load Simulation:** Node.js RSS grew from `98.67 MB` before bursts to `135.27 MB` after contention + worker run (`+36.60 MB`, well under staging `512M` backend / `256M` worker Compose limits); measured `cpuUser: 1968 ms`, `cpuSystem: 812 ms`.
- **Observed Bottlenecks & Staging/Production Capacity Notes:**
  1. Single-row contention on hot `InventoryBatch` locks serializes order creation (`~15–30 ms/tx`), creating linear wait queues under high flash bursts on one SKU batch.
  2. External ClamAV scanning, cloud S3 transfers, and live Razorpay HTTP calls add network latency outside this local loopback measurement and must be tuned in cloud staging (`connection_limit`, Gunicorn/Nginx keepalives, horizontal API replicas).
