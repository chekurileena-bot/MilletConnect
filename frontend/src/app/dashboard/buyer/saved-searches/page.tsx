"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  Clock,
  GitCompare,
  Handshake,
  Heart,
  LayoutDashboard,
  Play,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatISTDate } from "@/lib/formatters";
import type { BuyerSavedSearchItem, BuyerSearchHistoryItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const BUYER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/buyer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/buyer/onboarding", icon: ShieldCheck },
  { label: "Marketplace", href: "/dashboard/buyer/marketplace", icon: Search },
  { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart },
  { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare },
  { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark, active: true },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Bulk Orders", icon: ShoppingBag, phaseTag: "Phase 5" },
];

function buildSearchUrl(query: string | null, filters: Record<string, string | boolean | null>) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  for (const [key, val] of Object.entries(filters || {})) {
    if (val !== null && val !== undefined && val !== "" && val !== false) {
      params.set(key, String(val));
    }
  }
  const qs = params.toString();
  return `/dashboard/buyer/marketplace${qs ? `?${qs}` : ""}`;
}

export default function BuyerSavedSearchesPage() {
  const [savedSearches, setSavedSearches] = useState<BuyerSavedSearchItem[]>([]);
  const [searchHistory, setSearchHistory] = useState<BuyerSearchHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        savedSearches: BuyerSavedSearchItem[];
        searchHistory: BuyerSearchHistoryItem[];
      }>("/buyer/saved-searches");
      setSavedSearches(res.data.savedSearches);
      setSearchHistory(res.data.searchHistory);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load saved searches.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/buyer/saved-searches/${id}`, { method: "DELETE" });
      setSavedSearches((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to delete saved search.");
    }
  }

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Saved Searches & Procurement History"
        subtitle="Re-run saved millet sourcing filters or inspect recent marketplace searches"
        navItems={BUYER_NAV}
      >
        {loading && <LoadingState message="Loading saved searches..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}
        {!loading && !error && (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title={`Saved Searches (${savedSearches.length})`}
                description="One-click shortcuts to your recurring sourcing filters."
              />
              <CardContent>
                {savedSearches.length === 0 ? (
                  <EmptyState
                    icon={<Bookmark className="h-6 w-6" aria-hidden="true" />}
                    title="No saved searches yet"
                    description="Run a search in the Buyer Marketplace and click Save Search to pin it here."
                    action={
                      <Link href="/dashboard/buyer/marketplace">
                        <Button size="sm">Open Buyer Marketplace</Button>
                      </Link>
                    }
                  />
                ) : (
                  <div className="space-y-3">
                    {savedSearches.map((s) => (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-millet-border bg-white p-4"
                      >
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-millet-ink">{s.name}</p>
                          <p className="text-xs text-millet-muted">
                            Query: {s.query || "Any"} • Saved {formatISTDate(s.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Link href={buildSearchUrl(s.query, s.filters)}>
                            <Button size="sm" variant="secondary">
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              Apply Search
                            </Button>
                          </Link>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDelete(s.id)}
                            aria-label={`Delete ${s.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader title="Recent Search History" />
              <CardContent>
                {searchHistory.length === 0 ? (
                  <EmptyState
                    icon={<Clock className="h-6 w-6" aria-hidden="true" />}
                    title="No search history recorded yet"
                    description="Marketplace searches run while signed in as a Buyer appear here."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {searchHistory.map((h) => (
                      <div
                        key={h.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-millet-border bg-millet-cream/40 p-3 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-millet-ink">
                            {h.query || "Filtered Search"}
                          </span>
                          <span className="ml-2 text-millet-muted">
                            ({h.resultCount} result{h.resultCount === 1 ? "" : "s"}) •{" "}
                            {formatISTDate(h.searchedAt)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge tone="cream">History</Badge>
                          <Link href={buildSearchUrl(h.query, h.filters)}>
                            <Button size="sm" variant="outline">
                              Re-run
                            </Button>
                          </Link>
                        </div>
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
