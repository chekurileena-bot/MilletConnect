import { describe, expect, it } from "vitest";
import { GrainGrade } from "@prisma/client";
import {
  adminQualityDecisionSchema,
  submitQualityCertSchema,
} from "../src/modules/quality/quality.schema";

describe("Milestone 4: Quality Certification & Admin Review Validation", () => {
  it("validates moisture, purity, foreign matter bounds and past inspection dates", () => {
    const valid = submitQualityCertSchema.safeParse({
      batchId: "11111111-1111-4111-8111-111111111111",
      moisturePercent: 11.4,
      grainPurityPercent: 98.5,
      foreignMatterPercent: 0.4,
      grainGrade: GrainGrade.GRADE_A,
      inspectionDate: "2026-12-01",
      labName: "ICAR-IIMR Millet Testing Lab",
      certificationRef: "IIMR-2026-8812",
      isOrganicCert: true,
    });
    expect(valid.success).toBe(true);

    const futureDate = submitQualityCertSchema.safeParse({
      batchId: "11111111-1111-4111-8111-111111111111",
      moisturePercent: 11.4,
      grainPurityPercent: 98.5,
      foreignMatterPercent: 0.4,
      grainGrade: GrainGrade.GRADE_A,
      inspectionDate: "2099-01-01",
      labName: "Test Lab",
      certificationRef: "REF-1",
    });
    expect(futureDate.success).toBe(false);

    const excessiveMoisture = submitQualityCertSchema.safeParse({
      batchId: "11111111-1111-4111-8111-111111111111",
      moisturePercent: 60,
      grainPurityPercent: 98.5,
      foreignMatterPercent: 0.4,
      grainGrade: GrainGrade.GRADE_A,
      inspectionDate: "2026-12-01",
      labName: "Test Lab",
      certificationRef: "REF-1",
    });
    expect(excessiveMoisture.success).toBe(false);
  });

  it("requires admin remarks when rejecting a quality certification", () => {
    const rejectNoRemarks = adminQualityDecisionSchema.safeParse({
      decision: "REJECT",
    });
    expect(rejectNoRemarks.success).toBe(false);

    const approveOk = adminQualityDecisionSchema.safeParse({
      decision: "APPROVE",
    });
    expect(approveOk.success).toBe(true);
  });
});
