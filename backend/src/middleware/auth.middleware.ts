import type { NextFunction, Request, Response } from "express";
import { UserRole, VerificationStatus } from "@prisma/client";
import { prisma } from "../config/prisma";
import { AppError } from "../utils/appError";
import { verifyAccessToken } from "../utils/jwt";

function resolveVerificationStatus(user: {
  role: UserRole;
  farmerProfile: { verificationStatus: VerificationStatus } | null;
  buyerProfile: { verificationStatus: VerificationStatus } | null;
  logisticsProfile: { verificationStatus: VerificationStatus } | null;
}): VerificationStatus | undefined {
  if (user.role === UserRole.FARMER) return user.farmerProfile?.verificationStatus;
  if (user.role === UserRole.BUYER) return user.buyerProfile?.verificationStatus;
  if (user.role === UserRole.LOGISTICS_PARTNER) return user.logisticsProfile?.verificationStatus;
  if (user.role === UserRole.ADMIN) return VerificationStatus.VERIFIED;
  return undefined;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AppError("Authentication token is required", 401, "UNAUTHORIZED");
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      throw new AppError("Authentication token is required", 401, "UNAUTHORIZED");
    }

    const payload = verifyAccessToken(token);

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        farmerProfile: { select: { verificationStatus: true } },
        buyerProfile: { select: { verificationStatus: true } },
        logisticsProfile: { select: { verificationStatus: true } },
      },
    });

    if (!user) {
      throw new AppError("User account not found", 401, "UNAUTHORIZED");
    }

    if (!user.isActive) {
      throw new AppError("Your account has been deactivated", 403, "ACCOUNT_INACTIVE");
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      isActive: user.isActive,
      verificationStatus: resolveVerificationStatus(user),
    };

    next();
  } catch (error) {
    next(error);
  }
}
