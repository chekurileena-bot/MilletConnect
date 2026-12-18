import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import {
  applyVerificationDecision,
  getVerificationApplicationDetail,
  listVerificationApplications,
} from "./admin.service";
import type { ListVerificationsQuery } from "./admin.schema";

export async function listVerificationsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const applications = await listVerificationApplications(req.query as ListVerificationsQuery);
    return sendSuccess(res, { applications }, "Verification queue fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getVerificationDetailController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const detail = await getVerificationApplicationDetail(String(req.params.userId));
    return sendSuccess(res, detail, "Applicant verification details fetched");
  } catch (error) {
    return next(error);
  }
}

export async function verificationDecisionController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await applyVerificationDecision({
      targetUserId: String(req.params.userId),
      adminUserId: req.user.id,
      input: req.body,
    });
    return sendSuccess(res, result, "Verification decision recorded");
  } catch (error) {
    return next(error);
  }
}
