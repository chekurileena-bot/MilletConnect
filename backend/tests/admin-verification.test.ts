import { describe, expect, it } from "vitest";
import { adminVerificationDecisionSchema } from "../src/modules/admin/admin.schema";

describe("Milestone 4: Admin Verification Decision Validation", () => {
  it("allows APPROVE without a mandatory rejection reason", () => {
    const parsed = adminVerificationDecisionSchema.safeParse({
      decision: "APPROVE",
      notes: "All documents verified cleanly.",
    });
    expect(parsed.success).toBe(true);
  });

  it("requires a clear reason when decision is REJECT or REQUEST_RESUBMISSION", () => {
    const rejectMissingReason = adminVerificationDecisionSchema.safeParse({
      decision: "REJECT",
    });
    expect(rejectMissingReason.success).toBe(false);

    const resubmitMissingReason = adminVerificationDecisionSchema.safeParse({
      decision: "REQUEST_RESUBMISSION",
      reason: "no",
    });
    expect(resubmitMissingReason.success).toBe(false);

    const validResubmit = adminVerificationDecisionSchema.safeParse({
      decision: "REQUEST_RESUBMISSION",
      reason: "Land record PDF is blurred; please upload a clear scan.",
    });
    expect(validResubmit.success).toBe(true);
  });
});
