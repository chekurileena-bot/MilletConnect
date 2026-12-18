import crypto from "node:crypto";
import Razorpay from "razorpay";
import { env } from "../../config/env";
import { AppError } from "../../utils/appError";

export interface GatewayOrderInput {
  amountPaise: bigint;
  currency: "INR";
  receipt: string;
  notes?: Record<string, string>;
}

export interface GatewayOrderResult {
  id: string;
  amountPaise: bigint;
  currency: string;
  receipt: string | null;
  status: string;
}

export interface GatewayPaymentResult {
  id: string;
  orderId: string | null;
  amountPaise: bigint;
  currency: string;
  status: string;
  method: string | null;
  errorCode: string | null;
  errorDescription: string | null;
}

export interface CheckoutSignatureInput {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  signature: string;
}

export interface GatewayRefundInput {
  gatewayPaymentId: string;
  amountPaise: bigint;
  currency: "INR";
  receipt: string;
  idempotencyKey: string;
  notes?: Record<string, string>;
}

export interface GatewayRefundResult {
  id: string;
  paymentId: string;
  amountPaise: bigint;
  currency: string;
  status: string;
  speedProcessed: string | null;
  speedRequested: string | null;
  receipt: string | null;
  notes: Record<string, string>;
  acquirerRrn: string | null;
}

export interface PaymentGatewayAdapter {
  isConfigured(): boolean;
  isWebhookSecretConfigured(): boolean;
  getPublicKeyId(): string;
  createGatewayOrder(input: GatewayOrderInput): Promise<GatewayOrderResult>;
  fetchGatewayOrder(gatewayOrderId: string): Promise<GatewayOrderResult>;
  fetchGatewayOrderPayments(gatewayOrderId: string): Promise<GatewayPaymentResult[]>;
  fetchGatewayPayment(gatewayPaymentId: string): Promise<GatewayPaymentResult>;
  createGatewayRefund(input: GatewayRefundInput): Promise<GatewayRefundResult>;
  fetchGatewayRefund(gatewayPaymentId: string, gatewayRefundId: string): Promise<GatewayRefundResult>;
  fetchGatewayPaymentRefunds(gatewayPaymentId: string): Promise<GatewayRefundResult[]>;
  verifyCheckoutSignature(input: CheckoutSignatureInput): boolean;
  verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean;
}

function isPlaceholderCredential(val: string | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return trimmed.length === 0 || trimmed.includes("replace_with");
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, opName: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new AppError(
          `Payment gateway request timed out during ${opName}. Please check status before retrying.`,
          504,
          "GATEWAY_TIMEOUT"
        )
      );
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function validateGatewayInputs(amountPaise: bigint, currency: string, receipt?: string): number {
  if (currency !== "INR") {
    throw new AppError("Only INR currency is supported for MilletConnect payments", 400, "INVALID_CURRENCY");
  }
  if (amountPaise <= 0n) {
    throw new AppError("Payment amount must be strictly positive", 400, "INVALID_PAYMENT_AMOUNT");
  }
  if (amountPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError("Payment amount exceeds supported safe integer range", 400, "AMOUNT_OUT_OF_RANGE");
  }
  if (receipt !== undefined && (receipt.trim().length < 4 || receipt.trim().length > 40)) {
    throw new AppError("Gateway receipt reference must be 4-40 characters", 400, "INVALID_RECEIPT");
  }
  return Number(amountPaise);
}

export class RazorpayGatewayAdapter implements PaymentGatewayAdapter {
  private readonly keyId: string;
  private readonly keySecret: string;
  private readonly webhookSecret: string;
  private readonly timeoutMs: number;
  private client: Razorpay | null = null;

  constructor(config?: {
    keyId?: string;
    keySecret?: string;
    webhookSecret?: string;
    timeoutMs?: number;
  }) {
    this.keyId = (config?.keyId ?? env.RAZORPAY_KEY_ID ?? "").trim();
    this.keySecret = (config?.keySecret ?? env.RAZORPAY_KEY_SECRET ?? "").trim();
    this.webhookSecret = (config?.webhookSecret ?? env.RAZORPAY_WEBHOOK_SECRET ?? "").trim();
    this.timeoutMs = config?.timeoutMs ?? env.RAZORPAY_TIMEOUT_MS;
  }

  isConfigured(): boolean {
    return !isPlaceholderCredential(this.keyId) && !isPlaceholderCredential(this.keySecret);
  }

  isWebhookSecretConfigured(): boolean {
    return !isPlaceholderCredential(this.webhookSecret);
  }

  private assertTestModeAndCredentials(): { keyId: string; keySecret: string; client: Razorpay } {
    if (!this.isConfigured()) {
      throw new AppError(
        "Razorpay test credentials are not configured on the server. Configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in TEST MODE.",
        503,
        "PAYMENT_GATEWAY_NOT_CONFIGURED"
      );
    }

    if (this.keyId.startsWith("rzp_live_")) {
      throw new AppError(
        "Live Razorpay credentials are strictly blocked in TEST MODE.",
        500,
        "LIVE_KEY_REJECTED"
      );
    }

    if (!this.keyId.startsWith("rzp_test_")) {
      throw new AppError(
        "RAZORPAY_KEY_ID must be a Razorpay test key (rzp_test_*).",
        500,
        "INVALID_TEST_KEY_ID"
      );
    }

    if (!this.client) {
      this.client = new Razorpay({
        key_id: this.keyId,
        key_secret: this.keySecret,
      });
    }

    return { keyId: this.keyId, keySecret: this.keySecret, client: this.client };
  }

  getPublicKeyId(): string {
    const { keyId } = this.assertTestModeAndCredentials();
    return keyId;
  }

  async createGatewayOrder(input: GatewayOrderInput): Promise<GatewayOrderResult> {
    const { client } = this.assertTestModeAndCredentials();
    const numericPaise = validateGatewayInputs(input.amountPaise, input.currency, input.receipt);

    try {
      const order = await withTimeout(
        client.orders.create({
          amount: numericPaise,
          currency: "INR",
          receipt: input.receipt.trim(),
          partial_payment: false,
          notes: input.notes,
        }),
        this.timeoutMs,
        "order creation"
      );

      return {
        id: String(order.id),
        amountPaise: BigInt(Math.round(Number(order.amount))),
        currency: String(order.currency),
        receipt: order.receipt ? String(order.receipt) : null,
        status: String(order.status),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "Failed to create payment order with Razorpay gateway.",
        502,
        "GATEWAY_ORDER_FAILED"
      );
    }
  }

  async fetchGatewayOrder(gatewayOrderId: string): Promise<GatewayOrderResult> {
    const { client } = this.assertTestModeAndCredentials();
    if (!gatewayOrderId.trim()) {
      throw new AppError("Gateway order ID is required", 400, "INVALID_GATEWAY_ORDER_ID");
    }

    try {
      const order = await withTimeout(
        client.orders.fetch(gatewayOrderId.trim()),
        this.timeoutMs,
        "order fetch"
      );
      return {
        id: String(order.id),
        amountPaise: BigInt(Math.round(Number(order.amount))),
        currency: String(order.currency),
        receipt: order.receipt ? String(order.receipt) : null,
        status: String(order.status),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "Failed to fetch order state from Razorpay gateway.",
        502,
        "GATEWAY_FETCH_FAILED"
      );
    }
  }

  async fetchGatewayOrderPayments(gatewayOrderId: string): Promise<GatewayPaymentResult[]> {
    const { client } = this.assertTestModeAndCredentials();
    if (!gatewayOrderId.trim()) {
      throw new AppError("Gateway order ID is required", 400, "INVALID_GATEWAY_ORDER_ID");
    }

    try {
      const resp = await withTimeout(
        client.orders.fetchPayments(gatewayOrderId.trim()),
        this.timeoutMs,
        "order payments fetch"
      );
      return (resp.items ?? []).map((p) => ({
        id: String(p.id),
        orderId: p.order_id ? String(p.order_id) : null,
        amountPaise: BigInt(Math.round(Number(p.amount))),
        currency: String(p.currency),
        status: String(p.status),
        method: p.method ? String(p.method) : null,
        errorCode: p.error_code ? String(p.error_code) : null,
        errorDescription: p.error_description ? String(p.error_description) : null,
      }));
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "Failed to fetch payments for order from Razorpay gateway.",
        502,
        "GATEWAY_FETCH_FAILED"
      );
    }
  }

  async fetchGatewayPayment(gatewayPaymentId: string): Promise<GatewayPaymentResult> {
    const { client } = this.assertTestModeAndCredentials();
    if (!gatewayPaymentId.trim()) {
      throw new AppError("Gateway payment ID is required", 400, "INVALID_GATEWAY_PAYMENT_ID");
    }

    try {
      const p = await withTimeout(
        client.payments.fetch(gatewayPaymentId.trim()),
        this.timeoutMs,
        "payment fetch"
      );
      return {
        id: String(p.id),
        orderId: p.order_id ? String(p.order_id) : null,
        amountPaise: BigInt(Math.round(Number(p.amount))),
        currency: String(p.currency),
        status: String(p.status),
        method: p.method ? String(p.method) : null,
        errorCode: p.error_code ? String(p.error_code) : null,
        errorDescription: p.error_description ? String(p.error_description) : null,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "Unable to confirm authoritative payment state from Razorpay gateway.",
        502,
        "GATEWAY_PAYMENT_FETCH_FAILED"
      );
    }
  }

  verifyCheckoutSignature(input: CheckoutSignatureInput): boolean {
    const { keySecret } = this.assertTestModeAndCredentials();

    const sig = input.signature.trim();
    if (!/^[0-9a-fA-F]{64}$/.test(sig)) {
      return false;
    }

    const payload = `${input.gatewayOrderId.trim()}|${input.gatewayPaymentId.trim()}`;
    const expectedHex = crypto
      .createHmac("sha256", keySecret)
      .update(payload)
      .digest("hex");

    const sigBuf = Buffer.from(sig.toLowerCase(), "hex");
    const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
    if (sigBuf.length !== expectedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(sigBuf, expectedBuf);
  }

  verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean {
    if (!this.isWebhookSecretConfigured()) {
      throw new AppError(
        "Razorpay webhook secret is not configured on the server.",
        503,
        "WEBHOOK_SECRET_NOT_CONFIGURED"
      );
    }

    const sig = signature.trim();
    if (!/^[0-9a-fA-F]{64}$/.test(sig)) {
      return false;
    }

    const expectedHex = crypto
      .createHmac("sha256", this.webhookSecret)
      .update(rawBody)
      .digest("hex");

    const sigBuf = Buffer.from(sig.toLowerCase(), "hex");
    const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
    if (sigBuf.length !== expectedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(sigBuf, expectedBuf);
  }

  private mapRefundResponse(raw: Record<string, unknown>): GatewayRefundResult {
    const acquirerData =
      raw.acquirer_data && typeof raw.acquirer_data === "object"
        ? (raw.acquirer_data as Record<string, unknown>)
        : {};
    const rawNotes =
      raw.notes && typeof raw.notes === "object" ? (raw.notes as Record<string, unknown>) : {};
    const notes: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawNotes)) {
      if (v !== undefined && v !== null) {
        notes[k] = String(v);
      }
    }
    const rrn =
      acquirerData.rrn ?? acquirerData.arn ?? acquirerData.utr ?? null;
    return {
      id: String(raw.id ?? ""),
      paymentId: String(raw.payment_id ?? ""),
      amountPaise: BigInt(Math.round(Number(raw.amount ?? 0))),
      currency: String(raw.currency ?? ""),
      status: String(raw.status ?? ""),
      speedProcessed: raw.speed_processed ? String(raw.speed_processed) : null,
      speedRequested: raw.speed_requested ? String(raw.speed_requested) : null,
      receipt: raw.receipt ? String(raw.receipt) : null,
      notes,
      acquirerRrn: rrn ? String(rrn) : null,
    };
  }

  async createGatewayRefund(input: GatewayRefundInput): Promise<GatewayRefundResult> {
    const { client } = this.assertTestModeAndCredentials();
    const gatewayPaymentId = input.gatewayPaymentId.trim();
    if (!gatewayPaymentId) {
      throw new AppError("Captured gateway payment ID is required for refund", 400, "INVALID_GATEWAY_PAYMENT_ID");
    }
    const numericPaise = validateGatewayInputs(input.amountPaise, input.currency, input.receipt);
    const idemKey = input.idempotencyKey.trim();
    if (!idemKey || idemKey.length > 64) {
      throw new AppError("Refund idempotency key must be 1-64 characters", 400, "INVALID_IDEMPOTENCY_KEY");
    }

    const payload: Record<string, unknown> = {
      amount: numericPaise,
      speed: "normal",
      receipt: input.receipt.trim(),
    };
    if (input.notes && Object.keys(input.notes).length > 0) {
      payload.notes = input.notes;
    }

    try {
      // Official Razorpay SDK API class strips non-whitelisted headers in api.post; dispatch via authenticated axios client
      // with documented X-Refund-Idempotency header when available, falling back to client.payments.refund.
      const sdkAny = client as unknown as {
        api?: {
          rq?: {
            post: (
              url: string,
              data: Record<string, unknown>,
              config?: { headers?: Record<string, string> }
            ) => Promise<{ data: Record<string, unknown> }>;
          };
        };
      };

      const callPromise = sdkAny.api?.rq?.post
        ? sdkAny.api.rq
            .post(`/v1/payments/${encodeURIComponent(gatewayPaymentId)}/refund`, payload, {
              headers: { "X-Refund-Idempotency": idemKey },
            })
            .then((res) => res.data)
        : (client.payments.refund(gatewayPaymentId, payload) as unknown as Promise<
            Record<string, unknown>
          >);

      const raw = await withTimeout(callPromise, this.timeoutMs, "refund creation");
      return this.mapRefundResponse(raw);
    } catch (err) {
      if (err instanceof AppError) throw err;
      const errObj = err as {
        statusCode?: number;
        response?: { status?: number; data?: { error?: { description?: string; code?: string } } };
        error?: { description?: string; code?: string };
      };
      const status = errObj.statusCode ?? errObj.response?.status;
      const desc =
        errObj.error?.description ??
        errObj.response?.data?.error?.description ??
        "Failed to submit refund request to Razorpay gateway.";
      if (status && status >= 400 && status < 500 && status !== 429) {
        throw new AppError(desc, 422, "GATEWAY_REFUND_VALIDATION_FAILED");
      }
      throw new AppError(desc, 502, "GATEWAY_REFUND_FAILED");
    }
  }

  async fetchGatewayRefund(
    gatewayPaymentId: string,
    gatewayRefundId: string
  ): Promise<GatewayRefundResult> {
    const { client } = this.assertTestModeAndCredentials();
    if (!gatewayPaymentId.trim() || !gatewayRefundId.trim()) {
      throw new AppError("Gateway payment ID and refund ID are required", 400, "INVALID_GATEWAY_REFUND_ID");
    }
    try {
      const raw = await withTimeout(
        client.payments.fetchRefund(gatewayPaymentId.trim(), gatewayRefundId.trim()),
        this.timeoutMs,
        "refund fetch"
      );
      return this.mapRefundResponse(raw as unknown as Record<string, unknown>);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "Unable to fetch authoritative refund details from Razorpay gateway.",
        502,
        "GATEWAY_REFUND_FETCH_FAILED"
      );
    }
  }

  async fetchGatewayPaymentRefunds(gatewayPaymentId: string): Promise<GatewayRefundResult[]> {
    const { client } = this.assertTestModeAndCredentials();
    if (!gatewayPaymentId.trim()) {
      throw new AppError("Gateway payment ID is required", 400, "INVALID_GATEWAY_PAYMENT_ID");
    }
    try {
      const resp = await withTimeout(
        client.payments.fetchMultipleRefund(gatewayPaymentId.trim(), { count: 50 }),
        this.timeoutMs,
        "payment refunds fetch"
      );
      return (resp.items ?? []).map((item) =>
        this.mapRefundResponse(item as unknown as Record<string, unknown>)
      );
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "Unable to list payment refunds from Razorpay gateway.",
        502,
        "GATEWAY_REFUND_FETCH_FAILED"
      );
    }
  }
}

export const defaultRazorpayAdapter = new RazorpayGatewayAdapter();
