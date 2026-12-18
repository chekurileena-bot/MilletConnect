"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Boxes,
  FileText,
  Handshake,
  LayoutDashboard,
  ShieldCheck,
  ShoppingBag,
  Sprout,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR } from "@/lib/formatters";
import type { QuotationItem, QuotationRequestItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { QuotationCard } from "@/components/commerce/QuotationCard";

const FARMER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck },
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes },
  { label: "Incoming Requests", href: "/dashboard/farmer/requests", icon: FileText, active: true },
  { label: "Negotiations", href: "/dashboard/farmer/negotiations", icon: Handshake },
  { label: "Bulk Orders", href: "/dashboard/farmer/orders", icon: ShoppingBag },
];

export default function FarmerRequestsPage() {
  const [requests, setRequests] = useState<QuotationRequestItem[]>([]);
  const [quotations, setQuotations] = useState<QuotationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, qtRes] = await Promise.all([
        apiFetch<{ requests: QuotationRequestItem[] }>("/quotations/requests"),
        apiFetch<{ quotations: QuotationItem[] }>("/quotations"),
      ]);
      setRequests(reqRes.data.requests);
      setQuotations(qtRes.data.quotations);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load incoming requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Incoming Quotation Requests"
        subtitle="Review buyer requirements, open negotiations, and download accepted quotations"
        navItems={FARMER_NAV}
      >
        {loading && <LoadingState message="Loading incoming quotation requests..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}
        {!loading && !error && (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title={`Incoming Buyer RFQs (${requests.length})`}
                description="Click Respond / Negotiate to accept, reject, or submit counteroffers."
              />
              <CardContent>
                {requests.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="h-6 w-6" aria-hidden="true" />}
                    title="No incoming quotation requests yet"
                    description="Active crop listings published by your verified FPO/farm receive buyer RFQs here."
                  />
                ) : (
                  <div className="space-y-3">
                    {requests.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-millet-border bg-white p-4 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-millet-green">
                              {r.requestNumber}
                            </span>
                            <span className="text-sm font-semibold text-millet-ink">
                              {r.cropListing.title}
                            </span>
                            <Badge
                              tone={
                                r.status === "ACCEPTED"
                                  ? "green"
                                  : r.status === "REJECTED" ||
                                      r.status === "CANCELLED" ||
                                      r.status === "EXPIRED"
                                    ? "red"
                                    : "amber"
                              }
                            >
                              {r.status}
                            </Badge>
                          </div>
                          <p className="text-millet-muted">
                            Buyer: <strong>{r.buyerProfile.organizationName}</strong> •{" "}
                            {r.currentQuantity} {r.weightUnit} @{" "}
                            <strong>{formatINR(Number(r.currentPricePerUnitInr))}/{r.weightUnit}</strong>{" "}
                            • Deliver to {r.deliveryCity}, {r.deliveryState}
                          </p>
                          {r.buyerRequirements && (
                            <p className="text-millet-ink">Requirements: {r.buyerRequirements}</p>
                          )}
                        </div>
                        <Link href="/dashboard/farmer/negotiations">
                          <Button size="sm">Respond / Negotiate</Button>
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <section className="space-y-4">
              <h2 className="text-lg font-bold text-millet-ink">
                Accepted Quotations ({quotations.length})
              </h2>
              {quotations.length === 0 ? (
                <p className="text-sm text-millet-muted">No accepted quotations yet.</p>
              ) : (
                <div className="space-y-4">
                  {quotations.map((q) => (
                    <QuotationCard key={q.id} quotation={q} />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
