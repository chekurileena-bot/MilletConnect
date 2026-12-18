"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ClipboardList,
  Handshake,
  IndianRupee,
  Scale,
  ShoppingBag,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiFetch, ApiClientError } from "@/lib/api";
import { WEIGHT_UNITS } from "@/lib/constants";
import { formatINR, formatWeightFromKg } from "@/lib/formatters";
import { PLATFORM_IMAGES } from "@/lib/millet-images";
import { getBuyerNav } from "@/lib/role-nav";
import type { BuyerProfile, WeightUnit } from "@/types/auth";
import { AgriImage } from "@/components/ui/AgriImage";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

interface BuyerDashboardData {
  role: "BUYER";
  profile: BuyerProfile | null;
  summary: {
    openRfqs: number;
    activeBulkOrders: number;
    procuredVolumeKg: number;
    totalSpendInr: number;
  };
  phaseNotice: string;
}

export default function BuyerDashboardPage() {
  const [data, setData] = useState<BuyerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unit, setUnit] = useState<WeightUnit>("TONNE");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<BuyerDashboardData>("/dashboard/buyer");
      setData(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load buyer dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Buyer Procurement Workspace"
        subtitle={
          data?.profile
            ? `${data.profile.organizationName} • ${data.profile.city}, ${data.profile.state}`
            : "Source certified dryland millets directly from verified FPOs"
        }
        navItems={getBuyerNav("/dashboard/buyer")}
        verificationStatus={data?.profile?.verificationStatus}
      >
        {loading && <LoadingState message="Loading buyer procurement workspace..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadDashboard} />}
        {!loading && !error && data && (
          <div className="space-y-6">
            <Card className="overflow-hidden border-millet-green/20">
              <div className="grid items-center gap-5 sm:grid-cols-12">
                <div className="relative h-36 w-full sm:col-span-4 sm:h-full sm:min-h-[140px]">
                  <AgriImage
                    src={PLATFORM_IMAGES.milletProducts.src}
                    alt={PLATFORM_IMAGES.milletProducts.alt}
                  />
                </div>
                <div className="flex flex-col justify-between gap-3 p-5 sm:col-span-8">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-millet-green">
                        Procurement &amp; Quality Sourcing
                      </p>
                      <h2 className="mt-0.5 text-lg font-bold text-millet-ink">
                        Welcome, {data.profile?.organizationName || "Procurement Partner"}
                      </h2>
                      <p className="mt-1 text-xs text-millet-muted">{data.phaseNotice}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor="buyer-unit" className="text-xs font-medium text-millet-muted">
                        Display Weight:
                      </label>
                      <select
                        id="buyer-unit"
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
                    <Link href="/dashboard/buyer/marketplace">
                      <Button size="sm">Browse Marketplace</Button>
                    </Link>
                    <Link href="/dashboard/buyer/quotations">
                      <Button size="sm" variant="secondary">
                        Accepted Quotes
                      </Button>
                    </Link>
                    <Link href="/dashboard/buyer/orders">
                      <Button size="sm" variant="outline">
                        Bulk Orders
                      </Button>
                    </Link>
                    <Link href="/dashboard/buyer/shipments">
                      <Button size="sm" variant="outline">
                        Track Shipments
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Open RFQs & Quotes"
                value={data.summary.openRfqs}
                hint="Price negotiation"
                icon={Handshake}
              />
              <StatCard
                label="Active Bulk Orders"
                value={data.summary.activeBulkOrders}
                hint="In fulfillment"
                icon={ClipboardList}
              />
              <StatCard
                label="Procured Volume"
                value={formatWeightFromKg(data.summary.procuredVolumeKg, unit)}
                hint="kg / quintal / tonne"
                icon={Scale}
              />
              <StatCard
                label="Total Procurement Spend"
                value={formatINR(data.summary.totalSpendInr)}
                hint="Currency: INR (₹)"
                icon={IndianRupee}
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader
                  title="Bulk Orders & Active Negotiations"
                  description="Track negotiated millet lots, quality certs, and dispatch timelines."
                />
                <CardContent>
                  <EmptyState
                    icon={<ShoppingBag className="h-6 w-6" aria-hidden="true" />}
                    title="Discover & shortlist verified millet lots"
                    description="Browse live millet inventory, save searches, shortlist FPOs, and compare lab quality metrics."
                    action={
                      <div className="flex flex-wrap justify-center gap-2">
                        <Link href="/dashboard/buyer/marketplace">
                          <Button size="sm">Open Buyer Marketplace</Button>
                        </Link>
                        <Link href="/dashboard/buyer/favourites">
                          <Button size="sm" variant="outline">
                            View Shortlist
                          </Button>
                        </Link>
                      </div>
                    }
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Buyer Organization" description="Registered KYC profile" />
                <CardContent className="space-y-3 text-sm">
                  {data.profile ? (
                    <>
                      <div className="flex items-start gap-2.5">
                        <Building2 className="mt-0.5 h-4 w-4 text-millet-green" aria-hidden="true" />
                        <div>
                          <p className="font-semibold text-millet-ink">{data.profile.organizationName}</p>
                          <p className="text-xs text-millet-muted">{data.profile.buyerCategory}</p>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-millet-muted">Location</p>
                        <p className="font-medium text-millet-ink">
                          {data.profile.city}, {data.profile.state}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-millet-muted">GSTIN</p>
                        <p className="font-mono text-xs text-millet-ink">
                          {data.profile.gstin || "Not provided yet"}
                        </p>
                      </div>
                    </>
                  ) : (
                    <EmptyState
                      title="Profile not found"
                      description="Complete buyer onboarding details in Phase 2."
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
