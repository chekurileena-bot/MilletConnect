import { EarningEligibilityStatus, SettlementStatus, VerificationStatus } from "@prisma/client";
import { z } from "zod";

export const bankAccountIdParamsSchema = z.object({
  bankAccountId: z.string().uuid("Invalid bank account ID"),
});

export const settlementIdParamsSchema = z.object({
  settlementId: z.string().uuid("Invalid settlement ID"),
});

export const orderIdParamSchema = z.object({
  orderId: z.string().uuid("Invalid order ID"),
});

export const submitBankAccountBodySchema = z.object({
  accountHolderName: z
    .string()
    .trim()
    .min(2, "Account holder name must be at least 2 characters")
    .max(120),
  bankName: z.string().trim().min(2, "Bank name is required").max(120),
  ifscCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid 11-character Indian IFSC code"),
  accountNumber: z
    .string()
    .trim()
    .regex(/^[0-9]{9,18}$/, "Bank account number must be 9 to 18 digits"),
  confirmAccountNumber: z
    .string()
    .trim()
    .regex(/^[0-9]{9,18}$/, "Confirm account number must be 9 to 18 digits")
    .optional(),
  cancelledChequeDocId: z.string().uuid("Invalid cancelled cheque document ID").optional(),
  isDefault: z.boolean().optional().default(true),
  consentAccepted: z.literal(true, {
    errorMap: () => ({
      message: "Explicit consent is required to store encrypted beneficiary bank details",
    }),
  }),
});

export const listAdminBankAccountsQuerySchema = z.object({
  status: z.nativeEnum(VerificationStatus).optional(),
});

export const adminVerifyBankAccountBodySchema = z.object({
  decision: z.enum([VerificationStatus.VERIFIED, VerificationStatus.REJECTED]),
  verificationNotes: z.string().trim().min(3, "Verification notes are required").max(400),
});

export const listEarningsQuerySchema = z.object({
  eligibilityStatus: z.nativeEnum(EarningEligibilityStatus).optional(),
  orderId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const createSettlementBodySchema = z.object({
  farmerProfileId: z.string().uuid("Invalid farmer profile ID").optional(),
  bankAccountId: z.string().uuid("Valid verified bank account ID is required"),
  earningIds: z
    .array(z.string().uuid("Invalid earning ID"))
    .min(1, "Select at least one eligible earning entry")
    .max(50, "Cannot batch more than 50 earnings in one settlement"),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "idempotencyKey must be at least 8 characters")
    .max(64, "idempotencyKey cannot exceed 64 characters")
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  notes: z.string().trim().max(400).optional(),
});

export const listSettlementsQuerySchema = z.object({
  status: z.nativeEnum(SettlementStatus).optional(),
  farmerProfileId: z.string().uuid().optional(),
  fromDate: z.string().datetime().optional(),
  toDate: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const adminApproveSettlementBodySchema = z.object({
  internalAdminNotes: z.string().trim().max(500).optional(),
});

export const adminRejectSettlementBodySchema = z.object({
  rejectedReason: z.string().trim().min(5, "Rejection reason must be at least 5 characters").max(500),
  internalAdminNotes: z.string().trim().max(500).optional(),
});

export const adminHoldSettlementBodySchema = z.object({
  holdReason: z.string().trim().min(5, "Hold reason must be at least 5 characters").max(500),
  internalAdminNotes: z.string().trim().max(500).optional(),
});

export const adminReleaseHoldBodySchema = z.object({
  internalAdminNotes: z.string().trim().max(500).optional(),
});

export const adminExecutePayoutBodySchema = z.object({
  confirmExecution: z.literal(true, {
    errorMap: () => ({
      message: "Explicit confirmation (confirmExecution: true) is required to execute payout.",
    }),
  }),
  mode: z.enum(["IMPS", "NEFT"]).optional().default("IMPS"),
  internalAdminNotes: z.string().trim().max(500).optional(),
});

export const reconcilePayoutsBatchBodySchema = z.object({
  batchSize: z.coerce.number().int().min(1).max(50).default(20),
  settlementId: z.string().uuid().optional(),
});

export const createFinancialAdjustmentBodySchema = z.object({
  farmerProfileId: z.string().uuid(),
  purchaseOrderId: z.string().uuid().optional(),
  earningId: z.string().uuid().optional(),
  isCredit: z.boolean(),
  amountPaise: z.union([
    z.coerce.number().int().positive("Adjustment amount must be strictly positive"),
    z.string().regex(/^[1-9]\d*$/, "Adjustment amount must be positive integer paise"),
  ]),
  reason: z.string().trim().min(5, "Audit reason is required (min 5 chars)").max(500),
});
