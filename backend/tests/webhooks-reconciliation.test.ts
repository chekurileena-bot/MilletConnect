import crypto from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { UserRole, VerificationStatus } from "@prisma/client";

const TEST_WEBHOOK_SECRET = "rzp_test_webhook_secret_for_m3_unit_tests";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";
process.env.RAZORPAY_KEY_ID = "rzp_test_unit_mock";
process.env.RAZORPAY_KEY_SECRET = "unit_secret_mock";
process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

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
};

vi.mock("../src/config/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => {
        if (where.id) return mockUsers[where.id] ?? null;
        return null;
      }),
    },
    auditLog: {
      create: vi.fn(async () => ({ id: "audit-1" })),
    },
    paymentWebhookEvent: {
      create: vi.fn(async () => ({
        id: "evt-row-1",
        gatewayEventId: "evt_unit_1",
        eventType: "unknown.unsupported",
        signatureVerified: true,
        processingStatus: "VERIFIED",
        gatewayOrderId: null,
        gatewayPaymentId: null,
        paymentId: null,
        safeMetadata: {},
      })),
      findUnique: vi.fn(async () => ({
        id: "evt-row-1",
        gatewayEventId: "evt_unit_1",
        eventType: "unknown.unsupported",
        signatureVerified: true,
        processingStatus: "VERIFIED",
        gatewayOrderId: null,
        gatewayPaymentId: null,
        paymentId: null,
        safeMetadata: {},
      })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "evt-row-1",
        gatewayEventId: "evt_unit_1",
        eventType: "unknown.unsupported",
        signatureVerified: true,
        processingStatus: data.processingStatus ?? "PROCESSING",
        gatewayOrderId: null,
        gatewayPaymentId: null,
        paymentId: null,
        safeMetadata: {},
      })),
    },
    $queryRaw: vi.fn(async () => [{ id: "evt-row-1" }]),
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        $queryRaw: vi.fn(async () => [{ id: "evt-row-1" }]),
        paymentWebhookEvent: {
          findUnique: vi.fn(async () => ({
            id: "evt-row-1",
            gatewayEventId: "evt_unit_1",
            eventType: "unknown.unsupported",
            signatureVerified: true,
            processingStatus: "VERIFIED",
            gatewayOrderId: null,
            gatewayPaymentId: null,
            paymentId: null,
            safeMetadata: {},
          })),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "evt-row-1",
            gatewayEventId: "evt_unit_1",
            eventType: "unknown.unsupported",
            signatureVerified: true,
            processingStatus: data.processingStatus ?? "PROCESSING",
            gatewayOrderId: null,
            gatewayPaymentId: null,
            paymentId: null,
            safeMetadata: {},
          })),
        },
      })
    ),
    $disconnect: vi.fn(),
  },
}));

describe("Phase 7 M3 Razorpay Webhooks, Raw-Body Verification & Reconciliation RBAC", () => {
  let RazorpayGatewayAdapter: typeof import("../src/modules/payments/razorpay.adapter").RazorpayGatewayAdapter;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let app: ReturnType<typeof import("../src/app").createApp>;

  beforeAll(async () => {
    const adapterMod = await import("../src/modules/payments/razorpay.adapter");
    const jwtMod = await import("../src/utils/jwt");
    const appMod = await import("../src/app");

    RazorpayGatewayAdapter = adapterMod.RazorpayGatewayAdapter;
    signAccessToken = jwtMod.signAccessToken;
    app = appMod.createApp();
  });

  it("validates raw-body HMAC signatures and fails closed when webhook secret is absent", () => {
    const unconfigured = new RazorpayGatewayAdapter({
      keyId: "rzp_test_1",
      keySecret: "sec_1",
      webhookSecret: "",
    });
    expect(unconfigured.isWebhookSecretConfigured()).toBe(false);
    expect(() => unconfigured.verifyWebhookSignature(Buffer.from("{}"), "a".repeat(64))).toThrow(
      /webhook secret is not configured/i
    );

    const adapter = new RazorpayGatewayAdapter({
      keyId: "rzp_test_1",
      keySecret: "sec_1",
      webhookSecret: TEST_WEBHOOK_SECRET,
    });
    const raw = Buffer.from('{"event":"payment.captured", "whitespace":"preserved"}', "utf8");
    const sig = crypto.createHmac("sha256", TEST_WEBHOOK_SECRET).update(raw).digest("hex");

    expect(adapter.verifyWebhookSignature(raw, sig)).toBe(true);
    // Modified whitespace/body invalidates signature
    const modifiedRaw = Buffer.from('{"event":"payment.captured","whitespace":"preserved"}', "utf8");
    expect(adapter.verifyWebhookSignature(modifiedRaw, sig)).toBe(false);
    // Malformed signature rejected
    expect(adapter.verifyWebhookSignature(raw, "bad-hex")).toBe(false);
  });

  it("preserves exact raw bytes on POST /api/v1/webhooks/razorpay and rejects invalid/missing signatures", async () => {
    // Non-minified formatting intentionally proves Express did NOT re-serialize JSON before HMAC check
    const rawPayload = '{\n  "event":  "unknown.unsupported",\n  "payload": {}\n}';
    const validSig = crypto
      .createHmac("sha256", TEST_WEBHOOK_SECRET)
      .update(rawPayload, "utf8")
      .digest("hex");

    const missingSigRes = await request(app)
      .post("/api/v1/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .send(rawPayload);
    expect(missingSigRes.status).toBe(401);

    const invalidSigRes = await request(app)
      .post("/api/v1/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", "f".repeat(64))
      .send(rawPayload);
    expect(invalidSigRes.status).toBe(401);

    const validRes = await request(app)
      .post("/api/v1/webhooks/razorpay")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", validSig)
      .set("x-razorpay-event-id", "evt_unit_1")
      .send(rawPayload);
    expect(validRes.status).toBe(200);
    expect(validRes.body.data.status).toBe("IGNORED");
  });

  it("restricts payment reconciliation and webhook retry endpoints strictly to ADMIN", async () => {
    const buyerToken = signAccessToken({
      sub: "buyer-1",
      role: UserRole.BUYER,
      email: "buyer@milletconnect.in",
    });

    const buyerOverview = await request(app)
      .get("/api/v1/payments/reconciliation/overview")
      .set("Authorization", `Bearer ${buyerToken}`);
    expect(buyerOverview.status).toBe(403);

    const buyerRun = await request(app)
      .post("/api/v1/payments/reconciliation/run")
      .set("Authorization", `Bearer ${buyerToken}`)
      .send({ batchSize: 10 });
    expect(buyerRun.status).toBe(403);

    const buyerRetry = await request(app)
      .post("/api/v1/payments/reconciliation/webhooks/retry")
      .set("Authorization", `Bearer ${buyerToken}`)
      .send({ batchSize: 10 });
    expect(buyerRetry.status).toBe(403);
  });
});
