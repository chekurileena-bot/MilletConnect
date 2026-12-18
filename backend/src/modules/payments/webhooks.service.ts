import crypto from "node:crypto";
import {
  PaymentGatewayProvider,
  Prisma,
  WebhookProcessingStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  applyAuthoritativeCapture,
  applyAuthoritativeFailure,
  applyAuthoritativePayoutCompleted,
  applyAuthoritativePayoutFailed,
  applyAuthoritativeRefundCreated,
  applyAuthoritativeRefundFailed,
  applyAuthoritativeRefundProcessed,
  applyAuthorizationOrPending,
} from "./payment-transitions";
import {
  defaultPayoutAdapter,
  type PayoutGatewayAdapter,
} from "../settlements/payout.adapter";
import {
  defaultRazorpayAdapter,
  type GatewayPaymentResult,
  type PaymentGatewayAdapter,
} from "./razorpay.adapter";

const SUPPORTED_WEBHOOK_EVENTS = new Set([
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "order.paid",
  "refund.created",
  "refund.processed",
  "refund.failed",
  "payout.initiated",
  "payout.processed",
  "payout.failed",
  "payout.reversed",
]);

interface ParsedRazorpayWebhook {
  event: string;
  created_at?: number;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        method?: string;
        error_code?: string | null;
        error_description?: string | null;
      };
    };
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        amount_paid?: number;
        currency?: string;
        status?: string;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        speed_processed?: string | null;
        receipt?: string | null;
        notes?: Record<string, string> | null;
        acquirer_data?: Record<string, string | null> | null;
      };
    };
    payout?: {
      entity?: {
        id?: string;
        reference_id?: string | null;
        amount?: number;
        currency?: string;
        status?: string;
        utr?: string | null;
        mode?: string | null;
        notes?: Record<string, string> | null;
        status_details?: {
          reason?: string | null;
          description?: string | null;
        } | null;
      };
    };
  };
}

function sha256Hex(rawBody: Buffer | string): string {
  return crypto.createHash("sha256").update(rawBody).digest("hex");
}

function extractSafeWebhookFields(parsed: ParsedRazorpayWebhook, rawBody: Buffer, headerEventId?: string) {
  const eventType = typeof parsed.event === "string" ? parsed.event.trim() : "unknown";
  const paymentEntity = parsed.payload?.payment?.entity;
  const orderEntity = parsed.payload?.order?.entity;
  const refundEntity = parsed.payload?.refund?.entity;
  const payoutEntity = parsed.payload?.payout?.entity;

  const gatewayPayoutId =
    typeof payoutEntity?.id === "string" && payoutEntity.id.trim()
      ? payoutEntity.id.trim()
      : null;
  const gatewayRefundId =
    typeof refundEntity?.id === "string" && refundEntity.id.trim()
      ? refundEntity.id.trim()
      : null;
  const gatewayPaymentId =
    typeof paymentEntity?.id === "string" && paymentEntity.id.trim()
      ? paymentEntity.id.trim()
      : typeof refundEntity?.payment_id === "string" && refundEntity.payment_id.trim()
        ? refundEntity.payment_id.trim()
        : null;
  const gatewayOrderId =
    typeof paymentEntity?.order_id === "string" && paymentEntity.order_id.trim()
      ? paymentEntity.order_id.trim()
      : typeof orderEntity?.id === "string" && orderEntity.id.trim()
        ? orderEntity.id.trim()
        : null;

  const payloadHash = sha256Hex(rawBody);
  const cleanedHeaderEventId = headerEventId?.trim();
  const gatewayEventId =
    cleanedHeaderEventId && cleanedHeaderEventId.length > 0
      ? cleanedHeaderEventId.slice(0, 120)
      : `evt_hash_${sha256Hex(
          `${eventType}|${gatewayPaymentId || ""}|${gatewayOrderId || ""}|${gatewayRefundId || ""}|${gatewayPayoutId || ""}|${payloadHash}`
        ).slice(0, 48)}`;

  const rawAmount =
    payoutEntity?.amount ??
    refundEntity?.amount ??
    paymentEntity?.amount ??
    orderEntity?.amount_paid ??
    orderEntity?.amount;
  const amountPaise =
    typeof rawAmount === "number" && Number.isFinite(rawAmount) ? Math.round(rawAmount) : null;

  const safeMetadata = {
    gatewayStatus: payoutEntity?.status ?? refundEntity?.status ?? paymentEntity?.status ?? orderEntity?.status ?? null,
    method: paymentEntity?.method ?? payoutEntity?.mode ?? null,
    speedProcessed: refundEntity?.speed_processed ?? null,
    refundReceipt: refundEntity?.receipt ?? null,
    milletconnectRefundId: refundEntity?.notes?.milletconnect_refund_id ?? null,
    payoutReferenceId: payoutEntity?.reference_id ?? null,
    payoutUtr: payoutEntity?.utr ?? null,
    milletconnectSettlementId: payoutEntity?.notes?.milletconnect_settlement_id ?? null,
    amountPaise: amountPaise !== null ? String(amountPaise) : null,
    currency:
      payoutEntity?.currency ?? refundEntity?.currency ?? paymentEntity?.currency ?? orderEntity?.currency ?? null,
    errorCode: paymentEntity?.error_code ?? payoutEntity?.status_details?.reason ?? null,
    errorDescription: (paymentEntity?.error_description ?? payoutEntity?.status_details?.description)
      ? String(paymentEntity?.error_description ?? payoutEntity?.status_details?.description).slice(0, 200)
      : null,
    razorpayCreatedAt: typeof parsed.created_at === "number" ? parsed.created_at : null,
    hadGatewayEventHeader: Boolean(cleanedHeaderEventId),
  };

  return {
    eventType,
    gatewayPaymentId,
    gatewayOrderId,
    gatewayRefundId,
    gatewayPayoutId,
    gatewayEventId,
    payloadHash,
    amountPaise: amountPaise !== null ? BigInt(amountPaise) : null,
    currency: safeMetadata.currency,
    method: safeMetadata.method,
    errorCode: safeMetadata.errorCode,
    errorDescription: safeMetadata.errorDescription,
    safeMetadata,
  };
}

function isTransientGatewayOrDbError(err: unknown): boolean {
  if (err instanceof AppError) {
    return err.statusCode === 502 || err.statusCode === 503 || err.statusCode === 504;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    // Serialization / deadlock / connection issues
    return ["P1001", "P1002", "P1008", "P2024", "P2034"].includes(err.code);
  }
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  return false;
}

async function resolvePaymentAndAttempt(
  gatewayOrderId: string | null,
  gatewayPaymentId: string | null
) {
  if (gatewayOrderId) {
    const attempt = await prisma.paymentAttempt.findUnique({
      where: { gatewayOrderId },
      include: { payment: true },
    });
    if (attempt) {
      return { payment: attempt.payment, attempt };
    }
    const payByActiveOrder = await prisma.payment.findUnique({
      where: { activeGatewayOrderId: gatewayOrderId },
    });
    if (payByActiveOrder) {
      return { payment: payByActiveOrder, attempt: null };
    }
  }

  if (gatewayPaymentId) {
    const attempt = await prisma.paymentAttempt.findUnique({
      where: { gatewayPaymentId },
      include: { payment: true },
    });
    if (attempt) {
      return { payment: attempt.payment, attempt };
    }
    const payByCaptured = await prisma.payment.findUnique({
      where: { capturedGatewayPaymentId: gatewayPaymentId },
    });
    if (payByCaptured) {
      return { payment: payByCaptured, attempt: null };
    }
  }

  return { payment: null, attempt: null };
}

/**
 * Processes an already signature-verified PaymentWebhookEvent inside a concurrency-safe claim.
 * Distinguishes transient infrastructure errors (retryable) from permanent validation errors.
 */
export async function executeWebhookEventProcessing(
  webhookEventId: string,
  gateway: PaymentGatewayAdapter = defaultRazorpayAdapter,
  actorId?: string | null,
  payoutGateway: PayoutGatewayAdapter = defaultPayoutAdapter
) {
  // Atomically claim event unless already PROCESSED / IGNORED / unverified
  const claimed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PaymentWebhookEvent" WHERE id = ${webhookEventId} FOR UPDATE`;
    const row = await tx.paymentWebhookEvent.findUnique({ where: { id: webhookEventId } });
    if (!row) {
      throw new AppError("Webhook event not found", 404, "WEBHOOK_EVENT_NOT_FOUND");
    }
    if (!row.signatureVerified) {
      throw new AppError("Cannot process unverified webhook event", 400, "UNVERIFIED_WEBHOOK");
    }
    if (
      row.processingStatus === WebhookProcessingStatus.PROCESSED ||
      row.processingStatus === WebhookProcessingStatus.IGNORED
    ) {
      return { skip: true as const, status: row.processingStatus, event: row };
    }
    if (row.processingStatus === WebhookProcessingStatus.PROCESSING) {
      return { skip: true as const, status: row.processingStatus, event: row };
    }

    const updated = await tx.paymentWebhookEvent.update({
      where: { id: row.id },
      data: {
        processingStatus: WebhookProcessingStatus.PROCESSING,
      },
    });
    return { skip: false as const, event: updated };
  });

  if (claimed.skip) {
    return {
      status: claimed.status,
      duplicateOrAlreadyHandled: true,
      webhookEventId: claimed.event.id,
      paymentId: claimed.event.paymentId,
    };
  }

  const evt = claimed.event;
  const meta = (evt.safeMetadata ?? {}) as {
    amountPaise?: string | null;
    currency?: string | null;
    method?: string | null;
    refundReceipt?: string | null;
    milletconnectRefundId?: string | null;
    payoutReferenceId?: string | null;
    payoutUtr?: string | null;
    milletconnectSettlementId?: string | null;
    errorCode?: string | null;
    errorDescription?: string | null;
  };

  try {
    if (!SUPPORTED_WEBHOOK_EVENTS.has(evt.eventType)) {
      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          processingStatus: WebhookProcessingStatus.IGNORED,
          isRetryable: false,
          processedAt: new Date(),
          lastError: `Unsupported webhook event type: ${evt.eventType}`,
        },
      });
      return {
        status: WebhookProcessingStatus.IGNORED,
        duplicateOrAlreadyHandled: false,
        webhookEventId: evt.id,
        paymentId: evt.paymentId,
      };
    }

    if (evt.eventType.startsWith("payout.")) {
      if (!evt.gatewayPayoutId) {
        throw new AppError(
          `${evt.eventType} webhook missing payout id`,
          400,
          "MALFORMED_PAYOUT_WEBHOOK_PAYLOAD"
        );
      }

      const settlement =
        (await prisma.farmerSettlement.findUnique({
          where: { payoutReference: evt.gatewayPayoutId },
        })) ??
        (meta.milletconnectSettlementId
          ? await prisma.farmerSettlement.findUnique({ where: { id: meta.milletconnectSettlementId } })
          : null) ??
        (meta.payoutReferenceId
          ? await prisma.farmerSettlement.findUnique({
              where: { settlementNumber: meta.payoutReferenceId },
            })
          : null);

      if (!settlement) {
        throw new AppError(
          `No MilletConnect settlement matched gatewayPayoutId=${evt.gatewayPayoutId}`,
          404,
          "SETTLEMENT_NOT_FOUND"
        );
      }

      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: { settlementId: settlement.id },
      });

      const eventAmountPaise = meta.amountPaise ? BigInt(meta.amountPaise) : null;
      const eventCurrency = meta.currency ?? null;

      if (evt.eventType === "payout.initiated") {
        if (eventAmountPaise !== null && eventAmountPaise !== settlement.netAmountPaise) {
          throw new AppError("payout.initiated amount mismatch", 422, "PAYOUT_VERIFICATION_MISMATCH");
        }
        if (eventCurrency && eventCurrency !== "INR") {
          throw new AppError("payout.initiated currency mismatch", 422, "PAYOUT_VERIFICATION_MISMATCH");
        }
        await prisma.paymentWebhookEvent.update({
          where: { id: evt.id },
          data: {
            settlementId: settlement.id,
            processingStatus: WebhookProcessingStatus.PROCESSED,
            isRetryable: false,
            lastError: null,
            processedAt: new Date(),
          },
        });
        return {
          status: WebhookProcessingStatus.PROCESSED,
          duplicateOrAlreadyHandled: false,
          webhookEventId: evt.id,
          settlementId: settlement.id,
        };
      }

      if (evt.eventType === "payout.processed") {
        let authoritativeAmount = eventAmountPaise ?? settlement.netAmountPaise;
        let authoritativeCurrency = eventCurrency ?? "INR";
        let authoritativeUtr = meta.payoutUtr ?? null;

        if (payoutGateway.isPayoutEnabled()) {
          const fetched = await payoutGateway.fetchPayoutStatus(evt.gatewayPayoutId);
          if (fetched.id !== evt.gatewayPayoutId) {
            throw new AppError("Gateway payout ID mismatch", 422, "PAYOUT_REFERENCE_MISMATCH");
          }
          if (fetched.status !== "processed") {
            throw new AppError(
              `Authoritative payout ${evt.gatewayPayoutId} is '${fetched.status}' instead of 'processed'`,
              422,
              "AUTHORITATIVE_PAYOUT_NOT_PROCESSED"
            );
          }
          authoritativeAmount = fetched.amountPaise;
          authoritativeCurrency = fetched.currency;
          authoritativeUtr = fetched.utr ?? authoritativeUtr;
        } else if (eventAmountPaise === null || !eventCurrency) {
          throw new AppError(
            "payout.processed webhook missing amount or currency",
            400,
            "MALFORMED_PAYOUT_WEBHOOK_PAYLOAD"
          );
        }

        const completed = await applyAuthoritativePayoutCompleted({
          settlementId: settlement.id,
          payoutReference: evt.gatewayPayoutId,
          amountPaise: authoritativeAmount,
          currency: authoritativeCurrency,
          utrNumber: authoritativeUtr,
          webhookEventId: evt.id,
          actorId: actorId ?? null,
          sourceLabel: "WEBHOOK",
        });

        await prisma.paymentWebhookEvent.update({
          where: { id: evt.id },
          data: {
            settlementId: settlement.id,
            processingStatus: WebhookProcessingStatus.PROCESSED,
            isRetryable: false,
            lastError: null,
            processedAt: new Date(),
          },
        });

        return {
          status: WebhookProcessingStatus.PROCESSED,
          duplicateOrAlreadyHandled: completed.alreadyCompleted,
          webhookEventId: evt.id,
          settlementId: settlement.id,
        };
      }

      // payout.failed or payout.reversed
      const failed = await applyAuthoritativePayoutFailed({
        settlementId: settlement.id,
        payoutReference: evt.gatewayPayoutId,
        amountPaise: eventAmountPaise,
        currency: eventCurrency,
        failureCode: meta.errorCode ?? (evt.eventType === "payout.reversed" ? "PAYOUT_REVERSED" : "PAYOUT_FAILED"),
        failureReason:
          meta.errorDescription ?? `RazorpayX reported ${evt.eventType} (${evt.gatewayPayoutId})`,
        isReversed: evt.eventType === "payout.reversed",
        errorCategory: "GATEWAY_FAILED",
        webhookEventId: evt.id,
        actorId: actorId ?? null,
        sourceLabel: "WEBHOOK",
      });

      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          settlementId: settlement.id,
          processingStatus: WebhookProcessingStatus.PROCESSED,
          isRetryable: false,
          lastError: null,
          processedAt: new Date(),
        },
      });

      return {
        status: WebhookProcessingStatus.PROCESSED,
        duplicateOrAlreadyHandled: failed.ignoredOutOfOrder,
        webhookEventId: evt.id,
        settlementId: settlement.id,
      };
    }

    if (evt.eventType.startsWith("refund.")) {
      if (!evt.gatewayRefundId || !evt.gatewayPaymentId) {
        throw new AppError(
          `${evt.eventType} webhook missing refund id or payment_id`,
          400,
          "MALFORMED_REFUND_WEBHOOK_PAYLOAD"
        );
      }

      const refund =
        (await prisma.refund.findUnique({
          where: { gatewayRefundId: evt.gatewayRefundId },
        })) ??
        (meta.milletconnectRefundId
          ? await prisma.refund.findUnique({ where: { id: meta.milletconnectRefundId } })
          : null) ??
        (meta.refundReceipt
          ? await prisma.refund.findUnique({ where: { refundNumber: meta.refundReceipt } })
          : null);

      if (!refund) {
        throw new AppError(
          `No MilletConnect refund matched gatewayRefundId=${evt.gatewayRefundId}`,
          404,
          "REFUND_NOT_FOUND"
        );
      }

      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          paymentId: refund.paymentId,
          refundId: refund.id,
        },
      });

      const eventAmountPaise = meta.amountPaise ? BigInt(meta.amountPaise) : null;
      const eventCurrency = meta.currency ?? null;

      if (evt.eventType === "refund.created") {
        if (eventAmountPaise === null || !eventCurrency) {
          throw new AppError("refund.created webhook missing amount or currency", 400, "MALFORMED_REFUND_WEBHOOK_PAYLOAD");
        }
        await applyAuthoritativeRefundCreated({
          refundId: refund.id,
          gatewayRefundId: evt.gatewayRefundId,
          gatewayPaymentId: evt.gatewayPaymentId,
          amountPaise: eventAmountPaise,
          currency: eventCurrency,
          webhookEventId: evt.id,
          actorId: actorId ?? null,
        });

        await prisma.paymentWebhookEvent.update({
          where: { id: evt.id },
          data: {
            paymentId: refund.paymentId,
            refundId: refund.id,
            processingStatus: WebhookProcessingStatus.PROCESSED,
            isRetryable: false,
            lastError: null,
            processedAt: new Date(),
          },
        });

        return {
          status: WebhookProcessingStatus.PROCESSED,
          duplicateOrAlreadyHandled: false,
          webhookEventId: evt.id,
          paymentId: refund.paymentId,
          refundId: refund.id,
        };
      }

      if (evt.eventType === "refund.processed") {
        const authoritative = await gateway.fetchGatewayRefund(
          evt.gatewayPaymentId,
          evt.gatewayRefundId
        );
        if (authoritative.id !== evt.gatewayRefundId) {
          throw new AppError("Gateway refund ID mismatch", 422, "GATEWAY_REFUND_MISMATCH");
        }
        if (authoritative.paymentId !== evt.gatewayPaymentId) {
          throw new AppError("Gateway payment ID mismatch on refund webhook", 422, "REFUND_PAYMENT_MISMATCH");
        }
        if (authoritative.status !== "processed") {
          throw new AppError(
            `Authoritative Razorpay refund ${evt.gatewayRefundId} is in '${authoritative.status}' rather than 'processed'`,
            422,
            "AUTHORITATIVE_REFUND_NOT_PROCESSED"
          );
        }

        const result = await applyAuthoritativeRefundProcessed({
          refundId: refund.id,
          gatewayRefundId: authoritative.id,
          gatewayPaymentId: authoritative.paymentId,
          amountPaise: authoritative.amountPaise,
          currency: authoritative.currency,
          acquirerRrn: authoritative.acquirerRrn,
          webhookEventId: evt.id,
          actorId: actorId ?? null,
          sourceLabel: "WEBHOOK",
        });

        await prisma.paymentWebhookEvent.update({
          where: { id: evt.id },
          data: {
            paymentId: refund.paymentId,
            refundId: refund.id,
            processingStatus: WebhookProcessingStatus.PROCESSED,
            isRetryable: false,
            lastError: null,
            processedAt: new Date(),
          },
        });

        return {
          status: WebhookProcessingStatus.PROCESSED,
          duplicateOrAlreadyHandled: result.alreadyProcessed,
          webhookEventId: evt.id,
          paymentId: refund.paymentId,
          refundId: refund.id,
        };
      }

      // refund.failed
      const result = await applyAuthoritativeRefundFailed({
        refundId: refund.id,
        gatewayRefundId: evt.gatewayRefundId,
        gatewayPaymentId: evt.gatewayPaymentId,
        amountPaise: eventAmountPaise,
        currency: eventCurrency,
        failureCode: meta.errorCode ?? "GATEWAY_REFUND_FAILED",
        failureReason: meta.errorDescription ?? `Razorpay reported refund.failed webhook (${evt.gatewayRefundId})`,
        errorCategory: "GATEWAY_FAILED",
        webhookEventId: evt.id,
        actorId: actorId ?? null,
        sourceLabel: "WEBHOOK",
      });

      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          paymentId: refund.paymentId,
          refundId: refund.id,
          processingStatus: WebhookProcessingStatus.PROCESSED,
          isRetryable: false,
          lastError: null,
          processedAt: new Date(),
        },
      });

      return {
        status: WebhookProcessingStatus.PROCESSED,
        duplicateOrAlreadyHandled: result.ignoredOutOfOrder,
        webhookEventId: evt.id,
        paymentId: refund.paymentId,
        refundId: refund.id,
      };
    }

    const { payment, attempt } = await resolvePaymentAndAttempt(
      evt.gatewayOrderId,
      evt.gatewayPaymentId
    );

    if (!payment) {
      throw new AppError(
        `No MilletConnect payment record matched gatewayOrderId=${evt.gatewayOrderId ?? "none"} gatewayPaymentId=${evt.gatewayPaymentId ?? "none"}`,
        404,
        "PAYMENT_NOT_FOUND"
      );
    }

    // Link event to resolved Payment immediately for auditability
    if (evt.paymentId !== payment.id) {
      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: { paymentId: payment.id },
      });
    }

    if (evt.eventType === "payment.captured" || evt.eventType === "order.paid") {
      let resolvedPaymentId = evt.gatewayPaymentId;
      let authoritative: GatewayPaymentResult | null = null;

      if (resolvedPaymentId) {
        authoritative = await gateway.fetchGatewayPayment(resolvedPaymentId);
      } else if (evt.eventType === "order.paid" && evt.gatewayOrderId) {
        const orderPayments = await gateway.fetchGatewayOrderPayments(evt.gatewayOrderId);
        authoritative =
          orderPayments.find((p) => p.status === "captured") ?? orderPayments[0] ?? null;
        if (authoritative) {
          resolvedPaymentId = authoritative.id;
        }
      }

      if (!authoritative || !resolvedPaymentId) {
        throw new AppError(
          "Authoritative Razorpay payment details unavailable for capture event",
          422,
          "GATEWAY_PAYMENT_MISSING"
        );
      }

      if (authoritative.status !== "captured") {
        throw new AppError(
          `Gateway payment ${resolvedPaymentId} is in '${authoritative.status}' state rather than 'captured'`,
          422,
          "AUTHORITATIVE_NOT_CAPTURED"
        );
      }

      const expectedGatewayOrderId = attempt?.gatewayOrderId ?? evt.gatewayOrderId;
      if (!expectedGatewayOrderId || authoritative.orderId !== expectedGatewayOrderId) {
        throw new AppError(
          `Gateway order ID mismatch (event/attempt=${expectedGatewayOrderId}, fetched=${authoritative.orderId})`,
          422,
          "GATEWAY_ORDER_MISMATCH"
        );
      }

      if (evt.gatewayPaymentId && authoritative.id !== evt.gatewayPaymentId) {
        throw new AppError("Gateway payment ID mismatch", 422, "GATEWAY_PAYMENT_MISMATCH");
      }

      const result = await applyAuthoritativeCapture({
        paymentId: payment.id,
        attemptId: attempt?.id ?? null,
        gatewayOrderId: expectedGatewayOrderId,
        gatewayPaymentId: authoritative.id,
        amountPaise: authoritative.amountPaise,
        currency: authoritative.currency,
        paymentMethod: authoritative.method,
        webhookEventId: evt.id,
        actorId: actorId ?? null,
        sourceLabel: "WEBHOOK",
      });

      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          paymentId: payment.id,
          gatewayPaymentId: authoritative.id,
          processingStatus: WebhookProcessingStatus.PROCESSED,
          isRetryable: false,
          lastError: null,
          processedAt: new Date(),
        },
      });

      return {
        status: WebhookProcessingStatus.PROCESSED,
        duplicateOrAlreadyHandled: result.alreadyCaptured,
        webhookEventId: evt.id,
        paymentId: payment.id,
      };
    }

    if (evt.eventType === "payment.authorized") {
      if (!evt.gatewayOrderId || !evt.gatewayPaymentId) {
        throw new AppError(
          "payment.authorized webhook missing order_id or payment id",
          400,
          "MALFORMED_WEBHOOK_PAYLOAD"
        );
      }

      await applyAuthorizationOrPending({
        paymentId: payment.id,
        attemptId: attempt?.id ?? null,
        gatewayOrderId: evt.gatewayOrderId,
        gatewayPaymentId: evt.gatewayPaymentId,
        paymentMethod: meta.method ?? null,
        markAuthorized: true,
        webhookEventId: evt.id,
        actorId: actorId ?? null,
        sourceLabel: "WEBHOOK",
        remarks: `Razorpay payment.authorized webhook received (${evt.gatewayEventId})`,
      });

      await prisma.paymentWebhookEvent.update({
        where: { id: evt.id },
        data: {
          paymentId: payment.id,
          processingStatus: WebhookProcessingStatus.PROCESSED,
          isRetryable: false,
          lastError: null,
          processedAt: new Date(),
        },
      });

      return {
        status: WebhookProcessingStatus.PROCESSED,
        duplicateOrAlreadyHandled: false,
        webhookEventId: evt.id,
        paymentId: payment.id,
      };
    }

    // payment.failed
    if (!evt.gatewayOrderId) {
      throw new AppError("payment.failed webhook missing order_id", 400, "MALFORMED_WEBHOOK_PAYLOAD");
    }

    await applyAuthoritativeFailure({
      paymentId: payment.id,
      attemptId: attempt?.id ?? null,
      gatewayOrderId: evt.gatewayOrderId,
      gatewayPaymentId: evt.gatewayPaymentId,
      failureCode: meta.errorCode ?? null,
      failureReason: meta.errorDescription ?? "Razorpay reported payment.failed webhook",
      webhookEventId: evt.id,
      actorId: actorId ?? null,
      sourceLabel: "WEBHOOK",
    });

    await prisma.paymentWebhookEvent.update({
      where: { id: evt.id },
      data: {
        paymentId: payment.id,
        processingStatus: WebhookProcessingStatus.PROCESSED,
        isRetryable: false,
        lastError: null,
        processedAt: new Date(),
      },
    });

    return {
      status: WebhookProcessingStatus.PROCESSED,
      duplicateOrAlreadyHandled: false,
      webhookEventId: evt.id,
      paymentId: payment.id,
    };
  } catch (err) {
    const retryable = isTransientGatewayOrDbError(err);
    const errMessage = err instanceof Error ? err.message.slice(0, 480) : "Unknown webhook error";

    await prisma.paymentWebhookEvent.update({
      where: { id: evt.id },
      data: {
        processingStatus: WebhookProcessingStatus.FAILED,
        isRetryable: retryable,
        retryCount: { increment: 1 },
        lastError: errMessage,
        processedAt: retryable ? null : new Date(),
      },
    });

    await prisma.auditLog
      .create({
        data: {
          actorId: actorId ?? null,
          action: retryable ? "WEBHOOK_PROCESSING_TRANSIENT_FAILURE" : "WEBHOOK_PROCESSING_FAILED",
          resource: "PaymentWebhookEvent",
          resourceId: evt.id,
          metadata: {
            eventType: evt.eventType,
            gatewayEventId: evt.gatewayEventId,
            retryable,
            error: errMessage,
          },
        },
      })
      .catch(() => {});

    return {
      status: WebhookProcessingStatus.FAILED,
      isRetryable: retryable,
      error: errMessage,
      webhookEventId: evt.id,
      paymentId: evt.paymentId,
    };
  }
}

/**
 * Verifies exact raw-body Razorpay HMAC signature, stores persistent idempotent event record,
 * and safely reconciles payment state.
 */
export async function ingestRazorpayWebhook(
  rawBody: Buffer,
  headers: {
    signature?: string;
    eventId?: string;
  },
  gateway: PaymentGatewayAdapter = defaultRazorpayAdapter
) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    throw new AppError("Webhook raw payload is required", 400, "EMPTY_WEBHOOK_BODY");
  }

  if (!gateway.isWebhookSecretConfigured()) {
    throw new AppError(
      "Razorpay webhook secret is not configured on the server.",
      503,
      "WEBHOOK_SECRET_NOT_CONFIGURED"
    );
  }

  const signature = headers.signature?.trim() ?? "";
  if (!signature) {
    await prisma.auditLog
      .create({
        data: {
          actorId: null,
          action: "WEBHOOK_SIGNATURE_MISSING",
          resource: "PaymentWebhookEvent",
          metadata: { payloadHash: sha256Hex(rawBody) },
        },
      })
      .catch(() => {});
    throw new AppError("Missing Razorpay webhook signature", 401, "MISSING_WEBHOOK_SIGNATURE");
  }

  const isSigValid = gateway.verifyWebhookSignature(rawBody, signature);
  if (!isSigValid) {
    await prisma.auditLog
      .create({
        data: {
          actorId: null,
          action: "WEBHOOK_SIGNATURE_INVALID",
          resource: "PaymentWebhookEvent",
          metadata: {
            payloadHash: sha256Hex(rawBody),
            headerEventId: headers.eventId?.trim() || null,
          },
        },
      })
      .catch(() => {});
    throw new AppError("Invalid Razorpay webhook signature", 401, "INVALID_WEBHOOK_SIGNATURE");
  }

  let parsed: ParsedRazorpayWebhook;
  try {
    parsed = JSON.parse(rawBody.toString("utf8")) as ParsedRazorpayWebhook;
  } catch {
    throw new AppError("Invalid JSON webhook payload", 400, "MALFORMED_WEBHOOK_JSON");
  }

  const fields = extractSafeWebhookFields(parsed, rawBody, headers.eventId);

  let eventRowId: string;
  let duplicate = false;

  try {
    const created = await prisma.paymentWebhookEvent.create({
      data: {
        gatewayProvider: PaymentGatewayProvider.RAZORPAY,
        gatewayEventId: fields.gatewayEventId,
        eventType: fields.eventType,
        gatewayPaymentId: fields.gatewayPaymentId,
        gatewayOrderId: fields.gatewayOrderId,
        gatewayRefundId: fields.gatewayRefundId,
        gatewayPayoutId: fields.gatewayPayoutId,
        payloadHash: fields.payloadHash,
        signatureVerified: true,
        processingStatus: WebhookProcessingStatus.VERIFIED,
        safeMetadata: fields.safeMetadata as Prisma.InputJsonValue,
      },
    });
    eventRowId = created.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.paymentWebhookEvent.findUniqueOrThrow({
        where: {
          gatewayProvider_gatewayEventId: {
            gatewayProvider: PaymentGatewayProvider.RAZORPAY,
            gatewayEventId: fields.gatewayEventId,
          },
        },
      });

      if (
        existing.processingStatus === WebhookProcessingStatus.PROCESSED ||
        existing.processingStatus === WebhookProcessingStatus.IGNORED ||
        existing.processingStatus === WebhookProcessingStatus.PROCESSING
      ) {
        return {
          status: existing.processingStatus,
          duplicate: true,
          webhookEventId: existing.id,
          eventType: existing.eventType,
          gatewayEventId: existing.gatewayEventId,
          paymentId: existing.paymentId,
        };
      }

      if (existing.processingStatus === WebhookProcessingStatus.FAILED && !existing.isRetryable) {
        return {
          status: existing.processingStatus,
          duplicate: true,
          webhookEventId: existing.id,
          eventType: existing.eventType,
          gatewayEventId: existing.gatewayEventId,
          paymentId: existing.paymentId,
          isRetryable: false,
        };
      }

      duplicate = true;
      eventRowId = existing.id;
    } else {
      throw err;
    }
  }

  const outcome = await executeWebhookEventProcessing(eventRowId, gateway, null);
  return {
    ...outcome,
    duplicate,
    eventType: fields.eventType,
    gatewayEventId: fields.gatewayEventId,
  };
}
