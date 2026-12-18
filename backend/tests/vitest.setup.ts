import crypto from "node:crypto";

// Vitest-only ephemeral test environment bootstrap (excluded from production tsconfig/dist).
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
