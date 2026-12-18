"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  IndianRupee,
  ShieldCheck,
  Sprout,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR } from "@/lib/formatters";
import { PLATFORM_IMAGES } from "@/lib/millet-images";
import { getAdminNav } from "@/lib/role-nav";
import { AgriImage } from "@/components/ui/AgriImage";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

interface AdminDashboardData {
  role: "ADMIN";
  summary: {
    totalUsers: number;
    pendingVerifications: number;
    activeMilletVarieties: number;
    gmvInr: number;
  };
  queues: {
    pendingFarmers: number;
    pendingBuyers: number;
    pendingLogistics: number;
  };
  phaseNotice: string;
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminDashboardData>("/dashboard/admin");
      setData(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load admin dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Platform Operations & Admin"
        subtitle="KYC verification queues, millet catalog governance, and value-chain oversight"
        navItems={getAdminNav("/dashboard/admin")}
        verificationStatus="VERIFIED"
      >
        {loading && <LoadingState message="Loading admin governance overview..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadDashboard} />}
        {!loading && !error && data && (
          <div className="space-y-6">
            <Card className="overflow-hidden border-millet-green/20">
              <div className="grid items-center gap-5 sm:grid-cols-12">
                <div className="relative h-36 w-full sm:col-span-4 sm:h-full sm:min-h-[140px]">
                  <AgriImage
                    src={PLATFORM_IMAGES.warehouseStorage.src}
                    alt={PLATFORM_IMAGES.warehouseStorage.alt}
                  />
                </div>
                <div className="flex flex-col justify-between gap-3 p-5 sm:col-span-8">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-millet-green">
                      Platform Governance &amp; Value-Chain Oversight
                    </p>
                    <h2 className="mt-0.5 text-lg font-bold text-millet-ink">
                      MilletConnect Administration Control
                    </h2>
                    <p className="mt-1 text-xs text-millet-muted">{data.phaseNotice}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link href="/dashboard/admin/shipments">
                      <Button size="sm">Manage Shipments</Button>
                    </Link>
                    <Link href="/dashboard/admin/shipment-exceptions">
                      <Button size="sm" variant="secondary">
                        Exceptions Queue
                      </Button>
                    </Link>
                    <Link href="/dashboard/admin/orders">
                      <Button size="sm" variant="outline">
                        Orders &amp; Quotes
                      </Button>
                    </Link>
                    <Link href="/dashboard/admin/disputes">
                      <Button size="sm" variant="outline">
                        Disputes
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Registered Platform Users"
                value={data.summary.totalUsers}
                hint="Across all 4 roles"
                icon={Users}
              />
              <StatCard
                label="Pending KYC Reviews"
                value={data.summary.pendingVerifications}
                hint="Farmers, Buyers & Logistics"
                icon={ShieldCheck}
              />
              <StatCard
                label="Active Millet Varieties"
                value={data.summary.activeMilletVarieties}
                hint="Ragi, Jowar, Bajra, Foxtail, Little, Kodo"
                icon={Sprout}
              />
              <StatCard
                label="Platform GMV"
                value={formatINR(data.summary.gmvInr)}
                hint="India (INR ₹)"
                icon={IndianRupee}
              />
            </div>

            <Card>
              <CardHeader
                title="Verification Queues Breakdown"
                description="Live counts of profiles awaiting KYC review in PostgreSQL"
                action={
                  <div className="flex flex-wrap gap-2">
                    <Link href="/dashboard/admin/verifications">
                      <Button size="sm">Open KYC Queue</Button>
                    </Link>
                    <Link href="/dashboard/admin/quality">
                      <Button size="sm" variant="secondary">
                        Review Quality Certs
                      </Button>
                    </Link>
                  </div>
                }
              />
              <CardContent>
                {data.summary.pendingVerifications === 0 ? (
                  <EmptyState
                    icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
                    title="All stakeholder KYC queues are clear"
                    description="No Farmers, Buyers, or Logistics Partners are currently awaiting verification."
                  />
                ) : (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="rounded-lg border border-millet-border bg-millet-cream/60 p-4">
                      <p className="text-xs text-millet-muted">Farmers / FPOs</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-millet-ink">
                        {data.queues.pendingFarmers}
                      </p>
                      <Badge tone="amber" className="mt-2">
                        Awaiting Review
                      </Badge>
                    </div>
                    <div className="rounded-lg border border-millet-border bg-millet-cream/60 p-4">
                      <p className="text-xs text-millet-muted">Buyers</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-millet-ink">
                        {data.queues.pendingBuyers}
                      </p>
                      <Badge tone="amber" className="mt-2">
                        Awaiting Review
                      </Badge>
                    </div>
                    <div className="rounded-lg border border-millet-border bg-millet-cream/60 p-4">
                      <p className="text-xs text-millet-muted">Logistics Partners</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-millet-ink">
                        {data.queues.pendingLogistics}
                      </p>
                      <Badge tone="amber" className="mt-2">
                        Awaiting Review
                      </Badge>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
