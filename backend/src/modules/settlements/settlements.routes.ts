import { UserRole } from "@prisma/client";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  createSettlementController,
  getFarmerWorkspaceController,
  getSettlementDetailController,
  listOwnBankAccountsController,
  listSettlementsController,
  submitBankAccountController,
  syncOrderEarningsController,
} from "./settlements.controller";
import {
  createSettlementBodySchema,
  listSettlementsQuerySchema,
  orderIdParamSchema,
  settlementIdParamsSchema,
  submitBankAccountBodySchema,
} from "./settlements.schema";

export const settlementsRouter = Router();

settlementsRouter.use(authenticate);

if (env.NODE_ENV !== "test") {
  settlementsRouter.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );
}

// Bank Account onboarding & listing (FARMER only)
settlementsRouter.post(
  "/bank-accounts",
  authorize(UserRole.FARMER),
  validateRequest({ body: submitBankAccountBodySchema }),
  submitBankAccountController
);

settlementsRouter.get(
  "/bank-accounts",
  authorize(UserRole.FARMER),
  listOwnBankAccountsController
);

// Farmer Earnings Workspace & Sync
settlementsRouter.get(
  "/earnings/workspace",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  getFarmerWorkspaceController
);

settlementsRouter.post(
  "/earnings/orders/:orderId/sync",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ params: orderIdParamSchema }),
  syncOrderEarningsController
);

// Settlement creation & listing (FARMER & ADMIN)
settlementsRouter.post(
  "/",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ body: createSettlementBodySchema }),
  createSettlementController
);

settlementsRouter.get(
  "/",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ query: listSettlementsQuerySchema }),
  listSettlementsController
);

settlementsRouter.get(
  "/:settlementId",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ params: settlementIdParamsSchema }),
  getSettlementDetailController
);
