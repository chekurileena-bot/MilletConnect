import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import {
  getMyOnboardingProfile,
  updateBuyerOnboarding,
  updateFarmerOnboarding,
  updateLogisticsOnboarding,
} from "./profiles.service";

export async function getMyProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await getMyOnboardingProfile(req.user.id);
    return sendSuccess(res, result, "Profile and verification status fetched");
  } catch (error) {
    return next(error);
  }
}

export async function updateFarmerProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const profile = await updateFarmerOnboarding(req.user.id, req.body);
    return sendSuccess(res, { profile }, "Farmer onboarding profile saved");
  } catch (error) {
    return next(error);
  }
}

export async function updateBuyerProfileController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const profile = await updateBuyerOnboarding(req.user.id, req.body);
    return sendSuccess(res, { profile }, "Buyer onboarding profile saved");
  } catch (error) {
    return next(error);
  }
}

export async function updateLogisticsProfileController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const profile = await updateLogisticsOnboarding(req.user.id, req.body);
    return sendSuccess(res, { profile }, "Logistics onboarding profile saved");
  } catch (error) {
    return next(error);
  }
}
