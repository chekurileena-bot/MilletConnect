"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  BookmarkPlus,
  CheckCircle2,
  GitCompare,
  Layers,
  MapPin,
  QrCode,
  Sprout,
  Users,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { clearCompareIds, getCompareIds, toggleCompareId } from "@/lib/compare-storage";
import { formatWeightFromKg } from "@/lib/formatters";
import type {
  BuyerFavouriteItem,
  MarketplaceFeaturedData,
  MarketplaceListingItem,
  MarketplacePagination,
} from "@/types/auth";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { PLATFORM_IMAGES } from "@/lib/millet-images";
import { AgriImage } from "@/components/ui/AgriImage";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { CropProductCard } from "@/components/marketplace/CropProductCard";
import {
  DEFAULT_MARKETPLACE_FILTERS,
  MarketplaceFilters,
  type MarketplaceFilterState,
} from "@/components/marketplace/MarketplaceFilters";
import { MarketplaceSearchBar } from "@/components/marketplace/MarketplaceSearchBar";
import { Pagination } from "@/components/marketplace/Pagination";
import { SupplierVerificationBadge } from "@/components/marketplace/SupplierVerificationBadge";

function MarketplaceContent() {
  const searchParams = useSearchParams();
  const { user } = useAuth();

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

  const [featured, setFeatured] = useState<MarketplaceFeaturedData | null>(null);
  const [listings, setListings] = useState<MarketplaceListingItem[]>([]);
  const [pagination, setPagination] = useState<MarketplacePagination>({
    page: 1,
    limit: 12,
    totalCount: 0,
    totalPages: 1,
  });
  const [favouriteIds, setFavouriteIds] = useState<Set<string>>(new Set());
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareWarn, setCompareWarn] = useState<string | null>(null);
  const [saveSearchMsg, setSaveSearchMsg] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCompareIds(getCompareIds());
  }, []);

  useEffect(() => {
    apiFetch<MarketplaceFeaturedData>("/marketplace/featured", { skipAuthRefresh: true })
      .then((res) => setFeatured(res.data))
      .catch(() => {
        // Non-fatal; main grid handles errors
      });
  }, []);

  useEffect(() => {
    if (user?.role === "BUYER") {
      apiFetch<{ favourites: BuyerFavouriteItem[] }>("/buyer/favourites")
        .then((res) => setFavouriteIds(new Set(res.data.favourites.map((f) => f.cropListingId))))
        .catch(() => {});
    }
  }, [user]);

  const fetchListings = useCallback(
    async (recordSearchHistory = false) => {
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
        params.set("limit", "12");

        const endpoint = recordSearchHistory ? "/marketplace/search" : "/marketplace/listings";
        const res = await apiFetch<{
          listings: MarketplaceListingItem[];
          pagination: MarketplacePagination;
        }>(`${endpoint}?${params.toString()}`);

        setListings(res.data.listings);
        setPagination(res.data.pagination);
      } catch (err) {
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load marketplace listings."
        );
      } finally {
        setLoading(false);
      }
    },
    [searchQuery, filters, page]
  );

  useEffect(() => {
    fetchListings(false);
  }, [fetchListings]);

  function handleFilterPatch(patch: Partial<MarketplaceFilterState>) {
    setPage(1);
    setFilters((prev) => ({ ...prev, ...patch }));
  }

  function handleReset() {
    setSearchQuery("");
    setFilters(DEFAULT_MARKETPLACE_FILTERS);
    setPage(1);
  }

  function handleToggleCompare(id: string) {
    setCompareWarn(null);
    const result = toggleCompareId(id);
    setCompareIds(result.ids);
    if (result.limitReached) {
      setCompareWarn("You can compare up to 4 listings at once.");
    }
  }

  async function handleSaveSearch() {
    setSaveSearchMsg(null);
    const defaultName =
      searchQuery.trim() ||
      [filters.milletType, filters.state].filter(Boolean).join(" • ") ||
      "Millet Procurement Search";
    try {
      await apiFetch("/buyer/saved-searches", {
        method: "POST",
        body: JSON.stringify({
          name: defaultName,
          query: searchQuery.trim() || undefined,
          filters,
        }),
      });
      setSaveSearchMsg(`Saved search "${defaultName}" to your Buyer workspace.`);
    } catch (err) {
      setSaveSearchMsg(err instanceof ApiClientError ? err.message : "Could not save search.");
    }
  }

  return (
    <div className="min-h-screen bg-millet-cream">
      <Navbar />

      {/* Marketplace Header */}
      <section className="relative overflow-hidden border-b border-millet-border bg-white">
        <div className="mx-auto max-w-7xl space-y-5 px-4 py-8 sm:px-6 lg:px-8">
          <div className="grid items-center gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-8">
              <Badge tone="green" icon={<Sprout className="h-3.5 w-3.5" aria-hidden="true" />}>
                Verified B2B Millet Marketplace
              </Badge>
              <h1 className="text-2xl font-bold tracking-tight text-millet-ink sm:text-3xl">
                Source Climate-Resilient Dryland Millets Directly
              </h1>
              <p className="max-w-2xl text-sm text-millet-muted">
                Live inventory from KYC-verified Indian farmers and FPOs with lab certification &amp;
                QR traceability across kg, quintal, and tonne trade lots.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link href="/marketplace/categories">
                  <Button variant="outline" size="sm">
                    <Layers className="h-4 w-4" aria-hidden="true" />
                    Categories
                  </Button>
                </Link>
                <Link href="/marketplace/suppliers">
                  <Button variant="outline" size="sm">
                    <Users className="h-4 w-4" aria-hidden="true" />
                    Verified Suppliers
                  </Button>
                </Link>
              </div>
            </div>
            <div className="hidden lg:col-span-4 lg:block">
              <div className="relative h-36 w-full overflow-hidden rounded-xl border border-millet-border shadow-sm">
                <AgriImage
                  src={PLATFORM_IMAGES.milletProducts.src}
                  alt={PLATFORM_IMAGES.milletProducts.alt}
                />
              </div>
            </div>
          </div>

          <MarketplaceSearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            onSearch={() => {
              setPage(1);
              fetchListings(true);
            }}
          />

          {/* Millet Category Quick Pills */}
          {featured && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleFilterPatch({ milletType: "" })}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  filters.milletType === ""
                    ? "border-millet-green bg-millet-green text-white"
                    : "border-millet-border bg-millet-cream text-millet-ink hover:bg-millet-sage-soft"
                }`}
              >
                All Millets
              </button>
              {featured.categories.map((cat) => (
                <button
                  key={cat.code}
                  type="button"
                  onClick={() =>
                    handleFilterPatch({
                      milletType: filters.milletType === cat.code ? "" : cat.code,
                    })
                  }
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    filters.milletType === cat.code
                      ? "border-millet-green bg-millet-green text-white"
                      : "border-millet-border bg-white text-millet-ink hover:bg-millet-sage-soft"
                  }`}
                >
                  {cat.commonName} ({cat.activeListingCount})
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        {/* Featured Verified Suppliers & Traceable Batches Strip */}
        {featured && (featured.featuredSuppliers.length > 0 || featured.featuredBatches.length > 0) && (
          <section className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-millet-ink">Verified Dryland Suppliers</h2>
                  <Link
                    href="/marketplace/suppliers"
                    className="text-xs font-semibold text-millet-green hover:underline"
                  >
                    View all
                  </Link>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {featured.featuredSuppliers.slice(0, 4).map((sup) => (
                    <Link
                      key={sup.id}
                      href={`/marketplace/suppliers/${sup.id}`}
                      className="rounded-lg border border-millet-border bg-millet-cream/50 p-3 transition-colors hover:bg-millet-sage-soft/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-millet-ink">
                          {sup.farmOrFpoName}
                        </span>
                        <SupplierVerificationBadge status={sup.verificationStatus} isFpo={sup.isFpo} />
                      </div>
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-millet-muted">
                        <MapPin className="h-3 w-3 text-millet-green" aria-hidden="true" />
                        {sup.district}, {sup.state} • {sup.activeListingCount ?? 0} active lot(s)
                      </p>
                    </Link>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-millet-ink">
                    Quality-Certified &amp; Traceable Batches
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleFilterPatch({ qualityCertified: "true" })}
                    className="text-xs font-semibold text-millet-green hover:underline"
                  >
                    Filter certified
                  </button>
                </div>
                {featured.featuredBatches.length === 0 ? (
                  <p className="text-xs text-millet-muted">
                    Certified batches appear here once quality lab reports are approved.
                  </p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {featured.featuredBatches.slice(0, 4).map((b) => (
                      <Link
                        key={b.id}
                        href={`/traceability/${encodeURIComponent(b.batchCode)}`}
                        className="rounded-lg border border-millet-border bg-millet-cream/50 p-3 transition-colors hover:bg-millet-sage-soft/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-millet-green">
                            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                            {b.batchCode}
                          </span>
                          <Badge tone="green">{b.milletType}</Badge>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-millet-ink">
                          {b.title}
                        </p>
                        <p className="text-[11px] text-millet-muted">
                          {b.supplierName} • {formatWeightFromKg(b.availableQtyKg, "QUINTAL")}
                        </p>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </section>
        )}

        {/* Compare & Save Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {user?.role === "BUYER" && (
              <Button type="button" variant="secondary" size="sm" onClick={handleSaveSearch}>
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                Save Current Search
              </Button>
            )}
            {saveSearchMsg && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-millet-green">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {saveSearchMsg}
              </span>
            )}
            {compareWarn && <span className="text-xs font-medium text-amber-700">{compareWarn}</span>}
          </div>

          {compareIds.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-millet-green/30 bg-white px-3 py-1.5 shadow-sm">
              <GitCompare className="h-4 w-4 text-millet-green" aria-hidden="true" />
              <span className="text-xs font-semibold text-millet-ink">
                {compareIds.length}/4 selected
              </span>
              <Link href={`/dashboard/buyer/compare?ids=${compareIds.join(",")}`}>
                <Button size="sm">Compare Now</Button>
              </Link>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCompareIds(clearCompareIds())}
              >
                Clear
              </Button>
            </div>
          )}
        </div>

        {/* Main Filter Sidebar + Results Grid */}
        <div className="grid gap-6 lg:grid-cols-12">
          <aside className="lg:col-span-3">
            <MarketplaceFilters
              filters={filters}
              onChange={handleFilterPatch}
              onReset={handleReset}
            />
          </aside>

          <section className="space-y-5 lg:col-span-9">
            {loading && <LoadingState message="Searching verified millet listings..." />}
            {!loading && error && <ErrorState message={error} onRetry={() => fetchListings(false)} />}
            {!loading && !error && listings.length === 0 && (
              <EmptyState
                icon={<Sprout className="h-6 w-6" aria-hidden="true" />}
                title="No active millet listings match your criteria"
                description="Try broadening your search terms, clearing filters, or checking back as verified FPOs publish new harvests."
                action={
                  <Button size="sm" variant="outline" onClick={handleReset}>
                    Clear All Filters
                  </Button>
                }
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
                      onToggleCompare={handleToggleCompare}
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
      </main>
      <Footer />
    </div>
  );
}

export default function MarketplacePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl p-8">
          <LoadingState message="Loading MilletConnect marketplace..." />
        </div>
      }
    >
      <MarketplaceContent />
    </Suspense>
  );
}
