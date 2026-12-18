import type { NextFunction, Request, Response } from "express";
import { QuotationRequestStatus } from "@prisma/client";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import {
  acceptNegotiationOffer,
  cancelQuotationRequest,
  createQuotationRequest,
  generateQuotationPdf,
  getNegotiationRequestDetail,
  getQuotationById,
  listNegotiationRequests,
  listQuotations,
  rejectNegotiationOffer,
  submitCounterOffer,
} from "./negotiations.service";

export async function createQuotationRequestController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const requestRecord = await createQuotationRequest(req.user.id, req.body);
    return sendSuccess(res, { request: requestRecord }, "Quotation request submitted", 201);
  } catch (error) {
    return next(error);
  }
}

export async function listNegotiationRequestsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const status = req.query.status as QuotationRequestStatus | undefined;
    const requests = await listNegotiationRequests(req.user.id, req.user.role, status);
    return sendSuccess(res, { requests, negotiations: requests }, "Negotiations fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getNegotiationRequestController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const requestRecord = await getNegotiationRequestDetail(
      req.user.id,
      req.user.role,
      String(req.params.id)
    );
    return sendSuccess(
      res,
      { request: requestRecord, negotiation: requestRecord },
      "Negotiation details fetched"
    );
  } catch (error) {
    return next(error);
  }
}

export async function cancelQuotationRequestController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const updated = await cancelQuotationRequest(
      req.user.id,
      String(req.params.id),
      req.body?.notes
    );
    return sendSuccess(res, { request: updated }, "Quotation request cancelled");
  } catch (error) {
    return next(error);
  }
}

export async function counterOfferController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const negotiation = await submitCounterOffer(req.user.id, String(req.params.id), req.body);
    return sendSuccess(res, { negotiation }, "Counteroffer recorded", 201);
  } catch (error) {
    return next(error);
  }
}

export async function acceptOfferController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const result = await acceptNegotiationOffer(req.user.id, String(req.params.id), req.body);
    return sendSuccess(res, result, "Offer accepted and quotation generated");
  } catch (error) {
    return next(error);
  }
}

export async function rejectOfferController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const updated = await rejectNegotiationOffer(req.user.id, String(req.params.id), req.body);
    return sendSuccess(res, { negotiation: updated }, "Offer declined");
  } catch (error) {
    return next(error);
  }
}

export async function listQuotationsController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const quotations = await listQuotations(req.user.id, req.user.role);
    return sendSuccess(res, { quotations }, "Quotations fetched");
  } catch (error) {
    return next(error);
  }
}

export async function getQuotationController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const quotation = await getQuotationById(req.user.id, req.user.role, String(req.params.id));
    return sendSuccess(res, { quotation }, "Quotation fetched");
  } catch (error) {
    return next(error);
  }
}

export async function downloadQuotationPdfController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const { buffer, filename } = await generateQuotationPdf(
      req.user.id,
      req.user.role,
      String(req.params.id)
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(buffer);
  } catch (error) {
    return next(error);
  }
}
