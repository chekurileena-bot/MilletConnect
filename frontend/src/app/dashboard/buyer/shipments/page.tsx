"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, PackageCheck, Search, Truck } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getBuyerNav } from "@/lib/role-nav";
import type { ShipmentRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { ShipmentCard } from "@/components/logistics/ShipmentCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function BuyerShipmentsPage() {
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [delayedOnly, setDelayedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadShipments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ shipments: ShipmentRecord[] }>("/shipments");
      setShipments(res.data.shipments);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load shipments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadShipments();
  }, [loadShipments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shipments.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (
        delayedOnly &&
        (!s.isDelayed || ["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.shipmentNumber.toLowerCase().includes(q) ||
        s.order.orderNumber.toLowerCase().includes(q) ||
        s.originLabel.toLowerCase().includes(q) ||
        s.originState.toLowerCase().includes(q) ||
        s.items.some((i) => i.varietyName.toLowerCase().includes(q))
      );
    });
  }, [shipments, search, statusFilter, delayedOnly]);

  const inTransitCount = shipments.filter((s) =>
    ["PICKED_UP", "AT_ORIGIN_WAREHOUSE", "IN_TRANSIT", "AT_DESTINATION_WAREHOUSE", "OUT_FOR_DELIVERY"].includes(
      s.status
    )
  ).length;
  const deliveredCount = shipments.filter((s) => s.status === "DELIVERED").length;
  const delayedCount = shipments.filter(
    (s) => s.isDelayed && !["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status)
  ).length;

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Inbound Bulk Shipments"
        subtitle="Track carrier schedules, transit milestones, POD receipts, and delivery alerts"
        navItems={getBuyerNav("/dashboard/buyer/shipments")}
      >
        {loading && <LoadingState message="Loading your inbound shipments..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadShipments} />}
        {!loading && !error && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Total Shipments" value={shipments.length} icon={Truck} />
              <StatCard label="In Transit" value={inTransitCount} icon={PackageCheck} />
              <StatCard label="Delivered" value={deliveredCount} icon={CheckCircle2} />
              <StatCard label="Delayed Alerts" value={delayedCount} icon={AlertTriangle} />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-millet-muted"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search shipment #, order #, supplier, variety..."
                  aria-label="Search shipments"
                  className="w-full rounded-lg border border-millet-border bg-white py-2 pl-9 pr-3 text-sm text-millet-ink"
                />
              </div>
              <select
                aria-label="Filter shipments by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
              >
                <option value="">All Statuses</option>
                <option value="CREATED">Created</option>
                <option value="PARTNER_ASSIGNED">Partner Assigned</option>
                <option value="PICKUP_SCHEDULED">Pickup Scheduled</option>
                <option value="PICKED_UP">Picked Up</option>
                <option value="IN_TRANSIT">In Transit</option>
                <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                <option value="DELIVERED">Delivered</option>
                <option value="DELIVERY_FAILED">Delivery Failed</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-millet-ink">
                <input
                  type="checkbox"
                  checked={delayedOnly}
                  onChange={(e) => setDelayedOnly(e.target.checked)}
                  className="rounded border-millet-border"
                />
                Delayed Only
              </label>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={<Truck className="h-6 w-6" aria-hidden="true" />}
                title="No inbound shipments found"
                description="Shipments dispatched for your confirmed bulk orders appear here."
              />
            ) : (
              <div className="space-y-3">
                {filtered.map((sh) => (
                  <ShipmentCard
                    key={sh.id}
                    shipment={sh}
                    href={`/dashboard/buyer/shipments/${sh.id}`}
                    perspective="BUYER"
                    actionLabel="Track & View POD"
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
