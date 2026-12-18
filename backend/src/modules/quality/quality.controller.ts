import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import type { ListAdminQualityQuery } from "./quality.schema";
import {
  downloadQualityReport,
  listAdminQualityCertifications,
  listFarmerQualityCertifications,
  reviewQualityCertification,
  submitQualityCertification,
} from "./quality.service";

export async function submitQualityCertController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const certification = await submitQualityCertification(req.user.id, req.body, req.file);
    return sendSuccess(
      res,
      { certification },
      "Quality certification submitted for compliance review",
      201
    );
  } catch (error) {
    return next(error);
  }
}

export async function listMyQualityCertsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const certifications = await listFarmerQualityCertifications(req.user.id);
    return sendSuccess(res, { certifications }, "Quality certifications fetched");
  } catch (error) {
    return next(error);
  }
}

export async function downloadQualityReportController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await downloadQualityReport(
      String(req.params.id),
      req.user.id,
      req.user.role
    );
    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.status(200).send(result.buffer);
  } catch (error) {
    return next(error);
  }
}

export async function listAdminQualityCertsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const query = req.query as ListAdminQualityQuery;
    const certifications = await listAdminQualityCertifications(query.status);
    return sendSuccess(res, { certifications }, "Admin quality certification queue fetched");
  } catch (error) {
    return next(error);
  }
}

export async function reviewQualityCertController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const certification = await reviewQualityCertification(
      String(req.params.id),
      req.user.id,
      req.body
    );
    return sendSuccess(res, { certification }, "Quality certification review recorded");
  } catch (error) {
    return next(error);
  }
}
