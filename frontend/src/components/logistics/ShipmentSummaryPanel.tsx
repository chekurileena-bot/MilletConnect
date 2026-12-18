import React from "react";
import { MapPin, Package, Truck } from "lucide-react";
import { formatISTDate } from "@/lib/formatters";
import type { ShipmentRecord } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { getShipmentStatusTone } from "./ShipmentCard";

export function ShipmentSummaryPanel({
  shipment,
  perspective,
}: {
  shipment: ShipmentRecord;
  perspective: "FARMER" | "BUYER" | "LOGISTICS_PARTNER" | "ADMIN";
}) {
  const deliveryProof = shipment.deliveryProofs?.find((p) => p.proofStage === "DELIVERY");

  return (
    <Card>
      <CardHeader
        title={`${shipment.shipmentNumber} • Order ${shipment.order.orderNumber}`}
        description={`Created ${formatISTDate(shipment.createdAt)} IST • ${Number(shipment.totalWeightKg).toLocaleString("en-IN")} kg`}
        action={
          <Badge tone={getShipmentStatusTone(shipment.status)}>
            {shipment.status.replace(/_/g, " ")}
          </Badge>
        }
      />
      <CardContent className="space-y-4 text-xs">
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-millet-border bg-millet-cream/40 p-3">
            <p className="flex items-center gap-1.5 font-semibold text-millet-muted">
              <MapPin className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
              Origin
            </p>
            <p className="mt-1 font-bold text-millet-ink">{shipment.originLabel}</p>
            <p className="text-millet-muted">
              {shipment.originDistrict}, {shipment.originState}
              {shipment.originPinCode ? ` (${shipment.originPinCode})` : ""}
            </p>
            {perspective !== "BUYER" && shipment.dispatchAddress && (
              <p className="mt-1 text-millet-ink">{shipment.dispatchAddress}</p>
            )}
          </div>

          <div className="rounded-lg border border-millet-border bg-millet-cream/40 p-3">
            <p className="flex items-center gap-1.5 font-semibold text-millet-muted">
              <MapPin className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
              Destination
            </p>
            <p className="mt-1 font-bold text-millet-ink">{shipment.destinationLabel}</p>
            <p className="text-millet-muted">
              {shipment.destinationCity}, {shipment.destinationState} ({shipment.destinationPinCode})
            </p>
            {shipment.deliveryAddress && (
              <p className="mt-1 text-millet-ink">{shipment.deliveryAddress}</p>
            )}
          </div>

          <div className="rounded-lg border border-millet-border bg-millet-cream/40 p-3">
            <p className="flex items-center gap-1.5 font-semibold text-millet-muted">
              <Truck className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
              Assigned Carrier &amp; SLA
            </p>
            {shipment.logisticsProfile ? (
              <>
                <p className="mt-1 font-bold text-millet-ink">
                  {shipment.logisticsProfile.companyName}
                </p>
                <p className="text-millet-muted">
                  Fleet: {shipment.logisticsProfile.fleetSize} •{" "}
                  {shipment.logisticsProfile.serviceStates.slice(0, 3).join(", ")}
                </p>
              </>
            ) : (
              <p className="mt-1 font-semibold text-amber-800">Pending Admin Assignment</p>
            )}
            {shipment.vehicleNumber && (
              <p className="mt-1 text-millet-ink">
                Vehicle: <strong>{shipment.vehicleNumber}</strong>
                {shipment.driverName ? ` • ${shipment.driverName}` : ""}
              </p>
            )}
            {shipment.ewayBillNumber && (
              <p className="text-millet-muted">E-Way Bill: {shipment.ewayBillNumber}</p>
            )}
          </div>
        </div>

        <div className="grid gap-3 rounded-lg border border-millet-border bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="text-millet-muted">Est. Pickup: </span>
            <strong>
              {shipment.estimatedPickupAt
                ? `${formatISTDate(shipment.estimatedPickupAt)} IST`
                : "Not scheduled"}
            </strong>
          </div>
          <div>
            <span className="text-millet-muted">Actual Pickup: </span>
            <strong>
              {shipment.actualPickupAt
                ? `${formatISTDate(shipment.actualPickupAt)} IST`
                : "Pending"}
            </strong>
          </div>
          <div>
            <span className="text-millet-muted">Est. Delivery: </span>
            <strong>
              {shipment.estimatedDeliveryAt
                ? `${formatISTDate(shipment.estimatedDeliveryAt)} IST`
                : "Not set"}
            </strong>
          </div>
          <div>
            <span className="text-millet-muted">Actual Delivery: </span>
            <strong>
              {shipment.actualDeliveryAt
                ? `${formatISTDate(shipment.actualDeliveryAt)} IST`
                : deliveryProof?.receiverName
                  ? `Received by ${deliveryProof.receiverName}`
                  : "Pending"}
            </strong>
          </div>
        </div>

        <div className="space-y-2">
          <h4 className="flex items-center gap-1.5 font-bold text-millet-ink">
            <Package className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
            Shipment Cargo Line Items
          </h4>
          <div className="divide-y divide-millet-border rounded-lg border border-millet-border">
            {shipment.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div>
                  <span className="font-semibold text-millet-ink">
                    {item.milletType} — {item.varietyName}
                  </span>
                  {item.batch?.batchCode && (
                    <span className="ml-2 text-millet-muted">Batch {item.batch.batchCode}</span>
                  )}
                </div>
                <div className="tabular-nums text-millet-ink">
                  Shipped:{" "}
                  <strong>
                    {item.quantity} {item.weightUnit} ({Number(item.quantityKg).toLocaleString("en-IN")} kg)
                  </strong>
                  {Number(item.deliveredQuantityKg) > 0 && (
                    <span className="ml-2 text-millet-green">
                      • Delivered: {Number(item.deliveredQuantityKg).toLocaleString("en-IN")} kg
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
