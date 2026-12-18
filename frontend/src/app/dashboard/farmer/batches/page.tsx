"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Boxes,
  ExternalLink,
  Handshake,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  Sprout,
  Truck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatWeightFromKg } from "@/lib/formatters";
import type { InventoryBatchItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const FARMER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck },
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes, active: true },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Dispatches", icon: Truck, phaseTag: "Phase 6" },
];

export default function FarmerBatchesPage() {
  const [batches, setBatches] = useState<InventoryBatchItem[]>([]);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = lowStockOnly ? "?lowStockOnly=true" : "";
      const res = await apiFetch<{ batches: InventoryBatchItem[] }>(`/batches/mine${qs}`);
      setBatches(res.data.batches);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load inventory batches.");
    } finally {
      setLoading(false);
    }
  }, [lowStockOnly]);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Inventory Batches & Traceability"
        subtitle="Track available, reserved, sold, and damaged stock per harvest batch with QR codes"
        navItems={FARMER_NAV}
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 rounded-lg border border-millet-border bg-white px-3 py-2 text-xs font-medium text-millet-ink">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
                className="h-4 w-4 rounded border-millet-border text-millet-green"
              />
              Show Low-Stock Alerts Only
            </label>
            <Link href="/dashboard/farmer/crops">
              <Button size="sm" variant="secondary">
                Create Batch from Crop Listing
              </Button>
            </Link>
          </div>

          {loading && <LoadingState message="Loading inventory batches..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadBatches} />}
          {!loading && !error && (
            <Card>
              <CardHeader
                title={`Registered Harvest Batches (${batches.length})`}
                description="Open any batch to adjust stock, record warehouse movements, submit quality certs, or view QR."
              />
              <CardContent>
                {batches.length === 0 ? (
                  <EmptyState
                    icon={<Boxes className="h-6 w-6" aria-hidden="true" />}
                    title="No inventory batches found"
                    description="Create a crop listing first, then click Batch to generate a unique traceable batch ID."
                    action={
                      <Link href="/dashboard/farmer/crops">
                        <Button size="sm">Go to Crop Listings</Button>
                      </Link>
                    }
                  />
                ) : (
                  <div className="space-y-3">
                    {batches.map((b) => (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-millet-border bg-white p-4"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-millet-green">
                              {b.batchCode}
                            </span>
                            <Badge
                              tone={
                                b.status === "AVAILABLE"
                                  ? "green"
                                  : b.status === "LOW_STOCK"
                                    ? "amber"
                                    : "neutral"
                              }
                            >
                              {b.status}
                            </Badge>
                            {b.isLowStock && (
                              <Badge
                                tone="amber"
                                icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                              >
                                Low Stock
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm font-semibold text-millet-ink">
                            {b.cropListing?.title} ({b.cropListing?.varietyName})
                          </p>
                          <p className="text-xs text-millet-muted tabular-nums">
                            Available: <strong>{formatWeightFromKg(Number(b.availableQtyKg), "KG")}</strong>{" "}
                            • Reserved: {formatWeightFromKg(Number(b.reservedQtyKg), "KG")} • Sold:{" "}
                            {formatWeightFromKg(Number(b.soldQtyKg), "KG")} • Damaged:{" "}
                            {formatWeightFromKg(Number(b.damagedQtyKg), "KG")}
                            {b.warehouse ? ` • Hub: ${b.warehouse.name}` : ""}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <Link href={`/traceability/${encodeURIComponent(b.batchCode)}`}>
                            <Button size="sm" variant="outline">
                              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                              Public QR
                            </Button>
                          </Link>
                          <Link href={`/dashboard/farmer/batches/${b.id}`}>
                            <Button size="sm">
                              Manage Batch
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </DashboardShell>
    </RoleGuard>
  );
}
