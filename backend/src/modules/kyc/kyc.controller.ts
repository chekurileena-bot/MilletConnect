import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import {
  deleteKycDocument,
  downloadKycDocument,
  listUserKycDocuments,
  uploadKycDocument,
} from "./kyc.service";

export async function uploadKycDocumentController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    if (!req.file) throw new AppError("Document file is required", 400, "FILE_REQUIRED");

    const doc = await uploadKycDocument({
      userId: req.user.id,
      role: req.user.role,
      documentType: req.body.documentType,
      maskedIdentifier: req.body.maskedIdentifier,
      file: req.file,
    });

    return sendSuccess(res, { document: doc }, "KYC document uploaded and encrypted securely", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listMyKycDocumentsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const documents = await listUserKycDocuments(req.user.id);
    return sendSuccess(res, { documents }, "KYC documents fetched");
  } catch (error) {
    return next(error);
  }
}

export async function downloadKycDocumentController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await downloadKycDocument({
      documentId: String(req.params.id),
      requesterId: req.user.id,
      requesterRole: req.user.role,
    });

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

export async function deleteKycDocumentController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    await deleteKycDocument({
      documentId: String(req.params.id),
      requesterId: req.user.id,
      requesterRole: req.user.role,
    });
    return sendSuccess(res, null, "KYC document securely deleted");
  } catch (error) {
    return next(error);
  }
}
