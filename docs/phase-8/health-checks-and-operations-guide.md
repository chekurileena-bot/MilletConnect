# MilletConnect — Health Checks & Operations Guide

## 1. Distinct Health & Readiness Endpoints

| Endpoint | Auth | Purpose | Critical vs Optional Dependencies |
| :--- | :--- | :--- | :--- |
| **`GET /api/v1/health/live`** | Public | Process & event-loop liveness probe (Kubernetes/ALB/Docker). Does **not** hit PostgreSQL so transient DB blips don't cause restart storms. | None (always `200` if Express loop responsive). |
| **`GET /api/v1/health/ready`** | Public | Readiness probe verifying critical runtime subsystems cleanly without exposing secrets/URLs/paths. | **Critical (`503` if down):** `postgresql` (`SELECT 1`), `storage`. **Conditional/Optional:** `malwareScanner` (critical in `staging`/`production`, optional in `local`), `razorpayTestGateway` & `razorpayXTestPayouts` (never cause `503` when disabled/test-unconfigured). |
| **`GET /api/v1/health`** | Public | Backward-compatible service health probe (`200`). | Process health. |
| **`GET /api/v1/admin/ops/health`** | `ADMIN` | Full readiness + `ScheduledJobRun` worker history + runtime HTTP/subsystem metrics snapshot. | Full operational visibility. |
| **`POST /api/v1/admin/ops/alerts/evaluate`** | `ADMIN` | Runs threshold & backlog alert evaluation across HTTP errors, latency, DB/storage errors, webhooks, payments, refunds, settlements & workers. | Alert evaluation + configured notifier dispatch. |
