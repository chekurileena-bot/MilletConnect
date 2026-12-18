import crypto from "node:crypto";
import QRCode from "qrcode";
import {
  BatchMovementType,
  BatchStatus,
  InventoryAdjustmentType,
  MilletType,
  Prisma,
  TraceabilityStage,
  UserRole,
} from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { toKilograms } from "../../utils/units";
import type {
  AdjustInventoryInput,
  CreateBatchInput,
  CreateBatchMovementInput,
  ListMyBatchesQuery,
  UpdateBatchInput,
} from "./batches.schema";

export function generateBatchCode(milletType: MilletType): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `MC-${milletType}-${year}-${suffix}`;
}

export function buildTraceabilityUrl(batchCode: string): string {
  const base = env.FRONTEND_URL.replace(/\/$/, "");
  return `${base}/traceability/${encodeURIComponent(batchCode)}`;
}

export async function generateBatchQrDataUrl(batchCode: string): Promise<string> {
  return QRCode.toDataURL(buildTraceabilityUrl(batchCode), {
    width: 240,
    margin: 2,
    color: {
      dark: "#1B261E",
      light: "#FFFFFF",
    },
  });
}

export interface InventoryMathState {
  availableQtyKg: number;
  reservedQtyKg: number;
  soldQtyKg: number;
  damagedQtyKg: number;
  lowStockThresholdKg: number;
  currentStatus: BatchStatus;
}

export function computeNextInventoryState(
  state: InventoryMathState,
  input: AdjustInventoryInput
): {
  nextAvailableKg: number;
  nextReservedKg: number;
  nextSoldKg: number;
  nextDamagedKg: number;
  deltaAvailableKg: number;
  isLowStock: boolean;
  nextStatus: BatchStatus;
} {
  const qty = Number(input.quantityKg);
  if (input.adjustmentType !== InventoryAdjustmentType.CORRECTION && qty <= 0) {
    throw new AppError("Quantity must be greater than zero for this adjustment", 400, "INVALID_QTY");
  }

  let nextAvailableKg = state.availableQtyKg;
  let nextReservedKg = state.reservedQtyKg;
  let nextSoldKg = state.soldQtyKg;
  let nextDamagedKg = state.damagedQtyKg;

  switch (input.adjustmentType) {
    case InventoryAdjustmentType.ADD_STOCK:
      nextAvailableKg += qty;
      break;

    case InventoryAdjustmentType.RESERVE:
      if (nextAvailableKg < qty) {
        throw new AppError(
          `Insufficient available stock (${nextAvailableKg} kg available, requested ${qty} kg).`,
          409,
          "INSUFFICIENT_STOCK"
        );
      }
      nextAvailableKg -= qty;
      nextReservedKg += qty;
      break;

    case InventoryAdjustmentType.RELEASE_RESERVATION:
      if (nextReservedKg < qty) {
        throw new AppError(
          `Insufficient reserved stock (${nextReservedKg} kg reserved, requested ${qty} kg).`,
          409,
          "INSUFFICIENT_RESERVED_STOCK"
        );
      }
      nextReservedKg -= qty;
      nextAvailableKg += qty;
      break;

    case InventoryAdjustmentType.MARK_SOLD:
      if (input.fromReserved) {
        if (nextReservedKg < qty) {
          throw new AppError(
            `Insufficient reserved stock (${nextReservedKg} kg reserved, requested ${qty} kg).`,
            409,
            "INSUFFICIENT_RESERVED_STOCK"
          );
        }
        nextReservedKg -= qty;
      } else {
        if (nextAvailableKg < qty) {
          throw new AppError(
            `Insufficient available stock (${nextAvailableKg} kg available, requested ${qty} kg).`,
            409,
            "INSUFFICIENT_STOCK"
          );
        }
        nextAvailableKg -= qty;
      }
      nextSoldKg += qty;
      break;

    case InventoryAdjustmentType.MARK_DAMAGED:
      if (nextAvailableKg < qty) {
        throw new AppError(
          `Insufficient available stock (${nextAvailableKg} kg available, marked damaged ${qty} kg).`,
          409,
          "INSUFFICIENT_STOCK"
        );
      }
      nextAvailableKg -= qty;
      nextDamagedKg += qty;
      break;

    case InventoryAdjustmentType.CORRECTION:
      if (nextAvailableKg + qty < 0) {
        throw new AppError(
          `Correction would make available stock negative (${nextAvailableKg} kg available).`,
          409,
          "INSUFFICIENT_STOCK"
        );
      }
      nextAvailableKg += qty;
      break;
  }

  nextAvailableKg = Number(nextAvailableKg.toFixed(3));
  nextReservedKg = Number(nextReservedKg.toFixed(3));
  nextSoldKg = Number(nextSoldKg.toFixed(3));
  nextDamagedKg = Number(nextDamagedKg.toFixed(3));

  const isLowStock = nextAvailableKg <= state.lowStockThresholdKg;

  let nextStatus = state.currentStatus;
  if (state.currentStatus !== BatchStatus.QUARANTINED && state.currentStatus !== BatchStatus.ARCHIVED) {
    if (nextAvailableKg === 0 && nextReservedKg === 0) {
      nextStatus = BatchStatus.DEPLETED;
    } else if (nextAvailableKg === 0 && nextReservedKg > 0) {
      nextStatus = BatchStatus.RESERVED;
    } else if (isLowStock) {
      nextStatus = BatchStatus.LOW_STOCK;
    } else {
      nextStatus = BatchStatus.AVAILABLE;
    }
  }

  return {
    nextAvailableKg,
    nextReservedKg,
    nextSoldKg,
    nextDamagedKg,
    deltaAvailableKg: Number((nextAvailableKg - state.availableQtyKg).toFixed(3)),
    isLowStock,
    nextStatus,
  };
}

export async function createInventoryBatch(userId: string, input: CreateBatchInput) {
  const cropListing = await prisma.cropListing.findUnique({
    where: { id: input.cropListingId },
    include: {
      farmerProfile: { select: { id: true, userId: true } },
      batches: { select: { initialQtyKg: true } },
    },
  });

  if (!cropListing) {
    throw new AppError("Crop listing not found", 404, "CROP_NOT_FOUND");
  }

  if (cropListing.farmerProfile.userId !== userId) {
    throw new AppError("You can only create batches for your own crop listings", 403, "FORBIDDEN");
  }

  const batchQtyKg = Number(toKilograms(input.quantity, input.weightUnit).toFixed(3));
  const alreadyAllocatedKg = cropListing.batches.reduce(
    (sum, b) => sum + Number(b.initialQtyKg),
    0
  );

  if (alreadyAllocatedKg + batchQtyKg > Number(cropListing.quantityKg)) {
    throw new AppError(
      `Batch quantity (${batchQtyKg} kg) exceeds remaining unallocated listing quantity (${Math.max(
        0,
        Number(cropListing.quantityKg) - alreadyAllocatedKg
      ).toFixed(2)} kg).`,
      400,
      "EXCEEDS_LISTING_QUANTITY"
    );
  }

  let warehouse: { id: string; name: string; district: string; state: string } | null = null;
  if (input.warehouseId) {
    warehouse = await prisma.warehouse.findUnique({
      where: { id: input.warehouseId },
      select: { id: true, name: true, district: true, state: true },
    });
    if (!warehouse) {
      throw new AppError("Selected warehouse not found", 404, "WAREHOUSE_NOT_FOUND");
    }
  }

  const batchCode = generateBatchCode(cropListing.milletType);
  const isLowStock = batchQtyKg <= input.lowStockThresholdKg;
  const publicOrigin = `${cropListing.cultivationDistrict}, ${cropListing.cultivationState}`;

  const createdBatch = await prisma.$transaction(async (tx) => {
    const batch = await tx.inventoryBatch.create({
      data: {
        batchCode,
        cropListingId: cropListing.id,
        farmerProfileId: cropListing.farmerProfile.id,
        warehouseId: warehouse?.id ?? null,
        initialQtyKg: batchQtyKg,
        availableQtyKg: batchQtyKg,
        lowStockThresholdKg: input.lowStockThresholdKg,
        isLowStock,
        status: isLowStock ? BatchStatus.LOW_STOCK : BatchStatus.AVAILABLE,
      },
    });

    await tx.inventoryAdjustment.create({
      data: {
        batchId: batch.id,
        actorId: userId,
        adjustmentType: InventoryAdjustmentType.INITIAL_STOCK,
        quantityDeltaKg: batchQtyKg,
        previousAvailableKg: 0,
        newAvailableKg: batchQtyKg,
        reason: input.notes || "Initial harvest batch creation",
      },
    });

    await tx.batchMovement.create({
      data: {
        batchId: batch.id,
        toWarehouseId: warehouse?.id ?? null,
        actorId: userId,
        movementType: warehouse ? BatchMovementType.WAREHOUSE_IN : BatchMovementType.HARVEST_INTAKE,
        quantityKg: batchQtyKg,
        locationLabel: warehouse ? `${warehouse.name} (${warehouse.district}, ${warehouse.state})` : publicOrigin,
        notes: input.notes || "Harvest batch registered",
      },
    });

    await tx.batchTraceabilityEvent.create({
      data: {
        batchId: batch.id,
        stage: TraceabilityStage.HARVESTED,
        title: `${cropListing.varietyName} Harvest Batch Registered`,
        location: publicOrigin,
        details: `${batchQtyKg} kg harvested in ${cropListing.harvestSeason} season.`,
        isPublic: true,
        recordedById: userId,
      },
    });

    if (warehouse) {
      await tx.batchTraceabilityEvent.create({
        data: {
          batchId: batch.id,
          stage: TraceabilityStage.WAREHOUSE_STORED,
          title: `Stored at ${warehouse.name}`,
          location: `${warehouse.district}, ${warehouse.state}`,
          details: `Batch allocated to ${warehouse.name}.`,
          isPublic: true,
          recordedById: userId,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: "INVENTORY_BATCH_CREATED",
        resource: "InventoryBatch",
        resourceId: batch.id,
        metadata: { batchCode, batchQtyKg, warehouseId: warehouse?.id ?? null },
      },
    });

    return batch;
  });

  const qrCodeDataUrl = await generateBatchQrDataUrl(createdBatch.batchCode);
  return { batch: createdBatch, qrCodeDataUrl };
}

export async function listFarmerBatches(userId: string, query: ListMyBatchesQuery) {
  const farmerProfile = await prisma.farmerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!farmerProfile) {
    throw new AppError("Farmer profile not found", 404, "FARMER_PROFILE_NOT_FOUND");
  }

  const where: Prisma.InventoryBatchWhereInput = {
    farmerProfileId: farmerProfile.id,
  };
  if (query.status) where.status = query.status;
  if (query.lowStockOnly) where.isLowStock = true;

  const batches = await prisma.inventoryBatch.findMany({
    where,
    include: {
      cropListing: {
        select: {
          id: true,
          title: true,
          milletType: true,
          varietyName: true,
          pricePerKgInr: true,
          cultivationPractice: true,
          organicVerified: true,
        },
      },
      warehouse: {
        select: { id: true, code: true, name: true, district: true, state: true },
      },
      certifications: {
        select: { id: true, status: true, grainGrade: true, isOrganicCert: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return batches;
}

export async function getBatchDetails(
  requesterId: string,
  requesterRole: UserRole,
  batchId: string
) {
  const batch = await prisma.inventoryBatch.findUnique({
    where: { id: batchId },
    include: {
      cropListing: true,
      farmerProfile: {
        select: {
          id: true,
          userId: true,
          farmOrFpoName: true,
          state: true,
          district: true,
        },
      },
      warehouse: true,
      adjustments: {
        include: {
          actor: { select: { id: true, fullName: true, role: true } },
        },
        orderBy: { createdAt: "desc" },
      },
      movements: {
        include: {
          fromWarehouse: { select: { id: true, code: true, name: true } },
          toWarehouse: { select: { id: true, code: true, name: true } },
        },
        orderBy: { movedAt: "desc" },
      },
      certifications: {
        select: {
          id: true,
          moisturePercent: true,
          grainPurityPercent: true,
          foreignMatterPercent: true,
          grainGrade: true,
          inspectionDate: true,
          labName: true,
          certificationRef: true,
          isOrganicCert: true,
          reportOriginalName: true,
          status: true,
          adminRemarks: true,
          reviewedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      },
      traceabilityEvents: {
        orderBy: { occurredAt: "asc" },
      },
    },
  });

  if (!batch) {
    throw new AppError("Inventory batch not found", 404, "BATCH_NOT_FOUND");
  }

  if (requesterRole !== UserRole.ADMIN && batch.farmerProfile.userId !== requesterId) {
    throw new AppError("You are not authorized to access this inventory batch", 403, "FORBIDDEN");
  }

  const qrCodeDataUrl = await generateBatchQrDataUrl(batch.batchCode);
  return {
    batch,
    traceabilityUrl: buildTraceabilityUrl(batch.batchCode),
    qrCodeDataUrl,
  };
}

export async function updateBatchMetadata(
  userId: string,
  batchId: string,
  input: UpdateBatchInput
) {
  const existing = await prisma.inventoryBatch.findUnique({
    where: { id: batchId },
    include: { farmerProfile: { select: { userId: true } } },
  });

  if (!existing) throw new AppError("Inventory batch not found", 404, "BATCH_NOT_FOUND");
  if (existing.farmerProfile.userId !== userId) {
    throw new AppError("You can only update your own inventory batches", 403, "FORBIDDEN");
  }

  const nextThreshold = input.lowStockThresholdKg ?? Number(existing.lowStockThresholdKg);
  const isLowStock = Number(existing.availableQtyKg) <= nextThreshold;

  return prisma.inventoryBatch.update({
    where: { id: batchId },
    data: {
      ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
      ...(input.lowStockThresholdKg !== undefined
        ? { lowStockThresholdKg: input.lowStockThresholdKg, isLowStock }
        : {}),
      ...(input.status ? { status: input.status } : {}),
    },
  });
}

/**
 * Transactionally adjusts batch inventory using PostgreSQL FOR UPDATE row locking
 * to prevent concurrent race conditions and overselling.
 */
export async function adjustBatchInventory(
  requesterId: string,
  requesterRole: UserRole,
  batchId: string,
  input: AdjustInventoryInput
) {
  return prisma.$transaction(async (tx) => {
    // Lock the batch row inside the PostgreSQL transaction
    await tx.$queryRaw`SELECT id FROM "InventoryBatch" WHERE id = ${batchId} FOR UPDATE`;

    const batch = await tx.inventoryBatch.findUnique({
      where: { id: batchId },
      include: { farmerProfile: { select: { userId: true } } },
    });

    if (!batch) {
      throw new AppError("Inventory batch not found", 404, "BATCH_NOT_FOUND");
    }

    if (requesterRole !== UserRole.ADMIN && batch.farmerProfile.userId !== requesterId) {
      throw new AppError("You are not authorized to adjust this batch", 403, "FORBIDDEN");
    }

    if (batch.status === BatchStatus.ARCHIVED) {
      throw new AppError("Archived batches cannot be adjusted", 400, "BATCH_ARCHIVED");
    }

    const next = computeNextInventoryState(
      {
        availableQtyKg: Number(batch.availableQtyKg),
        reservedQtyKg: Number(batch.reservedQtyKg),
        soldQtyKg: Number(batch.soldQtyKg),
        damagedQtyKg: Number(batch.damagedQtyKg),
        lowStockThresholdKg: Number(batch.lowStockThresholdKg),
        currentStatus: batch.status,
      },
      input
    );

    const updatedBatch = await tx.inventoryBatch.update({
      where: { id: batchId },
      data: {
        availableQtyKg: next.nextAvailableKg,
        reservedQtyKg: next.nextReservedKg,
        soldQtyKg: next.nextSoldKg,
        damagedQtyKg: next.nextDamagedKg,
        isLowStock: next.isLowStock,
        status: next.nextStatus,
      },
    });

    const adjustment = await tx.inventoryAdjustment.create({
      data: {
        batchId,
        actorId: requesterId,
        adjustmentType: input.adjustmentType,
        quantityDeltaKg: next.deltaAvailableKg,
        previousAvailableKg: Number(batch.availableQtyKg),
        newAvailableKg: next.nextAvailableKg,
        reason: input.reason,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: requesterId,
        action: `INVENTORY_ADJUSTMENT_${input.adjustmentType}`,
        resource: "InventoryBatch",
        resourceId: batchId,
        metadata: {
          previousAvailableKg: Number(batch.availableQtyKg),
          newAvailableKg: next.nextAvailableKg,
          reason: input.reason,
        },
      },
    });

    return { batch: updatedBatch, adjustment };
  });
}

export async function recordBatchMovement(
  requesterId: string,
  requesterRole: UserRole,
  batchId: string,
  input: CreateBatchMovementInput
) {
  return prisma.$transaction(async (tx) => {
    const batch = await tx.inventoryBatch.findUnique({
      where: { id: batchId },
      include: {
        farmerProfile: { select: { userId: true } },
      },
    });

    if (!batch) {
      throw new AppError("Inventory batch not found", 404, "BATCH_NOT_FOUND");
    }

    if (requesterRole !== UserRole.ADMIN && batch.farmerProfile.userId !== requesterId) {
      throw new AppError("You are not authorized to record movements for this batch", 403, "FORBIDDEN");
    }

    let toWarehouse: { id: string; name: string; district: string; state: string } | null = null;
    if (input.toWarehouseId) {
      toWarehouse = await tx.warehouse.findUnique({
        where: { id: input.toWarehouseId },
        select: { id: true, name: true, district: true, state: true },
      });
      if (!toWarehouse) {
        throw new AppError("Destination warehouse not found", 404, "WAREHOUSE_NOT_FOUND");
      }
    }

    const movement = await tx.batchMovement.create({
      data: {
        batchId,
        fromWarehouseId: batch.warehouseId,
        toWarehouseId: toWarehouse?.id ?? null,
        actorId: requesterId,
        movementType: input.movementType,
        quantityKg: input.quantityKg,
        locationLabel: toWarehouse
          ? `${toWarehouse.name} (${toWarehouse.district}, ${toWarehouse.state})`
          : input.locationLabel,
        notes: input.notes || null,
      },
    });

    if (toWarehouse) {
      await tx.inventoryBatch.update({
        where: { id: batchId },
        data: { warehouseId: toWarehouse.id },
      });
    }

    const defaultStageMap: Record<BatchMovementType, TraceabilityStage> = {
      HARVEST_INTAKE: TraceabilityStage.HARVESTED,
      WAREHOUSE_IN: TraceabilityStage.WAREHOUSE_STORED,
      WAREHOUSE_TRANSFER: TraceabilityStage.WAREHOUSE_STORED,
      QUALITY_SAMPLING: TraceabilityStage.QUALITY_TESTED,
      DISPATCH_OUT: TraceabilityStage.DISPATCHED,
    };

    const eventStage = input.stage ?? defaultStageMap[input.movementType];
    await tx.batchTraceabilityEvent.create({
      data: {
        batchId,
        stage: eventStage,
        title: `${input.movementType.replace(/_/g, " ")} (${input.quantityKg} kg)`,
        location: toWarehouse ? `${toWarehouse.district}, ${toWarehouse.state}` : input.locationLabel,
        details: input.notes || null,
        isPublic: true,
        recordedById: requesterId,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: requesterId,
        action: `BATCH_MOVEMENT_${input.movementType}`,
        resource: "InventoryBatch",
        resourceId: batchId,
        metadata: { movementId: movement.id, quantityKg: input.quantityKg },
      },
    });

    return movement;
  });
}
