import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { logger } from "./utils/logger";
import { evaluateAndDispatchAlerts } from "./modules/monitoring/alerts.service";
import {
  JOB_DEFINITIONS,
  runScheduledJobWithLock,
  type ScheduledJobName,
} from "./modules/workers/workers.service";

let shuttingDown = false;
let inFlightCount = 0;
const timers: NodeJS.Timeout[] = [];

async function invokeSafely(jobName: ScheduledJobName) {
  if (shuttingDown) return;
  inFlightCount += 1;
  try {
    await runScheduledJobWithLock(jobName, { triggeredBy: "SCHEDULED" });
    if (jobName === "payment_reconciliation" || jobName === "settlement_status_monitor") {
      await evaluateAndDispatchAlerts();
    }
  } catch (err) {
    logger.error(`Scheduled worker loop error on '${jobName}'`, {
      jobName,
      errorCode: "WORKER_LOOP_ERROR",
      meta: { error: err instanceof Error ? err.message : String(err) },
    });
  } finally {
    inFlightCount -= 1;
  }
}

export async function drainWorkerAndExit(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received on MilletConnect worker runner. Stopping new schedules and draining...`);
  for (const t of timers) {
    clearInterval(t);
  }

  const deadline = Date.now() + 15000;
  while (inFlightCount > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 200));
  }

  await prisma.$disconnect();
  logger.info("MilletConnect worker runner exited cleanly.");
  process.exit(0);
}

async function startWorkerScheduler() {
  if (env.WORKERS_ENABLED !== "true") {
    logger.warn(
      "WORKERS_ENABLED is not 'true'. Worker process started in standby mode; set WORKERS_ENABLED=true to activate schedules."
    );
  } else {
    logger.info("MilletConnect scheduled worker runner started", {
      meta: {
        timezone: env.DEFAULT_TIMEZONE,
        razorpayMode: env.RAZORPAY_MODE,
        payoutsEnabled: env.PAYOUTS_ENABLED,
        kycRetentionPurgeEnabled: env.ENABLE_KYC_RETENTION_PURGE,
      },
    });

    const jobNames: ScheduledJobName[] = [
      "payment_reconciliation",
      "webhook_recovery",
      "settlement_status_monitor",
      "shipment_exception_monitor",
      "kyc_retention_check",
      "temp_artifact_cleanup",
    ];

    for (const jobName of jobNames) {
      const def = JOB_DEFINITIONS[jobName];
      const intervalMs = def.intervalMinutes * 60 * 1000;
      const timer = setInterval(() => {
        void invokeSafely(jobName);
      }, intervalMs);
      timers.push(timer);
    }

    // Trigger initial startup pass safely without blocking event loop
    void Promise.all([
      invokeSafely("payment_reconciliation"),
      invokeSafely("shipment_exception_monitor"),
    ]);
  }
}

process.on("SIGINT", () => void drainWorkerAndExit("SIGINT"));
process.on("SIGTERM", () => void drainWorkerAndExit("SIGTERM"));

void startWorkerScheduler();
