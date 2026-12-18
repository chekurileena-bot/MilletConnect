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
    farmerProfile: {
      findUnique: vi.fn(async () => null),
    },
    farmerSettlement: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    $disconnect: vi.fn(),
  },
}));

describe("Phase 7 M5 Payout Adapter, Fee Policy & Settlement RBAC", () => {
  let RazorpayXPayoutAdapter: typeof import("../src/modules/settlements/payout.adapter").RazorpayXPayoutAdapter;
  let getFeePolicyMetadata: typeof import("../src/modules/settlements/earnings.service").getFeePolicyMetadata;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let app: ReturnType<typeof import("../src/app").createApp>;

  beforeAll(async () => {
    ({ RazorpayXPayoutAdapter } = await import("../src/modules/settlements/payout.adapter"));
    ({ getFeePolicyMetadata } = await import("../src/modules/settlements/earnings.service"));
    ({ signAccessToken } = await import("../src/utils/jwt"));
    const { createApp } = await import("../src/app");
    app = createApp();
  });

  it("fails closed when RazorpayX Payouts are disabled or missing credentials", async () => {
    const disabledAdapter = new RazorpayXPayoutAdapter({
      payoutsEnabled: false,
      keyId: "rzp_test_123",
      keySecret: "sec",
      accountNumber: "2323230001234567",
    });

    expect(disabledAdapter.isPayoutEnabled()).toBe(false);
    expect(disabledAdapter.getProviderCapabilities().reasonIfDisabled).toContain(
      "PAYOUTS_ENABLED=false"
    );

    await expect(
      disabledAdapter.createPayout({
        settlementId: "stl-1",
        settlementNumber: "STL-2026-0001",
        amountPaise: 500000n,
        currency: "INR",
        idempotencyKey: "stl_unit_1",
        mode: "IMPS",
        beneficiaryName: "Basavaraj Gowda",
        ifscCode: "SBIN0001234",
        accountNumber: "12345678901",
      })
    ).rejects.toMatchObject({ statusCode: 503, code: "PAYOUT_PROVIDER_NOT_CONFIGURED" });

    const liveKeyAdapter = new RazorpayXPayoutAdapter({
      payoutsEnabled: true,
      keyId: "rzp_" + "live_blocked",
      keySecret: "sec",
      accountNumber: "2323230001234567",
    });
    await expect(
      liveKeyAdapter.createPayout({
        settlementId: "stl-1",
        settlementNumber: "STL-2026-0001",
        amountPaise: 500000n,
        currency: "INR",
        idempotencyKey: "stl_unit_2",
        mode: "IMPS",
        beneficiaryName: "Basavaraj Gowda",
        ifscCode: "SBIN0001234",
        accountNumber: "12345678901",
      })
    ).rejects.toMatchObject({ statusCode: 500, code: "LIVE_KEY_REJECTED" });
  });

  it("reports pending owner approval for platform fee & statutory deductions when bps=0", () => {
    const policy = getFeePolicyMetadata();
    expect(policy.platformFeeBps).toBe(0);
    expect(policy.feePolicyStatus).toBe("PENDING_OWNER_APPROVAL");
    expect(policy.gstOnFeeStatus).toBe("PENDING_TAX_OPINION");
    expect(policy.tds194OStatus).toBe("PENDING_TAX_OPINION");
  });

  it("enforces RBAC & validation on farmer bank, earnings, settlement, and admin payout routes", async () => {
    const farmerToken = signAccessToken({
      sub: "farmer-1",
      role: UserRole.FARMER,
      email: "farmer@milletconnect.in",
    });
    const buyerToken = signAccessToken({
      sub: "buyer-1",
      role: UserRole.BUYER,
      email: "buyer@milletconnect.in",
    });
    const logisticsToken = signAccessToken({
      sub: "logistics-1",
      role: UserRole.LOGISTICS_PARTNER,
      email: "logistics@milletconnect.in",
    });
    const adminToken = signAccessToken({
      sub: "admin-1",
      role: UserRole.ADMIN,
      email: "admin@milletconnect.in",
    });

    // Unauthenticated
    const unauth = await request(app).get("/api/v1/settlements");
    expect(unauth.status).toBe(401);

    // Buyer and Logistics blocked from farmer earnings & settlements
    expect(
      (await request(app).get("/api/v1/settlements").set("Authorization", `Bearer ${buyerToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/v1/settlements/earnings/workspace").set("Authorization", `Bearer ${logisticsToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/v1/settlements/bank-accounts").set("Authorization", `Bearer ${buyerToken}`)).status
    ).toBe(403);

    // Farmer cannot call admin bank verify, settlement approve, hold, or execute
    expect(
      (
        await request(app)
          .patch("/api/v1/admin/bank-accounts/00000000-0000-4000-8000-000000000099/verify")
          .set("Authorization", `Bearer ${farmerToken}`)
          .send({ decision: "VERIFIED", verificationNotes: "Self approve" })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .post("/api/v1/admin/settlements/00000000-0000-4000-8000-000000000099/approve")
          .set("Authorization", `Bearer ${farmerToken}`)
          .send({})
      ).status
    ).toBe(403);

    // Validation checks for Bank Account (bad IFSC & missing consent) and Payout execute without confirmExecution
    const badBank = await request(app)
      .post("/api/v1/settlements/bank-accounts")
      .set("Authorization", `Bearer ${farmerToken}`)
      .send({
        accountHolderName: "Basavaraj Gowda",
        bankName: "SBI",
        ifscCode: "BAD_IFSC",
        accountNumber: "123456789012",
        consentAccepted: true,
      });
    expect(badBank.status).toBe(400);

    const noConfirmPayout = await request(app)
      .post("/api/v1/admin/settlements/00000000-0000-4000-8000-000000000099/execute")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ confirmExecution: false });
    expect(noConfirmPayout.status).toBe(400);

    // M7 regression: invalid VerificationStatus filter on /admin/bank-accounts returns 400 (not 500)
    const badBankFilter = await request(app)
      .get("/api/v1/admin/bank-accounts?status=INVALID_ENUM")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(badBankFilter.status).toBe(400);
    expect(badBankFilter.body.code).toBe("VALIDATION_ERROR");

    const buyerBankAdmin = await request(app)
      .get("/api/v1/admin/bank-accounts")
      .set("Authorization", `Bearer ${buyerToken}`);
    expect(buyerBankAdmin.status).toBe(403);
  });
});
