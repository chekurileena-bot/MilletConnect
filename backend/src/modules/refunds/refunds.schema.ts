import { RefundStatus } from "@prisma/client";
import { z } from "zod";

export const refundIdParamsSchema = z.object({
  refundId: z.string().uuid("Invalid refund ID"),
});

export const createRefundRequestBodySchema = z.object({
  amountPaise: z.union([
    z.coerce.number().int().positive("Refund amount must be positive"),
    z.string().regex(/^[1-9]\d*$/, "Refund amount must be a positive integer in paise"),
  ]),
  reason: z
    .string()
    .trim()
    .min(5, "Refund reason must be at least 5 characters")
    .max(500, "Refund reason must be 500 characters or fewer"),
  orderDisputeId: z.string().uuid("Invalid dispute ID").optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "idempotencyKey must be at least 8 characters")
    .max(64, "idempotencyKey must be at most 64 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "idempotencyKey must contain only alphanumeric, '_' or '-' characters")
    .optional(),
});

export const listRefundsQuerySchema = z.object({
  status: z.nativeEnum(RefundStatus).optional(),
  orderId: z.string().uuid().optional(),
  paymentId: z.string().uuid().optional(),
  fromDate: z.string().datetime().optional(),
  toDate: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const adminApproveRefundBodySchema = z.object({
  internalAdminNotes: z.string().trim().max(500).optional(),
  buyerMessage: z.string().trim().max(400).optional(),
});

export const adminRejectRefundBodySchema = z.object({
  rejectedReason: z
    .string()
    .trim()
    .min(5, "Rejection reason must be at least 5 characters")
    .max(500, "Rejection reason must be 500 characters or fewer"),
  internalAdminNotes: z.string().trim().max(500).optional(),
});

export const adminExecuteRefundBodySchema = z.object({
  confirmExecution: z.literal(true, {
    errorMap: () => ({
      message: "Explicit confirmation (confirmExecution: true) is required to submit a gateway refund.",
    }),
  }),
  internalAdminNotes: z.string().trim().max(500).optional(),
});

export const reconcileRefundsBatchBodySchema = z.object({
  batchSize: z.coerce.number().int().min(1).max(50).default(20),
  refundId: z.string().uuid().optional(),
});
