import crypto from "node:crypto";
import {
  DisputeStatus,
  EarningEligibilityStatus,
  EarningEntryType,
  NotificationType,
  PaymentTransactionType,
  PayoutAttemptStatus,
  PayoutProvider,
  Prisma,
  RefundStatus,
  SettlementLineItemType,
  SettlementStatus,
  ShipmentExceptionStatus,
  UserRole,
  VerificationStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { formatINR } from "../../utils/units";
import { createNotification } from "../notifications/notifications.service";
import {
  applyAuthoritativePayoutCompleted,
  applyAuthoritativePayoutFailed,
  generatePaymentCode,
  settlementInclude,
  type RawSettlement,
} from "../payments/payment-transitions";
import { getVerifiedPayoutBeneficiaryForExecution } from "./bank-accounts.service";
import { evaluateAndSyncOrderEarnings, getFeePolicyMetadata } from "./earnings.service";
import { defaultPayoutAdapter, type PayoutGatewayAdapter } from "./payout.adapter";

const ACTIVE_PENDING_REFUND_STATUSES: RefundStatus[] = [
  RefundStatus.CREATED,
  RefundStatus.PENDING_APPROVAL,
  RefundStatus.APPROVED,
  RefundStatus.PROCESSING,
];

function generateSettlementIdempotencyKey(): string {
  return `stl_${crypto.randomBytes(16).toString("hex")}`;
}

export function sanitizeSettlementForRole(s: RawSettlement, requesterRole: UserRole) {
  const isAdmin = requesterRole === UserRole.ADMIN;

  return {
    id: s.id,
    settlementNumber: s.settlementNumber,
    farmerProfile: s.farmerProfile,
    bankAccount: s.bankAccount
      ? {
          id: s.bankAccount.id,
          accountHolderName: s.bankAccount.accountHolderName,
          bankName: s.bankAccount.bankName,
          ifscCode: s.bankAccount.ifscCode,
          maskedAccountNumber: `XXXXXX${s.bankAccount.accountNumberLast4}`,
          verificationStatus: s.bankAccount.verificationStatus,
          verifiedAt: s.bankAccount.verifiedAt,
        }
      : null,
    grossAmountPaise: s.grossAmountPaise.toString(),
    platformFeePaise: s.platformFeePaise.toString(),
    deductionsPaise: s.deductionsPaise.toString(),
    netAmountPaise: s.netAmountPaise.toString(),
    currency: s.currency,
    settlementStatus: s.settlementStatus,
    payoutProvider: s.payoutProvider,
    payoutReference: s.payoutReference,
    utrNumber: s.utrNumber,
    ...(isAdmin ? { idempotencyKey: s.idempotencyKey, internalAdminNotes: s.internalAdminNotes } : {}),
    requestedBy: s.requestedBy,
    approvedBy: s.approvedBy,
    rejectedBy: s.rejectedBy,
    holdReason: s.holdReason,
    rejectedReason: s.rejectedReason,
    failureCode: isAdmin ? s.failureCode : null,
    failureReason: isAdmin
      ? s.failureReason
      : s.failureReason
        ? "Payout processing issue — under Admin review"
        : null,
    ...(isAdmin
      ? {
          reconciliationAttempts: s.reconciliationAttempts,
          lastReconciledAt: s.lastReconciledAt,
          lastReconciliationResult: s.lastReconciliationResult,
          lastReconciliationError: s.lastReconciliationError,
        }
      : {}),
    approvedAt: s.approvedAt,
    submittedAt: s.submittedAt,
    completedAt: s.completedAt,
    rejectedAt: s.rejectedAt,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    earnings: s.earnings.map((e) => ({
      id: e.id,
      earningNumber: e.earningNumber,
      entryType: e.entryType,
      purchaseOrderId: e.purchaseOrderId,
      orderNumber: e.purchaseOrder.orderNumber,
      grossAmountPaise: e.grossAmountPaise.toString(),
      refundDeductionPaise: e.refundDeductionPaise.toString(),
      platformFeePaise: e.platformFeePaise.toString(),
      otherDeductionsPaise: e.otherDeductionsPaise.toString(),
      netPayablePaise: e.netPayablePaise.toString(),
      eligibilityStatus: e.eligibilityStatus,
    })),
    lineItems: s.lineItems.map((li) => ({
      id: li.id,
      earningId: li.earningId,
      lineType: li.lineType,
      description: li.description,
      signedAmountPaise: li.signedAmountPaise.toString(),
      currency: li.currency,
      createdAt: li.createdAt,
    })),
    attempts: isAdmin
      ? s.attempts.map((a) => ({
          id: a.id,
          attemptNumber: a.attemptNumber,
          payoutProvider: a.payoutProvider,
          gatewayRequestRef: a.gatewayRequestRef,
          payoutReference: a.payoutReference,
          attemptStatus: a.attemptStatus,
          retryCount: a.retryCount,
          errorCategory: a.errorCategory,
          failureCode: a.failureCode,
          failureReason: a.failureReason,
          attemptedAt: a.attemptedAt,
          completedAt: a.completedAt,
        }))
      : s.attempts.map((a) => ({
          id: a.id,
          attemptNumber: a.attemptNumber,
          attemptStatus: a.attemptStatus,
          attemptedAt: a.attemptedAt,
          completedAt: a.completedAt,
        })),
    transactions: s.transactions.map((t) => ({
      id: t.id,
      transactionNumber: t.transactionNumber,
      transactionType: t.transactionType,
      amountPaise: t.amountPaise.toString(),
      currency: t.currency,
      gatewayRef: t.gatewayRef,
      remarks: t.remarks,
      createdAt: t.createdAt,
    })),
  };
}

export async function createFarmerSettlement(
  requesterId: string,
  requesterRole: UserRole,
  input: {
    farmerProfileId?: string;
    bankAccountId: string;
    earningIds: string[];
    idempotencyKey?: string;
    notes?: string;
  }
) {
  if (requesterRole !== UserRole.FARMER && requesterRole !== UserRole.ADMIN) {
    throw new AppError("Only Farmers or Admins can create settlements", 403, "FORBIDDEN");
  }

  const uniqueEarningIds = Array.from(new Set(input.earningIds));
  const idempotencyKey = input.idempotencyKey?.trim() || generateSettlementIdempotencyKey();

  const result = await prisma.$transaction(async (tx) => {
    const profile =
      requesterRole === UserRole.FARMER
        ? await tx.farmerProfile.findUnique({ where: { userId: requesterId } })
        : input.farmerProfileId
          ? await tx.farmerProfile.findUnique({ where: { id: input.farmerProfileId } })
          : null;

    if (!profile) {
      throw new AppError("Target farmer profile not found", 404, "PROFILE_NOT_FOUND");
    }

    if (profile.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new AppError(
        "Farmer KYC verification must be VERIFIED before creating settlements",
        409,
        "FARMER_NOT_VERIFIED"
      );
    }

    // Lock FarmerProfile first to serialize concurrent settlement batching
    await tx.$queryRaw`SELECT id FROM "FarmerProfile" WHERE id = ${profile.id} FOR UPDATE`;

    if (input.idempotencyKey) {
      const existing = await tx.farmerSettlement.findUnique({
        where: { idempotencyKey },
        include: settlementInclude,
      });
      if (existing) {
        if (existing.farmerProfileId !== profile.id) {
          throw new AppError("Idempotency key bound to another farmer", 409, "IDEMPOTENCY_CONFLICT");
        }
        return { reused: true, settlement: existing };
      }
    }

    const bankAccount = await tx.farmerBankAccount.findUnique({
      where: { id: input.bankAccountId },
    });
    if (!bankAccount || bankAccount.farmerProfileId !== profile.id) {
      throw new AppError("Bank account not found on this farmer profile", 404, "BANK_ACCOUNT_NOT_FOUND");
    }
    if (bankAccount.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new AppError(
        "Settlement creation blocked: beneficiary bank account is not VERIFIED",
        409,
        "UNVERIFIED_BANK_ACCOUNT"
      );
    }

    // Lock candidate FarmerEarning rows FOR UPDATE
    await tx.$queryRaw`
      SELECT id FROM "FarmerEarning"
      WHERE id IN (${Prisma.join(uniqueEarningIds)})
      FOR UPDATE
    `;

    const earnings = await tx.farmerEarning.findMany({
      where: { id: { in: uniqueEarningIds } },
      include: {
        purchaseOrder: {
          include: {
            disputes: {
              where: { status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW] } },
              select: { id: true },
            },
            shipments: {
              include: {
                exceptions: {
                  where: {
                    status: {
                      in: [ShipmentExceptionStatus.OPEN, ShipmentExceptionStatus.UNDER_REVIEW],
                    },
                  },
                  select: { id: true },
                },
              },
            },
          },
        },
        payment: {
          include: {
            refunds: true,
          },
        },
      },
    });

    if (earnings.length !== uniqueEarningIds.length) {
      throw new AppError("One or more requested earnings were not found", 404, "EARNING_NOT_FOUND");
    }

    let grossTotal = 0n;
    let feeTotal = 0n;
    let deductionsTotal = 0n;
    let netTotal = 0n;

    const lineItemInputs: Array<{
      earningId: string;
      lineType: SettlementLineItemType;
      description: string;
      signedAmountPaise: bigint;
    }> = [];

    for (const e of earnings) {
      if (e.farmerProfileId !== profile.id) {
        throw new AppError(
          "Cross-farmer settlement error: all earnings must belong to target farmer",
          403,
          "FORBIDDEN"
        );
      }
      if (e.settlementId !== null || e.eligibilityStatus !== EarningEligibilityStatus.ELIGIBLE) {
        throw new AppError(
          `Earning ${e.earningNumber} is not available for settlement (status: ${e.eligibilityStatus})`,
          409,
          "EARNING_NOT_ELIGIBLE"
        );
      }
      if (e.netPayablePaise <= 0n) {
        throw new AppError(
          `Earning ${e.earningNumber} has zero net payable balance`,
          409,
          "ZERO_NET_PAYABLE"
        );
      }

      // Fresh check for disputes, exceptions, and pending refund reservations
      const openDisputes = e.purchaseOrder.disputes.length;
      const openExceptions = e.purchaseOrder.shipments.reduce(
        (acc, s) => acc + s.exceptions.length,
        0
      );
      if (openDisputes > 0 || openExceptions > 0) {
        throw new AppError(
          `Order ${e.purchaseOrder.orderNumber} has active disputes or exceptions blocking settlement`,
          409,
          "ORDER_DISPUTED_OR_BLOCKED"
        );
      }

      const pendingRefund = e.payment.refunds.some((r) =>
        ACTIVE_PENDING_REFUND_STATUSES.includes(r.refundStatus)
      );
      if (pendingRefund) {
        throw new AppError(
          `Order ${e.purchaseOrder.orderNumber} has an active pending refund reservation`,
          409,
          "PENDING_REFUND_BLOCKS_SETTLEMENT"
        );
      }

      const processedRefundTotal = e.payment.refunds
        .filter((r) => r.refundStatus === RefundStatus.PROCESSED)
        .reduce((acc, r) => acc + r.amountPaise, 0n);
      if (processedRefundTotal > 0n && e.refundDeductionPaise < processedRefundTotal && e.entryType === EarningEntryType.ORDER_PROCEEDS) {
        // Re-sync happened stale; block and ask caller to refresh earnings
        throw new AppError(
          `Earning ${e.earningNumber} requires re-sync after processed refund`,
          409,
          "EARNING_STALE_AFTER_REFUND"
        );
      }

      grossTotal += e.grossAmountPaise;
      feeTotal += e.platformFeePaise;
      deductionsTotal += e.refundDeductionPaise + e.otherDeductionsPaise;
      netTotal += e.netPayablePaise;

      lineItemInputs.push({
        earningId: e.id,
        lineType: SettlementLineItemType.GROSS_ORDER_PROCEEDS,
        description: `${e.earningNumber} (${e.purchaseOrder.orderNumber})`,
        signedAmountPaise: e.grossAmountPaise,
      });
      if (e.refundDeductionPaise > 0n) {
        lineItemInputs.push({
          earningId: e.id,
          lineType: SettlementLineItemType.REFUND_OFFSET,
          description: `Processed refund deduction on ${e.purchaseOrder.orderNumber}`,
          signedAmountPaise: -e.refundDeductionPaise,
        });
      }
      if (e.platformFeePaise > 0n) {
        lineItemInputs.push({
          earningId: e.id,
          lineType: SettlementLineItemType.PLATFORM_FEE,
          description: `Platform commission (${e.platformFeeBps} bps)`,
          signedAmountPaise: -e.platformFeePaise,
        });
      }
      if (e.otherDeductionsPaise > 0n) {
        lineItemInputs.push({
          earningId: e.id,
          lineType: SettlementLineItemType.ADMIN_ADJUSTMENT,
          description: `Approved adjustments on ${e.earningNumber}`,
          signedAmountPaise: -e.otherDeductionsPaise,
        });
      }
    }

    if (netTotal <= 0n) {
      throw new AppError("Total net settlement amount must be strictly positive", 409, "ZERO_NET_PAYABLE");
    }

    const created = await tx.farmerSettlement.create({
      data: {
        settlementNumber: generatePaymentCode("STL"),
        farmerProfileId: profile.id,
        bankAccountId: bankAccount.id,
        grossAmountPaise: grossTotal,
        platformFeePaise: feeTotal,
        deductionsPaise: deductionsTotal,
        netAmountPaise: netTotal,
        currency: "INR",
        settlementStatus: SettlementStatus.PENDING,
        payoutProvider: PayoutProvider.RAZORPAYX,
        idempotencyKey,
        requestedById: requesterId,
        internalAdminNotes: input.notes?.trim() || null,
        lineItems: {
          create: lineItemInputs.map((li) => ({
            earningId: li.earningId,
            lineType: li.lineType,
            description: li.description,
            signedAmountPaise: li.signedAmountPaise,
            currency: "INR",
          })),
        },
      },
    });

    await tx.farmerEarning.updateMany({
      where: { id: { in: uniqueEarningIds } },
      data: {
        settlementId: created.id,
        eligibilityStatus: EarningEligibilityStatus.RESERVED_IN_SETTLEMENT,
      },
    });

    const admins = await tx.user.findMany({
      where: { role: UserRole.ADMIN, isActive: true },
      select: { id: true },
    });

    await Promise.all([
      createNotification(tx, {
        userId: profile.userId,
        type: NotificationType.SETTLEMENT_CREATED,
        title: `Settlement ${created.settlementNumber} Created`,
        message: `Settlement batch for ${formatINR(Number(netTotal) / 100)} (${uniqueEarningIds.length} earning entries) is pending Admin review.`,
        entityType: "FarmerSettlement",
        entityId: created.id,
      }),
      ...admins
        .filter((a) => a.id !== requesterId)
        .map((a) =>
          createNotification(tx, {
            userId: a.id,
            type: NotificationType.SETTLEMENT_CREATED,
            title: `New Settlement Request ${created.settlementNumber}`,
            message: `${profile.farmOrFpoName} settlement for ${formatINR(Number(netTotal) / 100)} awaits approval.`,
            entityType: "FarmerSettlement",
            entityId: created.id,
          })
        ),
      tx.auditLog.create({
        data: {
          actorId: requesterId,
          action: "SETTLEMENT_CREATED",
          resource: "FarmerSettlement",
          resourceId: created.id,
          metadata: {
            settlementNumber: created.settlementNumber,
            farmerProfileId: profile.id,
            netAmountPaise: netTotal.toString(),
            earningCount: uniqueEarningIds.length,
          },
        },
      }),
    ]);

    const full = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: created.id },
      include: settlementInclude,
    });
    return { reused: false, settlement: full };
  });

  return {
    reused: result.reused,
    settlement: sanitizeSettlementForRole(result.settlement, requesterRole),
  };
}

export async function listSettlementsForActor(
  requesterId: string,
  requesterRole: UserRole,
  query: {
    status?: SettlementStatus;
    farmerProfileId?: string;
    fromDate?: string;
    toDate?: string;
    page: number;
    limit: number;
  }
) {
  if (requesterRole !== UserRole.FARMER && requesterRole !== UserRole.ADMIN) {
    throw new AppError("Only Farmers and Admins can access settlements", 403, "FORBIDDEN");
  }

  const where: Prisma.FarmerSettlementWhereInput = {};
  if (requesterRole === UserRole.FARMER) {
    where.farmerProfile = { userId: requesterId };
  } else if (query.farmerProfileId) {
    where.farmerProfileId = query.farmerProfileId;
  }

  if (query.status) where.settlementStatus = query.status;
  if (query.fromDate || query.toDate) {
    where.createdAt = {
      ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
      ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [total, rows] = await Promise.all([
    prisma.farmerSettlement.count({ where }),
    prisma.farmerSettlement.findMany({
      where,
      include: settlementInclude,
      orderBy: { createdAt: "desc" },
      skip,
      take: query.limit,
    }),
  ]);

  return {
    settlements: rows.map((r) => sanitizeSettlementForRole(r, requesterRole)),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
    ...(requesterRole === UserRole.ADMIN
      ? {
          feePolicy: getFeePolicyMetadata(),
          payoutCapabilities: defaultPayoutAdapter.getProviderCapabilities(),
        }
      : {}),
  };
}

export async function getSettlementDetailForActor(
  requesterId: string,
  requesterRole: UserRole,
  settlementId: string
) {
  if (requesterRole !== UserRole.FARMER && requesterRole !== UserRole.ADMIN) {
    throw new AppError("Only Farmers and Admins can view settlement details", 403, "FORBIDDEN");
  }

  const s = await prisma.farmerSettlement.findUnique({
    where: { id: settlementId },
    include: settlementInclude,
  });
  if (!s) {
    throw new AppError("Settlement not found", 404, "SETTLEMENT_NOT_FOUND");
  }

  if (requesterRole === UserRole.FARMER && s.farmerProfile.userId !== requesterId) {
    throw new AppError("You can only view your own settlements", 403, "FORBIDDEN");
  }

  return sanitizeSettlementForRole(s, requesterRole);
}

export async function approveSettlement(
  adminUserId: string,
  settlementId: string,
  input: { internalAdminNotes?: string }
) {
  const updated = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "FarmerSettlement" WHERE id = ${settlementId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Settlement not found", 404, "SETTLEMENT_NOT_FOUND");
    }

    const s = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: settlementId },
      include: settlementInclude,
    });

    if (s.requestedById === adminUserId) {
      throw new AppError(
        "Maker-checker control: requester cannot approve their own settlement",
        403,
        "SELF_APPROVAL_FORBIDDEN"
      );
    }

    if (s.settlementStatus !== SettlementStatus.PENDING) {
      throw new AppError(
        `Cannot approve settlement in '${s.settlementStatus}' state (must be PENDING)`,
        409,
        "INVALID_SETTLEMENT_STATE"
      );
    }

    if (!s.bankAccount || s.bankAccount.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new AppError(
        "Beneficiary bank account must remain VERIFIED to approve settlement",
        409,
        "UNVERIFIED_BANK_ACCOUNT"
      );
    }

    const saved = await tx.farmerSettlement.update({
      where: { id: s.id },
      data: {
        settlementStatus: SettlementStatus.APPROVED,
        approvedById: adminUserId,
        approvedAt: new Date(),
        holdReason: null,
        internalAdminNotes: input.internalAdminNotes?.trim() || s.internalAdminNotes,
      },
      include: settlementInclude,
    });

    await Promise.all([
      createNotification(tx, {
        userId: saved.farmerProfile.userId,
        type: NotificationType.SETTLEMENT_APPROVED,
        title: `Settlement ${saved.settlementNumber} Approved`,
        message: `Settlement batch for ${formatINR(Number(saved.netAmountPaise) / 100)} has been approved by Admin and queued for payout execution.`,
        entityType: "FarmerSettlement",
        entityId: saved.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "SETTLEMENT_APPROVED",
          resource: "FarmerSettlement",
          resourceId: saved.id,
          metadata: {
            settlementNumber: saved.settlementNumber,
            netAmountPaise: saved.netAmountPaise.toString(),
          },
        },
      }),
    ]);

    return saved;
  });

  return sanitizeSettlementForRole(updated, UserRole.ADMIN);
}

export async function holdSettlement(
  adminUserId: string,
  settlementId: string,
  input: { holdReason: string; internalAdminNotes?: string }
) {
  const updated = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "FarmerSettlement" WHERE id = ${settlementId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Settlement not found", 404, "SETTLEMENT_NOT_FOUND");
    }

    const s = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: settlementId },
      include: settlementInclude,
    });

    if (
      s.settlementStatus !== SettlementStatus.PENDING &&
      s.settlementStatus !== SettlementStatus.APPROVED
    ) {
      throw new AppError(
        `Cannot place settlement on hold in '${s.settlementStatus}' state`,
        409,
        "INVALID_SETTLEMENT_STATE"
      );
    }

    const cleanReason = input.holdReason.trim();
    const saved = await tx.farmerSettlement.update({
      where: { id: s.id },
      data: {
        settlementStatus: SettlementStatus.ON_HOLD,
        holdReason: cleanReason,
        internalAdminNotes: input.internalAdminNotes?.trim() || s.internalAdminNotes,
      },
      include: settlementInclude,
    });

    await Promise.all([
      createNotification(tx, {
        userId: saved.farmerProfile.userId,
        type: NotificationType.SETTLEMENT_ON_HOLD,
        title: `Settlement ${saved.settlementNumber} Placed On Hold`,
        message: `Settlement review hold placed: ${cleanReason}`,
        entityType: "FarmerSettlement",
        entityId: saved.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "SETTLEMENT_PLACED_ON_HOLD",
          resource: "FarmerSettlement",
          resourceId: saved.id,
          metadata: { settlementNumber: saved.settlementNumber, holdReason: cleanReason },
        },
      }),
    ]);

    return saved;
  });

  return sanitizeSettlementForRole(updated, UserRole.ADMIN);
}

export async function releaseSettlementHold(
  adminUserId: string,
  settlementId: string,
  input: { internalAdminNotes?: string }
) {
  const updated = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "FarmerSettlement" WHERE id = ${settlementId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Settlement not found", 404, "SETTLEMENT_NOT_FOUND");
    }

    const s = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: settlementId },
      include: settlementInclude,
    });

    if (s.settlementStatus !== SettlementStatus.ON_HOLD) {
      throw new AppError(
        `Only ON_HOLD settlements can be released (current: ${s.settlementStatus})`,
        409,
        "INVALID_SETTLEMENT_STATE"
      );
    }

    const saved = await tx.farmerSettlement.update({
      where: { id: s.id },
      data: {
        settlementStatus: SettlementStatus.PENDING,
        holdReason: null,
        internalAdminNotes: input.internalAdminNotes?.trim() || s.internalAdminNotes,
      },
      include: settlementInclude,
    });

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: "SETTLEMENT_HOLD_RELEASED",
        resource: "FarmerSettlement",
        resourceId: saved.id,
        metadata: { settlementNumber: saved.settlementNumber },
      },
    });

    return saved;
  });

  return sanitizeSettlementForRole(updated, UserRole.ADMIN);
}

export async function rejectSettlement(
  adminUserId: string,
  settlementId: string,
  input: { rejectedReason: string; internalAdminNotes?: string }
) {
  const updated = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "FarmerSettlement" WHERE id = ${settlementId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Settlement not found", 404, "SETTLEMENT_NOT_FOUND");
    }

    const s = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: settlementId },
      include: settlementInclude,
    });

    if (
      s.settlementStatus !== SettlementStatus.PENDING &&
      s.settlementStatus !== SettlementStatus.APPROVED &&
      s.settlementStatus !== SettlementStatus.ON_HOLD &&
      s.settlementStatus !== SettlementStatus.FAILED
    ) {
      throw new AppError(
        `Cannot reject settlement in '${s.settlementStatus}' state`,
        409,
        "INVALID_SETTLEMENT_STATE"
      );
    }

    const cleanReason = input.rejectedReason.trim();
    const saved = await tx.farmerSettlement.update({
      where: { id: s.id },
      data: {
        settlementStatus: SettlementStatus.REJECTED,
        rejectedById: adminUserId,
        rejectedReason: cleanReason,
        rejectedAt: new Date(),
        internalAdminNotes: input.internalAdminNotes?.trim() || s.internalAdminNotes,
      },
      include: settlementInclude,
    });

    // Release included earnings safely back to ELIGIBLE so farmer does not lose earnings
    await tx.farmerEarning.updateMany({
      where: { settlementId: saved.id },
      data: {
        settlementId: null,
        eligibilityStatus: EarningEligibilityStatus.ELIGIBLE,
      },
    });

    await Promise.all([
      createNotification(tx, {
        userId: saved.farmerProfile.userId,
        type: NotificationType.SETTLEMENT_REJECTED,
        title: `Settlement ${saved.settlementNumber} Rejected`,
        message: `Settlement declined (${cleanReason}). Eligible earnings have been returned to your available ledger.`,
        entityType: "FarmerSettlement",
        entityId: saved.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "SETTLEMENT_REJECTED",
          resource: "FarmerSettlement",
          resourceId: saved.id,
          metadata: { settlementNumber: saved.settlementNumber, rejectedReason: cleanReason },
        },
      }),
    ]);

    return saved;
  });

  return sanitizeSettlementForRole(updated, UserRole.ADMIN);
}

export async function executeSettlementPayout(
  adminUserId: string,
  settlementId: string,
  input: { confirmExecution: true; mode?: "IMPS" | "NEFT"; internalAdminNotes?: string },
  payoutGateway: PayoutGatewayAdapter = defaultPayoutAdapter
) {
  if (input.confirmExecution !== true) {
    throw new AppError("Explicit confirmation is required to dispatch payout", 400, "CONFIRMATION_REQUIRED");
  }

  // Fail closed BEFORE mutating settlement state if external payout provider is not enabled/activated
  if (!payoutGateway.isPayoutEnabled()) {
    const caps = payoutGateway.getProviderCapabilities();
    throw new AppError(
      caps.reasonIfDisabled || "Payout provider is not configured.",
      503,
      "PAYOUT_PROVIDER_NOT_CONFIGURED"
    );
  }

  // Transaction 1: Atomically claim APPROVED or FAILED retryable settlement & persist attempt BEFORE dispatch
  const claimed = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "FarmerSettlement" WHERE id = ${settlementId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Settlement not found", 404, "SETTLEMENT_NOT_FOUND");
    }

    const s = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: settlementId },
      include: settlementInclude,
    });

    if (
      s.settlementStatus !== SettlementStatus.APPROVED &&
      s.settlementStatus !== SettlementStatus.FAILED
    ) {
      throw new AppError(
        `Settlement in '${s.settlementStatus}' state cannot dispatch payout (must be APPROVED or FAILED for retry)`,
        409,
        "INVALID_SETTLEMENT_STATE"
      );
    }

    if (!s.bankAccountId || !s.bankAccount || s.bankAccount.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new AppError(
        "Beneficiary bank account must be VERIFIED before payout dispatch",
        409,
        "UNVERIFIED_BANK_ACCOUNT"
      );
    }

    const nextAttemptNum = (s.attempts[0]?.attemptNumber ?? 0) + 1;
    const gatewayRequestRef = `${s.idempotencyKey}:att-${nextAttemptNum}`;
    const now = new Date();

    const attempt = await tx.payoutAttempt.create({
      data: {
        settlementId: s.id,
        attemptNumber: nextAttemptNum,
        payoutProvider: PayoutProvider.RAZORPAYX,
        gatewayRequestRef,
        attemptStatus: PayoutAttemptStatus.INITIATED,
        retryCount: Math.max(0, nextAttemptNum - 1),
      },
    });

    await tx.farmerSettlement.update({
      where: { id: s.id },
      data: {
        settlementStatus: SettlementStatus.PROCESSING,
        submittedAt: s.submittedAt ?? now,
        failureCode: null,
        failureReason: null,
        internalAdminNotes: input.internalAdminNotes?.trim() || s.internalAdminNotes,
      },
    });

    if (nextAttemptNum === 1) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.SETTLEMENT_INITIATED,
          settlementId: s.id,
          amountPaise: s.netAmountPaise,
          currency: "INR",
          gatewayRef: gatewayRequestRef,
          actorId: adminUserId,
          remarks: `Settlement ${s.settlementNumber} payout initiated (key: ${s.idempotencyKey})`,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: nextAttemptNum === 1 ? "SETTLEMENT_PAYOUT_STARTED" : "SETTLEMENT_PAYOUT_RETRIED",
        resource: "FarmerSettlement",
        resourceId: s.id,
        metadata: {
          settlementNumber: s.settlementNumber,
          attemptNumber: nextAttemptNum,
          idempotencyKey: s.idempotencyKey,
        },
      },
    });

    return { settlement: s, attemptId: attempt.id, bankAccountId: s.bankAccountId };
  });

  // Decrypt beneficiary bank details purely server-side for the outbound gateway instruction
  const beneficiary = await getVerifiedPayoutBeneficiaryForExecution(claimed.bankAccountId);

  try {
    const gwRes = await payoutGateway.createPayout({
      settlementId: claimed.settlement.id,
      settlementNumber: claimed.settlement.settlementNumber,
      amountPaise: claimed.settlement.netAmountPaise,
      currency: "INR",
      idempotencyKey: claimed.settlement.idempotencyKey,
      mode: input.mode ?? "IMPS",
      beneficiaryName: beneficiary.beneficiaryName,
      ifscCode: beneficiary.ifscCode,
      accountNumber: beneficiary.accountNumber,
      fundAccountId: beneficiary.payoutBeneficiaryId,
      notes: {
        milletconnect_settlement_id: claimed.settlement.id,
        settlement_number: claimed.settlement.settlementNumber,
      },
    });

    if (gwRes.currency !== "INR" || gwRes.amountPaise !== claimed.settlement.netAmountPaise) {
      await prisma.farmerSettlement.update({
        where: { id: claimed.settlement.id },
        data: {
          payoutReference: gwRes.id || null,
          lastReconciledAt: new Date(),
          lastReconciliationResult: "NEEDS_REVIEW",
          lastReconciliationError: `Gateway payout amount/currency mismatch (${gwRes.amountPaise.toString()} ${gwRes.currency})`,
        },
      });
      throw new AppError(
        "Payout gateway response failed consistency verification; flagged for reconciliation.",
        422,
        "PAYOUT_VERIFICATION_MISMATCH"
      );
    }

    // Never assume HTTP creation means completed unless status explicitly equals "processed" + verified ref/amount
    if (gwRes.status === "processed") {
      const done = await applyAuthoritativePayoutCompleted({
        settlementId: claimed.settlement.id,
        payoutReference: gwRes.id,
        amountPaise: gwRes.amountPaise,
        currency: gwRes.currency,
        utrNumber: gwRes.utr,
        actorId: adminUserId,
        sourceLabel: "GATEWAY_EXECUTE",
      });
      return {
        payoutUncertain: false,
        settlement: sanitizeSettlementForRole(done.settlement, UserRole.ADMIN),
      };
    }

    if (gwRes.status === "failed" || gwRes.status === "reversed") {
      const failed = await applyAuthoritativePayoutFailed({
        settlementId: claimed.settlement.id,
        payoutReference: gwRes.id,
        amountPaise: gwRes.amountPaise,
        currency: gwRes.currency,
        failureCode: gwRes.failureCode ?? "PAYOUT_FAILED",
        failureReason: gwRes.failureReason ?? "Payout provider returned failure on creation",
        isReversed: gwRes.status === "reversed",
        errorCategory: "GATEWAY_FAILED",
        actorId: adminUserId,
        sourceLabel: "GATEWAY_EXECUTE",
      });
      return {
        payoutUncertain: false,
        settlement: sanitizeSettlementForRole(failed.settlement, UserRole.ADMIN),
      };
    }

    // Standard "processing" / "queued": stay PROCESSING until webhook or reconcile settles
    const processing = await prisma.$transaction(async (tx) => {
      await tx.payoutAttempt.update({
        where: { id: claimed.attemptId },
        data: {
          payoutReference: gwRes.id,
          attemptStatus: PayoutAttemptStatus.PROCESSING,
        },
      });
      const saved = await tx.farmerSettlement.update({
        where: { id: claimed.settlement.id },
        data: {
          settlementStatus: SettlementStatus.PROCESSING,
          payoutReference: gwRes.id,
          utrNumber: gwRes.utr,
          lastReconciliationResult: "AWAITING_PAYOUT_CONFIRMATION",
        },
        include: settlementInclude,
      });

      const existingNotif = await tx.notification.findFirst({
        where: {
          userId: saved.farmerProfile.userId,
          type: NotificationType.PAYOUT_PROCESSING,
          entityId: saved.id,
        },
        select: { id: true },
      });
      if (!existingNotif) {
        await createNotification(tx, {
          userId: saved.farmerProfile.userId,
          type: NotificationType.PAYOUT_PROCESSING,
          title: `Payout Processing (${saved.settlementNumber})`,
          message: `Payout of ${formatINR(Number(saved.netAmountPaise) / 100)} is processing with reference ${gwRes.id}.`,
          entityType: "FarmerSettlement",
          entityId: saved.id,
        });
      }
      return saved;
    });

    return {
      payoutUncertain: false,
      settlement: sanitizeSettlementForRole(processing, UserRole.ADMIN),
    };
  } catch (err) {
    const isTransient =
      err instanceof AppError &&
      (err.statusCode === 504 || err.statusCode === 502 || err.statusCode === 503);
    const errMsg = err instanceof Error ? err.message.slice(0, 480) : "Unknown payout gateway error";
    const errCode = err instanceof AppError ? err.code : "PAYOUT_GATEWAY_ERROR";

    if (isTransient) {
      await prisma.$transaction(async (tx) => {
        await tx.payoutAttempt.update({
          where: { id: claimed.attemptId },
          data: {
            attemptStatus: PayoutAttemptStatus.PROCESSING,
            errorCategory: "TRANSIENT",
            failureCode: errCode,
            failureReason: errMsg,
          },
        });
        await tx.farmerSettlement.update({
          where: { id: claimed.settlement.id },
          data: {
            settlementStatus: SettlementStatus.PROCESSING,
            failureCode: errCode,
            failureReason: errMsg,
            lastReconciliationResult: "UNCERTAIN_TIMEOUT_RECONCILE_REQUIRED",
            lastReconciliationError: errMsg,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: adminUserId,
            action: "SETTLEMENT_PAYOUT_UNCERTAIN",
            resource: "FarmerSettlement",
            resourceId: claimed.settlement.id,
            metadata: { errorCode: errCode, error: errMsg },
          },
        });
      });

      const latest = await prisma.farmerSettlement.findUniqueOrThrow({
        where: { id: claimed.settlement.id },
        include: settlementInclude,
      });
      return {
        payoutUncertain: true,
        settlement: sanitizeSettlementForRole(latest, UserRole.ADMIN),
      };
    }

    if (err instanceof AppError && err.code === "PAYOUT_VERIFICATION_MISMATCH") {
      throw err;
    }

    await applyAuthoritativePayoutFailed({
      settlementId: claimed.settlement.id,
      failureCode: errCode,
      failureReason: errMsg,
      errorCategory: "PERMANENT_VALIDATION",
      actorId: adminUserId,
      sourceLabel: "GATEWAY_EXECUTE",
    });

    throw err;
  }
}

export async function createFinancialAdjustment(
  adminUserId: string,
  input: {
    farmerProfileId: string;
    purchaseOrderId?: string;
    earningId?: string;
    isCredit: boolean;
    amountPaise: number | string;
    reason: string;
  }
) {
  const amountPaise = BigInt(input.amountPaise);
  if (amountPaise <= 0n) {
    throw new AppError("Adjustment amount must be strictly positive", 400, "INVALID_ADJUSTMENT_AMOUNT");
  }

  return prisma.$transaction(async (tx) => {
    const profile = await tx.farmerProfile.findUnique({
      where: { id: input.farmerProfileId },
      select: { id: true, userId: true },
    });
    if (!profile) {
      throw new AppError("Farmer profile not found", 404, "PROFILE_NOT_FOUND");
    }

    let orderForAdjustment = null;
    if (input.purchaseOrderId) {
      orderForAdjustment = await tx.purchaseOrder.findUnique({
        where: { id: input.purchaseOrderId },
        include: { payments: { where: { capturedAmountPaise: { gt: 0n } }, take: 1 } },
      });
      if (!orderForAdjustment || orderForAdjustment.farmerProfileId !== profile.id) {
        throw new AppError("Order not found on target farmer profile", 404, "ORDER_NOT_FOUND");
      }
    }

    const adj = await tx.financialAdjustment.create({
      data: {
        adjustmentNumber: generatePaymentCode("ADJ"),
        farmerProfileId: profile.id,
        purchaseOrderId: input.purchaseOrderId ?? null,
        earningId: input.earningId ?? null,
        isCredit: input.isCredit,
        amountPaise,
        currency: "INR",
        reason: input.reason.trim(),
        requestedById: adminUserId,
        approvedById: adminUserId,
        approvedAt: new Date(),
      },
    });

    // If credit tied to a captured order, append a compensating ledger entry cleanly
    if (input.isCredit && orderForAdjustment && orderForAdjustment.payments[0]) {
      const policy = getFeePolicyMetadata();
      await tx.farmerEarning.create({
        data: {
          earningNumber: generatePaymentCode("ERN"),
          entryType: EarningEntryType.COMPENSATING_ADJUSTMENT,
          farmerProfileId: profile.id,
          purchaseOrderId: orderForAdjustment.id,
          paymentId: orderForAdjustment.payments[0].id,
          grossAmountPaise: amountPaise,
          refundDeductionPaise: 0n,
          platformFeePaise: 0n,
          otherDeductionsPaise: 0n,
          netPayablePaise: amountPaise,
          feePolicyStatus: policy.feePolicyStatus,
          platformFeeBps: policy.platformFeeBps,
          currency: "INR",
          eligibilityStatus: EarningEligibilityStatus.ELIGIBLE,
          eligibilityReason: `Admin adjustment (${adj.adjustmentNumber}): ${input.reason.trim()}`,
          eligibleAt: new Date(),
          parentEarningId: input.earningId ?? null,
          auditReference: adj.adjustmentNumber,
        },
      });
    } else if (!input.isCredit && input.earningId) {
      await tx.$queryRaw`SELECT id FROM "FarmerEarning" WHERE id = ${input.earningId} FOR UPDATE`;
      const targetEarning = await tx.farmerEarning.findUnique({ where: { id: input.earningId } });
      if (!targetEarning || targetEarning.farmerProfileId !== profile.id) {
        throw new AppError("Target earning not found on farmer profile", 404, "EARNING_NOT_FOUND");
      }
      if (targetEarning.settlementId !== null || targetEarning.eligibilityStatus === EarningEligibilityStatus.SETTLED) {
        throw new AppError(
          "Cannot debit an already settled or reserved earning entry",
          409,
          "EARNING_ALREADY_SETTLED"
        );
      }
      if (targetEarning.netPayablePaise < amountPaise) {
        throw new AppError(
          "Debit adjustment exceeds earning net payable amount",
          409,
          "INSUFFICIENT_EARNING_BALANCE"
        );
      }
      await tx.farmerEarning.update({
        where: { id: targetEarning.id },
        data: {
          otherDeductionsPaise: targetEarning.otherDeductionsPaise + amountPaise,
          netPayablePaise: targetEarning.netPayablePaise - amountPaise,
        },
      });
    }

    await tx.paymentTransaction.create({
      data: {
        transactionNumber: generatePaymentCode("TXN"),
        transactionType: PaymentTransactionType.ADJUSTMENT,
        paymentId: orderForAdjustment?.payments[0]?.id ?? null,
        amountPaise,
        currency: "INR",
        gatewayRef: adj.adjustmentNumber,
        actorId: adminUserId,
        remarks: `${input.isCredit ? "CREDIT" : "DEBIT"} adjustment (${adj.adjustmentNumber}): ${input.reason.trim()}`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: "FINANCIAL_ADJUSTMENT_RECORDED",
        resource: "FinancialAdjustment",
        resourceId: adj.id,
        metadata: {
          adjustmentNumber: adj.adjustmentNumber,
          isCredit: input.isCredit,
          amountPaise: amountPaise.toString(),
          reason: input.reason.trim(),
        },
      },
    });

    // Re-evaluate order if applicable without failing
    void evaluateAndSyncOrderEarnings;

    return {
      ...adj,
      amountPaise: adj.amountPaise.toString(),
    };
  });
}
