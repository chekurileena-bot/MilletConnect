import { env } from "../../config/env";
import { AppError } from "../../utils/appError";

export interface GatewayPayoutInput {
  settlementId: string;
  settlementNumber: string;
  amountPaise: bigint;
  currency: "INR";
  idempotencyKey: string;
  mode: "IMPS" | "NEFT";
  beneficiaryName: string;
  ifscCode: string;
  accountNumber: string;
  fundAccountId?: string | null;
  notes?: Record<string, string>;
}

export interface GatewayPayoutResult {
  id: string;
  referenceId: string | null;
  amountPaise: bigint;
  currency: string;
  status: "processing" | "processed" | "failed" | "reversed";
  utr: string | null;
  mode: string | null;
  failureCode: string | null;
  failureReason: string | null;
}

export interface PayoutGatewayAdapter {
  isPayoutEnabled(): boolean;
  getProviderCapabilities(): {
    provider: "RAZORPAYX";
    mode: "test";
    enabled: boolean;
    reasonIfDisabled: string | null;
  };
  createPayout(input: GatewayPayoutInput): Promise<GatewayPayoutResult>;
  fetchPayoutStatus(payoutId: string): Promise<GatewayPayoutResult>;
}

function isPlaceholder(val: string | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return trimmed.length === 0 || trimmed.includes("replace_with");
}

function mapRazorpayXStatus(rawStatus: unknown): GatewayPayoutResult["status"] {
  const s = String(rawStatus ?? "").toLowerCase();
  if (s === "processed") return "processed";
  if (s === "reversed") return "reversed";
  if (s === "rejected" || s === "cancelled" || s === "failed") return "failed";
  return "processing";
}

export class RazorpayXPayoutAdapter implements PayoutGatewayAdapter {
  private readonly payoutsEnabled: boolean;
  private readonly keyId: string;
  private readonly keySecret: string;
  private readonly accountNumber: string;
  private readonly timeoutMs: number;

  constructor(config?: {
    payoutsEnabled?: boolean;
    keyId?: string;
    keySecret?: string;
    accountNumber?: string;
    timeoutMs?: number;
  }) {
    this.payoutsEnabled = config?.payoutsEnabled ?? env.PAYOUTS_ENABLED === "true";
    this.keyId = (config?.keyId ?? env.RAZORPAY_KEY_ID ?? "").trim();
    this.keySecret = (config?.keySecret ?? env.RAZORPAY_KEY_SECRET ?? "").trim();
    this.accountNumber = (config?.accountNumber ?? env.RAZORPAYX_ACCOUNT_NUMBER ?? "").trim();
    this.timeoutMs = config?.timeoutMs ?? env.RAZORPAY_TIMEOUT_MS;
  }

  getProviderCapabilities() {
    if (!this.payoutsEnabled) {
      return {
        provider: "RAZORPAYX" as const,
        mode: "test" as const,
        enabled: false,
        reasonIfDisabled:
          "External payouts disabled: PAYOUTS_ENABLED=false. RazorpayX Payouts account activation and RAZORPAYX_ACCOUNT_NUMBER are required before live/test API execution.",
      };
    }
    if (isPlaceholder(this.keyId) || isPlaceholder(this.keySecret)) {
      return {
        provider: "RAZORPAYX" as const,
        mode: "test" as const,
        enabled: false,
        reasonIfDisabled:
          "Razorpay test API credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.",
      };
    }
    if (!this.accountNumber || this.accountNumber.includes("replace_with")) {
      return {
        provider: "RAZORPAYX" as const,
        mode: "test" as const,
        enabled: false,
        reasonIfDisabled:
          "RAZORPAYX_ACCOUNT_NUMBER is missing. Configure your RazorpayX test source account number to enable payout execution.",
      };
    }
    return {
      provider: "RAZORPAYX" as const,
      mode: "test" as const,
      enabled: true,
      reasonIfDisabled: null,
    };
  }

  isPayoutEnabled(): boolean {
    return this.getProviderCapabilities().enabled;
  }

  private assertConfiguredAndTestMode() {
    const caps = this.getProviderCapabilities();
    if (!caps.enabled) {
      throw new AppError(
        caps.reasonIfDisabled || "Payout gateway is not configured.",
        503,
        "PAYOUT_PROVIDER_NOT_CONFIGURED"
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
  }

  async createPayout(input: GatewayPayoutInput): Promise<GatewayPayoutResult> {
    this.assertConfiguredAndTestMode();
    if (input.currency !== "INR") {
      throw new AppError("Only INR currency is supported for payouts", 400, "INVALID_CURRENCY");
    }
    if (input.amountPaise <= 0n) {
      throw new AppError("Payout amount must be strictly positive", 400, "INVALID_PAYOUT_AMOUNT");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const authHeader = `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64")}`;
      const bodyPayload: Record<string, unknown> = {
        account_number: this.accountNumber,
        amount: Number(input.amountPaise),
        currency: "INR",
        mode: input.mode,
        purpose: "payout",
        queue_if_low_balance: false,
        reference_id: input.settlementNumber,
        narration: `MilletConnect ${input.settlementNumber}`.slice(0, 30),
        notes: input.notes ?? { milletconnect_settlement_id: input.settlementId },
      };

      if (input.fundAccountId) {
        bodyPayload.fund_account_id = input.fundAccountId;
      } else {
        bodyPayload.fund_account = {
          account_type: "bank_account",
          bank_account: {
            name: input.beneficiaryName,
            ifsc: input.ifscCode,
            account_number: input.accountNumber,
          },
        };
      }

      const response = await fetch("https://api.razorpay.com/v1/payouts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader,
          "X-Payout-Idempotency": input.idempotencyKey,
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const errInfo = (data.error ?? {}) as { code?: string; description?: string };
        const desc = errInfo.description || `RazorpayX returned HTTP ${response.status}`;
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw new AppError(desc, 422, "PAYOUT_GATEWAY_VALIDATION_FAILED");
        }
        throw new AppError(desc, 502, "PAYOUT_GATEWAY_FAILED");
      }

      return {
        id: String(data.id ?? ""),
        referenceId: data.reference_id ? String(data.reference_id) : null,
        amountPaise: BigInt(Math.round(Number(data.amount ?? 0))),
        currency: String(data.currency ?? "INR"),
        status: mapRazorpayXStatus(data.status),
        utr: data.utr ? String(data.utr) : null,
        mode: data.mode ? String(data.mode) : null,
        failureCode: null,
        failureReason: data.status_details_description
          ? String(data.status_details_description)
          : null,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if ((err as { name?: string }).name === "AbortError") {
        throw new AppError(
          "Payout gateway request timed out. Settlement kept PROCESSING until reconciliation confirms status.",
          504,
          "GATEWAY_TIMEOUT"
        );
      }
      throw new AppError(
        "Unable to reach RazorpayX payout gateway.",
        502,
        "PAYOUT_GATEWAY_UNAVAILABLE"
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchPayoutStatus(payoutId: string): Promise<GatewayPayoutResult> {
    this.assertConfiguredAndTestMode();
    if (!payoutId.trim()) {
      throw new AppError("Gateway payout ID is required", 400, "INVALID_PAYOUT_REF");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const authHeader = `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64")}`;
      const response = await fetch(
        `https://api.razorpay.com/v1/payouts/${encodeURIComponent(payoutId.trim())}`,
        {
          method: "GET",
          headers: { Authorization: authHeader },
          signal: controller.signal,
        }
      );
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        throw new AppError(
          `Unable to fetch payout ${payoutId} (HTTP ${response.status})`,
          response.status >= 500 ? 502 : 422,
          "PAYOUT_FETCH_FAILED"
        );
      }

      const statusDetails = (data.status_details ?? {}) as {
        reason?: string;
        description?: string;
      };
      return {
        id: String(data.id ?? payoutId),
        referenceId: data.reference_id ? String(data.reference_id) : null,
        amountPaise: BigInt(Math.round(Number(data.amount ?? 0))),
        currency: String(data.currency ?? "INR"),
        status: mapRazorpayXStatus(data.status),
        utr: data.utr ? String(data.utr) : null,
        mode: data.mode ? String(data.mode) : null,
        failureCode: statusDetails.reason ? String(statusDetails.reason) : null,
        failureReason: statusDetails.description ? String(statusDetails.description) : null,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if ((err as { name?: string }).name === "AbortError") {
        throw new AppError("Payout status check timed out", 504, "GATEWAY_TIMEOUT");
      }
      throw new AppError("Unable to query payout status from RazorpayX", 502, "PAYOUT_FETCH_FAILED");
    } finally {
      clearTimeout(timer);
    }
  }
}

export const defaultPayoutAdapter = new RazorpayXPayoutAdapter();
