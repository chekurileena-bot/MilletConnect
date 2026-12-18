import { Router } from "express";
import { validateRequest } from "../../middleware/validate.middleware";
import {
  adminEvaluateAlertsController,
  adminListWorkersController,
  adminOpsHealthController,
  adminTriggerWorkerController,
  triggerWorkerJobParamsSchema,
} from "./monitoring.controller";

// Mounted inside adminRouter (already protected by authenticate + authorize(UserRole.ADMIN))
export const adminOpsRouter = Router();

adminOpsRouter.get("/health", adminOpsHealthController);
adminOpsRouter.post("/alerts/evaluate", adminEvaluateAlertsController);
adminOpsRouter.get("/workers", adminListWorkersController);
adminOpsRouter.post(
  "/workers/:jobName/run",
  validateRequest({ params: triggerWorkerJobParamsSchema }),
  adminTriggerWorkerController
);
