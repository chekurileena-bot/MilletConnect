import crypto from "node:crypto";
import {
  EarningEligibilityStatus,
  NotificationType,
  PaymentAttemptStatus,
  PaymentStatus,
  PaymentTransactionType,
  PayoutAttemptStatus,
  Prisma,
  RefundAttemptStatus,
  RefundStatus,
  SettlementStatus,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { formatINR } from "../../utils/units";
import { createNotification } from "../notifications/notifications.service";

export function generatePaymentCode(prefix: string): string {
  const year = new Date().getFullYear();
  const hex = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `${prefix}-${year}-${hex}`;
}

export const paymentInclude = {
  purchaseOrder: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      subtotalInr: true,
      taxInr: true,
      platformChargeInr: true,
      totalAmountInr: true,
      totalAmountPaise: true,
      buyerProfile: {
        select: {
          id: true,
          userId: true,
          organizationName: true,
        },
      },
      farmerProfile: {
        select: {
          id: true,
          userId: true,
          farmOrFpoName: true,
        },
      },
      paymentRecord: true,
      items: {
        select: {
          id: true,
          milletType: true,
          varietyName: true,
          quantity: true,
          weightUnit: true,
          lineTotalInr: true,
        },
      },
    },
  },
  attempts: {
    orderBy: { attemptNumber: "desc" as const },
  },
  transactions: {
    orderBy: { createdAt: "desc" as const },
  },
} satisfies Prisma.PaymentInclude;

export type RawPayment = Prisma.PaymentGetPayload<{ include: typeof paymentInclude }>;

function isSettledStatus(status: PaymentStatus): boolean {
  return (
    status === PaymentStatus.CAPTURED ||
    status === PaymentStatus.PARTIALLY_REFUNDED ||
    status === PaymentStatus.REFUNDED
  );
}

export interface CaptureTransitionInput {
  paymentId: string;
  attemptId?: string | null;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amountPaise: bigint;
  currency: string;
  paymentMethod?: string | null;
  webhookEventId?: string | null;
  actorId?: string | null;
  sourceLabel: "CHECKOUT_VERIFY" | "WEBHOOK" | "RECONCILIATION";
}

export async function applyAuthoritativeCapture(
  input: CaptureTransitionInput,
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${input.paymentId} FOR UPDATE`;

    const fresh = await tx.payment.findUniqueOrThrow({
      where: { id: input.paymentId },
      include: paymentInclude,
    });

    if (input.currency !== "INR" || input.amountPaise !== fresh.expectedAmountPaise) {
      throw new AppError(
        `Authoritative capture amount or currency mismatch (expected ${fresh.expectedAmountPaise.toString()} INR, got ${input.amountPaise.toString()} ${input.currency})`,
        422,
        "PAYMENT_VERIFICATION_MISMATCH"
      );
    }

    const matchingAttempt =
      (input.attemptId ? fresh.attempts.find((a) => a.id === input.attemptId) : null) ??
      fresh.attempts.find((a) => a.gatewayOrderId === input.gatewayOrderId) ??
      null;

    if (!matchingAttempt) {
      throw new AppError(
        "Gateway order reference does not match any attempt for this payment",
        400,
        "GATEWAY_ORDER_MISMATCH"
      );
    }

    if (isSettledStatus(fresh.paymentStatus)) {
      if (fresh.capturedGatewayPaymentId === input.gatewayPaymentId) {
        await tx.payment.update({
          where: { id: fresh.id },
          data: {
            lastReconciledAt: new Date(),
            lastReconciliationResult: "ALREADY_CAPTURED",
            lastReconciliationError: null,
          },
        });
        return { applied: false, alreadyCaptured: true, payment: fresh };
      }
      throw new AppError(
        "Duplicate capture attempt rejected: payment was already captured under another gateway transaction",
        409,
        "DUPLICATE_CAPTURE_PREVENTED"
      );
    }

    const existingCaptureTxn = await tx.paymentTransaction.findFirst({
      where: {
        paymentId: fresh.id,
        transactionType: PaymentTransactionType.PAYMENT_CAPTURED,
      },
      select: { id: true },
    });

    const now = new Date();

    await tx.paymentAttempt.update({
      where: { id: matchingAttempt.id },
      data: {
        gatewayPaymentId: input.gatewayPaymentId,
        attemptStatus: PaymentAttemptStatus.CAPTURED,
        failureCode: null,
        failureReason: null,
        completedAt: now,
      },
    });

    await tx.payment.update({
      where: { id: fresh.id },
      data: {
        paymentStatus: PaymentStatus.CAPTURED,
        capturedAmountPaise: fresh.expectedAmountPaise,
        capturedGatewayPaymentId: input.gatewayPaymentId,
        activeGatewayOrderId: input.gatewayOrderId,
        paymentMethod: input.paymentMethod ?? fresh.paymentMethod,
        paidAt: fresh.paidAt ?? now,
        lastReconciledAt: now,
        lastReconciliationResult: `CAPTURED_VIA_${input.sourceLabel}`,
        lastReconciliationError: null,
      },
    });

    if (!existingCaptureTxn) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.PAYMENT_CAPTURED,
          paymentId: fresh.id,
          paymentAttemptId: matchingAttempt.id,
          orderPaymentRecordId: fresh.purchaseOrder.paymentRecord?.id ?? null,
          webhookEventId: input.webhookEventId ?? null,
          amountPaise: fresh.expectedAmountPaise,
          currency: "INR",
          gatewayRef: input.gatewayPaymentId,
          actorId: input.actorId ?? null,
          remarks: `Authoritative capture confirmed via ${input.sourceLabel} (${input.paymentMethod || "razorpay"})`,
        },
      });
    }

    if (
      fresh.purchaseOrder.paymentRecord &&
      fresh.purchaseOrder.paymentRecord.status !== "PAID"
    ) {
      await tx.orderPaymentRecord.update({
        where: { id: fresh.purchaseOrder.paymentRecord.id },
        data: {
          status: "PAID",
          notes: `100% payment captured via Razorpay (${fresh.paymentNumber}).`,
        },
      });
    }

    await Promise.all([
      createNotification(tx, {
        userId: fresh.purchaseOrder.buyerProfile.userId,
        type: NotificationType.PAYMENT_CAPTURED,
        title: `Payment Confirmed for ${fresh.purchaseOrder.orderNumber}`,
        message: `Payment of ${formatINR(Number(fresh.expectedAmountPaise) / 100)} was captured successfully.`,
        entityType: "Payment",
        entityId: fresh.id,
      }),
      createNotification(tx, {
        userId: fresh.purchaseOrder.farmerProfile.userId,
        type: NotificationType.PAYMENT_CAPTURED,
        title: `Buyer Payment Received for ${fresh.purchaseOrder.orderNumber}`,
        message: `Full order payment for ${fresh.purchaseOrder.orderNumber} is confirmed by the payment gateway.`,
        entityType: "PurchaseOrder",
        entityId: fresh.purchaseOrderId,
      }),
      tx.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          action: "PAYMENT_CAPTURED",
          resource: "Payment",
          resourceId: fresh.id,
          metadata: {
            paymentNumber: fresh.paymentNumber,
            orderNumber: fresh.purchaseOrder.orderNumber,
            gatewayPaymentId: input.gatewayPaymentId,
            amountPaise: fresh.expectedAmountPaise.toString(),
            source: input.sourceLabel,
            webhookEventId: input.webhookEventId ?? null,
          },
        },
      }),
    ]);

    const updated = await tx.payment.findUniqueOrThrow({
      where: { id: fresh.id },
      include: paymentInclude,
    });
    return { applied: true, alreadyCaptured: false, payment: updated };
  };

  if (externalTx) {
    return runInTx(externalTx);
  }
  return prisma.$transaction(runInTx);
}

export interface AuthorizationTransitionInput {
  paymentId: string;
  attemptId?: string | null;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  paymentMethod?: string | null;
  markAuthorized: boolean;
  webhookEventId?: string | null;
  actorId?: string | null;
  sourceLabel: "CHECKOUT_VERIFY" | "WEBHOOK" | "RECONCILIATION";
  remarks?: string;
}

export async function applyAuthorizationOrPending(
  input: AuthorizationTransitionInput,
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${input.paymentId} FOR UPDATE`;

    const fresh = await tx.payment.findUniqueOrThrow({
      where: { id: input.paymentId },
      include: paymentInclude,
    });

    // Out-of-order protection: never downgrade a settled payment back to AUTHORIZED/PENDING
    if (isSettledStatus(fresh.paymentStatus)) {
      return { applied: false, ignoredOutOfOrder: true, payment: fresh };
    }

    const matchingAttempt =
      (input.attemptId ? fresh.attempts.find((a) => a.id === input.attemptId) : null) ??
      fresh.attempts.find((a) => a.gatewayOrderId === input.gatewayOrderId) ??
      null;

    if (!matchingAttempt) {
      throw new AppError("Gateway order reference does not match payment", 400, "GATEWAY_ORDER_MISMATCH");
    }

    const targetAttemptStatus = input.markAuthorized
      ? PaymentAttemptStatus.AUTHORIZED
      : PaymentAttemptStatus.PENDING_GATEWAY;
    const targetPaymentStatus =
      input.markAuthorized || fresh.paymentStatus === PaymentStatus.AUTHORIZED
        ? PaymentStatus.AUTHORIZED
        : PaymentStatus.PENDING;

    const alreadyAuthorized = fresh.paymentStatus === PaymentStatus.AUTHORIZED;
    const now = new Date();

    await tx.paymentAttempt.update({
      where: { id: matchingAttempt.id },
      data: {
        gatewayPaymentId: input.gatewayPaymentId,
        attemptStatus:
          matchingAttempt.attemptStatus === PaymentAttemptStatus.AUTHORIZED
            ? PaymentAttemptStatus.AUTHORIZED
            : targetAttemptStatus,
      },
    });

    await tx.payment.update({
      where: { id: fresh.id },
      data: {
        paymentStatus: targetPaymentStatus,
        paymentMethod: input.paymentMethod ?? fresh.paymentMethod,
        lastReconciledAt: now,
        lastReconciliationResult: input.markAuthorized
          ? `AUTHORIZED_PENDING_CAPTURE_${input.sourceLabel}`
          : `PENDING_CONFIRMATION_${input.sourceLabel}`,
        lastReconciliationError: null,
      },
    });

    if (input.markAuthorized) {
      const existingAuthTxn = await tx.paymentTransaction.findFirst({
        where: {
          paymentId: fresh.id,
          paymentAttemptId: matchingAttempt.id,
          transactionType: PaymentTransactionType.PAYMENT_AUTHORIZED,
        },
        select: { id: true },
      });
      if (!existingAuthTxn) {
        await tx.paymentTransaction.create({
          data: {
            transactionNumber: generatePaymentCode("TXN"),
            transactionType: PaymentTransactionType.PAYMENT_AUTHORIZED,
            paymentId: fresh.id,
            paymentAttemptId: matchingAttempt.id,
            orderPaymentRecordId: fresh.purchaseOrder.paymentRecord?.id ?? null,
            webhookEventId: input.webhookEventId ?? null,
            amountPaise: fresh.expectedAmountPaise,
            currency: "INR",
            gatewayRef: input.gatewayPaymentId,
            actorId: input.actorId ?? null,
            remarks: input.remarks || `Payment authorized (${input.sourceLabel}); awaiting capture`,
          },
        });
      }
    }

    if (
      fresh.purchaseOrder.paymentRecord &&
      fresh.purchaseOrder.paymentRecord.status !== "PAID"
    ) {
      await tx.orderPaymentRecord.update({
        where: { id: fresh.purchaseOrder.paymentRecord.id },
        data: {
          status: "PAYMENT_PENDING_VERIFICATION",
          notes:
            input.remarks ||
            "Payment authorized/pending capture; awaiting authoritative capture confirmation.",
        },
      });
    }

    if (!alreadyAuthorized) {
      await Promise.all([
        createNotification(tx, {
          userId: fresh.purchaseOrder.buyerProfile.userId,
          type: NotificationType.PAYMENT_VERIFICATION_PENDING,
          title: `Payment Verification Pending (${fresh.purchaseOrder.orderNumber})`,
          message:
            "Payment verification received. Awaiting final capture confirmation from Razorpay.",
          entityType: "Payment",
          entityId: fresh.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: input.actorId ?? null,
            action: input.markAuthorized
              ? "PAYMENT_AUTHORIZED_PENDING_CAPTURE"
              : "PAYMENT_CHECKOUT_SIGNATURE_VERIFIED_PENDING",
            resource: "Payment",
            resourceId: fresh.id,
            metadata: {
              source: input.sourceLabel,
              webhookEventId: input.webhookEventId ?? null,
            },
          },
        }),
      ]);
    }

    const updated = await tx.payment.findUniqueOrThrow({
      where: { id: fresh.id },
      include: paymentInclude,
    });
    return { applied: true, ignoredOutOfOrder: false, payment: updated };
  };

  if (externalTx) {
    return runInTx(externalTx);
  }
  return prisma.$transaction(runInTx);
}

export interface FailureTransitionInput {
  paymentId: string;
  attemptId?: string | null;
  gatewayOrderId: string;
  gatewayPaymentId?: string | null;
  failureCode?: string | null;
  failureReason?: string | null;
  webhookEventId?: string | null;
  actorId?: string | null;
  sourceLabel: "CHECKOUT_VERIFY" | "WEBHOOK" | "RECONCILIATION";
}

export async function applyAuthoritativeFailure(
  input: FailureTransitionInput,
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${input.paymentId} FOR UPDATE`;

    const fresh = await tx.payment.findUniqueOrThrow({
      where: { id: input.paymentId },
      include: paymentInclude,
    });

    // Never overwrite a previously confirmed CAPTURED or AUTHORIZED payment on a late failure event
    if (isSettledStatus(fresh.paymentStatus) || fresh.paymentStatus === PaymentStatus.AUTHORIZED) {
      return { applied: false, ignoredOutOfOrder: true, payment: fresh };
    }

    const matchingAttempt =
      (input.attemptId ? fresh.attempts.find((a) => a.id === input.attemptId) : null) ??
      fresh.attempts.find((a) => a.gatewayOrderId === input.gatewayOrderId) ??
      null;

    if (!matchingAttempt) {
      throw new AppError("Gateway order reference does not match payment", 400, "GATEWAY_ORDER_MISMATCH");
    }

    const now = new Date();
    const alreadyFailedAttempt = matchingAttempt.attemptStatus === PaymentAttemptStatus.FAILED;

    await tx.paymentAttempt.update({
      where: { id: matchingAttempt.id },
      data: {
        gatewayPaymentId: input.gatewayPaymentId ?? matchingAttempt.gatewayPaymentId,
        attemptStatus: PaymentAttemptStatus.FAILED,
        failureCode: input.failureCode || "GATEWAY_FAILED",
        failureReason: input.failureReason || "Gateway reported payment failure",
        completedAt: matchingAttempt.completedAt ?? now,
      },
    });

    // Only transition parent Payment to FAILED if this failed attempt is the active/latest attempt
    const isLatestAttempt =
      fresh.activeGatewayOrderId === input.gatewayOrderId ||
      fresh.attempts[0]?.id === matchingAttempt.id;

    if (isLatestAttempt) {
      await tx.payment.update({
        where: { id: fresh.id },
        data: {
          paymentStatus: PaymentStatus.FAILED,
          activeGatewayOrderId: null,
          lastReconciledAt: now,
          lastReconciliationResult: `FAILED_VIA_${input.sourceLabel}`,
          lastReconciliationError: input.failureReason || null,
        },
      });
    }

    const existingFailTxn = await tx.paymentTransaction.findFirst({
      where: {
        paymentId: fresh.id,
        paymentAttemptId: matchingAttempt.id,
        transactionType: PaymentTransactionType.PAYMENT_FAILED,
      },
      select: { id: true },
    });

    if (!existingFailTxn) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.PAYMENT_FAILED,
          paymentId: fresh.id,
          paymentAttemptId: matchingAttempt.id,
          orderPaymentRecordId: fresh.purchaseOrder.paymentRecord?.id ?? null,
          webhookEventId: input.webhookEventId ?? null,
          amountPaise: fresh.expectedAmountPaise,
          currency: "INR",
          gatewayRef: input.gatewayPaymentId ?? input.gatewayOrderId,
          actorId: input.actorId ?? null,
          remarks: input.failureReason || `Payment failed (${input.sourceLabel})`,
        },
      });
    }

    if (
      isLatestAttempt &&
      fresh.purchaseOrder.paymentRecord &&
      fresh.purchaseOrder.paymentRecord.status !== "PAID"
    ) {
      await tx.orderPaymentRecord.update({
        where: { id: fresh.purchaseOrder.paymentRecord.id },
        data: {
          status: "FAILED",
          notes: input.failureReason || "Gateway reported failed payment. Retry available.",
        },
      });
    }

    if (!alreadyFailedAttempt) {
      await Promise.all([
        createNotification(tx, {
          userId: fresh.purchaseOrder.buyerProfile.userId,
          type: NotificationType.PAYMENT_FAILED,
          title: `Payment Failed for ${fresh.purchaseOrder.orderNumber}`,
          message: "Your payment did not succeed. Please retry checkout from your order page.",
          entityType: "Payment",
          entityId: fresh.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: input.actorId ?? null,
            action: "PAYMENT_FAILED",
            resource: "Payment",
            resourceId: fresh.id,
            metadata: {
              source: input.sourceLabel,
              failureCode: input.failureCode ?? null,
              webhookEventId: input.webhookEventId ?? null,
            },
          },
        }),
      ]);
    }

    const updated = await tx.payment.findUniqueOrThrow({
      where: { id: fresh.id },
      include: paymentInclude,
    });
    return { applied: true, ignoredOutOfOrder: false, payment: updated };
  };

  if (externalTx) {
    return runInTx(externalTx);
  }
  return prisma.$transaction(runInTx);
}

export const settlementInclude = {
  farmerProfile: {
    select: {
      id: true,
      userId: true,
      farmOrFpoName: true,
      verificationStatus: true,
      state: true,
      district: true,
      user: { select: { id: true, fullName: true } },
    },
  },
  bankAccount: {
    select: {
      id: true,
      accountHolderName: true,
      bankName: true,
      ifscCode: true,
      accountNumberLast4: true,
      verificationStatus: true,
      payoutBeneficiaryId: true,
      verifiedAt: true,
    },
  },
  requestedBy: { select: { id: true, fullName: true, role: true } },
  approvedBy: { select: { id: true, fullName: true, role: true } },
  rejectedBy: { select: { id: true, fullName: true, role: true } },
  earnings: {
    include: {
      purchaseOrder: {
        select: { id: true, orderNumber: true, status: true, deliveredAt: true },
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
  lineItems: {
    orderBy: { createdAt: "asc" as const },
  },
  attempts: {
    orderBy: { attemptNumber: "desc" as const },
  },
  transactions: {
    orderBy: { createdAt: "desc" as const },
  },
} satisfies Prisma.FarmerSettlementInclude;

export type RawSettlement = Prisma.FarmerSettlementGetPayload<{ include: typeof settlementInclude }>;

export async function applyAuthoritativePayoutCompleted(
  input: {
    settlementId: string;
    payoutReference: string;
    amountPaise: bigint;
    currency: string;
    utrNumber?: string | null;
    webhookEventId?: string | null;
    actorId?: string | null;
    sourceLabel: "GATEWAY_EXECUTE" | "WEBHOOK" | "RECONCILIATION";
  },
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "FarmerSettlement" WHERE id = ${input.settlementId} FOR UPDATE`;
    const fresh = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: input.settlementId },
      include: settlementInclude,
    });

    if (input.currency !== "INR" || input.amountPaise !== fresh.netAmountPaise) {
      throw new AppError(
        `Authoritative payout amount/currency mismatch (expected ${fresh.netAmountPaise.toString()} INR, got ${input.amountPaise.toString()} ${input.currency})`,
        422,
        "PAYOUT_VERIFICATION_MISMATCH"
      );
    }

    if (fresh.payoutReference && fresh.payoutReference !== input.payoutReference) {
      throw new AppError(
        `Payout reference mismatch (stored=${fresh.payoutReference}, received=${input.payoutReference})`,
        422,
        "PAYOUT_REFERENCE_MISMATCH"
      );
    }

    if (fresh.settlementStatus === SettlementStatus.COMPLETED) {
      return { alreadyCompleted: true, settlement: fresh };
    }

    if (
      fresh.settlementStatus === SettlementStatus.REJECTED ||
      fresh.settlementStatus === SettlementStatus.CANCELLED
    ) {
      throw new AppError(
        `Cannot complete settlement in terminal '${fresh.settlementStatus}' state`,
        409,
        "INVALID_SETTLEMENT_STATE"
      );
    }

    const now = new Date();
    const latestAttempt = fresh.attempts[0] ?? null;
    if (latestAttempt) {
      await tx.payoutAttempt.update({
        where: { id: latestAttempt.id },
        data: {
          payoutReference: input.payoutReference,
          attemptStatus: PayoutAttemptStatus.PROCESSED,
          errorCategory: null,
          failureCode: null,
          failureReason: null,
          completedAt: latestAttempt.completedAt ?? now,
        },
      });
    }

    await tx.farmerSettlement.update({
      where: { id: fresh.id },
      data: {
        settlementStatus: SettlementStatus.COMPLETED,
        payoutReference: input.payoutReference,
        utrNumber: input.utrNumber ?? fresh.utrNumber,
        completedAt: now,
        submittedAt: fresh.submittedAt ?? now,
        failureCode: null,
        failureReason: null,
        lastReconciledAt: now,
        lastReconciliationResult: `COMPLETED_VIA_${input.sourceLabel}`,
        lastReconciliationError: null,
      },
    });

    // Lock and transition included earnings -> SETTLED
    await tx.farmerEarning.updateMany({
      where: { settlementId: fresh.id },
      data: { eligibilityStatus: EarningEligibilityStatus.SETTLED },
    });

    const existingCompletedTxn = await tx.paymentTransaction.findFirst({
      where: {
        settlementId: fresh.id,
        transactionType: PaymentTransactionType.SETTLEMENT_COMPLETED,
      },
      select: { id: true },
    });

    if (!existingCompletedTxn) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.SETTLEMENT_COMPLETED,
          settlementId: fresh.id,
          webhookEventId: input.webhookEventId ?? null,
          amountPaise: fresh.netAmountPaise,
          currency: "INR",
          gatewayRef: input.payoutReference,
          actorId: input.actorId ?? null,
          remarks: `Settlement ${fresh.settlementNumber} settled via ${input.sourceLabel}${input.utrNumber ? ` (UTR: ${input.utrNumber})` : ""}`,
        },
      });
    }

    await Promise.all([
      createNotification(tx, {
        userId: fresh.farmerProfile.userId,
        type: NotificationType.PAYOUT_COMPLETED,
        title: `Payout Completed (${fresh.settlementNumber})`,
        message: `Your net settlement of ${formatINR(Number(fresh.netAmountPaise) / 100)} has been settled by the payout provider${input.utrNumber ? ` (UTR: ${input.utrNumber})` : ""}.`,
        entityType: "FarmerSettlement",
        entityId: fresh.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          action: "SETTLEMENT_PAYOUT_COMPLETED",
          resource: "FarmerSettlement",
          resourceId: fresh.id,
          metadata: {
            settlementNumber: fresh.settlementNumber,
            netAmountPaise: fresh.netAmountPaise.toString(),
            payoutReference: input.payoutReference,
            utrNumber: input.utrNumber ?? null,
            source: input.sourceLabel,
            webhookEventId: input.webhookEventId ?? null,
          },
        },
      }),
    ]);

    const updated = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: fresh.id },
      include: settlementInclude,
    });
    return { alreadyCompleted: false, settlement: updated };
  };

  return externalTx ? runInTx(externalTx) : prisma.$transaction(runInTx);
}

export async function applyAuthoritativePayoutFailed(
  input: {
    settlementId: string;
    payoutReference?: string | null;
    amountPaise?: bigint | null;
    currency?: string | null;
    failureCode?: string | null;
    failureReason: string;
    isReversed?: boolean;
    errorCategory?: "TRANSIENT" | "PERMANENT_VALIDATION" | "GATEWAY_FAILED";
    webhookEventId?: string | null;
    actorId?: string | null;
    sourceLabel: "GATEWAY_EXECUTE" | "WEBHOOK" | "RECONCILIATION";
  },
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "FarmerSettlement" WHERE id = ${input.settlementId} FOR UPDATE`;
    const fresh = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: input.settlementId },
      include: settlementInclude,
    });

    if (
      (input.currency && input.currency !== "INR") ||
      (input.amountPaise !== undefined &&
        input.amountPaise !== null &&
        input.amountPaise !== fresh.netAmountPaise)
    ) {
      throw new AppError(
        "Payout failure amount or currency mismatch",
        422,
        "PAYOUT_VERIFICATION_MISMATCH"
      );
    }

    // Never downgrade already COMPLETED, REJECTED, or CANCELLED settlements
    if (
      fresh.settlementStatus === SettlementStatus.COMPLETED ||
      fresh.settlementStatus === SettlementStatus.REJECTED ||
      fresh.settlementStatus === SettlementStatus.CANCELLED
    ) {
      return { applied: false, ignoredOutOfOrder: true, settlement: fresh };
    }

    const now = new Date();
    const latestAttempt = fresh.attempts[0] ?? null;
    const alreadyFailedAttempt =
      fresh.settlementStatus === SettlementStatus.FAILED &&
      latestAttempt?.attemptStatus === PayoutAttemptStatus.FAILED;

    if (latestAttempt && latestAttempt.attemptStatus !== PayoutAttemptStatus.PROCESSED) {
      await tx.payoutAttempt.update({
        where: { id: latestAttempt.id },
        data: {
          payoutReference: input.payoutReference ?? latestAttempt.payoutReference,
          attemptStatus: input.isReversed
            ? PayoutAttemptStatus.REVERSED
            : PayoutAttemptStatus.FAILED,
          errorCategory: input.errorCategory ?? "GATEWAY_FAILED",
          failureCode: input.failureCode ?? null,
          failureReason: input.failureReason.slice(0, 480),
          completedAt: now,
        },
      });
    }

    await tx.farmerSettlement.update({
      where: { id: fresh.id },
      data: {
        settlementStatus: SettlementStatus.FAILED,
        payoutReference: input.payoutReference ?? fresh.payoutReference,
        failureCode: input.failureCode ?? null,
        failureReason: input.failureReason.slice(0, 480),
        lastReconciledAt: now,
        lastReconciliationResult: `FAILED_VIA_${input.sourceLabel}`,
        lastReconciliationError: input.failureReason.slice(0, 480),
      },
    });

    const existingFailTxn = latestAttempt
      ? await tx.paymentTransaction.findFirst({
          where: {
            settlementId: fresh.id,
            transactionType: PaymentTransactionType.SETTLEMENT_FAILED,
            gatewayRef: input.payoutReference ?? latestAttempt.gatewayRequestRef,
          },
          select: { id: true },
        })
      : null;

    if (!existingFailTxn) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.SETTLEMENT_FAILED,
          settlementId: fresh.id,
          webhookEventId: input.webhookEventId ?? null,
          amountPaise: fresh.netAmountPaise,
          currency: "INR",
          gatewayRef: input.payoutReference ?? latestAttempt?.gatewayRequestRef ?? fresh.settlementNumber,
          actorId: input.actorId ?? null,
          remarks: `Settlement ${fresh.settlementNumber} failed (${input.sourceLabel}): ${input.failureReason.slice(0, 300)}`,
        },
      });
    }

    if (!alreadyFailedAttempt) {
      await Promise.all([
        createNotification(tx, {
          userId: fresh.farmerProfile.userId,
          type: NotificationType.PAYOUT_FAILED,
          title: `Payout Issue (${fresh.settlementNumber})`,
          message: `Payout for settlement ${fresh.settlementNumber} failed (${input.failureCode || "GATEWAY_FAILED"}). Your earnings remain preserved while Admin reviews.`,
          entityType: "FarmerSettlement",
          entityId: fresh.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: input.actorId ?? null,
            action: "SETTLEMENT_PAYOUT_FAILED",
            resource: "FarmerSettlement",
            resourceId: fresh.id,
            metadata: {
              settlementNumber: fresh.settlementNumber,
              source: input.sourceLabel,
              failureCode: input.failureCode ?? null,
              webhookEventId: input.webhookEventId ?? null,
            },
          },
        }),
      ]);
    }

    const updated = await tx.farmerSettlement.findUniqueOrThrow({
      where: { id: fresh.id },
      include: settlementInclude,
    });
    return { applied: true, ignoredOutOfOrder: false, settlement: updated };
  };

  return externalTx ? runInTx(externalTx) : prisma.$transaction(runInTx);
}

export const refundInclude = {
  payment: {
    select: {
      id: true,
      paymentNumber: true,
      expectedAmountPaise: true,
      capturedAmountPaise: true,
      refundedAmountPaise: true,
      currency: true,
      paymentStatus: true,
      capturedGatewayPaymentId: true,
      paidAt: true,
    },
  },
  purchaseOrder: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      totalAmountInr: true,
      totalAmountPaise: true,
      buyerProfile: {
        select: {
          id: true,
          userId: true,
          organizationName: true,
        },
      },
      farmerProfile: {
        select: {
          id: true,
          userId: true,
          farmOrFpoName: true,
        },
      },
      paymentRecord: true,
    },
  },
  orderDispute: {
    select: {
      id: true,
      reason: true,
      status: true,
    },
  },
  requestedBy: {
    select: { id: true, fullName: true, role: true },
  },
  approvedBy: {
    select: { id: true, fullName: true, role: true },
  },
  rejectedBy: {
    select: { id: true, fullName: true, role: true },
  },
  attempts: {
    orderBy: { attemptNumber: "desc" as const },
  },
  transactions: {
    orderBy: { createdAt: "desc" as const },
  },
} satisfies Prisma.RefundInclude;

export type RawRefund = Prisma.RefundGetPayload<{ include: typeof refundInclude }>;

export interface RefundProcessedTransitionInput {
  refundId: string;
  gatewayRefundId: string;
  gatewayPaymentId: string;
  amountPaise: bigint;
  currency: string;
  acquirerRrn?: string | null;
  webhookEventId?: string | null;
  actorId?: string | null;
  sourceLabel: "GATEWAY_EXECUTE" | "WEBHOOK" | "RECONCILIATION";
}

export async function applyAuthoritativeRefundCreated(
  input: {
    refundId: string;
    gatewayRefundId: string;
    gatewayPaymentId: string;
    amountPaise: bigint;
    currency: string;
    webhookEventId?: string | null;
    actorId?: string | null;
  },
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${input.refundId} FOR UPDATE`;
    const fresh = await tx.refund.findUniqueOrThrow({
      where: { id: input.refundId },
      include: refundInclude,
    });

    if (
      input.currency !== "INR" ||
      input.amountPaise !== fresh.amountPaise ||
      (fresh.payment.capturedGatewayPaymentId &&
        input.gatewayPaymentId !== fresh.payment.capturedGatewayPaymentId)
    ) {
      throw new AppError(
        "Refund creation webhook does not match recorded refund payment, amount, or INR currency",
        422,
        "REFUND_VERIFICATION_MISMATCH"
      );
    }

    if (
      fresh.refundStatus === RefundStatus.PROCESSED ||
      fresh.refundStatus === RefundStatus.FAILED ||
      fresh.refundStatus === RefundStatus.REJECTED ||
      fresh.refundStatus === RefundStatus.CANCELLED
    ) {
      return { applied: false, ignoredOutOfOrder: true, refund: fresh };
    }

    const latestAttempt = fresh.attempts[0] ?? null;
    if (latestAttempt && latestAttempt.attemptStatus === RefundAttemptStatus.INITIATED) {
      await tx.refundAttempt.update({
        where: { id: latestAttempt.id },
        data: {
          gatewayRefundId: input.gatewayRefundId,
          attemptStatus: RefundAttemptStatus.PROCESSING,
        },
      });
    }

    if (
      fresh.refundStatus !== RefundStatus.PROCESSING ||
      fresh.gatewayRefundId !== input.gatewayRefundId
    ) {
      await tx.refund.update({
        where: { id: fresh.id },
        data: {
          refundStatus: RefundStatus.PROCESSING,
          gatewayRefundId: fresh.gatewayRefundId ?? input.gatewayRefundId,
          submittedAt: fresh.submittedAt ?? new Date(),
        },
      });
    }

    const updated = await tx.refund.findUniqueOrThrow({
      where: { id: fresh.id },
      include: refundInclude,
    });
    return { applied: true, ignoredOutOfOrder: false, refund: updated };
  };

  return externalTx ? runInTx(externalTx) : prisma.$transaction(runInTx);
}

export async function applyAuthoritativeRefundProcessed(
  input: RefundProcessedTransitionInput,
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    const initial = await tx.refund.findUniqueOrThrow({
      where: { id: input.refundId },
      select: { id: true, paymentId: true },
    });

    // Lock parent Payment first, then Refund to prevent balance races & deadlocks
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${initial.paymentId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${initial.id} FOR UPDATE`;

    const fresh = await tx.refund.findUniqueOrThrow({
      where: { id: initial.id },
      include: refundInclude,
    });

    if (input.currency !== "INR" || input.amountPaise !== fresh.amountPaise) {
      throw new AppError(
        `Authoritative refund amount/currency mismatch (expected ${fresh.amountPaise.toString()} INR, got ${input.amountPaise.toString()} ${input.currency})`,
        422,
        "REFUND_VERIFICATION_MISMATCH"
      );
    }

    if (
      !fresh.payment.capturedGatewayPaymentId ||
      input.gatewayPaymentId !== fresh.payment.capturedGatewayPaymentId
    ) {
      throw new AppError(
        "Authoritative refund gateway payment_id does not match captured payment",
        422,
        "REFUND_PAYMENT_MISMATCH"
      );
    }

    if (fresh.gatewayRefundId && fresh.gatewayRefundId !== input.gatewayRefundId) {
      throw new AppError(
        `Gateway refund ID mismatch (stored=${fresh.gatewayRefundId}, received=${input.gatewayRefundId})`,
        422,
        "GATEWAY_REFUND_MISMATCH"
      );
    }

    if (fresh.refundStatus === RefundStatus.PROCESSED) {
      return { alreadyProcessed: true, refund: fresh };
    }

    if (
      fresh.refundStatus === RefundStatus.REJECTED ||
      fresh.refundStatus === RefundStatus.CANCELLED
    ) {
      throw new AppError(
        `Cannot process refund in terminal '${fresh.refundStatus}' state`,
        409,
        "INVALID_REFUND_STATE"
      );
    }

    const nextRefundedTotal = fresh.payment.refundedAmountPaise + fresh.amountPaise;
    if (nextRefundedTotal > fresh.payment.capturedAmountPaise) {
      throw new AppError(
        "Total refunded amount would exceed captured payment balance",
        409,
        "REFUND_EXCEEDS_CAPTURED_BALANCE"
      );
    }

    const now = new Date();
    const nextPaymentStatus =
      nextRefundedTotal === fresh.payment.capturedAmountPaise
        ? PaymentStatus.REFUNDED
        : PaymentStatus.PARTIALLY_REFUNDED;

    const latestAttempt = fresh.attempts[0] ?? null;
    if (latestAttempt) {
      await tx.refundAttempt.update({
        where: { id: latestAttempt.id },
        data: {
          gatewayRefundId: input.gatewayRefundId,
          attemptStatus: RefundAttemptStatus.PROCESSED,
          errorCategory: null,
          failureCode: null,
          failureReason: null,
          completedAt: latestAttempt.completedAt ?? now,
        },
      });
    }

    await tx.refund.update({
      where: { id: fresh.id },
      data: {
        refundStatus: RefundStatus.PROCESSED,
        gatewayRefundId: input.gatewayRefundId,
        processedAt: now,
        submittedAt: fresh.submittedAt ?? now,
        failureCode: null,
        failureReason: null,
        lastReconciledAt: now,
        lastReconciliationResult: `PROCESSED_VIA_${input.sourceLabel}`,
        lastReconciliationError: null,
      },
    });

    await tx.payment.update({
      where: { id: fresh.paymentId },
      data: {
        refundedAmountPaise: nextRefundedTotal,
        paymentStatus: nextPaymentStatus,
      },
    });

    if (fresh.purchaseOrder.paymentRecord) {
      await tx.orderPaymentRecord.update({
        where: { id: fresh.purchaseOrder.paymentRecord.id },
        data: {
          status: nextPaymentStatus === PaymentStatus.REFUNDED ? "REFUNDED" : "PARTIALLY_REFUNDED",
          notes:
            nextPaymentStatus === PaymentStatus.REFUNDED
              ? `Fully refunded ₹${(Number(nextRefundedTotal) / 100).toFixed(2)} via ${input.gatewayRefundId}`
              : `Partially refunded ₹${(Number(nextRefundedTotal) / 100).toFixed(2)} of ₹${(Number(fresh.payment.capturedAmountPaise) / 100).toFixed(2)}`,
        },
      });
    }

    const existingProcessedTxn = await tx.paymentTransaction.findFirst({
      where: {
        refundId: fresh.id,
        transactionType: PaymentTransactionType.REFUND_PROCESSED,
      },
      select: { id: true },
    });

    if (!existingProcessedTxn) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.REFUND_PROCESSED,
          paymentId: fresh.paymentId,
          orderPaymentRecordId: fresh.purchaseOrder.paymentRecord?.id ?? null,
          refundId: fresh.id,
          webhookEventId: input.webhookEventId ?? null,
          amountPaise: fresh.amountPaise,
          currency: "INR",
          gatewayRef: input.gatewayRefundId,
          actorId: input.actorId ?? null,
          remarks: `Refund ${fresh.refundNumber} processed via ${input.sourceLabel}${input.acquirerRrn ? ` (RRN: ${input.acquirerRrn})` : ""}`,
        },
      });
    }

    await Promise.all([
      createNotification(tx, {
        userId: fresh.purchaseOrder.buyerProfile.userId,
        type: NotificationType.REFUND_PROCESSED,
        title: `Refund Processed for ${fresh.purchaseOrder.orderNumber}`,
        message: `Refund ${fresh.refundNumber} of ${formatINR(Number(fresh.amountPaise) / 100)} has been processed by the payment gateway.`,
        entityType: "Refund",
        entityId: fresh.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: input.actorId ?? null,
          action: "REFUND_PROCESSED",
          resource: "Refund",
          resourceId: fresh.id,
          metadata: {
            refundNumber: fresh.refundNumber,
            paymentId: fresh.paymentId,
            amountPaise: fresh.amountPaise.toString(),
            gatewayRefundId: input.gatewayRefundId,
            nextPaymentStatus,
            source: input.sourceLabel,
            webhookEventId: input.webhookEventId ?? null,
          },
        },
      }),
    ]);

    const updated = await tx.refund.findUniqueOrThrow({
      where: { id: fresh.id },
      include: refundInclude,
    });
    return { alreadyProcessed: false, refund: updated };
  };

  return externalTx ? runInTx(externalTx) : prisma.$transaction(runInTx);
}

export async function applyAuthoritativeRefundFailed(
  input: {
    refundId: string;
    gatewayRefundId?: string | null;
    gatewayPaymentId?: string | null;
    amountPaise?: bigint | null;
    currency?: string | null;
    failureCode?: string | null;
    failureReason: string;
    errorCategory?: "TRANSIENT" | "PERMANENT_VALIDATION" | "GATEWAY_FAILED";
    webhookEventId?: string | null;
    actorId?: string | null;
    sourceLabel: "GATEWAY_EXECUTE" | "WEBHOOK" | "RECONCILIATION";
  },
  externalTx?: Prisma.TransactionClient
) {
  const runInTx = async (tx: Prisma.TransactionClient) => {
    await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${input.refundId} FOR UPDATE`;
    const fresh = await tx.refund.findUniqueOrThrow({
      where: { id: input.refundId },
      include: refundInclude,
    });

    if (
      input.gatewayPaymentId &&
      fresh.payment.capturedGatewayPaymentId &&
      input.gatewayPaymentId !== fresh.payment.capturedGatewayPaymentId
    ) {
      throw new AppError(
        "Refund failure gateway payment_id does not match captured payment",
        422,
        "REFUND_PAYMENT_MISMATCH"
      );
    }

    if (
      (input.currency && input.currency !== "INR") ||
      (input.amountPaise !== undefined &&
        input.amountPaise !== null &&
        input.amountPaise !== fresh.amountPaise)
    ) {
      throw new AppError(
        "Refund failure amount or currency mismatch",
        422,
        "REFUND_VERIFICATION_MISMATCH"
      );
    }

    // Never downgrade an already PROCESSED, REJECTED, or CANCELLED refund
    if (
      fresh.refundStatus === RefundStatus.PROCESSED ||
      fresh.refundStatus === RefundStatus.REJECTED ||
      fresh.refundStatus === RefundStatus.CANCELLED
    ) {
      return { applied: false, ignoredOutOfOrder: true, refund: fresh };
    }

    const now = new Date();
    const latestAttempt = fresh.attempts[0] ?? null;
    const alreadyFailedAttempt =
      fresh.refundStatus === RefundStatus.FAILED &&
      latestAttempt?.attemptStatus === RefundAttemptStatus.FAILED;

    if (latestAttempt && latestAttempt.attemptStatus !== RefundAttemptStatus.PROCESSED) {
      await tx.refundAttempt.update({
        where: { id: latestAttempt.id },
        data: {
          gatewayRefundId: input.gatewayRefundId ?? latestAttempt.gatewayRefundId,
          attemptStatus: RefundAttemptStatus.FAILED,
          errorCategory: input.errorCategory ?? "GATEWAY_FAILED",
          failureCode: input.failureCode ?? null,
          failureReason: input.failureReason.slice(0, 480),
          completedAt: now,
        },
      });
    }

    await tx.refund.update({
      where: { id: fresh.id },
      data: {
        refundStatus: RefundStatus.FAILED,
        gatewayRefundId: input.gatewayRefundId ?? fresh.gatewayRefundId,
        failureCode: input.failureCode ?? null,
        failureReason: input.failureReason.slice(0, 480),
        lastReconciledAt: now,
        lastReconciliationResult: `FAILED_VIA_${input.sourceLabel}`,
        lastReconciliationError: input.failureReason.slice(0, 480),
      },
    });

    const existingFailTxn = latestAttempt
      ? await tx.paymentTransaction.findFirst({
          where: {
            refundId: fresh.id,
            transactionType: PaymentTransactionType.REFUND_FAILED,
            gatewayRef: input.gatewayRefundId ?? latestAttempt.gatewayRequestRef,
          },
          select: { id: true },
        })
      : null;

    if (!existingFailTxn) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.REFUND_FAILED,
          paymentId: fresh.paymentId,
          orderPaymentRecordId: fresh.purchaseOrder.paymentRecord?.id ?? null,
          refundId: fresh.id,
          webhookEventId: input.webhookEventId ?? null,
          amountPaise: fresh.amountPaise,
          currency: "INR",
          gatewayRef: input.gatewayRefundId ?? latestAttempt?.gatewayRequestRef ?? fresh.refundNumber,
          actorId: input.actorId ?? null,
          remarks: `Refund ${fresh.refundNumber} failed (${input.sourceLabel}): ${input.failureReason.slice(0, 300)}`,
        },
      });
    }

    if (!alreadyFailedAttempt) {
      await Promise.all([
        createNotification(tx, {
          userId: fresh.purchaseOrder.buyerProfile.userId,
          type: NotificationType.REFUND_FAILED,
          title: `Refund Issue for ${fresh.purchaseOrder.orderNumber}`,
          message: `Refund ${fresh.refundNumber} encountered a gateway failure and is under admin review.`,
          entityType: "Refund",
          entityId: fresh.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: input.actorId ?? null,
            action: "REFUND_FAILED",
            resource: "Refund",
            resourceId: fresh.id,
            metadata: {
              refundNumber: fresh.refundNumber,
              source: input.sourceLabel,
              failureCode: input.failureCode ?? null,
              webhookEventId: input.webhookEventId ?? null,
            },
          },
        }),
      ]);
    }

    const updated = await tx.refund.findUniqueOrThrow({
      where: { id: fresh.id },
      include: refundInclude,
    });
    return { applied: true, ignoredOutOfOrder: false, refund: updated };
  };

  return externalTx ? runInTx(externalTx) : prisma.$transaction(runInTx);
}
