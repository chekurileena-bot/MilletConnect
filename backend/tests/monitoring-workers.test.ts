import crypto from "node:crypto";
import { UserRole, VerificationStatus } from "@prisma/client";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.BANK_ACCOUNT_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

let dbHealthyMock = true;
const mockJobRuns: Array<{
  id: string;
  jobName: string;
  lockKey: string;
  status: string;
  triggeredBy: string;
  actorId: string | null;
  attemptCount: number;
  durationMs: number | null;
  summary: unknown;
  errorMessage: string | null;
  startedAt: Date;
  completedAt: Date | null;
}> = [];

const mockUsers: Record<
  string,
  {
    id: string;
    email: string;
    fullName: string;
    role: UserRole;
    isActive: boolean;
    farmerProfile: { verificationStatus: VerificationStatus } | null;
    buyerProfile: { verificationStatus: VerificationStatus } | null;
    logisticsProfile: { verificationStatus: VerificationStatus } | null;
  }
> = {
  "buyer-1": {
    id: "buyer-1",
    email: "buyer@milletconnect.in",
    fullName: "Meera Nair",
    role: UserRole.BUYER,
    isActive: true,
    farmerProfile: null,
    buyerProfile: { verificationStatus: VerificationStatus.VERIFIED },
    logisticsProfile: null,
  },
  "farmer-1": {
    id: "farmer-1",
    email: "farmer@milletconnect.in",
    fullName: "Basavaraj Gowda",
    role: UserRole.FARMER,
    isActive: true,
    farmerProfile: { verificationStatus: VerificationStatus.VERIFIED },
    buyerProfile: null,
    logisticsProfile: null,
  },
  "admin-1": {
    id: "admin-1",
    email: "admin@milletconnect.in",
    fullName: "Ananya Deshmukh",
    role: UserRole.ADMIN,
    isActive: true,
    farmerProfile: null,
    buyerProfile: null,
    logisticsProfile: null,
  },
};

const prismaMock = {
  user: {
    findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => {
      if (where.id) return mockUsers[where.id] ?? null;
      return null;
    }),
  },
  scheduledJobRun: {
    findFirst: vi.fn(async ({ where }: { where: { jobName?: string; status?: string } }) => {
      return (
        mockJobRuns.find(
          (r) => r.jobName === where.jobName && r.status === where.status
        ) ?? null
      );
    }),
    findMany: vi.fn(async ({ where }: { where?: { jobName?: string } }) => {
      return mockJobRuns.filter((r) => !where?.jobName || r.jobName === where.jobName).slice(0, 5);
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = {
        id: crypto.randomUUID(),
        jobName: String(data.jobName),
        lockKey: String(data.lockKey),
        status: String(data.status),
        triggeredBy: String(data.triggeredBy ?? "SCHEDULED"),
        actorId: (data.actorId as string | null) ?? null,
        attemptCount: 1,
        durationMs: (data.durationMs as number | null) ?? null,
        summary: data.summary ?? null,
        errorMessage: null,
        startedAt: new Date(),
        completedAt: (data.completedAt as Date | null) ?? null,
      };
      mockJobRuns.unshift(row);
      return row;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = mockJobRuns.find((r) => r.id === where.id);
      if (row) Object.assign(row, data);
      return row;
    }),
    updateMany: vi.fn(async ({ where, data }: { where?: { jobName?: string; status?: string; startedAt?: { lt?: Date } }; data: Record<string, unknown> }) => {
      let count = 0;
      for (const row of mockJobRuns) {
        const matchesJob = !where?.jobName || row.jobName === where.jobName;
        const matchesStatus = !where?.status || row.status === where.status;
        const matchesLt = !where?.startedAt?.lt || row.startedAt < where.startedAt.lt;
        if (matchesJob && matchesStatus && matchesLt) {
          Object.assign(row, data);
          count += 1;
        }
      }
      return { count };
    }),
    count: vi.fn(async () => 0),
  },
  paymentWebhookEvent: { count: vi.fn(async () => 0) },
  payment: { count: vi.fn(async () => 0) },
  refund: { count: vi.fn(async () => 0) },
  farmerSettlement: { count: vi.fn(async () => 0) },
  shipment: { count: vi.fn(async () => 0) },
  shipmentException: { count: vi.fn(async () => 0) },
  kycDocument: { count: vi.fn(async () => 0) },
  refreshToken: { deleteMany: vi.fn(async () => ({ count: 0 })) },
  auditLog: { create: vi.fn(async () => ({ id: "audit-1" })) },
  $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
    const sql = strings.join("?");
    if (sql.includes("pg_try_advisory_xact_lock")) {
      return [{ acquired: true }];
    }
    if (!dbHealthyMock) {
      throw new Error("Simulated Postgres outage");
    }
    return [{ "?column?": 1 }];
  }),
  $transaction: vi.fn(async (cb: (tx: typeof prismaMock) => Promise<unknown>) => cb(prismaMock)),
  $disconnect: vi.fn(),
};

vi.mock("../src/config/prisma", () => ({ prisma: prismaMock }));

describe("Phase 8 M5 Structured Logging, Health/Readiness, Alerting & Workers", () => {
  let redactSensitiveData: typeof import("../src/utils/logger").redactSensitiveData;
  let formatStructuredLog: typeof import("../src/utils/logger").formatStructuredLog;
  let evaluateThresholdsFromSnapshots: typeof import("../src/modules/monitoring/alerts.service").evaluateThresholdsFromSnapshots;
  let WebhookAlertNotifier: typeof import("../src/modules/monitoring/alerts.service").WebhookAlertNotifier;
  let metricsCollector: typeof import("../src/modules/monitoring/metrics.service").metricsCollector;
  let runScheduledJobWithLock: typeof import("../src/modules/workers/workers.service").runScheduledJobWithLock;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let app: ReturnType<typeof import("../src/app").createApp>;

  beforeAll(async () => {
    ({ redactSensitiveData, formatStructuredLog } = await import("../src/utils/logger"));
    ({ evaluateThresholdsFromSnapshots, WebhookAlertNotifier } = await import(
      "../src/modules/monitoring/alerts.service"
    ));
    ({ metricsCollector } = await import("../src/modules/monitoring/metrics.service"));
    ({ runScheduledJobWithLock } = await import("../src/modules/workers/workers.service"));
    ({ signAccessToken } = await import("../src/utils/jwt"));
    const { createApp } = await import("../src/app");
    app = createApp();
  });

  beforeEach(() => {
    dbHealthyMock = true;
    mockJobRuns.length = 0;
    metricsCollector.resetForTesting();
  });

  it("redacts passwords, tokens, keys, bank details, and connection URLs cleanly in structured logs", () => {
    const mockJwt = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxIn0", "sig"].join(".");
    const mockShortJwt = ["eyJabc", "def", "ghi"].join(".");
    const mockWebhook = "whsec_" + "abcdef123456";
    const mockRzpTest = "rzp_" + "test_SecretValue12345";
    const mockDbUrl = "postgresql://" + "millet_user:secretPass@localhost:5432/milletconnect";
    const mockKycKey = crypto.randomBytes(16).toString("hex");

    const redacted = redactSensitiveData({
      password: "MySuperSecretPassword1!",
      authorization: `Bearer ${mockJwt}`,
      bankAccountNumber: "12345678901234",
      ifscCode: "SBIN0001234",
      webhook_secret: mockWebhook,
      nested: {
        kycEncryptionKey: mockKycKey,
        url: mockDbUrl,
        razorpayNote: `key ${mockRzpTest} and Bearer ${mockShortJwt}`,
      },
      safeOrderNumber: "PO-2026-ABCDEF",
    }) as Record<string, unknown>;

    expect(redacted.password).toBe("[REDACTED]");
    expect(redacted.authorization).toBe("[REDACTED]");
    expect(redacted.bankAccountNumber).toBe("[REDACTED]");
    expect(redacted.ifscCode).toBe("[REDACTED]");
    expect(redacted.webhook_secret).toBe("[REDACTED]");
    expect(redacted.safeOrderNumber).toBe("PO-2026-ABCDEF");

    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain("MySuperSecretPassword1!");
    expect(serialized).not.toContain("secretPass");
    expect(serialized).not.toContain(mockRzpTest);
    expect(serialized).not.toContain(mockKycKey);
    expect(serialized).not.toContain("12345678901234");

    const line = formatStructuredLog({
      level: "info",
      message: "Request completed",
      requestId: "req-123",
      correlationId: "corr-456",
      durationMs: 12.5,
      meta: { token: "should_not_appear" },
    });
    expect(line).toContain("corr-456");
    expect(line).not.toContain("should_not_appear");
  });

  it("propagates correlation IDs cleanly and distinguishes /health/live from /health/ready", async () => {
    const corrRes = await request(app)
      .get("/api/v1/health/live")
      .set("X-Correlation-Id", "mc-fe-trace-001");
    expect(corrRes.status).toBe(200);
    expect(corrRes.headers["x-correlation-id"]).toBe("mc-fe-trace-001");
    expect(corrRes.headers["x-request-id"]).toBeTruthy();
    expect(corrRes.body.status).toBe("alive");

    const readyOk = await request(app).get("/api/v1/health/ready");
    expect(readyOk.status).toBe(200);
    expect(readyOk.body.status).toBe("ready");
    expect(readyOk.text).not.toContain("test_pass");

    // Simulate PostgreSQL outage -> /health/live MUST stay 200 while /health/ready MUST return 503
    dbHealthyMock = false;
    const liveDuringDbOutage = await request(app).get("/api/v1/health/live");
    expect(liveDuringDbOutage.status).toBe(200);

    const readyDuringDbOutage = await request(app).get("/api/v1/health/ready");
    expect(readyDuringDbOutage.status).toBe(503);
    expect(readyDuringDbOutage.body.status).toBe("unhealthy");
  });

  it("evaluates alert thresholds accurately and delivers external webhook alerts only when configured", async () => {
    for (let i = 0; i < 8; i++) {
      metricsCollector.recordHttp({ method: "GET", path: "/api/v1/x", statusCode: 200, durationMs: 50 });
    }
    for (let i = 0; i < 2; i++) {
      metricsCollector.recordHttp({ method: "GET", path: "/api/v1/x", statusCode: 500, durationMs: 2500 });
    }
    metricsCollector.incrementDbError();

    const alerts = evaluateThresholdsFromSnapshots(
      metricsCollector.snapshot(),
      {
        failedWebhooks: 4,
        reviewPayments: 1,
        failedRefunds: 1,
        failedSettlements: 2,
        failedWorkerRunsRecent: 1,
      },
      {
        errorRatePercent: 5,
        avgLatencyMs: 500,
        auth429Threshold: 10,
        failedWebhookThreshold: 3,
        failedSettlementThreshold: 1,
        workerMissMinutes: 60,
      }
    );

    const codes = alerts.map((a) => a.code);
    expect(codes).toContain("HIGH_HTTP_5XX_RATE");
    expect(codes).toContain("HIGH_API_LATENCY");
    expect(codes).toContain("DATABASE_QUERY_ERRORS");
    expect(codes).toContain("WEBHOOK_FAILURE_BACKLOG");
    expect(codes).toContain("SETTLEMENT_FAILURE_EXCEPTIONS");
    expect(codes).toContain("SCHEDULED_WORKER_FAILURES");

    let posted = false;
    const notifier = new WebhookAlertNotifier("https://hooks.example.com/alerts", async () => {
      posted = true;
      return new Response(null, { status: 200 });
    });
    const res = await notifier.notify(alerts);
    expect(posted).toBe(true);
    expect(res.externalDelivered).toBe(true);
  });

  it("enforces worker retry recovery, distributed lock skipping, and strict ADMIN RBAC on /admin/ops/*", async () => {
    // 1. Retries transient error and recovers on attempt 2
    let tries = 0;
    const retried = await runScheduledJobWithLock("shipment_exception_monitor", {
      triggeredBy: "SCHEDULED",
      maxRetries: 3,
      retryBaseMs: 10,
      handlerOverride: async () => {
        tries += 1;
        if (tries === 1) throw new Error("Transient DB hiccup");
        return { delayedShipmentsCount: 0 };
      },
    });
    expect(retried.status).toBe("SUCCEEDED");
    expect(retried.attemptCount).toBe(2);

    // 2. Active STARTED lease skips duplicate concurrent execution cleanly
    mockJobRuns.push({
      id: "active-lease-1",
      jobName: "payment_reconciliation",
      lockKey: "mc_worker_lock_payment_reconciliation",
      status: "STARTED",
      triggeredBy: "SCHEDULED",
      actorId: null,
      attemptCount: 1,
      durationMs: null,
      summary: null,
      errorMessage: null,
      startedAt: new Date(),
      completedAt: null,
    });
    const skipped = await runScheduledJobWithLock("payment_reconciliation");
    expect(skipped.status).toBe("SKIPPED_LOCKED");

    // 3. RBAC enforcement across /admin/ops/*
    const buyerToken = signAccessToken({ sub: "buyer-1", role: UserRole.BUYER });
    const farmerToken = signAccessToken({ sub: "farmer-1", role: UserRole.FARMER });
    const adminToken = signAccessToken({ sub: "admin-1", role: UserRole.ADMIN });

    expect((await request(app).post("/api/v1/admin/ops/workers/kyc_retention_check/run")).status).toBe(
      401
    );
    expect(
      (
        await request(app)
          .post("/api/v1/admin/ops/workers/kyc_retention_check/run")
          .set("Authorization", `Bearer ${buyerToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/v1/admin/ops/health")
          .set("Authorization", `Bearer ${farmerToken}`)
      ).status
    ).toBe(403);

    const invalidJob = await request(app)
      .post("/api/v1/admin/ops/workers/unknown_job/run")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(invalidJob.status).toBe(400);

    const adminRun = await request(app)
      .post("/api/v1/admin/ops/workers/kyc_retention_check/run")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminRun.status).toBe(200);
    expect(adminRun.body.data.execution.summary.deletedCount).toBe(0);
  });
});
