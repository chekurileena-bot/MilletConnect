"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CreditCard, ExternalLink, ShoppingBag } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getBuyerNav } from "@/lib/role-nav";
import type { PaymentRecordItem } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Pagination } from "@/components/marketplace/Pagination";
import { PaymentStatusBadge } from "@/components/payments/PaymentStatusBadge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function BuyerPaymentsHistoryPage() {
  const [payments, setPayments] = useState<PaymentRecordItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("limit", "10");
      if (statusFilter) qs.set("status", statusFilter);

      const res = await apiFetch<{
        payments: PaymentRecordItem[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/payments?${qs.toString()}`);

      setPayments(res.data.payments);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load payment history."
      );
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Buyer Payment History"
        subtitle="Track Razorpay test checkout attempts, server-verified captures, and order payment status"
        navItems={getBuyerNav("/dashboard/buyer/payments")}
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              aria-label="Filter payments by status"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
            >
              <option value="">All Payment Statuses</option>
              <option value="CAPTURED">Captured</option>
              <option value="AUTHORIZED">Authorized (Pending Capture)</option>
              <option value="PENDING">Pending Verification</option>
              <option value="FAILED">Failed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <Link href="/dashboard/buyer/orders">
              <Button size="sm" variant="outline">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                View Bulk Orders
              </Button>
            </Link>
          </div>

          {loading && <LoadingState message="Loading payment history..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadPayments} />}
          {!loading && !error && (
            <Card>
              <CardHeader
                title={`Payment Records (${pagination.total})`}
                description="All INR monetary obligations recorded against your confirmed purchase orders"
              />
              <CardContent className="space-y-4">
                {payments.length === 0 ? (
                  <EmptyState
                    icon={<CreditCard className="h-6 w-6" aria-hidden="true" />}
                    title="No payment records yet"
                    description="Open any confirmed Bulk Order and select Proceed to Payment to initiate Razorpay test checkout."
                    action={
                      <Link href="/dashboard/buyer/orders">
                        <Button size="sm">Open Bulk Orders</Button>
                      </Link>
                    }
                  />
                ) : (
                  <>
                    <div className="space-y-3">
                      {payments.map((pay) => (
                        <div
                          key={pay.id}
                          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-millet-border bg-white p-4"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold text-millet-green">
                                {pay.paymentNumber}
                              </span>
                              <PaymentStatusBadge status={pay.paymentStatus} />
                            </div>
                            <p className="text-xs font-semibold text-millet-ink">
                              Order:{" "}
                              <Link
                                href={`/dashboard/buyer/orders/${pay.purchaseOrder.id}`}
                                className="text-millet-green hover:underline"
                              >
                                {pay.purchaseOrder.orderNumber}
                              </Link>{" "}
                              • {pay.purchaseOrder.farmerOrFpoName}
                            </p>
                            <p className="text-xs text-millet-muted">
                              {pay.paidAt
                                ? `Captured: ${formatISTDate(pay.paidAt)}`
                                : `Initiated: ${formatISTDate(pay.createdAt)}`}
                              {(pay.capturedGatewayPaymentId || pay.activeGatewayOrderId) &&
                                ` • Gateway Ref: ${
                                  pay.capturedGatewayPaymentId || pay.activeGatewayOrderId
                                }`}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <div className="text-right">
                              <p className="text-sm font-bold tabular-nums text-millet-ink">
                                {formatINR(Number(pay.expectedAmountPaise) / 100)}
                              </p>
                              <p className="text-[11px] text-millet-muted">{pay.currency}</p>
                            </div>
                            <Link href={`/dashboard/buyer/payments/${pay.id}`}>
                              <Button size="sm" variant="secondary">
                                View Details
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>

                    <Pagination
                      page={pagination.page}
                      totalPages={pagination.totalPages}
                      totalCount={pagination.total}
                      onPageChange={setPage}
                    />
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </DashboardShell>
    </RoleGuard>
  );
}
