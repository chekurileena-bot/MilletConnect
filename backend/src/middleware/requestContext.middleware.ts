import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { logger } from "../utils/logger";
import { recordHttpMetric } from "../modules/monitoring/metrics.service";

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      correlationId?: string;
    }
  }
}

function sanitizeHeaderId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 100 || !/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startNs = process.hrtime.bigint();
  const requestId = sanitizeHeaderId(req.header("x-request-id")) ?? crypto.randomUUID();
  const correlationId = sanitizeHeaderId(req.header("x-correlation-id")) ?? requestId;

  req.requestId = requestId;
  req.correlationId = correlationId;

  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Correlation-Id", correlationId);

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    const roundedMs = Math.round(durationMs * 100) / 100;
    const cleanPath = req.originalUrl.split("?")[0];

    recordHttpMetric({
      method: req.method,
      path: cleanPath,
      statusCode: res.statusCode,
      durationMs: roundedMs,
    });

    if (cleanPath === "/api/v1/health/live") return;

    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
    logger[level](`${req.method} ${cleanPath} -> ${res.statusCode}`, {
      requestId,
      correlationId,
      method: req.method,
      path: cleanPath,
      statusCode: res.statusCode,
      durationMs: roundedMs,
      actorId: req.user?.id,
    });
  });

  next();
}
