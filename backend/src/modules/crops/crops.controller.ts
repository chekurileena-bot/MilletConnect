import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import type { ListMyCropsQuery } from "./crops.schema";
import {
  archiveCropListing,
  createCropListing,
  getCropListingById,
  listFarmerCropListings,
  readCropImage,
  saveCropImage,
  updateCropListing,
} from "./crops.service";

export async function createCropController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const listing = await createCropListing(req.user.id, req.body);
    return sendSuccess(res, { listing }, "Crop listing created", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listMyCropsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await listFarmerCropListings(req.user.id, req.query as ListMyCropsQuery);
    return sendSuccess(res, result, "Farmer crop listings fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getCropByIdController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const listing = await getCropListingById(req.user.id, req.user.role, String(req.params.id));
    return sendSuccess(res, { listing }, "Crop listing fetched");
  } catch (error) {
    return next(error);
  }
}

export async function updateCropController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const listing = await updateCropListing(req.user.id, String(req.params.id), req.body);
    return sendSuccess(res, { listing }, "Crop listing updated");
  } catch (error) {
    return next(error);
  }
}

export async function archiveCropController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const listing = await archiveCropListing(req.user.id, String(req.params.id));
    return sendSuccess(res, { listing }, "Crop listing archived");
  } catch (error) {
    return next(error);
  }
}

export async function uploadCropImageController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    if (!req.file) throw new AppError("Crop image file is required", 400, "FILE_REQUIRED");
    const result = await saveCropImage(req.user.id, req.file);
    return sendSuccess(res, result, "Crop image uploaded", 201);
  } catch (error) {
    return next(error);
  }
}

export async function getCropImageController(req: Request, res: Response, next: NextFunction) {
  try {
    const { buffer, mimeType } = await readCropImage(String(req.params.imageKey));
    res.setHeader("Content-Type", mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.status(200).send(buffer);
  } catch (error) {
    return next(error);
  }
}
