import crypto from "node:crypto";
import {
  NotificationType,
  OrderStatus,
  PaymentAttemptStatus,
  PaymentGatewayProvider,
  PaymentStatus,
  PaymentTransactionType,
  Prisma,
  UserRole,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { formatINR } from "../../utils/units";
import { createNotification } from "../notifications/notifications.service";
import {
  defaultRazorpayAdapter,
  type GatewayPaymentResult,
  type PaymentGatewayAdapter,
} from "./razorpay.adapter";
import type {
  InitiatePaymentInput,
  ListPaymentsQuery,
  RecordCheckoutFailureInput,
  VerifyCheckoutInput,
} from "./payments.schema";
import {
  applyAuthoritativeCapture,
  applyAuthoritativeFailure,
  applyAuthorizationOrPending,
  generatePaymentCode,
  paymentInclude,
  type RawPayment,
} from "./payment-transitions";

export const ELIGIBLE_ORDER_STATUSES_FOR_PAYMENT: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.READY_FOR_DISPATCH,
  OrderStatus.DISPATCHED,
  OrderStatus.IN_TRANSIT,
  OrderStatus.DELIVERED,
];

export function sanitizePaymentForRole(payment: RawPayment, requesterRole: UserRole) {
  const baseOrder = {
    id: payment.purchaseOrder.id,
    orderNumber: payment.purchaseOrder.orderNumber,
    status: payment.purchaseOrder.status,
    subtotalInr: payment.purchaseOrder.subtotalInr,
    taxInr: payment.purchaseOrder.taxInr,
    platformChargeInr: payment.purchaseOrder.platformChargeInr,
    totalAmountInr: payment.purchaseOrder.totalAmountInr,
    totalAmountPaise: payment.purchaseOrder.totalAmountPaise.toString(),
    buyerOrganizationName: payment.purchaseOrder.buyerProfile.organizationName,
    farmerOrFpoName: payment.purchaseOrder.farmerProfile.farmOrFpoName,
    items: payment.purchaseOrder.items,
  };

  if (requesterRole === UserRole.FARMER) {
    // Farmers view only permitted settlement/payment status summaries — never buyer payment methods or attempt codes
    return {
      id: payment.id,
      paymentNumber: payment.paymentNumber,
      purchaseOrderId: payment.purchaseOrderId,
      expectedAmountPaise: payment.expectedAmountPaise.toString(),
      capturedAmountPaise: payment.capturedAmountPaise.toString(),
      refundedAmountPaise: payment.refundedAmountPaise.toString(),
      currency: payment.currency,
      paymentStatus: payment.paymentStatus,
      gatewayProvider: payment.gatewayProvider,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
      purchaseOrder: baseOrder,
      attempts: [],
      transactions: [],
    };
  }

  return {
    id: payment.id,
    paymentNumber: payment.paymentNumber,
    purchaseOrderId: payment.purchaseOrderId,
    buyerProfileId: payment.buyerProfileId,
    expectedAmountPaise: payment.expectedAmountPaise.toString(),
    capturedAmountPaise: payment.capturedAmountPaise.toString(),
    refundedAmountPaise: payment.refundedAmountPaise.toString(),
    currency: payment.currency,
    paymentStatus: payment.paymentStatus,
    paymentMethod: payment.paymentMethod,
    gatewayProvider: payment.gatewayProvider,
    activeGatewayOrderId: payment.activeGatewayOrderId,
    capturedGatewayPaymentId: payment.capturedGatewayPaymentId,
    expiresAt: payment.expiresAt,
    paidAt: payment.paidAt,
    lastReconciledAt: payment.lastReconciledAt,
    lastReconciliationResult: payment.lastReconciliationResult,
    reconciliationAttempts: payment.reconciliationAttempts,
    lastReconciliationError: payment.lastReconciliationError,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
    purchaseOrder: baseOrder,
    attempts: payment.attempts.map((a) => ({
      id: a.id,
      attemptNumber: a.attemptNumber,
      gatewayProvider: a.gatewayProvider,
      gatewayOrderId: a.gatewayOrderId.startsWith("pending_") ? null : a.gatewayOrderId,
      gatewayPaymentId: a.gatewayPaymentId,
      attemptStatus: a.attemptStatus,
      amountPaise: a.amountPaise.toString(),
      currency: a.currency,
      failureCode: a.failureCode,
      failureReason: a.failureReason,
      initiatedAt: a.initiatedAt,
      completedAt: a.completedAt,
    })),
    transactions: payment.transactions.map((t) => ({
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

/**
 * Initiates a 100% full-payment Razorpay checkout session for an eligible PurchaseOrder.
 * Payable amount is calculated strictly from authoritative PurchaseOrder.totalAmountPaise.
 */
export async function initiateOrderPayment(
  buyerUserId: string,
  buyerRole: UserRole,
  orderId: string,
  input: InitiatePaymentInput,
  gateway: PaymentGatewayAdapter = defaultRazorpayAdapter
) {
  if (buyerRole !== UserRole.BUYER) {
    throw new AppError(
      "Only buyer accounts can initiate order payments",
      403,
      "FORBIDDEN"
    );
  }

  const txStage = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${orderId} FOR UPDATE`;

    const order = await tx.purchaseOrder.findUnique({
      where: { id: orderId },
      include: {
        buyerProfile: {
          select: {
            id: true,
            userId: true,
            organizationName: true,
            user: { select: { fullName: true, email: true } },
          },
        },
        farmerProfile: {
          select: { id: true, userId: true, farmOrFpoName: true },
        },
        paymentRecord: true,
        payments: {
          include: { attempts: { orderBy: { attemptNumber: "desc" } } },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!order) {
      throw new AppError("Purchase order not found", 404, "ORDER_NOT_FOUND");
    }

    if (order.buyerProfile.userId !== buyerUserId) {
      throw new AppError(
        "You can only initiate payment for your own purchase orders",
        403,
        "FORBIDDEN"
      );
    }

    if (!ELIGIBLE_ORDER_STATUSES_FOR_PAYMENT.includes(order.status)) {
      throw new AppError(
        `Order in ${order.status} status is not eligible for payment`,
        409,
        "ORDER_NOT_ELIGIBLE_FOR_PAYMENT"
      );
    }

    if (order.totalAmountPaise <= 0n) {
      throw new AppError(
        "Purchase order total payable amount must be positive",
        400,
        "INVALID_ORDER_AMOUNT"
      );
    }

    const paidPayment = order.payments.find(
      (p) =>
        p.paymentStatus === PaymentStatus.CAPTURED ||
        p.paymentStatus === PaymentStatus.PARTIALLY_REFUNDED ||
        p.paymentStatus === PaymentStatus.REFUNDED
    );
    if (paidPayment) {
      throw new AppError(
        `Order ${order.orderNumber} has already been paid via ${paidPayment.paymentNumber}`,
        409,
        "ORDER_ALREADY_PAID"
      );
    }

    const now = new Date();

    // Return matching idempotent open payment session if present
    if (input.idempotencyKey) {
      const matchingKeyPayment = order.payments.find(
        (p) =>
          p.idempotencyKey === input.idempotencyKey ||
          p.attempts.some((a) => a.idempotencyKey === input.idempotencyKey)
      );
      if (matchingKeyPayment && matchingKeyPayment.activeGatewayOrderId) {
        const activeAttempt =
          matchingKeyPayment.attempts.find(
            (a) => a.gatewayOrderId === matchingKeyPayment.activeGatewayOrderId
          ) ?? matchingKeyPayment.attempts[0];
        if (
          activeAttempt &&
          activeAttempt.attemptStatus === PaymentAttemptStatus.PENDING_GATEWAY &&
          (!matchingKeyPayment.expiresAt || matchingKeyPayment.expiresAt > now)
        ) {
          return {
            reused: true as const,
            paymentId: matchingKeyPayment.id,
            attemptId: activeAttempt.id,
            gatewayOrderId: matchingKeyPayment.activeGatewayOrderId,
            expectedAmountPaise: matchingKeyPayment.expectedAmountPaise,
            order,
          };
        }
      }
    }

    // Check existing open or reusable payment on this order
    let payment = order.payments.find((p) =>
      (
        [
          PaymentStatus.CREATED,
          PaymentStatus.PENDING,
          PaymentStatus.AUTHORIZED,
          PaymentStatus.FAILED,
          PaymentStatus.EXPIRED,
        ] as PaymentStatus[]
      ).includes(p.paymentStatus)
    );

    if (payment) {
      if (payment.paymentStatus === PaymentStatus.AUTHORIZED) {
        throw new AppError(
          "An authorized payment is awaiting gateway capture confirmation. Please refresh payment status before retrying.",
          409,
          "PAYMENT_AUTHORIZATION_PENDING"
        );
      }

      const inFlightInitAttempt = payment.attempts.find(
        (a) =>
          a.attemptStatus === PaymentAttemptStatus.INITIATED &&
          now.getTime() - a.initiatedAt.getTime() < 20_000
      );
      if (inFlightInitAttempt) {
        throw new AppError(
          "Payment initiation is already in progress for this order. Please wait a moment.",
          409,
          "PAYMENT_INITIATION_IN_PROGRESS"
        );
      }

      // Reuse active unexpired gateway order if buyer closed/re-opened checkout cleanly
      if (
        payment.paymentStatus === PaymentStatus.PENDING &&
        payment.activeGatewayOrderId &&
        (!payment.expiresAt || payment.expiresAt > now)
      ) {
        const usableAttempt = payment.attempts.find(
          (a) =>
            a.gatewayOrderId === payment!.activeGatewayOrderId &&
            a.attemptStatus === PaymentAttemptStatus.PENDING_GATEWAY
        );
        if (usableAttempt) {
          return {
            reused: true as const,
            paymentId: payment.id,
            attemptId: usableAttempt.id,
            gatewayOrderId: payment.activeGatewayOrderId,
            expectedAmountPaise: payment.expectedAmountPaise,
            order,
          };
        }
      }
    }

    if (!payment) {
      payment = await tx.payment.create({
        data: {
          paymentNumber: generatePaymentCode("PAY"),
          purchaseOrderId: order.id,
          buyerProfileId: order.buyerProfile.id,
          expectedAmountPaise: order.totalAmountPaise,
          capturedAmountPaise: 0n,
          refundedAmountPaise: 0n,
          currency: "INR",
          paymentStatus: PaymentStatus.CREATED,
          gatewayProvider: PaymentGatewayProvider.RAZORPAY,
          idempotencyKey: input.idempotencyKey || `pay-${order.id}-${crypto.randomUUID()}`,
          expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
          createdById: buyerUserId,
        },
        include: { attempts: true },
      });
    } else {
      payment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          paymentStatus: PaymentStatus.CREATED,
          activeGatewayOrderId: null,
          expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
        },
        include: { attempts: { orderBy: { attemptNumber: "desc" } } },
      });
    }

    const nextAttemptNumber =
      payment.attempts.length > 0
        ? Math.max(...payment.attempts.map((a) => a.attemptNumber)) + 1
        : 1;

    const placeholderGwOrderId = `pending_${crypto.randomUUID()}`;
    const attempt = await tx.paymentAttempt.create({
      data: {
        paymentId: payment.id,
        attemptNumber: nextAttemptNumber,
        gatewayProvider: PaymentGatewayProvider.RAZORPAY,
        gatewayOrderId: placeholderGwOrderId,
        attemptStatus: PaymentAttemptStatus.INITIATED,
        amountPaise: order.totalAmountPaise,
        currency: "INR",
        idempotencyKey:
          input.idempotencyKey && nextAttemptNumber === 1
            ? `${input.idempotencyKey}-att-1`
            : `att-${payment.id}-${nextAttemptNumber}-${crypto.randomUUID().slice(0, 8)}`,
      },
    });

    return {
      reused: false as const,
      paymentId: payment.id,
      paymentNumber: payment.paymentNumber,
      attemptId: attempt.id,
      attemptNumber: nextAttemptNumber,
      expectedAmountPaise: order.totalAmountPaise,
      order,
    };
  });

  if (txStage.reused) {
    const publicKeyId = gateway.isConfigured() ? gateway.getPublicKeyId() : null;
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: txStage.paymentId },
      include: paymentInclude,
    });
    return {
      reused: true,
      payment: sanitizePaymentForRole(payment, buyerRole),
      checkoutSession: {
        provider: "RAZORPAY" as const,
        mode: "test" as const,
        keyId: publicKeyId,
        gatewayOrderId: txStage.gatewayOrderId,
        amountPaise: txStage.expectedAmountPaise.toString(),
        currency: "INR" as const,
        orderNumber: txStage.order.orderNumber,
        paymentNumber: payment.paymentNumber,
        prefillName: txStage.order.buyerProfile.user.fullName,
        prefillEmail: txStage.order.buyerProfile.user.email,
      },
    };
  }

  // Call Razorpay outside the PostgreSQL transaction lock
  let gwOrder;
  try {
    const receipt = `${txStage.paymentNumber}-A${txStage.attemptNumber}`.slice(0, 40);
    gwOrder = await gateway.createGatewayOrder({
      amountPaise: txStage.expectedAmountPaise,
      currency: "INR",
      receipt,
      notes: {
        orderNumber: txStage.order.orderNumber,
        paymentNumber: txStage.paymentNumber,
      },
    });

    if (gwOrder.currency !== "INR" || gwOrder.amountPaise !== txStage.expectedAmountPaise) {
      throw new AppError(
        "Gateway order amount or currency mismatch detected",
        502,
        "GATEWAY_RESPONSE_MISMATCH"
      );
    }
  } catch (err) {
    const failCode = err instanceof AppError ? err.code : "GATEWAY_ERROR";
    const failMsg = err instanceof AppError ? err.message : "Failed to initialize Razorpay order";

    await prisma.$transaction(async (tx) => {
      await tx.paymentAttempt.update({
        where: { id: txStage.attemptId },
        data: {
          attemptStatus: PaymentAttemptStatus.FAILED,
          failureCode: failCode,
          failureReason: failMsg.slice(0, 450),
          completedAt: new Date(),
        },
      });
      await tx.payment.update({
        where: { id: txStage.paymentId },
        data: {
          paymentStatus: PaymentStatus.FAILED,
          activeGatewayOrderId: null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: "PAYMENT_GATEWAY_INITIATION_FAILED",
          resource: "Payment",
          resourceId: txStage.paymentId,
          metadata: {
            orderNumber: txStage.order.orderNumber,
            errorCode: failCode,
          },
        },
      });
    });

    throw err;
  }

  const publicKeyId = gateway.getPublicKeyId();
  const updatedPayment = await prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.paymentAttempt.update({
      where: { id: txStage.attemptId },
      data: {
        gatewayOrderId: gwOrder.id,
        attemptStatus: PaymentAttemptStatus.PENDING_GATEWAY,
      },
    });

    await tx.payment.update({
      where: { id: txStage.paymentId },
      data: {
        paymentStatus: PaymentStatus.PENDING,
        activeGatewayOrderId: gwOrder.id,
        expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
      },
    });

    if (txStage.order.paymentRecord) {
      await tx.orderPaymentRecord.update({
        where: { id: txStage.order.paymentRecord.id },
        data: {
          status: "PAYMENT_PENDING",
          notes: `Razorpay test checkout initiated (${txStage.paymentNumber}).`,
        },
      });
    }

    await Promise.all([
      createNotification(tx, {
        userId: buyerUserId,
        type: NotificationType.PAYMENT_INITIATED,
        title: `Payment Initiated for ${txStage.order.orderNumber}`,
        message: `Complete 100% payment of ${formatINR(Number(txStage.expectedAmountPaise) / 100)} (${txStage.paymentNumber}).`,
        entityType: "Payment",
        entityId: txStage.paymentId,
      }),
      tx.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: "PAYMENT_INITIATED",
          resource: "Payment",
          resourceId: txStage.paymentId,
          metadata: {
            paymentNumber: txStage.paymentNumber,
            orderNumber: txStage.order.orderNumber,
            attemptNumber: txStage.attemptNumber,
            amountPaise: txStage.expectedAmountPaise.toString(),
          },
        },
      }),
    ]);

    return tx.payment.findUniqueOrThrow({
      where: { id: txStage.paymentId },
      include: paymentInclude,
    });
  });

  return {
    reused: false,
    payment: sanitizePaymentForRole(updatedPayment, buyerRole),
    checkoutSession: {
      provider: "RAZORPAY" as const,
      mode: "test" as const,
      keyId: publicKeyId,
      gatewayOrderId: gwOrder.id,
      amountPaise: txStage.expectedAmountPaise.toString(),
      currency: "INR" as const,
      orderNumber: txStage.order.orderNumber,
      paymentNumber: updatedPayment.paymentNumber,
      prefillName: txStage.order.buyerProfile.user.fullName,
      prefillEmail: txStage.order.buyerProfile.user.email,
    },
  };
}

/**
 * Verifies Razorpay checkout HMAC-SHA256 signature and queries authoritative gateway payment status.
 * Never trusts frontend callback alone as proof of payment capture.
 */
export async function verifyCheckoutPayment(
  buyerUserId: string,
  buyerRole: UserRole,
  input: VerifyCheckoutInput,
  gateway: PaymentGatewayAdapter = defaultRazorpayAdapter
) {
  if (buyerRole !== UserRole.BUYER) {
    throw new AppError("Only buyers can submit checkout verification", 403, "FORBIDDEN");
  }

  const payment = await prisma.payment.findUnique({
    where: { id: input.paymentId },
    include: paymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found", 404, "PAYMENT_NOT_FOUND");
  }

  if (payment.purchaseOrder.buyerProfile.userId !== buyerUserId) {
    throw new AppError("You can only verify your own payment records", 403, "FORBIDDEN");
  }

  const matchingAttempt = payment.attempts.find(
    (a) => a.gatewayOrderId === input.razorpay_order_id
  );
  if (!matchingAttempt) {
    throw new AppError(
      "Razorpay order reference does not belong to this payment obligation",
      400,
      "GATEWAY_ORDER_MISMATCH"
    );
  }

  // Idempotent return if this exact payment was already authoritatively captured
  if (
    payment.paymentStatus === PaymentStatus.CAPTURED &&
    payment.capturedGatewayPaymentId === input.razorpay_payment_id
  ) {
    return {
      alreadyVerified: true,
      verificationState: "CAPTURED" as const,
      payment: sanitizePaymentForRole(payment, buyerRole),
    };
  }

  // Prevent replay using another payment ID against an already settled payment
  if (
    payment.paymentStatus === PaymentStatus.CAPTURED ||
    payment.paymentStatus === PaymentStatus.PARTIALLY_REFUNDED ||
    payment.paymentStatus === PaymentStatus.REFUNDED
  ) {
    throw new AppError(
      "This payment obligation has already been captured with a different gateway transaction",
      409,
      "PAYMENT_ALREADY_CAPTURED"
    );
  }

  const signatureValid = gateway.verifyCheckoutSignature({
    gatewayOrderId: input.razorpay_order_id,
    gatewayPaymentId: input.razorpay_payment_id,
    signature: input.razorpay_signature,
  });

  if (!signatureValid) {
    await prisma.auditLog.create({
      data: {
        actorId: buyerUserId,
        action: "PAYMENT_SIGNATURE_INVALID",
        resource: "Payment",
        resourceId: payment.id,
        metadata: {
          orderNumber: payment.purchaseOrder.orderNumber,
          gatewayOrderId: input.razorpay_order_id,
        },
      },
    });
    throw new AppError(
      "Invalid Razorpay payment signature. Payment was not marked as captured.",
      400,
      "INVALID_PAYMENT_SIGNATURE"
    );
  }

  // Signature is valid — query Razorpay server-side for authoritative capture confirmation
  let authoritative: GatewayPaymentResult | null = null;
  let gatewayFetchFailed = false;
  try {
    authoritative = await gateway.fetchGatewayPayment(input.razorpay_payment_id);
  } catch {
    gatewayFetchFailed = true;
  }

  if (authoritative) {
    if (
      authoritative.orderId !== input.razorpay_order_id ||
      authoritative.currency !== "INR" ||
      authoritative.amountPaise !== payment.expectedAmountPaise
    ) {
      await prisma.auditLog.create({
        data: {
          actorId: buyerUserId,
          action: "PAYMENT_AUTHORITATIVE_MISMATCH",
          resource: "Payment",
          resourceId: payment.id,
          metadata: {
            expectedOrderId: input.razorpay_order_id,
            fetchedOrderId: authoritative.orderId,
            expectedPaise: payment.expectedAmountPaise.toString(),
            fetchedPaise: authoritative.amountPaise.toString(),
            fetchedCurrency: authoritative.currency,
          },
        },
      });
      throw new AppError(
        "Authoritative gateway amount, currency, or order reference mismatch detected",
        422,
        "PAYMENT_VERIFICATION_MISMATCH"
      );
    }

    if (authoritative.status === "failed") {
      const failOutcome = await applyAuthoritativeFailure({
        paymentId: payment.id,
        attemptId: matchingAttempt.id,
        gatewayOrderId: input.razorpay_order_id,
        gatewayPaymentId: input.razorpay_payment_id,
        failureCode: authoritative.errorCode,
        failureReason: authoritative.errorDescription,
        actorId: buyerUserId,
        sourceLabel: "CHECKOUT_VERIFY",
      });

      return {
        alreadyVerified: false,
        verificationState: "FAILED" as const,
        payment: sanitizePaymentForRole(failOutcome.payment, buyerRole),
      };
    }

    if (authoritative.status === "captured") {
      const capOutcome = await applyAuthoritativeCapture({
        paymentId: payment.id,
        attemptId: matchingAttempt.id,
        gatewayOrderId: input.razorpay_order_id,
        gatewayPaymentId: input.razorpay_payment_id,
        amountPaise: authoritative.amountPaise,
        currency: authoritative.currency,
        paymentMethod: authoritative.method,
        actorId: buyerUserId,
        sourceLabel: "CHECKOUT_VERIFY",
      });

      return {
        alreadyVerified: capOutcome.alreadyCaptured,
        verificationState: "CAPTURED" as const,
        payment: sanitizePaymentForRole(capOutcome.payment, buyerRole),
      };
    }
  }

  const isAuthorized = authoritative?.status === "authorized";
  const pendingOutcome = await applyAuthorizationOrPending({
    paymentId: payment.id,
    attemptId: matchingAttempt.id,
    gatewayOrderId: input.razorpay_order_id,
    gatewayPaymentId: input.razorpay_payment_id,
    paymentMethod: authoritative?.method,
    markAuthorized: isAuthorized,
    actorId: buyerUserId,
    sourceLabel: "CHECKOUT_VERIFY",
    remarks: gatewayFetchFailed
      ? "Signature verified; awaiting server confirmation / M3 webhook reconciliation."
      : "Payment authorized; awaiting capture confirmation.",
  });

  return {
    alreadyVerified: false,
    verificationState: "PENDING_CONFIRMATION" as const,
    payment: sanitizePaymentForRole(pendingOutcome.payment, buyerRole),
  };
}

/**
 * Records a checkout modal cancellation or client-reported Razorpay failure safely.
 * Never transitions a captured payment backward and always permits future retries.
 */
export async function recordCheckoutFailure(
  buyerUserId: string,
  buyerRole: UserRole,
  input: RecordCheckoutFailureInput
) {
  if (buyerRole !== UserRole.BUYER) {
    throw new AppError("Only buyers can report checkout cancellation or failure", 403, "FORBIDDEN");
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${input.paymentId} FOR UPDATE`;

    const payment = await tx.payment.findUnique({
      where: { id: input.paymentId },
      include: paymentInclude,
    });

    if (!payment) {
      throw new AppError("Payment record not found", 404, "PAYMENT_NOT_FOUND");
    }

    if (payment.purchaseOrder.buyerProfile.userId !== buyerUserId) {
      throw new AppError("You cannot update another buyer's payment record", 403, "FORBIDDEN");
    }

    if (
      payment.paymentStatus === PaymentStatus.CAPTURED ||
      payment.paymentStatus === PaymentStatus.AUTHORIZED ||
      payment.paymentStatus === PaymentStatus.PARTIALLY_REFUNDED ||
      payment.paymentStatus === PaymentStatus.REFUNDED
    ) {
      return sanitizePaymentForRole(payment, buyerRole);
    }

    const attempt = payment.attempts.find(
      (a) => a.gatewayOrderId === input.razorpay_order_id
    );
    if (!attempt) {
      throw new AppError("Matching payment attempt not found", 400, "GATEWAY_ORDER_MISMATCH");
    }

    const nextAttemptStatus = input.cancelledByUser
      ? PaymentAttemptStatus.ABANDONED
      : PaymentAttemptStatus.FAILED;

    await tx.paymentAttempt.update({
      where: { id: attempt.id },
      data: {
        attemptStatus: nextAttemptStatus,
        failureCode: input.failureCode || (input.cancelledByUser ? "CHECKOUT_CANCELLED" : "CHECKOUT_FAILED"),
        failureReason:
          input.failureReason ||
          (input.cancelledByUser ? "Buyer dismissed checkout window" : "Gateway checkout failed"),
        completedAt: new Date(),
      },
    });

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        paymentStatus: PaymentStatus.FAILED,
        activeGatewayOrderId: null,
      },
    });

    if (!input.cancelledByUser) {
      await tx.paymentTransaction.create({
        data: {
          transactionNumber: generatePaymentCode("TXN"),
          transactionType: PaymentTransactionType.PAYMENT_FAILED,
          paymentId: payment.id,
          paymentAttemptId: attempt.id,
          orderPaymentRecordId: payment.purchaseOrder.paymentRecord?.id ?? null,
          amountPaise: payment.expectedAmountPaise,
          currency: "INR",
          gatewayRef: input.razorpay_order_id,
          actorId: buyerUserId,
          remarks: input.failureReason || "Razorpay checkout failure recorded",
        },
      });
    }

    if (payment.purchaseOrder.paymentRecord && payment.purchaseOrder.paymentRecord.status !== "PAID") {
      await tx.orderPaymentRecord.update({
        where: { id: payment.purchaseOrder.paymentRecord.id },
        data: {
          status: input.cancelledByUser ? "PAYMENT_CANCELLED" : "FAILED",
          notes: input.cancelledByUser
            ? "Buyer closed checkout before completing payment. Retry available."
            : input.failureReason || "Payment attempt failed. Retry available.",
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: buyerUserId,
        action: input.cancelledByUser ? "PAYMENT_CHECKOUT_CANCELLED" : "PAYMENT_ATTEMPT_FAILED",
        resource: "Payment",
        resourceId: payment.id,
        metadata: {
          orderNumber: payment.purchaseOrder.orderNumber,
          attemptNumber: attempt.attemptNumber,
          failureCode: input.failureCode || null,
        },
      },
    });

    const refreshed = await tx.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: paymentInclude,
    });
    return sanitizePaymentForRole(refreshed, buyerRole);
  });
}

export async function listPayments(
  requesterId: string,
  requesterRole: UserRole,
  query: Partial<ListPaymentsQuery> = {}
) {
  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    throw new AppError(
      "Logistics partners cannot access buyer payment records",
      403,
      "FORBIDDEN"
    );
  }

  let where: Prisma.PaymentWhereInput = {};

  if (requesterRole === UserRole.BUYER) {
    where = { buyerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole === UserRole.FARMER) {
    where = { purchaseOrder: { is: { farmerProfile: { is: { userId: requesterId } } } } };
  } else if (requesterRole !== UserRole.ADMIN) {
    throw new AppError("Unauthorized role", 403, "FORBIDDEN");
  }

  if (query.status) where.paymentStatus = query.status;
  if (query.orderId) where.purchaseOrderId = query.orderId;

  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.min(50, Math.max(1, Number(query.limit ?? 20)));
  const skip = (page - 1) * limit;

  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      include: paymentInclude,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.payment.count({ where }),
  ]);

  return {
    payments: rows.map((row) => sanitizePaymentForRole(row, requesterRole)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getPaymentDetail(
  requesterId: string,
  requesterRole: UserRole,
  paymentId: string
) {
  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    throw new AppError("Logistics partners cannot access payment records", 403, "FORBIDDEN");
  }

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: paymentInclude,
  });

  if (!payment) {
    throw new AppError("Payment record not found", 404, "PAYMENT_NOT_FOUND");
  }

  const isBuyerOwner =
    requesterRole === UserRole.BUYER && payment.purchaseOrder.buyerProfile.userId === requesterId;
  const isFarmerOwner =
    requesterRole === UserRole.FARMER && payment.purchaseOrder.farmerProfile.userId === requesterId;

  if (requesterRole !== UserRole.ADMIN && !isBuyerOwner && !isFarmerOwner) {
    throw new AppError("You are not authorized to view this payment record", 403, "FORBIDDEN");
  }

  return sanitizePaymentForRole(payment, requesterRole);
}

export async function getOrderPaymentsSummary(
  requesterId: string,
  requesterRole: UserRole,
  orderId: string
) {
  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    throw new AppError("Logistics partners cannot access order payment records", 403, "FORBIDDEN");
  }

  const order = await prisma.purchaseOrder.findUnique({
    where: { id: orderId },
    include: {
      buyerProfile: { select: { userId: true, organizationName: true } },
      farmerProfile: { select: { userId: true, farmOrFpoName: true } },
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
      payments: {
        include: paymentInclude,
        orderBy: { createdAt: "desc" },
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
    throw new AppError("You are not authorized to view payments for this order", 403, "FORBIDDEN");
  }

  return {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      subtotalInr: order.subtotalInr,
      taxInr: order.taxInr,
      platformChargeInr: order.platformChargeInr,
      totalAmountInr: order.totalAmountInr,
      totalAmountPaise: order.totalAmountPaise.toString(),
      currency: "INR" as const,
      isEligibleForPayment: ELIGIBLE_ORDER_STATUSES_FOR_PAYMENT.includes(order.status),
      farmerOrFpoName: order.farmerProfile.farmOrFpoName,
      buyerOrganizationName: order.buyerProfile.organizationName,
      items: order.items,
      paymentRecord: order.paymentRecord
        ? {
            ...order.paymentRecord,
            expectedAmountPaise: order.paymentRecord.expectedAmountPaise.toString(),
          }
        : null,
    },
    payments: order.payments.map((p) => sanitizePaymentForRole(p, requesterRole)),
  };
}
