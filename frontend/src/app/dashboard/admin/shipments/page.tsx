"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Search, ShieldAlert, Truck, UserCheck } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getAdminNav } from "@/lib/role-nav";
import type { ShipmentExceptionItem, ShipmentRecord } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { ShipmentCard } from "@/components/logistics/ShipmentCard";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function AdminShipmentsPage() {
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [exceptions, setExceptions] = useState<ShipmentExceptionItem[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [assignmentFilter, setAssignmentFilter] = useState<"ALL" | "ASSIGNED" | "UNASSIGNED">("ALL");
  const [delayedOnly, setDelayedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shipRes, excRes] = await Promise.all([
        apiFetch<{ shipments: ShipmentRecord[] }>("/shipments"),
        apiFetch<{ exceptions: ShipmentExceptionItem[] }>("/shipments/exceptions"),
      ]);
      setShipments(shipRes.data.shipments);
      setExceptions(excRes.data.exceptions);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load admin logistics monitor."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    const unassigned = shipments.filter((s) => !s.logisticsProfileId && s.status !== "CANCELLED").length;
    const assigned = shipments.filter((s) => Boolean(s.logisticsProfileId)).length;
    const delayed = shipments.filter(
      (s) => s.isDelayed && !["DELIVERED", "CANCELLED", "RETURNED"].includes(s.status)
    ).length;
    const failures = shipments.filter((s) => s.status === "DELIVERY_FAILED").length;
    const unresolvedExceptions = exceptions.filter(
      (e) => e.status === "OPEN" || e.status === "UNDER_REVIEW"
    ).length;
    return {
      total: shipments.length,
      assigned,
      unassigned,
      delayed,
      failures,
      unresolvedExceptions,
    };
  }, [shipments, exceptions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shipments.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (assignmentFilter === "ASSIGNED" && !s.logisticsProfileId) return false;
      if (assignmentFilter === "UNASSIGNED" && Boolean(s.logisticsProfileId)) return false;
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
        s.destinationLabel.toLowerCase().includes(q) ||
        (s.logisticsProfile?.companyName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [shipments, search, statusFilter, assignmentFilter, delayedOnly]);

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Platform Logistics & Shipment Control"
        subtitle="Assign carriers, audit tracking timelines, monitor failures, and resolve exceptions"
        navItems={getAdminNav("/dashboard/admin/shipments")}
        verificationStatus="VERIFIED"
      >
        {loading && <LoadingState message="Loading platform shipments..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}
        {!loading && !error && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Total Shipments"
                value={metrics.total}
                hint={`${metrics.assigned} assigned • ${metrics.unassigned} unassigned`}
                icon={Truck}
              />
              <StatCard
                label="Awaiting Assignment"
                value={metrics.unassigned}
                hint="Requires carrier dispatch"
                icon={UserCheck}
              />
              <StatCard
                label="Delayed / Failed"
                value={`${metrics.delayed} / ${metrics.failures}`}
                hint="Delayed active • Delivery failures"
                icon={AlertTriangle}
              />
              <StatCard
                label="Open Exceptions"
                value={metrics.unresolvedExceptions}
                hint="Pending Admin resolution"
                icon={ShieldAlert}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-3">
                <div className="relative min-w-[220px] flex-1 max-w-sm">
                  <Search
                    className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-millet-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search shipment #, order #, farmer, buyer, carrier..."
                    aria-label="Search platform shipments"
                    className="w-full rounded-lg border border-millet-border bg-white py-2 pl-9 pr-3 text-sm text-millet-ink"
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                >
                  <option value="">All Statuses</option>
                  <option value="CREATED">Created</option>
                  <option value="PARTNER_ASSIGNED">Partner Assigned</option>
                  <option value="PICKUP_SCHEDULED">Pickup Scheduled</option>
                  <option value="PICKED_UP">Picked Up</option>
                  <option value="AT_ORIGIN_WAREHOUSE">At Origin Hub</option>
                  <option value="IN_TRANSIT">In Transit</option>
                  <option value="AT_DESTINATION_WAREHOUSE">At Dest Hub</option>
                  <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="DELIVERY_FAILED">Delivery Failed</option>
                  <option value="RETURN_INITIATED">Return Initiated</option>
                  <option value="RETURNED">Returned</option>
                </select>
                <select
                  aria-label="Filter by assignment"
                  value={assignmentFilter}
                  onChange={(e) =>
                    setAssignmentFilter(e.target.value as "ALL" | "ASSIGNED" | "UNASSIGNED")
                  }
                  className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                >
                  <option value="ALL">All Assignment States</option>
                  <option value="UNASSIGNED">Unassigned Only</option>
                  <option value="ASSIGNED">Assigned Only</option>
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

              <Link href="/dashboard/admin/shipment-exceptions">
                <Button size="sm" variant="outline">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  Exception Queue ({metrics.unresolvedExceptions})
                </Button>
              </Link>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon={<Truck className="h-6 w-6" aria-hidden="true" />}
                title="No matching shipments"
                description="Shipments created from bulk orders across the platform appear here."
              />
            ) : (
              <div className="space-y-3">
                {filtered.map((sh) => (
                  <ShipmentCard
                    key={sh.id}
                    shipment={sh}
                    href={`/dashboard/admin/shipments/${sh.id}`}
                    perspective="ADMIN"
                    actionLabel="Manage & Audit"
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
