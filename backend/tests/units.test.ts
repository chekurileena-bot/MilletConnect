import { beforeAll, describe, expect, it } from "vitest";
import { WeightUnit } from "@prisma/client";
import { formatINR, fromKilograms, toKilograms } from "../src/utils/units";

describe("Regional Weight & Currency Utilities (India)", () => {
  beforeAll(() => {
    process.env.TZ = "Asia/Kolkata";
  });

  it("converts kg, quintal, and tonne to kilograms accurately", () => {
    expect(toKilograms(50, WeightUnit.KG)).toBe(50);
    expect(toKilograms(5, WeightUnit.QUINTAL)).toBe(500);
    expect(toKilograms(2.5, WeightUnit.TONNE)).toBe(2500);
  });

  it("converts kilograms to quintals and tonnes", () => {
    expect(fromKilograms(150, WeightUnit.QUINTAL)).toBe(1.5);
    expect(fromKilograms(2500, WeightUnit.TONNE)).toBe(2.5);
    expect(fromKilograms(75, WeightUnit.KG)).toBe(75);
  });

  it("formats currency in Indian Rupees (INR)", () => {
    const formatted = formatINR(125000);
    expect(formatted).toContain("₹");
    expect(formatted).toContain("1,25,000");
  });
});
