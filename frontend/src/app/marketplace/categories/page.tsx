"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Sprout } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatINR, formatWeightFromKg } from "@/lib/formatters";
import type { MarketplaceCategoryItem } from "@/types/auth";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { MILLET_VARIETY_IMAGES } from "@/lib/millet-images";
import { AgriImage } from "@/components/ui/AgriImage";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function MarketplaceCategoriesPage() {
  const [categories, setCategories] = useState<MarketplaceCategoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ categories: MarketplaceCategoryItem[] }>(
        "/marketplace/categories",
        { skipAuthRefresh: true }
      );
      setCategories(res.data.categories);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load millet categories."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  return (
    <div className="min-h-screen bg-millet-cream">
      <Navbar />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
        <div>
          <Badge tone="green" icon={<Sprout className="h-3.5 w-3.5" aria-hidden="true" />}>
            Millet Categories
          </Badge>
          <h1 className="mt-2 text-2xl font-bold text-millet-ink sm:text-3xl">
            Browse Dryland Millet Varieties
          </h1>
          <p className="mt-1 text-sm text-millet-muted">
            Live listing counts and available tonnage directly from verified Indian farms and FPOs.
          </p>
        </div>

        {loading && <LoadingState message="Loading millet categories..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadCategories} />}
        {!loading && !error && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((cat) => {
              const photo = MILLET_VARIETY_IMAGES[cat.code];
              return (
                <Card key={cat.code} className="group flex flex-col justify-between overflow-hidden hover:border-millet-green/40 hover:shadow-md">
                  <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-millet-border bg-millet-cream">
                    <AgriImage
                      src={photo.src}
                      alt={photo.alt}
                      className="transition-transform duration-300 group-hover:scale-105"
                    />
                  </div>
                  <CardContent className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-bold text-millet-ink">{cat.commonName}</h2>
                      <p className="text-xs font-medium text-millet-green">{cat.englishName}</p>
                    </div>
                    <Badge tone="cream">{cat.code}</Badge>
                  </div>
                  <p className="text-xs italic text-millet-muted">{cat.botanicalName}</p>
                  <p className="text-sm text-millet-muted">{cat.climateProfile}</p>
                  <div className="rounded-lg bg-millet-cream p-3 text-xs space-y-1">
                    <p>
                      Active Listings: <strong>{cat.activeListingCount}</strong>
                    </p>
                    <p>
                      Available Stock:{" "}
                      <strong>{formatWeightFromKg(cat.availableQtyKg, "TONNE")}</strong>
                    </p>
                    <p>
                      Starting From:{" "}
                      <strong>
                        {cat.minPricePerKgInr !== null
                          ? `${formatINR(cat.minPricePerKgInr)}/kg`
                          : "—"}
                      </strong>
                    </p>
                  </div>
                  <Link href={`/marketplace?milletType=${cat.code}`}>
                    <Button size="sm" className="w-full">
                      Browse {cat.commonName}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </Link>
                </CardContent>
              </Card>
              );
            })}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
