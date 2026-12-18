"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Handshake,
  IndianRupee,
  Package,
  Scale,
  Sprout,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiFetch, ApiClientError } from "@/lib/api";
import { WEIGHT_UNITS } from "@/lib/constants";
import { formatINR, formatWeightFromKg } from "@/lib/formatters";
import { PLATFORM_IMAGES } from "@/lib/millet-images";
import { getFarmerNav } from "@/lib/role-nav";
import type { FarmerProfile, WeightUnit } from "@/types/auth";
import { AgriImage } from "@/components/ui/AgriImage";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

interface FarmerDashboardData {
  role: "FARMER";
  profile: FarmerProfile | null;
  summary: {
    activeListings: number;
    pendingNegotiations: number;
    totalDispatchedKg: number;
    totalEarningsInr: number;
  };
  phaseNotice: string;
}

export default function FarmerDashboardPage() {
  const [data, setData] = useState<FarmerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unit, setUnit] = useState<WeightUnit>("QUINTAL");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<FarmerDashboardData>("/dashboard/farmer");
      setData(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load farmer dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Farmer & FPO Workspace"
        subtitle={
          data?.profile
            ? `${data.profile.farmOrFpoName} • ${data.profile.district}, ${data.profile.state}`
            : "Manage millet harvests, quality certificates, and direct buyer quotes"
        }
        navItems={getFarmerNav("/dashboard/farmer")}
        verificationStatus={data?.profile?.verificationStatus}
      >
        {loading && <LoadingState message="Loading farmer workspace..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadDashboard} />}
        {!loading && !error && data && (
          <div className="space-y-6">
            {/* Editorial Harvest Banner */}
            <Card className="overflow-hidden border-millet-green/20">
              <div className="grid items-center gap-5 sm:grid-cols-12">
                <div className="relative h-36 w-full sm:col-span-4 sm:h-full sm:min-h-[140px]">
                  <AgriImage
                    src={PLATFORM_IMAGES.heroHarvest.src}
                    alt={PLATFORM_IMAGES.heroHarvest.alt}
                  />
                </div>
                <div className="flex flex-col justify-between gap-3 p-5 sm:col-span-8">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-millet-green">
                        Harvest &amp; Supply Operations
                      </p>
                      <h2 className="mt-0.5 text-lg font-bold text-millet-ink">
                        Welcome, {data.profile?.farmOrFpoName || "Millet Producer"}
                      </h2>
                      <p className="mt-1 text-xs text-millet-muted">{data.phaseNotice}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor="farmer-unit" className="text-xs font-medium text-millet-muted">
                        Display Weight:
                      </label>
                      <select
                        id="farmer-unit"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value as WeightUnit)}
                        className="rounded-lg border border-millet-border bg-millet-cream px-2.5 py-1 text-xs font-semibold text-millet-ink"
                      >
                        {WEIGHT_UNITS.map((u) => (
                          <option key={u.code} value={u.code}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href="/dashboard/farmer/crops">
                      <Button size="sm">Manage Crop Listings</Button>
                    </Link>
                    <Link href="/dashboard/farmer/negotiations">
                      <Button size="sm" variant="secondary">
                        Active Negotiations
                      </Button>
                    </Link>
                    <Link href="/dashboard/farmer/orders">
                      <Button size="sm" variant="outline">
                        Bulk Orders
                      </Button>
                    </Link>
                    <Link href="/dashboard/farmer/shipments">
                      <Button size="sm" variant="outline">
                        Shipments
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Active Crop Listings"
                value={data.summary.activeListings}
                hint="Ready for Phase 3"
                icon={Sprout}
              />
              <StatCard
                label="Pending Price Quotes"
                value={data.summary.pendingNegotiations}
                hint="Direct buyer RFQs"
                icon={Handshake}
              />
              <StatCard
                label="Dispatched Volume"
                value={formatWeightFromKg(data.summary.totalDispatchedKg, unit)}
                hint="kg / quintal / tonne"
                icon={Scale}
              />
              <StatCard
                label="Gross Earnings"
                value={formatINR(data.summary.totalEarningsInr)}
                hint="Currency: INR (₹)"
                icon={IndianRupee}
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader
                  title="Harvest Inventory & Active Lots"
                  description="Your listed millet batches and lab moisture records appear here."
                />
                <CardContent>
                  <EmptyState
                    icon={<Package className="h-6 w-6" aria-hidden="true" />}
                    title="Manage your millet crop listings & batches"
                    description="Add millet lots, track inventory batches, submit lab quality reports, and generate QR traceability."
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <Link href="/dashboard/farmer/crops">
                          <Button size="sm">Open Crop Listings</Button>
                        </Link>
                        <Link href="/dashboard/farmer/batches">
                          <Button size="sm" variant="outline">
                            View Batches
                          </Button>
                        </Link>
                      </div>
                    }
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Farm / FPO Profile" description="Regional & crop summary" />
                <CardContent className="space-y-3 text-sm">
                  {data.profile ? (
                    <>
                      <div>
                        <p className="text-xs text-millet-muted">Entity</p>
                        <p className="font-semibold text-millet-ink">
                          {data.profile.farmOrFpoName} {data.profile.isFpo ? "(FPO)" : "(Individual)"}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-millet-muted">Location</p>
                        <p className="font-medium text-millet-ink">
                          {[data.profile.village, data.profile.district, data.profile.state]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-millet-muted">Registered Millets</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {data.profile.primaryMillets.map((m) => (
                            <Badge key={m} tone="green">
                              {m}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <EmptyState
                      title="Profile incomplete"
                      description="Complete your farm or FPO verification profile in Phase 2."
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
