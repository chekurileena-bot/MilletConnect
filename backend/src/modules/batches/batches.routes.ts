import { Router } from "express";
import { UserRole } from "@prisma/client";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/rbac.middleware";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  adjustBatchController,
  createBatchController,
  getBatchDetailsController,
  listMyBatchesController,
  recordBatchMovementController,
  updateBatchController,
} from "./batches.controller";
import {
  adjustInventorySchema,
  createBatchMovementSchema,
  createBatchSchema,
  listMyBatchesQuerySchema,
  updateBatchSchema,
} from "./batches.schema";

export const batchesRouter = Router();

batchesRouter.use(authenticate);

batchesRouter.post(
  "/",
  authorize(UserRole.FARMER),
  validateRequest({ body: createBatchSchema }),
  createBatchController
);

batchesRouter.get(
  "/mine",
  authorize(UserRole.FARMER),
  validateRequest({ query: listMyBatchesQuerySchema }),
  listMyBatchesController
);

batchesRouter.get(
  "/:id",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  getBatchDetailsController
);

batchesRouter.patch(
  "/:id",
  authorize(UserRole.FARMER),
  validateRequest({ body: updateBatchSchema }),
  updateBatchController
);

batchesRouter.post(
  "/:id/adjust",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ body: adjustInventorySchema }),
  adjustBatchController
);

batchesRouter.post(
  "/:id/movements",
  authorize(UserRole.FARMER, UserRole.ADMIN),
  validateRequest({ body: createBatchMovementSchema }),
  recordBatchMovementController
);
