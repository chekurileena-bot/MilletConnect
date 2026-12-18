"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, Download, ShoppingBag } from "lucide-react";
import { apiDownloadBlob, apiFetch, ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { INDIAN_STATES } from "@/lib/constants";
import { formatINR, formatISTDate } from "@/lib/formatters";
import type { QuotationItem } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";

export function QuotationCard({
  quotation,
  onOrderCreated,
}: {
  quotation: QuotationItem;
  onOrderCreated?: (orderId: string) => void;
}) {
  const { user } = useAuth();
  const [downloading, setDownloading] = useState(false);
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState(
    user?.buyerProfile?.addressLine || ""
  );
  const [deliveryCity, setDeliveryCity] = useState(user?.buyerProfile?.city || "Bengaluru");
  const [deliveryState, setDeliveryState] = useState(user?.buyerProfile?.state || "Karnataka");
  const [deliveryPinCode, setDeliveryPinCode] = useState(user?.buyerProfile?.pinCode || "560038");
  const [deliveryInstructions, setDeliveryInstructions] = useState("");
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [placing, setPlacing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleDownloadPdf() {
    setErr(null);
    setDownloading(true);
    try {
      const { blob, filename } = await apiDownloadBlob(`/quotations/${quotation.id}/pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to download quotation PDF.");
    } finally {
      setDownloading(false);
    }
  }

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setPlacing(true);
    try {
      const res = await apiFetch<{ order: { id: string } }>("/orders", {
        method: "POST",
        body: JSON.stringify({
          quotationId: quotation.id,
          deliveryAddress,
          deliveryCity,
          deliveryState,
          deliveryPinCode,
          deliveryInstructions,
          expectedDeliveryDate,
        }),
      });
      setShowOrderForm(false);
      onOrderCreated?.(res.data.order.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to place bulk order.");
    } finally {
      setPlacing(false);
    }
  }

  const canPlaceOrder =
    user?.role === "BUYER" &&
    quotation.status === "ACCEPTED" &&
    !quotation.purchaseOrder;

  return (
    <Card>
      <CardHeader
        title={`${quotation.quotationNumber} — ${quotation.cropListing?.title ?? "Millet Quotation"}`}
        description={`Batch: ${quotation.batch?.batchCode ?? "—"} • Valid until ${formatISTDate(quotation.validUntil)}`}
        action={
          <Badge tone={quotation.status === "CONVERTED_TO_ORDER" ? "green" : "amber"}>
            {quotation.status.replace(/_/g, " ")}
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

        <div className="grid gap-3 text-xs sm:grid-cols-4">
          <div>
            <span className="block text-millet-muted">Agreed Quantity</span>
            <strong className="text-millet-ink tabular-nums">
              {quotation.quantity} {quotation.weightUnit} ({quotation.quantityKg} kg)
            </strong>
          </div>
          <div>
            <span className="block text-millet-muted">Agreed Unit Price</span>
            <strong className="text-millet-ink tabular-nums">
              {formatINR(Number(quotation.agreedPricePerUnitInr))}/{quotation.weightUnit}
            </strong>
          </div>
          <div>
            <span className="block text-millet-muted">Total Amount</span>
            <strong className="text-sm text-millet-green tabular-nums">
              {formatINR(Number(quotation.totalAmountInr))}
            </strong>
          </div>
          <div>
            <span className="block text-millet-muted">Parties</span>
            <strong className="text-millet-ink">
              {quotation.farmerProfile?.farmOrFpoName} → {quotation.buyerProfile?.organizationName}
            </strong>
          </div>
        </div>

        <p className="text-xs text-millet-muted">{quotation.deliveryTerms}</p>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" isLoading={downloading} onClick={handleDownloadPdf}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download PDF
          </Button>
          {canPlaceOrder && (
            <Button size="sm" onClick={() => setShowOrderForm((p) => !p)}>
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              {showOrderForm ? "Cancel Order Form" : "Place Bulk Order"}
            </Button>
          )}
          {quotation.purchaseOrder && (
            <Link
              href={
                user?.role === "BUYER"
                  ? `/dashboard/buyer/orders/${quotation.purchaseOrder.id}`
                  : user?.role === "FARMER"
                    ? `/dashboard/farmer/orders/${quotation.purchaseOrder.id}`
                    : "/dashboard/admin/orders"
              }
            >
              <Button size="sm" variant="secondary">
                View Order {quotation.purchaseOrder.orderNumber}
              </Button>
            </Link>
          )}
        </div>

        {showOrderForm && (
          <form
            onSubmit={handlePlaceOrder}
            className="space-y-3 rounded-xl border border-millet-green/25 bg-millet-cream/60 p-4"
          >
            <p className="text-xs font-bold text-millet-ink">
              Confirm Delivery Details &amp; Reserve Inventory
            </p>
            <Input
              label="Delivery Street / Warehouse Address"
              name="deliveryAddress"
              required
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                label="City"
                name="deliveryCity"
                required
                value={deliveryCity}
                onChange={(e) => setDeliveryCity(e.target.value)}
              />
              <Select
                label="State"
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
                label="PIN Code"
                name="deliveryPinCode"
                maxLength={6}
                required
                value={deliveryPinCode}
                onChange={(e) => setDeliveryPinCode(e.target.value.replace(/\D/g, ""))}
              />
              <Input
                label="Expected Delivery"
                name="expectedDeliveryDate"
                type="date"
                required
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              />
            </div>
            <Input
              label="Delivery Instructions (Optional)"
              name="deliveryInstructions"
              value={deliveryInstructions}
              onChange={(e) => setDeliveryInstructions(e.target.value)}
            />
            <Button type="submit" size="sm" isLoading={placing}>
              Confirm Bulk Order ({formatINR(Number(quotation.totalAmountInr))})
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
