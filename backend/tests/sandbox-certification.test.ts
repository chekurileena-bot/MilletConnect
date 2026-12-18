import crypto from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

vi.mock("../src/config/prisma", () => ({
  prisma: {
    $disconnect: vi.fn(),
  },
}));

describe("Phase 8 M6 External Sandbox Adapter Contracts & Safety Invariants", () => {
  let RazorpayGatewayAdapter: typeof import("../src/modules/payments/razorpay.adapter").RazorpayGatewayAdapter;
  let RazorpayXPayoutAdapter: typeof import("../src/modules/settlements/payout.adapter").RazorpayXPayoutAdapter;
  let loadEnv: typeof import("../src/config/env").loadEnv;
  let getFeePolicyMetadata: typeof import("../src/modules/settlements/earnings.service").getFeePolicyMetadata;
  let getMakerCheckerConfigSummary: typeof import("../src/modules/refunds/refunds.service").getMakerCheckerConfigSummary;

  beforeAll(async () => {
    ({ RazorpayGatewayAdapter } = await import("../src/modules/payments/razorpay.adapter"));
    ({ RazorpayXPayoutAdapter } = await import("../src/modules/settlements/payout.adapter"));
    ({ loadEnv } = await import("../src/config/env"));
    ({ getFeePolicyMetadata } = await import("../src/modules/settlements/earnings.service"));
    ({ getMakerCheckerConfigSummary } = await import("../src/modules/refunds/refunds.service"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces TEST MODE only in env loader and rejects rzp_live_* or non-test key prefixes", async () => {
    expect(() =>
      loadEnv({
        DATABASE_URL: process.env.DATABASE_URL,
        JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
        KYC_ENCRYPTION_KEY: process.env.KYC_ENCRYPTION_KEY,
        RAZORPAY_MODE: "live",
      })
    ).toThrow(/RAZORPAY_MODE/i);

    const nonTestKeyAdapter = new RazorpayGatewayAdapter({
      keyId: "rzp_unknown_12345",
      keySecret: "secret_12345",
    });
    await expect(
      nonTestKeyAdapter.createGatewayOrder({
        amountPaise: 10000n,
        currency: "INR",
        receipt: "M6-REC-001",
      })
    ).rejects.toMatchObject({ statusCode: 500, code: "INVALID_TEST_KEY_ID" });

    const liveKeyAdapter = new RazorpayGatewayAdapter({
      keyId: "rzp_" + "live_blocked_123",
      keySecret: "secret_12345",
    });
    await expect(
      liveKeyAdapter.createGatewayOrder({
        amountPaise: 10000n,
        currency: "INR",
        receipt: "M6-REC-002",
      })
    ).rejects.toMatchObject({ statusCode: 500, code: "LIVE_KEY_REJECTED" });
  });

  it("enforces full-payment INR order contract, receipt bounds, and timeout guard on RazorpayGatewayAdapter", async () => {
    const adapter = new RazorpayGatewayAdapter({
      keyId: "rzp_test_contract123",
      keySecret: "contract_secret_123",
      timeoutMs: 25,
    });

    let capturedCreateArg: Record<string, unknown> | undefined;
    (adapter as unknown as { client: unknown }).client = {
      orders: {
        create: async (arg: Record<string, unknown>) => {
          capturedCreateArg = arg;
          return {
            id: "order_Contract001",
            amount: 125000,
            currency: "INR",
            receipt: String(arg.receipt),
            status: "created",
          };
        },
        fetch: async () => new Promise(() => undefined),
      },
    };

    const created = await adapter.createGatewayOrder({
      amountPaise: 125000n,
      currency: "INR",
      receipt: "PAY-M6-CONTRACT-01",
      notes: { orderNumber: "PO-2026-TEST01" },
    });

    expect(capturedCreateArg?.partial_payment).toBe(false);
    expect(capturedCreateArg?.currency).toBe("INR");
    expect(capturedCreateArg?.amount).toBe(125000);
    expect(created.id).toBe("order_Contract001");
    expect(created.amountPaise).toBe(125000n);

    await expect(
      adapter.createGatewayOrder({
        amountPaise: 125000n,
        currency: "INR",
        receipt: "AB",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_RECEIPT" });

    await expect(adapter.fetchGatewayOrder("order_Timeout001")).rejects.toMatchObject({
      statusCode: 504,
      code: "GATEWAY_TIMEOUT",
    });
  });

  it("enforces refund idempotency key validation and receipt constraints before calling Razorpay", async () => {
    const adapter = new RazorpayGatewayAdapter({
      keyId: "rzp_test_contract123",
      keySecret: "contract_secret_123",
    });

    await expect(
      adapter.createGatewayRefund({
        gatewayPaymentId: "pay_Test001",
        amountPaise: 5000n,
        currency: "INR",
        receipt: "RFD-M6-01",
        idempotencyKey: "",
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_IDEMPOTENCY_KEY" });

    await expect(
      adapter.createGatewayRefund({
        gatewayPaymentId: "pay_Test001",
        amountPaise: 5000n,
        currency: "INR",
        receipt: "RFD-M6-02",
        idempotencyKey: "k".repeat(65),
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_IDEMPOTENCY_KEY" });
  });

  it("validates RazorpayX payout account prerequisites, status mapping, and idempotency headers cleanly", async () => {
    const missingAcc = new RazorpayXPayoutAdapter({
      payoutsEnabled: true,
      keyId: "rzp_test_rx123",
      keySecret: "rx_sec_123",
      accountNumber: "",
    });
    expect(missingAcc.isPayoutEnabled()).toBe(false);
    expect(missingAcc.getProviderCapabilities().reasonIfDisabled).toContain(
      "RAZORPAYX_ACCOUNT_NUMBER"
    );

    const enabledMockAdapter = new RazorpayXPayoutAdapter({
      payoutsEnabled: true,
      keyId: "rzp_test_rx123",
      keySecret: "rx_sec_123",
      accountNumber: "2323230009998887",
    });

    let seenUrl = "";
    let seenHeaders: Record<string, string> | undefined;
    let seenBody: Record<string, unknown> | undefined;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        seenUrl = url;
        seenHeaders = (init?.headers ?? {}) as Record<string, string>;
        seenBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
        return new Response(
          JSON.stringify({
            id: "pout_Contract001",
            reference_id: "STL-2026-M6",
            amount: 450000,
            currency: "INR",
            status: "processed",
            utr: "UTR1234567890",
            mode: "IMPS",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      })
    );

    const payout = await enabledMockAdapter.createPayout({
      settlementId: "stl-m6-1",
      settlementNumber: "STL-2026-M6",
      amountPaise: 450000n,
      currency: "INR",
      idempotencyKey: "stl_m6_contract_01",
      mode: "IMPS",
      beneficiaryName: "Synthetic Farmer Name",
      ifscCode: "SBIN0001234",
      accountNumber: "0000111122223333",
    });

    expect(seenUrl).toBe("https://api.razorpay.com/v1/payouts");
    expect(seenHeaders?.["X-Payout-Idempotency"]).toBe("stl_m6_contract_01");
    expect(seenBody?.currency).toBe("INR");
    expect(seenBody?.amount).toBe(450000);
    expect(payout.status).toBe("processed");
    expect(payout.amountPaise).toBe(450000n);
    expect(payout.utr).toBe("UTR1234567890");
  });

  it("preserves zero unapproved commission/tax mutations and explicit refund maker-checker safeguards", () => {
    const feePolicy = getFeePolicyMetadata();
    expect(feePolicy.platformFeeBps).toBe(0);
    expect(feePolicy.feePolicyStatus).toBe("PENDING_OWNER_APPROVAL");
    expect(feePolicy.gstOnFeeStatus).toBe("PENDING_TAX_OPINION");
    expect(feePolicy.tds194OStatus).toBe("PENDING_TAX_OPINION");

    const makerChecker = getMakerCheckerConfigSummary();
    expect(makerChecker.explicitAdminApprovalRequiredForAll).toBe(true);
    expect(makerChecker.selfApprovalBlocked).toBe(true);
  });
});
