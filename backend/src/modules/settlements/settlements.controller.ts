import { SettlementStatus, VerificationStatus } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/apiResponse";
import { AppError } from "../../utils/appError";
import {
  adminVerifyFarmerBankAccount,
  listAdminBankAccounts,
  listFarmerOwnBankAccounts,
  submitFarmerBankAccount,
} from "./bank-accounts.service";
import {
  evaluateAndSyncOrderEarnings,
  getFarmerEarningsWorkspace,
} from "./earnings.service";
import { reconcilePendingPayouts } from "./payout-reconciliation.service";
import {
  approveSettlement,
  createFarmerSettlement,
  createFinancialAdjustment,
  executeSettlementPayout,
  getSettlementDetailForActor,
  holdSettlement,
  listSettlementsForActor,
  rejectSettlement,
  releaseSettlementHold,
} from "./settlements.service";

export async function submitBankAccountController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const bankAccount = await submitFarmerBankAccount(req.user.id, req.body);
    return sendSuccess(res, { bankAccount }, "Encrypted bank account submitted for Admin verification", 201);
  } catch (err) {
    return next(err);
  }
}

export async function listOwnBankAccountsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const bankAccounts = await listFarmerOwnBankAccounts(req.user.id);
    return sendSuccess(res, { bankAccounts }, "Bank accounts fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function listAdminBankAccountsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const status = req.query.status as VerificationStatus | undefined;
    const bankAccounts = await listAdminBankAccounts(status);
    return sendSuccess(res, { bankAccounts }, "Admin farmer bank accounts fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function adminVerifyBankAccountController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const bankAccount = await adminVerifyFarmerBankAccount(
      req.user.id,
      String(req.params.bankAccountId),
      req.body
    );
    return sendSuccess(res, { bankAccount }, "Bank account verification updated", 200);
  } catch (err) {
    return next(err);
  }
}

export async function getFarmerWorkspaceController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const targetFarmerProfileId = req.query.farmerProfileId
      ? String(req.query.farmerProfileId)
      : undefined;
    const data = await getFarmerEarningsWorkspace(
      req.user.id,
      req.user.role,
      targetFarmerProfileId
    );
    return sendSuccess(res, data, "Farmer earnings & settlement workspace fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function syncOrderEarningsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await evaluateAndSyncOrderEarnings(String(req.params.orderId), req.user.id);
    return sendSuccess(res, result, "Order earnings evaluated cleanly", 200);
  } catch (err) {
    return next(err);
  }
}

export async function createSettlementController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await createFarmerSettlement(req.user.id, req.user.role, req.body);
    return sendSuccess(
      res,
      result,
      result.reused ? "Existing settlement returned" : "Settlement batch created cleanly",
      result.reused ? 200 : 201
    );
  } catch (err) {
    return next(err);
  }
}

export async function listSettlementsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const q = req.query as {
      status?: SettlementStatus;
      farmerProfileId?: string;
      fromDate?: string;
      toDate?: string;
      page?: string | number;
      limit?: string | number;
    };
    const data = await listSettlementsForActor(req.user.id, req.user.role, {
      status: q.status,
      farmerProfileId: q.farmerProfileId,
      fromDate: q.fromDate,
      toDate: q.toDate,
      page: Number(q.page ?? 1),
      limit: Number(q.limit ?? 20),
    });
    return sendSuccess(res, data, "Settlements fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function getSettlementDetailController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const settlement = await getSettlementDetailForActor(
      req.user.id,
      req.user.role,
      String(req.params.settlementId)
    );
    return sendSuccess(res, { settlement }, "Settlement detail fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function approveSettlementController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const settlement = await approveSettlement(
      req.user.id,
      String(req.params.settlementId),
      req.body
    );
    return sendSuccess(res, { settlement }, "Settlement approved", 200);
  } catch (err) {
    return next(err);
  }
}

export async function holdSettlementController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const settlement = await holdSettlement(req.user.id, String(req.params.settlementId), req.body);
    return sendSuccess(res, { settlement }, "Settlement placed on hold", 200);
  } catch (err) {
    return next(err);
  }
}

export async function releaseHoldSettlementController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const settlement = await releaseSettlementHold(
      req.user.id,
      String(req.params.settlementId),
      req.body
    );
    return sendSuccess(res, { settlement }, "Settlement released from hold back to review queue", 200);
  } catch (err) {
    return next(err);
  }
}

export async function rejectSettlementController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const settlement = await rejectSettlement(req.user.id, String(req.params.settlementId), req.body);
    return sendSuccess(res, { settlement }, "Settlement rejected cleanly and earnings returned", 200);
  } catch (err) {
    return next(err);
  }
}

export async function executeSettlementPayoutController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await executeSettlementPayout(
      req.user.id,
      String(req.params.settlementId),
      req.body
    );
    return sendSuccess(
      res,
      result,
      result.payoutUncertain
        ? "Payout gateway timed out; settlement kept PROCESSING until reconciliation confirms status"
        : "Payout submitted to gateway",
      result.payoutUncertain ? 202 : 200
    );
  } catch (err) {
    return next(err);
  }
}

export async function reconcileSinglePayoutController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await reconcilePendingPayouts({
      settlementId: String(req.params.settlementId),
      adminUserId: req.user.id,
      batchSize: 1,
    });
    return sendSuccess(res, result, "Payout reconciliation completed", 200);
  } catch (err) {
    return next(err);
  }
}

export async function reconcilePayoutsBatchController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await reconcilePendingPayouts({
      batchSize: Number(req.body?.batchSize ?? 20),
      settlementId: req.body?.settlementId,
      adminUserId: req.user.id,
    });
    return sendSuccess(res, result, "Payout reconciliation batch completed", 200);
  } catch (err) {
    return next(err);
  }
}

export async function createFinancialAdjustmentController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const adjustment = await createFinancialAdjustment(req.user.id, req.body);
    return sendSuccess(res, { adjustment }, "Financial adjustment recorded cleanly", 201);
  } catch (err) {
    return next(err);
  }
}
