"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getBuyerNav } from "@/lib/role-nav";
import type { RefundRecordItem, RefundStatus } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import {
  RefundStatusBadge,
  RefundStatusTimeline,
} from "@/components/payments/RefundStatusBadge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const STATUS_OPTIONS: Array<{ label: string; value: "" | RefundStatus }> = [
  { label: "All Statuses", value: "" },
  { label: "Pending Approval", value: "PENDING_APPROVAL" },
  { label: "Approved", value: "APPROVED" },
  { label: "Processing", value: "PROCESSING" },
  { label: "Processed", value: "PROCESSED" },
  { label: "Rejected", value: "REJECTED" },
  { label: "Failed", value: "FAILED" },
  { label: "Cancelled", value: "CANCELLED" },
];

export default function BuyerRefundsPage() {
  return (
    <RoleGuard allowedRole="BUYER">
      <BuyerRefundsContent />
    </RoleGuard>
  );
}

function BuyerRefundsContent() {
  const [refunds, setRefunds] = useState<RefundRecordItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<"" | RefundStatus>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRefunds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "30" });
      if (statusFilter) params.set("status", statusFilter);
      const res = await apiFetch<{ refunds: RefundRecordItem[] }>(
        `/refunds?${params.toString()}`
      );
      setRefunds(res.data.refunds);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load refunds.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadRefunds();
  }, [loadRefunds]);

  async function handleCancel(refundId: string) {
    setBusyId(refundId);
    try {
      await apiFetch(`/refunds/${refundId}/cancel`, { method: "POST" });
      await loadRefunds();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to cancel refund request.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <DashboardShell
      title="Buyer Refund History"
      subtitle="Track refund requests, admin approvals, Razorpay gateway settlement status, and partial/full refund breakdowns"
      navItems={getBuyerNav("/dashboard/buyer/refunds")}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <select
          aria-label="Filter refunds by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "" | RefundStatus)}
          className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
        >
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.label} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <Button size="sm" variant="secondary" onClick={loadRefunds}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {loading && <LoadingState message="Loading your refund requests..." />}
      {!loading && error && <ErrorState message={error} onRetry={loadRefunds} />}

      {!loading && !error && refunds.length === 0 && (
        <EmptyState
          title="No refund requests found"
          description="You can submit a full or partial refund request directly from any paid order's detail page."
        />
      )}

      {!loading && !error && refunds.length > 0 && (
        <div className="space-y-4">
          {refunds.map((r) => (
            <Card key={r.id}>
              <CardHeader
                title={`${r.refundNumber} — ${formatINR(Number(r.amountPaise) / 100)}`}
                description={`Order ${r.purchaseOrder.orderNumber} • ${r.purchaseOrder.farmerOrFpoName} • Requested ${formatISTDate(r.requestedAt)}`}
                action={<RefundStatusBadge status={r.refundStatus} />}
              />
              <CardContent className="space-y-3 text-xs">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-millet-cream/70 p-2.5">
                    <span className="text-millet-muted">Original Payment</span>
                    <p className="font-semibold tabular-nums text-millet-ink">
                      {r.payment
                        ? formatINR(Number(r.payment.capturedAmountPaise) / 100)
                        : formatINR(Number(r.purchaseOrder.totalAmountPaise) / 100)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-millet-cream/70 p-2.5">
                    <span className="text-millet-muted">Total Refunded on Payment</span>
                    <p className="font-semibold tabular-nums text-millet-green-dark">
                      {r.payment ? formatINR(Number(r.payment.refundedAmountPaise) / 100) : "—"}
                    </p>
                  </div>
                  <div className="rounded-lg bg-millet-cream/70 p-2.5">
                    <span className="text-millet-muted">Gateway Refund Reference</span>
                    <p className="truncate font-mono text-millet-ink">
                      {r.gatewayRefundId || "Awaiting execution"}
                    </p>
                  </div>
                </div>

                <p className="text-millet-ink">
                  <strong>Reason:</strong> {r.reason}
                </p>
                {r.rejectedReason && (
                  <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-700">
                    <strong>Rejection Reason:</strong> {r.rejectedReason}
                  </p>
                )}
                {r.buyerMessage && !r.rejectedReason && (
                  <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2 text-millet-green-dark">
                    <strong>Admin Note:</strong> {r.buyerMessage}
                  </p>
                )}

                <RefundStatusTimeline refund={r} />

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Link href={`/dashboard/buyer/orders/${r.purchaseOrderId}`}>
                    <Button size="sm" variant="ghost">
                      View Order Details
                    </Button>
                  </Link>
                  {r.refundStatus === "PENDING_APPROVAL" && (
                    <Button
                      size="sm"
                      variant="danger"
                      isLoading={busyId === r.id}
                      onClick={() => handleCancel(r.id)}
                    >
                      Cancel Request
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
