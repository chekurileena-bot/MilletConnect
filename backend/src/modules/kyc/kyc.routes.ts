import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  deleteKycDocumentController,
  downloadKycDocumentController,
  listMyKycDocumentsController,
  uploadKycDocumentController,
} from "./kyc.controller";
import { handleSingleKycUpload } from "./kyc.middleware";
import { uploadKycDocumentSchema } from "./kyc.schema";

export const kycRouter = Router();

kycRouter.use(authenticate);

kycRouter.post(
  "/documents",
  authorize(UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER),
  handleSingleKycUpload,
  validateRequest({ body: uploadKycDocumentSchema }),
  uploadKycDocumentController
);

kycRouter.get(
  "/documents",
  authorize(UserRole.FARMER, UserRole.BUYER, UserRole.LOGISTICS_PARTNER),
  listMyKycDocumentsController
);

kycRouter.get("/documents/:id/download", downloadKycDocumentController);

kycRouter.delete("/documents/:id", deleteKycDocumentController);
