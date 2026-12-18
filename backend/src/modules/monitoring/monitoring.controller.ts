import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { sendSuccess } from "../../utils/apiResponse";
import { AppError } from "../../utils/appError";
import { evaluateAndDispatchAlerts } from "./alerts.service";
import { getLivenessStatus, getReadinessStatus } from "./health.service";
import { metricsCollector } from "./metrics.service";
import {
  getWorkersOverview,
  runScheduledJobWithLock,
  SCHEDULED_JOB_NAMES,
  type ScheduledJobName,
} from "../workers/workers.service";

export const triggerWorkerJobParamsSchema = z.object({
  jobName: z.enum(SCHEDULED_JOB_NAMES),
});

export async function healthLiveController(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await getLivenessStatus();
    return res.status(200).json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

export async function healthReadyController(_req: Request, res: Response, next: NextFunction) {
  try {
    const readiness = await getReadinessStatus();
    const { httpStatus, ...payload } = readiness;
    return res.status(httpStatus).json({
      success: httpStatus === 200,
      ...payload,
    });
  } catch (err) {
    return next(err);
  }
}

export async function adminOpsHealthController(_req: Request, res: Response, next: NextFunction) {
  try {
    const [readiness, workers] = await Promise.all([
      getReadinessStatus(),
      getWorkersOverview(),
    ]);
    return sendSuccess(
      res,
      {
        readiness,
        workers,
        metrics: metricsCollector.snapshot(),
      },
      "Operational telemetry and worker health fetched",
      200
    );
  } catch (err) {
    return next(err);
  }
}

export async function adminEvaluateAlertsController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const report = await evaluateAndDispatchAlerts();
    return sendSuccess(res, report, "Operational alert evaluation completed", 200);
  } catch (err) {
    return next(err);
  }
}

export async function adminListWorkersController(_req: Request, res: Response, next: NextFunction) {
  try {
    const overview = await getWorkersOverview();
    return sendSuccess(res, overview, "Scheduled workers status fetched", 200);
  } catch (err) {
    return next(err);
  }
}

export async function adminTriggerWorkerController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
    const jobName = req.params.jobName as ScheduledJobName;
    const execution = await runScheduledJobWithLock(jobName, {
      triggeredBy: "MANUAL_ADMIN",
      actorId: req.user.id,
    });
    return sendSuccess(res, { execution }, `Worker job '${jobName}' execution finished`, 200);
  } catch (err) {
    return next(err);
  }
}
