"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getAdminNav } from "@/lib/role-nav";
import type { RefundRecordItem, RefundStatus } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import {
  RefundStatusBadge,
  RefundStatusTimeline,
} from "@/components/payments/RefundStatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function AdminRefundsPage() {
  return (
    <RoleGuard allowedRole="ADMIN">
      <AdminRefundsContent />
    </RoleGuard>
  );
}

function AdminRefundsContent() {
  const [refunds, setRefunds] = useState<RefundRecordItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<RefundRecordItem | null>(null);
  const [selectedBalances, setSelectedBalances] = useState<{
    capturedAmountPaise: string;
    processedPaise: string;
    pendingCommitmentPaise: string;
    remainingRefundablePaise: string;
  } | null>(null);

  const [statusFilter, setStatusFilter] = useState<"" | RefundStatus>("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "green" | "red"; message: string } | null>(null);

  // Admin decision inputs
  const [adminNotes, setAdminNotes] = useState("");
  const [buyerMsg, setBuyerMsg] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [confirmExecute, setConfirmExecute] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "15" });
      if (statusFilter) qs.set("status", statusFilter);
      const res = await apiFetch<{
        refunds: RefundRecordItem[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/admin/refunds?${qs.toString()}`);
      setRefunds(res.data.refunds);
      setTotalPages(res.data.pagination.totalPages);
      if (!selectedId && res.data.refunds.length > 0) {
        setSelectedId(res.data.refunds[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load admin refunds.");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const res = await apiFetch<{
        refund: RefundRecordItem;
        balances: {
          capturedAmountPaise: string;
          processedPaise: string;
          pendingCommitmentPaise: string;
          remainingRefundablePaise: string;
        };
      }>(`/admin/refunds/${id}`);
      setSelectedDetail(res.data.refund);
      setSelectedBalances(res.data.balances);
      setConfirmExecute(false);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Failed to load refund detail.",
      });
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  async function handleApprove() {
    if (!selectedDetail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/admin/refunds/${selectedDetail.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          ...(adminNotes.trim() ? { internalAdminNotes: adminNotes.trim() } : {}),
          ...(buyerMsg.trim() ? { buyerMessage: buyerMsg.trim() } : {}),
        }),
      });
      setBanner({
        tone: "green",
        message: `Refund ${selectedDetail.refundNumber} approved. Confirm execution to submit to Razorpay.`,
      });
      await Promise.all([loadList(), loadDetail(selectedDetail.id)]);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Approval failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedDetail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/admin/refunds/${selectedDetail.id}/reject`, {
        method: "POST",
        body: JSON.stringify({
          rejectedReason: rejectReason,
          ...(adminNotes.trim() ? { internalAdminNotes: adminNotes.trim() } : {}),
        }),
      });
      setRejectReason("");
      setBanner({
        tone: "green",
        message: `Refund ${selectedDetail.refundNumber} rejected.`,
      });
      await Promise.all([loadList(), loadDetail(selectedDetail.id)]);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Rejection failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleExecute() {
    if (!selectedDetail || !confirmExecute) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ gatewayUncertain: boolean; refund: RefundRecordItem }>(
        `/admin/refunds/${selectedDetail.id}/execute`,
        {
          method: "POST",
          body: JSON.stringify({
            confirmExecution: true,
            ...(adminNotes.trim() ? { internalAdminNotes: adminNotes.trim() } : {}),
          }),
        }
      );
      setBanner({
        tone: "green",
        message: res.data.gatewayUncertain
          ? "Gateway refund timed out; kept in PROCESSING for reconciliation."
          : `Refund ${selectedDetail.refundNumber} submitted (${res.data.refund.refundStatus}).`,
      });
      await Promise.all([loadList(), loadDetail(selectedDetail.id)]);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Gateway execution failed.",
      });
      await Promise.all([loadList(), loadDetail(selectedDetail.id)]);
    } finally {
      setBusy(false);
    }
  }

  async function handleReconcileOne() {
    if (!selectedDetail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/admin/refunds/${selectedDetail.id}/reconcile`, { method: "POST" });
      setBanner({
        tone: "green",
        message: `Reconciliation check completed for ${selectedDetail.refundNumber}.`,
      });
      await Promise.all([loadList(), loadDetail(selectedDetail.id)]);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Reconciliation failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleReconcileBatch() {
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch<{
        summary: { scanned: number; processed: number; failed: number; stillProcessing: number };
      }>("/admin/refunds/reconcile", {
        method: "POST",
        body: JSON.stringify({ batchSize: 20 }),
      });
      const s = res.data.summary;
      setBanner({
        tone: "green",
        message: `Reconciled ${s.scanned} refund(s): ${s.processed} processed, ${s.failed} failed, ${s.stillProcessing} still processing.`,
      });
      await loadList();
      if (selectedId) await loadDetail(selectedId);
    } catch (err) {
      setBanner({
        tone: "red",
        message: err instanceof ApiClientError ? err.message : "Batch reconciliation failed.",
      });
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = refunds.filter((r) => r.refundStatus === "PENDING_APPROVAL").length;
  const approvedCount = refunds.filter((r) => r.refundStatus === "APPROVED").length;
  const processingCount = refunds.filter((r) => r.refundStatus === "PROCESSING").length;
  const processedCount = refunds.filter((r) => r.refundStatus === "PROCESSED").length;

  return (
    <DashboardShell
      title="Admin Refund Management & Razorpay Execution"
      subtitle="Review buyer refund requests, enforce maker-checker approval, execute confirmed Razorpay test refunds, and reconcile pending settlements"
      navItems={getAdminNav("/dashboard/admin/refunds")}
      verificationStatus="VERIFIED"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter refund status"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value as "" | RefundStatus);
              }}
              className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
            >
              <option value="">All Refund Statuses</option>
              <option value="PENDING_APPROVAL">Pending Approval</option>
              <option value="APPROVED">Approved</option>
              <option value="PROCESSING">Processing</option>
              <option value="PROCESSED">Processed</option>
              <option value="REJECTED">Rejected</option>
              <option value="FAILED">Failed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <Button size="sm" variant="ghost" onClick={loadList}>
              Refresh Queue
            </Button>
          </div>

          <Button size="sm" isLoading={busy} onClick={handleReconcileBatch}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reconcile Processing Refunds
          </Button>
        </div>

        {banner && (
          <div
            role={banner.tone === "red" ? "alert" : "status"}
            className={`flex items-center gap-2 rounded-xl border p-3.5 text-sm ${
              banner.tone === "green"
                ? "border-millet-green/30 bg-millet-sage-soft text-millet-green-dark"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {banner.tone === "green" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{banner.message}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Pending Approval"
            value={pendingCount}
            hint="Requires explicit Admin decision"
            icon={ShieldAlert}
            accent
          />
          <StatCard
            label="Approved Queue"
            value={approvedCount}
            hint="Awaiting explicit gateway execution"
            icon={CreditCard}
          />
          <StatCard
            label="Processing at Gateway"
            value={processingCount}
            hint="Awaiting webhook / reconcile"
            icon={RefreshCw}
            accent
          />
          <StatCard
            label="Processed Refunds"
            value={processedCount}
            hint="Settled and ledger-synced"
            icon={CheckCircle2}
          />
        </div>

        {loading && <LoadingState message="Loading refund management queue..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadList} />}

        {!loading && !error && refunds.length === 0 && (
          <EmptyState
            title="No refund requests in queue"
            description="Buyer refund requests for captured orders appear here for review, approval, and gateway execution."
          />
        )}

        {!loading && !error && refunds.length > 0 && (
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-5">
              <CardHeader
                title={`Refund Requests (${refunds.length})`}
                description={`Page ${page} of ${totalPages}`}
              />
              <CardContent className="space-y-2.5">
                {refunds.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full rounded-xl border p-3.5 text-left text-xs transition ${
                      selectedId === r.id
                        ? "border-millet-green bg-millet-sage-soft/50"
                        : "border-millet-border bg-white hover:bg-millet-cream/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-millet-ink">
                        {r.refundNumber}
                      </span>
                      <RefundStatusBadge status={r.refundStatus} />
                    </div>
                    <p className="mt-1 font-semibold tabular-nums text-millet-green-dark">
                      {formatINR(Number(r.amountPaise) / 100)} • Order {r.purchaseOrder.orderNumber}
                    </p>
                    <p className="mt-0.5 text-millet-muted">
                      Buyer: {r.purchaseOrder.buyerOrganizationName} • {formatISTDate(r.requestedAt)}
                    </p>
                  </button>
                ))}

                {totalPages > 1 && (
                  <div className="flex items-center justify-between pt-2 text-xs">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <span className="text-millet-muted">
                      Page {page} / {totalPages}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-7">
              {selectedDetail ? (
                <>
                  <CardHeader
                    title={`${selectedDetail.refundNumber} Details`}
                    description={`Order ${selectedDetail.purchaseOrder.orderNumber} (${selectedDetail.purchaseOrder.status})`}
                    action={<RefundStatusBadge status={selectedDetail.refundStatus} />}
                  />
                  <CardContent className="space-y-4 text-xs">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-lg bg-millet-cream p-3">
                        <span className="text-millet-muted">Captured Payment</span>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-millet-ink">
                          {selectedBalances
                            ? formatINR(Number(selectedBalances.capturedAmountPaise) / 100)
                            : "—"}
                        </p>
                      </div>
                      <div className="rounded-lg bg-millet-cream p-3">
                        <span className="text-millet-muted">Requested Refund</span>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-millet-green-dark">
                          {formatINR(Number(selectedDetail.amountPaise) / 100)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-millet-cream p-3">
                        <span className="text-millet-muted">Remaining After Processed</span>
                        <p className="mt-0.5 text-sm font-bold tabular-nums text-millet-ink">
                          {selectedBalances
                            ? formatINR(Number(selectedBalances.remainingRefundablePaise) / 100)
                            : "—"}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-millet-border bg-white p-3.5 space-y-1.5">
                      <p>
                        <strong>Buyer Reason:</strong> {selectedDetail.reason}
                      </p>
                      {selectedDetail.orderDispute && (
                        <p>
                          <strong>Linked Dispute:</strong> {selectedDetail.orderDispute.reason} (
                          {selectedDetail.orderDispute.status})
                        </p>
                      )}
                      <p>
                        <strong>Gateway Refund ID:</strong>{" "}
                        <span className="font-mono">{selectedDetail.gatewayRefundId || "None"}</span>
                      </p>
                      {selectedDetail.lastReconciliationResult && (
                        <p>
                          <strong>Last Reconciliation:</strong>{" "}
                          {selectedDetail.lastReconciliationResult}{" "}
                          {selectedDetail.lastReconciledAt
                            ? `(${formatISTDate(selectedDetail.lastReconciledAt)})`
                            : ""}
                        </p>
                      )}
                      {selectedDetail.failureReason && (
                        <p className="text-red-700">
                          <strong>Failure Summary:</strong> {selectedDetail.failureReason}
                        </p>
                      )}
                    </div>

                    <RefundStatusTimeline refund={selectedDetail} />

                    {selectedDetail.refundStatus === "PENDING_APPROVAL" && (
                      <div className="space-y-3 rounded-xl border border-millet-border bg-millet-cream/40 p-4">
                        <p className="font-semibold text-millet-ink">Admin Review Decision</p>
                        <input
                          type="text"
                          placeholder="Internal admin notes (optional)"
                          value={adminNotes}
                          onChange={(e) => setAdminNotes(e.target.value)}
                          className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
                        />
                        <input
                          type="text"
                          placeholder="Buyer-visible message (optional)"
                          value={buyerMsg}
                          onChange={(e) => setBuyerMsg(e.target.value)}
                          className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" isLoading={busy} onClick={handleApprove}>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Approve Refund
                          </Button>
                        </div>
                      </div>
                    )}

                    {(selectedDetail.refundStatus === "APPROVED" ||
                      selectedDetail.refundStatus === "FAILED") && (
                      <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                        <p className="font-semibold text-amber-950">
                          Execute Approved Refund via Razorpay (TEST MODE)
                        </p>
                        <label className="flex cursor-pointer items-start gap-2 text-xs text-millet-ink">
                          <input
                            type="checkbox"
                            checked={confirmExecute}
                            onChange={(e) => setConfirmExecute(e.target.checked)}
                            className="mt-0.5"
                          />
                          <span>
                            I explicitly confirm submitting{" "}
                            <strong>{formatINR(Number(selectedDetail.amountPaise) / 100)}</strong>{" "}
                            for <strong>{selectedDetail.refundNumber}</strong> using its persisted
                            idempotency key.
                          </span>
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            disabled={!confirmExecute || busy}
                            isLoading={busy}
                            onClick={handleExecute}
                          >
                            Execute Gateway Refund
                          </Button>
                        </div>
                      </div>
                    )}

                    {(selectedDetail.refundStatus === "PENDING_APPROVAL" ||
                      selectedDetail.refundStatus === "APPROVED") && (
                      <form
                        onSubmit={handleReject}
                        className="space-y-2 rounded-xl border border-red-200/80 bg-red-50/40 p-3.5"
                      >
                        <p className="font-semibold text-red-900">Reject Refund Request</p>
                        <input
                          type="text"
                          required
                          minLength={5}
                          placeholder="Mandatory rejection reason..."
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
                        />
                        <Button type="submit" size="sm" variant="danger" isLoading={busy}>
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Reject Refund Request
                        </Button>
                      </form>
                    )}

                    {selectedDetail.refundStatus === "PROCESSING" && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-millet-border bg-millet-cream/50 p-3.5">
                        <span className="text-millet-ink">
                          Refund is processing at Razorpay. Query gateway before retrying.
                        </span>
                        <Button size="sm" variant="secondary" isLoading={busy} onClick={handleReconcileOne}>
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          Reconcile Now
                        </Button>
                      </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="rounded-xl border border-millet-border p-3">
                        <p className="mb-2 font-semibold text-millet-ink">
                          Gateway Attempts ({selectedDetail.attempts.length})
                        </p>
                        {selectedDetail.attempts.length === 0 ? (
                          <p className="text-millet-muted">No gateway execution attempts yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {selectedDetail.attempts.map((a) => (
                              <div key={a.id} className="rounded-lg bg-millet-cream/60 p-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold">Attempt #{a.attemptNumber}</span>
                                  <Badge tone={a.attemptStatus === "PROCESSED" ? "green" : a.attemptStatus === "FAILED" ? "red" : "amber"}>
                                    {a.attemptStatus}
                                  </Badge>
                                </div>
                                <p className="mt-0.5 font-mono text-[11px] text-millet-muted">
                                  {a.gatewayRefundId || "Pending gateway ID"}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-millet-border p-3">
                        <p className="mb-2 font-semibold text-millet-ink">
                          Ledger Transactions ({selectedDetail.transactions.length})
                        </p>
                        {selectedDetail.transactions.length === 0 ? (
                          <p className="text-millet-muted">No refund ledger entries yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {selectedDetail.transactions.map((t) => (
                              <div key={t.id} className="rounded-lg bg-millet-cream/60 p-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-bold text-millet-green">
                                    {t.transactionNumber}
                                  </span>
                                  <Badge tone="cream">{t.transactionType}</Badge>
                                </div>
                                <p className="mt-0.5 font-semibold tabular-nums">
                                  {formatINR(Number(t.amountPaise) / 100)}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </>
              ) : (
                <CardContent className="p-8 text-center text-sm text-millet-muted">
                  Select a refund request from the left queue to inspect payment balances and take
                  action.
                </CardContent>
              )}
            </Card>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
