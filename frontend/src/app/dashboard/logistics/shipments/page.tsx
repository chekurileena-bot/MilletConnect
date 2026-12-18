"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, Navigation, Search, Truck } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getLogisticsNav } from "@/lib/role-nav";
import type { ShipmentRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { ShipmentCard } from "@/components/logistics/ShipmentCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

type LogisticsTab =
  | "ALL"
  | "NEW"
  | "AWAITING_PICKUP"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "DELAYED";

export default function LogisticsShipmentsPage() {
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [tab, setTab] = useState<LogisticsTab>("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadShipments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ shipments: ShipmentRecord[] }>("/shipments");
      setShipments(res.data.shipments);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load assigned shipments."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadShipments();
  }, [loadShipments]);

  const metrics = useMemo(() => {
    const newlyAssigned = shipments.filter((s) => s.status === "PARTNER_ASSIGNED").length;
    const awaitingPickup = shipments.filter((s) =>
      ["PARTNER_ASSIGNED", "PICKUP_SCHEDULED"].includes(s.status)
    ).length;
    const inTransit = shipments.filter((s) =>
      ["PICKED_UP", "AT_ORIGIN_WAREHOUSE", "IN_TRANSIT", "AT_DESTINATION_WAREHOUSE"].includes(
        s.status
      )
    ).length;
    const outForDelivery = shipments.filter((s) => s.status === "OUT_FOR_DELIVERY").length;
    const delivered = shipments.filter((s) => s.status === "DELIVERED").length;
    const delayed = shipments.filter(
      (s) => s.isDelayed && !["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status)
    ).length;
    return {
      total: shipments.length,
      newlyAssigned,
      awaitingPickup,
      inTransit,
      outForDelivery,
      delivered,
      delayed,
    };
  }, [shipments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shipments.filter((s) => {
      if (tab === "NEW" && s.status !== "PARTNER_ASSIGNED") return false;
      if (
        tab === "AWAITING_PICKUP" &&
        !["PARTNER_ASSIGNED", "PICKUP_SCHEDULED"].includes(s.status)
      ) {
        return false;
      }
      if (
        tab === "IN_TRANSIT" &&
        !["PICKED_UP", "AT_ORIGIN_WAREHOUSE", "IN_TRANSIT", "AT_DESTINATION_WAREHOUSE"].includes(
          s.status
        )
      ) {
        return false;
      }
      if (tab === "OUT_FOR_DELIVERY" && s.status !== "OUT_FOR_DELIVERY") return false;
      if (tab === "DELIVERED" && s.status !== "DELIVERED") return false;
      if (
        tab === "DELAYED" &&
        (!s.isDelayed || ["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status))
      ) {
        return false;
      }

      if (!q) return true;
      return (
        s.shipmentNumber.toLowerCase().includes(q) ||
        s.order.orderNumber.toLowerCase().includes(q) ||
        s.originDistrict.toLowerCase().includes(q) ||
        s.destinationCity.toLowerCase().includes(q) ||
        s.items.some((i) => i.varietyName.toLowerCase().includes(q))
      );
    });
  }, [shipments, tab, search]);

  const TABS: { key: LogisticsTab; label: string; count: number }[] = [
    { key: "ALL", label: "All Assigned", count: metrics.total },
    { key: "NEW", label: "Newly Assigned", count: metrics.newlyAssigned },
    { key: "AWAITING_PICKUP", label: "Awaiting Pickup", count: metrics.awaitingPickup },
    { key: "IN_TRANSIT", label: "In Transit", count: metrics.inTransit },
    { key: "OUT_FOR_DELIVERY", label: "Out for Delivery", count: metrics.outForDelivery },
    { key: "DELIVERED", label: "Delivered", count: metrics.delivered },
    { key: "DELAYED", label: "Delayed", count: metrics.delayed },
  ];

  return (
    <RoleGuard allowedRole="LOGISTICS_PARTNER">
      <DashboardShell
        title="Assigned Shipments & Dispatch Queue"
        subtitle="Manage pickup scheduling, transit checkpoints, proof uploads, and delivery confirmation"
        navItems={getLogisticsNav("/dashboard/logistics/shipments")}
      >
        {loading && <LoadingState message="Loading assigned shipments..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadShipments} />}
        {!loading && !error && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Assigned Total" value={metrics.total} icon={Truck} />
              <StatCard
                label="Awaiting Pickup"
                value={metrics.awaitingPickup}
                hint={`${metrics.newlyAssigned} newly assigned`}
                icon={ClipboardList}
              />
              <StatCard
                label="In Transit / OFD"
                value={metrics.inTransit + metrics.outForDelivery}
                icon={Navigation}
              />
              <StatCard
                label="Completed / Delayed"
                value={`${metrics.delivered} / ${metrics.delayed}`}
                icon={metrics.delayed > 0 ? AlertTriangle : CheckCircle2}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      tab === t.key
                        ? "border-millet-green bg-millet-green text-white"
                        : "border-millet-border bg-white text-millet-ink hover:bg-millet-cream"
                    }`}
                  >
                    {t.label} ({t.count})
                  </button>
                ))}
              </div>

              <div className="relative min-w-[220px] max-w-xs flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-millet-muted"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search shipment #, city, variety..."
                  aria-label="Search assigned shipments"
                  className="w-full rounded-lg border border-millet-border bg-white py-2 pl-9 pr-3 text-sm text-millet-ink"
                />
              </div>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={<Truck className="h-6 w-6" aria-hidden="true" />}
                title="No assigned shipments in this view"
                description="Shipments actively assigned to your verified logistics profile appear here."
              />
            ) : (
              <div className="space-y-3">
                {filtered.map((sh) => (
                  <ShipmentCard
                    key={sh.id}
                    shipment={sh}
                    href={`/dashboard/logistics/shipments/${sh.id}`}
                    perspective="LOGISTICS_PARTNER"
                    actionLabel="Manage Dispatch"
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
