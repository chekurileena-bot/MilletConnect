import React from "react";
import { AlertCircle, CheckCircle2, Clock, PauseCircle, RefreshCw, XCircle } from "lucide-react";
import type { EarningEligibilityStatus, SettlementRecordItem, SettlementStatus } from "@/types/auth";
import { formatISTDate } from "@/lib/formatters";
import { Badge } from "@/components/ui/Badge";

export function SettlementStatusBadge({ status }: { status: SettlementStatus }) {
  switch (status) {
    case "COMPLETED":
      return (
        <Badge tone="green" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>
          Payout Completed
        </Badge>
      );
    case "APPROVED":
      return (
        <Badge tone="gold" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>
          Approved for Payout
        </Badge>
      );
    case "PROCESSING":
      return (
        <Badge tone="amber" icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}>
          Processing Payout
        </Badge>
      );
    case "PENDING":
      return (
        <Badge tone="cream" icon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}>
          Pending Review
        </Badge>
      );
    case "ON_HOLD":
      return (
        <Badge tone="amber" icon={<PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
          On Hold
        </Badge>
      );
    case "FAILED":
    case "REJECTED":
      return (
        <Badge tone="red" icon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
          {status === "REJECTED" ? "Rejected" : "Payout Failed"}
        </Badge>
      );
    case "CANCELLED":
      return (
        <Badge tone="neutral" icon={<AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
          Cancelled
        </Badge>
      );
  }
}

export function EarningStatusBadge({ status }: { status: EarningEligibilityStatus }) {
  switch (status) {
    case "ELIGIBLE":
      return <Badge tone="green">Eligible</Badge>;
    case "SETTLED":
      return <Badge tone="green">Settled</Badge>;
    case "RESERVED_IN_SETTLEMENT":
      return <Badge tone="gold">Reserved in Settlement</Badge>;
    case "PENDING_ELIGIBILITY":
      return <Badge tone="cream">Pending Delivery</Badge>;
    case "BLOCKED_DISPUTE":
    case "BLOCKED_REFUND":
      return <Badge tone="amber">{status.replace(/_/g, " ")}</Badge>;
    case "REVERSED":
      return <Badge tone="red">Reversed</Badge>;
  }
}

export function SettlementStatusTimeline({ settlement }: { settlement: SettlementRecordItem }) {
  const steps = [
    {
      label: "Created",
      done: true,
      at: settlement.createdAt,
      failed: false,
    },
    {
      label:
        settlement.settlementStatus === "REJECTED"
          ? "Rejected"
          : settlement.settlementStatus === "ON_HOLD"
            ? "On Hold"
            : "Approved",
      done:
        settlement.approvedAt !== null ||
        Boolean(settlement.rejectedAt) ||
        settlement.settlementStatus === "ON_HOLD",
      failed: settlement.settlementStatus === "REJECTED" || settlement.settlementStatus === "ON_HOLD",
      at: settlement.approvedAt ?? settlement.rejectedAt ?? null,
    },
    {
      label: "Payout Dispatched",
      done:
        settlement.submittedAt !== null ||
        settlement.settlementStatus === "PROCESSING" ||
        settlement.settlementStatus === "COMPLETED" ||
        settlement.settlementStatus === "FAILED",
      failed: false,
      at: settlement.submittedAt ?? null,
    },
    {
      label: settlement.settlementStatus === "FAILED" ? "Payout Failed" : "UTR Settled",
      done: settlement.settlementStatus === "COMPLETED" || settlement.settlementStatus === "FAILED",
      failed: settlement.settlementStatus === "FAILED",
      at: settlement.completedAt ?? null,
    },
  ];

  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-4">
      {steps.map((s, idx) => (
        <div
          key={idx}
          className={`rounded-lg border px-2.5 py-2 text-[11px] ${
            s.failed
              ? "border-red-200 bg-red-50/70 text-red-800"
              : s.done
                ? "border-emerald-200 bg-emerald-50/60 text-millet-green-dark"
                : "border-millet-border bg-millet-cream/50 text-millet-muted"
          }`}
        >
          <p className="font-semibold">{s.label}</p>
          <p className="mt-0.5 text-[10px] opacity-85">
            {s.at ? formatISTDate(s.at) : s.done ? "Completed" : "Pending"}
          </p>
        </div>
      ))}
    </div>
  );
}
