"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR } from "@/lib/formatters";
import { getBuyerNav } from "@/lib/role-nav";
import type { OrderRefundsSummaryData, PurchaseOrderRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { RefundStatusBadge, RefundStatusTimeline } from "@/components/payments/RefundStatusBadge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { OrderStatusTracker } from "@/components/commerce/OrderStatusTracker";
import { OrderSummary } from "@/components/commerce/OrderSummary";
import { OrderTimeline } from "@/components/commerce/OrderTimeline";

function parseInrToPaiseString(inrInput: string): string | null {
  const cleaned = inrInput.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const paise = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
  return paise > 0n ? paise.toString() : null;
}

export default function BuyerOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id;

  const [order, setOrder] = useState<PurchaseOrderRecord | null>(null);
  const [refundData, setRefundData] = useState<OrderRefundsSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeDesc, setDisputeDesc] = useState("");
  const [refundMode, setRefundMode] = useState<"FULL" | "PARTIAL">("FULL");
  const [refundAmountInr, setRefundAmountInr] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundDisputeId, setRefundDisputeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError(null);
    try {
      const [orderRes, refundsRes] = await Promise.all([
        apiFetch<{ order: PurchaseOrderRecord }>(`/orders/${orderId}`),
        apiFetch<OrderRefundsSummaryData>(`/orders/${orderId}/refunds`),
      ]);
      setOrder(orderRes.data.order);
      setRefundData(refundsRes.data);
      const remaining = refundsRes.data.refundablePayment?.remainingRefundablePaise;
      if (remaining && BigInt(remaining) > 0n) {
        setRefundAmountInr((Number(remaining) / 100).toFixed(2));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load order details.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  async function handleConfirmDelivered() {
    if (!orderId) return;
    setActionErr(null);
    setActionMsg(null);
    setBusy(true);
    try {
      await apiFetch(`/orders/${orderId}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "DELIVERED",
          remarks: "Delivery confirmed by buyer",
        }),
      });
      setActionMsg("Order marked as DELIVERED.");
      await loadOrder();
    } catch (e) {
      setActionErr(e instanceof ApiClientError ? e.message : "Failed to confirm delivery.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!orderId) return;
    setActionErr(null);
    setActionMsg(null);
    setBusy(true);
    try {
      await apiFetch(`/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ remarks: cancelReason }),
      });
      setCancelReason("");
      setActionMsg("Order cancelled and reserved batch inventory released.");
      await loadOrder();
    } catch (e) {
      setActionErr(e instanceof ApiClientError ? e.message : "Cancellation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRaiseDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!orderId) return;
    setActionErr(null);
    setActionMsg(null);
    setBusy(true);
    try {
      await apiFetch(`/orders/${orderId}/dispute`, {
        method: "POST",
        body: JSON.stringify({ reason: disputeReason, description: disputeDesc }),
      });
      setDisputeReason("");
      setDisputeDesc("");
      setActionMsg("Dispute raised for Admin review.");
      await loadOrder();
    } catch (e) {
      setActionErr(e instanceof ApiClientError ? e.message : "Failed to raise dispute.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestRefund(e: React.FormEvent) {
    e.preventDefault();
    const refundablePayment = refundData?.refundablePayment;
    if (!refundablePayment) return;
    setActionErr(null);
    setActionMsg(null);

    const amountPaise =
      refundMode === "FULL"
        ? refundablePayment.remainingRefundablePaise
        : parseInrToPaiseString(refundAmountInr);

    if (!amountPaise) {
      setActionErr("Enter a valid INR amount (up to 2 decimal places, strictly greater than 0).");
      return;
    }

    setBusy(true);
    try {
      await apiFetch(`/payments/${refundablePayment.id}/refunds`, {
        method: "POST",
        body: JSON.stringify({
          amountPaise,
          reason: refundReason,
          ...(refundDisputeId ? { orderDisputeId: refundDisputeId } : {}),
        }),
      });
      setRefundReason("");
      setRefundDisputeId("");
      setActionMsg("Refund request submitted for admin approval.");
      await loadOrder();
    } catch (err) {
      setActionErr(err instanceof ApiClientError ? err.message : "Failed to submit refund request.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelRefundRequest(refundId: string) {
    setActionErr(null);
    setActionMsg(null);
    setBusy(true);
    try {
      await apiFetch(`/refunds/${refundId}/cancel`, { method: "POST" });
      setActionMsg("Pending refund request cancelled.");
      await loadOrder();
    } catch (err) {
      setActionErr(err instanceof ApiClientError ? err.message : "Failed to cancel refund request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Bulk Order Details"
        subtitle="Track order fulfillment, release reservations if cancelled, or escalate disputes"
        navItems={getBuyerNav("/dashboard/buyer/orders")}
      >
        <div className="mb-4">
          <Link href="/dashboard/buyer/orders">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Orders
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading order details..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadOrder} />}
        {!loading && !error && order && (
          <div className="space-y-6">
            {actionErr && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{actionErr}</span>
              </div>
            )}
            {actionMsg && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-millet-green/30 bg-millet-sage-soft p-3.5 text-sm font-medium text-millet-green"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{actionMsg}</span>
              </div>
            )}

            <OrderStatusTracker status={order.status} />
            <OrderSummary order={order} />

            {!["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(order.paymentRecord?.status ?? "") &&
              order.status !== "PENDING_CONFIRMATION" &&
              order.status !== "CANCELLED" &&
              order.status !== "DISPUTED" && (
                <Card className="border-millet-green/30 bg-millet-sage-soft/50">
                  <CardContent className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-bold text-millet-green-dark">
                        Order Ready for 100% Full Payment (Razorpay Test Mode)
                      </p>
                      <p className="text-xs text-millet-muted">
                        Authoritative INR amount verified server-side. Complete payment or view
                        attempt history.
                      </p>
                    </div>
                    <Link href={`/dashboard/buyer/orders/${order.id}/checkout`}>
                      <Button size="sm">
                        <CreditCard className="h-4 w-4" aria-hidden="true" />
                        Proceed to Checkout
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              )}

            {order.status === "IN_TRANSIT" && (
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-medium text-millet-ink">
                    Shipment has arrived at your facility?
                  </span>
                  <Button size="sm" isLoading={busy} onClick={handleConfirmDelivered}>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Confirm Delivery Received
                  </Button>
                </CardContent>
              </Card>
            )}

            {(order.status === "PENDING_CONFIRMATION" || order.status === "CONFIRMED") && (
              <Card>
                <CardHeader
                  title="Cancel Eligible Order"
                  description="Cancelling restores reserved stock back to the farmer's inventory batch."
                />
                <CardContent>
                  <form onSubmit={handleCancel} className="flex flex-wrap gap-3">
                    <input
                      type="text"
                      required
                      minLength={3}
                      placeholder="Reason for cancelling this order..."
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      className="min-w-[260px] flex-1 rounded-lg border border-millet-border px-3 py-2 text-sm text-millet-ink"
                    />
                    <Button type="submit" variant="danger" size="sm" isLoading={busy}>
                      <XCircle className="h-4 w-4" aria-hidden="true" />
                      Cancel Order
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            {order.status !== "CANCELLED" && order.status !== "DISPUTED" && (
              <Card>
                <CardHeader title="Raise Order Dispute" />
                <CardContent>
                  <form onSubmit={handleRaiseDispute} className="space-y-3">
                    <input
                      type="text"
                      required
                      minLength={5}
                      placeholder="Short dispute reason (e.g. Moisture mismatch or delayed dispatch)"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      className="w-full rounded-lg border border-millet-border px-3 py-2 text-sm text-millet-ink"
                    />
                    <textarea
                      rows={2}
                      required
                      minLength={10}
                      placeholder="Describe the issue clearly for Admin resolution..."
                      value={disputeDesc}
                      onChange={(e) => setDisputeDesc(e.target.value)}
                      className="w-full rounded-lg border border-millet-border px-3 py-2 text-sm text-millet-ink"
                    />
                    <Button type="submit" variant="outline" size="sm" isLoading={busy}>
                      <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                      Escalate Dispute
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            {refundData?.refundablePayment && (
              <Card>
                <CardHeader
                  title="Payments & Refund Requests"
                  description="Original captured payment, cumulative refunded totals, and buyer refund requests"
                />
                <CardContent className="space-y-5">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl bg-millet-cream p-3 text-xs">
                      <p className="text-millet-muted">Original Captured Payment</p>
                      <p className="mt-1 text-base font-bold tabular-nums text-millet-ink">
                        {formatINR(Number(refundData.refundablePayment.capturedAmountPaise) / 100)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-millet-cream p-3 text-xs">
                      <p className="text-millet-muted">Processed Refunds</p>
                      <p className="mt-1 text-base font-bold tabular-nums text-millet-green-dark">
                        {formatINR(Number(refundData.refundablePayment.refundedAmountPaise) / 100)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-millet-cream p-3 text-xs">
                      <p className="text-millet-muted">Pending / In-Flight</p>
                      <p className="mt-1 text-base font-bold tabular-nums text-amber-800">
                        {formatINR(Number(refundData.refundablePayment.pendingRefundsPaise) / 100)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-emerald-50/70 p-3 text-xs">
                      <p className="text-millet-green-dark">Remaining Refundable</p>
                      <p className="mt-1 text-base font-bold tabular-nums text-millet-green-dark">
                        {formatINR(Number(refundData.refundablePayment.remainingRefundablePaise) / 100)}
                      </p>
                    </div>
                  </div>

                  {refundData.canRequestRefund && (
                    <form
                      onSubmit={handleRequestRefund}
                      className="space-y-3 rounded-xl border border-millet-border bg-millet-cream/40 p-4"
                    >
                      <p className="text-sm font-semibold text-millet-ink">
                        Request a Refund (Admin Approval Required)
                      </p>
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-millet-ink">
                          <input
                            type="radio"
                            name="refundMode"
                            checked={refundMode === "FULL"}
                            onChange={() => {
                              setRefundMode("FULL");
                              setRefundAmountInr(
                                (
                                  Number(refundData.refundablePayment!.remainingRefundablePaise) / 100
                                ).toFixed(2)
                              );
                            }}
                          />
                          Full Remaining Balance (
                          {formatINR(
                            Number(refundData.refundablePayment.remainingRefundablePaise) / 100
                          )}
                          )
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-millet-ink">
                          <input
                            type="radio"
                            name="refundMode"
                            checked={refundMode === "PARTIAL"}
                            onChange={() => setRefundMode("PARTIAL")}
                          />
                          Partial Refund
                        </label>
                      </div>

                      {refundMode === "PARTIAL" && (
                        <div>
                          <label className="mb-1 block text-xs font-medium text-millet-muted">
                            Partial Refund Amount (INR, max{" "}
                            {formatINR(
                              Number(refundData.refundablePayment.remainingRefundablePaise) / 100
                            )}
                            )
                          </label>
                          <input
                            type="text"
                            required
                            value={refundAmountInr}
                            onChange={(e) => setRefundAmountInr(e.target.value)}
                            placeholder="e.g. 5000.00"
                            className="w-full max-w-xs rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                          />
                        </div>
                      )}

                      {refundData.disputes.length > 0 && (
                        <div>
                          <label className="mb-1 block text-xs font-medium text-millet-muted">
                            Link to Order Dispute (Optional)
                          </label>
                          <select
                            value={refundDisputeId}
                            onChange={(e) => setRefundDisputeId(e.target.value)}
                            className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                          >
                            <option value="">No dispute linked</option>
                            {refundData.disputes.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.reason} ({d.status})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="mb-1 block text-xs font-medium text-millet-muted">
                          Refund Reason*
                        </label>
                        <textarea
                          rows={2}
                          required
                          minLength={5}
                          placeholder="Explain why this refund is being requested..."
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                        />
                      </div>

                      <Button type="submit" size="sm" isLoading={busy}>
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Submit Refund Request
                      </Button>
                    </form>
                  )}

                  {refundData.refunds.length > 0 && (
                    <div className="space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-millet-muted">
                        Refund Requests for This Order ({refundData.refunds.length})
                      </p>
                      {refundData.refunds.map((r) => (
                        <div
                          key={r.id}
                          className="rounded-xl border border-millet-border bg-white p-3.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-bold text-millet-ink">
                              {r.refundNumber} • {formatINR(Number(r.amountPaise) / 100)}
                            </span>
                            <div className="flex items-center gap-2">
                              <RefundStatusBadge status={r.refundStatus} />
                              {r.refundStatus === "PENDING_APPROVAL" && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() => handleCancelRefundRequest(r.id)}
                                >
                                  Cancel Request
                                </Button>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 text-millet-muted">Reason: {r.reason}</p>
                          {r.rejectedReason && (
                            <p className="mt-1 text-red-700">Admin Note: {r.rejectedReason}</p>
                          )}
                          {r.buyerMessage && !r.rejectedReason && (
                            <p className="mt-1 text-millet-green-dark">Note: {r.buyerMessage}</p>
                          )}
                          <RefundStatusTimeline refund={r} />
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            <OrderTimeline history={order.statusHistory} />
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
