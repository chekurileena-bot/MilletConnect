import React from "react";
import { Clock, MapPin } from "lucide-react";
import { formatISTDate } from "@/lib/formatters";
import type { ShipmentStatusHistoryItem, ShipmentTrackingEventItem } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/StateViews";

interface MergedTimelineEntry {
  id: string;
  kind: "STATUS" | "EVENT";
  title: string;
  description: string;
  location: string | null;
  actorLabel: string;
  timestamp: string;
}

export function ShipmentTimeline({
  statusHistory = [],
  trackingEvents = [],
}: {
  statusHistory: ShipmentStatusHistoryItem[];
  trackingEvents: ShipmentTrackingEventItem[];
}) {
  const entries: MergedTimelineEntry[] = [
    ...statusHistory.map((h) => ({
      id: `status-${h.id}`,
      kind: "STATUS" as const,
      title: h.previousStatus
        ? `${h.previousStatus.replace(/_/g, " ")} → ${h.newStatus.replace(/_/g, " ")}`
        : `Status: ${h.newStatus.replace(/_/g, " ")}`,
      description: h.remarks || "Status updated",
      location: h.location,
      actorLabel: `${h.updatedBy.fullName} (${h.updatedBy.role})`,
      timestamp: h.createdAt,
    })),
    ...trackingEvents.map((ev) => ({
      id: `event-${ev.id}`,
      kind: "EVENT" as const,
      title: ev.eventType.replace(/_/g, " "),
      description: ev.description,
      location: [ev.location, ev.city, ev.state].filter(Boolean).join(", "),
      actorLabel: `${ev.actor.fullName} (${ev.actor.role})`,
      timestamp: ev.occurredAt,
    })),
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return (
    <Card>
      <CardHeader
        title="Shipment Tracking & Status Timeline"
        description="Chronological audit trail recorded in Asia/Kolkata (IST)"
      />
      <CardContent>
        {entries.length === 0 ? (
          <EmptyState
            title="No tracking events recorded yet"
            description="Tracking updates and status transitions will appear here once dispatch begins."
          />
        ) : (
          <ol className="space-y-3 border-l-2 border-millet-green/30 pl-4">
            {entries.map((entry) => (
              <li key={entry.id} className="relative rounded-lg bg-millet-cream/40 p-3 text-xs">
                <span className="absolute -left-[22px] top-4 h-2.5 w-2.5 rounded-full bg-millet-green" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={entry.kind === "STATUS" ? "green" : "cream"}>
                      {entry.title}
                    </Badge>
                    <span className="text-millet-muted">{entry.actorLabel}</span>
                  </div>
                  <span className="flex items-center gap-1 text-[11px] text-millet-muted">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {formatISTDate(entry.timestamp)} IST
                  </span>
                </div>
                <p className="mt-1.5 text-millet-ink">{entry.description}</p>
                {entry.location && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-millet-muted">
                    <MapPin className="h-3 w-3 text-millet-green" aria-hidden="true" />
                    {entry.location}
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
