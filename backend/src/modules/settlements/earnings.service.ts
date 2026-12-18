import {
  DisputeStatus,
  EarningEligibilityStatus,
  EarningEntryType,
  NotificationType,
  OrderStatus,
  PaymentStatus,
  Prisma,
  RefundStatus,
  SettlementStatus,
  ShipmentExceptionStatus,
  ShipmentStatus,
  UserRole,
  VerificationStatus,
} from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { formatINR } from "../../utils/units";
import { createNotification } from "../notifications/notifications.service";
import { generatePaymentCode } from "../payments/payment-transitions";
import { sanitizeBankAccount } from "./bank-accounts.service";

const ACTIVE_PENDING_REFUND_STATUSES: RefundStatus[] = [
  RefundStatus.CREATED,
  RefundStatus.PENDING_APPROVAL,
  RefundStatus.APPROVED,
  RefundStatus.PROCESSING,
];

export function getFeePolicyMetadata() {
  const bps = env.PLATFORM_FEE_BPS ?? 0;
  return {
    platformFeeBps: bps,
    feePolicyStatus: bps > 0 ? "CONFIGURED_BY_OWNER" : "PENDING_OWNER_APPROVAL",
    gstOnFeeStatus: "PENDING_TAX_OPINION",
    tds194OStatus: "PENDING_TAX_OPINION",
    note:
      bps > 0
        ? `Platform fee configured at ${bps} bps (${(bps / 100).toFixed(2)}%).`
        : "Platform commission rate, fee GST, and Section 194-O TDS withholding remain at 0 pending formal project-owner & compliance sign-off (not a finalized zero-fee commercial policy).",
  };
}

function allocateItemGrossAmounts(
  totalGrossPaise: bigint,
  items: Array<{ id: string; lineTotalInr: Prisma.Decimal }>
): Map<string, bigint> {
  const result = new Map<string, bigint>();
  if (items.length === 0) return result;
  if (items.length === 1) {
    result.set(items[0].id, totalGrossPaise);
    return result;
  }

  const itemPaiseWeights = items.map((it) => {
    const [whole, frac = ""] = it.lineTotalInr.toString().split(".");
    return BigInt(whole || "0") * 100n + BigInt(frac.slice(0, 2).padEnd(2, "0"));
  });
  const totalWeight = itemPaiseWeights.reduce((acc, w) => acc + w, 0n);

  let allocated = 0n;
  for (let i = 0; i < items.length; i++) {
    if (i === items.length - 1 || totalWeight <= 0n) {
      result.set(items[i].id, totalGrossPaise - allocated);
      break;
    }
    const share = (totalGrossPaise * itemPaiseWeights[i]) / totalWeight;
    result.set(items[i].id, share);
    allocated += share;
  }
  return result;
}

export function sanitizeEarningRow(e: {
  id: string;
  earningNumber: string;
  entryType: EarningEntryType;
  farmerProfileId: string;
  purchaseOrderId: string;
  purchaseOrderItemId: string | null;
  paymentId: string;
  grossAmountPaise: bigint;
  refundDeductionPaise: bigint;
  platformFeePaise: bigint;
  otherDeductionsPaise: bigint;
  netPayablePaise: bigint;
  feePolicyStatus: string;
  platformFeeBps: number;
  currency: string;
  eligibilityStatus: EarningEligibilityStatus;
  eligibilityReason: string | null;
  eligibleAt: Date | null;
  settlementId: string | null;
  parentEarningId: string | null;
  auditReference: string | null;
  createdAt: Date;
  updatedAt: Date;
  purchaseOrder?: {
    id: string;
    orderNumber: string;
    status: OrderStatus;
    deliveredAt: Date | null;
    totalAmountPaise: bigint;
  };
  purchaseOrderItem?: {
    id: string;
    milletType: string;
    varietyName: string;
    quantity: Prisma.Decimal;
    weightUnit: string;
  } | null;
}) {
  return {
    id: e.id,
    earningNumber: e.earningNumber,
    entryType: e.entryType,
    farmerProfileId: e.farmerProfileId,
    purchaseOrderId: e.purchaseOrderId,
    purchaseOrderItemId: e.purchaseOrderItemId,
    paymentId: e.paymentId,
    grossAmountPaise: e.grossAmountPaise.toString(),
    refundDeductionPaise: e.refundDeductionPaise.toString(),
    platformFeePaise: e.platformFeePaise.toString(),
    otherDeductionsPaise: e.otherDeductionsPaise.toString(),
    netPayablePaise: e.netPayablePaise.toString(),
    feePolicyStatus: e.feePolicyStatus,
    platformFeeBps: e.platformFeeBps,
    currency: e.currency,
    eligibilityStatus: e.eligibilityStatus,
    eligibilityReason: e.eligibilityReason,
    eligibleAt: e.eligibleAt,
    settlementId: e.settlementId,
    parentEarningId: e.parentEarningId,
    auditReference: e.auditReference,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    ...(e.purchaseOrder
      ? {
          purchaseOrder: {
            ...e.purchaseOrder,
            totalAmountPaise: e.purchaseOrder.totalAmountPaise.toString(),
          },
        }
      : {}),
    ...(e.purchaseOrderItem !== undefined ? { purchaseOrderItem: e.purchaseOrderItem } : {}),
  };
}

/**
 * Evaluates & synchronizes FarmerEarning ledger entries for a PurchaseOrder.
 * Earnings become ELIGIBLE ONLY when:
 * 1) Authoritative buyer payment is CAPTURED / PARTIALLY_REFUNDED (`capturedAmountPaise > 0`)
 * 2) PurchaseOrder status is DELIVERED (not CANCELLED, not in transit, not disputed)
 * 3) Zero OPEN/UNDER_REVIEW OrderDispute and zero OPEN/UNDER_REVIEW ShipmentException
 * 4) Zero active RETURN_INITIATED/RETURNED unresolved shipments
 * 5) Zero active pending refunds (`CREATED`, `PENDING_APPROVAL`, `APPROVED`, `PROCESSING`)
 * 6) Remaining net payable after PROCESSED refunds > 0 and FarmerProfile KYC is VERIFIED
 */
export async function evaluateAndSyncOrderEarnings(
  orderId: string,
  actorId?: string | null,
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${orderId} FOR UPDATE`;

    const order = await tx.purchaseOrder.findUnique({
      where: { id: orderId },
      include: {
        farmerProfile: {
          select: { id: true, userId: true, verificationStatus: true, farmOrFpoName: true },
        },
        items: { orderBy: { id: "asc" } },
        payments: {
          orderBy: { createdAt: "desc" },
          include: {
            refunds: true,
          },
        },
        disputes: {
          where: { status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW] } },
          select: { id: true, reason: true },
        },
        shipments: {
          include: {
            exceptions: {
              where: {
                status: { in: [ShipmentExceptionStatus.OPEN, ShipmentExceptionStatus.UNDER_REVIEW] },
              },
              select: { id: true, exceptionType: true },
            },
          },
        },
        earnings: true,
      },
    });

    if (!order) {
      throw new AppError("Purchase order not found", 404, "ORDER_NOT_FOUND");
    }

    const payment =
      order.payments.find(
        (p) =>
          p.capturedAmountPaise > 0n &&
          (p.paymentStatus === PaymentStatus.CAPTURED ||
            p.paymentStatus === PaymentStatus.PARTIALLY_REFUNDED ||
            p.paymentStatus === PaymentStatus.REFUNDED)
      ) ?? null;

    // Never fabricate earnings before authoritative payment capture exists
    if (!payment) {
      return {
        evaluated: false,
        reason: "No authoritatively captured buyer payment exists for this order",
        earnings: [],
      };
    }

    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;

    const processedRefundsPaise = payment.refunds
      .filter((r) => r.refundStatus === RefundStatus.PROCESSED)
      .reduce((acc, r) => acc + r.amountPaise, 0n);
    const pendingRefundsPaise = payment.refunds
      .filter((r) => ACTIVE_PENDING_REFUND_STATUSES.includes(r.refundStatus))
      .reduce((acc, r) => acc + r.amountPaise, 0n);

    const openDisputesCount = order.disputes.length;
    const openExceptionsCount = order.shipments.reduce((acc, s) => acc + s.exceptions.length, 0);
    const hasBlockedShipmentReturn = order.shipments.some(
      (s) =>
        s.status === ShipmentStatus.RETURN_INITIATED || s.status === ShipmentStatus.RETURNED
    );

    const policy = getFeePolicyMetadata();
    const bps = BigInt(policy.platformFeeBps);

    // Determine exact authoritative status + reason
    let targetStatus: EarningEligibilityStatus = EarningEligibilityStatus.PENDING_ELIGIBILITY;
    let eligibilityReason = "Awaiting confirmed order delivery";

    if (processedRefundsPaise >= payment.capturedAmountPaise || payment.paymentStatus === PaymentStatus.REFUNDED) {
      targetStatus = EarningEligibilityStatus.REVERSED;
      eligibilityReason = "Buyer payment was fully refunded";
    } else if (pendingRefundsPaise > 0n) {
      targetStatus = EarningEligibilityStatus.BLOCKED_REFUND;
      eligibilityReason = `Pending refund request/processing reservation (${formatINR(Number(pendingRefundsPaise) / 100)}) blocks settlement`;
    } else if (
      order.status === OrderStatus.DISPUTED ||
      openDisputesCount > 0 ||
      openExceptionsCount > 0
    ) {
      targetStatus = EarningEligibilityStatus.BLOCKED_DISPUTE;
      eligibilityReason =
        openDisputesCount > 0
          ? "Active order dispute blocks earning release"
          : openExceptionsCount > 0
            ? "Unresolved shipment exception blocks earning release"
            : "Disputed order state blocks earning release";
    } else if (hasBlockedShipmentReturn) {
      targetStatus = EarningEligibilityStatus.BLOCKED_DISPUTE;
      eligibilityReason = "Returned or return-initiated shipment requires admin review before release";
    } else if (order.status === OrderStatus.CANCELLED) {
      targetStatus = EarningEligibilityStatus.BLOCKED_REFUND;
      eligibilityReason = "Cancelled order cannot release farmer earnings";
    } else if (order.status !== OrderStatus.DELIVERED) {
      targetStatus = EarningEligibilityStatus.PENDING_ELIGIBILITY;
      eligibilityReason = `Order is in ${order.status} status (must be DELIVERED)`;
    } else if (order.farmerProfile.verificationStatus !== VerificationStatus.VERIFIED) {
      targetStatus = EarningEligibilityStatus.PENDING_ELIGIBILITY;
      eligibilityReason = "Farmer profile KYC is not VERIFIED";
    } else {
      targetStatus = EarningEligibilityStatus.ELIGIBLE;
      eligibilityReason = "Order delivered, payment authoritatively captured, zero disputes or pending refunds";
    }

    const grossShares = allocateItemGrossAmounts(payment.capturedAmountPaise, order.items);
    const refundShares = allocateItemGrossAmounts(processedRefundsPaise, order.items);
    const feeBaseShares = order.items;

    const syncedRows = [];
    let newlyEligibleTotalPaise = 0n;

    for (const item of feeBaseShares) {
      const existing = order.earnings.find(
        (e) => e.entryType === EarningEntryType.ORDER_PROCEEDS && e.purchaseOrderItemId === item.id
      );

      const gross = grossShares.get(item.id) ?? 0n;
      const refundDed = refundShares.get(item.id) ?? 0n;
      const postRefundGross = gross > refundDed ? gross - refundDed : 0n;
      const fee = bps > 0n ? (postRefundGross * bps) / 10000n : 0n;
      const net = postRefundGross > fee ? postRefundGross - fee : 0n;

      if (!existing) {
        if (gross <= 0n) continue;
        const created = await tx.farmerEarning.create({
          data: {
            earningNumber: generatePaymentCode("ERN"),
            entryType: EarningEntryType.ORDER_PROCEEDS,
            farmerProfileId: order.farmerProfileId,
            purchaseOrderId: order.id,
            purchaseOrderItemId: item.id,
            paymentId: payment.id,
            grossAmountPaise: gross,
            refundDeductionPaise: refundDed,
            platformFeePaise: fee,
            otherDeductionsPaise: 0n,
            netPayablePaise: net,
            feePolicyStatus: policy.feePolicyStatus,
            platformFeeBps: policy.platformFeeBps,
            currency: "INR",
            eligibilityStatus: targetStatus,
            eligibilityReason,
            eligibleAt: targetStatus === EarningEligibilityStatus.ELIGIBLE ? new Date() : null,
            auditReference: `PO:${order.orderNumber}`,
          },
        });
        if (targetStatus === EarningEligibilityStatus.ELIGIBLE) {
          newlyEligibleTotalPaise += net;
        }
        syncedRows.push(created);
        continue;
      }

      // Preserve SETTLED or RESERVED_IN_SETTLEMENT earnings — never silently overwrite settled ledger rows!
      if (
        existing.eligibilityStatus === EarningEligibilityStatus.SETTLED ||
        existing.eligibilityStatus === EarningEligibilityStatus.RESERVED_IN_SETTLEMENT
      ) {
        syncedRows.push(existing);
        continue;
      }

      // Do not reverse an already ELIGIBLE entry without an explicit AuditLog
      const becameEligible =
        existing.eligibilityStatus !== EarningEligibilityStatus.ELIGIBLE &&
        targetStatus === EarningEligibilityStatus.ELIGIBLE;
      const reversedFromEligible =
        existing.eligibilityStatus === EarningEligibilityStatus.ELIGIBLE &&
        targetStatus !== EarningEligibilityStatus.ELIGIBLE;

      const updated = await tx.farmerEarning.update({
        where: { id: existing.id },
        data: {
          refundDeductionPaise: refundDed,
          platformFeePaise: fee,
          netPayablePaise: net > existing.otherDeductionsPaise ? net - existing.otherDeductionsPaise : 0n,
          eligibilityStatus: targetStatus,
          eligibilityReason,
          eligibleAt:
            targetStatus === EarningEligibilityStatus.ELIGIBLE
              ? existing.eligibleAt ?? new Date()
              : existing.eligibleAt,
        },
      });

      if (becameEligible) {
        newlyEligibleTotalPaise += updated.netPayablePaise;
      }
      if (reversedFromEligible) {
        await tx.auditLog.create({
          data: {
            actorId: actorId ?? null,
            action: "FARMER_EARNING_ELIGIBILITY_BLOCKED",
            resource: "FarmerEarning",
            resourceId: updated.id,
            metadata: {
              earningNumber: updated.earningNumber,
              previousStatus: existing.eligibilityStatus,
              newStatus: targetStatus,
              reason: eligibilityReason,
            },
          },
        });
      }
      syncedRows.push(updated);
    }

    if (newlyEligibleTotalPaise > 0n) {
      await Promise.all([
        createNotification(tx, {
          userId: order.farmerProfile.userId,
          type: NotificationType.EARNING_ELIGIBLE,
          title: `Earnings Eligible for ${order.orderNumber}`,
          message: `Net proceeds of ${formatINR(Number(newlyEligibleTotalPaise) / 100)} from ${order.orderNumber} are now eligible for settlement.`,
          entityType: "PurchaseOrder",
          entityId: order.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: actorId ?? null,
            action: "FARMER_EARNINGS_ELIGIBLE",
            resource: "PurchaseOrder",
            resourceId: order.id,
            metadata: {
              orderNumber: order.orderNumber,
              newlyEligibleTotalPaise: newlyEligibleTotalPaise.toString(),
              feePolicyStatus: policy.feePolicyStatus,
            },
          },
        }),
      ]);
    }

    return {
      evaluated: true,
      eligibilityStatus: targetStatus,
      eligibilityReason,
      earnings: syncedRows.map(sanitizeEarningRow),
    };
  };

  return externalTx ? runInTx(externalTx) : prisma.$transaction(runInTx);
}

/**
 * Syncs all captured orders belonging to a farmer (safe, idempotent) before displaying workspace totals.
 */
export async function syncAllOrdersForFarmer(farmerProfileId: string, actorId?: string | null) {
  const capturedOrders = await prisma.purchaseOrder.findMany({
    where: {
      farmerProfileId,
      payments: {
        some: {
          capturedAmountPaise: { gt: 0n },
        },
      },
    },
    select: { id: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  for (const ord of capturedOrders) {
    await evaluateAndSyncOrderEarnings(ord.id, actorId);
  }
}

export async function getFarmerEarningsWorkspace(
  requesterId: string,
  requesterRole: UserRole,
  targetFarmerProfileId?: string
) {
  if (requesterRole !== UserRole.FARMER && requesterRole !== UserRole.ADMIN) {
    throw new AppError("Only Farmers and Admins can access farmer earnings", 403, "FORBIDDEN");
  }

  const profile =
    requesterRole === UserRole.FARMER
      ? await prisma.farmerProfile.findUnique({ where: { userId: requesterId } })
      : targetFarmerProfileId
        ? await prisma.farmerProfile.findUnique({ where: { id: targetFarmerProfileId } })
        : null;

  if (!profile) {
    throw new AppError("Farmer profile not found", 404, "PROFILE_NOT_FOUND");
  }

  await syncAllOrdersForFarmer(profile.id, requesterId);

  const [earnings, settlements, bankAccounts, adjustments] = await Promise.all([
    prisma.farmerEarning.findMany({
      where: { farmerProfileId: profile.id },
      include: {
        purchaseOrder: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            deliveredAt: true,
            totalAmountPaise: true,
          },
        },
        purchaseOrderItem: {
          select: {
            id: true,
            milletType: true,
            varietyName: true,
            quantity: true,
            weightUnit: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.farmerSettlement.findMany({
      where: { farmerProfileId: profile.id },
      include: {
        bankAccount: true,
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.farmerBankAccount.findMany({
      where: { farmerProfileId: profile.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    }),
    prisma.financialAdjustment.findMany({
      where: { farmerProfileId: profile.id },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  let totalGrossPaise = 0n;
  let totalDeductionsPaise = 0n;
  let totalNetPayablePaise = 0n;
  let availableForSettlementPaise = 0n;
  let blockedOrPendingEligibilityPaise = 0n;

  for (const e of earnings) {
    if (e.eligibilityStatus === EarningEligibilityStatus.REVERSED) {
      totalGrossPaise += e.grossAmountPaise;
      totalDeductionsPaise += e.refundDeductionPaise + e.platformFeePaise + e.otherDeductionsPaise;
      continue;
    }
    totalGrossPaise += e.grossAmountPaise;
    totalDeductionsPaise += e.refundDeductionPaise + e.platformFeePaise + e.otherDeductionsPaise;
    totalNetPayablePaise += e.netPayablePaise;

    if (e.eligibilityStatus === EarningEligibilityStatus.ELIGIBLE && !e.settlementId) {
      availableForSettlementPaise += e.netPayablePaise;
    } else if (
      e.eligibilityStatus === EarningEligibilityStatus.PENDING_ELIGIBILITY ||
      e.eligibilityStatus === EarningEligibilityStatus.BLOCKED_DISPUTE ||
      e.eligibilityStatus === EarningEligibilityStatus.BLOCKED_REFUND
    ) {
      blockedOrPendingEligibilityPaise += e.netPayablePaise;
    }
  }

  let pendingSettlementPaise = 0n;
  let processingSettlementPaise = 0n;
  let completedSettlementPaise = 0n;
  let failedSettlementPaise = 0n;

  for (const s of settlements) {
    if (s.settlementStatus === SettlementStatus.PENDING || s.settlementStatus === SettlementStatus.APPROVED || s.settlementStatus === SettlementStatus.ON_HOLD) {
      pendingSettlementPaise += s.netAmountPaise;
    } else if (s.settlementStatus === SettlementStatus.PROCESSING) {
      processingSettlementPaise += s.netAmountPaise;
    } else if (s.settlementStatus === SettlementStatus.COMPLETED) {
      completedSettlementPaise += s.netAmountPaise;
    } else if (s.settlementStatus === SettlementStatus.FAILED) {
      failedSettlementPaise += s.netAmountPaise;
    }
  }

  return {
    farmerProfile: {
      id: profile.id,
      farmOrFpoName: profile.farmOrFpoName,
      verificationStatus: profile.verificationStatus,
    },
    feePolicy: getFeePolicyMetadata(),
    metrics: {
      totalGrossPaise: totalGrossPaise.toString(),
      totalDeductionsPaise: totalDeductionsPaise.toString(),
      totalNetPayablePaise: totalNetPayablePaise.toString(),
      availableForSettlementPaise: availableForSettlementPaise.toString(),
      blockedOrPendingEligibilityPaise: blockedOrPendingEligibilityPaise.toString(),
      pendingSettlementPaise: pendingSettlementPaise.toString(),
      processingSettlementPaise: processingSettlementPaise.toString(),
      completedSettlementPaise: completedSettlementPaise.toString(),
      failedSettlementPaise: failedSettlementPaise.toString(),
    },
    bankAccounts: bankAccounts.map(sanitizeBankAccount),
    earnings: earnings.map(sanitizeEarningRow),
    settlements: settlements.map((s) => ({
      id: s.id,
      settlementNumber: s.settlementNumber,
      grossAmountPaise: s.grossAmountPaise.toString(),
      platformFeePaise: s.platformFeePaise.toString(),
      deductionsPaise: s.deductionsPaise.toString(),
      netAmountPaise: s.netAmountPaise.toString(),
      currency: s.currency,
      settlementStatus: s.settlementStatus,
      payoutProvider: s.payoutProvider,
      payoutReference: s.payoutReference,
      utrNumber: s.utrNumber,
      holdReason: s.holdReason,
      rejectedReason: s.rejectedReason,
      failureReason: s.failureReason ? "Payout processing failure — under Admin review" : null,
      bankAccount: s.bankAccount ? sanitizeBankAccount(s.bankAccount) : null,
      createdAt: s.createdAt,
      approvedAt: s.approvedAt,
      submittedAt: s.submittedAt,
      completedAt: s.completedAt,
    })),
    adjustments: adjustments.map((a) => ({
      id: a.id,
      adjustmentNumber: a.adjustmentNumber,
      isCredit: a.isCredit,
      amountPaise: a.amountPaise.toString(),
      currency: a.currency,
      reason: a.reason,
      createdAt: a.createdAt,
    })),
  };
}
