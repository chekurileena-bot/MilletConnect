import type { NextFunction, Request, Response } from "express";
import { env } from "../../config/env";
import { AppError } from "../../utils/appError";
import { sendSuccess } from "../../utils/apiResponse";
import { parseDurationToMs } from "../../utils/jwt";
import {
  getUserProfileById,
  loginUser,
  logoutSession,
  refreshAuthSession,
  registerUser,
} from "./auth.service";

const REFRESH_COOKIE_NAME = "mc_refresh_token";

function setRefreshCookie(res: Response, refreshToken: string) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/v1/auth",
    maxAge: parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN),
  });
}

export async function registerController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await registerUser(req.body);
    setRefreshCookie(res, result.refreshToken);
    return sendSuccess(
      res,
      {
        user: result.user,
        accessToken: result.accessToken,
      },
      "Account registered successfully",
      201
    );
  } catch (error) {
    return next(error);
  }
}

export async function loginController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await loginUser(req.body);
    setRefreshCookie(res, result.refreshToken);
    return sendSuccess(
      res,
      {
        user: result.user,
        accessToken: result.accessToken,
      },
      "Logged in successfully"
    );
  } catch (error) {
    return next(error);
  }
}

export async function refreshController(req: Request, res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    if (!rawToken) {
      throw new AppError("Refresh token not provided", 401, "UNAUTHORIZED");
    }
    const result = await refreshAuthSession(rawToken);
    setRefreshCookie(res, result.refreshToken);
    return sendSuccess(
      res,
      {
        user: result.user,
        accessToken: result.accessToken,
      },
      "Session refreshed"
    );
  } catch (error) {
    return next(error);
  }
}

export async function logoutController(req: Request, res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    await logoutSession(rawToken);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: "/api/v1/auth" });
    return sendSuccess(res, null, "Logged out successfully");
  } catch (error) {
    return next(error);
  }
}

export async function meController(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    }
    const user = await getUserProfileById(req.user.id);
    return sendSuccess(res, { user }, "Current user profile fetched");
  } catch (error) {
    return next(error);
  }
}
