import { KycDocumentType } from "@prisma/client";
import { z } from "zod";

// Prevent raw 12-digit Aadhaar or full PAN from being passed into maskedIdentifier
const rawAadhaarRegex = /^\d{12}$/;
const rawPanRegex = /^[A-Z]{5}\d{4}[A-Z]$/;

export const uploadKycDocumentSchema = z.object({
  documentType: z.nativeEnum(KycDocumentType),
  maskedIdentifier: z
    .string()
    .trim()
    .max(40)
    .refine((val) => !rawAadhaarRegex.test(val.replace(/[\s-]/g, "")), {
      message: "Do not submit full 12-digit Aadhaar numbers; provide masked last-4 reference only.",
    })
    .refine(
      (val) => {
        const upper = val.toUpperCase();
        return /^X{5}\d{4}[A-Z]$/.test(upper) || !rawPanRegex.test(upper);
      },
      {
        message: "Provide masked PAN identifier (e.g. XXXXX1234F) instead of full PAN.",
      }
    )
    .optional()
    .or(z.literal("")),
});

export type UploadKycDocumentInput = z.infer<typeof uploadKycDocumentSchema>;
