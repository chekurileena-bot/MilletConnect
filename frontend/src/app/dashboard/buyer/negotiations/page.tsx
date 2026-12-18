"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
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
import type { QuotationRequestItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { NegotiationPanel } from "@/components/commerce/NegotiationPanel";

const BUYER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/buyer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/buyer/onboarding", icon: ShieldCheck },
  { label: "Marketplace", href: "/dashboard/buyer/marketplace", icon: Search },
  { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart },
  { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare },
  { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark },
  { label: "Quotations", href: "/dashboard/buyer/quotations", icon: FileText },
  { label: "Negotiations", href: "/dashboard/buyer/negotiations", icon: Handshake, active: true },
  { label: "Bulk Orders", href: "/dashboard/buyer/orders", icon: ShoppingBag },
];

export default function BuyerNegotiationsPage() {
  const [negotiations, setNegotiations] = useState<QuotationRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadNegotiations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ negotiations: QuotationRequestItem[] }>("/negotiations");
      setNegotiations(res.data.negotiations);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load negotiations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNegotiations();
  }, [loadNegotiations]);

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Active Price Negotiations"
        subtitle="Respond to farmer counteroffers, accept agreed terms, or track offer history"
        navItems={BUYER_NAV}
      >
        {loading && <LoadingState message="Loading negotiations..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadNegotiations} />}
        {!loading && !error && negotiations.length === 0 && (
          <EmptyState
            icon={<Handshake className="h-6 w-6" aria-hidden="true" />}
            title="No price negotiations yet"
            description="Open any product page on the marketplace and submit a bulk quotation request to begin negotiating."
            action={
              <Link href="/dashboard/buyer/marketplace">
                <Button size="sm">Browse Marketplace</Button>
              </Link>
            }
          />
        )}
        {!loading && !error && negotiations.length > 0 && (
          <div className="space-y-5">
            {negotiations.map((neg) => (
              <NegotiationPanel key={neg.id} negotiation={neg} onUpdated={loadNegotiations} />
            ))}
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
