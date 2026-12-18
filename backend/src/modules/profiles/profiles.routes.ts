import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  getMyProfileController,
  updateBuyerProfileController,
  updateFarmerProfileController,
  updateLogisticsProfileController,
} from "./profiles.controller";
import {
  buyerOnboardingSchema,
  farmerOnboardingSchema,
  logisticsOnboardingSchema,
} from "./profiles.schema";

export const profilesRouter = Router();

profilesRouter.use(authenticate);

profilesRouter.get("/me", getMyProfileController);

profilesRouter.put(
  "/farmer",
  authorize(UserRole.FARMER),
  validateRequest({ body: farmerOnboardingSchema }),
  updateFarmerProfileController
);

profilesRouter.put(
  "/buyer",
  authorize(UserRole.BUYER),
  validateRequest({ body: buyerOnboardingSchema }),
  updateBuyerProfileController
);

profilesRouter.put(
  "/logistics",
  authorize(UserRole.LOGISTICS_PARTNER),
  validateRequest({ body: logisticsOnboardingSchema }),
  updateLogisticsProfileController
);
