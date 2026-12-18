import {
  CropListingStatus,
  CultivationPractice,
  HarvestSeason,
  MilletType,
  WeightUnit,
} from "@prisma/client";
import { z } from "zod";

const allowedCropImageUrl = z
  .string()
  .trim()
  .refine(
    (val) => /^\/api\/v1\/crops\/images\/[a-f0-9-]+\.(jpg|png)$/i.test(val) || /^https:\/\/.+/i.test(val),
    "Invalid crop image URL"
  );

// Farmers may choose CONVENTIONAL, NATURAL_ZBNF, or ORGANIC_CLAIMED (never ORGANIC_VERIFIED directly).
const farmerSelectablePractice = z.enum([
  CultivationPractice.CONVENTIONAL,
  CultivationPractice.NATURAL_ZBNF,
  CultivationPractice.ORGANIC_CLAIMED,
]);

export const createCropListingSchema = z.object({
  milletType: z.nativeEnum(MilletType),
  varietyName: z.string().trim().min(2, "Variety name is required").max(100),
  title: z.string().trim().min(4, "Listing title is required").max(160),
  description: z.string().trim().max(1500).optional().or(z.literal("")),
  quantity: z.coerce.number().positive("Quantity must be greater than zero").max(1000000),
  weightUnit: z.nativeEnum(WeightUnit).default(WeightUnit.QUINTAL),
  pricePerUnitInr: z.coerce.number().positive("Price per unit in INR must be positive").max(10000000),
  minOrderQtyKg: z.coerce.number().positive("Minimum order quantity must be positive").max(1000000).optional(),
  harvestDate: z.coerce.date(),
  harvestSeason: z.nativeEnum(HarvestSeason),
  cultivationState: z.string().trim().min(2, "Cultivation state is required").max(80),
  cultivationDistrict: z.string().trim().min(2, "Cultivation district is required").max(80),
  cultivationVillage: z.string().trim().max(80).optional().or(z.literal("")),
  cultivationPractice: farmerSelectablePractice.default(CultivationPractice.CONVENTIONAL),
  organicEvidenceSubmitted: z.boolean().default(false),
  imageUrls: z.array(allowedCropImageUrl).max(5).default([]),
  publishImmediately: z.boolean().default(false),
});

export const updateCropListingSchema = z.object({
  milletType: z.nativeEnum(MilletType).optional(),
  varietyName: z.string().trim().min(2).max(100).optional(),
  title: z.string().trim().min(4).max(160).optional(),
  description: z.string().trim().max(1500).optional().or(z.literal("")),
  quantity: z.coerce.number().positive().max(1000000).optional(),
  weightUnit: z.nativeEnum(WeightUnit).optional(),
  pricePerUnitInr: z.coerce.number().positive().max(10000000).optional(),
  minOrderQtyKg: z.coerce.number().positive().max(1000000).nullable().optional(),
  harvestDate: z.coerce.date().optional(),
  harvestSeason: z.nativeEnum(HarvestSeason).optional(),
  cultivationState: z.string().trim().min(2).max(80).optional(),
  cultivationDistrict: z.string().trim().min(2).max(80).optional(),
  cultivationVillage: z.string().trim().max(80).optional().or(z.literal("")),
  cultivationPractice: farmerSelectablePractice.optional(),
  organicEvidenceSubmitted: z.boolean().optional(),
  imageUrls: z.array(allowedCropImageUrl).max(5).optional(),
  status: z
    .enum([CropListingStatus.DRAFT, CropListingStatus.ACTIVE, CropListingStatus.PAUSED])
    .optional(),
});

export const listMyCropsQuerySchema = z.object({
  milletType: z.nativeEnum(MilletType).optional(),
  status: z.nativeEnum(CropListingStatus).optional(),
  includeArchived: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export type CreateCropListingInput = z.infer<typeof createCropListingSchema>;
export type UpdateCropListingInput = z.infer<typeof updateCropListingSchema>;
export type ListMyCropsQuery = z.infer<typeof listMyCropsQuerySchema>;
