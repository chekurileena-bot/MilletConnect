# MilletConnect — Monitoring & Alerting Guide

## 1. Metrics Telemetry (`backend/src/modules/monitoring/metrics.service.ts`)
- Tracks HTTP request counts, `2xx`/`4xx`/`5xx`, `401`/`403` auth rejects, `429` rate-limit hits, average/max API latency (ms), DB query errors, storage failures, malware upload blocks, and webhook failures.
- Exposed only to `ADMIN` via `GET /api/v1/admin/ops/health`.

## 2. Configurable Alert Thresholds (`backend/src/config/env.ts`)

| Variable | Default | Severity | Purpose |
| :--- | :--- | :--- | :--- |
| `ALERT_ERROR_RATE_PERCENT` | `5` | `CRITICAL` | HTTP 5xx percentage when request volume >= 10 |
| `ALERT_AVG_LATENCY_MS` | `1500` | `WARNING` | Average request duration threshold |
| `ALERT_AUTH_429_THRESHOLD` | `25` | `WARNING` | Authentication / API rate-limit hit spike |
| `ALERT_FAILED_WEBHOOK_THRESHOLD` | `3` | `CRITICAL` | Unresolved `PaymentWebhookEvent` `FAILED` backlog |
| `ALERT_FAILED_SETTLEMENT_THRESHOLD` | `1` | `CRITICAL` | Failed `FarmerSettlement` payout backlog |
| `ALERT_WORKER_MISS_MINUTES` | `60` | `CRITICAL` | Worker missed-execution alert threshold (`24h` failures check) |
| `ALERT_PROVIDER` / `ALERT_WEBHOOK_URL` | `local` / `""` | — | Provider-neutral interface (`LocalConsoleAlertNotifier` locally; HTTPS webhook when configured) |

## 3. External Provider Integration Notes
- With default `ALERT_PROVIDER=local`, `LocalConsoleAlertNotifier` emits structured `[ALERT:<SEVERITY>]` logs locally (`externalDelivered: false`). **No email, SMS, or Slack alerts are sent in local mode.**
- In staging/production, set `ALERT_PROVIDER=webhook` and inject a TLS `https://` endpoint in `ALERT_WEBHOOK_URL` via cloud Secrets Manager (compatible with Slack Incoming Webhooks, PagerDuty Events, or AWS SNS HTTP bridge).
