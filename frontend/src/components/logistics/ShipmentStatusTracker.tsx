import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  RotateCcw,
  Truck,
  XCircle,
} from "lucide-react";
import type { ShipmentStatus, ShipmentStatusHistoryItem } from "@/types/auth";
import { Card, CardContent } from "@/components/ui/Card";

const FLOW_STEPS: { status: ShipmentStatus; label: string; optional?: boolean }[] = [
  { status: "CREATED", label: "Created" },
  { status: "PARTNER_ASSIGNED", label: "Partner Assigned" },
  { status: "PICKUP_SCHEDULED", label: "Pickup Scheduled" },
  { status: "PICKED_UP", label: "Picked Up" },
  { status: "AT_ORIGIN_WAREHOUSE", label: "Origin Hub", optional: true },
  { status: "IN_TRANSIT", label: "In Transit" },
  { status: "AT_DESTINATION_WAREHOUSE", label: "Dest. Hub", optional: true },
  { status: "OUT_FOR_DELIVERY", label: "Out for Delivery" },
  { status: "DELIVERED", label: "Delivered" },
];

export function ShipmentStatusTracker({
  status,
  statusHistory = [],
  isDelayed = false,
  delayReason,
  failureReason,
}: {
  status: ShipmentStatus;
  statusHistory?: ShipmentStatusHistoryItem[];
  isDelayed?: boolean;
  delayReason?: string | null;
  failureReason?: string | null;
}) {
  const visitedStatuses = new Set(statusHistory.map((h) => h.newStatus));
  visitedStatuses.add(status);

  const isTerminal =
    status === "DELIVERED" || status === "CANCELLED" || status === "RETURNED";
  const currentIdx = FLOW_STEPS.findIndex((s) => s.status === status);

  return (
    <Card>
      <CardContent className="space-y-4">
        {isDelayed && !isTerminal && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <span>Shipment Delayed</span>
              {delayReason && <p className="mt-0.5 font-normal">{delayReason}</p>}
            </div>
          </div>
        )}

        {status === "DELIVERY_FAILED" && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <span>Delivery Attempt Failed</span>
              {failureReason && <p className="mt-0.5 font-normal">Reason: {failureReason}</p>}
            </div>
          </div>
        )}

        {(status === "RETURN_INITIATED" || status === "RETURNED") && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            {status === "RETURN_INITIATED"
              ? "Return Initiated — Cargo is en route back to origin under Admin authorization."
              : "Shipment Returned — Cargo arrived at origin. Inventory adjustments require Admin approval."}
          </div>
        )}

        {status === "CANCELLED" && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
            <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Shipment Cancelled — Allocation returned to the purchase order balance.
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-9">
          {FLOW_STEPS.map((step, idx) => {
            const isCurrent = status === step.status;
            const visited = visitedStatuses.has(step.status);
            const completed =
              !isCurrent &&
              (visited ||
                (!step.optional &&
                  currentIdx > idx &&
                  status !== "CANCELLED"));

            return (
              <div
                key={step.status}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-medium ${
                  isCurrent
                    ? "border-millet-green bg-millet-green text-white shadow-sm"
                    : completed
                      ? "border-millet-green/30 bg-millet-sage-soft/70 text-millet-green"
                      : "border-millet-border bg-millet-cream/40 text-millet-muted"
                }`}
              >
                {isCurrent ? (
                  <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : completed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Circle className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
                )}
                <span>{step.label}</span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
