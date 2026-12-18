"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatISTDate } from "@/lib/formatters";
import { loadRazorpayCheckoutScript } from "@/lib/razorpay";
import { getBuyerNav } from "@/lib/role-nav";
import type {
  OrderPaymentsSummaryData,
  PaymentCheckoutSession,
  PaymentRecordItem,
} from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { PaymentStatusBadge } from "@/components/payments/PaymentStatusBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function BuyerOrderCheckoutPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id;

  const [data, setData] = useState<OrderPaymentsSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "green" | "amber" | "red";
    text: string;
  } | null>(null);

  const loadSummary = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<OrderPaymentsSummaryData>(`/payments/orders/${orderId}`);
      setData(res.data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load checkout details."
      );
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  async function handleInitiateAndOpenCheckout() {
    if (!orderId || busy || verifying) return;
    setBusy(true);
    setBanner(null);

    try {
      const res = await apiFetch<{
        reused: boolean;
        payment: PaymentRecordItem;
        checkoutSession: PaymentCheckoutSession;
      }>(`/payments/orders/${orderId}/initiate`, {
        method: "POST",
        body: JSON.stringify({}),
      });

      const { payment, checkoutSession } = res.data;

      if (!checkoutSession.keyId) {
        setBanner({
          tone: "red",
          text: "Razorpay test public key is unavailable on this server. Configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in TEST MODE.",
        });
        await loadSummary();
        return;
      }

      const scriptReady = await loadRazorpayCheckoutScript();
      if (!scriptReady || !window.Razorpay) {
        setBanner({
          tone: "red",
          text: "Unable to load Razorpay Checkout script. Check your network connection and retry.",
        });
        await loadSummary();
        return;
      }

      const rzp = new window.Razorpay({
        key: checkoutSession.keyId,
        amount: Number(checkoutSession.amountPaise),
        currency: checkoutSession.currency,
        name: "MilletConnect",
        description: `100% Order Payment • ${checkoutSession.orderNumber}`,
        order_id: checkoutSession.gatewayOrderId,
        prefill: {
          name: checkoutSession.prefillName,
          email: checkoutSession.prefillEmail,
        },
        notes: {
          orderNumber: checkoutSession.orderNumber,
          paymentNumber: checkoutSession.paymentNumber,
        },
        theme: { color: "#276749" },
        modal: {
          ondismiss: async () => {
            try {
              await apiFetch("/payments/checkout-failure", {
                method: "POST",
                body: JSON.stringify({
                  paymentId: payment.id,
                  razorpay_order_id: checkoutSession.gatewayOrderId,
                  cancelledByUser: true,
                  failureReason: "Buyer closed Razorpay checkout window",
                }),
              });
            } catch {
              // Non-fatal; UI still refreshes authoritative state
            }
            setBanner({
              tone: "amber",
              text: "Checkout window was closed before completing payment. You may retry when ready.",
            });
            await loadSummary();
          },
        },
        handler: async (response) => {
          setVerifying(true);
          try {
            const verifyRes = await apiFetch<{
              verificationState: "CAPTURED" | "PENDING_CONFIRMATION" | "FAILED";
              payment: PaymentRecordItem;
            }>("/payments/verify-checkout", {
              method: "POST",
              body: JSON.stringify({
                paymentId: payment.id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });

            if (verifyRes.data.verificationState === "CAPTURED") {
              setBanner({
                tone: "green",
                text: `Payment confirmed by Razorpay (${verifyRes.data.payment.paymentNumber}).`,
              });
            } else if (verifyRes.data.verificationState === "PENDING_CONFIRMATION") {
              setBanner({
                tone: "amber",
                text: "Checkout signature verified. Awaiting final server capture confirmation from Razorpay before marking order as PAID.",
              });
            } else {
              setBanner({
                tone: "red",
                text: "Gateway reported that this payment attempt failed. Please retry checkout.",
              });
            }
          } catch (vErr) {
            setBanner({
              tone: "red",
              text:
                vErr instanceof ApiClientError
                  ? vErr.message
                  : "Payment verification could not be completed. Refresh status before retrying.",
            });
          } finally {
            setVerifying(false);
            await loadSummary();
          }
        },
      });

      rzp.on("payment.failed", async (failEv) => {
        try {
          await apiFetch("/payments/checkout-failure", {
            method: "POST",
            body: JSON.stringify({
              paymentId: payment.id,
              razorpay_order_id: checkoutSession.gatewayOrderId,
              failureCode: failEv.error?.code || "GATEWAY_FAILURE",
              failureReason:
                failEv.error?.description || failEv.error?.reason || "Razorpay payment failed",
              cancelledByUser: false,
            }),
          });
        } catch {
          // ignore secondary failure logging error
        }
        setBanner({
          tone: "red",
          text:
            failEv.error?.description ||
            "Razorpay reported a failed payment attempt. You may safely retry.",
        });
        await loadSummary();
      });

      rzp.open();
    } catch (err) {
      setBanner({
        tone: "red",
        text:
          err instanceof ApiClientError
            ? err.message
            : "Failed to initiate Razorpay payment checkout.",
      });
    } finally {
      setBusy(false);
    }
  }

  const latestPayment = data?.payments[0] ?? null;
  const isCaptured = data?.payments.some(
    (p) =>
      p.paymentStatus === "CAPTURED" ||
      p.paymentStatus === "PARTIALLY_REFUNDED" ||
      p.paymentStatus === "REFUNDED"
  );
  const isPendingVerification =
    !isCaptured &&
    latestPayment &&
    (latestPayment.paymentStatus === "AUTHORIZED" ||
      (latestPayment.paymentStatus === "PENDING" &&
        latestPayment.attempts.some((a) => Boolean(a.gatewayPaymentId))));

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Order Checkout (Razorpay Test Mode)"
        subtitle="100% authoritative INR settlement computed strictly from the confirmed purchase order"
        navItems={getBuyerNav(`/dashboard/buyer/orders/${orderId}/checkout`)}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Link href={orderId ? `/dashboard/buyer/orders/${orderId}` : "/dashboard/buyer/orders"}>
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Order Details
            </Button>
          </Link>
          <Link href="/dashboard/buyer/payments">
            <Button variant="outline" size="sm">
              View All Payments
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading authoritative order & payment breakdown..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadSummary} />}

        {!loading && !error && data && (
          <div className="space-y-6">
            {banner && (
              <div
                role={banner.tone === "red" ? "alert" : "status"}
                className={`flex items-start gap-2.5 rounded-xl border p-4 text-sm ${
                  banner.tone === "green"
                    ? "border-millet-green/30 bg-millet-sage-soft text-millet-green-dark"
                    : banner.tone === "amber"
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {banner.tone === "green" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : banner.tone === "amber" ? (
                  <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{banner.text}</span>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Order Summary */}
              <Card className="lg:col-span-7">
                <CardHeader
                  title={`Purchase Order ${data.order.orderNumber}`}
                  description={`Supplier: ${data.order.farmerOrFpoName}`}
                  action={
                    <Badge tone={data.order.isEligibleForPayment ? "green" : "amber"}>
                      {data.order.status.replace(/_/g, " ")}
                    </Badge>
                  }
                />
                <CardContent className="space-y-4">
                  <div className="overflow-x-auto rounded-xl border border-millet-border">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-millet-border bg-millet-cream text-xs uppercase text-millet-muted">
                        <tr>
                          <th className="px-4 py-2.5">Millet Crop</th>
                          <th className="px-4 py-2.5">Quantity</th>
                          <th className="px-4 py-2.5 text-right">Line Total (INR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-millet-border bg-white">
                        {data.order.items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-3 font-medium text-millet-ink">
                              {item.milletType} — {item.varietyName}
                            </td>
                            <td className="px-4 py-3 tabular-nums text-millet-muted">
                              {item.quantity} {item.weightUnit}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums">
                              {formatINR(Number(item.lineTotalInr))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="space-y-2 rounded-xl border border-millet-border bg-millet-cream/60 p-4 text-sm">
                    <div className="flex justify-between text-millet-muted">
                      <span>Subtotal</span>
                      <span className="tabular-nums">{formatINR(Number(data.order.subtotalInr))}</span>
                    </div>
                    <div className="flex justify-between text-millet-muted">
                      <span>Applicable Taxes &amp; Platform Charges</span>
                      <span className="tabular-nums">
                        {formatINR(Number(data.order.taxInr) + Number(data.order.platformChargeInr))}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-millet-border pt-2 text-base font-bold text-millet-green-dark">
                      <span>Authoritative Final Payable (100% Full Payment)</span>
                      <span className="tabular-nums">{formatINR(Number(data.order.totalAmountInr))}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Checkout Action Panel */}
              <Card className="lg:col-span-5">
                <CardHeader
                  title="Razorpay Checkout"
                  description="TEST MODE • Currency: INR (₹)"
                  action={latestPayment && <PaymentStatusBadge status={latestPayment.paymentStatus} />}
                />
                <CardContent className="space-y-4">
                  <div className="rounded-xl border border-millet-green/20 bg-millet-sage-soft/50 p-4 text-xs text-millet-ink space-y-1.5">
                    <p className="flex items-center gap-1.5 font-semibold text-millet-green-dark">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Hosted Razorpay Checkout &amp; Server Verification
                    </p>
                    <p className="text-millet-muted">
                      MilletConnect never collects card numbers, CVVs, or UPI PINs. Available
                      payment methods are controlled securely by Razorpay&apos;s hosted test
                      checkout.
                    </p>
                  </div>

                  <div className="rounded-xl border border-millet-border bg-white p-4 text-sm space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-millet-muted">Legacy Order Payment Status</span>
                      <Badge tone="neutral">
                        {data.order.paymentRecord?.status || "NOT_INITIATED"}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-millet-muted">Payable Amount (INR)</span>
                      <span className="text-lg font-bold tabular-nums text-millet-ink">
                        {formatINR(Number(data.order.totalAmountInr))}
                      </span>
                    </div>
                    {latestPayment?.paidAt && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-millet-muted">Captured At (IST)</span>
                        <span className="font-medium text-millet-ink">
                          {formatISTDate(latestPayment.paidAt)}
                        </span>
                      </div>
                    )}
                  </div>

                  {isCaptured ? (
                    <div className="space-y-3 rounded-xl border border-millet-green/30 bg-millet-sage-soft p-4 text-sm text-millet-green-dark">
                      <p className="flex items-center gap-2 font-bold">
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        Full Order Payment Confirmed
                      </p>
                      <p className="text-xs">
                        No duplicate collection is permitted for this order. Inspect your payment
                        ledger anytime from Payment Details.
                      </p>
                      {latestPayment && (
                        <Link href={`/dashboard/buyer/payments/${latestPayment.id}`}>
                          <Button size="sm" variant="secondary" className="w-full">
                            View Payment Receipt Details
                          </Button>
                        </Link>
                      )}
                    </div>
                  ) : isPendingVerification ? (
                    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                      <p className="flex items-center gap-2 font-semibold">
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        Verification Pending Server Confirmation
                      </p>
                      <p className="text-xs">
                        Your checkout response signature was received. Payment stays pending until
                        Razorpay server-side capture confirmation finishes.
                      </p>
                      <Button size="sm" variant="outline" className="w-full" onClick={loadSummary}>
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Refresh Payment Status
                      </Button>
                    </div>
                  ) : !data.order.isEligibleForPayment ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                      Payment cannot be initiated while order status is{" "}
                      <strong>{data.order.status.replace(/_/g, " ")}</strong>. Wait for Farmer
                      confirmation before paying.
                    </div>
                  ) : (
                    <Button
                      className="w-full"
                      size="lg"
                      isLoading={busy || verifying}
                      disabled={busy || verifying}
                      onClick={handleInitiateAndOpenCheckout}
                    >
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                      {verifying
                        ? "Verifying Razorpay Signature..."
                        : latestPayment?.paymentStatus === "FAILED"
                          ? "Retry Full Payment via Razorpay (Test)"
                          : "Pay Full Amount via Razorpay (Test)"}
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Attempt History */}
            {data.payments.length > 0 && (
              <Card>
                <CardHeader
                  title="Payment Attempts & Obligation Audit"
                  description="Sequential gateway order attempts recorded for this order"
                />
                <CardContent className="space-y-3">
                  {data.payments.map((pay) => (
                    <div
                      key={pay.id}
                      className="space-y-3 rounded-xl border border-millet-border bg-millet-cream/40 p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-millet-green">
                            {pay.paymentNumber}
                          </span>
                          <PaymentStatusBadge status={pay.paymentStatus} />
                        </div>
                        <Link
                          href={`/dashboard/buyer/payments/${pay.id}`}
                          className="font-semibold text-millet-green hover:underline"
                        >
                          View Ledger Details →
                        </Link>
                      </div>

                      {pay.attempts.length > 0 && (
                        <div className="space-y-2">
                          {pay.attempts.map((att) => (
                            <div
                              key={att.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-millet-border bg-white px-3 py-2"
                            >
                              <div>
                                <span className="font-semibold text-millet-ink">
                                  Attempt #{att.attemptNumber}
                                </span>
                                {att.gatewayOrderId && (
                                  <span className="ml-2 font-mono text-[11px] text-millet-muted">
                                    {att.gatewayOrderId}
                                  </span>
                                )}
                                {att.failureReason && (
                                  <p className="mt-0.5 text-red-700">{att.failureReason}</p>
                                )}
                              </div>
                              <div className="text-right">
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
                                <p className="mt-0.5 text-[11px] text-millet-muted">
                                  {formatISTDate(att.initiatedAt)}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
