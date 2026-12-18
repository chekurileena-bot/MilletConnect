"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, FileText } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { INDIAN_STATES, WEIGHT_UNITS } from "@/lib/constants";
import type { MarketplaceListingItem, WeightUnit } from "@/types/auth";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";

export function QuotationRequestForm({
  listing,
  onSubmitted,
}: {
  listing: MarketplaceListingItem;
  onSubmitted?: (requestId: string) => void;
}) {
  const { user } = useAuth();
  const batches = listing.batches.filter((b) => b.availableQtyKg > 0);

  const [batchId, setBatchId] = useState(batches[0]?.id || "");
  const [requestedQuantity, setRequestedQuantity] = useState("2");
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(listing.weightUnit);
  const [proposedPricePerUnitInr, setProposedPricePerUnitInr] = useState(
    String(
      listing.weightUnit === "KG"
        ? listing.pricing.perKg
        : listing.weightUnit === "TONNE"
          ? listing.pricing.perTonne
          : listing.pricing.perQuintal
    )
  );
  const [deliveryCity, setDeliveryCity] = useState(user?.buyerProfile?.city || "Bengaluru");
  const [deliveryState, setDeliveryState] = useState(user?.buyerProfile?.state || "Karnataka");
  const [deliveryPinCode, setDeliveryPinCode] = useState(user?.buyerProfile?.pinCode || "560038");
  const [preferredDeliveryDate, setPreferredDeliveryDate] = useState(
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [buyerRequirements, setBuyerRequirements] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNumber, setSuccessNumber] = useState<string | null>(null);

  if (!user) {
    return (
      <Card>
        <CardHeader
          title="Request Bulk Quotation"
          description="Sign in as a Buyer to negotiate bulk pricing and place orders."
        />
        <CardContent>
          <Link href="/login">
            <Button size="sm">Sign In as Buyer</Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (user.role !== "BUYER") {
    return null;
  }

  if (batches.length === 0) {
    return (
      <Card>
        <CardHeader title="Request Bulk Quotation" />
        <CardContent>
          <p className="text-sm text-millet-muted">
            No available inventory batches are currently allocated for quotation requests.
          </p>
        </CardContent>
      </Card>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessNumber(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ request: { id: string; requestNumber: string } }>(
        "/quotations/requests",
        {
          method: "POST",
          body: JSON.stringify({
            cropListingId: listing.id,
            batchId,
            requestedQuantity: Number(requestedQuantity),
            weightUnit,
            proposedPricePerUnitInr: Number(proposedPricePerUnitInr),
            deliveryCity,
            deliveryState,
            deliveryPinCode,
            preferredDeliveryDate,
            buyerRequirements,
          }),
        }
      );
      setSuccessNumber(res.data.request.requestNumber);
      onSubmitted?.(res.data.request.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to submit quotation request."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Request Bulk Quotation & Negotiate"
        description="Submit your target price in INR, delivery PIN code, and batch quantity."
      />
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {successNumber && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-millet-green/30 bg-millet-sage-soft p-3 text-xs font-medium text-millet-green"
            >
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                Quotation request {successNumber} submitted to {listing.supplier.farmOrFpoName}.
              </span>
              <Link href="/dashboard/buyer/negotiations" className="font-bold underline">
                Open Negotiations
              </Link>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Select Inventory Batch"
              name="batchId"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchCode} ({b.availableQtyKg} kg available)
                </option>
              ))}
            </Select>
            <Select
              label="Weight Unit"
              name="weightUnit"
              value={weightUnit}
              onChange={(e) => setWeightUnit(e.target.value as WeightUnit)}
            >
              {WEIGHT_UNITS.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.label}
                </option>
              ))}
            </Select>
            <Input
              label="Required Quantity"
              name="requestedQuantity"
              type="number"
              step="0.01"
              min="0.1"
              required
              value={requestedQuantity}
              onChange={(e) => setRequestedQuantity(e.target.value)}
            />
            <Input
              label={`Proposed Price (₹/${weightUnit})`}
              name="proposedPricePerUnitInr"
              type="number"
              step="0.01"
              min="1"
              required
              value={proposedPricePerUnitInr}
              onChange={(e) => setProposedPricePerUnitInr(e.target.value)}
            />
            <Input
              label="Delivery City"
              name="deliveryCity"
              required
              value={deliveryCity}
              onChange={(e) => setDeliveryCity(e.target.value)}
            />
            <Select
              label="Delivery State"
              name="deliveryState"
              value={deliveryState}
              onChange={(e) => setDeliveryState(e.target.value)}
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </Select>
            <Input
              label="Delivery PIN Code"
              name="deliveryPinCode"
              maxLength={6}
              required
              value={deliveryPinCode}
              onChange={(e) => setDeliveryPinCode(e.target.value.replace(/\D/g, ""))}
            />
            <Input
              label="Preferred Delivery Date"
              name="preferredDeliveryDate"
              type="date"
              required
              value={preferredDeliveryDate}
              onChange={(e) => setPreferredDeliveryDate(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="buyer-req-notes" className="block text-sm font-medium text-millet-ink">
              Packaging / Moisture / Delivery Requirements
            </label>
            <textarea
              id="buyer-req-notes"
              rows={2}
              placeholder="e.g. 50 kg PP bags, moisture < 12%, unload at Bengaluru warehouse"
              value={buyerRequirements}
              onChange={(e) => setBuyerRequirements(e.target.value)}
              className="w-full rounded-lg border border-millet-border bg-white px-3.5 py-2 text-sm text-millet-ink"
            />
          </div>

          <Button type="submit" isLoading={submitting}>
            <FileText className="h-4 w-4" aria-hidden="true" />
            Submit Quotation Request
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
