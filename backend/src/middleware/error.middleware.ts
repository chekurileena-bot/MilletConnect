import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { env } from "../config/env";
import { metricsCollector } from "../modules/monitoring/metrics.service";
import { AppError } from "../utils/appError";
import { logger } from "../utils/logger";

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, "NOT_FOUND"));
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): Response {
  const requestId = req.requestId;
  const correlationId = req.correlationId;

  if (err instanceof AppError) {
    if (err.code === "STORAGE_PROVIDER_UNAVAILABLE" || err.code === "STORAGE_UPLOAD_FAILED") {
      metricsCollector.incrementStorageError();
    } else if (err.code === "MALWARE_DETECTED") {
      metricsCollector.incrementMalwareBlock();
    }
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      message: err.message,
      ...(requestId ? { requestId } : {}),
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError || err instanceof Prisma.PrismaClientValidationError) {
    metricsCollector.incrementDbError();
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return res.status(409).json({
        success: false,
        code: "CONFLICT",
        message: "A record with this unique value already exists.",
        ...(requestId ? { requestId } : {}),
      });
    }
    if (err.code === "P2025") {
      return res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "Requested record was not found.",
        ...(requestId ? { requestId } : {}),
      });
    }
  }

  const message =
    env.NODE_ENV === "production"
      ? "An unexpected server error occurred."
      : err instanceof Error
        ? err.message
        : "Unknown server error";

  logger.error("Unhandled request error", {
    requestId,
    correlationId,
    method: req.method,
    path: req.originalUrl.split("?")[0],
    errorCode: "INTERNAL_ERROR",
    meta: { error: err },
  });

  return res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    message,
    ...(requestId ? { requestId } : {}),
  });
}
