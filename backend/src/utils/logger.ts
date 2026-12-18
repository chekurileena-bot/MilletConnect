import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|authorization|cookie|encryption|key_secret|webhook_secret|accountnumber|ifsc|aadhaar|pan|cvv|ciphertext|authtag|rawbody|privatekey|secretaccesskey|database_url/i;

const TOKEN_VALUE_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  { re: /Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, replacement: "Bearer [REDACTED_JWT]" },
  { re: /eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/g, replacement: "[REDACTED_JWT]" },
  { re: /rzp_(live|test)_[A-Za-z0-9]+/g, replacement: "rzp_$1_[REDACTED]" },
  { re: /whsec_[A-Za-z0-9_]+/g, replacement: "whsec_[REDACTED]" },
  { re: /postgresql:\/\/[^:\s]+:[^@\s]+@/gi, replacement: "postgresql://[REDACTED]:[REDACTED]@"},
];

export function redactString(input: string): string {
  let out = input;
  for (const rule of TOKEN_VALUE_PATTERNS) {
    out = out.replace(rule.re, rule.replacement);
  }
  return out;
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return "[MAX_DEPTH]";

  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      ...(env.NODE_ENV === "development" && value.stack
        ? { stack: redactString(value.stack) }
        : {}),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface LogEntryInput {
  level: LogLevel;
  message: string;
  requestId?: string;
  correlationId?: string;
  errorCode?: string;
  durationMs?: number;
  method?: string;
  path?: string;
  statusCode?: number;
  actorId?: string;
  jobName?: string;
  meta?: Record<string, unknown>;
}

function shouldEmitJson(): boolean {
  if (env.LOG_FORMAT === "json") return true;
  if (env.LOG_FORMAT === "pretty") return false;
  return env.APP_ENV !== "local" || env.NODE_ENV === "production";
}

function writeRotatingLogLine(line: string) {
  if (env.LOG_TO_FILE !== "true") return;
  try {
    const dir = path.resolve(process.cwd(), env.LOG_DIR);
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, "milletconnect-app.log");
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      if (stat.size >= env.LOG_MAX_BYTES) {
        const archive = path.join(
          dir,
          `milletconnect-app-${new Date().toISOString().replace(/[:.]/g, "-")}.log`
        );
        fs.renameSync(filePath, archive);
      }
    }
    fs.appendFileSync(filePath, `${line}\n`, { encoding: "utf8" });
  } catch {
    // Logging file sink errors must never crash request handling
  }
}

export function formatStructuredLog(entry: LogEntryInput): string {
  const payload = {
    timestamp: new Date().toISOString(),
    severity: entry.level.toUpperCase(),
    service: "milletconnect-backend",
    environment: env.APP_ENV,
    timezone: env.DEFAULT_TIMEZONE,
    message: redactString(entry.message),
    ...(entry.requestId ? { requestId: entry.requestId } : {}),
    ...(entry.correlationId ? { correlationId: entry.correlationId } : {}),
    ...(entry.method ? { method: entry.method } : {}),
    ...(entry.path ? { path: entry.path } : {}),
    ...(entry.statusCode !== undefined ? { statusCode: entry.statusCode } : {}),
    ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
    ...(entry.errorCode ? { errorCode: entry.errorCode } : {}),
    ...(entry.actorId ? { actorId: entry.actorId } : {}),
    ...(entry.jobName ? { jobName: entry.jobName } : {}),
    ...(entry.meta ? { meta: redactSensitiveData(entry.meta) } : {}),
  };

  if (shouldEmitJson()) {
    return JSON.stringify(payload);
  }

  const reqTag = payload.correlationId ? ` [corr=${payload.correlationId}]` : "";
  const durTag = payload.durationMs !== undefined ? ` (${payload.durationMs}ms)` : "";
  const codeTag = payload.errorCode ? ` code=${payload.errorCode}` : "";
  return `${payload.timestamp} [${payload.severity}]${reqTag} ${payload.message}${codeTag}${durTag}`;
}

export function emitLog(
  entry: LogEntryInput,
  options?: { forceWriteInTest?: boolean }
): string {
  const formatted = formatStructuredLog(entry);
  if (LEVEL_RANK[entry.level] < LEVEL_RANK[env.LOG_LEVEL]) {
    return formatted;
  }
  if (env.NODE_ENV === "test" && !options?.forceWriteInTest) {
    return formatted;
  }

  if (entry.level === "error" || entry.level === "warn") {
    process.stderr.write(`${formatted}\n`);
  } else {
    process.stdout.write(`${formatted}\n`);
  }

  writeRotatingLogLine(formatted);
  return formatted;
}

export const logger = {
  debug: (message: string, ctx: Omit<LogEntryInput, "level" | "message"> = {}) =>
    emitLog({ level: "debug", message, ...ctx }),
  info: (message: string, ctx: Omit<LogEntryInput, "level" | "message"> = {}) =>
    emitLog({ level: "info", message, ...ctx }),
  warn: (message: string, ctx: Omit<LogEntryInput, "level" | "message"> = {}) =>
    emitLog({ level: "warn", message, ...ctx }),
  error: (message: string, ctx: Omit<LogEntryInput, "level" | "message"> = {}) =>
    emitLog({ level: "error", message, ...ctx }),
};
