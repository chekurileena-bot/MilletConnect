import { GrainGrade, QualityCertificationStatus } from "@prisma/client";
import { z } from "zod";

export const submitQualityCertSchema = z.object({
  batchId: z.string().uuid("Valid batch ID is required"),
  moisturePercent: z.coerce
    .number()
    .min(0, "Moisture % cannot be negative")
    .max(35, "Moisture % must be at most 35%"),
  grainPurityPercent: z.coerce
    .number()
    .min(50, "Grain purity must be at least 50%")
    .max(100, "Grain purity cannot exceed 100%"),
  foreignMatterPercent: z.coerce
    .number()
    .min(0, "Foreign matter % cannot be negative")
    .max(25, "Foreign matter % cannot exceed 25%"),
  grainGrade: z.nativeEnum(GrainGrade),
  inspectionDate: z.coerce
    .date()
    .refine((d) => d <= new Date(), "Inspection date cannot be in the future"),
  labName: z.string().trim().min(2, "Inspection lab name is required").max(150),
  certificationRef: z.string().trim().min(3, "Certificate reference is required").max(100),
  isOrganicCert: z
    .union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")])
    .default(false),
});

export const adminQualityDecisionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    adminRemarks: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.decision === "REJECT" && (!data.adminRemarks || data.adminRemarks.trim().length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["adminRemarks"],
        message: "Remarks (at least 5 characters) are required when rejecting a quality report.",
      });
    }
  });

export const listAdminQualityQuerySchema = z.object({
  status: z.nativeEnum(QualityCertificationStatus).optional(),
});

export type SubmitQualityCertInput = z.infer<typeof submitQualityCertSchema>;
export type AdminQualityDecisionInput = z.infer<typeof adminQualityDecisionSchema>;
export type ListAdminQualityQuery = z.infer<typeof listAdminQualityQuerySchema>;
