import React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Clock, MapPin, ShieldAlert, Truck } from "lucide-react";
import { formatISTDate } from "@/lib/formatters";
import type { ShipmentRecord, ShipmentStatus } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

export function getShipmentStatusTone(
  status: ShipmentStatus
): "green" | "amber" | "red" | "neutral" {
  switch (status) {
    case "DELIVERED":
      return "green";
    case "DELIVERY_FAILED":
    case "CANCELLED":
      return "red";
    case "RETURN_INITIATED":
    case "RETURNED":
    case "PICKUP_SCHEDULED":
    case "OUT_FOR_DELIVERY":
      return "amber";
    case "PICKED_UP":
    case "AT_ORIGIN_WAREHOUSE":
    case "IN_TRANSIT":
    case "AT_DESTINATION_WAREHOUSE":
    case "PARTNER_ASSIGNED":
      return "green";
    default:
      return "neutral";
  }
}

export function ShipmentCard({
  shipment,
  href,
  perspective,
  actionLabel = "Track Shipment",
}: {
  shipment: ShipmentRecord;
  href: string;
  perspective: "FARMER" | "BUYER" | "LOGISTICS_PARTNER" | "ADMIN";
  actionLabel?: string;
}) {
  const isTerminal =
    shipment.status === "DELIVERED" ||
    shipment.status === "CANCELLED" ||
    shipment.status === "RETURNED";
  const showDelayed = shipment.isDelayed && !isTerminal;
  const openExceptions = (shipment.exceptions ?? []).filter(
    (e) => e.status === "OPEN" || e.status === "UNDER_REVIEW"
  ).length;

  return (
    <div className="rounded-xl border border-millet-border bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-millet-ink">{shipment.shipmentNumber}</span>
            <span className="text-xs text-millet-muted">
              Order {shipment.order.orderNumber}
            </span>
            <Badge tone={getShipmentStatusTone(shipment.status)}>
              {shipment.status.replace(/_/g, " ")}
            </Badge>
            {showDelayed && (
              <Badge tone="red">
                <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />
                Delayed
              </Badge>
            )}
            {openExceptions > 0 && (
              <Badge tone="amber">
                <ShieldAlert className="mr-1 h-3 w-3" aria-hidden="true" />
                {openExceptions} Open Exception{openExceptions > 1 ? "s" : ""}
              </Badge>
            )}
          </div>

          <p className="flex flex-wrap items-center gap-1.5 text-xs text-millet-muted">
            <MapPin className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
            <span>
              {shipment.originLabel} ({shipment.originDistrict}, {shipment.originState})
            </span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
            <span>
              {shipment.destinationLabel} ({shipment.destinationCity}, {shipment.destinationState})
            </span>
          </p>
        </div>

        <Link href={href}>
          <Button size="sm" variant="secondary">
            {actionLabel}
          </Button>
        </Link>
      </div>

      <div className="mt-3 grid gap-2 border-t border-millet-border/70 pt-3 text-xs text-millet-ink sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className="text-millet-muted">Cargo &amp; Weight: </span>
          <strong className="tabular-nums">
            {shipment.items.map((i) => `${i.varietyName} (${i.quantity} ${i.weightUnit})`).join(", ")} •{" "}
            {Number(shipment.totalWeightKg).toLocaleString("en-IN")} kg
          </strong>
        </div>

        <div className="flex items-center gap-1">
          <Truck className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
          <span className="text-millet-muted">Carrier: </span>
          <strong>{shipment.logisticsProfile?.companyName ?? "Unassigned"}</strong>
        </div>

        <div className="flex items-center gap-1">
          <Clock className="h-3.5 w-3.5 text-millet-muted" aria-hidden="true" />
          <span className="text-millet-muted">
            {shipment.actualPickupAt ? "Picked Up: " : "Est. Pickup: "}
          </span>
          <span>
            {shipment.actualPickupAt
              ? `${formatISTDate(shipment.actualPickupAt)} IST`
              : shipment.estimatedPickupAt
                ? `${formatISTDate(shipment.estimatedPickupAt)} IST`
                : "Not scheduled"}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <Clock className="h-3.5 w-3.5 text-millet-muted" aria-hidden="true" />
          <span className="text-millet-muted">
            {shipment.actualDeliveryAt ? "Delivered: " : "Est. Delivery: "}
          </span>
          <span>
            {shipment.actualDeliveryAt
              ? `${formatISTDate(shipment.actualDeliveryAt)} IST`
              : shipment.estimatedDeliveryAt
                ? `${formatISTDate(shipment.estimatedDeliveryAt)} IST`
                : "Pending ETA"}
          </span>
        </div>
      </div>

      {perspective === "ADMIN" && !shipment.logisticsProfile && shipment.status === "CREATED" && (
        <p className="mt-2 text-[11px] font-medium text-amber-700">
          Action required: Assign a verified logistics partner to initiate pickup.
        </p>
      )}
    </div>
  );
}
