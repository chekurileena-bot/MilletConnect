import { BuyerCategory, MilletType, UserRole, WeightUnit } from "@prisma/client";
import { z } from "zod";

const indianPhoneRegex = /^(\+91)?[6-9]\d{9}$/;

const baseRegisterSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters").max(100),
  email: z.string().trim().email("Valid email address is required").toLowerCase(),
  phone: z
    .string()
    .trim()
    .regex(indianPhoneRegex, "Enter a valid 10-digit Indian mobile number (with optional +91)")
    .optional(),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password cannot exceed 72 characters")
    .regex(/[A-Z]/, "Password must include at least one uppercase letter")
    .regex(/[a-z]/, "Password must include at least one lowercase letter")
    .regex(/[0-9]/, "Password must include at least one number"),
  preferredWeightUnit: z.nativeEnum(WeightUnit).default(WeightUnit.KG),
});

const farmerRegisterSchema = baseRegisterSchema.extend({
  role: z.literal(UserRole.FARMER),
  farmOrFpoName: z.string().trim().min(2, "Farm or FPO name is required").max(150),
  isFpo: z.boolean().default(false),
  state: z.string().trim().min(2, "State is required").max(80),
  district: z.string().trim().min(2, "District is required").max(80),
  village: z.string().trim().max(80).optional(),
  landAreaAcres: z.coerce.number().positive("Land area must be positive").max(50000).optional(),
  primaryMillets: z
    .array(z.nativeEnum(MilletType))
    .min(1, "Select at least one millet variety"),
});

const buyerRegisterSchema = baseRegisterSchema.extend({
  role: z.literal(UserRole.BUYER),
  organizationName: z.string().trim().min(2, "Organization name is required").max(150),
  buyerCategory: z.nativeEnum(BuyerCategory).default(BuyerCategory.D2C_BRAND),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, "Invalid GSTIN format")
    .optional()
    .or(z.literal("")),
  state: z.string().trim().min(2, "State is required").max(80),
  city: z.string().trim().min(2, "City is required").max(80),
});

const logisticsRegisterSchema = baseRegisterSchema.extend({
  role: z.literal(UserRole.LOGISTICS_PARTNER),
  companyName: z.string().trim().min(2, "Company name is required").max(150),
  fleetSize: z.coerce.number().int().positive("Fleet size must be at least 1").max(10000),
  serviceStates: z.array(z.string().trim().min(2)).min(1, "Select at least one service state"),
  vehicleTypes: z.array(z.string().trim().min(2)).min(1, "Specify at least one vehicle type"),
});

// Note: ADMIN cannot self-register via public signup.
export const registerSchema = z.discriminatedUnion("role", [
  farmerRegisterSchema,
  buyerRegisterSchema,
  logisticsRegisterSchema,
]);

export const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
