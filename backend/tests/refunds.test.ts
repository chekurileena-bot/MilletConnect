import crypto from "node:crypto";
import { UserRole, VerificationStatus } from "@prisma/client";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { GatewayRefundResult } from "../src/modules/payments/razorpay.adapter";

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
    refund: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findUnique: vi.fn(async () => null),
    },
    $disconnect: vi.fn(),
  },
}));

describe("Phase 7 M4 Refund Adapter & RBAC Contracts", () => {
  let RazorpayGatewayAdapter: typeof import("../src/modules/payments/razorpay.adapter").RazorpayGatewayAdapter;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let app: ReturnType<typeof import("../src/app").createApp>;

  beforeAll(async () => {
    ({ RazorpayGatewayAdapter } = await import("../src/modules/payments/razorpay.adapter"));
    ({ signAccessToken } = await import("../src/utils/jwt"));
    const { createApp } = await import("../src/app");
    app = createApp();
  });

  it("dispatches X-Refund-Idempotency and parses Razorpay refund payload cleanly", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> | undefined;
    let capturedBody: Record<string, unknown> | undefined;

    const adapter = new RazorpayGatewayAdapter({
      keyId: "rzp_test_unitrefund123",
      keySecret: "unit_refund_secret_key",
      webhookSecret: "unit_refund_wh_secret",
    });

    (adapter as unknown as { client: unknown }).client = {
      api: {
        rq: {
          post: async (
            url: string,
            data: Record<string, unknown>,
            config?: { headers?: Record<string, string> }
          ) => {
            capturedUrl = url;
            capturedBody = data;
            capturedHeaders = config?.headers;
            return {
              data: {
                id: "rfnd_UnitTest001",
                entity: "refund",
                amount: 250000,
                currency: "INR",
                payment_id: "pay_UnitTest001",
                status: "pending",
                speed_requested: "normal",
                speed_processed: "normal",
                receipt: "RFD-2026-UNIT01",
                notes: { milletconnect_refund_id: "rfd-id-1" },
                acquirer_data: { rrn: "400012345678" },
              },
            };
          },
        },
      },
      payments: {
        fetchRefund: async (paymentId: string, refundId: string) => ({
          id: refundId,
          entity: "refund",
          amount: 250000,
          currency: "INR",
          payment_id: paymentId,
          status: "processed",
          speed_requested: "normal",
          speed_processed: "normal",
          receipt: "RFD-2026-UNIT01",
          notes: {},
          acquirer_data: { rrn: "400012345678" },
        }),
      },
    };

    const created: GatewayRefundResult = await adapter.createGatewayRefund({
      gatewayPaymentId: "pay_UnitTest001",
      amountPaise: 250000n,
      currency: "INR",
      receipt: "RFD-2026-UNIT01",
      idempotencyKey: "rfd_idem_unit_001",
      notes: { milletconnect_refund_id: "rfd-id-1" },
    });

    expect(capturedUrl).toBe("/v1/payments/pay_UnitTest001/refund");
    expect(capturedHeaders?.["X-Refund-Idempotency"]).toBe("rfd_idem_unit_001");
    expect(capturedBody?.amount).toBe(250000);
    expect(created.id).toBe("rfnd_UnitTest001");
    expect(created.status).toBe("pending");
    expect(created.amountPaise).toBe(250000n);
    expect(created.acquirerRrn).toBe("400012345678");

    const fetched = await adapter.fetchGatewayRefund("pay_UnitTest001", "rfnd_UnitTest001");
    expect(fetched.status).toBe("processed");
    expect(fetched.paymentId).toBe("pay_UnitTest001");
  });

  it("blocks non-INR or live credentials on refund gateway adapter", async () => {
    const liveAdapter = new RazorpayGatewayAdapter({
      keyId: "rzp_" + "live_forbidden123",
      keySecret: "live_secret",
    });

    await expect(
      liveAdapter.createGatewayRefund({
        gatewayPaymentId: "pay_LiveTest123",
        amountPaise: 1000n,
        currency: "INR",
        receipt: "RFD-2026-LIVE1",
        idempotencyKey: "rfd_live_check_1",
      })
    ).rejects.toMatchObject({ statusCode: 500, code: "LIVE_KEY_REJECTED" });

    const testAdapter = new RazorpayGatewayAdapter({
      keyId: "rzp_test_unitrefund123",
      keySecret: "unit_refund_secret_key",
    });

    await expect(
      testAdapter.createGatewayRefund({
        gatewayPaymentId: "pay_UnitTest001",
        amountPaise: 1000n,
        currency: "USD" as "INR",
        receipt: "RFD-2026-USD1",
        idempotencyKey: "rfd_usd_check_1",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_CURRENCY" });
  });

  it("enforces strict RBAC & validation on buyer, farmer, logistics, and admin refund routes", async () => {
    const logisticsToken = signAccessToken({
      sub: "logistics-1",
      role: UserRole.LOGISTICS_PARTNER,
      email: "logistics@milletconnect.in",
    });
    const buyerToken = signAccessToken({
      sub: "buyer-1",
      role: UserRole.BUYER,
      email: "buyer@milletconnect.in",
    });
    const farmerToken = signAccessToken({
      sub: "farmer-1",
      role: UserRole.FARMER,
      email: "farmer@milletconnect.in",
    });
    const adminToken = signAccessToken({
      sub: "admin-1",
      role: UserRole.ADMIN,
      email: "admin@milletconnect.in",
    });

    const unauth = await request(app).get("/api/v1/refunds");
    expect(unauth.status).toBe(401);

    const logList = await request(app)
      .get("/api/v1/refunds")
      .set("Authorization", `Bearer ${logisticsToken}`);
    expect(logList.status).toBe(403);

    const buyerAdminList = await request(app)
      .get("/api/v1/admin/refunds")
      .set("Authorization", `Bearer ${buyerToken}`);
    expect(buyerAdminList.status).toBe(403);

    const farmerCreate = await request(app)
      .post("/api/v1/payments/00000000-0000-4000-8000-000000000099/refunds")
      .set("Authorization", `Bearer ${farmerToken}`)
      .send({ amountPaise: 5000, reason: "Unauthorized farmer refund attempt" });
    expect(farmerCreate.status).toBe(403);

    const buyerApprove = await request(app)
      .post("/api/v1/admin/refunds/00000000-0000-4000-8000-000000000099/approve")
      .set("Authorization", `Bearer ${buyerToken}`)
      .send({});
    expect(buyerApprove.status).toBe(403);

    // Admin execute without explicit confirmExecution: true must fail validation (400)
    const missingConfirm = await request(app)
      .post("/api/v1/admin/refunds/00000000-0000-4000-8000-000000000099/execute")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ confirmExecution: false });
    expect(missingConfirm.status).toBe(400);

    // Admin reject without mandatory rejectedReason must fail validation (400)
    const missingRejectReason = await request(app)
      .post("/api/v1/admin/refunds/00000000-0000-4000-8000-000000000099/reject")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ rejectedReason: "" });
    expect(missingRejectReason.status).toBe(400);

    // Zero or negative buyer refund amount rejected (400)
    const zeroRefund = await request(app)
      .post("/api/v1/payments/00000000-0000-4000-8000-000000000099/refunds")
      .set("Authorization", `Bearer ${buyerToken}`)
      .send({ amountPaise: 0, reason: "Zero rupee refund invalid test" });
    expect(zeroRefund.status).toBe(400);

    // Refund webhook without signature fails closed
    const rawBody = Buffer.from(
      JSON.stringify({
        event: "refund.processed",
        payload: {
          refund: {
            entity: {
              id: "rfnd_1",
              payment_id: "pay_1",
              amount: 5000,
              currency: "INR",
              status: "processed",
            },
          },
        },
      })
    );
    const noSig = await request(app)
      .post("/api/v1/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .send(rawBody);
    expect([401, 503]).toContain(noSig.status);
  });
});
