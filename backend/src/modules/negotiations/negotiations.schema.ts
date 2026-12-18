import { WeightUnit } from "@prisma/client";
import { z } from "zod";

const indianPinCodeRegex = /^[1-9][0-9]{5}$/;

export const createQuotationRequestSchema = z.object({
  cropListingId: z.string().uuid("Valid crop listing ID is required"),
  batchId: z.string().uuid("Valid inventory batch ID is required"),
  requestedQuantity: z.coerce.number().positive("Quantity must be greater than zero").max(1000000),
  weightUnit: z.nativeEnum(WeightUnit).default(WeightUnit.QUINTAL),
  proposedPricePerUnitInr: z.coerce
    .number()
    .positive("Proposed price in INR must be positive")
    .max(10000000),
  deliveryCity: z.string().trim().min(2, "Delivery city is required").max(80),
  deliveryState: z.string().trim().min(2, "Delivery state is required").max(80),
  deliveryPinCode: z
    .string()
    .trim()
    .regex(indianPinCodeRegex, "Enter a valid 6-digit Indian PIN code"),
  preferredDeliveryDate: z.coerce
    .date()
    .refine((d) => d > new Date(Date.now() - 24 * 60 * 60 * 1000), "Delivery date cannot be in the past"),
  buyerRequirements: z.string().trim().max(1000).optional().or(z.literal("")),
  validityDays: z.coerce.number().int().min(1).max(30).default(7),
});

export const counterOfferSchema = z.object({
  offeredPricePerUnitInr: z.coerce
    .number()
    .positive("Offered price must be positive")
    .max(10000000),
  offeredQuantity: z.coerce.number().positive("Offered quantity must be positive").max(1000000),
  weightUnit: z.nativeEnum(WeightUnit).optional(),
  message: z.string().trim().max(1000).optional().or(z.literal("")),
  validityDays: z.coerce.number().int().min(1).max(30).optional(),
});

export const negotiationDecisionSchema = z.object({
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

export type CreateQuotationRequestInput = z.infer<typeof createQuotationRequestSchema>;
export type CounterOfferInput = z.infer<typeof counterOfferSchema>;
export type NegotiationDecisionInput = z.infer<typeof negotiationDecisionSchema>;
