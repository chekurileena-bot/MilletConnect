import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import type { ListMyBatchesQuery } from "./batches.schema";
import {
  adjustBatchInventory,
  createInventoryBatch,
  getBatchDetails,
  listFarmerBatches,
  recordBatchMovement,
  updateBatchMetadata,
} from "./batches.service";

export async function createBatchController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await createInventoryBatch(req.user.id, req.body);
    return sendSuccess(res, result, "Inventory batch created", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listMyBatchesController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const batches = await listFarmerBatches(req.user.id, req.query as ListMyBatchesQuery);
    return sendSuccess(res, { batches }, "Inventory batches fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getBatchDetailsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await getBatchDetails(req.user.id, req.user.role, String(req.params.id));
    return sendSuccess(res, result, "Batch details fetched");
  } catch (error) {
    return next(error);
  }
}

export async function updateBatchController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const batch = await updateBatchMetadata(req.user.id, String(req.params.id), req.body);
    return sendSuccess(res, { batch }, "Inventory batch updated");
  } catch (error) {
    return next(error);
  }
}

export async function adjustBatchController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await adjustBatchInventory(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, result, "Inventory adjustment applied");
  } catch (error) {
    return next(error);
  }
}

export async function recordBatchMovementController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const movement = await recordBatchMovement(
      req.user.id,
      req.user.role,
      String(req.params.id),
      req.body
    );
    return sendSuccess(res, { movement }, "Batch movement recorded", 201);
  } catch (error) {
    return next(error);
  }
}
