"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  FileText,
  GitCompare,
  Handshake,
  Heart,
  LayoutDashboard,
  Search,
  ShieldCheck,
  ShoppingBag,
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

const BUYER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/buyer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/buyer/onboarding", icon: ShieldCheck },
  { label: "Marketplace", href: "/dashboard/buyer/marketplace", icon: Search },
  { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart },
  { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare },
  { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark },
  { label: "Quotations", href: "/dashboard/buyer/quotations", icon: FileText, active: true },
  { label: "Negotiations", href: "/dashboard/buyer/negotiations", icon: Handshake },
  { label: "Bulk Orders", href: "/dashboard/buyer/orders", icon: ShoppingBag },
];

export default function BuyerQuotationsPage() {
  const router = useRouter();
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
      setError(err instanceof ApiClientError ? err.message : "Failed to load quotations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Quotations & Requests"
        subtitle="Download accepted PDF quotations, convert them into bulk orders, or track RFQs"
        navItems={BUYER_NAV}
      >
        {loading && <LoadingState message="Loading quotation requests and accepted quotations..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}
        {!loading && !error && (
          <div className="space-y-6">
            <section className="space-y-4">
              <h2 className="text-lg font-bold text-millet-ink">
                Accepted Quotations ({quotations.length})
              </h2>
              {quotations.length === 0 ? (
                <EmptyState
                  icon={<FileText className="h-6 w-6" aria-hidden="true" />}
                  title="No accepted quotations yet"
                  description="Request a quote on any marketplace listing and negotiate terms with the farmer/FPO."
                  action={
                    <Link href="/dashboard/buyer/marketplace">
                      <Button size="sm">Browse Marketplace</Button>
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-4">
                  {quotations.map((q) => (
                    <QuotationCard
                      key={q.id}
                      quotation={q}
                      onOrderCreated={(orderId) => router.push(`/dashboard/buyer/orders/${orderId}`)}
                    />
                  ))}
                </div>
              )}
            </section>

            <Card>
              <CardHeader
                title={`Quotation Request History (${requests.length})`}
                description="All RFQs sent to verified millet suppliers."
              />
              <CardContent>
                {requests.length === 0 ? (
                  <p className="text-sm text-millet-muted">No quotation requests sent yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {requests.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-millet-border bg-white p-3.5 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-millet-green">
                              {r.requestNumber}
                            </span>
                            <span className="font-semibold text-millet-ink">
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
                          <p className="mt-1 text-millet-muted">
                            {r.farmerProfile.farmOrFpoName} • {r.currentQuantity} {r.weightUnit} @{" "}
                            {formatINR(Number(r.currentPricePerUnitInr))}/{r.weightUnit}
                          </p>
                        </div>
                        <Link href="/dashboard/buyer/negotiations">
                          <Button size="sm" variant="outline">
                            View Negotiation
                          </Button>
                        </Link>
                      </div>
                    ))}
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
