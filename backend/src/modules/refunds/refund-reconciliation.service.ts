import { RefundStatus, UserRole } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  applyAuthoritativeRefundFailed,
  applyAuthoritativeRefundProcessed,
  refundInclude,
} from "../payments/payment-transitions";
import {
  defaultRazorpayAdapter,
  type GatewayRefundResult,
  type PaymentGatewayAdapter,
} from "../payments/razorpay.adapter";
import { sanitizeRefundForRole } from "./refunds.service";

export interface ReconcileRefundsOptions {
  batchSize?: number;
  refundId?: string;
  adminUserId?: string | null;
  gateway?: PaymentGatewayAdapter;
}

/**
 * Reconciles uncertain/PROCESSING Razorpay refunds using PostgreSQL SKIP LOCKED concurrency control.
 * If a refund creation request timed out before returning gatewayRefundId, inspects payment refunds
 * matching the persisted refund receipt/notes before marking missing refunds safe for idempotent retry.
 */
export async function reconcilePendingRefunds(options: ReconcileRefundsOptions = {}) {
  const gateway = options.gateway ?? defaultRazorpayAdapter;
  const batchSize = Math.min(50, Math.max(1, Number(options.batchSize ?? 20)));

  if (!gateway.isConfigured()) {
    throw new AppError(
      "Razorpay test credentials are not configured on the server; refund reconciliation cannot query gateway.",
      503,
      "PAYMENT_GATEWAY_NOT_CONFIGURED"
    );
  }

  const candidates = options.refundId
    ? await prisma.refund.findMany({
        where: { id: options.refundId },
        select: { id: true },
        take: 1,
      })
    : await prisma.refund.findMany({
        where: {
          refundStatus: RefundStatus.PROCESSING,
        },
        select: { id: true },
        orderBy: [{ lastReconciledAt: "asc" }, { submittedAt: "asc" }, { requestedAt: "asc" }],
        take: batchSize,
      });

  if (options.refundId && candidates.length === 0) {
    throw new AppError("Refund request not found", 404, "REFUND_NOT_FOUND");
  }

  const summary = {
    scanned: candidates.length,
    processed: 0,
    failed: 0,
    stillProcessing: 0,
    needsReview: 0,
    skippedLocked: 0,
    errors: 0,
    results: [] as Array<{
      refundId: string;
      refundNumber?: string;
      outcome: string;
      detail?: string;
    }>,
  };

  for (const candidate of candidates) {
    try {
      const lockedRefund = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Refund"
          WHERE id = ${candidate.id}
            AND "refundStatus" = 'PROCESSING'
          FOR UPDATE SKIP LOCKED
        `;
        if (rows.length === 0) {
          return null;
        }

        const r = await tx.refund.findUnique({
          where: { id: candidate.id },
          include: refundInclude,
        });
        if (!r) return null;

        await tx.refund.update({
          where: { id: r.id },
          data: {
            reconciliationAttempts: { increment: 1 },
            lastReconciledAt: new Date(),
          },
        });
        return r;
      });

      if (!lockedRefund) {
        // Distinguish explicit already-terminal single refund vs locked concurrent scan
        if (options.refundId) {
          const current = await prisma.refund.findUniqueOrThrow({
            where: { id: options.refundId },
            include: refundInclude,
          });
          if (current.refundStatus !== RefundStatus.PROCESSING) {
            summary.results.push({
              refundId: current.id,
              refundNumber: current.refundNumber,
              outcome: `ALREADY_${current.refundStatus}`,
              detail: "Refund is not in PROCESSING state.",
            });
            continue;
          }
        }
        summary.skippedLocked += 1;
        summary.results.push({ refundId: candidate.id, outcome: "SKIPPED_LOCKED" });
        continue;
      }

      const gatewayPaymentId = lockedRefund.payment.capturedGatewayPaymentId;
      if (!gatewayPaymentId) {
        await prisma.refund.update({
          where: { id: lockedRefund.id },
          data: {
            lastReconciliationResult: "NEEDS_REVIEW",
            lastReconciliationError: "Missing capturedGatewayPaymentId on parent Payment",
          },
        });
        summary.needsReview += 1;
        summary.results.push({
          refundId: lockedRefund.id,
          refundNumber: lockedRefund.refundNumber,
          outcome: "NEEDS_REVIEW",
        });
        continue;
      }

      let authoritative: GatewayRefundResult | null = null;

      if (lockedRefund.gatewayRefundId) {
        authoritative = await gateway.fetchGatewayRefund(
          gatewayPaymentId,
          lockedRefund.gatewayRefundId
        );
      } else {
        // Uncertain create timeout recovery: scan payment refunds by receipt/milletconnect_refund_id
        const paymentRefunds = await gateway.fetchGatewayPaymentRefunds(gatewayPaymentId);
        authoritative =
          paymentRefunds.find(
            (r) =>
              r.notes?.milletconnect_refund_id === lockedRefund.id ||
              r.receipt === lockedRefund.refundNumber
          ) ?? null;

        if (!authoritative) {
          await applyAuthoritativeRefundFailed({
            refundId: lockedRefund.id,
            gatewayPaymentId,
            failureCode: "GATEWAY_REFUND_NOT_FOUND_ON_RECONCILE",
            failureReason:
              "Reconciliation verified no refund exists on Razorpay for timed-out attempt; safe to retry execution with the same idempotencyKey.",
            errorCategory: "TRANSIENT",
            actorId: options.adminUserId ?? null,
            sourceLabel: "RECONCILIATION",
          });
          summary.failed += 1;
          summary.results.push({
            refundId: lockedRefund.id,
            refundNumber: lockedRefund.refundNumber,
            outcome: "FAILED_SAFE_FOR_RETRY",
            detail: "No gateway refund created during earlier timeout; retry permitted",
          });
          continue;
        }
      }

      if (
        authoritative.currency !== "INR" ||
        authoritative.amountPaise !== lockedRefund.amountPaise ||
        authoritative.paymentId !== gatewayPaymentId
      ) {
        await prisma.refund.update({
          where: { id: lockedRefund.id },
          data: {
            lastReconciliationResult: "NEEDS_REVIEW",
            lastReconciliationError: `Gateway refund mismatch (id=${authoritative.id}, payment=${authoritative.paymentId}, amount=${authoritative.amountPaise.toString()} ${authoritative.currency})`,
          },
        });
        await prisma.auditLog.create({
          data: {
            actorId: options.adminUserId ?? null,
            action: "REFUND_RECONCILIATION_MISMATCH",
            resource: "Refund",
            resourceId: lockedRefund.id,
            metadata: {
              refundNumber: lockedRefund.refundNumber,
              gatewayRefundId: authoritative.id,
              amountPaise: authoritative.amountPaise.toString(),
              currency: authoritative.currency,
            },
          },
        });
        summary.needsReview += 1;
        summary.results.push({
          refundId: lockedRefund.id,
          refundNumber: lockedRefund.refundNumber,
          outcome: "NEEDS_REVIEW",
          detail: "Gateway refund attributes did not match local refund",
        });
        continue;
      }

      if (authoritative.status === "processed") {
        await applyAuthoritativeRefundProcessed({
          refundId: lockedRefund.id,
          gatewayRefundId: authoritative.id,
          gatewayPaymentId: authoritative.paymentId,
          amountPaise: authoritative.amountPaise,
          currency: authoritative.currency,
          acquirerRrn: authoritative.acquirerRrn,
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
        });
        summary.processed += 1;
        summary.results.push({
          refundId: lockedRefund.id,
          refundNumber: lockedRefund.refundNumber,
          outcome: "PROCESSED",
        });
        continue;
      }

      if (authoritative.status === "failed") {
        await applyAuthoritativeRefundFailed({
          refundId: lockedRefund.id,
          gatewayRefundId: authoritative.id,
          gatewayPaymentId: authoritative.paymentId,
          amountPaise: authoritative.amountPaise,
          currency: authoritative.currency,
          failureCode: "GATEWAY_REFUND_FAILED",
          failureReason: "Razorpay reconciliation confirmed refund failure",
          errorCategory: "GATEWAY_FAILED",
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
        });
        summary.failed += 1;
        summary.results.push({
          refundId: lockedRefund.id,
          refundNumber: lockedRefund.refundNumber,
          outcome: "FAILED",
        });
        continue;
      }

      await prisma.refund.update({
        where: { id: lockedRefund.id },
        data: {
          gatewayRefundId: lockedRefund.gatewayRefundId ?? authoritative.id,
          lastReconciliationResult: "STILL_PROCESSING",
          lastReconciliationError: null,
        },
      });
      summary.stillProcessing += 1;
      summary.results.push({
        refundId: lockedRefund.id,
        refundNumber: lockedRefund.refundNumber,
        outcome: "STILL_PROCESSING",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 480) : "Unknown refund reconciliation error";
      await prisma.refund
        .update({
          where: { id: candidate.id },
          data: {
            lastReconciliationResult: "RECONCILIATION_ERROR",
            lastReconciliationError: msg,
          },
        })
        .catch(() => {});
      summary.errors += 1;
      summary.results.push({
        refundId: candidate.id,
        outcome: "ERROR",
        detail: msg,
      });
    }
  }

  let updatedRefund = null;
  if (options.refundId) {
    const fresh = await prisma.refund.findUnique({
      where: { id: options.refundId },
      include: refundInclude,
    });
    if (fresh) {
      updatedRefund = sanitizeRefundForRole(fresh, UserRole.ADMIN);
    }
  }

  return {
    summary,
    ...(updatedRefund ? { refund: updatedRefund } : {}),
  };
}
