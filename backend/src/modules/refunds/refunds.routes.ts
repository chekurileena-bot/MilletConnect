import { UserRole } from "@prisma/client";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  cancelBuyerRefundController,
  getRefundDetailController,
  listRefundsController,
} from "./refunds.controller";
import { listRefundsQuerySchema, refundIdParamsSchema } from "./refunds.schema";

export const refundsRouter = Router();

refundsRouter.use(authenticate);

if (env.NODE_ENV !== "test") {
  refundsRouter.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );
}

refundsRouter.get(
  "/",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ query: listRefundsQuerySchema }),
  listRefundsController
);

refundsRouter.get(
  "/:refundId",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ params: refundIdParamsSchema }),
  getRefundDetailController
);

refundsRouter.post(
  "/:refundId/cancel",
  authorize(UserRole.BUYER),
  validateRequest({ params: refundIdParamsSchema }),
  cancelBuyerRefundController
);
