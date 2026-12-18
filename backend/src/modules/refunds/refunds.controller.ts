import { RefundStatus } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/apiResponse";
import { AppError } from "../../utils/appError";
import { reconcilePendingRefunds } from "./refund-reconciliation.service";
import {
  approveRefundRequest,
  cancelBuyerRefundRequest,
  createRefundRequest,
  executeApprovedRefund,
  getOrderRefundsSummary,
  getRefundDetailForActor,
  listRefundsForActor,
  rejectRefundRequest,
} from "./refunds.service";

export async function createRefundRequestController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await createRefundRequest(
      req.user.id,
      String(req.params.paymentId),
      req.body
    );
    return sendSuccess(
      res,
      result,
      result.reused
        ? "Existing refund request returned"
        : "Refund request submitted for admin approval",
      result.reused ? 200 : 201
    );
  } catch (err) {
    return next(err);
  }
}

export async function cancelBuyerRefundController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const refund = await cancelBuyerRefundRequest(req.user.id, String(req.params.refundId));
    return sendSuccess(res, { refund }, "Refund request cancelled", 200);
  } catch (err) {
    return next(err);
  }
}

export async function listRefundsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const q = req.query as {
      status?: RefundStatus;
      orderId?: string;
      paymentId?: string;
      fromDate?: string;
      toDate?: string;
      page?: string | number;
      limit?: string | number;
    };
    const data = await listRefundsForActor(req.user.id, req.user.role, {
      status: q.status,
      orderId: q.orderId,
      paymentId: q.paymentId,
      fromDate: q.fromDate,
      toDate: q.toDate,
      page: Number(q.page ?? 1),
      limit: Number(q.limit ?? 20),
    });
    return sendSuccess(res, data, "Refunds fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function getRefundDetailController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const data = await getRefundDetailForActor(
      req.user.id,
      req.user.role,
      String(req.params.refundId)
    );
    return sendSuccess(res, data, "Refund detail fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function getOrderRefundsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const data = await getOrderRefundsSummary(
      req.user.id,
      req.user.role,
      String(req.params.orderId)
    );
    return sendSuccess(res, data, "Order refunds summary fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function approveRefundController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const refund = await approveRefundRequest(
      req.user.id,
      String(req.params.refundId),
      req.body
    );
    return sendSuccess(res, { refund }, "Refund approved", 200);
  } catch (err) {
    return next(err);
  }
}

export async function rejectRefundController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const refund = await rejectRefundRequest(
      req.user.id,
      String(req.params.refundId),
      req.body
    );
    return sendSuccess(res, { refund }, "Refund rejected", 200);
  } catch (err) {
    return next(err);
  }
}

export async function executeRefundController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await executeApprovedRefund(
      req.user.id,
      String(req.params.refundId),
      req.body
    );
    return sendSuccess(
      res,
      result,
      result.gatewayUncertain
        ? "Gateway refund timed out; status kept PROCESSING until reconciliation confirms outcome"
        : "Refund submitted to gateway",
      result.gatewayUncertain ? 202 : 200
    );
  } catch (err) {
    return next(err);
  }
}

export async function reconcileSingleRefundController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await reconcilePendingRefunds({
      refundId: String(req.params.refundId),
      adminUserId: req.user.id,
      batchSize: 1,
    });
    return sendSuccess(res, result, "Refund reconciliation completed", 200);
  } catch (err) {
    return next(err);
  }
}

export async function reconcileRefundsBatchController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await reconcilePendingRefunds({
      batchSize: Number(req.body?.batchSize ?? 20),
      refundId: req.body?.refundId,
      adminUserId: req.user.id,
    });
    return sendSuccess(res, result, "Refund reconciliation batch completed", 200);
  } catch (err) {
    return next(err);
  }
}
