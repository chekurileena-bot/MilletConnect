import {
  PaymentStatus,
  WebhookProcessingStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  applyAuthoritativeCapture,
  applyAuthoritativeFailure,
  applyAuthorizationOrPending,
  paymentInclude,
} from "./payment-transitions";
import {
  defaultRazorpayAdapter,
  type GatewayPaymentResult,
  type PaymentGatewayAdapter,
} from "./razorpay.adapter";
import { executeWebhookEventProcessing } from "./webhooks.service";

export interface ReconcileBatchOptions {
  batchSize?: number;
  adminUserId?: string | null;
  gateway?: PaymentGatewayAdapter;
}

export interface RetryWebhooksOptions {
  batchSize?: number;
  maxRetries?: number;
  adminUserId?: string | null;
  gateway?: PaymentGatewayAdapter;
}

/**
 * Reconciles a bounded batch of PENDING or AUTHORIZED payments against authoritative
 * Razorpay order/payment records. Uses PostgreSQL SKIP LOCKED to avoid concurrent overlap.
 */
export async function reconcilePendingPayments(options: ReconcileBatchOptions = {}) {
  const gateway = options.gateway ?? defaultRazorpayAdapter;
  const batchSize = Math.min(50, Math.max(1, Number(options.batchSize ?? 20)));

  if (!gateway.isConfigured()) {
    throw new AppError(
      "Razorpay test credentials are not configured on the server; reconciliation cannot query gateway.",
      503,
      "PAYMENT_GATEWAY_NOT_CONFIGURED"
    );
  }

  const candidates = await prisma.payment.findMany({
    where: {
      paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.AUTHORIZED] },
    },
    select: { id: true },
    orderBy: [{ lastReconciledAt: "asc" }, { createdAt: "asc" }],
    take: batchSize,
  });

  const summary = {
    scanned: candidates.length,
    captured: 0,
    authorized: 0,
    failed: 0,
    stillPending: 0,
    skippedLocked: 0,
    errors: 0,
    results: [] as Array<{
      paymentId: string;
      paymentNumber?: string;
      outcome: string;
      detail?: string;
    }>,
  };

  for (const candidate of candidates) {
    try {
      // Lock row using SKIP LOCKED inside a short claim check so parallel jobs never race
      const lockedPayment = await prisma.$transaction(async (tx) => {
        const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Payment"
          WHERE id = ${candidate.id}
            AND "paymentStatus" IN ('PENDING', 'AUTHORIZED')
          FOR UPDATE SKIP LOCKED
        `;
        if (lockedRows.length === 0) {
          return null;
        }

        const p = await tx.payment.findUnique({
          where: { id: candidate.id },
          include: paymentInclude,
        });
        if (!p) return null;

        await tx.payment.update({
          where: { id: p.id },
          data: {
            reconciliationAttempts: { increment: 1 },
            lastReconciledAt: new Date(),
          },
        });
        return p;
      });

      if (!lockedPayment) {
        summary.skippedLocked += 1;
        summary.results.push({ paymentId: candidate.id, outcome: "SKIPPED_LOCKED" });
        continue;
      }

      const targetAttempt =
        lockedPayment.attempts.find(
          (a) => a.gatewayOrderId === lockedPayment.activeGatewayOrderId
        ) ??
        lockedPayment.attempts.find((a) => !a.gatewayOrderId.startsWith("pending_")) ??
        null;

      if (!targetAttempt || targetAttempt.gatewayOrderId.startsWith("pending_")) {
        await prisma.payment.update({
          where: { id: lockedPayment.id },
          data: {
            lastReconciliationResult: "NO_GATEWAY_ORDER",
            lastReconciliationError: "No active Razorpay order reference found on attempts",
          },
        });
        summary.stillPending += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "NO_GATEWAY_ORDER",
        });
        continue;
      }

      let authoritative: GatewayPaymentResult | null = null;
      try {
        if (targetAttempt.gatewayPaymentId) {
          authoritative = await gateway.fetchGatewayPayment(targetAttempt.gatewayPaymentId);
        } else {
          const orderPayments = await gateway.fetchGatewayOrderPayments(
            targetAttempt.gatewayOrderId
          );
          authoritative =
            orderPayments.find((gp) => gp.status === "captured") ??
            orderPayments.find((gp) => gp.status === "authorized") ??
            orderPayments.find((gp) => gp.status === "failed") ??
            null;
        }
      } catch (gwErr) {
        const msg =
          gwErr instanceof Error ? gwErr.message.slice(0, 300) : "Gateway unreachable";
        await prisma.payment.update({
          where: { id: lockedPayment.id },
          data: {
            lastReconciliationResult: "GATEWAY_UNAVAILABLE",
            lastReconciliationError: msg,
          },
        });
        summary.errors += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "GATEWAY_UNAVAILABLE",
          detail: msg,
        });
        continue;
      }

      if (!authoritative) {
        await prisma.payment.update({
          where: { id: lockedPayment.id },
          data: {
            lastReconciliationResult: "STILL_PENDING",
            lastReconciliationError: null,
          },
        });
        summary.stillPending += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "STILL_PENDING",
        });
        continue;
      }

      if (
        authoritative.orderId !== targetAttempt.gatewayOrderId ||
        authoritative.currency !== "INR" ||
        authoritative.amountPaise !== lockedPayment.expectedAmountPaise
      ) {
        const mismatchMsg = `Mismatch on fetched payment: order=${authoritative.orderId}, amount=${authoritative.amountPaise.toString()} ${authoritative.currency}`;
        await prisma.payment.update({
          where: { id: lockedPayment.id },
          data: {
            lastReconciliationResult: "MISMATCH",
            lastReconciliationError: mismatchMsg,
          },
        });
        summary.errors += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "MISMATCH",
          detail: mismatchMsg,
        });
        continue;
      }

      if (authoritative.status === "captured") {
        await applyAuthoritativeCapture({
          paymentId: lockedPayment.id,
          attemptId: targetAttempt.id,
          gatewayOrderId: targetAttempt.gatewayOrderId,
          gatewayPaymentId: authoritative.id,
          amountPaise: authoritative.amountPaise,
          currency: authoritative.currency,
          paymentMethod: authoritative.method,
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
        });
        summary.captured += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "CAPTURED",
        });
      } else if (authoritative.status === "authorized") {
        await applyAuthorizationOrPending({
          paymentId: lockedPayment.id,
          attemptId: targetAttempt.id,
          gatewayOrderId: targetAttempt.gatewayOrderId,
          gatewayPaymentId: authoritative.id,
          paymentMethod: authoritative.method,
          markAuthorized: true,
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
          remarks: "Reconciliation confirmed authorized payment awaiting capture",
        });
        summary.authorized += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "AUTHORIZED_AWAITING_CAPTURE",
        });
      } else if (authoritative.status === "failed") {
        await applyAuthoritativeFailure({
          paymentId: lockedPayment.id,
          attemptId: targetAttempt.id,
          gatewayOrderId: targetAttempt.gatewayOrderId,
          gatewayPaymentId: authoritative.id,
          failureCode: authoritative.errorCode,
          failureReason: authoritative.errorDescription || "Gateway payment failed",
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
        });
        summary.failed += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "FAILED",
        });
      } else {
        await prisma.payment.update({
          where: { id: lockedPayment.id },
          data: {
            lastReconciliationResult: "STILL_PENDING",
            lastReconciliationError: null,
          },
        });
        summary.stillPending += 1;
        summary.results.push({
          paymentId: lockedPayment.id,
          paymentNumber: lockedPayment.paymentNumber,
          outcome: "STILL_PENDING",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 300) : "Reconciliation error";
      summary.errors += 1;
      summary.results.push({
        paymentId: candidate.id,
        outcome: "ERROR",
        detail: msg,
      });
    }
  }

  if (options.adminUserId) {
    await prisma.auditLog.create({
      data: {
        actorId: options.adminUserId,
        action: "PAYMENT_RECONCILIATION_BATCH_RUN",
        resource: "Payment",
        metadata: {
          scanned: summary.scanned,
          captured: summary.captured,
          authorized: summary.authorized,
          failed: summary.failed,
          stillPending: summary.stillPending,
          skippedLocked: summary.skippedLocked,
          errors: summary.errors,
        },
      },
    });
  }

  return summary;
}

/**
 * Retries bounded batch of signature-verified, retryable FAILED webhook events.
 * Strictly ignores unverified events and stops permanently once retry limit is reached.
 */
export async function retryFailedWebhookEvents(options: RetryWebhooksOptions = {}) {
  const gateway = options.gateway ?? defaultRazorpayAdapter;
  const batchSize = Math.min(50, Math.max(1, Number(options.batchSize ?? 20)));
  const maxRetries = Math.min(10, Math.max(1, Number(options.maxRetries ?? 5)));

  const retryCandidates = await prisma.paymentWebhookEvent.findMany({
    where: {
      signatureVerified: true,
      processingStatus: WebhookProcessingStatus.FAILED,
      isRetryable: true,
      retryCount: { lt: maxRetries },
    },
    orderBy: { receivedAt: "asc" },
    take: batchSize,
  });

  const summary = {
    scanned: retryCandidates.length,
    recovered: 0,
    stillFailed: 0,
    permanentlyStopped: 0,
    skipped: 0,
  };

  for (const evt of retryCandidates) {
    const outcome = await executeWebhookEventProcessing(
      evt.id,
      gateway,
      options.adminUserId ?? null
    );

    if (outcome.status === WebhookProcessingStatus.PROCESSED || outcome.status === WebhookProcessingStatus.IGNORED) {
      summary.recovered += 1;
    } else if (outcome.duplicateOrAlreadyHandled) {
      summary.skipped += 1;
    } else {
      const refreshed = await prisma.paymentWebhookEvent.findUnique({ where: { id: evt.id } });
      if (refreshed && refreshed.retryCount >= maxRetries && refreshed.isRetryable) {
        await prisma.paymentWebhookEvent.update({
          where: { id: evt.id },
          data: {
            isRetryable: false,
            processedAt: new Date(),
            lastError: `Retry limit (${maxRetries}) reached: ${refreshed.lastError || ""}`.slice(0, 480),
          },
        });
        summary.permanentlyStopped += 1;
      } else {
        summary.stillFailed += 1;
      }
    }
  }

  if (options.adminUserId) {
    await prisma.auditLog.create({
      data: {
        actorId: options.adminUserId,
        action: "WEBHOOK_RETRY_BATCH_RUN",
        resource: "PaymentWebhookEvent",
        metadata: summary,
      },
    });
  }

  return summary;
}

/**
 * Returns sanitized Admin-only reconciliation queue & webhook recovery visibility.
 */
export async function getReconciliationOverview(limit = 25) {
  const safeLimit = Math.min(50, Math.max(1, limit));

  const [
    payments,
    webhookEvents,
    pendingCount,
    authorizedCount,
    capturedCount,
    failedRetryableCount,
    failedPermanentCount,
  ] = await Promise.all([
    prisma.payment.findMany({
      where: {
        OR: [
          { paymentStatus: { in: [PaymentStatus.PENDING, PaymentStatus.AUTHORIZED, PaymentStatus.FAILED] } },
          { lastReconciledAt: { not: null } },
        ],
      },
      include: {
        purchaseOrder: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            buyerProfile: { select: { organizationName: true } },
          },
        },
        _count: { select: { attempts: true, webhookEvents: true } },
      },
      orderBy: [{ updatedAt: "desc" }],
      take: safeLimit,
    }),
    prisma.paymentWebhookEvent.findMany({
      include: {
        payment: {
          select: {
            id: true,
            paymentNumber: true,
            paymentStatus: true,
            purchaseOrder: { select: { orderNumber: true } },
          },
        },
      },
      orderBy: { receivedAt: "desc" },
      take: safeLimit,
    }),
    prisma.payment.count({ where: { paymentStatus: PaymentStatus.PENDING } }),
    prisma.payment.count({ where: { paymentStatus: PaymentStatus.AUTHORIZED } }),
    prisma.payment.count({ where: { paymentStatus: PaymentStatus.CAPTURED } }),
    prisma.paymentWebhookEvent.count({
      where: { processingStatus: WebhookProcessingStatus.FAILED, isRetryable: true, signatureVerified: true },
    }),
    prisma.paymentWebhookEvent.count({
      where: { processingStatus: WebhookProcessingStatus.FAILED, isRetryable: false },
    }),
  ]);

  return {
    metrics: {
      pendingCount,
      authorizedCount,
      capturedCount,
      failedRetryableWebhooks: failedRetryableCount,
      failedPermanentWebhooks: failedPermanentCount,
    },
    payments: payments.map((p) => ({
      id: p.id,
      paymentNumber: p.paymentNumber,
      orderId: p.purchaseOrder.id,
      orderNumber: p.purchaseOrder.orderNumber,
      orderStatus: p.purchaseOrder.status,
      buyerOrganizationName: p.purchaseOrder.buyerProfile.organizationName,
      expectedAmountPaise: p.expectedAmountPaise.toString(),
      capturedAmountPaise: p.capturedAmountPaise.toString(),
      currency: p.currency,
      paymentStatus: p.paymentStatus,
      lastReconciledAt: p.lastReconciledAt,
      lastReconciliationResult: p.lastReconciliationResult,
      reconciliationAttempts: p.reconciliationAttempts,
      lastReconciliationError: p.lastReconciliationError,
      attemptCount: p._count.attempts,
      webhookEventCount: p._count.webhookEvents,
      updatedAt: p.updatedAt,
    })),
    webhookEvents: webhookEvents.map((e) => ({
      id: e.id,
      gatewayProvider: e.gatewayProvider,
      gatewayEventId: e.gatewayEventId,
      eventType: e.eventType,
      gatewayOrderId: e.gatewayOrderId,
      gatewayPaymentId: e.gatewayPaymentId,
      signatureVerified: e.signatureVerified,
      processingStatus: e.processingStatus,
      isRetryable: e.isRetryable,
      retryCount: e.retryCount,
      lastError: e.lastError,
      paymentNumber: e.payment?.paymentNumber ?? null,
      orderNumber: e.payment?.purchaseOrder.orderNumber ?? null,
      receivedAt: e.receivedAt,
      processedAt: e.processedAt,
    })),
  };
}
