import crypto from "node:crypto";
import {
  InventoryAdjustmentType,
  MalwareScanStatus,
  NotificationType,
  OrderStatus,
  Prisma,
  ProofStage,
  ShipmentDocumentType,
  ShipmentExceptionStatus,
  ShipmentStatus,
  UserRole,
  VerificationStatus,
  WeightUnit,
} from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import {
  computeSha256,
  decryptBufferAtRest,
  detectAllowedFileSignature,
  encryptBufferAtRest,
  readEncryptedFile,
  sanitizeDownloadFilename,
  secureDeleteEncryptedFile,
  writeEncryptedFile,
} from "../../utils/fileSecurity";
import { scanDocumentBuffer } from "../../utils/malwareScanner";
import { extractLast4Digits, maskLast4 } from "../../utils/masking";
import { toKilograms } from "../../utils/units";
import { computeNextInventoryState } from "../batches/batches.service";
import { createNotification } from "../notifications/notifications.service";
import type {
  AssignShipmentInput,
  ConfirmPickupInput,
  ConfirmReturnInput,
  CreateShipmentExceptionInput,
  CreateShipmentInput,
  CreateTrackingEventInput,
  DeliveryFailureInput,
  InitiateReturnInput,
  ListPartnersQuery,
  ListShipmentsQuery,
  ResolveShipmentExceptionInput,
  ReturnInventoryAdjustmentInput,
  SchedulePickupInput,
  SubmitDeliveryProofInput,
  SubmitPickupProofInput,
  UpdateEstimatedDeliveryInput,
  UpdateTrackingStatusInput,
} from "./shipments.schema";

export const ASSIGNABLE_SHIPMENT_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.CREATED,
  ShipmentStatus.PARTNER_ASSIGNED,
  ShipmentStatus.PICKUP_SCHEDULED,
];

/**
 * Controlled Milestone 4 dispatch & transit state machine:
 * - PICKED_UP -> AT_ORIGIN_WAREHOUSE (origin hub consolidation) or IN_TRANSIT (direct line-haul)
 * - AT_ORIGIN_WAREHOUSE -> IN_TRANSIT
 * - IN_TRANSIT -> AT_DESTINATION_WAREHOUSE (destination hub) or OUT_FOR_DELIVERY (direct last-mile)
 * - AT_DESTINATION_WAREHOUSE -> OUT_FOR_DELIVERY
 * Delivery completion, failure, and return belong to Milestone 5.
 */
export const ALLOWED_TRACKING_TRANSITIONS: Partial<Record<ShipmentStatus, ShipmentStatus[]>> = {
  [ShipmentStatus.PICKED_UP]: [ShipmentStatus.AT_ORIGIN_WAREHOUSE, ShipmentStatus.IN_TRANSIT],
  [ShipmentStatus.AT_ORIGIN_WAREHOUSE]: [ShipmentStatus.IN_TRANSIT],
  [ShipmentStatus.IN_TRANSIT]: [
    ShipmentStatus.AT_DESTINATION_WAREHOUSE,
    ShipmentStatus.OUT_FOR_DELIVERY,
  ],
  [ShipmentStatus.AT_DESTINATION_WAREHOUSE]: [ShipmentStatus.OUT_FOR_DELIVERY],
};

export const ACTIVE_TRACKING_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.PICKED_UP,
  ShipmentStatus.AT_ORIGIN_WAREHOUSE,
  ShipmentStatus.IN_TRANSIT,
  ShipmentStatus.AT_DESTINATION_WAREHOUSE,
  ShipmentStatus.OUT_FOR_DELIVERY,
];

export const TERMINAL_SHIPMENT_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.DELIVERED,
  ShipmentStatus.CANCELLED,
  ShipmentStatus.RETURNED,
];

export function formatIstDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function computeShipmentDelayState(params: {
  status: ShipmentStatus;
  estimatedDeliveryAt: Date | null;
  previousEstimatedDeliveryAt?: Date | null;
  existingIsDelayed?: boolean;
  explicitDelayFlag?: boolean;
  now?: Date;
}): boolean {
  if (TERMINAL_SHIPMENT_STATUSES.includes(params.status)) {
    return false;
  }
  if (params.explicitDelayFlag === true) {
    return true;
  }
  const now = params.now ?? new Date();
  if (params.estimatedDeliveryAt && params.estimatedDeliveryAt.getTime() < now.getTime()) {
    return true;
  }
  if (
    params.estimatedDeliveryAt &&
    params.previousEstimatedDeliveryAt &&
    params.estimatedDeliveryAt.getTime() > params.previousEstimatedDeliveryAt.getTime()
  ) {
    return true;
  }
  if (params.existingIsDelayed && params.explicitDelayFlag !== false) {
    return true;
  }
  return false;
}

export const ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.READY_FOR_DISPATCH,
];

/**
 * Shipments in CANCELLED or RETURNED status release their allocated quantity
 * back to the order's remaining shippable balance.
 */
export const INACTIVE_ALLOCATION_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.CANCELLED,
  ShipmentStatus.RETURNED,
];

function generateShipmentNumber(): string {
  const year = new Date().getFullYear();
  const hex = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `SHP-${year}-${hex}`;
}

export function computeRemainingGrams(orderedQtyKg: number, allocatedQtyKg: number): number {
  const orderedGrams = Math.round(orderedQtyKg * 1000);
  const allocatedGrams = Math.round(allocatedQtyKg * 1000);
  return Math.max(0, orderedGrams - allocatedGrams);
}

const shipmentInclude = {
  order: {
    select: {
      id: true,
      orderNumber: true,
      status: true,
      expectedDeliveryDate: true,
      quotationId: true,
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
  buyerProfile: {
    select: {
      id: true,
      userId: true,
      organizationName: true,
      buyerCategory: true,
      city: true,
      state: true,
    },
  },
  logisticsProfile: {
    select: {
      id: true,
      userId: true,
      companyName: true,
      fleetSize: true,
      serviceStates: true,
      vehicleTypes: true,
    },
  },
  originWarehouse: {
    select: {
      id: true,
      code: true,
      name: true,
      city: true,
      district: true,
      state: true,
      pinCode: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      fullName: true,
      role: true,
    },
  },
  items: {
    include: {
      orderItem: {
        select: {
          id: true,
          quantity: true,
          weightUnit: true,
          quantityKg: true,
        },
      },
      batch: {
        select: {
          id: true,
          batchCode: true,
          status: true,
        },
      },
    },
  },
  statusHistory: {
    include: {
      updatedBy: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  trackingEvents: {
    include: {
      actor: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { occurredAt: "asc" as const },
  },
  assignments: {
    include: {
      logisticsProfile: {
        select: { id: true, companyName: true },
      },
      assignedBy: {
        select: { id: true, fullName: true, role: true },
      },
    },
    orderBy: { assignedAt: "desc" as const },
  },
  documents: {
    select: {
      id: true,
      documentType: true,
      originalFileName: true,
      mimeType: true,
      fileSizeBytes: true,
      scanStatus: true,
      notes: true,
      uploadedAt: true,
    },
    orderBy: { uploadedAt: "desc" as const },
  },
  deliveryProofs: {
    orderBy: { confirmedAt: "desc" as const },
  },
  exceptions: {
    orderBy: { createdAt: "desc" as const },
  },
} satisfies Prisma.ShipmentInclude;

type RawShipment = Prisma.ShipmentGetPayload<{ include: typeof shipmentInclude }>;

export function isStateCoveredByPartner(serviceStates: string[], targetState: string): boolean {
  const normalizedTarget = targetState.trim().toLowerCase();
  if (!normalizedTarget) return false;
  return serviceStates.some((st) => {
    const norm = st.trim().toLowerCase();
    return norm === "pan-india" || norm === "all india" || norm === normalizedTarget;
  });
}

export function sanitizeShipmentForRole(shipment: RawShipment, requesterRole: UserRole) {
  if (requesterRole === UserRole.ADMIN) {
    return shipment;
  }

  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    return {
      ...shipment,
      assignments: (shipment.assignments ?? [])
        .filter((a) => a.logisticsProfileId === shipment.logisticsProfileId && a.isActive)
        .map((a) => ({
          ...a,
          reason: null,
        })),
    };
  }

  const publicLogisticsProfile = shipment.logisticsProfile
    ? {
        id: shipment.logisticsProfile.id,
        companyName: shipment.logisticsProfile.companyName,
        fleetSize: shipment.logisticsProfile.fleetSize,
        serviceStates: shipment.logisticsProfile.serviceStates,
        vehicleTypes: shipment.logisticsProfile.vehicleTypes,
      }
    : null;

  if (requesterRole === UserRole.BUYER) {
    return {
      ...shipment,
      dispatchAddress: shipment.originWarehouseId ? shipment.dispatchAddress : null,
      logisticsProfile: publicLogisticsProfile,
      assignments: [],
      documents: (shipment.documents ?? []).filter(
        (doc) => doc.documentType !== ShipmentDocumentType.RETURN_RECEIPT
      ),
    };
  }

  return {
    ...shipment,
    logisticsProfile: publicLogisticsProfile,
    assignments: [],
  };
}

function isAuthorizedToViewShipment(
  shipment: {
    farmerProfile: { userId: string };
    buyerProfile: { userId: string };
    logisticsProfile: { userId: string } | null;
  },
  requesterId: string,
  requesterRole: UserRole
): boolean {
  if (requesterRole === UserRole.ADMIN) return true;
  if (requesterRole === UserRole.FARMER && shipment.farmerProfile.userId === requesterId) {
    return true;
  }
  if (requesterRole === UserRole.BUYER && shipment.buyerProfile.userId === requesterId) {
    return true;
  }
  if (
    requesterRole === UserRole.LOGISTICS_PARTNER &&
    shipment.logisticsProfile?.userId === requesterId
  ) {
    return true;
  }
  return false;
}

/**
 * Creates a shipment from an eligible PurchaseOrder inside a row-locked
 * PostgreSQL transaction, validating cumulative allocated item quantities and idempotency.
 */
export async function createShipment(
  requesterId: string,
  requesterRole: UserRole,
  input: CreateShipmentInput
) {
  if (requesterRole !== UserRole.FARMER && requesterRole !== UserRole.ADMIN) {
    throw new AppError(
      "Only the fulfilling farmer or an admin can initiate shipment creation",
      403,
      "FORBIDDEN"
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Lock the purchase order row to serialize concurrent shipment creation & idempotent retries
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${input.orderId} FOR UPDATE`;

      if (input.idempotencyKey) {
        const existingByKey = await tx.shipment.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: shipmentInclude,
        });

        if (existingByKey) {
          if (existingByKey.orderId !== input.orderId) {
            throw new AppError(
              "Idempotency key has already been used for a different purchase order",
              409,
              "IDEMPOTENCY_KEY_CONFLICT"
            );
          }
          if (!isAuthorizedToViewShipment(existingByKey, requesterId, requesterRole)) {
            throw new AppError(
              "You are not authorized to replay this shipment creation",
              403,
              "FORBIDDEN"
            );
          }
          return {
            shipment: sanitizeShipmentForRole(existingByKey, requesterRole),
            replayed: true,
          };
        }
      }

      const order = await tx.purchaseOrder.findUnique({
        where: { id: input.orderId },
        include: {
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
              district: true,
              state: true,
              pinCode: true,
              addressLine: true,
            },
          },
          items: true,
        },
      });

      if (!order) {
        throw new AppError("Purchase order not found", 404, "ORDER_NOT_FOUND");
      }

      if (requesterRole === UserRole.FARMER && order.farmerProfile.userId !== requesterId) {
        throw new AppError(
          "You are not authorized to create shipments for another farmer's order",
          403,
          "FORBIDDEN"
        );
      }

      if (!ELIGIBLE_ORDER_STATUSES_FOR_SHIPMENT.includes(order.status)) {
        throw new AppError(
          `Order in status ${order.status} is not eligible for shipment creation`,
          409,
          "ORDER_NOT_ELIGIBLE"
        );
      }

      if (order.items.length === 0) {
        throw new AppError("Purchase order has no items to ship", 400, "ORDER_HAS_NO_ITEMS");
      }

      // Lock all PurchaseOrderItem rows belonging to this order
      await tx.$queryRaw`SELECT id FROM "PurchaseOrderItem" WHERE "orderId" = ${order.id} FOR UPDATE`;

      // Validate warehouse if specified
      let warehouse: {
        id: string;
        name: string;
        city: string;
        district: string;
        state: string;
        pinCode: string;
        isActive: boolean;
      } | null = null;
      if (input.originWarehouseId) {
        warehouse = await tx.warehouse.findUnique({
          where: { id: input.originWarehouseId },
          select: {
            id: true,
            name: true,
            city: true,
            district: true,
            state: true,
            pinCode: true,
            isActive: true,
          },
        });
        if (!warehouse) {
          throw new AppError("Origin warehouse not found", 404, "WAREHOUSE_NOT_FOUND");
        }
        if (!warehouse.isActive) {
          throw new AppError("Selected origin warehouse is inactive", 400, "WAREHOUSE_INACTIVE");
        }
      }

      const originLabel = warehouse ? warehouse.name : order.farmerProfile.farmOrFpoName;
      const originDistrict = (
        input.originDistrict ||
        warehouse?.district ||
        order.farmerProfile.district ||
        ""
      ).trim();
      const originState = (
        input.originState ||
        warehouse?.state ||
        order.farmerProfile.state ||
        ""
      ).trim();
      const originPinCode =
        (
          input.originPinCode ||
          warehouse?.pinCode ||
          order.farmerProfile.pinCode ||
          ""
        ).trim() || null;
      const dispatchAddress =
        (
          input.dispatchAddress ||
          (warehouse ? `${warehouse.name}, ${warehouse.city}, ${warehouse.state}` : null) ||
          order.farmerProfile.addressLine ||
          ""
        ).trim() || null;

      if (!originDistrict || !originState) {
        throw new AppError(
          "Valid origin district and state are required for shipment creation",
          400,
          "INVALID_ORIGIN_DETAILS"
        );
      }

      if (
        !order.deliveryAddress?.trim() ||
        !order.deliveryCity?.trim() ||
        !order.deliveryState?.trim() ||
        !order.deliveryPinCode?.trim()
      ) {
        throw new AppError(
          "Purchase order destination address details are incomplete",
          400,
          "INVALID_DESTINATION_DETAILS"
        );
      }

      if (!input.allowPartialShipment) {
        const existingActiveShipment = await tx.shipment.findFirst({
          where: {
            orderId: order.id,
            status: { notIn: INACTIVE_ALLOCATION_STATUSES },
          },
          select: { id: true, shipmentNumber: true },
        });
        if (existingActiveShipment) {
          throw new AppError(
            `Active shipment ${existingActiveShipment.shipmentNumber} already exists for this order`,
            409,
            "ACTIVE_SHIPMENT_EXISTS"
          );
        }
      }

      // Compute cumulative active allocations per orderItemId
      const existingActiveItems = await tx.shipmentItem.findMany({
        where: {
          orderItemId: { in: order.items.map((i) => i.id) },
          shipment: {
            status: { notIn: INACTIVE_ALLOCATION_STATUSES },
          },
        },
        select: {
          orderItemId: true,
          quantityKg: true,
        },
      });

      const allocatedGramsByItem = new Map<string, number>();
      for (const si of existingActiveItems) {
        const prev = allocatedGramsByItem.get(si.orderItemId) ?? 0;
        allocatedGramsByItem.set(si.orderItemId, prev + Math.round(Number(si.quantityKg) * 1000));
      }

      const orderItemMap = new Map(order.items.map((item) => [item.id, item]));
      const shipmentItemsData: {
        orderItemId: string;
        batchId: string;
        milletType: (typeof order.items)[number]["milletType"];
        varietyName: string;
        quantity: number;
        weightUnit: WeightUnit;
        quantityKg: number;
      }[] = [];

      let totalWeightGrams = 0;

      for (const reqItem of input.items) {
        const orderItem = orderItemMap.get(reqItem.orderItemId);
        if (!orderItem) {
          throw new AppError(
            `Order item ${reqItem.orderItemId} does not belong to purchase order ${order.orderNumber}`,
            400,
            "INVALID_ORDER_ITEM"
          );
        }

        const unit = reqItem.weightUnit ?? orderItem.weightUnit;
        const requestedQtyKg = Number(toKilograms(reqItem.quantity, unit).toFixed(3));
        const requestedGrams = Math.round(requestedQtyKg * 1000);

        if (requestedGrams <= 0) {
          throw new AppError("Shipment item quantity must be positive", 400, "INVALID_QUANTITY");
        }

        const orderedGrams = Math.round(Number(orderItem.quantityKg) * 1000);
        const allocatedGrams = allocatedGramsByItem.get(orderItem.id) ?? 0;
        const remainingGrams = orderedGrams - allocatedGrams;

        if (remainingGrams <= 0) {
          throw new AppError(
            `Order item ${orderItem.varietyName} has no remaining unshipped quantity`,
            409,
            "ORDER_FULLY_ALLOCATED"
          );
        }

        if (requestedGrams > remainingGrams) {
          throw new AppError(
            `Requested ${requestedQtyKg} kg exceeds remaining ${Number((remainingGrams / 1000).toFixed(3))} kg for ${orderItem.varietyName}`,
            409,
            "QUANTITY_EXCEEDS_REMAINING"
          );
        }

        if (!input.allowPartialShipment && requestedGrams < remainingGrams) {
          throw new AppError(
            `Partial shipment rejected for ${orderItem.varietyName} when allowPartialShipment is false`,
            400,
            "PARTIAL_SHIPMENT_NOT_ALLOWED"
          );
        }

        totalWeightGrams += requestedGrams;
        shipmentItemsData.push({
          orderItemId: orderItem.id,
          batchId: orderItem.batchId,
          milletType: orderItem.milletType,
          varietyName: orderItem.varietyName,
          quantity: reqItem.quantity,
          weightUnit: unit,
          quantityKg: requestedQtyKg,
        });
      }

      if (!input.allowPartialShipment && shipmentItemsData.length !== order.items.length) {
        throw new AppError(
          "Full shipment must include all items of the purchase order",
          400,
          "PARTIAL_SHIPMENT_NOT_ALLOWED"
        );
      }

      const totalWeightKg = Number((totalWeightGrams / 1000).toFixed(3));
      const summaryUnit = shipmentItemsData[0]?.weightUnit ?? WeightUnit.QUINTAL;
      const shipmentNumber = generateShipmentNumber();
      const last4 = input.driverPhone ? extractLast4Digits(input.driverPhone) : null;
      const driverPhoneMasked = last4 ? maskLast4(last4) : null;

      const created = await tx.shipment.create({
        data: {
          shipmentNumber,
          orderId: order.id,
          farmerProfileId: order.farmerProfileId,
          buyerProfileId: order.buyerProfileId,
          createdById: requesterId,
          originWarehouseId: warehouse?.id ?? null,
          status: ShipmentStatus.CREATED,
          originLabel,
          originDistrict,
          originState,
          originPinCode,
          dispatchAddress,
          destinationLabel: order.buyerProfile.organizationName,
          destinationCity: order.deliveryCity,
          destinationState: order.deliveryState,
          destinationPinCode: order.deliveryPinCode,
          deliveryAddress: order.deliveryAddress,
          vehicleNumber: input.vehicleNumber || null,
          driverName: input.driverName || null,
          driverPhoneMasked,
          ewayBillNumber: input.ewayBillNumber || null,
          totalWeightKg,
          weightUnit: summaryUnit,
          estimatedPickupAt: input.estimatedPickupAt ?? null,
          estimatedDeliveryAt: input.estimatedDeliveryAt ?? null,
          notes: input.notes || null,
          idempotencyKey: input.idempotencyKey ?? null,
          items: {
            create: shipmentItemsData,
          },
          statusHistory: {
            create: {
              previousStatus: null,
              newStatus: ShipmentStatus.CREATED,
              updatedById: requesterId,
              location: `${originDistrict}, ${originState}`,
              remarks: input.notes || `Shipment initiated for order ${order.orderNumber}`,
            },
          },
          trackingEvents: {
            create: {
              actorId: requesterId,
              status: ShipmentStatus.CREATED,
              eventType: "SHIPMENT_CREATED",
              location: `${originDistrict}, ${originState}`,
              city: originDistrict,
              state: originState,
              description: `Shipment ${shipmentNumber} created (${totalWeightKg} kg) for order ${order.orderNumber}.`,
              estimatedDeliveryAt: input.estimatedDeliveryAt ?? null,
            },
          },
        },
        include: shipmentInclude,
      });

      await Promise.all([
        createNotification(tx, {
          userId: order.buyerProfile.userId,
          type: NotificationType.SHIPMENT_CREATED,
          title: `Shipment ${shipmentNumber} Created`,
          message: `A shipment (${totalWeightKg} kg) has been created for your order ${order.orderNumber}.`,
          entityType: "Shipment",
          entityId: created.id,
        }),
        createNotification(tx, {
          userId: order.farmerProfile.userId,
          type: NotificationType.SHIPMENT_CREATED,
          title: `Shipment ${shipmentNumber} Created`,
          message: `Shipment ${shipmentNumber} (${totalWeightKg} kg) recorded for order ${order.orderNumber}.`,
          entityType: "Shipment",
          entityId: created.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: requesterId,
            action: "SHIPMENT_CREATED",
            resource: "Shipment",
            resourceId: created.id,
            metadata: {
              shipmentNumber,
              orderId: order.id,
              orderNumber: order.orderNumber,
              totalWeightKg,
              itemCount: shipmentItemsData.length,
            },
          },
        }),
      ]);

      return {
        shipment: sanitizeShipmentForRole(created, requesterRole),
        replayed: false,
      };
    });

    return result;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002" &&
      input.idempotencyKey
    ) {
      const existing = await prisma.shipment.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: shipmentInclude,
      });
      if (existing) {
        if (existing.orderId !== input.orderId) {
          throw new AppError(
            "Idempotency key has already been used for a different purchase order",
            409,
            "IDEMPOTENCY_KEY_CONFLICT"
          );
        }
        if (!isAuthorizedToViewShipment(existing, requesterId, requesterRole)) {
          throw new AppError("You are not authorized to access this shipment", 403, "FORBIDDEN");
        }
        return {
          shipment: sanitizeShipmentForRole(existing, requesterRole),
          replayed: true,
        };
      }
    }
    throw error;
  }
}

export async function listShipments(
  requesterId: string,
  requesterRole: UserRole,
  query: Partial<ListShipmentsQuery> = {}
) {
  let where: Prisma.ShipmentWhereInput = {};

  if (requesterRole === UserRole.FARMER) {
    where = { farmerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole === UserRole.BUYER) {
    where = { buyerProfile: { is: { userId: requesterId } } };
  } else if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    where = { logisticsProfile: { is: { userId: requesterId } } };
  } else if (requesterRole !== UserRole.ADMIN) {
    throw new AppError("Unauthorized role", 403, "FORBIDDEN");
  }

  if (query.status) {
    where.status = query.status;
  }
  if (query.orderId) {
    where.orderId = query.orderId;
  }

  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit ?? 50)));
  const skip = (page - 1) * limit;

  const [rows, total] = await Promise.all([
    prisma.shipment.findMany({
      where,
      include: shipmentInclude,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.shipment.count({ where }),
  ]);

  return {
    shipments: rows.map((row) => sanitizeShipmentForRole(row, requesterRole)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getShipmentDetail(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string
) {
  const shipment = await prisma.shipment.findUnique({
    where: { id: shipmentId },
    include: shipmentInclude,
  });

  if (!shipment) {
    throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
  }

  if (!isAuthorizedToViewShipment(shipment, requesterId, requesterRole)) {
    throw new AppError("You are not authorized to view this shipment", 403, "FORBIDDEN");
  }

  return sanitizeShipmentForRole(shipment, requesterRole);
}

/**
 * Lists active, verified logistics partners for Admin assignment workflows,
 * optionally filtered by origin and destination state coverage.
 */
export async function listEligibleLogisticsPartners(query: ListPartnersQuery = {}) {
  const partners = await prisma.logisticsProfile.findMany({
    where: {
      verificationStatus: VerificationStatus.VERIFIED,
      fleetSize: { gte: 1 },
      user: {
        is: {
          role: UserRole.LOGISTICS_PARTNER,
          isActive: true,
        },
      },
    },
    select: {
      id: true,
      userId: true,
      companyName: true,
      fleetSize: true,
      serviceStates: true,
      vehicleTypes: true,
      verificationStatus: true,
      verifiedAt: true,
      user: {
        select: {
          id: true,
          fullName: true,
          isActive: true,
        },
      },
    },
    orderBy: { companyName: "asc" },
  });

  return partners.filter((partner) => {
    if (partner.vehicleTypes.length === 0) return false;
    if (query.originState && !isStateCoveredByPartner(partner.serviceStates, query.originState)) {
      return false;
    }
    if (
      query.destinationState &&
      !isStateCoveredByPartner(partner.serviceStates, query.destinationState)
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Admin-only transactional assignment & reassignment of an active, verified
 * logistics partner to an eligible shipment.
 */
export async function assignLogisticsPartner(
  adminUserId: string,
  adminRole: UserRole,
  shipmentId: string,
  input: AssignShipmentInput
) {
  if (adminRole !== UserRole.ADMIN) {
    throw new AppError(
      "Only administrators may assign or reassign logistics partners",
      403,
      "FORBIDDEN"
    );
  }

  const updatedShipment = await prisma.$transaction(async (tx) => {
    // Row-level lock on Shipment serializes concurrent assignment/reassignment attempts
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true, organizationName: true } },
        farmerProfile: { select: { userId: true, farmOrFpoName: true } },
        logisticsProfile: {
          select: {
            id: true,
            userId: true,
            companyName: true,
          },
        },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    if (!ASSIGNABLE_SHIPMENT_STATUSES.includes(shipment.status)) {
      throw new AppError(
        `Shipment in status ${shipment.status} cannot be assigned or reassigned`,
        409,
        "SHIPMENT_NOT_ASSIGNABLE"
      );
    }

    let targetUser: {
      id: string;
      role: UserRole;
      isActive: boolean;
      logisticsProfile: {
        id: string;
        userId: string;
        companyName: string;
        fleetSize: number;
        serviceStates: string[];
        vehicleTypes: string[];
        verificationStatus: VerificationStatus;
      } | null;
    } | null = null;

    if (input.partnerUserId) {
      targetUser = await tx.user.findUnique({
        where: { id: input.partnerUserId },
        select: {
          id: true,
          role: true,
          isActive: true,
          logisticsProfile: {
            select: {
              id: true,
              userId: true,
              companyName: true,
              fleetSize: true,
              serviceStates: true,
              vehicleTypes: true,
              verificationStatus: true,
            },
          },
        },
      });
      if (!targetUser) {
        throw new AppError("Target user not found", 404, "PARTNER_USER_NOT_FOUND");
      }
      if (targetUser.role !== UserRole.LOGISTICS_PARTNER) {
        throw new AppError(
          "Assigned user must hold the LOGISTICS_PARTNER role",
          400,
          "INVALID_PARTNER_ROLE"
        );
      }
      if (!targetUser.isActive) {
        throw new AppError("Logistics partner account is inactive", 403, "PARTNER_ACCOUNT_INACTIVE");
      }
      if (!targetUser.logisticsProfile) {
        throw new AppError(
          "Logistics partner has not created a LogisticsProfile",
          400,
          "MISSING_LOGISTICS_PROFILE"
        );
      }
      if (
        input.logisticsProfileId &&
        targetUser.logisticsProfile.id !== input.logisticsProfileId
      ) {
        throw new AppError(
          "Provided logisticsProfileId does not match partnerUserId",
          400,
          "PARTNER_IDENTIFIER_MISMATCH"
        );
      }
    } else if (input.logisticsProfileId) {
      const profileRecord = await tx.logisticsProfile.findUnique({
        where: { id: input.logisticsProfileId },
        select: {
          id: true,
          userId: true,
          companyName: true,
          fleetSize: true,
          serviceStates: true,
          vehicleTypes: true,
          verificationStatus: true,
          user: {
            select: {
              id: true,
              role: true,
              isActive: true,
            },
          },
        },
      });
      if (!profileRecord) {
        throw new AppError("Logistics profile not found", 404, "LOGISTICS_PROFILE_NOT_FOUND");
      }
      if (profileRecord.user.role !== UserRole.LOGISTICS_PARTNER) {
        throw new AppError(
          "Assigned profile does not belong to a LOGISTICS_PARTNER",
          400,
          "INVALID_PARTNER_ROLE"
        );
      }
      if (!profileRecord.user.isActive) {
        throw new AppError("Logistics partner account is inactive", 403, "PARTNER_ACCOUNT_INACTIVE");
      }
      targetUser = {
        id: profileRecord.user.id,
        role: profileRecord.user.role,
        isActive: profileRecord.user.isActive,
        logisticsProfile: profileRecord,
      };
    }

    if (!targetUser || !targetUser.logisticsProfile) {
      throw new AppError("Valid logistics partner is required", 400, "PARTNER_REQUIRED");
    }

    const targetProfile = targetUser.logisticsProfile;

    if (targetProfile.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new AppError(
        `Logistics partner ${targetProfile.companyName} is ${targetProfile.verificationStatus} and not verified`,
        409,
        "PARTNER_NOT_VERIFIED"
      );
    }

    if (targetProfile.fleetSize < 1 || targetProfile.vehicleTypes.length === 0) {
      throw new AppError(
        "Logistics partner must have an active fleet and registered vehicle types",
        400,
        "PARTNER_NO_ACTIVE_FLEET"
      );
    }

    if (
      !isStateCoveredByPartner(targetProfile.serviceStates, shipment.originState) ||
      !isStateCoveredByPartner(targetProfile.serviceStates, shipment.destinationState)
    ) {
      throw new AppError(
        `Logistics partner ${targetProfile.companyName} does not cover route ${shipment.originState} -> ${shipment.destinationState}`,
        422,
        "PARTNER_SERVICE_AREA_MISMATCH"
      );
    }

    if (input.vehicleType) {
      const normalizedVehicle = input.vehicleType.trim().toLowerCase();
      const supportsVehicle = targetProfile.vehicleTypes.some(
        (vt) => vt.trim().toLowerCase() === normalizedVehicle
      );
      if (!supportsVehicle) {
        throw new AppError(
          `Logistics partner ${targetProfile.companyName} does not support vehicle type ${input.vehicleType}`,
          400,
          "PARTNER_VEHICLE_UNSUPPORTED"
        );
      }
    }

    if (shipment.logisticsProfileId === targetProfile.id) {
      throw new AppError(
        `Logistics partner ${targetProfile.companyName} is already assigned to shipment ${shipment.shipmentNumber}`,
        409,
        "PARTNER_ALREADY_ASSIGNED"
      );
    }

    const isReassignment = shipment.logisticsProfileId !== null;
    const cleanReason = input.reason?.trim() || "";

    if (isReassignment && cleanReason.length < 3) {
      throw new AppError(
        "A reassignment reason of at least 3 characters is required when replacing an assigned partner",
        400,
        "REASSIGNMENT_REASON_REQUIRED"
      );
    }

    const now = new Date();
    const assignmentReason = cleanReason || "Initial partner assignment";
    const previousLogisticsProfileId = shipment.logisticsProfileId;
    const previousLogisticsUserId = shipment.logisticsProfile?.userId ?? null;
    const previousPartnerName = shipment.logisticsProfile?.companyName ?? null;

    if (isReassignment) {
      await tx.shipmentAssignment.updateMany({
        where: { shipmentId: shipment.id, isActive: true },
        data: {
          isActive: false,
          unassignedAt: now,
        },
      });
    }

    await tx.shipmentAssignment.create({
      data: {
        shipmentId: shipment.id,
        logisticsProfileId: targetProfile.id,
        previousLogisticsProfileId,
        assignedById: adminUserId,
        reason: assignmentReason,
        isActive: true,
        assignedAt: now,
      },
    });

    const nextStatus = ShipmentStatus.PARTNER_ASSIGNED;

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        logisticsProfileId: targetProfile.id,
        status: nextStatus,
        ...(shipment.status === ShipmentStatus.PICKUP_SCHEDULED ? { estimatedPickupAt: null } : {}),
      },
    });

    if (shipment.status !== nextStatus) {
      await tx.shipmentStatusHistory.create({
        data: {
          shipmentId: shipment.id,
          previousStatus: shipment.status,
          newStatus: nextStatus,
          updatedById: adminUserId,
          location: `${shipment.originDistrict}, ${shipment.originState}`,
          remarks: isReassignment
            ? `Reassigned from ${previousPartnerName ?? "previous partner"} to ${targetProfile.companyName}`
            : `Assigned to ${targetProfile.companyName}`,
        },
      });
    }

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: adminUserId,
        status: nextStatus,
        eventType: isReassignment ? "PARTNER_REASSIGNED" : "PARTNER_ASSIGNED",
        location: `${shipment.originDistrict}, ${shipment.originState}`,
        city: shipment.originDistrict,
        state: shipment.originState,
        description: isReassignment
          ? `Carrier reassigned to ${targetProfile.companyName} for shipment ${shipment.shipmentNumber}.`
          : `Logistics partner ${targetProfile.companyName} assigned to shipment ${shipment.shipmentNumber}.`,
        occurredAt: now,
      },
    });

    // Deduplicated role notifications
    const notifMap = new Map<string, { title: string; message: string }>();

    notifMap.set(targetUser.id, {
      title: `Assigned to Shipment ${shipment.shipmentNumber}`,
      message: `You have been assigned shipment ${shipment.shipmentNumber} (${shipment.originDistrict}, ${shipment.originState} -> ${shipment.destinationCity}, ${shipment.destinationState}).`,
    });

    if (isReassignment && previousLogisticsUserId && previousLogisticsUserId !== targetUser.id) {
      notifMap.set(previousLogisticsUserId, {
        title: `Removed from Shipment ${shipment.shipmentNumber}`,
        message: `You have been unassigned from shipment ${shipment.shipmentNumber}. Reason: ${assignmentReason}`,
      });
    }

    notifMap.set(shipment.buyerProfile.userId, {
      title: isReassignment
        ? `Carrier Reassigned on ${shipment.shipmentNumber}`
        : `Logistics Partner Assigned on ${shipment.shipmentNumber}`,
      message: `${targetProfile.companyName} is assigned to deliver your shipment ${shipment.shipmentNumber}.`,
    });

    notifMap.set(shipment.farmerProfile.userId, {
      title: isReassignment
        ? `Carrier Reassigned on ${shipment.shipmentNumber}`
        : `Logistics Partner Assigned on ${shipment.shipmentNumber}`,
      message: `${targetProfile.companyName} is assigned to pick up shipment ${shipment.shipmentNumber}.`,
    });

    await Promise.all([
      ...Array.from(notifMap.entries()).map(([userId, payload]) =>
        createNotification(tx, {
          userId,
          type: NotificationType.SHIPMENT_PARTNER_ASSIGNED,
          title: payload.title,
          message: payload.message,
          entityType: "Shipment",
          entityId: shipment.id,
        })
      ),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: isReassignment ? "SHIPMENT_PARTNER_REASSIGNED" : "SHIPMENT_PARTNER_ASSIGNED",
          resource: "Shipment",
          resourceId: shipment.id,
          metadata: {
            shipmentId: shipment.id,
            shipmentNumber: shipment.shipmentNumber,
            previousLogisticsProfileId,
            newLogisticsProfileId: targetProfile.id,
            assignedById: adminUserId,
            reason: assignmentReason,
            assignedAt: now.toISOString(),
          },
        },
      }),
    ]);

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updatedShipment, adminRole);
}

function assertAssignedPartnerOrAdmin(
  shipment: {
    logisticsProfileId: string | null;
    logisticsProfile: { userId: string } | null;
    assignments: { id: string; logisticsProfileId: string; isActive: boolean }[];
  },
  requesterId: string,
  requesterRole: UserRole
) {
  if (requesterRole === UserRole.ADMIN) {
    return;
  }
  if (requesterRole === UserRole.LOGISTICS_PARTNER) {
    const hasActiveAssignment =
      shipment.logisticsProfileId !== null &&
      shipment.logisticsProfile?.userId === requesterId &&
      shipment.assignments.some(
        (a) => a.logisticsProfileId === shipment.logisticsProfileId && a.isActive
      );
    if (!hasActiveAssignment) {
      throw new AppError(
        "Only the currently assigned active logistics partner or an admin can update this shipment",
        403,
        "FORBIDDEN"
      );
    }
    return;
  }
  throw new AppError(
    "Only the assigned logistics partner or an admin can perform tracking operations",
    403,
    "FORBIDDEN"
  );
}

function validateEtaAgainstShipmentTimeline(
  estimatedDeliveryAt: Date,
  shipment: {
    createdAt: Date;
    estimatedPickupAt: Date | null;
    actualPickupAt: Date | null;
  }
) {
  const baseline = shipment.actualPickupAt ?? shipment.estimatedPickupAt;
  if (baseline && estimatedDeliveryAt.getTime() < baseline.getTime()) {
    throw new AppError(
      "Estimated delivery date/time cannot be earlier than the pickup timestamp",
      400,
      "INVALID_ESTIMATED_DELIVERY"
    );
  }
  if (estimatedDeliveryAt.getTime() < shipment.createdAt.getTime()) {
    throw new AppError(
      "Estimated delivery date/time cannot be earlier than shipment creation",
      400,
      "INVALID_ESTIMATED_DELIVERY"
    );
  }
}

/**
 * Schedules pickup on a PARTNER_ASSIGNED shipment inside a row-locked transaction.
 */
export async function scheduleShipmentPickup(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: SchedulePickupInput
) {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { id: true, userId: true, companyName: true } },
        assignments: {
          where: { isActive: true },
          select: { id: true, logisticsProfileId: true, isActive: true },
        },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

    if (!shipment.logisticsProfileId || !shipment.logisticsProfile) {
      throw new AppError(
        "Assign a logistics partner before scheduling pickup",
        409,
        "PARTNER_NOT_ASSIGNED"
      );
    }

    if (shipment.status === ShipmentStatus.PICKUP_SCHEDULED) {
      throw new AppError(
        "Pickup is already scheduled for this shipment",
        409,
        "PICKUP_ALREADY_SCHEDULED"
      );
    }

    if (shipment.status !== ShipmentStatus.PARTNER_ASSIGNED) {
      throw new AppError(
        `Cannot schedule pickup when shipment status is ${shipment.status}`,
        409,
        "INVALID_STATUS_TRANSITION"
      );
    }

    const now = new Date();
    if (input.estimatedPickupAt.getTime() <= now.getTime()) {
      throw new AppError(
        "Scheduled pickup timestamp must be in the future",
        400,
        "INVALID_PICKUP_TIME"
      );
    }

    if (
      shipment.estimatedDeliveryAt &&
      input.estimatedPickupAt.getTime() > shipment.estimatedDeliveryAt.getTime()
    ) {
      throw new AppError(
        "Scheduled pickup timestamp cannot be later than estimated delivery timestamp",
        400,
        "INVALID_SCHEDULE_WINDOW"
      );
    }

    const last4 = input.driverPhone ? extractLast4Digits(input.driverPhone) : null;
    const driverPhoneMasked = last4 ? maskLast4(last4) : shipment.driverPhoneMasked;
    const istPickup = formatIstDateTime(input.estimatedPickupAt);

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: ShipmentStatus.PICKUP_SCHEDULED,
        estimatedPickupAt: input.estimatedPickupAt,
        vehicleNumber: input.vehicleNumber || shipment.vehicleNumber,
        driverName: input.driverName || shipment.driverName,
        driverPhoneMasked,
      },
    });

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId: shipment.id,
        previousStatus: shipment.status,
        newStatus: ShipmentStatus.PICKUP_SCHEDULED,
        updatedById: requesterId,
        location: `${shipment.originDistrict}, ${shipment.originState}`,
        remarks: input.remarks || `Pickup scheduled for ${istPickup} IST`,
      },
    });

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: requesterId,
        status: ShipmentStatus.PICKUP_SCHEDULED,
        eventType: "PICKUP_SCHEDULED",
        location: `${shipment.originDistrict}, ${shipment.originState}`,
        city: shipment.originDistrict,
        state: shipment.originState,
        description: `Pickup scheduled for ${istPickup} IST by ${shipment.logisticsProfile.companyName}.`,
        estimatedDeliveryAt: shipment.estimatedDeliveryAt,
        occurredAt: now,
      },
    });

    const recipientIds = new Set<string>([
      shipment.farmerProfile.userId,
      shipment.logisticsProfile.userId,
    ]);

    await Promise.all([
      ...Array.from(recipientIds).map((userId) =>
        createNotification(tx, {
          userId,
          type: NotificationType.SHIPMENT_PICKUP_SCHEDULED,
          title: `Pickup Scheduled for ${shipment.shipmentNumber}`,
          message: `Pickup scheduled for ${istPickup} IST from ${shipment.originDistrict}, ${shipment.originState}.`,
          entityType: "Shipment",
          entityId: shipment.id,
        })
      ),
      tx.auditLog.create({
        data: {
          actorId: requesterId,
          action: "SHIPMENT_PICKUP_SCHEDULED",
          resource: "Shipment",
          resourceId: shipment.id,
          metadata: {
            shipmentNumber: shipment.shipmentNumber,
            estimatedPickupAt: input.estimatedPickupAt.toISOString(),
            actorId: requesterId,
          },
        },
      }),
    ]);

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updated, requesterRole);
}

/**
 * Confirms physical farm/warehouse pickup on a PICKUP_SCHEDULED shipment,
 * transitioning to PICKED_UP and recording immutable server timestamps.
 */
export async function confirmShipmentPickup(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: ConfirmPickupInput
) {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { id: true, userId: true, companyName: true } },
        assignments: {
          where: { isActive: true },
          select: { id: true, logisticsProfileId: true, isActive: true },
        },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

    if (!shipment.logisticsProfileId || !shipment.logisticsProfile) {
      throw new AppError("Shipment has no active logistics partner", 409, "PARTNER_NOT_ASSIGNED");
    }

    if (shipment.status === ShipmentStatus.PICKED_UP) {
      throw new AppError("Pickup has already been confirmed", 409, "DUPLICATE_TRANSITION");
    }

    if (shipment.status !== ShipmentStatus.PICKUP_SCHEDULED || !shipment.estimatedPickupAt) {
      throw new AppError(
        `Pickup cannot be confirmed in status ${shipment.status}. Schedule pickup first.`,
        409,
        "INVALID_STATUS_TRANSITION"
      );
    }

    const now = new Date();
    const eventLocation =
      input.location?.trim() || `${shipment.originDistrict}, ${shipment.originState}`;
    const istNow = formatIstDateTime(now);

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: ShipmentStatus.PICKED_UP,
        actualPickupAt: now,
        vehicleNumber: input.vehicleNumber || shipment.vehicleNumber,
        ewayBillNumber: input.ewayBillNumber || shipment.ewayBillNumber,
      },
    });

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId: shipment.id,
        previousStatus: shipment.status,
        newStatus: ShipmentStatus.PICKED_UP,
        updatedById: requesterId,
        location: eventLocation,
        remarks: input.remarks || `Pickup confirmed at ${istNow} IST`,
      },
    });

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: requesterId,
        status: ShipmentStatus.PICKED_UP,
        eventType: "PICKUP_CONFIRMED",
        location: eventLocation,
        city: shipment.originDistrict,
        state: shipment.originState,
        description: `Cargo picked up by ${shipment.logisticsProfile.companyName} at ${istNow} IST.`,
        estimatedDeliveryAt: shipment.estimatedDeliveryAt,
        occurredAt: now,
      },
    });

    await Promise.all([
      createNotification(tx, {
        userId: shipment.buyerProfile.userId,
        type: NotificationType.SHIPMENT_PICKED_UP,
        title: `Shipment ${shipment.shipmentNumber} Picked Up`,
        message: `${shipment.logisticsProfile.companyName} confirmed pickup at ${istNow} IST.`,
        entityType: "Shipment",
        entityId: shipment.id,
      }),
      createNotification(tx, {
        userId: shipment.farmerProfile.userId,
        type: NotificationType.SHIPMENT_PICKED_UP,
        title: `Shipment ${shipment.shipmentNumber} Picked Up`,
        message: `Carrier pickup confirmed at ${istNow} IST.`,
        entityType: "Shipment",
        entityId: shipment.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: requesterId,
          action: "SHIPMENT_PICKUP_CONFIRMED",
          resource: "Shipment",
          resourceId: shipment.id,
          metadata: {
            shipmentNumber: shipment.shipmentNumber,
            actualPickupAt: now.toISOString(),
            location: eventLocation,
          },
        },
      }),
    ]);

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updated, requesterRole);
}

/**
 * Transitions an in-progress shipment across warehouse and transit checkpoints:
 * AT_ORIGIN_WAREHOUSE, IN_TRANSIT, AT_DESTINATION_WAREHOUSE, OUT_FOR_DELIVERY.
 */
export async function updateShipmentTrackingStatus(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: UpdateTrackingStatusInput
) {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { id: true, userId: true, companyName: true } },
        assignments: {
          where: { isActive: true },
          select: { id: true, logisticsProfileId: true, isActive: true },
        },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

    if (shipment.status === input.status) {
      throw new AppError(
        `Shipment is already in status ${input.status}`,
        409,
        "DUPLICATE_TRANSITION"
      );
    }

    const allowedNext = ALLOWED_TRACKING_TRANSITIONS[shipment.status] ?? [];
    if (!allowedNext.includes(input.status)) {
      throw new AppError(
        `Invalid tracking transition from ${shipment.status} to ${input.status}`,
        409,
        "INVALID_STATUS_TRANSITION"
      );
    }

    const now = new Date();
    const nextEta = input.estimatedDeliveryAt ?? shipment.estimatedDeliveryAt;
    if (input.estimatedDeliveryAt) {
      validateEtaAgainstShipmentTimeline(input.estimatedDeliveryAt, shipment);
    }

    const nextDelayed = computeShipmentDelayState({
      status: input.status,
      estimatedDeliveryAt: nextEta,
      previousEstimatedDeliveryAt: shipment.estimatedDeliveryAt,
      existingIsDelayed: shipment.isDelayed,
      explicitDelayFlag: Boolean(input.delayReason?.trim()),
      now,
    });

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: input.status,
        ...(input.estimatedDeliveryAt ? { estimatedDeliveryAt: input.estimatedDeliveryAt } : {}),
        isDelayed: nextDelayed,
        ...(input.delayReason?.trim() ? { delayReason: input.delayReason.trim() } : {}),
      },
    });

    const istNow = formatIstDateTime(now);
    const description =
      input.remarks?.trim() ||
      `Shipment updated to ${input.status.replace(/_/g, " ")} at ${input.location} (${istNow} IST).`;

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId: shipment.id,
        previousStatus: shipment.status,
        newStatus: input.status,
        updatedById: requesterId,
        location: input.location,
        remarks: description,
      },
    });

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: requesterId,
        status: input.status,
        eventType: input.status,
        location: input.location,
        city: input.city || null,
        state: input.state || null,
        description,
        estimatedDeliveryAt: nextEta,
        occurredAt: now,
      },
    });

    const notifType =
      input.status === ShipmentStatus.OUT_FOR_DELIVERY
        ? NotificationType.SHIPMENT_OUT_FOR_DELIVERY
        : input.status === ShipmentStatus.IN_TRANSIT &&
            (shipment.status === ShipmentStatus.PICKED_UP ||
              shipment.status === ShipmentStatus.AT_ORIGIN_WAREHOUSE)
          ? NotificationType.SHIPMENT_DISPATCHED
          : NotificationType.SHIPMENT_IN_TRANSIT;

    await Promise.all([
      createNotification(tx, {
        userId: shipment.buyerProfile.userId,
        type: notifType,
        title: `Shipment ${shipment.shipmentNumber} — ${input.status.replace(/_/g, " ")}`,
        message: description,
        entityType: "Shipment",
        entityId: shipment.id,
      }),
      createNotification(tx, {
        userId: shipment.farmerProfile.userId,
        type: notifType,
        title: `Shipment ${shipment.shipmentNumber} — ${input.status.replace(/_/g, " ")}`,
        message: description,
        entityType: "Shipment",
        entityId: shipment.id,
      }),
      tx.auditLog.create({
        data: {
          actorId: requesterId,
          action: `SHIPMENT_STATUS_${input.status}`,
          resource: "Shipment",
          resourceId: shipment.id,
          metadata: {
            shipmentNumber: shipment.shipmentNumber,
            previousStatus: shipment.status,
            newStatus: input.status,
            location: input.location,
            isDelayed: nextDelayed,
          },
        },
      }),
    ]);

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updated, requesterRole);
}


/**
 * Appends an immutable operational tracking checkpoint without altering status.
 */
export async function addShipmentTrackingEvent(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: CreateTrackingEventInput
) {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { id: true, userId: true } },
        assignments: {
          where: { isActive: true },
          select: { id: true, logisticsProfileId: true, isActive: true },
        },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

    if (!ACTIVE_TRACKING_STATUSES.includes(shipment.status)) {
      throw new AppError(
        `Tracking checkpoints can only be added when shipment is in active transit (current status: ${shipment.status})`,
        409,
        "SHIPMENT_NOT_ACTIVE_FOR_EVENTS"
      );
    }

    const now = new Date();
    const nextEta = input.estimatedDeliveryAt ?? shipment.estimatedDeliveryAt;
    if (input.estimatedDeliveryAt) {
      validateEtaAgainstShipmentTimeline(input.estimatedDeliveryAt, shipment);
    }

    const nextDelayed = computeShipmentDelayState({
      status: shipment.status,
      estimatedDeliveryAt: nextEta,
      previousEstimatedDeliveryAt: shipment.estimatedDeliveryAt,
      existingIsDelayed: shipment.isDelayed,
      explicitDelayFlag: input.isDelayed ?? input.eventType === "DELAY_REPORTED",
      now,
    });

    if (input.estimatedDeliveryAt || nextDelayed !== shipment.isDelayed) {
      await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          ...(input.estimatedDeliveryAt ? { estimatedDeliveryAt: input.estimatedDeliveryAt } : {}),
          isDelayed: nextDelayed,
          ...(nextDelayed && input.eventType === "DELAY_REPORTED"
            ? { delayReason: input.description }
            : {}),
        },
      });
    }

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: requesterId,
        status: shipment.status,
        eventType: input.eventType,
        location: input.location,
        city: input.city || null,
        state: input.state || null,
        description: input.description,
        estimatedDeliveryAt: nextEta,
        occurredAt: now,
      },
    });

    if (nextDelayed && !shipment.isDelayed) {
      await Promise.all([
        createNotification(tx, {
          userId: shipment.buyerProfile.userId,
          type: NotificationType.SHIPMENT_DELAYED,
          title: `Delay Alert on ${shipment.shipmentNumber}`,
          message: `${input.description} (${input.location})`,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
        createNotification(tx, {
          userId: shipment.farmerProfile.userId,
          type: NotificationType.SHIPMENT_DELAYED,
          title: `Delay Alert on ${shipment.shipmentNumber}`,
          message: `${input.description} (${input.location})`,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
      ]);
    }

    await tx.auditLog.create({
      data: {
        actorId: requesterId,
        action: "SHIPMENT_TRACKING_EVENT_ADDED",
        resource: "Shipment",
        resourceId: shipment.id,
        metadata: {
          shipmentNumber: shipment.shipmentNumber,
          eventType: input.eventType,
          location: input.location,
          isDelayed: nextDelayed,
        },
      },
    });

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updated, requesterRole);
}

/**
 * Updates estimatedDeliveryAt, recalculates delay state safely (excluding
 * DELIVERED/CANCELLED/RETURNED shipments), preserves history, and notifies on material changes.
 */
export async function updateShipmentEstimatedDelivery(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: UpdateEstimatedDeliveryInput
) {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { id: true, userId: true } },
        assignments: {
          where: { isActive: true },
          select: { id: true, logisticsProfileId: true, isActive: true },
        },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

    if (TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) {
      throw new AppError(
        `Cannot update estimated delivery on ${shipment.status} shipment`,
        409,
        "SHIPMENT_TERMINAL_STATE"
      );
    }

    validateEtaAgainstShipmentTimeline(input.estimatedDeliveryAt, shipment);

    const now = new Date();
    const prevEta = shipment.estimatedDeliveryAt;
    const isMaterialChange =
      !prevEta || Math.abs(input.estimatedDeliveryAt.getTime() - prevEta.getTime()) >= 15 * 60 * 1000;

    const nextDelayed = computeShipmentDelayState({
      status: shipment.status,
      estimatedDeliveryAt: input.estimatedDeliveryAt,
      previousEstimatedDeliveryAt: prevEta,
      existingIsDelayed: shipment.isDelayed,
      explicitDelayFlag: input.markDelayed,
      now,
    });

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        estimatedDeliveryAt: input.estimatedDeliveryAt,
        isDelayed: nextDelayed,
        delayReason: input.delayReason?.trim() || (nextDelayed ? shipment.delayReason : null),
      },
    });

    const istEta = formatIstDateTime(input.estimatedDeliveryAt);
    const location = input.location?.trim() || `${shipment.originDistrict}, ${shipment.originState}`;
    const eventDesc = nextDelayed
      ? `Delivery estimate updated to ${istEta} IST (Delayed${input.delayReason ? `: ${input.delayReason}` : ""}).`
      : `Estimated delivery updated to ${istEta} IST.`;

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: requesterId,
        status: shipment.status,
        eventType: nextDelayed ? "DELAY_REPORTED" : "ETA_UPDATED",
        location,
        description: eventDesc,
        estimatedDeliveryAt: input.estimatedDeliveryAt,
        occurredAt: now,
      },
    });

    if (isMaterialChange || nextDelayed !== shipment.isDelayed) {
      const notifType = nextDelayed
        ? NotificationType.SHIPMENT_DELAYED
        : NotificationType.SHIPMENT_IN_TRANSIT;
      await Promise.all([
        createNotification(tx, {
          userId: shipment.buyerProfile.userId,
          type: notifType,
          title: nextDelayed
            ? `Delivery Delayed on ${shipment.shipmentNumber}`
            : `Delivery Estimate Updated on ${shipment.shipmentNumber}`,
          message: eventDesc,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
        createNotification(tx, {
          userId: shipment.farmerProfile.userId,
          type: notifType,
          title: nextDelayed
            ? `Delivery Delayed on ${shipment.shipmentNumber}`
            : `Delivery Estimate Updated on ${shipment.shipmentNumber}`,
          message: eventDesc,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
      ]);
    }

    await tx.auditLog.create({
      data: {
        actorId: requesterId,
        action: "SHIPMENT_ETA_UPDATED",
        resource: "Shipment",
        resourceId: shipment.id,
        metadata: {
          shipmentNumber: shipment.shipmentNumber,
          previousEstimatedDeliveryAt: prevEta?.toISOString() ?? null,
          newEstimatedDeliveryAt: input.estimatedDeliveryAt.toISOString(),
          isDelayed: nextDelayed,
          delayReason: input.delayReason || null,
        },
      },
    });

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updated, requesterRole);
}

export const PICKUP_PROOF_ELIGIBLE_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.PICKED_UP,
  ShipmentStatus.AT_ORIGIN_WAREHOUSE,
  ShipmentStatus.IN_TRANSIT,
  ShipmentStatus.AT_DESTINATION_WAREHOUSE,
  ShipmentStatus.OUT_FOR_DELIVERY,
];

export const DELIVERY_FAILURE_ELIGIBLE_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.OUT_FOR_DELIVERY,
  ShipmentStatus.AT_DESTINATION_WAREHOUSE,
];

export const RETURN_ELIGIBLE_STATUSES: ShipmentStatus[] = [
  ShipmentStatus.PICKED_UP,
  ShipmentStatus.AT_ORIGIN_WAREHOUSE,
  ShipmentStatus.IN_TRANSIT,
  ShipmentStatus.AT_DESTINATION_WAREHOUSE,
  ShipmentStatus.OUT_FOR_DELIVERY,
  ShipmentStatus.DELIVERY_FAILED,
];

export const ALLOWED_EXCEPTION_TRANSITIONS: Record<
  ShipmentExceptionStatus,
  ShipmentExceptionStatus[]
> = {
  [ShipmentExceptionStatus.OPEN]: [
    ShipmentExceptionStatus.UNDER_REVIEW,
    ShipmentExceptionStatus.RESOLVED,
    ShipmentExceptionStatus.CLOSED,
  ],
  [ShipmentExceptionStatus.UNDER_REVIEW]: [
    ShipmentExceptionStatus.RESOLVED,
    ShipmentExceptionStatus.CLOSED,
  ],
  [ShipmentExceptionStatus.RESOLVED]: [ShipmentExceptionStatus.CLOSED],
  [ShipmentExceptionStatus.CLOSED]: [],
};

export const ROLE_ALLOWED_SHIPMENT_DOC_TYPES: Record<UserRole, ShipmentDocumentType[]> = {
  [UserRole.ADMIN]: [
    ShipmentDocumentType.PICKUP_PROOF,
    ShipmentDocumentType.DELIVERY_PROOF,
    ShipmentDocumentType.DISPATCH_MANIFEST,
    ShipmentDocumentType.WAYBILL,
    ShipmentDocumentType.RETURN_RECEIPT,
    ShipmentDocumentType.EXCEPTION_EVIDENCE,
  ],
  [UserRole.LOGISTICS_PARTNER]: [
    ShipmentDocumentType.PICKUP_PROOF,
    ShipmentDocumentType.DELIVERY_PROOF,
    ShipmentDocumentType.DISPATCH_MANIFEST,
    ShipmentDocumentType.WAYBILL,
    ShipmentDocumentType.RETURN_RECEIPT,
    ShipmentDocumentType.EXCEPTION_EVIDENCE,
  ],
  [UserRole.FARMER]: [
    ShipmentDocumentType.PICKUP_PROOF,
    ShipmentDocumentType.DELIVERY_PROOF,
    ShipmentDocumentType.DISPATCH_MANIFEST,
    ShipmentDocumentType.WAYBILL,
    ShipmentDocumentType.RETURN_RECEIPT,
    ShipmentDocumentType.EXCEPTION_EVIDENCE,
  ],
  [UserRole.BUYER]: [
    ShipmentDocumentType.PICKUP_PROOF,
    ShipmentDocumentType.DELIVERY_PROOF,
    ShipmentDocumentType.DISPATCH_MANIFEST,
    ShipmentDocumentType.WAYBILL,
    ShipmentDocumentType.EXCEPTION_EVIDENCE,
  ],
};

interface PreparedEncryptedShipmentFile {
  storageKey: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  encryptionIv: string;
  encryptionTag: string;
  scanStatus: MalwareScanStatus;
  scanDetails: string | null;
}

async function prepareEncryptedShipmentFile(
  file: Express.Multer.File,
  actorId: string,
  shipmentId: string,
  documentType: ShipmentDocumentType
): Promise<PreparedEncryptedShipmentFile> {
  const signature = detectAllowedFileSignature(file.buffer, file.mimetype);
  const scanResult = await scanDocumentBuffer(file.buffer);
  if (scanResult.status !== MalwareScanStatus.CLEAN) {
    await prisma.auditLog.create({
      data: {
        actorId,
        action: "SHIPMENT_DOCUMENT_MALWARE_BLOCKED",
        resource: "Shipment",
        resourceId: shipmentId,
        metadata: {
          documentType,
          scanStatus: scanResult.status,
          scanDetails: scanResult.details,
        },
      },
    });
    throw new AppError(
      `Uploaded file failed security scan: ${scanResult.details}`,
      422,
      "MALWARE_DETECTED"
    );
  }

  const sha256Checksum = computeSha256(file.buffer);
  const { ciphertext, ivHex, authTagHex } = encryptBufferAtRest(file.buffer);
  const storageKey = `${crypto.randomUUID()}.enc`;

  await writeEncryptedFile(storageKey, ciphertext);

  return {
    storageKey,
    originalFileName: sanitizeDownloadFilename(file.originalname),
    mimeType: signature.mime,
    fileSizeBytes: file.size,
    sha256Checksum,
    encryptionIv: ivHex,
    encryptionTag: authTagHex,
    scanStatus: scanResult.status,
    scanDetails: scanResult.details ?? null,
  };
}

/**
 * Submits encrypted Proof of Pickup (PDF/JPEG/PNG) linked to DeliveryProof (PICKUP).
 */
export async function submitPickupProof(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: SubmitPickupProofInput,
  file?: Express.Multer.File
) {
  if (!file) {
    throw new AppError("Pickup proof document file is required", 400, "FILE_REQUIRED");
  }

  const prepared = await prepareEncryptedShipmentFile(
    file,
    requesterId,
    shipmentId,
    ShipmentDocumentType.PICKUP_PROOF
  );

  try {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

      const shipment = await tx.shipment.findUnique({
        where: { id: shipmentId },
        include: {
          buyerProfile: { select: { userId: true } },
          farmerProfile: { select: { userId: true } },
          logisticsProfile: { select: { id: true, userId: true, companyName: true } },
          assignments: {
            where: { isActive: true },
            select: { id: true, logisticsProfileId: true, isActive: true },
          },
          deliveryProofs: {
            where: { proofStage: ProofStage.PICKUP },
            select: { id: true },
          },
        },
      });

      if (!shipment) {
        throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
      }

      assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

      if (shipment.deliveryProofs.length > 0) {
        throw new AppError(
          "Proof of pickup has already been submitted for this shipment",
          409,
          "DUPLICATE_PICKUP_PROOF"
        );
      }

      if (!PICKUP_PROOF_ELIGIBLE_STATUSES.includes(shipment.status)) {
        throw new AppError(
          `Proof of pickup cannot be submitted when shipment status is ${shipment.status}`,
          409,
          "INVALID_STATUS_FOR_PICKUP_PROOF"
        );
      }

      const now = new Date();
      const doc = await tx.shipmentDocument.create({
        data: {
          shipmentId: shipment.id,
          uploadedById: requesterId,
          documentType: ShipmentDocumentType.PICKUP_PROOF,
          storageKey: prepared.storageKey,
          originalFileName: prepared.originalFileName,
          mimeType: prepared.mimeType,
          fileSizeBytes: prepared.fileSizeBytes,
          sha256Checksum: prepared.sha256Checksum,
          encryptionIv: prepared.encryptionIv,
          encryptionTag: prepared.encryptionTag,
          scanStatus: prepared.scanStatus,
          scanDetails: prepared.scanDetails,
          notes: input.conditionNotes || "Proof of pickup evidence",
        },
      });

      await tx.deliveryProof.create({
        data: {
          shipmentId: shipment.id,
          proofStage: ProofStage.PICKUP,
          documentId: doc.id,
          recordedById: requesterId,
          receiverName: input.receiverName || null,
          receiverRoleOrRelation: input.receiverRoleOrRelation || null,
          deliveredQuantityKg: Number(shipment.totalWeightKg),
          conditionNotes: input.conditionNotes || null,
          confirmedAt: now,
        },
      });

      const istNow = formatIstDateTime(now);
      await tx.shipmentTrackingEvent.create({
        data: {
          shipmentId: shipment.id,
          actorId: requesterId,
          status: shipment.status,
          eventType: "PICKUP_PROOF_UPLOADED",
          location: `${shipment.originDistrict}, ${shipment.originState}`,
          city: shipment.originDistrict,
          state: shipment.originState,
          description: `Proof of pickup document (${prepared.originalFileName}) uploaded at ${istNow} IST.`,
          occurredAt: now,
        },
      });

      await Promise.all([
        createNotification(tx, {
          userId: shipment.buyerProfile.userId,
          type: NotificationType.SHIPMENT_PICKED_UP,
          title: `Pickup Proof Submitted for ${shipment.shipmentNumber}`,
          message: `Verified pickup evidence has been attached for ${shipment.shipmentNumber}.`,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
        createNotification(tx, {
          userId: shipment.farmerProfile.userId,
          type: NotificationType.SHIPMENT_PICKED_UP,
          title: `Pickup Proof Submitted for ${shipment.shipmentNumber}`,
          message: `Pickup handover document recorded for ${shipment.shipmentNumber}.`,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: requesterId,
            action: "SHIPMENT_PICKUP_PROOF_SUBMITTED",
            resource: "Shipment",
            resourceId: shipment.id,
            metadata: {
              shipmentNumber: shipment.shipmentNumber,
              documentId: doc.id,
              sha256Checksum: prepared.sha256Checksum,
              mimeType: prepared.mimeType,
              fileSizeBytes: prepared.fileSizeBytes,
            },
          },
        }),
      ]);

      return tx.shipment.findUniqueOrThrow({
        where: { id: shipment.id },
        include: shipmentInclude,
      });
    });

    return sanitizeShipmentForRole(updated, requesterRole);
  } catch (error) {
    await secureDeleteEncryptedFile(prepared.storageKey);
    throw error;
  }
}

/**
 * Submits encrypted Proof of Delivery, validates delivered quantity against
 * shipped quantity, creates DeliveryProof (DELIVERY), and completes DELIVERED status
 * without altering Phase 5 PurchaseOrder financials or InventoryBatch counts.
 */
export async function submitDeliveryProof(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: SubmitDeliveryProofInput,
  file?: Express.Multer.File
) {
  if (!file) {
    throw new AppError("Proof of delivery document file is required", 400, "FILE_REQUIRED");
  }

  const prepared = await prepareEncryptedShipmentFile(
    file,
    requesterId,
    shipmentId,
    ShipmentDocumentType.DELIVERY_PROOF
  );

  try {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

      const shipment = await tx.shipment.findUnique({
        where: { id: shipmentId },
        include: {
          buyerProfile: { select: { userId: true } },
          farmerProfile: { select: { userId: true } },
          logisticsProfile: { select: { id: true, userId: true, companyName: true } },
          assignments: {
            where: { isActive: true },
            select: { id: true, logisticsProfileId: true, isActive: true },
          },
          items: true,
          deliveryProofs: {
            where: { proofStage: ProofStage.DELIVERY },
            select: { id: true },
          },
        },
      });

      if (!shipment) {
        throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
      }

      assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

      if (shipment.deliveryProofs.length > 0 || shipment.status === ShipmentStatus.DELIVERED) {
        throw new AppError(
          "Proof of delivery has already been confirmed for this shipment",
          409,
          "DUPLICATE_DELIVERY_PROOF"
        );
      }

      if (shipment.status !== ShipmentStatus.OUT_FOR_DELIVERY) {
        throw new AppError(
          `Shipment must be OUT_FOR_DELIVERY before submitting delivery proof (current status: ${shipment.status})`,
          409,
          "INVALID_STATUS_FOR_DELIVERY_PROOF"
        );
      }

      const shippedTotalGrams = Math.round(Number(shipment.totalWeightKg) * 1000);
      const deliveredGrams = Math.round(Number(input.deliveredQuantityKg) * 1000);

      if (deliveredGrams <= 0 || deliveredGrams > shippedTotalGrams) {
        throw new AppError(
          `Delivered quantity (${input.deliveredQuantityKg} kg) cannot exceed shipped weight (${Number(shipment.totalWeightKg)} kg)`,
          400,
          "INVALID_DELIVERED_QUANTITY"
        );
      }

      if (deliveredGrams < shippedTotalGrams) {
        throw new AppError(
          `Short delivery (${input.deliveredQuantityKg} kg vs ${Number(shipment.totalWeightKg)} kg) cannot mark shipment DELIVERED. Raise a MISSING_ITEMS/DAMAGE exception or record DELIVERY_FAILED.`,
          409,
          "SHORT_DELIVERY_NOT_PERMITTED"
        );
      }

      const now = new Date();
      const istNow = formatIstDateTime(now);

      const doc = await tx.shipmentDocument.create({
        data: {
          shipmentId: shipment.id,
          uploadedById: requesterId,
          documentType: ShipmentDocumentType.DELIVERY_PROOF,
          storageKey: prepared.storageKey,
          originalFileName: prepared.originalFileName,
          mimeType: prepared.mimeType,
          fileSizeBytes: prepared.fileSizeBytes,
          sha256Checksum: prepared.sha256Checksum,
          encryptionIv: prepared.encryptionIv,
          encryptionTag: prepared.encryptionTag,
          scanStatus: prepared.scanStatus,
          scanDetails: prepared.scanDetails,
          notes: input.conditionNotes || `Received by ${input.receiverName}`,
        },
      });

      await tx.deliveryProof.create({
        data: {
          shipmentId: shipment.id,
          proofStage: ProofStage.DELIVERY,
          documentId: doc.id,
          recordedById: requesterId,
          receiverName: input.receiverName,
          receiverRoleOrRelation: input.receiverRoleOrRelation || null,
          deliveredQuantityKg: input.deliveredQuantityKg,
          conditionNotes: input.conditionNotes || null,
          confirmedAt: now,
        },
      });

      for (const item of shipment.items) {
        await tx.shipmentItem.update({
          where: { id: item.id },
          data: { deliveredQuantityKg: item.quantityKg },
        });
      }

      await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: ShipmentStatus.DELIVERED,
          actualDeliveryAt: now,
          isDelayed: false,
        },
      });

      const deliveryDesc = `Delivered ${input.deliveredQuantityKg} kg to ${input.receiverName} at ${istNow} IST.`;

      await tx.shipmentStatusHistory.create({
        data: {
          shipmentId: shipment.id,
          previousStatus: shipment.status,
          newStatus: ShipmentStatus.DELIVERED,
          updatedById: requesterId,
          location: `${shipment.destinationCity}, ${shipment.destinationState}`,
          remarks: deliveryDesc,
        },
      });

      await tx.shipmentTrackingEvent.create({
        data: {
          shipmentId: shipment.id,
          actorId: requesterId,
          status: ShipmentStatus.DELIVERED,
          eventType: "DELIVERED",
          location: `${shipment.destinationCity}, ${shipment.destinationState}`,
          city: shipment.destinationCity,
          state: shipment.destinationState,
          description: deliveryDesc,
          occurredAt: now,
        },
      });

      await Promise.all([
        createNotification(tx, {
          userId: shipment.buyerProfile.userId,
          type: NotificationType.SHIPMENT_DELIVERED,
          title: `Shipment ${shipment.shipmentNumber} Delivered`,
          message: deliveryDesc,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
        createNotification(tx, {
          userId: shipment.farmerProfile.userId,
          type: NotificationType.SHIPMENT_DELIVERED,
          title: `Shipment ${shipment.shipmentNumber} Delivered`,
          message: deliveryDesc,
          entityType: "Shipment",
          entityId: shipment.id,
        }),
        tx.auditLog.create({
          data: {
            actorId: requesterId,
            action: "SHIPMENT_DELIVERY_CONFIRMED",
            resource: "Shipment",
            resourceId: shipment.id,
            metadata: {
              shipmentNumber: shipment.shipmentNumber,
              documentId: doc.id,
              deliveredQuantityKg: input.deliveredQuantityKg,
              receiverName: input.receiverName,
              actualDeliveryAt: now.toISOString(),
            },
          },
        }),
      ]);

      return tx.shipment.findUniqueOrThrow({
        where: { id: shipment.id },
        include: shipmentInclude,
      });
    });

    return sanitizeShipmentForRole(updated, requesterRole);
  } catch (error) {
    await secureDeleteEncryptedFile(prepared.storageKey);
    throw error;
  }
}

/**
 * Records a controlled DELIVERY_FAILED state with mandatory failure reason
 * and notifies buyer, farmer, and active administrators.
 */
export async function markShipmentDeliveryFailed(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: DeliveryFailureInput
) {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { id: true, userId: true } },
        assignments: {
          where: { isActive: true },
          select: { id: true, logisticsProfileId: true, isActive: true },
        },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

    if (!DELIVERY_FAILURE_ELIGIBLE_STATUSES.includes(shipment.status)) {
      throw new AppError(
        `Delivery failure cannot be recorded when shipment status is ${shipment.status}`,
        409,
        "INVALID_STATUS_FOR_DELIVERY_FAILURE"
      );
    }

    const now = new Date();
    const istNow = formatIstDateTime(now);
    const location =
      input.location?.trim() || `${shipment.destinationCity}, ${shipment.destinationState}`;

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: ShipmentStatus.DELIVERY_FAILED,
        failureReason: input.failureReason,
      },
    });

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId: shipment.id,
        previousStatus: shipment.status,
        newStatus: ShipmentStatus.DELIVERY_FAILED,
        updatedById: requesterId,
        location,
        remarks: input.notes ? `${input.failureReason} — ${input.notes}` : input.failureReason,
      },
    });

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: requesterId,
        status: ShipmentStatus.DELIVERY_FAILED,
        eventType: "DELIVERY_FAILED",
        location,
        city: shipment.destinationCity,
        state: shipment.destinationState,
        description: `Delivery failed at ${istNow} IST: ${input.failureReason}`,
        occurredAt: now,
      },
    });

    const admins = await tx.user.findMany({
      where: { role: UserRole.ADMIN, isActive: true },
      select: { id: true },
    });

    const recipients = new Set<string>([
      shipment.buyerProfile.userId,
      shipment.farmerProfile.userId,
      ...admins.map((a) => a.id),
    ]);

    await Promise.all([
      ...Array.from(recipients).map((userId) =>
        createNotification(tx, {
          userId,
          type: NotificationType.SHIPMENT_DELIVERY_FAILED,
          title: `Delivery Failed on ${shipment.shipmentNumber}`,
          message: `Delivery attempt failed at ${location}: ${input.failureReason}`,
          entityType: "Shipment",
          entityId: shipment.id,
        })
      ),
      tx.auditLog.create({
        data: {
          actorId: requesterId,
          action: "SHIPMENT_DELIVERY_FAILED",
          resource: "Shipment",
          resourceId: shipment.id,
          metadata: {
            shipmentNumber: shipment.shipmentNumber,
            previousStatus: shipment.status,
            failureReason: input.failureReason,
            location,
            occurredAt: now.toISOString(),
          },
        },
      }),
    ]);

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updated, requesterRole);
}

/**
 * Raises a shipment exception (DAMAGE, DELAY, MISSING_ITEMS, etc.) with optional
 * encrypted supporting evidence file, notifying participants and active admins.
 */
export async function createShipmentException(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: CreateShipmentExceptionInput,
  file?: Express.Multer.File
) {
  let prepared: PreparedEncryptedShipmentFile | null = null;
  if (file) {
    prepared = await prepareEncryptedShipmentFile(
      file,
      requesterId,
      shipmentId,
      ShipmentDocumentType.EXCEPTION_EVIDENCE
    );
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

      const shipment = await tx.shipment.findUnique({
        where: { id: shipmentId },
        include: {
          buyerProfile: { select: { userId: true } },
          farmerProfile: { select: { userId: true } },
          logisticsProfile: { select: { id: true, userId: true } },
          assignments: {
            where: { isActive: true },
            select: { id: true, logisticsProfileId: true, isActive: true },
          },
        },
      });

      if (!shipment) {
        throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
      }

      assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

      if (shipment.status === ShipmentStatus.CANCELLED) {
        throw new AppError("Cannot raise exceptions on a cancelled shipment", 409, "SHIPMENT_CANCELLED");
      }

      if (
        input.affectedQuantityKg !== undefined &&
        Math.round(input.affectedQuantityKg * 1000) > Math.round(Number(shipment.totalWeightKg) * 1000)
      ) {
        throw new AppError(
          "Affected quantity cannot exceed total shipment weight",
          400,
          "INVALID_AFFECTED_QUANTITY"
        );
      }

      let evidenceDocId: string | null = null;
      if (prepared) {
        const doc = await tx.shipmentDocument.create({
          data: {
            shipmentId: shipment.id,
            uploadedById: requesterId,
            documentType: ShipmentDocumentType.EXCEPTION_EVIDENCE,
            storageKey: prepared.storageKey,
            originalFileName: prepared.originalFileName,
            mimeType: prepared.mimeType,
            fileSizeBytes: prepared.fileSizeBytes,
            sha256Checksum: prepared.sha256Checksum,
            encryptionIv: prepared.encryptionIv,
            encryptionTag: prepared.encryptionTag,
            scanStatus: prepared.scanStatus,
            scanDetails: prepared.scanDetails,
            notes: `Evidence for ${input.exceptionType}: ${input.title}`,
          },
        });
        evidenceDocId = doc.id;
      }

      const createdException = await tx.shipmentException.create({
        data: {
          shipmentId: shipment.id,
          raisedById: requesterId,
          exceptionType: input.exceptionType,
          severity: input.severity,
          title: input.title,
          description: input.description,
          affectedQuantityKg: input.affectedQuantityKg ?? null,
          status: ShipmentExceptionStatus.OPEN,
        },
        include: {
          raisedBy: { select: { id: true, fullName: true, role: true } },
        },
      });

      const now = new Date();
      if (input.exceptionType === "DELAY" && !TERMINAL_SHIPMENT_STATUSES.includes(shipment.status)) {
        await tx.shipment.update({
          where: { id: shipment.id },
          data: { isDelayed: true, delayReason: input.title },
        });
      }

      await tx.shipmentTrackingEvent.create({
        data: {
          shipmentId: shipment.id,
          actorId: requesterId,
          status: shipment.status,
          eventType: "EXCEPTION_RAISED",
          location: `${shipment.originDistrict}, ${shipment.originState}`,
          description: `Exception [${input.exceptionType} / ${input.severity}]: ${input.title}`,
          occurredAt: now,
        },
      });

      const admins = await tx.user.findMany({
        where: { role: UserRole.ADMIN, isActive: true },
        select: { id: true },
      });

      const recipients = new Set<string>([
        shipment.buyerProfile.userId,
        shipment.farmerProfile.userId,
        ...admins.map((a) => a.id),
      ]);

      await Promise.all([
        ...Array.from(recipients).map((userId) =>
          createNotification(tx, {
            userId,
            type: NotificationType.SHIPMENT_EXCEPTION_RAISED,
            title: `Shipment Exception (${input.exceptionType}) on ${shipment.shipmentNumber}`,
            message: `${input.title} — ${input.description}`,
            entityType: "Shipment",
            entityId: shipment.id,
          })
        ),
        tx.auditLog.create({
          data: {
            actorId: requesterId,
            action: "SHIPMENT_EXCEPTION_RAISED",
            resource: "ShipmentException",
            resourceId: createdException.id,
            metadata: {
              shipmentId: shipment.id,
              shipmentNumber: shipment.shipmentNumber,
              exceptionType: input.exceptionType,
              severity: input.severity,
              affectedQuantityKg: input.affectedQuantityKg ?? null,
              evidenceDocId,
            },
          },
        }),
      ]);

      return createdException;
    });

    return result;
  } catch (error) {
    if (prepared) {
      await secureDeleteEncryptedFile(prepared.storageKey);
    }
    throw error;
  }
}

export async function listShipmentExceptions(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string
) {
  const shipment = await prisma.shipment.findUnique({
    where: { id: shipmentId },
    include: {
      farmerProfile: { select: { userId: true } },
      buyerProfile: { select: { userId: true } },
      logisticsProfile: { select: { userId: true } },
    },
  });

  if (!shipment) {
    throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
  }

  if (!isAuthorizedToViewShipment(shipment, requesterId, requesterRole)) {
    throw new AppError("You are not authorized to view exceptions for this shipment", 403, "FORBIDDEN");
  }

  return prisma.shipmentException.findMany({
    where: { shipmentId },
    include: {
      raisedBy: { select: { id: true, fullName: true, role: true } },
      resolvedBy: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function listAdminShipmentExceptions(status?: ShipmentExceptionStatus) {
  return prisma.shipmentException.findMany({
    where: status ? { status } : undefined,
    include: {
      shipment: {
        select: {
          id: true,
          shipmentNumber: true,
          status: true,
          originDistrict: true,
          originState: true,
          destinationCity: true,
          destinationState: true,
          totalWeightKg: true,
          order: { select: { id: true, orderNumber: true } },
          logisticsProfile: { select: { id: true, companyName: true } },
        },
      },
      raisedBy: { select: { id: true, fullName: true, role: true } },
      resolvedBy: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function resolveShipmentException(
  adminUserId: string,
  adminRole: UserRole,
  shipmentId: string,
  exceptionId: string,
  input: ResolveShipmentExceptionInput
) {
  if (adminRole !== UserRole.ADMIN) {
    throw new AppError("Only administrators can review or resolve shipment exceptions", 403, "FORBIDDEN");
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { userId: true } },
      },
    });
    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    const exception = await tx.shipmentException.findUnique({
      where: { id: exceptionId },
    });
    if (!exception || exception.shipmentId !== shipmentId) {
      throw new AppError("Shipment exception not found", 404, "EXCEPTION_NOT_FOUND");
    }

    const allowedNext = ALLOWED_EXCEPTION_TRANSITIONS[exception.status];
    if (!allowedNext.includes(input.status)) {
      throw new AppError(
        `Invalid exception status transition from ${exception.status} to ${input.status}`,
        409,
        "INVALID_EXCEPTION_STATUS_TRANSITION"
      );
    }

    const isTerminalResolution =
      input.status === ShipmentExceptionStatus.RESOLVED ||
      input.status === ShipmentExceptionStatus.CLOSED;
    const now = new Date();

    const updatedException = await tx.shipmentException.update({
      where: { id: exceptionId },
      data: {
        status: input.status,
        resolutionNotes: input.resolutionNotes || exception.resolutionNotes,
        resolutionAction: input.resolutionAction || exception.resolutionAction,
        ...(isTerminalResolution ? { resolvedById: adminUserId, resolvedAt: now } : {}),
      },
      include: {
        raisedBy: { select: { id: true, fullName: true, role: true } },
        resolvedBy: { select: { id: true, fullName: true, role: true } },
      },
    });

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: adminUserId,
        status: shipment.status,
        eventType: isTerminalResolution ? "EXCEPTION_RESOLVED" : "EXCEPTION_UNDER_REVIEW",
        location: `${shipment.originDistrict}, ${shipment.originState}`,
        description: `Admin updated exception (${exception.title}) to ${input.status}${input.resolutionNotes ? `: ${input.resolutionNotes}` : ""}.`,
        occurredAt: now,
      },
    });

    const recipients = new Set<string>([
      shipment.buyerProfile.userId,
      shipment.farmerProfile.userId,
      ...(shipment.logisticsProfile ? [shipment.logisticsProfile.userId] : []),
    ]);

    await Promise.all([
      ...Array.from(recipients).map((userId) =>
        createNotification(tx, {
          userId,
          type: NotificationType.SHIPMENT_EXCEPTION_RESOLVED,
          title: `Exception ${input.status} on ${shipment.shipmentNumber}`,
          message: `${exception.title}: ${input.resolutionNotes || `Status moved to ${input.status}`}`,
          entityType: "Shipment",
          entityId: shipment.id,
        })
      ),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: `SHIPMENT_EXCEPTION_${input.status}`,
          resource: "ShipmentException",
          resourceId: exception.id,
          metadata: {
            shipmentId: shipment.id,
            shipmentNumber: shipment.shipmentNumber,
            previousStatus: exception.status,
            newStatus: input.status,
            resolutionNotes: input.resolutionNotes || null,
            resolutionAction: input.resolutionAction || null,
          },
        },
      }),
    ]);

    return updatedException;
  });
}

/**
 * Initiates a return workflow (ADMIN-authorized) without automatically restoring inventory
 * or modifying PurchaseOrder / OrderPaymentRecord financials.
 */
export async function initiateShipmentReturn(
  adminUserId: string,
  adminRole: UserRole,
  shipmentId: string,
  input: InitiateReturnInput
) {
  if (adminRole !== UserRole.ADMIN) {
    throw new AppError("Only administrators can authorize shipment returns", 403, "FORBIDDEN");
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: {
        buyerProfile: { select: { userId: true } },
        farmerProfile: { select: { userId: true } },
        logisticsProfile: { select: { userId: true } },
      },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    if (!RETURN_ELIGIBLE_STATUSES.includes(shipment.status)) {
      throw new AppError(
        `Return cannot be initiated when shipment status is ${shipment.status}`,
        409,
        "INVALID_STATUS_FOR_RETURN"
      );
    }

    if (
      Math.round(input.returnQuantityKg * 1000) > Math.round(Number(shipment.totalWeightKg) * 1000)
    ) {
      throw new AppError(
        `Return quantity (${input.returnQuantityKg} kg) exceeds shipment weight (${Number(shipment.totalWeightKg)} kg)`,
        400,
        "INVALID_RETURN_QUANTITY"
      );
    }

    const now = new Date();
    const location =
      input.location?.trim() || `${shipment.destinationCity}, ${shipment.destinationState}`;

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: ShipmentStatus.RETURN_INITIATED,
        isDelayed: false,
      },
    });

    await tx.shipmentStatusHistory.create({
      data: {
        shipmentId: shipment.id,
        previousStatus: shipment.status,
        newStatus: ShipmentStatus.RETURN_INITIATED,
        updatedById: adminUserId,
        location,
        remarks: `Return authorized (${input.returnQuantityKg} kg): ${input.returnReason}`,
      },
    });

    await tx.shipmentTrackingEvent.create({
      data: {
        shipmentId: shipment.id,
        actorId: adminUserId,
        status: ShipmentStatus.RETURN_INITIATED,
        eventType: "RETURN_INITIATED",
        location,
        description: `Admin authorized return of ${input.returnQuantityKg} kg: ${input.returnReason}`,
        occurredAt: now,
      },
    });

    const recipients = new Set<string>([
      shipment.buyerProfile.userId,
      shipment.farmerProfile.userId,
      ...(shipment.logisticsProfile ? [shipment.logisticsProfile.userId] : []),
    ]);

    await Promise.all([
      ...Array.from(recipients).map((userId) =>
        createNotification(tx, {
          userId,
          type: NotificationType.SHIPMENT_RETURN_INITIATED,
          title: `Return Initiated for ${shipment.shipmentNumber}`,
          message: `Return authorized (${input.returnQuantityKg} kg): ${input.returnReason}`,
          entityType: "Shipment",
          entityId: shipment.id,
        })
      ),
      tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "SHIPMENT_RETURN_INITIATED",
          resource: "Shipment",
          resourceId: shipment.id,
          metadata: {
            shipmentNumber: shipment.shipmentNumber,
            previousStatus: shipment.status,
            returnQuantityKg: input.returnQuantityKg,
            returnReason: input.returnReason,
            authorizedById: adminUserId,
          },
        },
      }),
    ]);

    return tx.shipment.findUniqueOrThrow({
      where: { id: shipment.id },
      include: shipmentInclude,
    });
  });

  return sanitizeShipmentForRole(updated, adminRole);
}

/**
 * Completes physical return arrival (RETURNED) without automatically altering InventoryBatch
 * or marking actualDeliveryAt as delivered.
 */
export async function confirmShipmentReturn(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string,
  input: ConfirmReturnInput,
  file?: Express.Multer.File
) {
  let prepared: PreparedEncryptedShipmentFile | null = null;
  if (file) {
    prepared = await prepareEncryptedShipmentFile(
      file,
      requesterId,
      shipmentId,
      ShipmentDocumentType.RETURN_RECEIPT
    );
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

      const shipment = await tx.shipment.findUnique({
        where: { id: shipmentId },
        include: {
          buyerProfile: { select: { userId: true } },
          farmerProfile: { select: { userId: true } },
          logisticsProfile: { select: { id: true, userId: true } },
          assignments: {
            where: { isActive: true },
            select: { id: true, logisticsProfileId: true, isActive: true },
          },
        },
      });

      if (!shipment) {
        throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
      }

      assertAssignedPartnerOrAdmin(shipment, requesterId, requesterRole);

      if (shipment.status !== ShipmentStatus.RETURN_INITIATED) {
        throw new AppError(
          `Shipment must be in RETURN_INITIATED before completing return (current status: ${shipment.status})`,
          409,
          "INVALID_STATUS_FOR_RETURN_COMPLETE"
        );
      }

      let returnDocId: string | null = null;
      if (prepared) {
        const doc = await tx.shipmentDocument.create({
          data: {
            shipmentId: shipment.id,
            uploadedById: requesterId,
            documentType: ShipmentDocumentType.RETURN_RECEIPT,
            storageKey: prepared.storageKey,
            originalFileName: prepared.originalFileName,
            mimeType: prepared.mimeType,
            fileSizeBytes: prepared.fileSizeBytes,
            sha256Checksum: prepared.sha256Checksum,
            encryptionIv: prepared.encryptionIv,
            encryptionTag: prepared.encryptionTag,
            scanStatus: prepared.scanStatus,
            scanDetails: prepared.scanDetails,
            notes: input.conditionNotes || "Return receipt",
          },
        });
        returnDocId = doc.id;
      }

      const now = new Date();
      const location =
        input.location?.trim() || `${shipment.originDistrict}, ${shipment.originState}`;

      await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: ShipmentStatus.RETURNED,
          actualDeliveryAt: null,
          isDelayed: false,
        },
      });

      await tx.shipmentStatusHistory.create({
        data: {
          shipmentId: shipment.id,
          previousStatus: shipment.status,
          newStatus: ShipmentStatus.RETURNED,
          updatedById: requesterId,
          location,
          remarks: input.conditionNotes || "Returned cargo received at origin; inventory pending admin inspection",
        },
      });

      await tx.shipmentTrackingEvent.create({
        data: {
          shipmentId: shipment.id,
          actorId: requesterId,
          status: ShipmentStatus.RETURNED,
          eventType: "RETURNED",
          location,
          description: "Cargo returned to origin. Inventory restoration requires explicit admin inspection and adjustment.",
          occurredAt: now,
        },
      });

      const admins = await tx.user.findMany({
        where: { role: UserRole.ADMIN, isActive: true },
        select: { id: true },
      });

      const recipients = new Set<string>([
        shipment.buyerProfile.userId,
        shipment.farmerProfile.userId,
        ...admins.map((a) => a.id),
      ]);

      await Promise.all([
        ...Array.from(recipients).map((userId) =>
          createNotification(tx, {
            userId,
            type: NotificationType.SHIPMENT_RETURNED,
            title: `Shipment ${shipment.shipmentNumber} Returned`,
            message: `Returned shipment arrived at ${location}. Stock requires admin adjustment review.`,
            entityType: "Shipment",
            entityId: shipment.id,
          })
        ),
        tx.auditLog.create({
          data: {
            actorId: requesterId,
            action: "SHIPMENT_RETURNED",
            resource: "Shipment",
            resourceId: shipment.id,
            metadata: {
              shipmentNumber: shipment.shipmentNumber,
              returnDocId,
              location,
            },
          },
        }),
      ]);

      return tx.shipment.findUniqueOrThrow({
        where: { id: shipment.id },
        include: shipmentInclude,
      });
    });

    return sanitizeShipmentForRole(updated, requesterRole);
  } catch (error) {
    if (prepared) {
      await secureDeleteEncryptedFile(prepared.storageKey);
    }
    throw error;
  }
}

/**
 * Explicit Admin-approved inventory adjustment for a RETURNED shipment,
 * using computeNextInventoryState & InventoryAdjustment while preventing double restoration.
 */
export async function adjustReturnedShipmentInventory(
  adminUserId: string,
  adminRole: UserRole,
  shipmentId: string,
  input: ReturnInventoryAdjustmentInput
) {
  if (adminRole !== UserRole.ADMIN) {
    throw new AppError(
      "Only administrators can authorize inventory adjustments for returned shipments",
      403,
      "FORBIDDEN"
    );
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Shipment" WHERE id = ${shipmentId} FOR UPDATE`;

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
      include: { items: true },
    });

    if (!shipment) {
      throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
    }

    if (shipment.status !== ShipmentStatus.RETURNED) {
      throw new AppError(
        `Inventory adjustment is only permitted for RETURNED shipments (current status: ${shipment.status})`,
        409,
        "SHIPMENT_NOT_RETURNED"
      );
    }

    const matchingItems = shipment.items.filter((it) => it.batchId === input.batchId);
    if (matchingItems.length === 0) {
      throw new AppError(
        "Specified batch does not belong to this shipment",
        400,
        "INVALID_BATCH_FOR_SHIPMENT"
      );
    }

    const totalShippedForBatchGrams = matchingItems.reduce(
      (sum, it) => sum + Math.round(Number(it.quantityKg) * 1000),
      0
    );
    const requestedGrams = Math.round(input.quantityKg * 1000);
    if (requestedGrams > totalShippedForBatchGrams) {
      throw new AppError(
        `Requested adjustment (${input.quantityKg} kg) exceeds shipped batch quantity (${Number((totalShippedForBatchGrams / 1000).toFixed(3))} kg)`,
        400,
        "ADJUSTMENT_EXCEEDS_SHIPPED_QTY"
      );
    }

    // Prevent duplicate/double restoration for the same shipment + batch
    const priorAdjustments = await tx.auditLog.findMany({
      where: {
        resource: "Shipment",
        resourceId: shipment.id,
        action: "SHIPMENT_RETURN_INVENTORY_ADJUSTED",
      },
      select: { metadata: true },
    });

    const alreadyAdjustedForBatch = priorAdjustments.some((entry) => {
      const meta = entry.metadata as Record<string, unknown> | null;
      return meta?.batchId === input.batchId;
    });

    if (alreadyAdjustedForBatch) {
      throw new AppError(
        "Inventory adjustment has already been completed for this returned shipment batch",
        409,
        "DUPLICATE_RETURN_INVENTORY_ADJUSTMENT"
      );
    }

    await tx.$queryRaw`SELECT id FROM "InventoryBatch" WHERE id = ${input.batchId} FOR UPDATE`;
    const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: input.batchId } });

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
        adjustmentType: input.adjustmentType,
        quantityKg: input.quantityKg,
        fromReserved: true,
        reason: `Return adjustment (${shipment.shipmentNumber}): ${input.reason}`,
      }
    );

    const updatedBatch = await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: {
        availableQtyKg: nextInv.nextAvailableKg,
        reservedQtyKg: nextInv.nextReservedKg,
        damagedQtyKg: nextInv.nextDamagedKg,
        isLowStock: nextInv.isLowStock,
        status: nextInv.nextStatus,
      },
    });

    const adjustmentRecord = await tx.inventoryAdjustment.create({
      data: {
        batchId: batch.id,
        actorId: adminUserId,
        adjustmentType: input.adjustmentType,
        quantityDeltaKg: nextInv.deltaAvailableKg,
        previousAvailableKg: Number(batch.availableQtyKg),
        newAvailableKg: nextInv.nextAvailableKg,
        reason: `Admin-approved return adjustment (${shipment.shipmentNumber}): ${input.reason}`,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: "SHIPMENT_RETURN_INVENTORY_ADJUSTED",
        resource: "Shipment",
        resourceId: shipment.id,
        metadata: {
          shipmentNumber: shipment.shipmentNumber,
          batchId: batch.id,
          adjustmentId: adjustmentRecord.id,
          adjustmentType: input.adjustmentType,
          quantityKg: input.quantityKg,
          reason: input.reason,
        },
      },
    });

    return { batch: updatedBatch, adjustment: adjustmentRecord };
  });
}

export async function listShipmentDocuments(
  requesterId: string,
  requesterRole: UserRole,
  shipmentId: string
) {
  const shipment = await prisma.shipment.findUnique({
    where: { id: shipmentId },
    include: {
      farmerProfile: { select: { userId: true } },
      buyerProfile: { select: { userId: true } },
      logisticsProfile: { select: { userId: true } },
    },
  });

  if (!shipment) {
    throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
  }

  if (!isAuthorizedToViewShipment(shipment, requesterId, requesterRole)) {
    throw new AppError("You are not authorized to view documents for this shipment", 403, "FORBIDDEN");
  }

  const allowedTypes = ROLE_ALLOWED_SHIPMENT_DOC_TYPES[requesterRole] ?? [];

  return prisma.shipmentDocument.findMany({
    where: {
      shipmentId,
      documentType: { in: allowedTypes },
    },
    select: {
      id: true,
      shipmentId: true,
      documentType: true,
      originalFileName: true,
      mimeType: true,
      fileSizeBytes: true,
      sha256Checksum: true,
      scanStatus: true,
      notes: true,
      uploadedAt: true,
    },
    orderBy: { uploadedAt: "desc" },
  });
}

export async function downloadShipmentDocument(params: {
  shipmentId: string;
  documentId: string;
  requesterId: string;
  requesterRole: UserRole;
}) {
  const shipment = await prisma.shipment.findUnique({
    where: { id: params.shipmentId },
    include: {
      farmerProfile: { select: { userId: true } },
      buyerProfile: { select: { userId: true } },
      logisticsProfile: { select: { userId: true } },
    },
  });

  if (!shipment) {
    throw new AppError("Shipment not found", 404, "SHIPMENT_NOT_FOUND");
  }

  const doc = await prisma.shipmentDocument.findUnique({
    where: { id: params.documentId },
  });

  if (!doc || doc.shipmentId !== params.shipmentId) {
    throw new AppError("Shipment document not found", 404, "DOCUMENT_NOT_FOUND");
  }

  const authorized = isAuthorizedToViewShipment(
    shipment,
    params.requesterId,
    params.requesterRole
  );
  const allowedTypes = ROLE_ALLOWED_SHIPMENT_DOC_TYPES[params.requesterRole] ?? [];

  if (!authorized || !allowedTypes.includes(doc.documentType)) {
    await prisma.auditLog.create({
      data: {
        actorId: params.requesterId,
        action: "SHIPMENT_UNAUTHORIZED_DOC_ACCESS",
        resource: "ShipmentDocument",
        resourceId: doc.id,
        metadata: { shipmentId: params.shipmentId, documentType: doc.documentType },
      },
    });
    throw new AppError(
      "You are not authorized to access this shipment document",
      403,
      "FORBIDDEN"
    );
  }

  if (doc.scanStatus !== MalwareScanStatus.CLEAN) {
    throw new AppError(
      "Document is quarantined and cannot be downloaded",
      403,
      "DOCUMENT_QUARANTINED"
    );
  }

  const ciphertext = await readEncryptedFile(doc.storageKey);
  const plaintext = decryptBufferAtRest(ciphertext, doc.encryptionIv, doc.encryptionTag);

  if (computeSha256(plaintext) !== doc.sha256Checksum) {
    throw new AppError(
      "Document integrity verification failed",
      500,
      "DOCUMENT_INTEGRITY_ERROR"
    );
  }

  await prisma.auditLog.create({
    data: {
      actorId: params.requesterId,
      action: "SHIPMENT_DOCUMENT_DOWNLOADED",
      resource: "ShipmentDocument",
      resourceId: doc.id,
      metadata: {
        shipmentId: params.shipmentId,
        documentType: doc.documentType,
      },
    },
  });

  return {
    buffer: plaintext,
    mimeType: doc.mimeType,
    fileName: sanitizeDownloadFilename(doc.originalFileName),
  };
}
