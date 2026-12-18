# MilletConnect — Structured Logging & Redaction Guide

## 1. Format & Container Stream Separation (`backend/src/utils/logger.ts`)
- **JSON Output:** Emitted automatically when `LOG_FORMAT=json` or `APP_ENV !== "local"` / `NODE_ENV === "production"`.
- **Human-Readable Pretty Output:** Default in `APP_ENV=local` (`LOG_FORMAT=auto|pretty`).
- **Standard Streams:** `debug` / `info` write to `stdout`; `warn` / `error` write to `stderr` cleanly for container log drivers (Docker `json-file`, AWS CloudWatch Logs, FluentBit, GCP Cloud Logging).
- **Fields Included:** `timestamp` (UTC ISO-8601), `severity`, `service` (`milletconnect-backend`), `environment` (`APP_ENV`), `timezone` (`Asia/Kolkata`), `requestId`, `correlationId`, `method`, `path`, `statusCode`, `durationMs`, `errorCode`, `actorId`, `jobName`.

## 2. Request Correlation (`requestContext.middleware.ts` & `frontend/src/lib/api.ts`)
- Frontend `apiFetch` & `apiDownloadBlob` attach a safe unique `X-Correlation-Id` (`mc-fe-<uuid>`).
- Backend validates incoming `X-Request-Id` / `X-Correlation-Id` (alphanumeric/`._-`), falls back cleanly to server-generated UUIDs, echoes both headers on every HTTP response, and includes them in `logger` + `500` error payloads.

## 3. Redaction & Retention Policy
- `redactSensitiveData()` recursively strips any field whose name matches `/password|passwd|secret|token|authorization|cookie|encryption|key_secret|webhook_secret|accountnumber|ifsc|aadhaar|pan|cvv|ciphertext|authtag|rawbody|privatekey|secretaccesskey|database_url/i` -> `"[REDACTED]"`.
- String pattern scrubbing redacts Bearer JWT tokens, standalone JWTs, `rzp_live_*`/`rzp_test_*` keys, `whsec_*` webhook secrets, and PostgreSQL connection string passwords.
- File sink (`LOG_TO_FILE=true`, disabled in Docker containers) rotates at `LOG_MAX_BYTES` (`10 MB` default) with `LOG_RETENTION_DAYS=30`.
