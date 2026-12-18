import React from "react";
import { AlertCircle, CheckCircle2, Clock, RefreshCw, XCircle } from "lucide-react";
import type { RefundRecordItem, RefundStatus } from "@/types/auth";
import { formatISTDate } from "@/lib/formatters";
import { Badge } from "@/components/ui/Badge";

export function RefundStatusBadge({ status }: { status: RefundStatus }) {
  switch (status) {
    case "PROCESSED":
      return (
        <Badge tone="green" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>
          Refund Processed
        </Badge>
      );
    case "APPROVED":
      return (
        <Badge tone="gold" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>
          Approved (Ready to Execute)
        </Badge>
      );
    case "PROCESSING":
      return (
        <Badge tone="amber" icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}>
          Processing at Gateway
        </Badge>
      );
    case "PENDING_APPROVAL":
    case "CREATED":
      return (
        <Badge tone="cream" icon={<Clock className="h-3.5 w-3.5" aria-hidden="true" />}>
          Pending Admin Approval
        </Badge>
      );
    case "REJECTED":
    case "FAILED":
      return (
        <Badge tone="red" icon={<XCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
          {status === "REJECTED" ? "Rejected" : "Gateway Failed"}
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

export function RefundStatusTimeline({ refund }: { refund: RefundRecordItem }) {
  const steps = [
    {
      label: "Requested",
      done: true,
      at: refund.requestedAt,
    },
    {
      label:
        refund.refundStatus === "REJECTED"
          ? "Rejected"
          : refund.refundStatus === "CANCELLED"
            ? "Cancelled"
            : "Admin Approved",
      done:
        refund.approvedAt !== null ||
        refund.rejectedAt !== null ||
        refund.refundStatus === "CANCELLED",
      failed: refund.refundStatus === "REJECTED",
      at: refund.approvedAt ?? refund.rejectedAt ?? null,
    },
    {
      label: "Gateway Submitted",
      done:
        refund.submittedAt !== null ||
        refund.refundStatus === "PROCESSING" ||
        refund.refundStatus === "PROCESSED" ||
        refund.refundStatus === "FAILED",
      at: refund.submittedAt ?? null,
    },
    {
      label: refund.refundStatus === "FAILED" ? "Gateway Failed" : "Refund Settled",
      done: refund.refundStatus === "PROCESSED" || refund.refundStatus === "FAILED",
      failed: refund.refundStatus === "FAILED",
      at: refund.processedAt ?? null,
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
