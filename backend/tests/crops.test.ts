import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { HarvestSeason, MilletType, WeightUnit } from "@prisma/client";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

describe("Milestone 2: Crop Listing Schemas & Pricing Normalization", () => {
  let createCropListingSchema: typeof import("../src/modules/crops/crops.schema").createCropListingSchema;
  let computeNormalizedPricing: typeof import("../src/modules/crops/crops.service").computeNormalizedPricing;

  beforeAll(async () => {
    const schemaMod = await import("../src/modules/crops/crops.schema");
    const serviceMod = await import("../src/modules/crops/crops.service");
    createCropListingSchema = schemaMod.createCropListingSchema;
    computeNormalizedPricing = serviceMod.computeNormalizedPricing;
  });

  it("normalizes KG, QUINTAL, and TONNE pricing into canonical INR/kg and kg weight", () => {
    expect(computeNormalizedPricing(10, WeightUnit.QUINTAL, 4500)).toEqual({
      quantityKg: 1000,
      pricePerKgInr: 45,
    });
    expect(computeNormalizedPricing(2, WeightUnit.TONNE, 52000)).toEqual({
      quantityKg: 2000,
      pricePerKgInr: 52,
    });
    expect(computeNormalizedPricing(50, WeightUnit.KG, 62)).toEqual({
      quantityKg: 50,
      pricePerKgInr: 62,
    });
  });

  it("blocks farmers from self-setting ORGANIC_VERIFIED in crop schema", () => {
    const selfVerified = createCropListingSchema.safeParse({
      milletType: MilletType.RAGI,
      varietyName: "GPU-28",
      title: "Rainfed Finger Millet Lot",
      quantity: 12,
      weightUnit: WeightUnit.QUINTAL,
      pricePerUnitInr: 4200,
      harvestDate: "2026-11-15",
      harvestSeason: HarvestSeason.KHARIF,
      cultivationState: "Karnataka",
      cultivationDistrict: "Tumakuru",
      cultivationPractice: "ORGANIC_VERIFIED",
    });
    expect(selfVerified.success).toBe(false);

    const organicClaimed = createCropListingSchema.safeParse({
      milletType: MilletType.RAGI,
      varietyName: "GPU-28",
      title: "Rainfed Finger Millet Lot",
      quantity: 12,
      weightUnit: WeightUnit.QUINTAL,
      pricePerUnitInr: 4200,
      harvestDate: "2026-11-15",
      harvestSeason: HarvestSeason.KHARIF,
      cultivationState: "Karnataka",
      cultivationDistrict: "Tumakuru",
      cultivationPractice: "ORGANIC_CLAIMED",
      organicEvidenceSubmitted: true,
    });
    expect(organicClaimed.success).toBe(true);
  });
});
