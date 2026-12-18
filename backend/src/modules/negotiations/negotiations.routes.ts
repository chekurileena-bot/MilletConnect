import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  acceptOfferController,
  counterOfferController,
  getNegotiationRequestController,
  listNegotiationRequestsController,
  rejectOfferController,
} from "./negotiations.controller";
import { counterOfferSchema, negotiationDecisionSchema } from "./negotiations.schema";

export const negotiationsRouter = Router();

negotiationsRouter.use(authenticate);

negotiationsRouter.get(
  "/",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  listNegotiationRequestsController
);

negotiationsRouter.get(
  "/:id",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  getNegotiationRequestController
);

negotiationsRouter.post(
  "/:id/offers",
  authorize(UserRole.BUYER, UserRole.FARMER),
  validateRequest({ body: counterOfferSchema }),
  counterOfferController
);

negotiationsRouter.post(
  "/:id/accept",
  authorize(UserRole.BUYER, UserRole.FARMER),
  validateRequest({ body: negotiationDecisionSchema }),
  acceptOfferController
);

negotiationsRouter.post(
  "/:id/reject",
  authorize(UserRole.BUYER, UserRole.FARMER),
  validateRequest({ body: negotiationDecisionSchema }),
  rejectOfferController
);
