"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  ExternalLink,
  GitCompare,
  Handshake,
  Heart,
  LayoutDashboard,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getCompareIds, toggleCompareId } from "@/lib/compare-storage";
import { formatINR, formatWeightFromKg } from "@/lib/formatters";
import type { BuyerFavouriteItem } from "@/types/auth";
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
  { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart, active: true },
  { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare },
  { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Bulk Orders", icon: ShoppingBag, phaseTag: "Phase 5" },
];

export default function BuyerFavouritesPage() {
  const [favourites, setFavourites] = useState<BuyerFavouriteItem[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCompareIds(getCompareIds());
  }, []);

  const loadFavourites = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ favourites: BuyerFavouriteItem[] }>("/buyer/favourites");
      setFavourites(res.data.favourites);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load favourites.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFavourites();
  }, [loadFavourites]);

  async function handleRemove(favouriteId: string) {
    try {
      await apiFetch(`/buyer/favourites/${favouriteId}`, { method: "DELETE" });
      setFavourites((prev) => prev.filter((f) => f.favouriteId !== favouriteId));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to remove favourite.");
    }
  }

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Shortlisted Millet Listings"
        subtitle="Manage your favourite lots and launch side-by-side price & quality comparisons"
        navItems={BUYER_NAV}
      >
        {loading && <LoadingState message="Loading shortlisted listings..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadFavourites} />}
        {!loading && !error && (
          <Card>
            <CardHeader
              title={`Shortlist (${favourites.length})`}
              description="Compare up to 4 shortlisted crops side-by-side."
              action={
                compareIds.length > 0 && (
                  <Link href={`/dashboard/buyer/compare?ids=${compareIds.join(",")}`}>
                    <Button size="sm">Compare ({compareIds.length}/4)</Button>
                  </Link>
                )
              }
            />
            <CardContent>
              {favourites.length === 0 ? (
                <EmptyState
                  icon={<Heart className="h-6 w-6" aria-hidden="true" />}
                  title="No shortlisted listings yet"
                  description="Browse the MilletConnect marketplace and shortlist verified lots to track pricing and quality."
                  action={
                    <Link href="/dashboard/buyer/marketplace">
                      <Button size="sm">Browse Marketplace</Button>
                    </Link>
                  }
                />
              ) : (
                <div className="space-y-3">
                  {favourites.map((fav) => (
                    <div
                      key={fav.favouriteId}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-millet-border bg-white p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="cream">{fav.listing.milletType}</Badge>
                          <Link
                            href={`/marketplace/${fav.listing.id}`}
                            className="text-base font-bold text-millet-ink hover:text-millet-green"
                          >
                            {fav.listing.title}
                          </Link>
                          {fav.listing.organicVerified && <Badge tone="green">Organic Verified</Badge>}
                        </div>
                        <p className="text-xs text-millet-muted">
                          {fav.listing.supplier.farmOrFpoName} • {fav.listing.cultivationDistrict},{" "}
                          {fav.listing.cultivationState} • Available:{" "}
                          {formatWeightFromKg(fav.listing.availableQtyKg, "QUINTAL")} •{" "}
                          <strong>{formatINR(fav.listing.pricing.perQuintal)}/quintal</strong>
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant={compareIds.includes(fav.listing.id) ? "secondary" : "outline"}
                          onClick={() => setCompareIds(toggleCompareId(fav.listing.id).ids)}
                        >
                          <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                          {compareIds.includes(fav.listing.id) ? "Comparing" : "Compare"}
                        </Button>
                        <Link href={`/marketplace/${fav.listing.id}`}>
                          <Button size="sm" variant="outline">
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </Link>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleRemove(fav.favouriteId)}
                          aria-label={`Remove ${fav.listing.title}`}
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
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
