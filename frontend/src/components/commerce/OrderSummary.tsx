import React from "react";
import { formatINR, formatISTDate } from "@/lib/formatters";
import type { PurchaseOrderRecord } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";

export function OrderSummary({ order }: { order: PurchaseOrderRecord }) {
  return (
    <Card>
      <CardHeader
        title={`Order ${order.orderNumber}`}
        description={`From Quotation ${order.quotation.quotationNumber} • Created ${formatISTDate(order.createdAt)}`}
        action={
          <Badge
            tone={
              order.status === "DELIVERED"
                ? "green"
                : order.status === "CANCELLED" || order.status === "DISPUTED"
                  ? "red"
                  : "amber"
            }
          >
            {order.status.replace(/_/g, " ")}
          </Badge>
        }
      />
      <CardContent className="space-y-4 text-sm">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-xs text-millet-muted">Buyer Organization</p>
            <p className="font-semibold text-millet-ink">{order.buyerProfile.organizationName}</p>
            <p className="text-xs text-millet-muted">
              {order.buyerProfile.city}, {order.buyerProfile.state}
              {order.buyerProfile.gstin ? ` • GSTIN: ${order.buyerProfile.gstin}` : ""}
            </p>
          </div>
          <div>
            <p className="text-xs text-millet-muted">Supplier (Farmer / FPO)</p>
            <p className="font-semibold text-millet-ink">{order.farmerProfile.farmOrFpoName}</p>
            <p className="text-xs text-millet-muted">
              {order.farmerProfile.district}, {order.farmerProfile.state}
            </p>
          </div>
          <div>
            <p className="text-xs text-millet-muted">Delivery Destination</p>
            <p className="font-medium text-millet-ink">{order.deliveryAddress}</p>
            <p className="text-xs text-millet-muted">
              {order.deliveryCity}, {order.deliveryState} ({order.deliveryPinCode}) • Target:{" "}
              {formatISTDate(order.expectedDeliveryDate)}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-millet-border">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-millet-border bg-millet-cream-deep/60 uppercase text-millet-muted">
              <tr>
                <th className="px-3 py-2">Commodity</th>
                <th className="px-3 py-2">Batch</th>
                <th className="px-3 py-2">Quantity</th>
                <th className="px-3 py-2">Agreed Price</th>
                <th className="px-3 py-2 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-millet-border">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-3 py-2.5 font-semibold text-millet-ink">
                    {item.milletType} — {item.varietyName}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-millet-green">{item.batch.batchCode}</td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {item.quantity} {item.weightUnit} ({item.quantityKg} kg)
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">
                    {formatINR(Number(item.agreedUnitPriceInr))}/{item.weightUnit}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                    {formatINR(Number(item.lineTotalInr))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-millet-border bg-millet-cream/60 p-4 text-xs">
          <div>
            <span className="font-semibold text-millet-ink">Payment Record: </span>
            <Badge tone={order.paymentRecord?.status === "PAID" ? "green" : "neutral"}>
              {order.paymentRecord?.status || "NOT_INITIATED"}
            </Badge>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-millet-muted">
              Subtotal: {formatINR(Number(order.subtotalInr))} • Tax: {formatINR(Number(order.taxInr))}
            </p>
            <p className="text-base font-bold text-millet-green">
              Order Total: {formatINR(Number(order.totalAmountInr))}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
