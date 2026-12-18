"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CreditCard, RefreshCw, ShieldCheck } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { getBuyerNav } from "@/lib/role-nav";
import type { PaymentRecordItem } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { PaymentStatusBadge } from "@/components/payments/PaymentStatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function BuyerPaymentDetailPage() {
  const params = useParams<{ paymentId: string }>();
  const paymentId = params?.paymentId;

  const [payment, setPayment] = useState<PaymentRecordItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!paymentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ payment: PaymentRecordItem }>(`/payments/${paymentId}`);
      setPayment(res.data.payment);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load payment details."
      );
    } finally {
      setLoading(false);
    }
  }, [paymentId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Payment Details & Ledger"
        subtitle="Audit gateway checkout attempts and immutable payment transaction entries"
        navItems={getBuyerNav(`/dashboard/buyer/payments/${paymentId}`)}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Link href="/dashboard/buyer/payments">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Payment History
            </Button>
          </Link>
          {payment && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {payment.paymentStatus === "CAPTURED" && (
                <Link href={`/dashboard/buyer/orders/${payment.purchaseOrder.id}`}>
                  <Button size="sm" variant="secondary">
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Request Order Refund
                  </Button>
                </Link>
              )}
              {payment.paymentStatus !== "CAPTURED" &&
                payment.paymentStatus !== "PARTIALLY_REFUNDED" &&
                payment.paymentStatus !== "REFUNDED" && (
                  <Link href={`/dashboard/buyer/orders/${payment.purchaseOrder.id}/checkout`}>
                    <Button size="sm">
                      <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Checkout
                    </Button>
                  </Link>
                )}
            </div>
          )}
        </div>

        {loading && <LoadingState message="Loading payment record..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadDetail} />}

        {!loading && !error && payment && (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title={payment.paymentNumber}
                description={`Order ${payment.purchaseOrder.orderNumber} • Supplier: ${payment.purchaseOrder.farmerOrFpoName}`}
                action={<PaymentStatusBadge status={payment.paymentStatus} />}
              />
              <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl bg-millet-cream p-3.5">
                  <p className="text-xs text-millet-muted">Expected Payable</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-millet-ink">
                    {formatINR(Number(payment.expectedAmountPaise) / 100)}
                  </p>
                </div>
                <div className="rounded-xl bg-millet-cream p-3.5">
                  <p className="text-xs text-millet-muted">Captured / Refunded</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-millet-green-dark">
                    {formatINR(Number(payment.capturedAmountPaise) / 100)}
                  </p>
                  <p className="text-[11px] text-millet-muted">
                    Refunded: {formatINR(Number(payment.refundedAmountPaise) / 100)}
                  </p>
                </div>
                <div className="rounded-xl bg-millet-cream p-3.5">
                  <p className="text-xs text-millet-muted">Gateway Provider</p>
                  <p className="mt-1 font-semibold text-millet-ink">
                    {payment.gatewayProvider} (Test)
                  </p>
                  <p className="text-xs text-millet-muted">
                    Method: {payment.paymentMethod || "Checkout Controlled"}
                  </p>
                </div>
                <div className="rounded-xl bg-millet-cream p-3.5">
                  <p className="text-xs text-millet-muted">Gateway Payment Ref</p>
                  <p className="mt-1 truncate font-mono text-xs font-semibold text-millet-ink">
                    {payment.capturedGatewayPaymentId || payment.activeGatewayOrderId || "—"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-millet-muted">
                    {payment.paidAt
                      ? formatISTDate(payment.paidAt)
                      : formatISTDate(payment.createdAt)}
                  </p>
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title={`Checkout Attempts (${payment.attempts.length})`} />
                <CardContent className="space-y-2.5 text-xs">
                  {payment.attempts.map((att) => (
                    <div
                      key={att.id}
                      className="rounded-xl border border-millet-border bg-white p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-millet-ink">
                          Attempt #{att.attemptNumber}
                        </span>
                        <Badge
                          tone={
                            att.attemptStatus === "CAPTURED"
                              ? "green"
                              : att.attemptStatus === "FAILED" ||
                                  att.attemptStatus === "ABANDONED"
                                ? "red"
                                : "amber"
                          }
                        >
                          {att.attemptStatus}
                        </Badge>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-millet-muted">
                        Order: {att.gatewayOrderId || "—"}
                        {att.gatewayPaymentId ? ` • Payment: ${att.gatewayPaymentId}` : ""}
                      </p>
                      {att.failureReason && (
                        <p className="mt-1 text-red-700">{att.failureReason}</p>
                      )}
                      <p className="mt-1 text-[11px] text-millet-muted">
                        Initiated: {formatISTDate(att.initiatedAt)}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader
                  title={`Immutable Transaction Ledger (${payment.transactions.length})`}
                  description="Append-only financial events recorded after server validation"
                />
                <CardContent className="space-y-2.5 text-xs">
                  {payment.transactions.length === 0 ? (
                    <p className="text-sm text-millet-muted">
                      No captured or failed settlement ledger events recorded yet.
                    </p>
                  ) : (
                    payment.transactions.map((txn) => (
                      <div
                        key={txn.id}
                        className="rounded-xl border border-millet-border bg-millet-cream/50 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-millet-green">
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            {txn.transactionNumber}
                          </span>
                          <Badge tone="cream">{txn.transactionType}</Badge>
                        </div>
                        <p className="mt-1 font-semibold tabular-nums text-millet-ink">
                          {formatINR(Number(txn.amountPaise) / 100)} ({txn.currency})
                        </p>
                        {txn.remarks && <p className="mt-0.5 text-millet-muted">{txn.remarks}</p>}
                        <p className="mt-1 text-[11px] text-millet-muted">
                          {formatISTDate(txn.createdAt)}
                        </p>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
