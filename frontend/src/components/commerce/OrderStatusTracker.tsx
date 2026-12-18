import React from "react";
import { AlertTriangle, CheckCircle2, Circle, XCircle } from "lucide-react";
import type { OrderStatus } from "@/types/auth";
import { Card, CardContent } from "@/components/ui/Card";

const FLOW_STEPS: { status: OrderStatus; label: string }[] = [
  { status: "PENDING_CONFIRMATION", label: "Pending Confirmation" },
  { status: "CONFIRMED", label: "Confirmed" },
  { status: "PROCESSING", label: "Processing" },
  { status: "READY_FOR_DISPATCH", label: "Ready for Dispatch" },
  { status: "DISPATCHED", label: "Dispatched" },
  { status: "IN_TRANSIT", label: "In Transit" },
  { status: "DELIVERED", label: "Delivered" },
];

export function OrderStatusTracker({ status }: { status: OrderStatus }) {
  const currentIdx = FLOW_STEPS.findIndex((s) => s.status === status);

  return (
    <Card>
      <CardContent className="space-y-4">
        {status === "CANCELLED" && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
            <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Order Cancelled — Reserved batch inventory has been restored.
          </div>
        )}
        {status === "DISPUTED" && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            Order Under Dispute — Admin compliance review in progress.
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-7">
          {FLOW_STEPS.map((step, idx) => {
            const done = currentIdx >= idx && status !== "CANCELLED";
            return (
              <div
                key={step.status}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-medium ${
                  done
                    ? "border-millet-green/30 bg-millet-sage-soft/70 text-millet-green"
                    : "border-millet-border bg-millet-cream/40 text-millet-muted"
                }`}
              >
                {done ? (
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
