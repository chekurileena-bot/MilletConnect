import { DisputeStatus, OrderStatus } from "@prisma/client";
import { z } from "zod";

const indianPinCodeRegex = /^[1-9][0-9]{5}$/;

export const createBulkOrderSchema = z.object({
  quotationId: z.string().uuid("Valid accepted quotation ID is required"),
  deliveryAddress: z.string().trim().min(5, "Delivery address is required").max(300),
  deliveryCity: z.string().trim().min(2, "Delivery city is required").max(80),
  deliveryState: z.string().trim().min(2, "Delivery state is required").max(80),
  deliveryPinCode: z
    .string()
    .trim()
    .regex(indianPinCodeRegex, "Enter a valid 6-digit Indian PIN code"),
  deliveryInstructions: z.string().trim().max(500).optional().or(z.literal("")),
  expectedDeliveryDate: z.coerce
    .date()
    .refine((d) => d > new Date(Date.now() - 24 * 60 * 60 * 1000), "Expected delivery date cannot be in the past"),
});

export const updateOrderStatusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
  remarks: z.string().trim().max(500).optional().or(z.literal("")),
});

export const cancelOrderSchema = z.object({
  remarks: z.string().trim().min(3, "Cancellation reason is required").max(500),
});

export const raiseDisputeSchema = z.object({
  reason: z.string().trim().min(5, "Dispute reason is required").max(200),
  description: z.string().trim().min(10, "Provide details for the dispute").max(1500),
});

export const resolveDisputeSchema = z.object({
  status: z.enum([DisputeStatus.UNDER_REVIEW, DisputeStatus.RESOLVED, DisputeStatus.CLOSED]),
  resolutionNotes: z.string().trim().min(5, "Resolution notes are required").max(1000),
  orderStatus: z
    .enum([OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.DELIVERED, OrderStatus.CANCELLED])
    .optional(),
});

export type CreateBulkOrderInput = z.infer<typeof createBulkOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
export type RaiseDisputeInput = z.infer<typeof raiseDisputeSchema>;
export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;
