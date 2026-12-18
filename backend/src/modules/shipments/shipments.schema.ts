import {
  ExceptionSeverity,
  InventoryAdjustmentType,
  ShipmentExceptionStatus,
  ShipmentExceptionType,
  ShipmentStatus,
  WeightUnit,
} from "@prisma/client";
import { z } from "zod";

const indianPinCodeRegex = /^[1-9][0-9]{5}$/;

export const shipmentItemInputSchema = z.object({
  orderItemId: z.string().uuid("Valid purchase order item ID is required"),
  quantity: z.coerce.number().positive("Shipment item quantity must be positive").max(1000000),
  weightUnit: z.nativeEnum(WeightUnit).optional(),
});

export const createShipmentSchema = z
  .object({
    orderId: z.string().uuid("Valid purchase order ID is required"),
    idempotencyKey: z
      .string()
      .trim()
      .min(4, "Idempotency key must be at least 4 characters")
      .max(120)
      .optional(),
    allowPartialShipment: z.boolean().default(true),
    originWarehouseId: z.string().uuid("Invalid origin warehouse ID").optional(),
    originDistrict: z.string().trim().min(2, "Origin district is required").max(80).optional(),
    originState: z.string().trim().min(2, "Origin state is required").max(80).optional(),
    originPinCode: z
      .string()
      .trim()
      .regex(indianPinCodeRegex, "Enter a valid 6-digit origin PIN code")
      .optional(),
    dispatchAddress: z.string().trim().min(5).max(300).optional().or(z.literal("")),
    vehicleNumber: z.string().trim().min(4).max(30).optional().or(z.literal("")),
    driverName: z.string().trim().min(2).max(100).optional().or(z.literal("")),
    driverPhone: z.string().trim().min(4).max(20).optional().or(z.literal("")),
    ewayBillNumber: z.string().trim().min(4).max(50).optional().or(z.literal("")),
    estimatedPickupAt: z.coerce.date().optional(),
    estimatedDeliveryAt: z.coerce.date().optional(),
    notes: z.string().trim().max(500).optional().or(z.literal("")),
    items: z
      .array(shipmentItemInputSchema)
      .min(1, "At least one shipment item is required")
      .max(50),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.items.forEach((item, index) => {
      if (seen.has(item.orderItemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["items", index, "orderItemId"],
          message: "Duplicate orderItemId in shipment items",
        });
      }
      seen.add(item.orderItemId);
    });

    if (
      data.estimatedPickupAt &&
      data.estimatedDeliveryAt &&
      data.estimatedDeliveryAt < data.estimatedPickupAt
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["estimatedDeliveryAt"],
        message: "Estimated delivery date cannot be earlier than estimated pickup date",
      });
    }
  });

export const listShipmentsQuerySchema = z.object({
  status: z.nativeEnum(ShipmentStatus).optional(),
  orderId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const shipmentIdParamsSchema = z.object({
  id: z.string().uuid("Valid shipment ID is required"),
});

export const assignShipmentSchema = z
  .object({
    logisticsProfileId: z.string().uuid("Valid logistics profile ID is required").optional(),
    partnerUserId: z.string().uuid("Valid logistics user ID is required").optional(),
    vehicleType: z.string().trim().min(2).max(100).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((data) => Boolean(data.logisticsProfileId || data.partnerUserId), {
    message: "Provide either logisticsProfileId or partnerUserId",
  });

export const listPartnersQuerySchema = z.object({
  originState: z.string().trim().min(2).max(80).optional(),
  destinationState: z.string().trim().min(2).max(80).optional(),
});

export const schedulePickupSchema = z.object({
  estimatedPickupAt: z.coerce
    .date()
    .refine((d) => d.getTime() > Date.now(), "Scheduled pickup date/time must be in the future"),
  vehicleNumber: z.string().trim().min(4).max(30).optional().or(z.literal("")),
  driverName: z.string().trim().min(2).max(100).optional().or(z.literal("")),
  driverPhone: z.string().trim().min(4).max(20).optional().or(z.literal("")),
  remarks: z.string().trim().max(500).optional().or(z.literal("")),
});

export const confirmPickupSchema = z.object({
  location: z.string().trim().min(2).max(150).optional().or(z.literal("")),
  vehicleNumber: z.string().trim().min(4).max(30).optional().or(z.literal("")),
  ewayBillNumber: z.string().trim().min(4).max(50).optional().or(z.literal("")),
  remarks: z.string().trim().max(500).optional().or(z.literal("")),
});

export const MILESTONE4_TRACKING_STATUSES = [
  ShipmentStatus.AT_ORIGIN_WAREHOUSE,
  ShipmentStatus.IN_TRANSIT,
  ShipmentStatus.AT_DESTINATION_WAREHOUSE,
  ShipmentStatus.OUT_FOR_DELIVERY,
] as const;

export const updateTrackingStatusSchema = z.object({
  status: z.enum(MILESTONE4_TRACKING_STATUSES),
  location: z.string().trim().min(2, "Tracking location is required").max(150),
  city: z.string().trim().min(2).max(80).optional().or(z.literal("")),
  state: z.string().trim().min(2).max(80).optional().or(z.literal("")),
  remarks: z.string().trim().max(500).optional().or(z.literal("")),
  estimatedDeliveryAt: z.coerce.date().optional(),
  delayReason: z.string().trim().max(300).optional().or(z.literal("")),
});

export const createTrackingEventSchema = z.object({
  eventType: z
    .enum([
      "CHECKPOINT",
      "WAREHOUSE_ARRIVAL",
      "TRANSIT_UPDATE",
      "DELAY_REPORTED",
      "OUT_FOR_DELIVERY",
    ])
    .default("TRANSIT_UPDATE"),
  location: z.string().trim().min(2, "Event location is required").max(150),
  city: z.string().trim().min(2).max(80).optional().or(z.literal("")),
  state: z.string().trim().min(2).max(80).optional().or(z.literal("")),
  description: z.string().trim().min(3, "Event description is required").max(500),
  estimatedDeliveryAt: z.coerce.date().optional(),
  isDelayed: z.boolean().optional(),
});

export const updateEstimatedDeliverySchema = z.object({
  estimatedDeliveryAt: z.coerce.date(),
  location: z.string().trim().min(2).max(150).optional().or(z.literal("")),
  delayReason: z.string().trim().max(300).optional().or(z.literal("")),
  markDelayed: z.boolean().optional(),
});

export const submitPickupProofSchema = z.object({
  receiverName: z.string().trim().min(2).max(120).optional().or(z.literal("")),
  receiverRoleOrRelation: z.string().trim().min(2).max(80).optional().or(z.literal("")),
  conditionNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const submitDeliveryProofSchema = z.object({
  receiverName: z.string().trim().min(2, "Receiver name is required").max(120),
  receiverRoleOrRelation: z.string().trim().min(2).max(80).optional().or(z.literal("")),
  deliveredQuantityKg: z.coerce
    .number()
    .positive("Delivered quantity in kg must be greater than zero")
    .max(100000000),
  conditionNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const deliveryFailureSchema = z.object({
  failureReason: z.string().trim().min(5, "Delivery failure reason is required").max(500),
  location: z.string().trim().min(2).max(150).optional().or(z.literal("")),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const createShipmentExceptionSchema = z.object({
  exceptionType: z.nativeEnum(ShipmentExceptionType),
  severity: z.nativeEnum(ExceptionSeverity).default(ExceptionSeverity.MEDIUM),
  title: z.string().trim().min(3, "Exception title is required").max(150),
  description: z.string().trim().min(5, "Exception description is required").max(1500),
  affectedQuantityKg: z.coerce.number().positive().max(100000000).optional(),
});

export const resolveShipmentExceptionSchema = z
  .object({
    status: z.enum([
      ShipmentExceptionStatus.UNDER_REVIEW,
      ShipmentExceptionStatus.RESOLVED,
      ShipmentExceptionStatus.CLOSED,
    ]),
    resolutionNotes: z.string().trim().max(1000).optional().or(z.literal("")),
    resolutionAction: z.string().trim().max(200).optional().or(z.literal("")),
  })
  .superRefine((data, ctx) => {
    if (
      (data.status === ShipmentExceptionStatus.RESOLVED ||
        data.status === ShipmentExceptionStatus.CLOSED) &&
      (!data.resolutionNotes || data.resolutionNotes.trim().length < 5)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["resolutionNotes"],
        message: "Resolution reason/notes (at least 5 characters) are required to resolve or close an exception",
      });
    }
  });

export const initiateReturnSchema = z.object({
  returnReason: z.string().trim().min(5, "Return authorization reason is required").max(500),
  returnQuantityKg: z.coerce.number().positive("Return quantity must be positive").max(100000000),
  location: z.string().trim().min(2).max(150).optional().or(z.literal("")),
});

export const confirmReturnSchema = z.object({
  location: z.string().trim().min(2).max(150).optional().or(z.literal("")),
  conditionNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const returnInventoryAdjustmentSchema = z.object({
  batchId: z.string().uuid("Valid batch ID is required"),
  quantityKg: z.coerce.number().positive("Adjustment quantity must be positive").max(100000000),
  adjustmentType: z
    .enum([
      InventoryAdjustmentType.RELEASE_RESERVATION,
      InventoryAdjustmentType.MARK_DAMAGED,
    ])
    .default(InventoryAdjustmentType.RELEASE_RESERVATION),
  reason: z.string().trim().min(5, "Admin adjustment reason is required").max(500),
});

export const documentIdParamsSchema = z.object({
  id: z.string().uuid("Valid shipment ID is required"),
  documentId: z.string().uuid("Valid document ID is required"),
});

export const exceptionIdParamsSchema = z.object({
  id: z.string().uuid("Valid shipment ID is required"),
  exceptionId: z.string().uuid("Valid exception ID is required"),
});

export type CreateShipmentInput = z.infer<typeof createShipmentSchema>;
export type ListShipmentsQuery = z.infer<typeof listShipmentsQuerySchema>;
export type AssignShipmentInput = z.infer<typeof assignShipmentSchema>;
export type ListPartnersQuery = z.infer<typeof listPartnersQuerySchema>;
export type SchedulePickupInput = z.infer<typeof schedulePickupSchema>;
export type ConfirmPickupInput = z.infer<typeof confirmPickupSchema>;
export type UpdateTrackingStatusInput = z.infer<typeof updateTrackingStatusSchema>;
export type CreateTrackingEventInput = z.infer<typeof createTrackingEventSchema>;
export type UpdateEstimatedDeliveryInput = z.infer<typeof updateEstimatedDeliverySchema>;
export type SubmitPickupProofInput = z.infer<typeof submitPickupProofSchema>;
export type SubmitDeliveryProofInput = z.infer<typeof submitDeliveryProofSchema>;
export type DeliveryFailureInput = z.infer<typeof deliveryFailureSchema>;
export type CreateShipmentExceptionInput = z.infer<typeof createShipmentExceptionSchema>;
export type ResolveShipmentExceptionInput = z.infer<typeof resolveShipmentExceptionSchema>;
export type InitiateReturnInput = z.infer<typeof initiateReturnSchema>;
export type ConfirmReturnInput = z.infer<typeof confirmReturnSchema>;
export type ReturnInventoryAdjustmentInput = z.infer<typeof returnInventoryAdjustmentSchema>;
