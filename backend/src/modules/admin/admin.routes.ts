import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import { prisma } from "../../config/prisma";
import { sendSuccess } from "../../utils/apiResponse";
import { financeRouter } from "../finance/finance.routes";
import { adminOpsRouter } from "../monitoring/monitoring.routes";
import {
  listAdminDisputesController,
  resolveDisputeController,
} from "../orders/orders.controller";
import { resolveDisputeSchema } from "../orders/orders.schema";
import {
  listAdminQualityCertsController,
  reviewQualityCertController,
} from "../quality/quality.controller";
import {
  adminQualityDecisionSchema,
  listAdminQualityQuerySchema,
} from "../quality/quality.schema";
import {
  getVerificationDetailController,
  listVerificationsController,
  verificationDecisionController,
} from "./admin.controller";
import {
  adminVerificationDecisionSchema,
  listVerificationsQuerySchema,
} from "./admin.schema";
import {
  approveRefundController,
  getRefundDetailController,
  listRefundsController,
  reconcileRefundsBatchController,
  reconcileSingleRefundController,
  rejectRefundController,
  executeRefundController,
} from "../refunds/refunds.controller";
import {
  adminApproveRefundBodySchema,
  adminExecuteRefundBodySchema,
  adminRejectRefundBodySchema,
  listRefundsQuerySchema,
  reconcileRefundsBatchBodySchema,
  refundIdParamsSchema,
} from "../refunds/refunds.schema";
import {
  adminVerifyBankAccountController,
  approveSettlementController,
  createFinancialAdjustmentController,
  executeSettlementPayoutController,
  getSettlementDetailController,
  holdSettlementController,
  listAdminBankAccountsController,
  listSettlementsController,
  reconcilePayoutsBatchController,
  reconcileSinglePayoutController,
  rejectSettlementController,
  releaseHoldSettlementController,
} from "../settlements/settlements.controller";
import {
  adminApproveSettlementBodySchema,
  adminExecutePayoutBodySchema,
  adminHoldSettlementBodySchema,
  adminRejectSettlementBodySchema,
  adminReleaseHoldBodySchema,
  adminVerifyBankAccountBodySchema,
  bankAccountIdParamsSchema,
  createFinancialAdjustmentBodySchema,
  listAdminBankAccountsQuerySchema,
  listSettlementsQuerySchema,
  reconcilePayoutsBatchBodySchema,
  settlementIdParamsSchema,
} from "../settlements/settlements.schema";

export const adminRouter = Router();

adminRouter.use(authenticate, authorize(UserRole.ADMIN));

adminRouter.get(
  "/verifications",
  validateRequest({ query: listVerificationsQuerySchema }),
  listVerificationsController
);

adminRouter.get("/verifications/:userId", getVerificationDetailController);

adminRouter.patch(
  "/verifications/:userId/decision",
  validateRequest({ body: adminVerificationDecisionSchema }),
  verificationDecisionController
);

adminRouter.get(
  "/quality/certifications",
  validateRequest({ query: listAdminQualityQuerySchema }),
  listAdminQualityCertsController
);

adminRouter.patch(
  "/quality/certifications/:id/decision",
  validateRequest({ body: adminQualityDecisionSchema }),
  reviewQualityCertController
);

adminRouter.get("/disputes", listAdminDisputesController);

adminRouter.patch(
  "/disputes/:id/resolve",
  validateRequest({ body: resolveDisputeSchema }),
  resolveDisputeController
);

adminRouter.get(
  "/refunds",
  validateRequest({ query: listRefundsQuerySchema }),
  listRefundsController
);

adminRouter.post(
  "/refunds/reconcile",
  validateRequest({ body: reconcileRefundsBatchBodySchema }),
  reconcileRefundsBatchController
);

adminRouter.get(
  "/refunds/:refundId",
  validateRequest({ params: refundIdParamsSchema }),
  getRefundDetailController
);

adminRouter.post(
  "/refunds/:refundId/approve",
  validateRequest({ params: refundIdParamsSchema, body: adminApproveRefundBodySchema }),
  approveRefundController
);

adminRouter.post(
  "/refunds/:refundId/reject",
  validateRequest({ params: refundIdParamsSchema, body: adminRejectRefundBodySchema }),
  rejectRefundController
);

adminRouter.post(
  "/refunds/:refundId/execute",
  validateRequest({ params: refundIdParamsSchema, body: adminExecuteRefundBodySchema }),
  executeRefundController
);

adminRouter.post(
  "/refunds/:refundId/reconcile",
  validateRequest({ params: refundIdParamsSchema }),
  reconcileSingleRefundController
);

// Phase 7 M5: Admin Bank Accounts, Settlements, Payouts & Adjustments
adminRouter.get(
  "/bank-accounts",
  validateRequest({ query: listAdminBankAccountsQuerySchema }),
  listAdminBankAccountsController
);

adminRouter.patch(
  "/bank-accounts/:bankAccountId/verify",
  validateRequest({ params: bankAccountIdParamsSchema, body: adminVerifyBankAccountBodySchema }),
  adminVerifyBankAccountController
);

adminRouter.get(
  "/settlements",
  validateRequest({ query: listSettlementsQuerySchema }),
  listSettlementsController
);

adminRouter.post(
  "/settlements/reconcile",
  validateRequest({ body: reconcilePayoutsBatchBodySchema }),
  reconcilePayoutsBatchController
);

adminRouter.get(
  "/settlements/:settlementId",
  validateRequest({ params: settlementIdParamsSchema }),
  getSettlementDetailController
);

adminRouter.post(
  "/settlements/:settlementId/approve",
  validateRequest({ params: settlementIdParamsSchema, body: adminApproveSettlementBodySchema }),
  approveSettlementController
);

adminRouter.post(
  "/settlements/:settlementId/hold",
  validateRequest({ params: settlementIdParamsSchema, body: adminHoldSettlementBodySchema }),
  holdSettlementController
);

adminRouter.post(
  "/settlements/:settlementId/release",
  validateRequest({ params: settlementIdParamsSchema, body: adminReleaseHoldBodySchema }),
  releaseHoldSettlementController
);

adminRouter.post(
  "/settlements/:settlementId/reject",
  validateRequest({ params: settlementIdParamsSchema, body: adminRejectSettlementBodySchema }),
  rejectSettlementController
);

adminRouter.post(
  "/settlements/:settlementId/execute",
  validateRequest({ params: settlementIdParamsSchema, body: adminExecutePayoutBodySchema }),
  executeSettlementPayoutController
);

adminRouter.post(
  "/settlements/:settlementId/reconcile",
  validateRequest({ params: settlementIdParamsSchema }),
  reconcileSinglePayoutController
);

adminRouter.post(
  "/adjustments",
  validateRequest({ body: createFinancialAdjustmentBodySchema }),
  createFinancialAdjustmentController
);

adminRouter.use("/finance", financeRouter);
adminRouter.use("/ops", adminOpsRouter);

adminRouter.get("/audit-logs", async (_req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { id: true, fullName: true, role: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return sendSuccess(res, { logs }, "Audit logs fetched");
  } catch (error) {
    return next(error);
  }
});
