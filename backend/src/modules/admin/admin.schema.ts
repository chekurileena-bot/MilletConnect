import { UserRole, VerificationStatus } from "@prisma/client";
import { z } from "zod";

export const listVerificationsQuerySchema = z.object({
  role: z.enum([UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER]).optional(),
  status: z.nativeEnum(VerificationStatus).optional(),
  search: z.string().trim().max(100).optional(),
});

export const adminVerificationDecisionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT", "REQUEST_RESUBMISSION"]),
    reason: z.string().trim().max(500).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.decision === "REJECT" || data.decision === "REQUEST_RESUBMISSION") &&
      (!data.reason || data.reason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "A clear reason (at least 5 characters) is mandatory when rejecting or requesting resubmission.",
      });
    }
  });

export type ListVerificationsQuery = z.infer<typeof listVerificationsQuerySchema>;
export type AdminVerificationDecisionInput = z.infer<typeof adminVerificationDecisionSchema>;
