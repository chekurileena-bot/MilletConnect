import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import { handleSingleKycUpload } from "../kyc/kyc.middleware";
import {
  archiveCropController,
  createCropController,
  getCropByIdController,
  getCropImageController,
  listMyCropsController,
  updateCropController,
  uploadCropImageController,
} from "./crops.controller";
import {
  createCropListingSchema,
  listMyCropsQuerySchema,
  updateCropListingSchema,
} from "./crops.schema";

export const cropsRouter = Router();

// Public image endpoint (serves validated JPEG/PNG crop images only)
cropsRouter.get("/images/:imageKey", getCropImageController);

cropsRouter.use(authenticate);

cropsRouter.post(
  "/images",
  authorize(UserRole.FARMER),
  handleSingleKycUpload,
  uploadCropImageController
);

cropsRouter.post(
  "/",
  authorize(UserRole.FARMER),
  validateRequest({ body: createCropListingSchema }),
  createCropController
);

cropsRouter.get(
  "/mine",
  authorize(UserRole.FARMER),
  validateRequest({ query: listMyCropsQuerySchema }),
  listMyCropsController
);

cropsRouter.get(
  "/:id",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  getCropByIdController
);

cropsRouter.patch(
  "/:id",
  authorize(UserRole.FARMER),
  validateRequest({ body: updateCropListingSchema }),
  updateCropController
);

cropsRouter.post("/:id/archive", authorize(UserRole.FARMER), archiveCropController);
