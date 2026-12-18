import { NextFunction, Request, Response } from "express";
import { sendSuccess } from "../../utils/apiResponse";
import { AppError } from "../../utils/appError";
import type { ListPaymentsQuery } from "./payments.schema";
import {
  getOrderPaymentsSummary,
  getPaymentDetail,
  initiateOrderPayment,
  listPayments,
  recordCheckoutFailure,
  verifyCheckoutPayment,
} from "./payments.service";
import {
  getReconciliationOverview,
  reconcilePendingPayments,
  retryFailedWebhookEvents,
} from "./reconciliation.service";

export async function initiateOrderPaymentController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await initiateOrderPayment(
      req.user.id,
      req.user.role,
      String(req.params.orderId),
      req.body
    );
    return sendSuccess(
      res,
      result,
      result.reused ? "Existing payment session resumed" : "Payment checkout initiated",
      result.reused ? 200 : 201
    );
  } catch (error) {
    return next(error);
  }
}

export async function verifyCheckoutPaymentController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await verifyCheckoutPayment(req.user.id, req.user.role, req.body);
    return sendSuccess(
      res,
      result,
      result.verificationState === "CAPTURED"
        ? "Payment signature verified and confirmed by gateway"
        : "Checkout signature verified; awaiting final capture confirmation"
    );
  } catch (error) {
    return next(error);
  }
}

export async function recordCheckoutFailureController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const payment = await recordCheckoutFailure(req.user.id, req.user.role, req.body);
    return sendSuccess(res, { payment }, "Payment attempt outcome recorded");
  } catch (error) {
    return next(error);
  }
}

export async function listPaymentsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await listPayments(
      req.user.id,
      req.user.role,
      req.query as Partial<ListPaymentsQuery>
    );
    return sendSuccess(res, result, "Payments fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getOrderPaymentsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await getOrderPaymentsSummary(
      req.user.id,
      req.user.role,
      String(req.params.orderId)
    );
    return sendSuccess(res, result, "Order payment summary fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getPaymentDetailController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const payment = await getPaymentDetail(
      req.user.id,
      req.user.role,
      String(req.params.paymentId)
    );
    return sendSuccess(res, { payment }, "Payment details fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getReconciliationOverviewController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const overview = await getReconciliationOverview(25);
    return sendSuccess(res, overview, "Payment reconciliation overview fetched");
  } catch (error) {
    return next(error);
  }
}

export async function runPaymentReconciliationController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const summary = await reconcilePendingPayments({
      batchSize: req.body?.batchSize,
      adminUserId: req.user.id,
    });
    return sendSuccess(res, summary, "Payment reconciliation run completed");
  } catch (error) {
    return next(error);
  }
}

export async function retryFailedWebhooksController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const summary = await retryFailedWebhookEvents({
      batchSize: req.body?.batchSize,
      maxRetries: req.body?.maxRetries,
      adminUserId: req.user.id,
    });
    return sendSuccess(res, summary, "Failed webhook event retry run completed");
  } catch (error) {
    return next(error);
  }
}
