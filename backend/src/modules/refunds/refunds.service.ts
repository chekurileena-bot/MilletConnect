import crypto from "node:crypto";
import {
  NotificationType,
  OrderStatus,
  PaymentGatewayProvider,
  PaymentStatus,
  PaymentTransactionType,
  Prisma,
  RefundAttemptStatus,
  RefundStatus,
  UserRole,
} from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { formatINR } from "../../utils/units";
import { createNotification } from "../notifications/notifications.service";
import {
  applyAuthoritativeRefundFailed,
  applyAuthoritativeRefundProcessed,
  generatePaymentCode,
  refundInclude,
  type RawRefund,
} from "../payments/payment-transitions";
import {
  defaultRazorpayAdapter,
  type PaymentGatewayAdapter,
} from "../payments/razorpay.adapter";

const COMMITTED_REFUND_STATUSES: RefundStatus[] = [
  RefundStatus.CREATED,
  RefundStatus.PENDING_APPROVAL,
  RefundStatus.APPROVED,
  RefundStatus.PROCESSING,
  RefundStatus.PROCESSED,
];

const PENDING_IN_FLIGHT_STATUSES: RefundStatus[] = [
  RefundStatus.CREATED,
  RefundStatus.PENDING_APPROVAL,
  RefundStatus.APPROVED,
  RefundStatus.PROCESSING,
];

export const ORDER_STATUSES_ELIGIBLE_FOR_REFUND_AFTER_CAPTURE: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.READY_FOR_DISPATCH,
  OrderStatus.DISPATCHED,
  OrderStatus.IN_TRANSIT,
  OrderStatus.DELIVERED,
  OrderStatus.CANCELLED,
  OrderStatus.DISPUTED,
];

function generateRefundIdempotencyKey(): string {
  // Razorpay X-Refund-Idempotency requires concise <= 64 chars
  return `rfd_${crypto.randomBytes(16).toString("hex")}`;
}

export function getMakerCheckerConfigSummary() {
  const raw = env.REFUND_MAKER_CHECKER_THRESHOLD_PAISE ?? "0";
  return {
    explicitAdminApprovalRequiredForAll: true,
    selfApprovalBlocked: true,
    configurableSingleApprovalLimitPaise: raw,
  };
}

export function sanitizeRefundForRole(refund: RawRefund, requesterRole: UserRole) {
  const baseOrder = {
    id: refund.purchaseOrder.id,
    orderNumber: refund.purchaseOrder.orderNumber,
    status: refund.purchaseOrder.status,
    totalAmountInr: refund.purchaseOrder.totalAmountInr,
    totalAmountPaise: refund.purchaseOrder.totalAmountPaise.toString(),
    buyerOrganizationName: refund.purchaseOrder.buyerProfile.organizationName,
    farmerOrFpoName: refund.purchaseOrder.farmerProfile.farmOrFpoName,
  };

  if (requesterRole === UserRole.FARMER) {
    return {
      id: refund.id,
      refundNumber: refund.refundNumber,
      paymentId: refund.paymentId,
      purchaseOrderId: refund.purchaseOrderId,
      amountPaise: refund.amountPaise.toString(),
      currency: refund.currency,
      refundStatus: refund.refundStatus,
      reason: refund.reason,
      buyerMessage: refund.buyerMessage,
      requestedAt: refund.requestedAt,
      approvedAt: refund.approvedAt,
      processedAt: refund.processedAt,
      rejectedAt: refund.rejectedAt,
      purchaseOrder: baseOrder,
      attempts: [],
      transactions: [],
    };
  }

  const isAdmin = requesterRole === UserRole.ADMIN;

  return {
    id: refund.id,
    refundNumber: refund.refundNumber,
    paymentId: refund.paymentId,
    purchaseOrderId: refund.purchaseOrderId,
    orderDisputeId: refund.orderDisputeId,
    amountPaise: refund.amountPaise.toString(),
    currency: refund.currency,
    reason: refund.reason,
    ...(isAdmin ? { internalAdminNotes: refund.internalAdminNotes } : {}),
    buyerMessage: refund.buyerMessage,
    refundStatus: refund.refundStatus,
    gatewayRefundId: refund.gatewayRefundId,
    ...(isAdmin ? { idempotencyKey: refund.idempotencyKey } : {}),
    requestedBy: refund.requestedBy,
    approvedBy: refund.approvedBy,
    rejectedBy: refund.rejectedBy,
    rejectedReason: refund.rejectedReason,
    failureCode: refund.failureCode,
    failureReason: isAdmin ? refund.failureReason : refund.failureReason ? "Gateway refund failure — under admin review" : null,
    ...(isAdmin
      ? {
          reconciliationAttempts: refund.reconciliationAttempts,
          lastReconciledAt: refund.lastReconciledAt,
          lastReconciliationResult: refund.lastReconciliationResult,
          lastReconciliationError: refund.lastReconciliationError,
        }
      : {}),
    requestedAt: refund.requestedAt,
    approvedAt: refund.approvedAt,
    submittedAt: refund.submittedAt,
    processedAt: refund.processedAt,
    rejectedAt: refund.rejectedAt,
    updatedAt: refund.updatedAt,
    payment: {
      id: refund.payment.id,
      paymentNumber: refund.payment.paymentNumber,
      expectedAmountPaise: refund.payment.expectedAmountPaise.toString(),
      capturedAmountPaise: refund.payment.capturedAmountPaise.toString(),
      refundedAmountPaise: refund.payment.refundedAmountPaise.toString(),
      currency: refund.payment.currency,
      paymentStatus: refund.payment.paymentStatus,
      paidAt: refund.payment.paidAt,
    },
    purchaseOrder: baseOrder,
    orderDispute: refund.orderDispute,
    attempts: refund.attempts.map((a) => ({
      id: a.id,
      attemptNumber: a.attemptNumber,
      gatewayProvider: a.gatewayProvider,
      ...(isAdmin ? { gatewayRequestRef: a.gatewayRequestRef } : {}),
      gatewayRefundId: a.gatewayRefundId,
      attemptStatus: a.attemptStatus,
      retryCount: a.retryCount,
      ...(isAdmin ? { errorCategory: a.errorCategory } : {}),
      failureCode: a.failureCode,
      failureReason: isAdmin ? a.failureReason : null,
      attemptedAt: a.attemptedAt,
      completedAt: a.completedAt,
    })),
    transactions: refund.transactions.map((t) => ({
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

export async function computePaymentRefundBalances(
  tx: Prisma.TransactionClient,
  paymentId: string,
  capturedAmountPaise: bigint,
  excludeRefundId?: string
) {
  const activeOrDone = await tx.refund.findMany({
    where: {
      paymentId,
      ...(excludeRefundId ? { id: { not: excludeRefundId } } : {}),
      refundStatus: { in: COMMITTED_REFUND_STATUSES },
    },
    select: { amountPaise: true, refundStatus: true },
  });

  let committedTotalPaise = 0n;
  let pendingCommitmentPaise = 0n;
  let processedPaise = 0n;

  for (const r of activeOrDone) {
    committedTotalPaise += r.amountPaise;
    if (r.refundStatus === RefundStatus.PROCESSED) {
      processedPaise += r.amountPaise;
    } else if (PENDING_IN_FLIGHT_STATUSES.includes(r.refundStatus)) {
      pendingCommitmentPaise += r.amountPaise;
    }
  }

  const remainingRefundablePaise = capturedAmountPaise - committedTotalPaise;
  return {
    capturedAmountPaise,
    processedPaise,
    pendingCommitmentPaise,
    committedTotalPaise,
    remainingRefundablePaise: remainingRefundablePaise > 0n ? remainingRefundablePaise : 0n,
  };
}

export async function createRefundRequest(
  buyerUserId: string,
  paymentId: string,
  input: {
    amountPaise: number | string;
    reason: string;
    orderDisputeId?: string;
    idempotencyKey?: string;
  }
) {
  const requestedPaise = BigInt(input.amountPaise);
  if (requestedPaise <= 0n) {
    throw new AppError("Refund amount must be strictly positive", 400, "INVALID_REFUND_AMOUNT");
  }

  const cleanReason = input.reason.trim();
  const idempotencyKey = input.idempotencyKey?.trim() || generateRefundIdempotencyKey();

  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Payment" WHERE id = ${paymentId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Payment record not found", 404, "PAYMENT_NOT_FOUND");
    }

    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: {
        purchaseOrder: {
          include: {
            buyerProfile: { select: { userId: true, organizationName: true } },
          },
        },
      },
    });

    if (payment.purchaseOrder.buyerProfile.userId !== buyerUserId) {
      throw new AppError(
        "Only the owning buyer can request a refund for this payment",
        403,
        "FORBIDDEN"
      );
    }

    // Idempotent replay check
    if (input.idempotencyKey) {
      const existingByIdem = await tx.refund.findUnique({
        where: { idempotencyKey },
        include: refundInclude,
      });
      if (existingByIdem) {
        if (
          existingByIdem.paymentId !== payment.id ||
          existingByIdem.requestedById !== buyerUserId
        ) {
          throw new AppError(
            "Idempotency key is already bound to a different refund operation",
            409,
            "IDEMPOTENCY_CONFLICT"
          );
        }
        return { reused: true, refund: existingByIdem };
      }
    }

    if (
      payment.paymentStatus !== PaymentStatus.CAPTURED &&
      payment.paymentStatus !== PaymentStatus.PARTIALLY_REFUNDED
    ) {
      throw new AppError(
        `Refunds can only be requested for CAPTURED or PARTIALLY_REFUNDED payments (current: ${payment.paymentStatus})`,
        409,
        "PAYMENT_NOT_CAPTURED"
      );
    }

    if (payment.capturedAmountPaise <= 0n || !payment.capturedGatewayPaymentId) {
      throw new AppError(
        "Payment lacks authoritative gateway capture evidence for refund",
        409,
        "PAYMENT_CAPTURE_EVIDENCE_MISSING"
      );
    }

    if (!ORDER_STATUSES_ELIGIBLE_FOR_REFUND_AFTER_CAPTURE.includes(payment.purchaseOrder.status)) {
      throw new AppError(
        `Order in ${payment.purchaseOrder.status} state is not eligible for refund requests`,
        409,
        "ORDER_NOT_ELIGIBLE_FOR_REFUND"
      );
    }

    if (input.orderDisputeId) {
      const dispute = await tx.orderDispute.findUnique({
        where: { id: input.orderDisputeId },
      });
      if (!dispute || dispute.orderId !== payment.purchaseOrderId) {
        throw new AppError(
          "Dispute record not found on this purchase order",
          404,
          "DISPUTE_NOT_FOUND"
        );
      }
    }

    // Check duplicate active request with exact same amount & reason (guards double-click without client key)
    const duplicatePending = await tx.refund.findFirst({
      where: {
        paymentId: payment.id,
        refundStatus: { in: [RefundStatus.CREATED, RefundStatus.PENDING_APPROVAL] },
        amountPaise: requestedPaise,
        reason: cleanReason,
      },
      select: { id: true, refundNumber: true },
    });
    if (duplicatePending) {
      throw new AppError(
        `A matching refund request (${duplicatePending.refundNumber}) is already awaiting review`,
        409,
        "DUPLICATE_REFUND_REQUEST"
      );
    }

    const balances = await computePaymentRefundBalances(
      tx,
      payment.id,
      payment.capturedAmountPaise
    );

    if (requestedPaise > balances.remainingRefundablePaise) {
      throw new AppError(
        `Requested refund (${formatINR(Number(requestedPaise) / 100)}) exceeds remaining refundable balance (${formatINR(Number(balances.remainingRefundablePaise) / 100)})`,
        409,
        "INSUFFICIENT_REFUNDABLE_BALANCE"
      );
    }

    const created = await tx.refund.create({
      data: {
        refundNumber: generatePaymentCode("RFD"),
        paymentId: payment.id,
        purchaseOrderId: payment.purchaseOrderId,
        orderDisputeId: input.orderDisputeId ?? null,
        amountPaise: requestedPaise,
        currency: "INR",
        reason: cleanReason,
        refundStatus: RefundStatus.PENDING_APPROVAL,
        idempotencyKey,
        requestedById: buyerUserId,
      },
      include: refundInclude,
    });

    const admins = await tx.user.findMany({
      where: { role: UserRole.ADMIN, isActive: true },
      select: { id: true },
    });

    await Promise.all([
      ...admins.map((admin) =>
        createNotification(tx, {
          userId: admin.id,
          type: NotificationType.REFUND_REQUESTED,
          title: `Refund Request ${created.refundNumber} Submitted`,
          message: `${payment.purchaseOrder.buyerProfile.organizationName} requested ${formatINR(Number(requestedPaise) / 100)} refund for order ${payment.purchaseOrder.orderNumber}.`,
          entityType: "Refund",
          entityId: created.id,
        })
      ),
      tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: "REFUND_REQUESTED",
          resource: "Refund",
          resourceId: created.id,
          metadata: {
            refundNumber: created.refundNumber,
            paymentId: payment.id,
            purchaseOrderId: payment.purchaseOrderId,
            amountPaise: requestedPaise.toString(),
            orderDisputeId: input.orderDisputeId ?? null,
          },
        },
      }),
    ]);

    return { reused: false, refund: created };
  });

  return {
    reused: result.reused,
    refund: sanitizeRefundForRole(result.refund, UserRole.BUYER),
  };
}

export async function cancelBuyerRefundRequest(buyerUserId: string, refundId: string) {
  const updated = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Refund" WHERE id = ${refundId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Refund request not found", 404, "REFUND_NOT_FOUND");
    }

    const existing = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: refundInclude,
    });

    if (existing.requestedById !== buyerUserId) {
      throw new AppError("Only the requesting buyer can cancel this refund request", 403, "FORBIDDEN");
    }

    if (existing.refundStatus !== RefundStatus.PENDING_APPROVAL) {
      throw new AppError(
        `Only PENDING_APPROVAL refund requests can be cancelled (current: ${existing.refundStatus})`,
        409,
        "INVALID_REFUND_STATE"
      );
    }

    const saved = await tx.refund.update({
      where: { id: refundId },
      data: { refundStatus: RefundStatus.CANCELLED },
      include: refundInclude,
    });

    await tx.auditLog.create({
      data: {
        actorId: buyerUserId,
        action: "REFUND_CANCELLED_BY_BUYER",
        resource: "Refund",
        resourceId: saved.id,
        metadata: { refundNumber: saved.refundNumber },
      },
    });

    return saved;
  });

  return sanitizeRefundForRole(updated, UserRole.BUYER);
}

export async function listRefundsForActor(
  requesterId: string,
  requesterRole: UserRole,
  query: {
    status?: RefundStatus;
    orderId?: string;
    paymentId?: string;
    fromDate?: string;
    toDate?: string;
    page: number;
    limit: number;
  }
) {
  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    throw new AppError("Logistics partners cannot access refund records", 403, "FORBIDDEN");
  }

  const where: Prisma.RefundWhereInput = {};

  if (requesterRole === UserRole.BUYER) {
    where.purchaseOrder = { buyerProfile: { userId: requesterId } };
  } else if (requesterRole === UserRole.FARMER) {
    where.purchaseOrder = { farmerProfile: { userId: requesterId } };
  }

  if (query.status) where.refundStatus = query.status;
  if (query.orderId) where.purchaseOrderId = query.orderId;
  if (query.paymentId) where.paymentId = query.paymentId;
  if (query.fromDate || query.toDate) {
    where.requestedAt = {
      ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
      ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [total, rows] = await Promise.all([
    prisma.refund.count({ where }),
    prisma.refund.findMany({
      where,
      include: refundInclude,
      orderBy: { requestedAt: "desc" },
      skip,
      take: query.limit,
    }),
  ]);

  return {
    refunds: rows.map((r) => sanitizeRefundForRole(r, requesterRole)),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
    ...(requesterRole === UserRole.ADMIN
      ? { approvalPolicy: getMakerCheckerConfigSummary() }
      : {}),
  };
}

export async function getRefundDetailForActor(
  requesterId: string,
  requesterRole: UserRole,
  refundId: string
) {
  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    throw new AppError("Logistics partners cannot access refund records", 403, "FORBIDDEN");
  }

  const refund = await prisma.refund.findUnique({
    where: { id: refundId },
    include: refundInclude,
  });
  if (!refund) {
    throw new AppError("Refund request not found", 404, "REFUND_NOT_FOUND");
  }

  const isBuyerOwner =
    requesterRole === UserRole.BUYER &&
    refund.purchaseOrder.buyerProfile.userId === requesterId;
  const isFarmerOwner =
    requesterRole === UserRole.FARMER &&
    refund.purchaseOrder.farmerProfile.userId === requesterId;

  if (requesterRole !== UserRole.ADMIN && !isBuyerOwner && !isFarmerOwner) {
    throw new AppError("You are not authorized to access this refund record", 403, "FORBIDDEN");
  }

  const balances = await prisma.$transaction(async (tx) =>
    computePaymentRefundBalances(tx, refund.paymentId, refund.payment.capturedAmountPaise)
  );

  return {
    refund: sanitizeRefundForRole(refund, requesterRole),
    balances: {
      capturedAmountPaise: balances.capturedAmountPaise.toString(),
      processedPaise: balances.processedPaise.toString(),
      pendingCommitmentPaise: balances.pendingCommitmentPaise.toString(),
      remainingRefundablePaise: balances.remainingRefundablePaise.toString(),
    },
  };
}

export async function getOrderRefundsSummary(
  requesterId: string,
  requesterRole: UserRole,
  orderId: string
) {
  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    throw new AppError("Logistics partners cannot access order refund records", 403, "FORBIDDEN");
  }

  const order = await prisma.purchaseOrder.findUnique({
    where: { id: orderId },
    include: {
      buyerProfile: { select: { userId: true, organizationName: true } },
      farmerProfile: { select: { userId: true, farmOrFpoName: true } },
      disputes: {
        select: { id: true, reason: true, status: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      },
      payments: {
        orderBy: { createdAt: "desc" },
      },
      refunds: {
        include: refundInclude,
        orderBy: { requestedAt: "desc" },
      },
    },
  });

  if (!order) {
    throw new AppError("Purchase order not found", 404, "ORDER_NOT_FOUND");
  }

  const isBuyerOwner =
    requesterRole === UserRole.BUYER && order.buyerProfile.userId === requesterId;
  const isFarmerOwner =
    requesterRole === UserRole.FARMER && order.farmerProfile.userId === requesterId;

  if (requesterRole !== UserRole.ADMIN && !isBuyerOwner && !isFarmerOwner) {
    throw new AppError("You are not authorized to view refunds for this order", 403, "FORBIDDEN");
  }

  const capturedPayment =
    order.payments.find(
      (p) =>
        p.paymentStatus === PaymentStatus.CAPTURED ||
        p.paymentStatus === PaymentStatus.PARTIALLY_REFUNDED ||
        p.paymentStatus === PaymentStatus.REFUNDED
    ) ?? null;

  const balances = capturedPayment
    ? await prisma.$transaction(async (tx) =>
        computePaymentRefundBalances(tx, capturedPayment.id, capturedPayment.capturedAmountPaise)
      )
    : {
        capturedAmountPaise: 0n,
        processedPaise: 0n,
        pendingCommitmentPaise: 0n,
        committedTotalPaise: 0n,
        remainingRefundablePaise: 0n,
      };

  const canRequestRefund =
    isBuyerOwner &&
    capturedPayment !== null &&
    ORDER_STATUSES_ELIGIBLE_FOR_REFUND_AFTER_CAPTURE.includes(order.status) &&
    balances.remainingRefundablePaise > 0n;

  return {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      totalAmountInr: order.totalAmountInr,
      totalAmountPaise: order.totalAmountPaise.toString(),
    },
    refundablePayment: capturedPayment
      ? {
          id: capturedPayment.id,
          paymentNumber: capturedPayment.paymentNumber,
          paymentStatus: capturedPayment.paymentStatus,
          capturedAmountPaise: balances.capturedAmountPaise.toString(),
          refundedAmountPaise: balances.processedPaise.toString(),
          pendingRefundsPaise: balances.pendingCommitmentPaise.toString(),
          remainingRefundablePaise: balances.remainingRefundablePaise.toString(),
        }
      : null,
    canRequestRefund,
    disputes: requesterRole === UserRole.FARMER ? [] : order.disputes,
    refunds: order.refunds.map((r) => sanitizeRefundForRole(r, requesterRole)),
  };
}

export async function approveRefundRequest(
  adminUserId: string,
  refundId: string,
  input: { internalAdminNotes?: string; buyerMessage?: string }
) {
  const approved = await prisma.$transaction(async (tx) => {
    const pre = await tx.refund.findUnique({
      where: { id: refundId },
      select: { id: true, paymentId: true },
    });
    if (!pre) {
      throw new AppError("Refund request not found", 404, "REFUND_NOT_FOUND");
    }

    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${pre.paymentId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${pre.id} FOR UPDATE`;

    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: refundInclude,
    });

    if (refund.requestedById === adminUserId) {
      throw new AppError(
        "Maker-checker control: requester cannot approve their own refund request",
        403,
        "SELF_APPROVAL_FORBIDDEN"
      );
    }

    if (refund.refundStatus !== RefundStatus.PENDING_APPROVAL) {
      throw new AppError(
        `Cannot approve refund in '${refund.refundStatus}' state`,
        409,
        "INVALID_REFUND_STATE"
      );
    }

    const otherBalances = await computePaymentRefundBalances(
      tx,
      refund.paymentId,
      refund.payment.capturedAmountPaise,
      refund.id
    );

    if (refund.amountPaise > otherBalances.remainingRefundablePaise) {
      throw new AppError(
        "Insufficient remaining captured balance to approve this refund request",
        409,
        "INSUFFICIENT_REFUNDABLE_BALANCE"
      );
    }

    const now = new Date();
    const updated = await tx.refund.update({
      where: { id: refund.id },
      data: {
        refundStatus: RefundStatus.APPROVED,
        approvedById: adminUserId,
        approvedAt: now,
        internalAdminNotes: input.internalAdminNotes?.trim() || refund.internalAdminNotes,
        buyerMessage: input.buyerMessage?.trim() || refund.buyerMessage,
      },
      include: refundInclude,
    });

    await Promise.all([
      createNotification(tx, {
        userId: updated.purchaseOrder.buyerProfile.userId,
        type: NotificationType.REFUND_APPROVED,
        title: `Refund ${updated.refundNumber} Approved`,
        message: `Your refund request of ${formatINR(Number(updated.amountPaise) / 100)} for order ${updated.purchaseOrder.orderNumber} has been approved and queued for gateway processing.`,
        entityType: "Refund",
        entityId: updated.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "REFUND_APPROVED",
          resource: "Refund",
          resourceId: updated.id,
          metadata: {
            refundNumber: updated.refundNumber,
            amountPaise: updated.amountPaise.toString(),
          },
        },
      }),
    ]);

    return updated;
  });

  return sanitizeRefundForRole(approved, UserRole.ADMIN);
}

export async function rejectRefundRequest(
  adminUserId: string,
  refundId: string,
  input: { rejectedReason: string; internalAdminNotes?: string }
) {
  const rejected = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Refund" WHERE id = ${refundId} FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new AppError("Refund request not found", 404, "REFUND_NOT_FOUND");
    }

    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: refundInclude,
    });

    if (
      refund.refundStatus !== RefundStatus.PENDING_APPROVAL &&
      refund.refundStatus !== RefundStatus.APPROVED
    ) {
      throw new AppError(
        `Cannot reject refund in '${refund.refundStatus}' state`,
        409,
        "INVALID_REFUND_STATE"
      );
    }

    const cleanRejectedReason = input.rejectedReason.trim();
    const now = new Date();
    const updated = await tx.refund.update({
      where: { id: refund.id },
      data: {
        refundStatus: RefundStatus.REJECTED,
        rejectedById: adminUserId,
        rejectedReason: cleanRejectedReason,
        buyerMessage: cleanRejectedReason,
        rejectedAt: now,
        internalAdminNotes: input.internalAdminNotes?.trim() || refund.internalAdminNotes,
      },
      include: refundInclude,
    });

    await Promise.all([
      createNotification(tx, {
        userId: updated.purchaseOrder.buyerProfile.userId,
        type: NotificationType.REFUND_REJECTED,
        title: `Refund ${updated.refundNumber} Rejected`,
        message: `Refund request for order ${updated.purchaseOrder.orderNumber} was declined: ${cleanRejectedReason}`,
        entityType: "Refund",
        entityId: updated.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "REFUND_REJECTED",
          resource: "Refund",
          resourceId: updated.id,
          metadata: {
            refundNumber: updated.refundNumber,
            rejectedReason: cleanRejectedReason,
          },
        },
      }),
    ]);

    return updated;
  });

  return sanitizeRefundForRole(rejected, UserRole.ADMIN);
}

export async function executeApprovedRefund(
  adminUserId: string,
  refundId: string,
  input: { confirmExecution: true; internalAdminNotes?: string },
  gateway: PaymentGatewayAdapter = defaultRazorpayAdapter
) {
  if (input.confirmExecution !== true) {
    throw new AppError("Explicit execution confirmation is required", 400, "CONFIRMATION_REQUIRED");
  }

  if (!gateway.isConfigured()) {
    throw new AppError(
      "Razorpay test credentials are not configured on the server.",
      503,
      "PAYMENT_GATEWAY_NOT_CONFIGURED"
    );
  }

  // Transaction 1: Atomically claim Refund (APPROVED or FAILED retry), allocate attempt & persist BEFORE calling gateway
  const claimed = await prisma.$transaction(async (tx) => {
    const pre = await tx.refund.findUnique({
      where: { id: refundId },
      select: { id: true, paymentId: true },
    });
    if (!pre) {
      throw new AppError("Refund request not found", 404, "REFUND_NOT_FOUND");
    }

    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${pre.paymentId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${pre.id} FOR UPDATE`;

    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: refundInclude,
    });

    if (
      refund.refundStatus !== RefundStatus.APPROVED &&
      refund.refundStatus !== RefundStatus.FAILED
    ) {
      throw new AppError(
        `Refund in '${refund.refundStatus}' state cannot be executed directly (must be APPROVED or FAILED for retry)`,
        409,
        "INVALID_REFUND_STATE"
      );
    }

    if (
      (refund.payment.paymentStatus !== PaymentStatus.CAPTURED &&
        refund.payment.paymentStatus !== PaymentStatus.PARTIALLY_REFUNDED) ||
      !refund.payment.capturedGatewayPaymentId
    ) {
      throw new AppError(
        "Parent payment is not in an authoritatively captured refundable state",
        409,
        "PAYMENT_NOT_CAPTURED"
      );
    }

    if (
      refund.payment.refundedAmountPaise + refund.amountPaise >
      refund.payment.capturedAmountPaise
    ) {
      throw new AppError(
        "Executing this refund would exceed the payment's captured amount",
        409,
        "REFUND_EXCEEDS_CAPTURED_BALANCE"
      );
    }

    const nextAttemptNumber = (refund.attempts[0]?.attemptNumber ?? 0) + 1;
    const gatewayRequestRef = `${refund.idempotencyKey}:att-${nextAttemptNumber}`;
    const now = new Date();

    const attempt = await tx.refundAttempt.create({
      data: {
        refundId: refund.id,
        attemptNumber: nextAttemptNumber,
        gatewayProvider: PaymentGatewayProvider.RAZORPAY,
        gatewayRequestRef,
        attemptStatus: RefundAttemptStatus.INITIATED,
        retryCount: Math.max(0, nextAttemptNumber - 1),
      },
    });

    await tx.refund.update({
      where: { id: refund.id },
      data: {
        refundStatus: RefundStatus.PROCESSING,
        submittedAt: refund.submittedAt ?? now,
        failureCode: null,
        failureReason: null,
        internalAdminNotes: input.internalAdminNotes?.trim() || refund.internalAdminNotes,
      },
    });

    if (nextAttemptNumber === 1) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.REFUND_INITIATED,
          paymentId: refund.paymentId,
          orderPaymentRecordId: refund.purchaseOrder.paymentRecord?.id ?? null,
          refundId: refund.id,
          amountPaise: refund.amountPaise,
          currency: "INR",
          gatewayRef: gatewayRequestRef,
          actorId: adminUserId,
          remarks: `Refund ${refund.refundNumber} submitted to Razorpay (key: ${refund.idempotencyKey})`,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: nextAttemptNumber === 1 ? "REFUND_EXECUTION_STARTED" : "REFUND_EXECUTION_RETRIED",
        resource: "Refund",
        resourceId: refund.id,
        metadata: {
          refundNumber: refund.refundNumber,
          attemptNumber: nextAttemptNumber,
          idempotencyKey: refund.idempotencyKey,
        },
      },
    });

    return {
      refund,
      attemptId: attempt.id,
      gatewayPaymentId: refund.payment.capturedGatewayPaymentId,
    };
  });

  // Step 2: Call Razorpay Refund API outside DB lock with SAME persisted idempotencyKey
  try {
    const gwRefund = await gateway.createGatewayRefund({
      gatewayPaymentId: claimed.gatewayPaymentId,
      amountPaise: claimed.refund.amountPaise,
      currency: "INR",
      receipt: claimed.refund.refundNumber,
      idempotencyKey: claimed.refund.idempotencyKey,
      notes: {
        milletconnect_refund_id: claimed.refund.id,
        payment_id: claimed.refund.paymentId,
        purchase_order_id: claimed.refund.purchaseOrderId,
      },
    });

    if (
      gwRefund.currency !== "INR" ||
      gwRefund.amountPaise !== claimed.refund.amountPaise ||
      gwRefund.paymentId !== claimed.gatewayPaymentId
    ) {
      await prisma.refund.update({
        where: { id: claimed.refund.id },
        data: {
          gatewayRefundId: gwRefund.id || null,
          lastReconciledAt: new Date(),
          lastReconciliationResult: "NEEDS_REVIEW",
          lastReconciliationError: `Gateway refund metadata mismatch (id=${gwRefund.id}, payment=${gwRefund.paymentId}, amount=${gwRefund.amountPaise.toString()} ${gwRefund.currency})`,
        },
      });
      throw new AppError(
        "Gateway refund response failed consistency verification; flagged for reconciliation.",
        422,
        "REFUND_VERIFICATION_MISMATCH"
      );
    }

    if (gwRefund.status === "processed") {
      const processed = await applyAuthoritativeRefundProcessed({
        refundId: claimed.refund.id,
        gatewayRefundId: gwRefund.id,
        gatewayPaymentId: gwRefund.paymentId,
        amountPaise: gwRefund.amountPaise,
        currency: gwRefund.currency,
        acquirerRrn: gwRefund.acquirerRrn,
        actorId: adminUserId,
        sourceLabel: "GATEWAY_EXECUTE",
      });
      return {
        gatewayUncertain: false,
        refund: sanitizeRefundForRole(processed.refund, UserRole.ADMIN),
      };
    }

    if (gwRefund.status === "failed") {
      const failed = await applyAuthoritativeRefundFailed({
        refundId: claimed.refund.id,
        gatewayRefundId: gwRefund.id,
        gatewayPaymentId: gwRefund.paymentId,
        amountPaise: gwRefund.amountPaise,
        currency: gwRefund.currency,
        failureCode: "GATEWAY_REFUND_FAILED",
        failureReason: "Razorpay returned failed refund status on creation",
        errorCategory: "GATEWAY_FAILED",
        actorId: adminUserId,
        sourceLabel: "GATEWAY_EXECUTE",
      });
      return {
        gatewayUncertain: false,
        refund: sanitizeRefundForRole(failed.refund, UserRole.ADMIN),
      };
    }

    // Gateway returned "pending" (normal asynchronous settlement): remain in PROCESSING until webhook/reconcile confirms
    const processing = await prisma.$transaction(async (tx) => {
      await tx.refundAttempt.update({
        where: { id: claimed.attemptId },
        data: {
          gatewayRefundId: gwRefund.id,
          attemptStatus: RefundAttemptStatus.PROCESSING,
        },
      });
      const updated = await tx.refund.update({
        where: { id: claimed.refund.id },
        data: {
          refundStatus: RefundStatus.PROCESSING,
          gatewayRefundId: gwRefund.id,
          lastReconciliationResult: "AWAITING_GATEWAY_SETTLEMENT",
        },
        include: refundInclude,
      });

      const existingProcessingNotif = await tx.notification.findFirst({
        where: {
          userId: updated.purchaseOrder.buyerProfile.userId,
          type: NotificationType.REFUND_PROCESSING,
          entityId: updated.id,
        },
        select: { id: true },
      });

      if (!existingProcessingNotif) {
        await createNotification(tx, {
          userId: updated.purchaseOrder.buyerProfile.userId,
          type: NotificationType.REFUND_PROCESSING,
          title: `Refund ${updated.refundNumber} Processing`,
          message: `Your refund of ${formatINR(Number(updated.amountPaise) / 100)} has been submitted to Razorpay (${gwRefund.id}) and is processing.`,
          entityType: "Refund",
          entityId: updated.id,
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "REFUND_GATEWAY_PENDING",
          resource: "Refund",
          resourceId: updated.id,
          metadata: { gatewayRefundId: gwRefund.id },
        },
      });

      return updated;
    });

    return {
      gatewayUncertain: false,
      refund: sanitizeRefundForRole(processing, UserRole.ADMIN),
    };
  } catch (err) {
    // CRITICAL SAFETY: On gateway timeout (504) or transient 502/503, NEVER issue a second refund blindly.
    // Keep Refund in PROCESSING so reconciliation queries Razorpay before any retry is permitted.
    const isTransient =
      err instanceof AppError &&
      (err.statusCode === 504 || err.statusCode === 502 || err.statusCode === 503);
    const errMsg = err instanceof Error ? err.message.slice(0, 480) : "Unknown gateway refund error";
    const errCode = err instanceof AppError ? err.code : "GATEWAY_REFUND_ERROR";

    if (isTransient) {
      await prisma.$transaction(async (tx) => {
        await tx.refundAttempt.update({
          where: { id: claimed.attemptId },
          data: {
            attemptStatus: RefundAttemptStatus.PROCESSING,
            errorCategory: "TRANSIENT",
            failureCode: errCode,
            failureReason: errMsg,
          },
        });
        await tx.refund.update({
          where: { id: claimed.refund.id },
          data: {
            refundStatus: RefundStatus.PROCESSING,
            failureCode: errCode,
            failureReason: errMsg,
            lastReconciliationResult: "UNCERTAIN_TIMEOUT_RECONCILE_REQUIRED",
            lastReconciliationError: errMsg,
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: adminUserId,
            action: "REFUND_GATEWAY_UNCERTAIN",
            resource: "Refund",
            resourceId: claimed.refund.id,
            metadata: { errorCode: errCode, error: errMsg },
          },
        });
      });

      const latest = await prisma.refund.findUniqueOrThrow({
        where: { id: claimed.refund.id },
        include: refundInclude,
      });

      return {
        gatewayUncertain: true,
        refund: sanitizeRefundForRole(latest, UserRole.ADMIN),
      };
    }

    if (err instanceof AppError && err.code === "REFUND_VERIFICATION_MISMATCH") {
      throw err;
    }

    // Permanent validation rejection from gateway -> transition cleanly to FAILED (retriable if corrected or rejectable)
    await applyAuthoritativeRefundFailed({
      refundId: claimed.refund.id,
      gatewayPaymentId: claimed.gatewayPaymentId,
      failureCode: errCode,
      failureReason: errMsg,
      errorCategory: "PERMANENT_VALIDATION",
      actorId: adminUserId,
      sourceLabel: "GATEWAY_EXECUTE",
    });

    throw err;
  }
}
