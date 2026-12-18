import type { NextFunction, Request, Response } from "express";
import { UserRole, VerificationStatus } from "@prisma/client";
import { AppError } from "../utils/appError";

/**
 * Enforces role-based access control on backend routes.
 */
export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError("Authentication required", 401, "UNAUTHORIZED"));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(" or ")}`,
          403,
          "FORBIDDEN"
        )
      );
      return;
    }

    next();
  };
}

/**
 * Ensures the authenticated non-admin user has completed KYC verification.
 */
export function requireVerifiedProfile(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new AppError("Authentication required", 401, "UNAUTHORIZED"));
    return;
  }

  if (req.user.role === UserRole.ADMIN) {
    next();
    return;
  }

  if (req.user.verificationStatus !== VerificationStatus.VERIFIED) {
    next(
      new AppError(
        "Your profile must be verified before performing this action",
        403,
        "PROFILE_NOT_VERIFIED"
      )
    );
    return;
  }

  next();
}
