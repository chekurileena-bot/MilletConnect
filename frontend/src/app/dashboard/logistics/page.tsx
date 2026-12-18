"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ClipboardList,
  LayoutDashboard,
  MapPin,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiFetch, ApiClientError } from "@/lib/api";
import { PLATFORM_IMAGES } from "@/lib/millet-images";
import type { LogisticsProfile } from "@/types/auth";
import { AgriImage } from "@/components/ui/AgriImage";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

interface AssignedShipmentRow {
  id: string;
  shipmentNumber: string;
  status: string;
  originLabel: string;
  originDistrict: string;
  originState: string;
  destinationLabel: string;
  destinationCity: string;
  destinationState: string;
  totalWeightKg: string | number;
  weightUnit: string;
  isDelayed: boolean;
  order?: { orderNumber: string };
}

interface LogisticsDashboardData {
  role: "LOGISTICS_PARTNER";
  profile: LogisticsProfile | null;
  summary: {
    totalAssignedShipments?: number;
    newlyAssignedShipments?: number;
    awaitingPickupShipments?: number;
    assignedPickups: number;
    inTransitShipments: number;
    deliveredShipments?: number;
    completedDeliveries: number;
    delayedShipments?: number;
    onTimeRatePercent: number;
  };
  assignedShipments?: AssignedShipmentRow[];
  phaseNotice: string;
}

const LOGISTICS_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/logistics", icon: LayoutDashboard, active: true },
  { label: "Onboarding & KYC", href: "/dashboard/logistics/onboarding", icon: ShieldCheck },
  { label: "Shipments", href: "/dashboard/logistics/shipments", icon: Truck },
];

export default function LogisticsDashboardPage() {
  const [data, setData] = useState<LogisticsDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<LogisticsDashboardData>("/dashboard/logistics");
      setData(res.data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load logistics dashboard."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <RoleGuard allowedRole="LOGISTICS_PARTNER">
      <DashboardShell
        title="Logistics Partner Workspace"
        subtitle={
          data?.profile
            ? `${data.profile.companyName} • Fleet Size: ${data.profile.fleetSize} vehicles`
            : "Coordinate farm-gate millet pickups, transit milestones, and Proof of Delivery"
        }
        navItems={LOGISTICS_NAV}
        verificationStatus={data?.profile?.verificationStatus}
      >
        {loading && <LoadingState message="Loading logistics dispatch workspace..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadDashboard} />}
        {!loading && !error && data && (
          <div className="space-y-6">
            <Card className="overflow-hidden border-millet-green/20">
              <div className="grid items-center gap-5 sm:grid-cols-12">
                <div className="relative h-36 w-full sm:col-span-4 sm:h-full sm:min-h-[140px]">
                  <AgriImage
                    src={PLATFORM_IMAGES.logisticsTransport.src}
                    alt={PLATFORM_IMAGES.logisticsTransport.alt}
                  />
                </div>
                <div className="flex flex-col justify-between gap-3 p-5 sm:col-span-8">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-millet-green">
                      Fleet &amp; Rural Pickup Dispatch
                    </p>
                    <h2 className="mt-0.5 text-lg font-bold text-millet-ink">
                      {data.profile?.companyName || "Logistics Operations"}
                    </h2>
                    <p className="mt-1 text-xs text-millet-muted">{data.phaseNotice}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href="/dashboard/logistics/shipments">
                      <Button size="sm">Open Shipment Console</Button>
                    </Link>
                    <Link href="/dashboard/logistics/onboarding">
                      <Button size="sm" variant="outline">
                        Fleet &amp; KYC Profile
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Assigned Pickups"
                value={data.summary.assignedPickups}
                hint="Farm-gate dispatches"
                icon={ClipboardList}
              />
              <StatCard
                label="In-Transit Shipments"
                value={data.summary.inTransitShipments}
                hint="Active routes"
                icon={Truck}
              />
              <StatCard
                label="Completed Deliveries"
                value={data.summary.completedDeliveries}
                hint="With POD verified"
                icon={CheckCircle2}
              />
              <StatCard
                label="On-Time Delivery"
                value={`${data.summary.onTimeRatePercent}%`}
                hint="IST SLA tracking"
                icon={MapPin}
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader
                  title="Assigned Bulk Shipments"
                  description="Farm-to-buyer pickup schedules and POD uploads appear here."
                />
                <CardContent>
                  {data.assignedShipments && data.assignedShipments.length > 0 ? (
                    <div className="space-y-3">
                      {data.assignedShipments.map((sh) => (
                        <div
                          key={sh.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-millet-border bg-millet-cream/40 px-4 py-3 text-sm"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-millet-ink">
                                {sh.shipmentNumber}
                              </span>
                              {sh.order?.orderNumber && (
                                <span className="text-xs text-millet-muted">
                                  ({sh.order.orderNumber})
                                </span>
                              )}
                              <Badge tone={sh.isDelayed ? "amber" : "green"}>
                                {sh.status.replace(/_/g, " ")}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs text-millet-muted">
                              {sh.originDistrict}, {sh.originState} → {sh.destinationCity},{" "}
                              {sh.destinationState} • {Number(sh.totalWeightKg).toLocaleString("en-IN")} kg
                            </p>
                          </div>
                          <Link href={`/dashboard/logistics/shipments/${sh.id}`}>
                            <Button size="sm" variant="secondary">
                              Manage Dispatch
                            </Button>
                          </Link>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<Truck className="h-6 w-6" aria-hidden="true" />}
                      title="No shipments assigned yet"
                      description="Complete your fleet & vehicle compliance onboarding so your partner profile stays verified."
                      action={
                        <Link href="/dashboard/logistics/onboarding">
                          <Button size="sm">Manage Onboarding &amp; KYC</Button>
                        </Link>
                      }
                    />
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Fleet & Coverage" description="Verified transport profile" />
                <CardContent className="space-y-3 text-sm">
                  {data.profile ? (
                    <>
                      <div>
                        <p className="text-xs text-millet-muted">Company</p>
                        <p className="font-semibold text-millet-ink">{data.profile.companyName}</p>
                      </div>
                      <div>
                        <p className="text-xs text-millet-muted">Service States</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {data.profile.serviceStates.map((st) => (
                            <Badge key={st} tone="cream">
                              {st}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-millet-muted">Vehicle Types</p>
                        <ul className="mt-1 space-y-1 text-xs text-millet-ink">
                          {data.profile.vehicleTypes.map((vt) => (
                            <li key={vt}>• {vt}</li>
                          ))}
                        </ul>
                      </div>
                    </>
                  ) : (
                    <EmptyState
                      title="Fleet profile missing"
                      description="Complete your logistics partner profile in Phase 2."
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
