import {
  BatchMovementType,
  BatchStatus,
  InventoryAdjustmentType,
  TraceabilityStage,
  WeightUnit,
} from "@prisma/client";
import { z } from "zod";

export const createBatchSchema = z.object({
  cropListingId: z.string().uuid("Valid crop listing ID is required"),
  warehouseId: z.string().uuid("Valid warehouse ID is required").optional().or(z.literal("")),
  quantity: z.coerce.number().positive("Batch quantity must be positive").max(1000000),
  weightUnit: z.nativeEnum(WeightUnit).default(WeightUnit.QUINTAL),
  lowStockThresholdKg: z.coerce.number().min(0).max(100000).default(100),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
});

export const updateBatchSchema = z.object({
  warehouseId: z.string().uuid().nullable().optional(),
  lowStockThresholdKg: z.coerce.number().min(0).max(100000).optional(),
  status: z
    .enum([BatchStatus.AVAILABLE, BatchStatus.LOW_STOCK, BatchStatus.QUARANTINED, BatchStatus.ARCHIVED])
    .optional(),
});

export const adjustInventorySchema = z.object({
  adjustmentType: z.enum([
    InventoryAdjustmentType.ADD_STOCK,
    InventoryAdjustmentType.RESERVE,
    InventoryAdjustmentType.RELEASE_RESERVATION,
    InventoryAdjustmentType.MARK_SOLD,
    InventoryAdjustmentType.MARK_DAMAGED,
    InventoryAdjustmentType.CORRECTION,
  ]),
  quantityKg: z.coerce.number().refine((v) => v !== 0, "Quantity cannot be zero"),
  fromReserved: z.boolean().default(false),
  reason: z.string().trim().min(3, "Adjustment reason is required").max(400),
});

export const createBatchMovementSchema = z.object({
  movementType: z.nativeEnum(BatchMovementType),
  toWarehouseId: z.string().uuid().optional().or(z.literal("")),
  quantityKg: z.coerce.number().positive("Movement quantity must be positive").max(1000000),
  locationLabel: z.string().trim().min(2, "Location label is required").max(120),
  stage: z.nativeEnum(TraceabilityStage).optional(),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
});

export const listMyBatchesQuerySchema = z.object({
  status: z.nativeEnum(BatchStatus).optional(),
  lowStockOnly: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export type CreateBatchInput = z.infer<typeof createBatchSchema>;
export type UpdateBatchInput = z.infer<typeof updateBatchSchema>;
export type AdjustInventoryInput = z.infer<typeof adjustInventorySchema>;
export type CreateBatchMovementInput = z.infer<typeof createBatchMovementSchema>;
export type ListMyBatchesQuery = z.infer<typeof listMyBatchesQuerySchema>;
