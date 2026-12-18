"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Bookmark,
  BookmarkPlus,
  CheckCircle2,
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
import type {
  BuyerFavouriteItem,
  BuyerRecentlyViewedItem,
  MarketplaceListingItem,
  MarketplacePagination,
} from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { CropProductCard } from "@/components/marketplace/CropProductCard";
import {
  DEFAULT_MARKETPLACE_FILTERS,
  MarketplaceFilters,
  type MarketplaceFilterState,
} from "@/components/marketplace/MarketplaceFilters";
import { MarketplaceSearchBar } from "@/components/marketplace/MarketplaceSearchBar";
import { Pagination } from "@/components/marketplace/Pagination";

const BUYER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/buyer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/buyer/onboarding", icon: ShieldCheck },
  { label: "Marketplace", href: "/dashboard/buyer/marketplace", icon: Search, active: true },
  { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart },
  { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare },
  { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Bulk Orders", icon: ShoppingBag, phaseTag: "Phase 5" },
];

function BuyerMarketplaceContent() {
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(searchParams.get("q") || "");
  const [filters, setFilters] = useState<MarketplaceFilterState>({
    ...DEFAULT_MARKETPLACE_FILTERS,
    milletType: searchParams.get("milletType") || "",
    state: searchParams.get("state") || "",
    harvestSeason: searchParams.get("harvestSeason") || "",
    grainGrade: searchParams.get("grainGrade") || "",
    organicVerified: searchParams.get("organicVerified") || "",
    qualityCertified: searchParams.get("qualityCertified") || "",
    sort: searchParams.get("sort") || "recent",
  });
  const [page, setPage] = useState(1);

  const [listings, setListings] = useState<MarketplaceListingItem[]>([]);
  const [pagination, setPagination] = useState<MarketplacePagination>({
    page: 1,
    limit: 9,
    totalCount: 0,
    totalPages: 1,
  });
  const [recentlyViewed, setRecentlyViewed] = useState<BuyerRecentlyViewedItem[]>([]);
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(new Set());
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCompareIds(getCompareIds());
    Promise.all([
      apiFetch<{ favourites: BuyerFavouriteItem[] }>("/buyer/favourites"),
      apiFetch<{ recentlyViewed: BuyerRecentlyViewedItem[] }>("/buyer/recently-viewed"),
    ])
      .then(([favRes, recentRes]) => {
        setFavouriteIds(new Set(favRes.data.favourites.map((f) => f.cropListingId)));
        setRecentlyViewed(recentRes.data.recentlyViewed);
      })
      .catch(() => {});
  }, []);

  const loadListings = useCallback(
    async (recordHistory = false) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set("q", searchQuery.trim());
        if (filters.milletType) params.set("milletType", filters.milletType);
        if (filters.state) params.set("state", filters.state);
        if (filters.harvestSeason) params.set("harvestSeason", filters.harvestSeason);
        if (filters.grainGrade) params.set("grainGrade", filters.grainGrade);
        if (filters.minPricePerKg) params.set("minPricePerKg", filters.minPricePerKg);
        if (filters.maxPricePerKg) params.set("maxPricePerKg", filters.maxPricePerKg);
        if (filters.minAvailableKg) params.set("minAvailableKg", filters.minAvailableKg);
        if (filters.maxMoqKg) params.set("maxMoqKg", filters.maxMoqKg);
        if (filters.organicVerified) params.set("organicVerified", filters.organicVerified);
        if (filters.qualityCertified) params.set("qualityCertified", filters.qualityCertified);
        if (filters.inStockOnly) params.set("inStockOnly", "true");
        params.set("sort", filters.sort);
        params.set("page", String(page));
        params.set("limit", "9");

        const ep = recordHistory ? "/marketplace/search" : "/marketplace/listings";
        const res = await apiFetch<{
          listings: MarketplaceListingItem[];
          pagination: MarketplacePagination;
        }>(`${ep}?${params.toString()}`);

        setListings(res.data.listings);
        setPagination(res.data.pagination);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "Failed to load marketplace.");
      } finally {
        setLoading(false);
      }
    },
    [searchQuery, filters, page]
  );

  useEffect(() => {
    loadListings(false);
  }, [loadListings]);

  async function handleSaveSearch() {
    setSaveMsg(null);
    const name =
      searchQuery.trim() ||
      [filters.milletType, filters.state].filter(Boolean).join(" • ") ||
      "Buyer Millet Search";
    try {
      await apiFetch("/buyer/saved-searches", {
        method: "POST",
        body: JSON.stringify({
          name,
          query: searchQuery.trim() || undefined,
          filters,
        }),
      });
      setSaveMsg(`Saved "${name}"`);
    } catch (err) {
      setSaveMsg(err instanceof ApiClientError ? err.message : "Could not save search.");
    }
  }

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Buyer Marketplace Discovery"
        subtitle="Search verified millet harvests, shortlist suppliers, and compare quality metrics"
        navItems={BUYER_NAV}
      >
        <div className="space-y-6">
          <MarketplaceSearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            onSearch={() => {
              setPage(1);
              loadListings(true);
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button type="button" variant="secondary" size="sm" onClick={handleSaveSearch}>
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                Save Search
              </Button>
              {saveMsg && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-millet-green">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {saveMsg}
                </span>
              )}
            </div>
            {compareIds.length > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-millet-green/30 bg-white px-3 py-1.5 text-xs">
                <span className="font-semibold">{compareIds.length}/4 selected</span>
                <Link href={`/dashboard/buyer/compare?ids=${compareIds.join(",")}`}>
                  <Button size="sm">Open Comparison</Button>
                </Link>
                <Button size="sm" variant="ghost" onClick={() => setCompareIds(clearCompareIds())}>
                  Clear
                </Button>
              </div>
            )}
          </div>

          {recentlyViewed.length > 0 && (
            <Card>
              <CardHeader title="Recently Viewed Listings" />
              <CardContent className="flex flex-wrap gap-2">
                {recentlyViewed.map((rv) => (
                  <Link
                    key={rv.listing.id}
                    href={`/marketplace/${rv.listing.id}`}
                    className="rounded-lg border border-millet-border bg-millet-cream/60 px-3 py-1.5 text-xs font-medium text-millet-ink hover:bg-millet-sage-soft"
                  >
                    {rv.listing.title} ({rv.listing.milletType})
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            <aside className="lg:col-span-3">
              <MarketplaceFilters
                filters={filters}
                onChange={(patch) => {
                  setPage(1);
                  setFilters((prev) => ({ ...prev, ...patch }));
                }}
                onReset={() => {
                  setSearchQuery("");
                  setFilters(DEFAULT_MARKETPLACE_FILTERS);
                  setPage(1);
                }}
              />
            </aside>
            <section className="space-y-4 lg:col-span-9">
              {loading && <LoadingState message="Searching verified millet lots..." />}
              {!loading && error && <ErrorState message={error} onRetry={() => loadListings(false)} />}
              {!loading && !error && listings.length === 0 && (
                <EmptyState
                  title="No listings match your current filters"
                  description="Adjust your filters or check saved searches."
                />
              )}
              {!loading && !error && listings.length > 0 && (
                <>
                  <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                    {listings.map((item) => (
                      <CropProductCard
                        key={item.id}
                        listing={item}
                        isFavourited={favouriteIds.has(item.id)}
                        isCompared={compareIds.includes(item.id)}
                        onToggleCompare={(id) => setCompareIds(toggleCompareId(id).ids)}
                        onFavouriteChange={(id, state) => {
                          setFavouriteIds((prev) => {
                            const next = new Set(prev);
                            if (state) next.add(id);
                            else next.delete(id);
                            return next;
                          });
                        }}
                      />
                    ))}
                  </div>
                  <Pagination
                    page={pagination.page}
                    totalPages={pagination.totalPages}
                    totalCount={pagination.totalCount}
                    onPageChange={setPage}
                  />
                </>
              )}
            </section>
          </div>
        </div>
      </DashboardShell>
    </RoleGuard>
  );
}

export default function BuyerMarketplacePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-8">
          <LoadingState message="Loading buyer marketplace..." />
        </div>
      }
    >
      <BuyerMarketplaceContent />
    </Suspense>
  );
}
