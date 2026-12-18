import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import { handleSingleKycUpload } from "../kyc/kyc.middleware";
import {
  downloadQualityReportController,
  listMyQualityCertsController,
  submitQualityCertController,
} from "./quality.controller";
import { submitQualityCertSchema } from "./quality.schema";

export const qualityRouter = Router();

qualityRouter.use(authenticate);

qualityRouter.post(
  "/certifications",
  authorize(UserRole.FARMER),
  handleSingleKycUpload,
  validateRequest({ body: submitQualityCertSchema }),
  submitQualityCertController
);

qualityRouter.get(
  "/certifications/mine",
  authorize(UserRole.FARMER),
  listMyQualityCertsController
);

qualityRouter.get(
  "/certifications/:id/report",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  downloadQualityReportController
);
