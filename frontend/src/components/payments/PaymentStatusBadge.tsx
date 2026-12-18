import React from "react";
import { AlertCircle, CheckCircle2, Clock, CreditCard, XCircle } from "lucide-react";
import type { PaymentStatus } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  switch (status) {
    case "CAPTURED":
      return (
        <Badge tone="green" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>
          Payment Captured
        </Badge>
      );
    case "AUTHORIZED":
      return (
        <Badge tone="gold" icon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}>
          Authorized (Pending Capture)
        </Badge>
      );
    case "PENDING":
    case "CREATED":
      return (
        <Badge tone="amber" icon={<CreditCard className="h-3.5 w-3.5" aria-hidden="true" />}>
          {status === "CREATED" ? "Initiated" : "Pending Verification"}
        </Badge>
      );
    case "PARTIALLY_REFUNDED":
    case "REFUNDED":
      return (
        <Badge tone="cream" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>
          {status.replace(/_/g, " ")}
        </Badge>
      );
    case "FAILED":
      return (
        <Badge tone="red" icon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
          Payment Failed
        </Badge>
      );
    case "CANCELLED":
    case "EXPIRED":
      return (
        <Badge tone="neutral" icon={<AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
          {status}
        </Badge>
      );
  }
}
