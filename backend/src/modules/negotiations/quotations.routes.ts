import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  cancelQuotationRequestController,
  createQuotationRequestController,
  downloadQuotationPdfController,
  getNegotiationRequestController,
  getQuotationController,
  listNegotiationRequestsController,
  listQuotationsController,
} from "./negotiations.controller";
import { createQuotationRequestSchema } from "./negotiations.schema";

export const quotationsRouter = Router();

quotationsRouter.use(authenticate);

// Quotation Requests
quotationsRouter.post(
  "/requests",
  authorize(UserRole.BUYER),
  validateRequest({ body: createQuotationRequestSchema }),
  createQuotationRequestController
);

quotationsRouter.get(
  "/requests",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  listNegotiationRequestsController
);

quotationsRouter.get(
  "/requests/:id",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  getNegotiationRequestController
);

quotationsRouter.post(
  "/requests/:id/cancel",
  authorize(UserRole.BUYER),
  cancelQuotationRequestController
);

// Accepted Quotations & PDF
quotationsRouter.get(
  "/",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  listQuotationsController
);

quotationsRouter.get(
  "/:id/pdf",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  downloadQuotationPdfController
);

quotationsRouter.get(
  "/:id",
  authorize(UserRole.BUYER, UserRole.FARMER, UserRole.ADMIN),
  getQuotationController
);
