import { PaymentStatus } from "@prisma/client";
import { z } from "zod";

export const orderIdParamsSchema = z.object({
  orderId: z.string().uuid("Valid purchase order ID is required"),
});

export const paymentIdParamsSchema = z.object({
  paymentId: z.string().uuid("Valid payment ID is required"),
});

export const initiatePaymentBodySchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const listPaymentsQuerySchema = z.object({
  status: z.nativeEnum(PaymentStatus).optional(),
  orderId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const verifyCheckoutBodySchema = z.object({
  paymentId: z.string().uuid("Valid payment ID is required"),
  razorpay_order_id: z
    .string()
    .trim()
    .min(5, "razorpay_order_id is required")
    .max(100)
    .regex(/^order_[A-Za-z0-9]+$/, "Malformed Razorpay order reference"),
  razorpay_payment_id: z
    .string()
    .trim()
    .min(5, "razorpay_payment_id is required")
    .max(100)
    .regex(/^pay_[A-Za-z0-9]+$/, "Malformed Razorpay payment reference"),
  razorpay_signature: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{64}$/, "Malformed Razorpay checkout signature"),
});

export const recordCheckoutFailureBodySchema = z.object({
  paymentId: z.string().uuid("Valid payment ID is required"),
  razorpay_order_id: z.string().trim().min(5).max(100),
  failureCode: z.string().trim().max(80).optional().or(z.literal("")),
  failureReason: z.string().trim().max(500).optional().or(z.literal("")),
  cancelledByUser: z.boolean().optional().default(false),
});

export const reconciliationBatchBodySchema = z.object({
  batchSize: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export const retryWebhooksBodySchema = z.object({
  batchSize: z.coerce.number().int().min(1).max(50).optional().default(20),
  maxRetries: z.coerce.number().int().min(1).max(10).optional().default(5),
});

export type InitiatePaymentInput = z.infer<typeof initiatePaymentBodySchema>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type VerifyCheckoutInput = z.infer<typeof verifyCheckoutBodySchema>;
export type RecordCheckoutFailureInput = z.infer<typeof recordCheckoutFailureBodySchema>;
