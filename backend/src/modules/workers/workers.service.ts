import { NotificationType, ShipmentStatus, WebhookProcessingStatus } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { logger } from "../../utils/logger";
import { reconcilePendingPayments, retryFailedWebhookEvents } from "../payments/reconciliation.service";
import { defaultRazorpayAdapter } from "../payments/razorpay.adapter";
import { defaultPayoutAdapter } from "../settlements/payout.adapter";
import { reconcilePendingPayouts } from "../settlements/payout-reconciliation.service";
import { metricsCollector } from "../monitoring/metrics.service";

export const SCHEDULED_JOB_NAMES = [
  "payment_reconciliation",
  "webhook_recovery",
  "settlement_status_monitor",
  "shipment_exception_monitor",
  "kyc_retention_check",
  "temp_artifact_cleanup",
] as const;

export type ScheduledJobName = (typeof SCHEDULED_JOB_NAMES)[number];

export interface JobDefinitionMeta {
  jobName: ScheduledJobName;
  description: string;
  defaultScheduleIST: string;
  intervalMinutes: number;
  enabledByDefault: boolean;
  mutatesFinancialState: boolean;
  policyNote?: string;
}

export const JOB_DEFINITIONS: Record<ScheduledJobName, JobDefinitionMeta> = {
  payment_reconciliation: {
    jobName: "payment_reconciliation",
    description: "Reconciles stuck PENDING/AUTHORIZED Razorpay test payments via SKIP LOCKED",
    defaultScheduleIST: `Every ${env.WORKER_RECON_INTERVAL_MINUTES}m (Asia/Kolkata)`,
    intervalMinutes: env.WORKER_RECON_INTERVAL_MINUTES,
    enabledByDefault: true,
    mutatesFinancialState: false,
    policyNote: "Skips cleanly if Razorpay test credentials are unconfigured.",
  },
  webhook_recovery: {
    jobName: "webhook_recovery",
    description: "Retries retryable FAILED PaymentWebhookEvents up to maxRetries",
    defaultScheduleIST: `Every ${env.WORKER_RECON_INTERVAL_MINUTES}m (Asia/Kolkata)`,
    intervalMinutes: env.WORKER_RECON_INTERVAL_MINUTES,
    enabledByDefault: true,
    mutatesFinancialState: false,
    policyNote: "Uses SKIP LOCKED and terminal-state monotonic guards.",
  },
  settlement_status_monitor: {
    jobName: "settlement_status_monitor",
    description: "Monitors PROCESSING/FAILED settlements; queries gateway only if PAYOUTS_ENABLED=true",
    defaultScheduleIST: `Every ${env.WORKER_MONITOR_INTERVAL_MINUTES}m (Asia/Kolkata)`,
    intervalMinutes: env.WORKER_MONITOR_INTERVAL_MINUTES,
    enabledByDefault: true,
    mutatesFinancialState: false,
    policyNote: "Read-only while PAYOUTS_ENABLED=false; never initiates auto-payouts.",
  },
  shipment_exception_monitor: {
    jobName: "shipment_exception_monitor",
    description: "Monitors active shipments past estimatedDeliveryAt & OPEN exception backlogs",
    defaultScheduleIST: `Every ${env.WORKER_MONITOR_INTERVAL_MINUTES}m (Asia/Kolkata)`,
    intervalMinutes: env.WORKER_MONITOR_INTERVAL_MINUTES,
    enabledByDefault: true,
    mutatesFinancialState: false,
  },
  kyc_retention_check: {
    jobName: "kyc_retention_check",
    description: "Audits expired KYC retentionUntil rows; deletion disabled unless policy flag enabled",
    defaultScheduleIST: `Every ${env.WORKER_HOUSEKEEPING_INTERVAL_MINUTES}m (Asia/Kolkata)`,
    intervalMinutes: env.WORKER_HOUSEKEEPING_INTERVAL_MINUTES,
    enabledByDefault: false,
    mutatesFinancialState: false,
    policyNote:
      "ENABLE_KYC_RETENTION_PURGE=false (awaiting DPDP & legal retention schedule approval); read-only count only.",
  },
  temp_artifact_cleanup: {
    jobName: "temp_artifact_cleanup",
    description: "Removes expired stale RefreshToken rows (>7 days past expiry); preserves financial/KYC logs",
    defaultScheduleIST: `Every ${env.WORKER_HOUSEKEEPING_INTERVAL_MINUTES}m (Asia/Kolkata)`,
    intervalMinutes: env.WORKER_HOUSEKEEPING_INTERVAL_MINUTES,
    enabledByDefault: true,
    mutatesFinancialState: false,
  },
};

export interface JobExecutionResult {
  jobName: ScheduledJobName;
  runId: string;
  status: "SUCCEEDED" | "SKIPPED_LOCKED" | "FAILED";
  attemptCount: number;
  durationMs: number;
  summary?: Record<string, unknown>;
  errorMessage?: string;
}

const ACTIVE_LEASE_WINDOW_MS = 10 * 60 * 1000;

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function executeJobCore(
  jobName: ScheduledJobName,
  actorId?: string
): Promise<Record<string, unknown>> {
  switch (jobName) {
    case "payment_reconciliation": {
      if (!defaultRazorpayAdapter.isConfigured()) {
        return {
          mode: "NOOP_UNCONFIGURED_GATEWAY",
          reason: "RAZORPAY test credentials not configured",
          scanned: 0,
        };
      }
      const res = await reconcilePendingPayments({ batchSize: 20, adminUserId: actorId ?? null });
      return {
        scanned: res.scanned,
        captured: res.captured,
        failed: res.failed,
        errors: res.errors,
      };
    }

    case "webhook_recovery": {
      if (!defaultRazorpayAdapter.isConfigured()) {
        const retryablePending = await prisma.paymentWebhookEvent.count({
          where: {
            processingStatus: WebhookProcessingStatus.FAILED,
            isRetryable: true,
            signatureVerified: true,
          },
        });
        return {
          mode: "NOOP_UNCONFIGURED_GATEWAY",
          retryableQueueCount: retryablePending,
        };
      }
      const res = await retryFailedWebhookEvents({
        batchSize: 20,
        maxRetries: 5,
        adminUserId: actorId ?? null,
      });
      return {
        scanned: res.scanned,
        recovered: res.recovered,
        stillFailed: res.stillFailed,
        permanentlyStopped: res.permanentlyStopped,
      };
    }

    case "settlement_status_monitor": {
      const [processingCount, failedCount] = await Promise.all([
        prisma.farmerSettlement.count({ where: { settlementStatus: "PROCESSING" } }),
        prisma.farmerSettlement.count({ where: { settlementStatus: "FAILED" } }),
      ]);

      if (!defaultPayoutAdapter.isPayoutEnabled()) {
        return {
          mode: "READ_ONLY_PAYOUTS_DISABLED",
          processingCount,
          failedCount,
        };
      }
      const res = await reconcilePendingPayouts({
        batchSize: 20,
        adminUserId: actorId ?? null,
      });
      return {
        mode: "RECONCILED",
        processingCount,
        failedCount,
        summary: res.summary,
      };
    }

    case "shipment_exception_monitor": {
      const now = new Date();
      const [delayedShipments, openExceptions] = await Promise.all([
        prisma.shipment.count({
          where: {
            estimatedDeliveryAt: { lt: now },
            status: {
              notIn: [
                ShipmentStatus.DELIVERED,
                ShipmentStatus.RETURNED,
                ShipmentStatus.CANCELLED,
              ],
            },
          },
        }),
        prisma.shipmentException.count({
          where: { status: { in: ["OPEN", "UNDER_REVIEW"] } },
        }),
      ]);
      return {
        delayedShipmentsCount: delayedShipments,
        openExceptionsCount: openExceptions,
        notificationTypeChecked: NotificationType.SHIPMENT_DELAYED,
      };
    }

    case "kyc_retention_check": {
      const now = new Date();
      const expiredDocs = await prisma.kycDocument.count({
        where: { retentionUntil: { lt: now } },
      });
      return {
        purgeEnabled: env.ENABLE_KYC_RETENTION_PURGE === "true",
        expiredRetentionCount: expiredDocs,
        deletedCount: 0,
        note: "Retention deletion disabled until owner DPDP compliance sign-off.",
      };
    }

    case "temp_artifact_cleanup": {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const deleted = await prisma.refreshToken.deleteMany({
        where: { expiresAt: { lt: sevenDaysAgo } },
      });
      return {
        deletedExpiredRefreshTokens: deleted.count,
      };
    }
  }
}

export async function runScheduledJobWithLock(
  jobName: ScheduledJobName,
  options: {
    triggeredBy?: "SCHEDULED" | "MANUAL_ADMIN";
    actorId?: string;
    handlerOverride?: () => Promise<Record<string, unknown>>;
    maxRetries?: number;
    retryBaseMs?: number;
  } = {}
): Promise<JobExecutionResult> {
  if (!SCHEDULED_JOB_NAMES.includes(jobName)) {
    throw new AppError(`Unknown scheduled job: ${jobName}`, 400, "INVALID_JOB_NAME");
  }

  const triggeredBy = options.triggeredBy ?? "SCHEDULED";
  const lockKey = `mc_worker_lock_${jobName}`;
  const startTime = Date.now();
  const maxRetries = Math.max(1, options.maxRetries ?? env.WORKER_MAX_RETRIES);
  const retryBaseMs = Math.max(10, options.retryBaseMs ?? env.WORKER_RETRY_BASE_MS);

  // Atomically verify & claim execution lease using PostgreSQL pg_try_advisory_xact_lock
  const leaseResult = await prisma.$transaction(async (tx) => {
    const lockRes = await tx.$queryRaw<Array<{ acquired: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtext(${lockKey})) AS acquired
    `;
    if (!lockRes[0]?.acquired) {
      return { acquired: false as const, runId: `skipped-${Date.now()}` };
    }

    const leaseCutoff = new Date(Date.now() - ACTIVE_LEASE_WINDOW_MS);
    const activeRun = await tx.scheduledJobRun.findFirst({
      where: {
        jobName,
        status: "STARTED",
        startedAt: { gte: leaseCutoff },
      },
      select: { id: true },
    });

    if (activeRun) {
      const skipped = await tx.scheduledJobRun.create({
        data: {
          jobName,
          lockKey,
          status: "SKIPPED_LOCKED",
          triggeredBy,
          actorId: options.actorId ?? null,
          durationMs: 0,
          summary: { activeRunId: activeRun.id },
          completedAt: new Date(),
        },
      });
      return { acquired: false as const, runId: skipped.id };
    }

    // Reclaim any expired STARTED leases (crashed/restarted worker) cleanly as FAILED
    await tx.scheduledJobRun.updateMany({
      where: {
        jobName,
        status: "STARTED",
        startedAt: { lt: leaseCutoff },
      },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage: "Execution lease expired before completion (worker crash recovery)",
      },
    });

    const created = await tx.scheduledJobRun.create({
      data: {
        jobName,
        lockKey,
        status: "STARTED",
        triggeredBy,
        actorId: options.actorId ?? null,
      },
    });
    return { acquired: true as const, runId: created.id };
  });

  if (!leaseResult.acquired) {
    logger.info(`Worker job skipped due to active distributed lock`, {
      jobName,
      actorId: options.actorId,
    });
    return {
      jobName,
      runId: leaseResult.runId,
      status: "SKIPPED_LOCKED",
      attemptCount: 0,
      durationMs: Date.now() - startTime,
    };
  }

  let attemptCount = 0;
  let lastErrorMessage = "";

  while (attemptCount < maxRetries) {
    attemptCount += 1;
    try {
      const summary = options.handlerOverride
        ? await options.handlerOverride()
        : await executeJobCore(jobName, options.actorId);
      const durationMs = Date.now() - startTime;

      await prisma.scheduledJobRun.update({
        where: { id: leaseResult.runId },
        data: {
          status: "SUCCEEDED",
          attemptCount,
          durationMs,
          summary: summary as object,
          completedAt: new Date(),
        },
      });

      if (options.actorId) {
        await prisma.auditLog.create({
          data: {
            actorId: options.actorId,
            action: "ADMIN_WORKER_JOB_EXECUTED",
            resource: "ScheduledJobRun",
            resourceId: leaseResult.runId,
            metadata: { jobName, status: "SUCCEEDED", attemptCount, durationMs },
          },
        });
      }

      logger.info(`Worker job '${jobName}' succeeded`, {
        jobName,
        durationMs,
        meta: { attemptCount, triggeredBy },
      });

      return {
        jobName,
        runId: leaseResult.runId,
        status: "SUCCEEDED",
        attemptCount,
        durationMs,
        summary,
      };
    } catch (err) {
      lastErrorMessage = err instanceof Error ? err.message : "Worker execution failed";
      if (attemptCount < maxRetries) {
        const backoff = retryBaseMs * Math.pow(2, attemptCount - 1);
        logger.warn(`Worker job '${jobName}' attempt ${attemptCount} failed; retrying`, {
          jobName,
          errorCode: err instanceof AppError ? err.code : "WORKER_RETRY",
          meta: { backoffMs: backoff, error: lastErrorMessage },
        });
        await sleep(backoff);
      }
    }
  }

  const durationMs = Date.now() - startTime;
  metricsCollector.incrementDbError();

  await prisma.scheduledJobRun.update({
    where: { id: leaseResult.runId },
    data: {
      status: "FAILED",
      attemptCount,
      durationMs,
      errorMessage: lastErrorMessage.slice(0, 500),
      completedAt: new Date(),
    },
  });

  logger.error(`Worker job '${jobName}' failed after ${attemptCount} attempt(s)`, {
    jobName,
    durationMs,
    errorCode: "WORKER_JOB_FAILED",
    meta: { error: lastErrorMessage },
  });

  return {
    jobName,
    runId: leaseResult.runId,
    status: "FAILED",
    attemptCount,
    durationMs,
    errorMessage: lastErrorMessage,
  };
}

export async function getWorkersOverview() {
  const jobs = await Promise.all(
    SCHEDULED_JOB_NAMES.map(async (jobName) => {
      const [lastSuccess, lastFailure, recentRuns] = await Promise.all([
        prisma.scheduledJobRun.findFirst({
          where: { jobName, status: "SUCCEEDED" },
          orderBy: { completedAt: "desc" },
        }),
        prisma.scheduledJobRun.findFirst({
          where: { jobName, status: "FAILED" },
          orderBy: { completedAt: "desc" },
        }),
        prisma.scheduledJobRun.findMany({
          where: { jobName },
          orderBy: { startedAt: "desc" },
          take: 5,
        }),
      ]);

      return {
        ...JOB_DEFINITIONS[jobName],
        lastSuccessAt: lastSuccess?.completedAt ?? null,
        lastFailureAt: lastFailure?.completedAt ?? null,
        lastFailureMessage: lastFailure?.errorMessage ?? null,
        recentRuns: recentRuns.map((r) => ({
          id: r.id,
          status: r.status,
          triggeredBy: r.triggeredBy,
          attemptCount: r.attemptCount,
          durationMs: r.durationMs,
          startedAt: r.startedAt,
          completedAt: r.completedAt,
        })),
      };
    })
  );

  return {
    workersEnabled: env.WORKERS_ENABLED === "true",
    timezone: env.DEFAULT_TIMEZONE,
    kycRetentionPurgeEnabled: env.ENABLE_KYC_RETENTION_PURGE === "true",
    jobs,
  };
}
