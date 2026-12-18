import { describe, expect, it } from "vitest";
import {
  compareListingsQuerySchema,
  marketplaceListingsQuerySchema,
} from "../src/modules/marketplace/marketplace.schema";

describe("Phase 4 Marketplace Query, Filter & Comparison Validation", () => {
  it("validates marketplace filters, sorting, and rejects inverted price ranges", () => {
    const valid = marketplaceListingsQuerySchema.safeParse({
      q: "Ragi",
      milletType: "RAGI",
      minPricePerKg: "30",
      maxPricePerKg: "80",
      organicVerified: "true",
      qualityCertified: "true",
      sort: "quality_desc",
      page: "2",
      limit: "12",
    });
    expect(valid.success).toBe(true);

    const invertedPrice = marketplaceListingsQuerySchema.safeParse({
      minPricePerKg: "90",
      maxPricePerKg: "40",
    });
    expect(invertedPrice.success).toBe(false);
  });

  it("enforces 1 to 4 valid UUIDs for listing comparison", () => {
    const fourIds = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      "33333333-3333-4333-8333-333333333333",
      "44444444-4444-4444-8444-444444444444",
    ].join(",");
    expect(compareListingsQuerySchema.safeParse({ ids: fourIds }).success).toBe(true);

    const fiveIds = `${fourIds},55555555-5555-4555-8555-555555555555`;
    expect(compareListingsQuerySchema.safeParse({ ids: fiveIds }).success).toBe(false);

    expect(compareListingsQuerySchema.safeParse({ ids: "not-a-uuid" }).success).toBe(false);
  });
});
