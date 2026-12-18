import type { NextFunction, Request, Response } from "express";
import type { ZodSchema } from "zod";
import { AppError } from "../utils/appError";

interface ValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) {
        const parsedBody = schemas.body.safeParse(req.body);
        if (!parsedBody.success) {
          throw new AppError(
            "Validation failed",
            400,
            "VALIDATION_ERROR",
            parsedBody.error.flatten().fieldErrors
          );
        }
        req.body = parsedBody.data;
      }

      if (schemas.query) {
        const parsedQuery = schemas.query.safeParse(req.query);
        if (!parsedQuery.success) {
          throw new AppError(
            "Invalid query parameters",
            400,
            "VALIDATION_ERROR",
            parsedQuery.error.flatten().fieldErrors
          );
        }
        req.query = parsedQuery.data;
      }

      if (schemas.params) {
        const parsedParams = schemas.params.safeParse(req.params);
        if (!parsedParams.success) {
          throw new AppError(
            "Invalid route parameters",
            400,
            "VALIDATION_ERROR",
            parsedParams.error.flatten().fieldErrors
          );
        }
        req.params = parsedParams.data;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
