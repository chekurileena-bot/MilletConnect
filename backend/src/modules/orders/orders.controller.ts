import type { NextFunction, Request, Response } from "express";
import { OrderStatus } from "@prisma/client";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import {
  cancelBulkOrder,
  createBulkOrder,
  getOrderDetail,
  listAdminDisputes,
  listOrders,
  raiseOrderDispute,
  resolveOrderDispute,
  updateOrderStatus,
} from "./orders.service";

export async function createOrderController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const order = await createBulkOrder(req.user.id, req.body);
    return sendSuccess(res, { order }, "Bulk order created and inventory reserved", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listOrdersController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const status = req.query.status as OrderStatus | undefined;
    const orders = await listOrders(req.user.id, req.user.role, status);
    return sendSuccess(res, { orders }, "Orders fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getOrderDetailController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const order = await getOrderDetail(req.user.id, req.user.role, String(req.params.id));
    return sendSuccess(res, { order }, "Order details fetched");
  } catch (error) {
    return next(error);
  }
}

export async function updateOrderStatusController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const order = await updateOrderStatus(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { order }, "Order status updated");
  } catch (error) {
    return next(error);
  }
}

export async function cancelOrderController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const order = await cancelBulkOrder(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { order }, "Order cancelled and reserved inventory released");
  } catch (error) {
    return next(error);
  }
}

export async function raiseOrderDisputeController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const dispute = await raiseOrderDispute(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { dispute }, "Dispute raised", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listAdminDisputesController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const disputes = await listAdminDisputes();
    return sendSuccess(res, { disputes }, "Disputes fetched");
  } catch (error) {
    return next(error);
  }
}

export async function resolveDisputeController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const dispute = await resolveOrderDispute(req.user.id, String(req.params.id), req.body);
    return sendSuccess(res, { dispute }, "Dispute updated");
  } catch (error) {
    return next(error);
  }
}
