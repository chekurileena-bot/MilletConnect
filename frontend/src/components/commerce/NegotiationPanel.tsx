"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, XCircle } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatINR, formatISTDate } from "@/lib/formatters";
import type { QuotationRequestItem } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { CounterOfferForm } from "./CounterOfferForm";
import { OfferHistoryTimeline } from "./OfferHistoryTimeline";

export function NegotiationPanel({
  negotiation,
  onUpdated,
}: {
  negotiation: QuotationRequestItem;
  onUpdated: () => Promise<void> | void;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const isOpen = negotiation.status === "OPEN" || negotiation.status === "NEGOTIATING";
  const canAcceptCurrent = Boolean(user && isOpen && negotiation.lastOfferByUserId !== user.id);

  async function handleCounter(payload: {
    offeredPricePerUnitInr: number;
    offeredQuantity: number;
    message: string;
    validityDays?: number;
  }) {
    setErr(null);
    setBusy(true);
    try {
      await apiFetch(`/negotiations/${negotiation.id}/offers`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      await onUpdated();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to send counteroffer.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAccept() {
    setErr(null);
    setBusy(true);
    try {
      await apiFetch(`/negotiations/${negotiation.id}/accept`, {
        method: "POST",
        body: JSON.stringify({ notes: "Agreed to terms" }),
      });
      await onUpdated();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to accept offer.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    setErr(null);
    setBusy(true);
    try {
      await apiFetch(`/negotiations/${negotiation.id}/reject`, {
        method: "POST",
        body: JSON.stringify({ notes: "Declined offer" }),
      });
      await onUpdated();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to reject offer.");
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    setErr(null);
    setBusy(true);
    try {
      await apiFetch(`/quotations/requests/${negotiation.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ notes: "Cancelled by buyer" }),
      });
      await onUpdated();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to withdraw request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title={`${negotiation.requestNumber} — ${negotiation.cropListing.title}`}
        description={`Buyer: ${negotiation.buyerProfile.organizationName} • Supplier: ${negotiation.farmerProfile.farmOrFpoName} • Batch: ${negotiation.batch.batchCode}`}
        action={
          <Badge
            tone={
              negotiation.status === "ACCEPTED"
                ? "green"
                : negotiation.status === "REJECTED" ||
                    negotiation.status === "CANCELLED" ||
                    negotiation.status === "EXPIRED"
                  ? "red"
                  : "amber"
            }
          >
            {negotiation.status}
          </Badge>
        }
      />
      <CardContent className="space-y-4">
        {err && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </div>
        )}

        <div className="grid gap-3 rounded-xl border border-millet-border bg-white p-3.5 text-xs sm:grid-cols-4">
          <div>
            <span className="block text-millet-muted">Current Offer Price</span>
            <strong className="text-sm text-millet-green tabular-nums">
              {formatINR(Number(negotiation.currentPricePerUnitInr))}/{negotiation.weightUnit}
            </strong>
          </div>
          <div>
            <span className="block text-millet-muted">Current Quantity</span>
            <strong className="text-sm text-millet-ink tabular-nums">
              {negotiation.currentQuantity} {negotiation.weightUnit} ({negotiation.currentQtyKg} kg)
            </strong>
          </div>
          <div>
            <span className="block text-millet-muted">Delivery Destination</span>
            <strong className="text-millet-ink">
              {negotiation.deliveryCity}, {negotiation.deliveryState} ({negotiation.deliveryPinCode})
            </strong>
          </div>
          <div>
            <span className="block text-millet-muted">Valid Until (IST)</span>
            <strong className="text-millet-ink">{formatISTDate(negotiation.validityExpiresAt)}</strong>
          </div>
        </div>

        {isOpen && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {canAcceptCurrent ? (
                <Button size="sm" isLoading={busy} onClick={handleAccept}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Accept Offer &amp; Generate Quotation
                </Button>
              ) : (
                <span className="text-xs font-medium text-millet-muted">
                  Awaiting counterparty response to your latest offer.
                </span>
              )}
              <Button size="sm" variant="danger" isLoading={busy} onClick={handleReject}>
                <XCircle className="h-4 w-4" aria-hidden="true" />
                Reject
              </Button>
              {user?.role === "BUYER" && (
                <Button size="sm" variant="outline" isLoading={busy} onClick={handleWithdraw}>
                  Withdraw Request
                </Button>
              )}
            </div>

            <CounterOfferForm
              defaultPrice={String(negotiation.currentPricePerUnitInr)}
              defaultQuantity={String(negotiation.currentQuantity)}
              weightUnit={negotiation.weightUnit}
              allowValidityEdit={user?.role === "FARMER"}
              submitting={busy}
              onSubmit={handleCounter}
            />
          </div>
        )}

        {negotiation.quotation && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-millet-green/30 bg-millet-sage-soft p-3 text-xs font-medium text-millet-green">
            <span>
              Quotation <strong>{negotiation.quotation.quotationNumber}</strong> generated (
              {formatINR(Number(negotiation.quotation.totalAmountInr))}).
            </span>
            <Link
              href={
                user?.role === "BUYER"
                  ? "/dashboard/buyer/quotations"
                  : "/dashboard/farmer/requests"
              }
              className="font-bold underline"
            >
              View Quotation
            </Link>
          </div>
        )}

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase text-millet-muted">Offer History</h3>
          <OfferHistoryTimeline offers={negotiation.offers} weightUnit={negotiation.weightUnit} />
        </div>
      </CardContent>
    </Card>
  );
}
