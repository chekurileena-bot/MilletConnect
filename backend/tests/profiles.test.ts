import { describe, expect, it } from "vitest";
import { BuyerCategory, MilletType } from "@prisma/client";
import {
  buyerOnboardingSchema,
  farmerOnboardingSchema,
} from "../src/modules/profiles/profiles.schema";
import { maskLast4, maskPanNumber } from "../src/utils/masking";

describe("Phase 2 Onboarding Schemas & Identity Masking", () => {
  it("masks PAN and last-4 references without exposing raw values", () => {
    expect(maskPanNumber("ABCDE1234F")).toBe("XXXXX1234F");
    expect(maskLast4("7890")).toBe("XXXX-XXXX-7890");
    expect(maskLast4("12")).toBeNull();
  });

  it("validates Farmer onboarding payload including Indian PIN code and consent", () => {
    const valid = farmerOnboardingSchema.safeParse({
      farmOrFpoName: "Deccan Dryland FPO",
      isFpo: true,
      state: "Karnataka",
      district: "Tumakuru",
      addressLine: "Plot 12, APMC Road, Pavagada",
      pinCode: "572202",
      landAreaAcres: 120,
      farmingExperienceYears: 14,
      primaryMillets: [MilletType.RAGI, MilletType.FOXTAIL],
      identityReferenceLast4: "4321",
      verificationConsent: true,
      submitForReview: true,
    });
    expect(valid.success).toBe(true);

    const invalidPinAndFullId = farmerOnboardingSchema.safeParse({
      farmOrFpoName: "Deccan Dryland FPO",
      isFpo: true,
      state: "Karnataka",
      district: "Tumakuru",
      addressLine: "Plot 12, APMC Road",
      pinCode: "012345",
      landAreaAcres: 10,
      farmingExperienceYears: 5,
      primaryMillets: [MilletType.RAGI],
      identityReferenceLast4: "123456789012",
      verificationConsent: false,
    });
    expect(invalidPinAndFullId.success).toBe(false);
  });

  it("validates Buyer onboarding payload with GSTIN, FSSAI, and PAN", () => {
    const valid = buyerOnboardingSchema.safeParse({
      organizationName: "Satvik Harvest Foods Pvt Ltd",
      buyerCategory: BuyerCategory.D2C_BRAND,
      gstin: "29AABCS1234F1Z5",
      fssaiNumber: "11223344556677",
      panNumber: "AABCS1234F",
      state: "Karnataka",
      city: "Bengaluru",
      addressLine: "100 Feet Road, Indiranagar",
      pinCode: "560038",
      verificationConsent: true,
    });
    expect(valid.success).toBe(true);

    const badFssai = buyerOnboardingSchema.safeParse({
      organizationName: "Satvik Harvest Foods Pvt Ltd",
      buyerCategory: BuyerCategory.D2C_BRAND,
      fssaiNumber: "12345",
      state: "Karnataka",
      city: "Bengaluru",
      addressLine: "100 Feet Road",
      pinCode: "560038",
      verificationConsent: true,
    });
    expect(badFssai.success).toBe(false);
  });
});
