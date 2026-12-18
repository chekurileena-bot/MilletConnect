import React from "react";
import { Clock } from "lucide-react";
import { formatISTDate } from "@/lib/formatters";
import type { VerificationHistoryItem } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/StateViews";

export function VerificationTimeline({
  history,
}: {
  history: VerificationHistoryItem[];
}) {
  return (
    <Card>
      <CardHeader
        title="Verification History"
        description="Chronological audit trail of submissions and admin compliance reviews (IST)"
      />
      <CardContent>
        {history.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-6 w-6" aria-hidden="true" />}
            title="No verification activity yet"
            description="Submission and review milestones will appear here once submitted."
          />
        ) : (
          <ol className="space-y-4">
            {history.map((item) => (
              <li
                key={item.id}
                className="relative border-l-2 border-millet-green/30 pl-4 pb-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        item.newStatus === "VERIFIED"
                          ? "green"
                          : item.newStatus === "REJECTED"
                            ? "red"
                            : "amber"
                      }
                    >
                      {item.action.replace(/_/g, " ")}
                    </Badge>
                    <span className="text-xs text-millet-muted">
                      {item.previousStatus} → {item.newStatus}
                    </span>
                  </div>
                  <span className="text-xs text-millet-muted">{formatISTDate(item.createdAt)}</span>
                </div>
                {item.reason && (
                  <p className="mt-1.5 text-sm font-medium text-millet-ink">
                    Reason: {item.reason}
                  </p>
                )}
                {item.notes && <p className="mt-1 text-xs text-millet-muted">{item.notes}</p>}
                {item.reviewer && (
                  <p className="mt-1 text-[11px] text-millet-muted">
                    Reviewed by: {item.reviewer.fullName}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
