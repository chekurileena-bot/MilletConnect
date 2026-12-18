import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

process.env.NODE_ENV = process.env.NODE_ENV || "test";
process.env.APP_ENV = process.env.APP_ENV || "local";
process.env.DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY =
  process.env.KYC_ENCRYPTION_KEY || crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3000";
process.env.RAZORPAY_MODE = process.env.RAZORPAY_MODE || "test";
process.env.PAYOUTS_ENABLED = process.env.PAYOUTS_ENABLED || "false";

function validBaseEnv() {
  return {
    NODE_ENV: "production",
    APP_ENV: "production",
    PORT: "5000",
    TRUST_PROXY_HOPS: "1",
    FRONTEND_URL: "https://app.milletconnect.in",
    DATABASE_URL: "postgresql://prod_app:StrongProdPass99!@db.internal:5432/milletconnect",
    JWT_ACCESS_SECRET: crypto.randomBytes(32).toString("hex"),
    JWT_REFRESH_SECRET: crypto.randomBytes(32).toString("hex"),
    KYC_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
    BANK_ACCOUNT_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
    RAZORPAY_MODE: "test",
    PAYOUTS_ENABLED: "false",
  } satisfies NodeJS.ProcessEnv;
}

describe("Phase 8 M2 Environment Separation & Fail-Closed Production Guards", () => {
  let loadEnv: typeof import("../src/config/env").loadEnv;

  beforeAll(async () => {
    ({ loadEnv } = await import("../src/config/env"));
  });

  it("allows local development defaults cleanly with APP_ENV=local", () => {
    const parsed = loadEnv({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://millet_user:millet_local_dev_only@localhost:5432/milletconnect",
      JWT_ACCESS_SECRET: "local_dev_access_secret_at_least_32_characters",
      JWT_REFRESH_SECRET: "local_dev_refresh_secret_at_least_32_characters",
      KYC_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
    });

    expect(parsed.APP_ENV).toBe("local");
    expect(parsed.TRUST_PROXY_HOPS).toBe(0);
    expect(parsed.RAZORPAY_MODE).toBe("test");
    expect(parsed.PAYOUTS_ENABLED).toBe("false");
  });

  it("enforces production NODE_ENV, non-placeholder secrets, and distinct JWT keys in staging/production", () => {
    const valid = loadEnv(validBaseEnv());
    expect(valid.APP_ENV).toBe("production");
    expect(valid.TRUST_PROXY_HOPS).toBe(1);

    const sameJwt = { ...validBaseEnv() };
    sameJwt.JWT_REFRESH_SECRET = sameJwt.JWT_ACCESS_SECRET;
    expect(() => loadEnv(sameJwt)).toThrow(/distinct from JWT_ACCESS_SECRET/i);

    const placeholderAccess = {
      ...validBaseEnv(),
      APP_ENV: "staging",
      JWT_ACCESS_SECRET: "replace_with_a_strong_32_plus_char_access_secret_key",
    };
    expect(() => loadEnv(placeholderAccess)).toThrow(/placeholder/i);

    const nonProdNodeEnv = {
      ...validBaseEnv(),
      APP_ENV: "staging",
      NODE_ENV: "development",
    };
    expect(() => loadEnv(nonProdNodeEnv)).toThrow(/NODE_ENV must be 'production'/i);
  });

  it("forbids empty or KYC-identical BANK_ACCOUNT_ENCRYPTION_KEY in staging and production", () => {
    for (const targetEnv of ["staging", "production"] as const) {
      const missingBankKey = {
        ...validBaseEnv(),
        APP_ENV: targetEnv,
        BANK_ACCOUNT_ENCRYPTION_KEY: "",
      };
      expect(() => loadEnv(missingBankKey)).toThrow(
        /BANK_ACCOUNT_ENCRYPTION_KEY must be explicitly configured/i
      );

      const identicalKeys = { ...validBaseEnv(), APP_ENV: targetEnv };
      identicalKeys.BANK_ACCOUNT_ENCRYPTION_KEY = identicalKeys.KYC_ENCRYPTION_KEY;
      expect(() => loadEnv(identicalKeys)).toThrow(
        /distinct from KYC_ENCRYPTION_KEY/i
      );
    }
  });

  it("requires S3 bucket/credentials and https:// TLS endpoint when STORAGE_PROVIDER=s3 in staging or production", () => {
    const missingBucket = {
      ...validBaseEnv(),
      STORAGE_PROVIDER: "s3",
      STORAGE_BUCKET: "",
    };
    expect(() => loadEnv(missingBucket)).toThrow(/STORAGE_BUCKET/i);

    const insecureEndpoint = {
      ...validBaseEnv(),
      STORAGE_PROVIDER: "s3",
      STORAGE_BUCKET: "milletconnect-private-bucket",
      STORAGE_ACCESS_KEY_ID: "AKIAEXAMPLE123",
      STORAGE_SECRET_ACCESS_KEY: "secret_example_123",
      STORAGE_ENDPOINT: "http://minio.internal:9000",
    };
    expect(() => loadEnv(insecureEndpoint)).toThrow(/https:\/\//i);
  });
});
