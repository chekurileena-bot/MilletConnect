import crypto from "node:crypto";
import { UserRole, VerificationStatus } from "@prisma/client";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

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
  "logistics-1": {
    id: "logistics-1",
    email: "logistics@milletconnect.in",
    fullName: "Rajesh Kulkarni",
    role: UserRole.LOGISTICS_PARTNER,
    isActive: true,
    farmerProfile: null,
    buyerProfile: null,
    logisticsProfile: { verificationStatus: VerificationStatus.VERIFIED },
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

vi.mock("../src/config/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => {
        if (where.id) return mockUsers[where.id] ?? null;
        return null;
      }),
    },
    payment: {
      groupBy: vi.fn(async () => [
        {
          paymentStatus: "CAPTURED",
          _sum: {
            expectedAmountPaise: 500000n,
            capturedAmountPaise: 500000n,
            refundedAmountPaise: 0n,
          },
          _count: { id: 1 },
        },
        {
          paymentStatus: "FAILED",
          _sum: {
            expectedAmountPaise: 200000n,
            capturedAmountPaise: 0n,
            refundedAmountPaise: 0n,
          },
          _count: { id: 1 },
        },
      ]),
      aggregate: vi.fn(async () => ({
        _sum: { capturedAmountPaise: 500000n, refundedAmountPaise: 100000n },
      })),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    refund: {
      groupBy: vi.fn(async () => [
        { refundStatus: "PROCESSED", _sum: { amountPaise: 100000n }, _count: { id: 1 } },
      ]),
      aggregate: vi.fn(async () => ({ _sum: { amountPaise: 0n } })),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    farmerEarning: {
      groupBy: vi.fn(async () => [
        {
          eligibilityStatus: "ELIGIBLE",
          _sum: {
            grossAmountPaise: 500000n,
            refundDeductionPaise: 0n,
            platformFeePaise: 0n,
            otherDeductionsPaise: 0n,
            netPayablePaise: 400000n,
          },
          _count: { id: 1 },
        },
      ]),
      aggregate: vi.fn(async () => ({ _sum: { netPayablePaise: 400000n } })),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    farmerSettlement: {
      groupBy: vi.fn(async () => [
        { settlementStatus: "COMPLETED", _sum: { netAmountPaise: 300000n }, _count: { id: 1 } },
      ]),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    settlementLineItem: {
      aggregate: vi.fn(async () => ({ _sum: { signedAmountPaise: 0n } })),
    },
    financialAdjustment: {
      groupBy: vi.fn(async () => []),
      findMany: vi.fn(async () => []),
    },
    paymentWebhookEvent: {
      findMany: vi.fn(async () => []),
    },
    payoutAttempt: {
      findMany: vi.fn(async () => []),
    },
    farmerBankAccount: {
      findMany: vi.fn(async () => []),
    },
    paymentTransaction: {
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    auditLog: {
      create: vi.fn(async () => ({ id: "audit-1" })),
    },
    $queryRaw: vi.fn(async () => []),
    $disconnect: vi.fn(),
  },
}));

describe("Phase 7 M6 Admin Financial Analytics, IST Boundaries, CSV Safety & RBAC", () => {
  let resolveISTDateRange: typeof import("../src/modules/finance/finance.schema").resolveISTDateRange;
  let escapeCsvCell: typeof import("../src/modules/finance/finance.service").escapeCsvCell;
  let buildCsvDocument: typeof import("../src/modules/finance/finance.service").buildCsvDocument;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let app: ReturnType<typeof import("../src/app").createApp>;

  beforeAll(async () => {
    ({ resolveISTDateRange } = await import("../src/modules/finance/finance.schema"));
    ({ escapeCsvCell, buildCsvDocument } = await import(
      "../src/modules/finance/finance.service"
    ));
    ({ signAccessToken } = await import("../src/utils/jwt"));
    const { createApp } = await import("../src/app");
    app = createApp();
  });

  it("resolves Asia/Kolkata (+05:30) date boundaries and rejects inverted or excessive ranges", () => {
    const custom = resolveISTDateRange({
      preset: "custom",
      fromDate: "2026-12-01",
      toDate: "2026-12-15",
    });

    expect(custom.timezone).toBe("Asia/Kolkata");
    expect(custom.from.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(custom.to.toISOString()).toBe("2026-12-15T18:29:59.999Z");

    expect(() =>
      resolveISTDateRange({ preset: "custom", fromDate: "2026-12-15", toDate: "2026-12-01" })
    ).toThrow(/fromDate cannot be after toDate/i);

    expect(() =>
      resolveISTDateRange({ preset: "custom", fromDate: "2025-01-01", toDate: "2026-12-15" })
    ).toThrow(/cannot exceed 366 days/i);

    expect(() => resolveISTDateRange({ preset: "custom" })).toThrow(/required for custom/i);
  });

  it("neutralizes spreadsheet formula injection in CSV export cells", () => {
    expect(escapeCsvCell("=SUM(A1:A5)")).toBe(`"'=SUM(A1:A5)"`);
    expect(escapeCsvCell("+cmd|' /C calc'!A0")).toBe(`"'+cmd|' /C calc'!A0"`);
    expect(escapeCsvCell("-1+1")).toBe(`"'-1+1"`);
    expect(escapeCsvCell("@SUM(1+1)*cmd")).toBe(`"'@SUM(1+1)*cmd"`);
    expect(escapeCsvCell("\t=HYPERLINK()")).toBe(`"'\t=HYPERLINK()"`);
    expect(escapeCsvCell('Safe "Millet" Co')).toBe(`"Safe ""Millet"" Co"`);

    const doc = buildCsvDocument(["Org", "Amount"], [["=EVIL()", "5000.00"]]);
    expect(doc).toBe(`"Org","Amount"\r\n"'=EVIL()","5000.00"`);
  });

  it("blocks non-ADMIN roles and unauthenticated callers from all /admin/finance routes", async () => {
    const routes = [
      "/api/v1/admin/finance/overview",
      "/api/v1/admin/finance/trends",
      "/api/v1/admin/finance/payments",
      "/api/v1/admin/finance/refunds",
      "/api/v1/admin/finance/earnings",
      "/api/v1/admin/finance/settlements",
      "/api/v1/admin/finance/transactions",
      "/api/v1/admin/finance/exceptions",
      "/api/v1/admin/finance/reports?reportType=payments",
    ];

    for (const url of routes) {
      const unauth = await request(app).get(url);
      expect(unauth.status).toBe(401);
    }

    for (const [id, role] of [
      ["farmer-1", UserRole.FARMER],
      ["buyer-1", UserRole.BUYER],
      ["logistics-1", UserRole.LOGISTICS_PARTNER],
    ] as const) {
      const token = signAccessToken({ sub: id, role });
      for (const url of routes) {
        const res = await request(app).get(url).set("Authorization", `Bearer ${token}`);
        expect(res.status).toBe(403);
      }
    }
  });

  it("returns structured BigInt-paise overview, fee policy status, and CSV report for ADMIN", async () => {
    const adminToken = signAccessToken({ sub: "admin-1", role: UserRole.ADMIN });

    const overviewRes = await request(app)
      .get("/api/v1/admin/finance/overview?preset=30d")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.currency).toBe("INR");
    expect(overviewRes.body.data.paymentCollection.totalCapturedPaise).toBe("500000");
    expect(overviewRes.body.data.paymentCollection.totalFailedPaise).toBe("200000");
    expect(overviewRes.body.data.paymentCollection.paymentSuccessRatePercent).toBe(50);
    expect(overviewRes.body.data.refunds.processedPaise).toBe("100000");
    expect(overviewRes.body.data.settlements.totalActuallyPaidToFarmersPaise).toBe("300000");
    expect(overviewRes.body.data.feePolicy.feePolicyStatus).toBe("PENDING_OWNER_APPROVAL");
    expect(overviewRes.body.data.feePolicy.platformFeeBps).toBe(0);

    const trendsRes = await request(app)
      .get("/api/v1/admin/finance/trends?preset=30d")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(trendsRes.status).toBe(200);
    expect(trendsRes.body.data.granularity).toBe("daily");

    const exceptionsRes = await request(app)
      .get("/api/v1/admin/finance/exceptions")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(exceptionsRes.status).toBe(200);
    expect(exceptionsRes.body.data.consistencyChecks).toHaveLength(4);

    const csvRes = await request(app)
      .get("/api/v1/admin/finance/reports?reportType=payments&preset=30d")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv");
    expect(csvRes.headers["content-disposition"]).toContain("milletconnect-payments-");
    expect(csvRes.text).toContain('"PaymentNumber"');
  });
});
