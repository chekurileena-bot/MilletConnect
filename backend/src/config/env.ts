import "dotenv/config";
import { z } from "zod";

function isPlaceholderSecret(val: string | undefined): boolean {
  if (!val) return true;
  const lower = val.trim().toLowerCase();
  return (
    lower.length === 0 ||
    lower.includes("replace_with") ||
    lower.includes("change_me") ||
    lower.includes("millet_local_dev_only") ||
    lower.includes("dev_only")
  );
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
    PORT: z.coerce.number().int().positive().default(5000),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    TZ: z.string().default("Asia/Kolkata"),
    FRONTEND_URL: z.string().url().default("http://localhost:3000"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
    JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
    JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
    JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
    DEFAULT_COUNTRY: z.string().default("IN"),
    DEFAULT_CURRENCY: z.string().default("INR"),
    DEFAULT_TIMEZONE: z.string().default("Asia/Kolkata"),
    KYC_ENCRYPTION_KEY: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/, "KYC_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)"),
    KYC_STORAGE_DIR: z.string().default("./storage/private-kyc"),
    KYC_RETENTION_DAYS: z.coerce.number().int().positive().max(3650).default(1825),
    CLAMAV_HOST: z.string().trim().optional().default(""),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
    STORAGE_PROVIDER: z.enum(["local", "s3"]).default("local"),
    STORAGE_BUCKET: z.string().trim().optional().default(""),
    STORAGE_REGION: z.string().trim().optional().default("ap-south-1"),
    STORAGE_ENDPOINT: z.string().trim().optional().default(""),
    STORAGE_PREFIX: z.string().trim().optional().default("milletconnect"),
    STORAGE_KMS_KEY_ID: z.string().trim().optional().default(""),
    STORAGE_ACCESS_KEY_ID: z.string().trim().optional().default(""),
    STORAGE_SECRET_ACCESS_KEY: z.string().trim().optional().default(""),
    STORAGE_FORCE_PATH_STYLE: z.enum(["true", "false"]).optional().default("false"),
    RAZORPAY_MODE: z.enum(["test"]).default("test"),
    RAZORPAY_KEY_ID: z.string().trim().optional().default(""),
    RAZORPAY_KEY_SECRET: z.string().trim().optional().default(""),
    RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional().default(""),
    RAZORPAY_TIMEOUT_MS: z.coerce.number().int().min(2000).max(30000).default(10000),
    REFUND_MAKER_CHECKER_THRESHOLD_PAISE: z.string().regex(/^\d+$/).optional().default("0"),
    BANK_ACCOUNT_ENCRYPTION_KEY: z
      .string()
      .trim()
      .regex(/^$|^[0-9a-fA-F]{64}$/, "BANK_ACCOUNT_ENCRYPTION_KEY must be empty or a 64-character hex string")
      .optional()
      .default(""),
    PAYOUTS_ENABLED: z.enum(["true", "false"]).optional().default("false"),
    RAZORPAYX_ACCOUNT_NUMBER: z.string().trim().optional().default(""),
    PLATFORM_FEE_BPS: z.coerce.number().int().min(0).max(5000).default(0),
    // Phase 8 M5: Structured Logging, Monitoring, Alerting & Workers
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    LOG_FORMAT: z.enum(["auto", "json", "pretty"]).default("auto"),
    LOG_TO_FILE: z.enum(["true", "false"]).optional().default("false"),
    LOG_DIR: z.string().trim().optional().default("./logs"),
    LOG_MAX_BYTES: z.coerce.number().int().min(65536).max(104857600).default(10485760),
    LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    ALERT_PROVIDER: z.enum(["local", "webhook"]).default("local"),
    ALERT_WEBHOOK_URL: z.string().trim().optional().default(""),
    ALERT_ERROR_RATE_PERCENT: z.coerce.number().min(0.1).max(100).default(5),
    ALERT_AVG_LATENCY_MS: z.coerce.number().int().min(50).max(30000).default(1500),
    ALERT_AUTH_429_THRESHOLD: z.coerce.number().int().min(1).max(10000).default(25),
    ALERT_FAILED_WEBHOOK_THRESHOLD: z.coerce.number().int().min(1).max(10000).default(3),
    ALERT_FAILED_SETTLEMENT_THRESHOLD: z.coerce.number().int().min(1).max(10000).default(1),
    ALERT_WORKER_MISS_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
    WORKERS_ENABLED: z.enum(["true", "false"]).optional().default("false"),
    WORKER_MAX_RETRIES: z.coerce.number().int().min(1).max(5).default(3),
    WORKER_RETRY_BASE_MS: z.coerce.number().int().min(50).max(30000).default(500),
    WORKER_RECON_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    WORKER_MONITOR_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
    WORKER_HOUSEKEEPING_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(10080).default(360),
    ENABLE_KYC_RETENTION_PURGE: z.enum(["true", "false"]).optional().default("false"),
  })
  .superRefine((cfg, ctx) => {
    const isDeployedEnv = cfg.APP_ENV === "staging" || cfg.APP_ENV === "production";
    if (!isDeployedEnv) return;

    if (cfg.NODE_ENV !== "production") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["NODE_ENV"],
        message: `NODE_ENV must be 'production' when APP_ENV=${cfg.APP_ENV}`,
      });
    }

    if (isPlaceholderSecret(cfg.DATABASE_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DATABASE_URL"],
        message: "DATABASE_URL must not contain local/example placeholder credentials",
      });
    }

    if (isPlaceholderSecret(cfg.JWT_ACCESS_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_ACCESS_SECRET"],
        message: "JWT_ACCESS_SECRET must not use placeholder values in staging or production",
      });
    }

    if (isPlaceholderSecret(cfg.JWT_REFRESH_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_REFRESH_SECRET"],
        message: "JWT_REFRESH_SECRET must not use placeholder values in staging or production",
      });
    }

    if (cfg.JWT_ACCESS_SECRET === cfg.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_REFRESH_SECRET"],
        message: "JWT_REFRESH_SECRET must be distinct from JWT_ACCESS_SECRET",
      });
    }

    if (isPlaceholderSecret(cfg.KYC_ENCRYPTION_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["KYC_ENCRYPTION_KEY"],
        message: "KYC_ENCRYPTION_KEY must not use placeholder values in staging or production",
      });
    }

    if (!cfg.BANK_ACCOUNT_ENCRYPTION_KEY || isPlaceholderSecret(cfg.BANK_ACCOUNT_ENCRYPTION_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["BANK_ACCOUNT_ENCRYPTION_KEY"],
        message:
          "BANK_ACCOUNT_ENCRYPTION_KEY must be explicitly configured in staging and production (no KYC key fallback)",
      });
    } else if (
      cfg.BANK_ACCOUNT_ENCRYPTION_KEY.toLowerCase() === cfg.KYC_ENCRYPTION_KEY.toLowerCase()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["BANK_ACCOUNT_ENCRYPTION_KEY"],
        message:
          "BANK_ACCOUNT_ENCRYPTION_KEY must be distinct from KYC_ENCRYPTION_KEY in staging and production",
      });
    }

    if (cfg.STORAGE_PROVIDER === "s3") {
      if (!cfg.STORAGE_BUCKET || !cfg.STORAGE_ACCESS_KEY_ID || !cfg.STORAGE_SECRET_ACCESS_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["STORAGE_BUCKET"],
          message:
            "STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, and STORAGE_SECRET_ACCESS_KEY are required when STORAGE_PROVIDER=s3",
        });
      }
      if (cfg.STORAGE_ENDPOINT && !cfg.STORAGE_ENDPOINT.startsWith("https://")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["STORAGE_ENDPOINT"],
          message: "STORAGE_ENDPOINT must use https:// TLS in staging and production",
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function loadEnv(rawEnv: NodeJS.ProcessEnv = process.env): EnvConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}

export const env = loadEnv();
