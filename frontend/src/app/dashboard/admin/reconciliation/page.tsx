"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  Webhook,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getAdminNav } from "@/lib/role-nav";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

interface ReconciliationPaymentRow {
  id: string;
  paymentNumber: string;
  orderNumber: string;
  orderStatus: string;
  buyerOrganizationName: string;
  expectedAmountPaise: string;
  capturedAmountPaise: string;
  currency: string;
  paymentStatus: string;
  lastReconciledAt: string | null;
  lastReconciliationResult: string | null;
  reconciliationAttempts: number;
  lastReconciliationError: string | null;
  attemptCount: number;
  webhookEventCount: number;
}

interface WebhookEventRow {
  id: string;
  gatewayProvider: string;
  gatewayEventId: string;
  eventType: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  signatureVerified: boolean;
  processingStatus: string;
  isRetryable: boolean;
  retryCount: number;
  lastError: string | null;
  paymentNumber: string | null;
  orderNumber: string | null;
  receivedAt: string;
  processedAt: string | null;
}

interface ReconciliationOverviewData {
  metrics: {
    pendingCount: number;
    authorizedCount: number;
    capturedCount: number;
    failedRetryableWebhooks: number;
    failedPermanentWebhooks: number;
  };
  payments: ReconciliationPaymentRow[];
  webhookEvents: WebhookEventRow[];
}

export default function AdminReconciliationPage() {
  return (
    <RoleGuard allowedRole="ADMIN">
      <AdminReconciliationContent />
    </RoleGuard>
  );
}

function AdminReconciliationContent() {
  const [data, setData] = useState<ReconciliationOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"reconcile" | "retry" | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    tone: "green" | "red";
    message: string;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ReconciliationOverviewData>(
        "/payments/reconciliation/overview"
      );
      setData(res.data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load payment reconciliation console."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function handleRunReconciliation() {
    setBusyAction("reconcile");
    setActionBanner(null);
    try {
      const res = await apiFetch<{
        scanned: number;
        captured: number;
        authorized: number;
        stillPending: number;
        errors: number;
      }>("/payments/reconciliation/run", {
        method: "POST",
        body: JSON.stringify({ batchSize: 20 }),
      });
      const s = res.data;
      setActionBanner({
        tone: "green",
        message: `Reconciled ${s.scanned} payment(s): ${s.captured} captured, ${s.authorized} authorized, ${s.stillPending} still pending, ${s.errors} errors.`,
      });
      await loadOverview();
    } catch (err) {
      setActionBanner({
        tone: "red",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Failed to run payment reconciliation batch.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetryWebhooks() {
    setBusyAction("retry");
    setActionBanner(null);
    try {
      const res = await apiFetch<{
        scanned: number;
        recovered: number;
        stillFailed: number;
        permanentlyStopped: number;
      }>("/payments/reconciliation/webhooks/retry", {
        method: "POST",
        body: JSON.stringify({ batchSize: 20, maxRetries: 5 }),
      });
      const s = res.data;
      setActionBanner({
        tone: "green",
        message: `Retried ${s.scanned} webhook(s): ${s.recovered} recovered, ${s.stillFailed} failed, ${s.permanentlyStopped} hit retry limit.`,
      });
      await loadOverview();
    } catch (err) {
      setActionBanner({
        tone: "red",
        message:
          err instanceof ApiClientError
            ? err.message
            : "Failed to retry webhook events.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <DashboardShell
      title="Payment Reconciliation & Webhook Recovery"
      subtitle="Audit Razorpay test captures, pending payment verifications, and retryable webhook deliveries"
      navItems={getAdminNav("/dashboard/admin/reconciliation")}
      verificationStatus="VERIFIED"
    >
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-millet-muted">
              Only sanitized statuses, non-sensitive gateway references, and bounded retry metrics
              are displayed. Secrets and raw payloads are never exposed.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                isLoading={busyAction === "reconcile"}
                disabled={busyAction !== null}
                onClick={handleRunReconciliation}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Run Reconciliation Batch
              </Button>
              <Button
                size="sm"
                variant="secondary"
                isLoading={busyAction === "retry"}
                disabled={busyAction !== null}
                onClick={handleRetryWebhooks}
              >
                <Webhook className="h-3.5 w-3.5" aria-hidden="true" />
                Retry Failed Webhooks
              </Button>
            </div>
          </div>

          {actionBanner && (
            <div
              role={actionBanner.tone === "red" ? "alert" : "status"}
              className={`flex items-start gap-2 rounded-xl border p-3.5 text-sm ${
                actionBanner.tone === "green"
                  ? "border-millet-green/30 bg-millet-sage-soft text-millet-green-dark"
                  : "border-red-200 bg-red-50 text-red-700"
              }`}
            >
              {actionBanner.tone === "green" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{actionBanner.message}</span>
            </div>
          )}

          {loading && <LoadingState message="Loading reconciliation metrics & webhook log..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadOverview} />}

          {!loading && !error && data && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Pending Payments"
                  value={data.metrics.pendingCount}
                  hint="Awaiting capture confirmation"
                  icon={Clock}
                />
                <StatCard
                  label="Authorized (Uncaptured)"
                  value={data.metrics.authorizedCount}
                  hint="Needs capture verification"
                  icon={RefreshCw}
                  accent
                />
                <StatCard
                  label="Captured Payments"
                  value={data.metrics.capturedCount}
                  hint="Authoritatively reconciled"
                  icon={CheckCircle2}
                />
                <StatCard
                  label="Retryable Webhooks"
                  value={data.metrics.failedRetryableWebhooks}
                  hint={`${data.metrics.failedPermanentWebhooks} permanently failed`}
                  icon={ShieldAlert}
                />
              </div>

              <Card>
                <CardHeader
                  title="Payments Reconciliation Queue & Recent Checks"
                  description="Latest reconciliation timestamps, attempts, and sanitized error summaries"
                />
                <CardContent>
                  {data.payments.length === 0 ? (
                    <EmptyState
                      icon={<RefreshCw className="h-6 w-6" aria-hidden="true" />}
                      title="No payments in reconciliation queue"
                      description="Pending, authorized, failed, and reconciled payments appear here automatically."
                    />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-millet-border bg-millet-cream text-[11px] uppercase text-millet-muted">
                          <tr>
                            <th className="px-3 py-2.5">Payment Ref</th>
                            <th className="px-3 py-2.5">Order Ref</th>
                            <th className="px-3 py-2.5">Amount</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="px-3 py-2.5">Last Result</th>
                            <th className="px-3 py-2.5">Last Attempted</th>
                            <th className="px-3 py-2.5">Retries</th>
                            <th className="px-3 py-2.5">Safe Error Summary</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-millet-border">
                          {data.payments.map((p) => (
                            <tr key={p.id}>
                              <td className="px-3 py-2.5 font-mono font-semibold text-millet-green">
                                {p.paymentNumber}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-millet-ink">
                                {p.orderNumber}
                              </td>
                              <td className="px-3 py-2.5 font-semibold tabular-nums">
                                {formatINR(Number(p.expectedAmountPaise) / 100)}
                              </td>
                              <td className="px-3 py-2.5">
                                <Badge
                                  tone={
                                    p.paymentStatus === "CAPTURED"
                                      ? "green"
                                      : p.paymentStatus === "FAILED"
                                        ? "red"
                                        : "amber"
                                  }
                                >
                                  {p.paymentStatus}
                                </Badge>
                              </td>
                              <td className="px-3 py-2.5 text-millet-ink">
                                {p.lastReconciliationResult || "—"}
                              </td>
                              <td className="px-3 py-2.5 text-millet-muted">
                                {p.lastReconciledAt ? formatISTDate(p.lastReconciledAt) : "Never"}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">{p.reconciliationAttempts}</td>
                              <td className="max-w-xs truncate px-3 py-2.5 text-red-700">
                                {p.lastReconciliationError || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader
                  title="Recent Razorpay Webhook Events"
                  description="Signature verification status, deduplicated event tracking, and retry history"
                />
                <CardContent>
                  {data.webhookEvents.length === 0 ? (
                    <EmptyState
                      icon={<Webhook className="h-6 w-6" aria-hidden="true" />}
                      title="No webhook deliveries logged yet"
                      description="Verified Razorpay webhook events arrive at POST /api/v1/webhooks/razorpay."
                    />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-millet-border bg-millet-cream text-[11px] uppercase text-millet-muted">
                          <tr>
                            <th className="px-3 py-2.5">Event Type</th>
                            <th className="px-3 py-2.5">Gateway Event ID</th>
                            <th className="px-3 py-2.5">Linked Payment / Order</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="px-3 py-2.5">Retries</th>
                            <th className="px-3 py-2.5">Received</th>
                            <th className="px-3 py-2.5">Last Error</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-millet-border">
                          {data.webhookEvents.map((ev) => (
                            <tr key={ev.id}>
                              <td className="px-3 py-2.5 font-mono font-semibold text-millet-ink">
                                {ev.eventType}
                              </td>
                              <td className="max-w-[180px] truncate px-3 py-2.5 font-mono text-millet-muted">
                                {ev.gatewayEventId}
                              </td>
                              <td className="px-3 py-2.5">
                                {ev.paymentNumber ? (
                                  <span className="font-mono text-millet-green">
                                    {ev.paymentNumber} ({ev.orderNumber})
                                  </span>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                <Badge
                                  tone={
                                    ev.processingStatus === "PROCESSED"
                                      ? "green"
                                      : ev.processingStatus === "FAILED"
                                        ? "red"
                                        : "neutral"
                                  }
                                >
                                  {ev.processingStatus}
                                </Badge>
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">{ev.retryCount}</td>
                              <td className="px-3 py-2.5 text-millet-muted">
                                {formatISTDate(ev.receivedAt)}
                              </td>
                              <td className="max-w-xs truncate px-3 py-2.5 text-red-700">
                                {ev.lastError || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </DashboardShell>
  );
}
