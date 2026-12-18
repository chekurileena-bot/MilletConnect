"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Bookmark,
  GitCompare,
  Handshake,
  Heart,
  LayoutDashboard,
  Search,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { clearCompareIds, getCompareIds, toggleCompareId } from "@/lib/compare-storage";
import type { MarketplaceListingItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { ProductComparisonTable } from "@/components/marketplace/ProductComparisonTable";

const BUYER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/buyer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/buyer/onboarding", icon: ShieldCheck },
  { label: "Marketplace", href: "/dashboard/buyer/marketplace", icon: Search },
  { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart },
  { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare, active: true },
  { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Bulk Orders", icon: ShoppingBag, phaseTag: "Phase 5" },
];

function BuyerCompareContent() {
  const searchParams = useSearchParams();
  const [ids, setIds] = useState<string[]>([]);
  const [listings, setListings] = useState<MarketplaceListingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const paramIds = searchParams.get("ids");
    if (paramIds) {
      setIds(paramIds.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 4));
    } else {
      setIds(getCompareIds());
    }
  }, [searchParams]);

  const loadComparison = useCallback(async () => {
    if (ids.length === 0) {
      setListings([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ listings: MarketplaceListingItem[] }>(
        `/marketplace/compare?ids=${encodeURIComponent(ids.join(","))}`
      );
      setListings(res.data.listings);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load comparison.");
    } finally {
      setLoading(false);
    }
  }, [ids]);

  useEffect(() => {
    loadComparison();
  }, [loadComparison]);

  function handleRemove(id: string) {
    const next = toggleCompareId(id).ids;
    setIds(next);
  }

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Compare Millet Listings"
        subtitle="Evaluate up to 4 active listings side-by-side on INR price, live stock, and lab quality"
        navItems={BUYER_NAV}
      >
        <div className="space-y-4">
          {ids.length > 0 && (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  clearCompareIds();
                  setIds([]);
                }}
              >
                Clear Comparison
              </Button>
            </div>
          )}

          {loading && <LoadingState message="Comparing selected millet lots..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadComparison} />}
          {!loading && !error && listings.length === 0 && (
            <EmptyState
              icon={<GitCompare className="h-6 w-6" aria-hidden="true" />}
              title="No listings selected for comparison"
              description="Select up to 4 listings from the marketplace or your shortlist to compare prices, moisture, purity, and traceability."
              action={
                <Link href="/dashboard/buyer/marketplace">
                  <Button size="sm">Browse Marketplace</Button>
                </Link>
              }
            />
          )}
          {!loading && !error && listings.length > 0 && (
            <ProductComparisonTable listings={listings} onRemove={handleRemove} />
          )}
        </div>
      </DashboardShell>
    </RoleGuard>
  );
}

export default function BuyerComparePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-8">
          <LoadingState message="Loading comparison workspace..." />
        </div>
      }
    >
      <BuyerCompareContent />
    </Suspense>
  );
}
