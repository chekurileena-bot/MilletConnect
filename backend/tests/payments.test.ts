import crypto from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import {
  OrderStatus,
  PaymentAttemptStatus,
  PaymentGatewayProvider,
  PaymentStatus,
  PaymentTransactionType,
  UserRole,
  VerificationStatus,
  WeightUnit,
} from "@prisma/client";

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
    payment: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findUnique: vi.fn(async () => null),
    },
    $disconnect: vi.fn(),
  },
}));

describe("Phase 7 M2 Razorpay Adapter, Validation, Privacy Serialization & RBAC", () => {
  let RazorpayGatewayAdapter: typeof import("../src/modules/payments/razorpay.adapter").RazorpayGatewayAdapter;
  let verifyCheckoutBodySchema: typeof import("../src/modules/payments/payments.schema").verifyCheckoutBodySchema;
  let listPaymentsQuerySchema: typeof import("../src/modules/payments/payments.schema").listPaymentsQuerySchema;
  let sanitizePaymentForRole: typeof import("../src/modules/payments/payments.service").sanitizePaymentForRole;
  let signAccessToken: typeof import("../src/utils/jwt").signAccessToken;
  let app: ReturnType<typeof import("../src/app").createApp>;

  beforeAll(async () => {
    const adapterMod = await import("../src/modules/payments/razorpay.adapter");
    const schemaMod = await import("../src/modules/payments/payments.schema");
    const serviceMod = await import("../src/modules/payments/payments.service");
    const jwtMod = await import("../src/utils/jwt");
    const appMod = await import("../src/app");

    RazorpayGatewayAdapter = adapterMod.RazorpayGatewayAdapter;
    verifyCheckoutBodySchema = schemaMod.verifyCheckoutBodySchema;
    listPaymentsQuerySchema = schemaMod.listPaymentsQuerySchema;
    sanitizePaymentForRole = serviceMod.sanitizePaymentForRole;
    signAccessToken = jwtMod.signAccessToken;
    app = appMod.createApp();
  });

  it("blocks unconfigured or live credentials and validates currency/paise/HMAC signatures", async () => {
    const unconfigured = new RazorpayGatewayAdapter({ keyId: "", keySecret: "" });
    expect(unconfigured.isConfigured()).toBe(false);
    await expect(
      unconfigured.createGatewayOrder({ amountPaise: 50000n, currency: "INR", receipt: "PAY-TEST-1" })
    ).rejects.toMatchObject({ statusCode: 503, code: "PAYMENT_GATEWAY_NOT_CONFIGURED" });

    const liveBlocked = new RazorpayGatewayAdapter({
      keyId: "rzp_" + "live_1234567890",
      keySecret: "test_secret_12345",
    });
    await expect(
      liveBlocked.createGatewayOrder({ amountPaise: 50000n, currency: "INR", receipt: "PAY-TEST-2" })
    ).rejects.toMatchObject({ statusCode: 500, code: "LIVE_KEY_REJECTED" });

    const testAdapter = new RazorpayGatewayAdapter({
      keyId: "rzp_test_1234567890",
      keySecret: "super_secret_test_key",
    });

    await expect(
      testAdapter.createGatewayOrder({ amountPaise: 0n, currency: "INR", receipt: "PAY-TEST-3" })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_PAYMENT_AMOUNT" });

    await expect(
      testAdapter.createGatewayOrder({
        amountPaise: 1000n,
        currency: "USD" as "INR",
        receipt: "PAY-TEST-4",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_CURRENCY" });

    const orderId = "order_TestOrder123";
    const paymentId = "pay_TestPayment456";
    const validSig = crypto
      .createHmac("sha256", "super_secret_test_key")
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(
      testAdapter.verifyCheckoutSignature({
        gatewayOrderId: orderId,
        gatewayPaymentId: paymentId,
        signature: validSig,
      })
    ).toBe(true);

    expect(
      testAdapter.verifyCheckoutSignature({
        gatewayOrderId: "order_Tampered",
        gatewayPaymentId: paymentId,
        signature: validSig,
      })
    ).toBe(false);

    expect(
      testAdapter.verifyCheckoutSignature({
        gatewayOrderId: orderId,
        gatewayPaymentId: paymentId,
        signature: "not-valid-hex",
      })
    ).toBe(false);
  });

  it("validates checkout verification schemas and pagination bounds", () => {
    const validSig = "a".repeat(64);
    expect(
      verifyCheckoutBodySchema.safeParse({
        paymentId: "11111111-1111-4111-8111-111111111111",
        razorpay_order_id: "order_Abc12345",
        razorpay_payment_id: "pay_Xyz98765",
        razorpay_signature: validSig,
      }).success
    ).toBe(true);

    expect(
      verifyCheckoutBodySchema.safeParse({
        paymentId: "11111111-1111-4111-8111-111111111111",
        razorpay_order_id: "bad_order_id",
        razorpay_payment_id: "pay_Xyz98765",
        razorpay_signature: validSig,
      }).success
    ).toBe(false);

    expect(listPaymentsQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(listPaymentsQuerySchema.parse({}).limit).toBe(20);
  });

  it("serializes BigInt paise as strings and redacts buyer gateway details from Farmer role", () => {
    const sample = {
      id: "pay-1",
      paymentNumber: "PAY-2026-AABB11",
      purchaseOrderId: "po-1",
      buyerProfileId: "bp-1",
      expectedAmountPaise: 450000n,
      capturedAmountPaise: 450000n,
      refundedAmountPaise: 0n,
      currency: "INR",
      paymentStatus: PaymentStatus.CAPTURED,
      paymentMethod: "upi",
      gatewayProvider: PaymentGatewayProvider.RAZORPAY,
      activeGatewayOrderId: "order_Test123",
      capturedGatewayPaymentId: "pay_Test456",
      idempotencyKey: "key-1",
      expiresAt: new Date(),
      paidAt: new Date(),
      createdById: "buyer-1",
      createdAt: new Date(),
      updatedAt: new Date(),
      purchaseOrder: {
        id: "po-1",
        orderNumber: "PO-2026-112233",
        status: OrderStatus.CONFIRMED,
        subtotalInr: "4500.00",
        taxInr: "0.00",
        platformChargeInr: "0.00",
        totalAmountInr: "4500.00",
        totalAmountPaise: 450000n,
        buyerProfile: { id: "bp-1", userId: "buyer-1", organizationName: "Satvik Foods" },
        farmerProfile: { id: "fp-1", userId: "farmer-1", farmOrFpoName: "Deccan FPO" },
        paymentRecord: null,
        items: [
          {
            id: "item-1",
            milletType: "RAGI",
            varietyName: "GPU-28",
            quantity: "1",
            weightUnit: WeightUnit.QUINTAL,
            lineTotalInr: "4500.00",
          },
        ],
      },
      attempts: [
        {
          id: "att-1",
          paymentId: "pay-1",
          attemptNumber: 1,
          gatewayProvider: PaymentGatewayProvider.RAZORPAY,
          gatewayOrderId: "order_Test123",
          gatewayPaymentId: "pay_Test456",
          attemptStatus: PaymentAttemptStatus.CAPTURED,
          amountPaise: 450000n,
          currency: "INR",
          idempotencyKey: "key-1-att-1",
          failureCode: null,
          failureReason: null,
          initiatedAt: new Date(),
          completedAt: new Date(),
          createdAt: new Date(),
        },
      ],
      transactions: [
        {
          id: "txn-1",
          transactionNumber: "TXN-2026-CCDD22",
          transactionType: PaymentTransactionType.PAYMENT_CAPTURED,
          paymentId: "pay-1",
          paymentAttemptId: "att-1",
          orderPaymentRecordId: "opr-1",
          amountPaise: 450000n,
          currency: "INR",
          gatewayRef: "pay_Test456",
          actorId: "buyer-1",
          remarks: "Captured",
          createdAt: new Date(),
        },
      ],
    } as unknown as Parameters<typeof sanitizePaymentForRole>[0];

    const buyerView = sanitizePaymentForRole(sample, UserRole.BUYER);
    expect(buyerView.expectedAmountPaise).toBe("450000");
    expect(buyerView.attempts).toHaveLength(1);
    expect(buyerView.transactions).toHaveLength(1);

    const farmerView = sanitizePaymentForRole(sample, UserRole.FARMER);
    expect(farmerView.expectedAmountPaise).toBe("450000");
    expect(farmerView.attempts).toEqual([]);
    expect(farmerView.transactions).toEqual([]);
    expect((farmerView as { paymentMethod?: string }).paymentMethod).toBeUndefined();
    expect((farmerView as { activeGatewayOrderId?: string }).activeGatewayOrderId).toBeUndefined();
  });

  it("enforces strict RBAC on payment routes (blocks LOGISTICS_PARTNER & non-buyer checkout)", async () => {
    const logisticsToken = signAccessToken({
      sub: "logistics-1",
      role: UserRole.LOGISTICS_PARTNER,
      email: "logistics@milletconnect.in",
    });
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

    const oid = "11111111-1111-4111-8111-111111111111";

    const logList = await request(app)
      .get("/api/v1/payments")
      .set("Authorization", `Bearer ${logisticsToken}`);
    expect(logList.status).toBe(403);

    const logOrder = await request(app)
      .get(`/api/v1/payments/orders/${oid}`)
      .set("Authorization", `Bearer ${logisticsToken}`);
    expect(logOrder.status).toBe(403);

    const farmerInit = await request(app)
      .post(`/api/v1/payments/orders/${oid}/initiate`)
      .set("Authorization", `Bearer ${farmerToken}`)
      .send({});
    expect(farmerInit.status).toBe(403);

    const buyerMalformedVerify = await request(app)
      .post("/api/v1/payments/verify-checkout")
      .set("Authorization", `Bearer ${buyerToken}`)
      .send({
        paymentId: oid,
        razorpay_order_id: "invalid",
        razorpay_payment_id: "invalid",
        razorpay_signature: "short",
      });
    expect(buyerMalformedVerify.status).toBe(400);
  });
});
