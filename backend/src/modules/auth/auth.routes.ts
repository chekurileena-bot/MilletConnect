import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate } from "../../middleware/auth.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  loginController,
  logoutController,
  meController,
  refreshController,
  registerController,
} from "./auth.controller";
import { loginSchema, refreshSchema, registerSchema } from "./auth.schema";

export const authRouter = Router();

const credentialAttemptLimiter =
  env.NODE_ENV !== "test"
    ? rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 80,
        standardHeaders: true,
        legacyHeaders: false,
      })
    : (_req: unknown, _res: unknown, next: () => void) => next();

authRouter.post(
  "/register",
  credentialAttemptLimiter,
  validateRequest({ body: registerSchema }),
  registerController
);
authRouter.post(
  "/login",
  credentialAttemptLimiter,
  validateRequest({ body: loginSchema }),
  loginController
);
authRouter.post("/refresh", validateRequest({ body: refreshSchema }), refreshController);
authRouter.post("/logout", logoutController);
authRouter.get("/me", authenticate, meController);
