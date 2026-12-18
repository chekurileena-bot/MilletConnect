import crypto from "node:crypto";
import {
  BatchStatus,
  DisputeStatus,
  InventoryAdjustmentType,
  NotificationType,
  OrderStatus,
  Prisma,
  QuotationStatus,
  UserRole,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { formatINR } from "../../utils/units";
import { computeNextInventoryState } from "../batches/batches.service";
import { createNotification } from "../notifications/notifications.service";
import type {
  CancelOrderInput,
  CreateBulkOrderInput,
  RaiseDisputeInput,
  ResolveDisputeInput,
  UpdateOrderStatusInput,
} from "./orders.schema";

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_CONFIRMATION: [OrderStatus.CONFIRMED, OrderStatus.DISPUTED],
  CONFIRMED: [OrderStatus.PROCESSING, OrderStatus.DISPUTED],
  PROCESSING: [OrderStatus.READY_FOR_DISPATCH, OrderStatus.DISPUTED],
  READY_FOR_DISPATCH: [OrderStatus.DISPATCHED, OrderStatus.DISPUTED],
  DISPATCHED: [OrderStatus.IN_TRANSIT, OrderStatus.DISPUTED],
  IN_TRANSIT: [OrderStatus.DELIVERED, OrderStatus.DISPUTED],
  DELIVERED: [OrderStatus.DISPUTED],
  CANCELLED: [],
  DISPUTED: [
    OrderStatus.CONFIRMED,
    OrderStatus.PROCESSING,
    OrderStatus.DELIVERED,
  ],
};

function generateOrderNumber(): string {
  const year = new Date().getFullYear();
  const hex = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `PO-${year}-${hex}`;
}

const orderInclude = {
  buyerProfile: {
    select: {
      id: true,
      userId: true,
      organizationName: true,
      gstin: true,
      city: true,
      state: true,
    },
  },
  farmerProfile: {
    select: {
      id: true,
      userId: true,
      farmOrFpoName: true,
      district: true,
      state: true,
    },
  },
  quotation: {
    select: {
      id: true,
      quotationNumber: true,
      deliveryTerms: true,
      validUntil: true,
    },
  },
  items: {
    include: {
      cropListing: { select: { id: true, title: true, milletType: true, varietyName: true } },
      batch: { select: { id: true, batchCode: true, status: true } },
    },
  },
  statusHistory: {
    include: {
      updatedBy: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  paymentRecord: true,
  disputes: {
    include: {
      raisedBy: { select: { id: true, fullName: true, role: true } },
      resolvedBy: { select: { id: true, fullName: true } },
    },
    orderBy: { createdAt: "desc" as const },
  },
} satisfies Prisma.PurchaseOrderInclude;

type RawOrder = Prisma.PurchaseOrderGetPayload<{ include: typeof orderInclude }>;

function serializeOrder(order: RawOrder) {
  return {
    ...order,
    totalAmountPaise: order.totalAmountPaise.toString(),
    paymentRecord: order.paymentRecord
      ? {
          ...order.paymentRecord,
          expectedAmountPaise: order.paymentRecord.expectedAmountPaise.toString(),
        }
      : null,
  };
}

/**
 * Creates a bulk order strictly from an ACCEPTED quotation and reserves inventory
 * inside a row-locked PostgreSQL transaction to prevent duplicate orders and overselling.
 */
export async function createBulkOrder(buyerUserId: string, input: CreateBulkOrderInput) {
  const orderId = await prisma.$transaction(async (tx) => {
    // Lock quotation row first
    await tx.$queryRaw`SELECT id FROM "Quotation" WHERE id = ${input.quotationId} FOR UPDATE`;

    const quotation = await tx.quotation.findUnique({
      where: { id: input.quotationId },
      include: {
        buyerProfile: { select: { id: true, userId: true, organizationName: true } },
        farmerProfile: { select: { id: true, userId: true, farmOrFpoName: true } },
        cropListing: { select: { id: true, milletType: true, varietyName: true } },
        purchaseOrder: { select: { id: true } },
      },
    });

    if (!quotation) {
      throw new AppError("Accepted quotation not found", 404, "QUOTATION_NOT_FOUND");
    }

    if (quotation.buyerProfile.userId !== buyerUserId) {
      throw new AppError("You can only place orders for your own quotations", 403, "FORBIDDEN");
    }

    if (quotation.purchaseOrder || quotation.status === QuotationStatus.CONVERTED_TO_ORDER) {
      throw new AppError(
        "A bulk order has already been created for this quotation",
        409,
        "DUPLICATE_ORDER"
      );
    }

    if (quotation.status !== QuotationStatus.ACCEPTED) {
      throw new AppError(
        `Quotation is in ${quotation.status} status and cannot be ordered`,
        409,
        "INVALID_QUOTATION_STATUS"
      );
    }

    if (quotation.validUntil < new Date()) {
      throw new AppError("Quotation validity has expired", 409, "QUOTATION_EXPIRED");
    }

    // Lock the InventoryBatch row inside the same transaction to prevent concurrent overselling
    await tx.$queryRaw`SELECT id FROM "InventoryBatch" WHERE id = ${quotation.batchId} FOR UPDATE`;

    const batch = await tx.inventoryBatch.findUnique({
      where: { id: quotation.batchId },
    });

    if (!batch) {
      throw new AppError("Inventory batch not found", 404, "BATCH_NOT_FOUND");
    }

    if (batch.status === BatchStatus.QUARANTINED || batch.status === BatchStatus.ARCHIVED) {
      throw new AppError("Batch is quarantined or archived", 409, "BATCH_UNAVAILABLE");
    }

    const qtyKg = Number(quotation.quantityKg);
    const nextInv = computeNextInventoryState(
      {
        availableQtyKg: Number(batch.availableQtyKg),
        reservedQtyKg: Number(batch.reservedQtyKg),
        soldQtyKg: Number(batch.soldQtyKg),
        damagedQtyKg: Number(batch.damagedQtyKg),
        lowStockThresholdKg: Number(batch.lowStockThresholdKg),
        currentStatus: batch.status,
      },
      {
        adjustmentType: InventoryAdjustmentType.RESERVE,
        quantityKg: qtyKg,
        fromReserved: false,
        reason: `Reserved for quotation ${quotation.quotationNumber}`,
      }
    );

    const orderNumber = generateOrderNumber();

    await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: {
        availableQtyKg: nextInv.nextAvailableKg,
        reservedQtyKg: nextInv.nextReservedKg,
        isLowStock: nextInv.isLowStock,
        status: nextInv.nextStatus,
      },
    });

    await tx.inventoryAdjustment.create({
      data: {
        batchId: batch.id,
        actorId: buyerUserId,
        adjustmentType: InventoryAdjustmentType.RESERVE,
        quantityDeltaKg: nextInv.deltaAvailableKg,
        previousAvailableKg: Number(batch.availableQtyKg),
        newAvailableKg: nextInv.nextAvailableKg,
        reason: `Inventory reserved for bulk order ${orderNumber}`,
      },
    });

    const createdOrder = await tx.purchaseOrder.create({
      data: {
        orderNumber,
        quotationId: quotation.id,
        buyerProfileId: quotation.buyerProfile.id,
        farmerProfileId: quotation.farmerProfile.id,
        deliveryAddress: input.deliveryAddress,
        deliveryCity: input.deliveryCity,
        deliveryState: input.deliveryState,
        deliveryPinCode: input.deliveryPinCode,
        deliveryInstructions: input.deliveryInstructions || null,
        expectedDeliveryDate: input.expectedDeliveryDate,
        subtotalInr: quotation.subtotalInr,
        taxInr: quotation.taxInr,
        platformChargeInr: 0,
        totalAmountInr: quotation.totalAmountInr,
        totalAmountPaise: quotation.totalAmountPaise,
        status: OrderStatus.PENDING_CONFIRMATION,
      },
    });

    await tx.purchaseOrderItem.create({
      data: {
        orderId: createdOrder.id,
        cropListingId: quotation.cropListing.id,
        batchId: batch.id,
        milletType: quotation.cropListing.milletType,
        varietyName: quotation.cropListing.varietyName,
        quantity: quotation.quantity,
        weightUnit: quotation.weightUnit,
        quantityKg: quotation.quantityKg,
        agreedUnitPriceInr: quotation.agreedPricePerUnitInr,
        agreedPricePerKgInr: quotation.agreedPricePerKgInr,
        lineTotalInr: quotation.subtotalInr,
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId: createdOrder.id,
        previousStatus: null,
        newStatus: OrderStatus.PENDING_CONFIRMATION,
        updatedById: buyerUserId,
        remarks: `Bulk order placed from quotation ${quotation.quotationNumber}`,
      },
    });

    await tx.orderPaymentRecord.create({
      data: {
        orderId: createdOrder.id,
        status: "NOT_INITIATED",
        currency: "INR",
        expectedAmountPaise: quotation.totalAmountPaise,
        notes: "Payment gateway integration deferred to Phase 7.",
      },
    });

    await tx.quotation.update({
      where: { id: quotation.id },
      data: { status: QuotationStatus.CONVERTED_TO_ORDER },
    });

    await createNotification(tx, {
      userId: quotation.farmerProfile.userId,
      type: NotificationType.BULK_ORDER_CREATED,
      title: `New Bulk Order ${orderNumber}`,
      message: `${quotation.buyerProfile.organizationName} placed order ${orderNumber} for ${quotation.quantity} ${quotation.weightUnit} (${formatINR(Number(quotation.totalAmountInr))}).`,
      entityType: "PurchaseOrder",
      entityId: createdOrder.id,
    });

    await tx.auditLog.create({
      data: {
        actorId: buyerUserId,
        action: "BULK_ORDER_CREATED",
        resource: "PurchaseOrder",
        resourceId: createdOrder.id,
        metadata: {
          orderNumber,
          quotationNumber: quotation.quotationNumber,
          quantityKg: qtyKg,
          totalAmountInr: Number(quotation.totalAmountInr),
        },
      },
    });

    return createdOrder.id;
  });

  const fullOrder = await prisma.purchaseOrder.findUniqueOrThrow({
    where: { id: orderId },
    include: orderInclude,
  });

  return serializeOrder(fullOrder);
}

export async function listOrders(
  requesterId: string,
  requesterRole: UserRole,
  status?: OrderStatus
) {
  let where: Prisma.PurchaseOrderWhereInput = {};
  if (requesterRole === UserRole.BUYER) {
    where = { buyerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole === UserRole.FARMER) {
    where = { farmerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole !== UserRole.ADMIN) {
    throw new AppError("Unauthorized role", 403, "FORBIDDEN");
  }

  if (status) where.status = status;

  const orders = await prisma.purchaseOrder.findMany({
    where,
    include: orderInclude,
    orderBy: { createdAt: "desc" },
  });

  return orders.map(serializeOrder);
}

export async function getOrderDetail(
  requesterId: string,
  requesterRole: UserRole,
  orderId: string
) {
  const order = await prisma.purchaseOrder.findUnique({
    where: { id: orderId },
    include: orderInclude,
  });

  if (!order) {
    throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");
  }

  const isParticipant =
    order.buyerProfile.userId === requesterId || order.farmerProfile.userId === requesterId;

  if (requesterRole !== UserRole.ADMIN && !isParticipant) {
    throw new AppError("You are not authorized to access this order", 403, "FORBIDDEN");
  }

  return serializeOrder(order);
}

export async function updateOrderStatus(
  requesterId: string,
  requesterRole: UserRole,
  orderId: string,
  input: UpdateOrderStatusInput
) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${orderId} FOR UPDATE`;

    const order = await tx.purchaseOrder.findUnique({
      where: { id: orderId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        items: true,
      },
    });

    if (!order) throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");

    const isFarmer = order.farmerProfile.userId === requesterId;
    const isBuyer = order.buyerProfile.userId === requesterId;
    const isAdmin = requesterRole === UserRole.ADMIN;

    if (!isAdmin && !isFarmer && !isBuyer) {
      throw new AppError("You are not authorized to update this order", 403, "FORBIDDEN");
    }

    if (input.status === OrderStatus.CANCELLED) {
      throw new AppError("Use the /orders/:id/cancel endpoint to cancel orders", 400, "USE_CANCEL_ENDPOINT");
    }

    const allowedNext = ALLOWED_ORDER_TRANSITIONS[order.status];
    if (!allowedNext.includes(input.status)) {
      throw new AppError(
        `Invalid order status transition from ${order.status} to ${input.status}`,
        409,
        "INVALID_STATUS_TRANSITION"
      );
    }

    // Enforce role-specific transition rights
    if (order.status === OrderStatus.DISPUTED && !isAdmin) {
      throw new AppError("Only Admins can transition disputed orders", 403, "FORBIDDEN");
    }
    if (
      [
        OrderStatus.CONFIRMED,
        OrderStatus.PROCESSING,
        OrderStatus.READY_FOR_DISPATCH,
        OrderStatus.DISPATCHED,
        OrderStatus.IN_TRANSIT,
      ].includes(input.status as never) &&
      !isFarmer &&
      !isAdmin
    ) {
      throw new AppError("Only the fulfilling farmer or admin can advance this status", 403, "FORBIDDEN");
    }

    // When order reaches DELIVERED -> convert reservedQtyKg into soldQtyKg atomically
    if (input.status === OrderStatus.DELIVERED && order.status !== OrderStatus.DELIVERED) {
      for (const item of order.items) {
        await tx.$queryRaw`SELECT id FROM "InventoryBatch" WHERE id = ${item.batchId} FOR UPDATE`;
        const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: item.batchId } });
        const nextInv = computeNextInventoryState(
          {
            availableQtyKg: Number(batch.availableQtyKg),
            reservedQtyKg: Number(batch.reservedQtyKg),
            soldQtyKg: Number(batch.soldQtyKg),
            damagedQtyKg: Number(batch.damagedQtyKg),
            lowStockThresholdKg: Number(batch.lowStockThresholdKg),
            currentStatus: batch.status,
          },
          {
            adjustmentType: InventoryAdjustmentType.MARK_SOLD,
            quantityKg: Number(item.quantityKg),
            fromReserved: true,
            reason: `Order ${order.orderNumber} delivered`,
          }
        );

        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: {
            reservedQtyKg: nextInv.nextReservedKg,
            soldQtyKg: nextInv.nextSoldKg,
            isLowStock: nextInv.isLowStock,
            status: nextInv.nextStatus,
          },
        });

        await tx.inventoryAdjustment.create({
          data: {
            batchId: batch.id,
            actorId: requesterId,
            adjustmentType: InventoryAdjustmentType.MARK_SOLD,
            quantityDeltaKg: 0,
            previousAvailableKg: Number(batch.availableQtyKg),
            newAvailableKg: Number(batch.availableQtyKg),
            reason: `Reserved stock marked sold upon delivery of ${order.orderNumber}`,
          },
        });
      }
    }

    await tx.purchaseOrder.update({
      where: { id: orderId },
      data: {
        status: input.status,
        ...(input.status === OrderStatus.DELIVERED ? { deliveredAt: new Date() } : {}),
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId,
        previousStatus: order.status,
        newStatus: input.status,
        updatedById: requesterId,
        remarks: input.remarks || null,
      },
    });

    const notifyTarget = isFarmer ? order.buyerProfile.userId : order.farmerProfile.userId;
    const notifyType =
      input.status === OrderStatus.CONFIRMED
        ? NotificationType.ORDER_CONFIRMED
        : input.status === OrderStatus.DISPATCHED
          ? NotificationType.ORDER_DISPATCHED
          : input.status === OrderStatus.DELIVERED
            ? NotificationType.ORDER_DELIVERED
            : null;

    if (notifyType) {
      await createNotification(tx, {
        userId: notifyTarget,
        type: notifyType,
        title: `Order ${order.orderNumber} — ${input.status.replace(/_/g, " ")}`,
        message: input.remarks || `Order status updated to ${input.status}.`,
        entityType: "PurchaseOrder",
        entityId: orderId,
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: requesterId,
        action: `ORDER_STATUS_${input.status}`,
        resource: "PurchaseOrder",
        resourceId: orderId,
        metadata: { previousStatus: order.status, newStatus: input.status },
      },
    });
  });

  return getOrderDetail(requesterId, requesterRole, orderId);
}

export async function cancelBulkOrder(
  requesterId: string,
  requesterRole: UserRole,
  orderId: string,
  input: CancelOrderInput
) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${orderId} FOR UPDATE`;

    const order = await tx.purchaseOrder.findUnique({
      where: { id: orderId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        items: true,
      },
    });

    if (!order) throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");

    const isBuyer = order.buyerProfile.userId === requesterId;
    const isFarmer = order.farmerProfile.userId === requesterId;
    const isAdmin = requesterRole === UserRole.ADMIN;

    if (!isAdmin && !isBuyer && !isFarmer) {
      throw new AppError("You are not authorized to cancel this order", 403, "FORBIDDEN");
    }

    const cancellableStatuses: OrderStatus[] = isAdmin
      ? [OrderStatus.PENDING_CONFIRMATION, OrderStatus.CONFIRMED, OrderStatus.DISPUTED]
      : [OrderStatus.PENDING_CONFIRMATION, OrderStatus.CONFIRMED];

    if (!cancellableStatuses.includes(order.status)) {
      throw new AppError(
        `Order in ${order.status} status cannot be cancelled`,
        409,
        "ORDER_CANNOT_CANCEL"
      );
    }

    // Release reserved inventory back to available stock
    for (const item of order.items) {
      await tx.$queryRaw`SELECT id FROM "InventoryBatch" WHERE id = ${item.batchId} FOR UPDATE`;
      const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: item.batchId } });

      const nextInv = computeNextInventoryState(
        {
          availableQtyKg: Number(batch.availableQtyKg),
          reservedQtyKg: Number(batch.reservedQtyKg),
          soldQtyKg: Number(batch.soldQtyKg),
          damagedQtyKg: Number(batch.damagedQtyKg),
          lowStockThresholdKg: Number(batch.lowStockThresholdKg),
          currentStatus: batch.status,
        },
        {
          adjustmentType: InventoryAdjustmentType.RELEASE_RESERVATION,
          quantityKg: Number(item.quantityKg),
          fromReserved: false,
          reason: `Order ${order.orderNumber} cancelled: ${input.remarks}`,
        }
      );

      await tx.inventoryBatch.update({
        where: { id: batch.id },
        data: {
          availableQtyKg: nextInv.nextAvailableKg,
          reservedQtyKg: nextInv.nextReservedKg,
          isLowStock: nextInv.isLowStock,
          status: nextInv.nextStatus,
        },
      });

      await tx.inventoryAdjustment.create({
        data: {
          batchId: batch.id,
          actorId: requesterId,
          adjustmentType: InventoryAdjustmentType.RELEASE_RESERVATION,
          quantityDeltaKg: nextInv.deltaAvailableKg,
          previousAvailableKg: Number(batch.availableQtyKg),
          newAvailableKg: nextInv.nextAvailableKg,
          reason: `Released reserved stock after cancelling ${order.orderNumber}`,
        },
      });
    }

    await tx.purchaseOrder.update({
      where: { id: orderId },
      data: {
        status: OrderStatus.CANCELLED,
        cancelledAt: new Date(),
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId,
        previousStatus: order.status,
        newStatus: OrderStatus.CANCELLED,
        updatedById: requesterId,
        remarks: input.remarks,
      },
    });

    const counterpartyId = isBuyer ? order.farmerProfile.userId : order.buyerProfile.userId;
    await createNotification(tx, {
      userId: counterpartyId,
      type: NotificationType.ORDER_CANCELLED,
      title: `Order ${order.orderNumber} Cancelled`,
      message: `Order cancelled (${input.remarks}). Reserved batch inventory has been restored.`,
      entityType: "PurchaseOrder",
      entityId: orderId,
    });

    await tx.auditLog.create({
      data: {
        actorId: requesterId,
        action: "ORDER_CANCELLED",
        resource: "PurchaseOrder",
        resourceId: orderId,
        metadata: { previousStatus: order.status, remarks: input.remarks },
      },
    });
  });

  return getOrderDetail(requesterId, requesterRole, orderId);
}

export async function raiseOrderDispute(
  requesterId: string,
  requesterRole: UserRole,
  orderId: string,
  input: RaiseDisputeInput
) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.purchaseOrder.findUnique({
      where: { id: orderId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
      },
    });

    if (!order) throw new AppError("Order not found", 404, "ORDER_NOT_FOUND");
    const isBuyer = order.buyerProfile.userId === requesterId;
    const isFarmer = order.farmerProfile.userId === requesterId;
    if (requesterRole !== UserRole.ADMIN && !isBuyer && !isFarmer) {
      throw new AppError("You are not authorized to dispute this order", 403, "FORBIDDEN");
    }

    if (order.status === OrderStatus.CANCELLED) {
      throw new AppError("Cancelled orders cannot be disputed", 409, "INVALID_ORDER_STATE");
    }

    const dispute = await tx.orderDispute.create({
      data: {
        orderId,
        raisedByUserId: requesterId,
        reason: input.reason,
        description: input.description,
        status: DisputeStatus.OPEN,
      },
    });

    if (order.status !== OrderStatus.DISPUTED) {
      await tx.purchaseOrder.update({
        where: { id: orderId },
        data: { status: OrderStatus.DISPUTED },
      });

      await tx.orderStatusHistory.create({
        data: {
          orderId,
          previousStatus: order.status,
          newStatus: OrderStatus.DISPUTED,
          updatedById: requesterId,
          remarks: `Dispute raised: ${input.reason}`,
        },
      });
    }

    const counterpartyId = isBuyer ? order.farmerProfile.userId : order.buyerProfile.userId;
    await createNotification(tx, {
      userId: counterpartyId,
      type: NotificationType.DISPUTE_RAISED,
      title: `Dispute Raised on ${order.orderNumber}`,
      message: input.reason,
      entityType: "PurchaseOrder",
      entityId: orderId,
    });

    return dispute;
  });
}

export async function listAdminDisputes() {
  const disputes = await prisma.orderDispute.findMany({
    include: {
      order: {
        select: {
          id: true,
          orderNumber: true,
          status: true,
          totalAmountInr: true,
          buyerProfile: { select: { organizationName: true } },
          farmerProfile: { select: { farmOrFpoName: true } },
        },
      },
      raisedBy: { select: { id: true, fullName: true, role: true } },
      resolvedBy: { select: { id: true, fullName: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return disputes;
}

export async function resolveOrderDispute(
  adminUserId: string,
  disputeId: string,
  input: ResolveDisputeInput
) {
  return prisma.$transaction(async (tx) => {
    const dispute = await tx.orderDispute.findUnique({
      where: { id: disputeId },
      include: { order: true },
    });

    if (!dispute) throw new AppError("Dispute not found", 404, "DISPUTE_NOT_FOUND");

    const updated = await tx.orderDispute.update({
      where: { id: disputeId },
      data: {
        status: input.status,
        resolutionNotes: input.resolutionNotes,
        resolvedById: adminUserId,
        resolvedAt:
          input.status === DisputeStatus.RESOLVED || input.status === DisputeStatus.CLOSED
            ? new Date()
            : null,
      },
    });

    if (input.orderStatus && dispute.order.status !== input.orderStatus) {
      await tx.purchaseOrder.update({
        where: { id: dispute.orderId },
        data: { status: input.orderStatus },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: dispute.orderId,
          previousStatus: dispute.order.status,
          newStatus: input.orderStatus,
          updatedById: adminUserId,
          remarks: `Dispute resolved: ${input.resolutionNotes}`,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: "ADMIN_DISPUTE_RESOLVED",
        resource: "OrderDispute",
        resourceId: disputeId,
        metadata: { status: input.status },
      },
    });

    return updated;
  });
}
