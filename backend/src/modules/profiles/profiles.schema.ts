import { BuyerCategory, MilletType, WeightUnit } from "@prisma/client";
import { z } from "zod";

const indianPinCodeRegex = /^[1-9][0-9]{5}$/;
const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const fssaiRegex = /^[0-9]{14}$/;
const panOrMaskedPanRegex = /^([A-Z]{5}|X{5})[0-9]{4}[A-Z]{1}$/;
const last4Regex = /^[0-9]{4}$/;

export const farmerOnboardingSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  preferredWeightUnit: z.nativeEnum(WeightUnit).optional(),
  farmOrFpoName: z.string().trim().min(2, "Farm or FPO name is required").max(150),
  isFpo: z.boolean(),
  state: z.string().trim().min(2, "State is required").max(80),
  district: z.string().trim().min(2, "District is required").max(80),
  village: z.string().trim().max(80).optional().or(z.literal("")),
  addressLine: z.string().trim().min(5, "Address is required").max(250),
  pinCode: z.string().trim().regex(indianPinCodeRegex, "Enter a valid 6-digit Indian PIN code"),
  landAreaAcres: z.coerce.number().positive("Land area must be positive").max(50000),
  farmingExperienceYears: z.coerce
    .number()
    .int()
    .min(0, "Experience cannot be negative")
    .max(85, "Enter realistic years of experience"),
  primaryMillets: z
    .array(z.nativeEnum(MilletType))
    .min(1, "Select at least one millet variety"),
  identityReferenceLast4: z
    .string()
    .trim()
    .regex(last4Regex, "Provide only the last 4 digits (never the full number)")
    .optional()
    .or(z.literal("")),
  verificationConsent: z.literal(true, {
    errorMap: () => ({ message: "Explicit verification consent is required" }),
  }),
  submitForReview: z.boolean().default(true),
});

export const buyerOnboardingSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  preferredWeightUnit: z.nativeEnum(WeightUnit).optional(),
  organizationName: z.string().trim().min(2, "Organization name is required").max(150),
  buyerCategory: z.nativeEnum(BuyerCategory),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(gstinRegex, "Invalid 15-character GSTIN format")
    .optional()
    .or(z.literal("")),
  fssaiNumber: z
    .string()
    .trim()
    .regex(fssaiRegex, "FSSAI license must be 14 digits")
    .optional()
    .or(z.literal("")),
  panNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(panOrMaskedPanRegex, "Invalid PAN format")
    .optional()
    .or(z.literal("")),
  state: z.string().trim().min(2, "State is required").max(80),
  city: z.string().trim().min(2, "City is required").max(80),
  addressLine: z.string().trim().min(5, "Business address is required").max(250),
  pinCode: z.string().trim().regex(indianPinCodeRegex, "Enter a valid 6-digit Indian PIN code"),
  verificationConsent: z.literal(true, {
    errorMap: () => ({ message: "Explicit verification consent is required" }),
  }),
  submitForReview: z.boolean().default(true),
});

export const logisticsOnboardingSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  companyName: z.string().trim().min(2, "Company name is required").max(150),
  fleetSize: z.coerce.number().int().min(1, "Fleet size must be at least 1").max(10000),
  serviceStates: z.array(z.string().trim().min(2)).min(1, "Select at least one service state"),
  vehicleTypes: z.array(z.string().trim().min(2)).min(1, "Specify at least one vehicle type"),
  registrationNumber: z.string().trim().min(4).max(60).optional().or(z.literal("")),
  addressLine: z.string().trim().min(5, "Office address is required").max(250),
  pinCode: z.string().trim().regex(indianPinCodeRegex, "Enter a valid 6-digit Indian PIN code"),
  verificationConsent: z.literal(true, {
    errorMap: () => ({ message: "Explicit verification consent is required" }),
  }),
  submitForReview: z.boolean().default(true),
});

export type FarmerOnboardingInput = z.infer<typeof farmerOnboardingSchema>;
export type BuyerOnboardingInput = z.infer<typeof buyerOnboardingSchema>;
export type LogisticsOnboardingInput = z.infer<typeof logisticsOnboardingSchema>;
