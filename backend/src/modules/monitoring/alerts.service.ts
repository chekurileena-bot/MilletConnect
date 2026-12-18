import {
  PaymentStatus,
  RefundStatus,
  SettlementStatus,
  WebhookProcessingStatus,
} from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { logger } from "../../utils/logger";
import { metricsCollector } from "./metrics.service";

export type AlertSeverity = "INFO" | "WARNING" | "CRITICAL";

export interface MonitoringAlert {
  code: string;
  severity: AlertSeverity;
  category:
    | "API_LATENCY"
    | "API_ERROR_RATE"
    | "AUTH_ABUSE"
    | "DATABASE"
    | "STORAGE"
    | "MALWARE"
    | "WEBHOOKS"
    | "PAYMENTS"
    | "REFUNDS"
    | "SETTLEMENTS"
    | "WORKERS";
  message: string;
  observedValue: number;
  thresholdValue: number;
  evaluatedAt: string;
}

export interface AlertNotifier {
  readonly providerName: string;
  readonly isExternalConfigured: boolean;
  notify(alerts: MonitoringAlert[]): Promise<{ deliveredCount: number; externalDelivered: boolean }>;
}

export class LocalConsoleAlertNotifier implements AlertNotifier {
  public readonly providerName = "LOCAL_LOG_ONLY";
  public readonly isExternalConfigured = false;

  async notify(alerts: MonitoringAlert[]) {
    for (const alert of alerts) {
      const level = alert.severity === "CRITICAL" ? "error" : "warn";
      logger[level](`[ALERT:${alert.severity}] ${alert.code}: ${alert.message}`, {
        errorCode: alert.code,
        meta: {
          category: alert.category,
          observedValue: alert.observedValue,
          thresholdValue: alert.thresholdValue,
        },
      });
    }
    return { deliveredCount: alerts.length, externalDelivered: false };
  }
}

export class WebhookAlertNotifier implements AlertNotifier {
  public readonly providerName = "HTTPS_WEBHOOK";
  public readonly isExternalConfigured: boolean;
  private readonly webhookUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(webhookUrl?: string, fetchImpl: typeof fetch = fetch) {
    this.webhookUrl = (webhookUrl ?? env.ALERT_WEBHOOK_URL ?? "").trim();
    this.isExternalConfigured = this.webhookUrl.startsWith("https://");
    this.fetchImpl = fetchImpl;
  }

  async notify(alerts: MonitoringAlert[]) {
    if (alerts.length === 0 || !this.isExternalConfigured) {
      return { deliveredCount: 0, externalDelivered: false };
    }
    const res = await this.fetchImpl(this.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service: "milletconnect-backend",
        environment: env.APP_ENV,
        currency: env.DEFAULT_CURRENCY,
        timezone: env.DEFAULT_TIMEZONE,
        alerts,
      }),
    });
    if (!res.ok) {
      throw new Error(`Alert webhook delivery failed (${res.status})`);
    }
    return { deliveredCount: alerts.length, externalDelivered: true };
  }
}

export function createAlertNotifierFromEnv(): AlertNotifier {
  if (env.ALERT_PROVIDER === "webhook" && env.ALERT_WEBHOOK_URL.startsWith("https://")) {
    return new WebhookAlertNotifier();
  }
  return new LocalConsoleAlertNotifier();
}

export interface AlertThresholds {
  errorRatePercent: number;
  avgLatencyMs: number;
  auth429Threshold: number;
  failedWebhookThreshold: number;
  failedSettlementThreshold: number;
  workerMissMinutes: number;
}

export function getConfiguredThresholds(): AlertThresholds {
  return {
    errorRatePercent: env.ALERT_ERROR_RATE_PERCENT,
    avgLatencyMs: env.ALERT_AVG_LATENCY_MS,
    auth429Threshold: env.ALERT_AUTH_429_THRESHOLD,
    failedWebhookThreshold: env.ALERT_FAILED_WEBHOOK_THRESHOLD,
    failedSettlementThreshold: env.ALERT_FAILED_SETTLEMENT_THRESHOLD,
    workerMissMinutes: env.ALERT_WORKER_MISS_MINUTES,
  };
}

export interface BacklogSnapshot {
  failedWebhooks: number;
  reviewPayments: number;
  failedRefunds: number;
  failedSettlements: number;
  failedWorkerRunsRecent: number;
}

export function evaluateThresholdsFromSnapshots(
  metrics: ReturnType<typeof metricsCollector.snapshot>,
  backlog: BacklogSnapshot,
  thresholds: AlertThresholds = getConfiguredThresholds()
): MonitoringAlert[] {
  const now = new Date().toISOString();
  const alerts: MonitoringAlert[] = [];

  if (
    metrics.http.totalRequests >= 10 &&
    metrics.http.error5xxRatePercent >= thresholds.errorRatePercent
  ) {
    alerts.push({
      code: "HIGH_HTTP_5XX_RATE",
      severity: "CRITICAL",
      category: "API_ERROR_RATE",
      message: `HTTP 5xx rate ${metrics.http.error5xxRatePercent}% reached threshold ${thresholds.errorRatePercent}%`,
      observedValue: metrics.http.error5xxRatePercent,
      thresholdValue: thresholds.errorRatePercent,
      evaluatedAt: now,
    });
  }

  if (metrics.http.avgLatencyMs >= thresholds.avgLatencyMs) {
    alerts.push({
      code: "HIGH_API_LATENCY",
      severity: "WARNING",
      category: "API_LATENCY",
      message: `Average API latency ${metrics.http.avgLatencyMs}ms exceeded ${thresholds.avgLatencyMs}ms`,
      observedValue: metrics.http.avgLatencyMs,
      thresholdValue: thresholds.avgLatencyMs,
      evaluatedAt: now,
    });
  }

  if (metrics.http.rateLimit429Count >= thresholds.auth429Threshold) {
    alerts.push({
      code: "RATE_LIMIT_SPIKE",
      severity: "WARNING",
      category: "AUTH_ABUSE",
      message: `HTTP 429 rate-limit hits (${metrics.http.rateLimit429Count}) exceeded ${thresholds.auth429Threshold}`,
      observedValue: metrics.http.rateLimit429Count,
      thresholdValue: thresholds.auth429Threshold,
      evaluatedAt: now,
    });
  }

  if (metrics.subsystems.dbErrors > 0) {
    alerts.push({
      code: "DATABASE_QUERY_ERRORS",
      severity: "CRITICAL",
      category: "DATABASE",
      message: `Observed ${metrics.subsystems.dbErrors} database error(s) in current runtime window`,
      observedValue: metrics.subsystems.dbErrors,
      thresholdValue: 1,
      evaluatedAt: now,
    });
  }

  if (metrics.subsystems.storageErrors > 0) {
    alerts.push({
      code: "STORAGE_OPERATION_ERRORS",
      severity: "CRITICAL",
      category: "STORAGE",
      message: `Observed ${metrics.subsystems.storageErrors} storage error(s)`,
      observedValue: metrics.subsystems.storageErrors,
      thresholdValue: 1,
      evaluatedAt: now,
    });
  }

  if (metrics.subsystems.malwareScanBlocks >= 3) {
    alerts.push({
      code: "MALWARE_BLOCK_SPIKE",
      severity: "WARNING",
      category: "MALWARE",
      message: `Detected ${metrics.subsystems.malwareScanBlocks} blocked document upload security scans`,
      observedValue: metrics.subsystems.malwareScanBlocks,
      thresholdValue: 3,
      evaluatedAt: now,
    });
  }

  if (backlog.failedWebhooks >= thresholds.failedWebhookThreshold) {
    alerts.push({
      code: "WEBHOOK_FAILURE_BACKLOG",
      severity: "CRITICAL",
      category: "WEBHOOKS",
      message: `${backlog.failedWebhooks} failed webhook event(s) require inspection/retry`,
      observedValue: backlog.failedWebhooks,
      thresholdValue: thresholds.failedWebhookThreshold,
      evaluatedAt: now,
    });
  }

  if (backlog.reviewPayments > 0) {
    alerts.push({
      code: "PAYMENT_RECONCILIATION_REVIEW_NEEDED",
      severity: "WARNING",
      category: "PAYMENTS",
      message: `${backlog.reviewPayments} payment(s) flagged NEEDS_REVIEW / RECONCILIATION_ERROR`,
      observedValue: backlog.reviewPayments,
      thresholdValue: 1,
      evaluatedAt: now,
    });
  }

  if (backlog.failedRefunds > 0) {
    alerts.push({
      code: "REFUND_FAILURE_EXCEPTIONS",
      severity: "CRITICAL",
      category: "REFUNDS",
      message: `${backlog.failedRefunds} refund request(s) in FAILED state`,
      observedValue: backlog.failedRefunds,
      thresholdValue: 1,
      evaluatedAt: now,
    });
  }

  if (backlog.failedSettlements >= thresholds.failedSettlementThreshold) {
    alerts.push({
      code: "SETTLEMENT_FAILURE_EXCEPTIONS",
      severity: "CRITICAL",
      category: "SETTLEMENTS",
      message: `${backlog.failedSettlements} settlement payout(s) in FAILED state`,
      observedValue: backlog.failedSettlements,
      thresholdValue: thresholds.failedSettlementThreshold,
      evaluatedAt: now,
    });
  }

  if (backlog.failedWorkerRunsRecent > 0) {
    alerts.push({
      code: "SCHEDULED_WORKER_FAILURES",
      severity: "CRITICAL",
      category: "WORKERS",
      message: `${backlog.failedWorkerRunsRecent} scheduled worker execution failure(s) in last 24h`,
      observedValue: backlog.failedWorkerRunsRecent,
      thresholdValue: 1,
      evaluatedAt: now,
    });
  }

  return alerts;
}

export async function evaluateAndDispatchAlerts(notifier: AlertNotifier = createAlertNotifierFromEnv()) {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [failedWebhooks, reviewPayments, failedRefunds, failedSettlements, failedWorkerRunsRecent] =
    await Promise.all([
      prisma.paymentWebhookEvent.count({
        where: { processingStatus: WebhookProcessingStatus.FAILED },
      }),
      prisma.payment.count({
        where: {
          OR: [
            { paymentStatus: PaymentStatus.FAILED },
            { lastReconciliationResult: { in: ["NEEDS_REVIEW", "RECONCILIATION_ERROR"] } },
          ],
        },
      }),
      prisma.refund.count({ where: { refundStatus: RefundStatus.FAILED } }),
      prisma.farmerSettlement.count({ where: { settlementStatus: SettlementStatus.FAILED } }),
      prisma.scheduledJobRun.count({
        where: { status: "FAILED", startedAt: { gte: dayAgo } },
      }),
    ]);

  const metrics = metricsCollector.snapshot();
  const backlog: BacklogSnapshot = {
    failedWebhooks,
    reviewPayments,
    failedRefunds,
    failedSettlements,
    failedWorkerRunsRecent,
  };
  const thresholds = getConfiguredThresholds();
  const alerts = evaluateThresholdsFromSnapshots(metrics, backlog, thresholds);
  const delivery = await notifier.notify(alerts);

  return {
    provider: notifier.providerName,
    externalDeliveryConfigured: notifier.isExternalConfigured,
    externalDelivered: delivery.externalDelivered,
    alertCount: alerts.length,
    thresholds,
    backlog,
    alerts,
  };
}
