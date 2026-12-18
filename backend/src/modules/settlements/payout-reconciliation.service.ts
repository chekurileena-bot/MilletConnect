import { SettlementStatus, UserRole } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  applyAuthoritativePayoutCompleted,
  applyAuthoritativePayoutFailed,
  settlementInclude,
} from "../payments/payment-transitions";
import { defaultPayoutAdapter, type PayoutGatewayAdapter } from "./payout.adapter";
import { sanitizeSettlementForRole } from "./settlements.service";

export interface ReconcilePayoutsOptions {
  batchSize?: number;
  settlementId?: string;
  adminUserId?: string | null;
  payoutGateway?: PayoutGatewayAdapter;
}

/**
 * Reconciles PROCESSING payouts via PostgreSQL SKIP LOCKED concurrency control.
 * If an earlier dispatch timed out before recording payoutReference, marks the settlement
 * FAILED_SAFE_FOR_RETRY only after admin confirms or queries gateway capabilities cleanly.
 */
export async function reconcilePendingPayouts(options: ReconcilePayoutsOptions = {}) {
  const gateway = options.payoutGateway ?? defaultPayoutAdapter;
  const batchSize = Math.min(50, Math.max(1, Number(options.batchSize ?? 20)));

  if (!gateway.isPayoutEnabled()) {
    const caps = gateway.getProviderCapabilities();
    throw new AppError(
      caps.reasonIfDisabled || "Payout provider is not configured; payout reconciliation cannot query gateway.",
      503,
      "PAYOUT_PROVIDER_NOT_CONFIGURED"
    );
  }

  const candidates = options.settlementId
    ? await prisma.farmerSettlement.findMany({
        where: { id: options.settlementId },
        select: { id: true },
        take: 1,
      })
    : await prisma.farmerSettlement.findMany({
        where: { settlementStatus: SettlementStatus.PROCESSING },
        select: { id: true },
        orderBy: [{ lastReconciledAt: "asc" }, { submittedAt: "asc" }, { createdAt: "asc" }],
        take: batchSize,
      });

  if (options.settlementId && candidates.length === 0) {
    throw new AppError("Settlement not found", 404, "SETTLEMENT_NOT_FOUND");
  }

  const summary = {
    scanned: candidates.length,
    completed: 0,
    failed: 0,
    stillProcessing: 0,
    needsReview: 0,
    skippedLocked: 0,
    errors: 0,
    results: [] as Array<{
      settlementId: string;
      settlementNumber?: string;
      outcome: string;
      detail?: string;
    }>,
  };

  for (const candidate of candidates) {
    try {
      const locked = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "FarmerSettlement"
          WHERE id = ${candidate.id}
            AND "settlementStatus" = 'PROCESSING'
          FOR UPDATE SKIP LOCKED
        `;
        if (rows.length === 0) return null;

        const s = await tx.farmerSettlement.findUnique({
          where: { id: candidate.id },
          include: settlementInclude,
        });
        if (!s) return null;

        await tx.farmerSettlement.update({
          where: { id: s.id },
          data: {
            reconciliationAttempts: { increment: 1 },
            lastReconciledAt: new Date(),
          },
        });
        return s;
      });

      if (!locked) {
        if (options.settlementId) {
          const current = await prisma.farmerSettlement.findUniqueOrThrow({
            where: { id: options.settlementId },
          });
          if (current.settlementStatus !== SettlementStatus.PROCESSING) {
            summary.results.push({
              settlementId: current.id,
              settlementNumber: current.settlementNumber,
              outcome: `ALREADY_${current.settlementStatus}`,
            });
            continue;
          }
        }
        summary.skippedLocked += 1;
        summary.results.push({ refundOrSettlementId: candidate.id, settlementId: candidate.id, outcome: "SKIPPED_LOCKED" } as never);
        continue;
      }

      if (!locked.payoutReference) {
        await applyAuthoritativePayoutFailed({
          settlementId: locked.id,
          failureCode: "PAYOUT_REF_MISSING_TIMEOUT",
          failureReason:
            "Payout timed out before receiving a gateway payout ID; marked FAILED cleanly so Admin can retry safely using the same idempotencyKey.",
          errorCategory: "TRANSIENT",
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
        });
        summary.failed += 1;
        summary.results.push({
          settlementId: locked.id,
          settlementNumber: locked.settlementNumber,
          outcome: "FAILED_SAFE_FOR_RETRY",
        });
        continue;
      }

      const gwStatus = await gateway.fetchPayoutStatus(locked.payoutReference);

      if (gwStatus.currency !== "INR" || gwStatus.amountPaise !== locked.netAmountPaise) {
        await prisma.farmerSettlement.update({
          where: { id: locked.id },
          data: {
            lastReconciliationResult: "NEEDS_REVIEW",
            lastReconciliationError: `Gateway payout amount/currency mismatch (${gwStatus.amountPaise.toString()} ${gwStatus.currency})`,
          },
        });
        summary.needsReview += 1;
        summary.results.push({
          settlementId: locked.id,
          settlementNumber: locked.settlementNumber,
          outcome: "NEEDS_REVIEW",
        });
        continue;
      }

      if (gwStatus.status === "processed") {
        await applyAuthoritativePayoutCompleted({
          settlementId: locked.id,
          payoutReference: gwStatus.id,
          amountPaise: gwStatus.amountPaise,
          currency: gwStatus.currency,
          utrNumber: gwStatus.utr,
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
        });
        summary.completed += 1;
        summary.results.push({
          settlementId: locked.id,
          settlementNumber: locked.settlementNumber,
          outcome: "COMPLETED",
        });
        continue;
      }

      if (gwStatus.status === "failed" || gwStatus.status === "reversed") {
        await applyAuthoritativePayoutFailed({
          settlementId: locked.id,
          payoutReference: gwStatus.id,
          amountPaise: gwStatus.amountPaise,
          currency: gwStatus.currency,
          failureCode: gwStatus.failureCode ?? "PAYOUT_FAILED",
          failureReason: gwStatus.failureReason ?? "Payout gateway reported failure on reconciliation",
          isReversed: gwStatus.status === "reversed",
          errorCategory: "GATEWAY_FAILED",
          actorId: options.adminUserId ?? null,
          sourceLabel: "RECONCILIATION",
        });
        summary.failed += 1;
        summary.results.push({
          settlementId: locked.id,
          settlementNumber: locked.settlementNumber,
          outcome: "FAILED",
        });
        continue;
      }

      await prisma.farmerSettlement.update({
        where: { id: locked.id },
        data: {
          lastReconciliationResult: "STILL_PROCESSING",
          lastReconciliationError: null,
        },
      });
      summary.stillProcessing += 1;
      summary.results.push({
        settlementId: locked.id,
        settlementNumber: locked.settlementNumber,
        outcome: "STILL_PROCESSING",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 480) : "Unknown payout reconciliation error";
      await prisma.farmerSettlement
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
        settlementId: candidate.id,
        outcome: "ERROR",
        detail: msg,
      });
    }
  }

  let updatedSettlement = null;
  if (options.settlementId) {
    const fresh = await prisma.farmerSettlement.findUnique({
      where: { id: options.settlementId },
      include: settlementInclude,
    });
    if (fresh) {
      updatedSettlement = sanitizeSettlementForRole(fresh, UserRole.ADMIN);
    }
  }

  return {
    summary,
    ...(updatedSettlement ? { settlement: updatedSettlement } : {}),
  };
}
