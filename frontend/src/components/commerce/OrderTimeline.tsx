import React from "react";
import { formatISTDate } from "@/lib/formatters";
import type { OrderStatusHistoryItem } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";

export function OrderTimeline({ history }: { history: OrderStatusHistoryItem[] }) {
  return (
    <Card>
      <CardHeader title="Order Status Timeline" description="Immutable audit trail of status transitions (IST)" />
      <CardContent>
        <ol className="space-y-3">
          {history.map((item) => (
            <li key={item.id} className="border-l-2 border-millet-green/30 pl-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      item.newStatus === "DELIVERED"
                        ? "green"
                        : item.newStatus === "CANCELLED" || item.newStatus === "DISPUTED"
                          ? "red"
                          : "amber"
                    }
                  >
                    {item.newStatus.replace(/_/g, " ")}
                  </Badge>
                  <span className="text-millet-muted">
                    {item.previousStatus ? `${item.previousStatus} → ` : ""}
                    {item.updatedBy.fullName} ({item.updatedBy.role})
                  </span>
                </div>
                <span className="text-[11px] text-millet-muted">{formatISTDate(item.createdAt)}</span>
              </div>
              {item.remarks && <p className="mt-1 text-millet-ink">{item.remarks}</p>}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
