"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  ExternalLink,
  GitCompare,
  MapPin,
  QrCode,
  Sprout,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { getCompareIds, toggleCompareId } from "@/lib/compare-storage";
import {
  CULTIVATION_PRACTICE_LABELS,
  GRAIN_GRADE_LABELS,
  HARVEST_SEASON_LABELS,
} from "@/lib/constants";
import { formatISTDate } from "@/lib/formatters";
import type { MarketplaceListingItem } from "@/types/auth";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { MILLET_VARIETY_IMAGES } from "@/lib/millet-images";
import { AgriImage } from "@/components/ui/AgriImage";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { FavouriteButton } from "@/components/marketplace/FavouriteButton";
import { InventoryAvailability } from "@/components/marketplace/InventoryAvailability";
import { PriceDisplay } from "@/components/marketplace/PriceDisplay";
import { QualityCertificationBadge } from "@/components/marketplace/QualityCertificationBadge";
import { SupplierVerificationBadge } from "@/components/marketplace/SupplierVerificationBadge";
import { QuotationRequestForm } from "@/components/commerce/QuotationRequestForm";

const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1"
).replace(/\/api\/v1$/, "");

export default function MarketplaceListingDetailPage() {
  const params = useParams<{ listingId: string }>();
  const listingId = params?.listingId;

  const [listing, setListing] = useState<MarketplaceListingItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  useEffect(() => {
    setCompareIds(getCompareIds());
  }, []);

  const loadDetail = useCallback(async () => {
    if (!listingId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ listing: MarketplaceListingItem }>(
        `/marketplace/listings/${listingId}`
      );
      setListing(res.data.listing);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Unable to load product details."
      );
    } finally {
      setLoading(false);
    }
  }, [listingId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  return (
    <div className="min-h-screen bg-millet-cream">
      <Navbar />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/marketplace">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Marketplace
            </Button>
          </Link>
          {compareIds.length > 0 && (
            <Link href={`/dashboard/buyer/compare?ids=${compareIds.join(",")}`}>
              <Button size="sm" variant="secondary">
                <GitCompare className="h-4 w-4" aria-hidden="true" />
                Compare ({compareIds.length}/4)
              </Button>
            </Link>
          )}
        </div>

        {loading && <LoadingState message="Loading product details..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadDetail} />}

        {!loading && !error && listing && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                {(() => {
                  const varietyPhoto = MILLET_VARIETY_IMAGES[listing.milletType];
                  const galleryUrls =
                    listing.imageUrls.length > 0
                      ? listing.imageUrls.map((u) => (u.startsWith("/") ? `${API_ORIGIN}${u}` : u))
                      : [varietyPhoto.src];
                  return (
                    <div
                      className={`grid gap-3 ${
                        galleryUrls.length > 1 ? "sm:grid-cols-2" : "grid-cols-1"
                      }`}
                    >
                      {galleryUrls.map((src, idx) => (
                        <div
                          key={`${src}-${idx}`}
                          className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-millet-border bg-white shadow-sm"
                        >
                          <AgriImage
                            src={src}
                            fallbackSrc={varietyPhoto.src}
                            alt={`${listing.title} — ${varietyPhoto.alt}`}
                            priority={idx === 0}
                          />
                        </div>
                      ))}
                    </div>
                  );
                })()}

                <Card>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="green" icon={<Sprout className="h-3.5 w-3.5" aria-hidden="true" />}>
                        {listing.milletType}
                      </Badge>
                      <SupplierVerificationBadge
                        status={listing.supplier.verificationStatus}
                        isFpo={listing.supplier.isFpo}
                      />
                      <QualityCertificationBadge
                        isCertified={listing.quality.isCertified}
                        grade={listing.quality.grade}
                        organicVerified={listing.organicVerified}
                      />
                    </div>

                    <div>
                      <h1 className="text-2xl font-bold text-millet-ink sm:text-3xl">
                        {listing.title}
                      </h1>
                      <p className="mt-1 text-sm font-medium text-millet-muted">
                        Cultivar / Variety: {listing.varietyName} • Practice:{" "}
                        {CULTIVATION_PRACTICE_LABELS[listing.cultivationPractice]}
                      </p>
                    </div>

                    {listing.description && (
                      <p className="text-sm leading-relaxed text-millet-ink">
                        {listing.description}
                      </p>
                    )}

                    <div className="grid gap-3 rounded-xl border border-millet-border bg-millet-cream/50 p-4 text-xs sm:grid-cols-2">
                      <div className="flex items-start gap-2">
                        <MapPin className="mt-0.5 h-4 w-4 text-millet-green" aria-hidden="true" />
                        <div>
                          <span className="block text-millet-muted">Cultivation Region</span>
                          <strong className="text-millet-ink">
                            {listing.cultivationDistrict}, {listing.cultivationState}
                          </strong>
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        <Calendar className="mt-0.5 h-4 w-4 text-millet-green" aria-hidden="true" />
                        <div>
                          <span className="block text-millet-muted">Harvest Date &amp; Season</span>
                          <strong className="text-millet-ink">
                            {formatISTDate(listing.harvestDate)} (
                            {HARVEST_SEASON_LABELS[listing.harvestSeason]})
                          </strong>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Right Column: Pricing, Live Stock, Supplier & Actions */}
              <div className="space-y-4 lg:col-span-5">
                <Card>
                  <CardHeader
                    title="Pricing & Live Availability"
                    description={`Listed ${formatISTDate(listing.createdAt)}`}
                  />
                  <CardContent className="space-y-4">
                    <PriceDisplay
                      perKg={listing.pricing.perKg}
                      perQuintal={listing.pricing.perQuintal}
                      perTonne={listing.pricing.perTonne}
                    />
                    <InventoryAvailability
                      availableQtyKg={listing.availableQtyKg}
                      minOrderQtyKg={listing.minOrderQtyKg}
                    />
                    <div className="flex flex-wrap gap-2 pt-2">
                      <FavouriteButton listingId={listing.id} />
                      <Button
                        type="button"
                        size="sm"
                        variant={compareIds.includes(listing.id) ? "secondary" : "outline"}
                        onClick={() => setCompareIds(toggleCompareId(listing.id).ids)}
                      >
                        <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                        {compareIds.includes(listing.id) ? "In Comparison" : "Add to Compare"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader title="Verified Supplier Profile" />
                  <CardContent className="space-y-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-millet-ink">
                        {listing.supplier.farmOrFpoName}
                      </span>
                      <SupplierVerificationBadge
                        status={listing.supplier.verificationStatus}
                        isFpo={listing.supplier.isFpo}
                      />
                    </div>
                    <p className="text-xs text-millet-muted">
                      {listing.supplier.district}, {listing.supplier.state}, India
                    </p>
                    <Link href={`/marketplace/suppliers/${listing.supplier.id}`}>
                      <Button size="sm" variant="secondary" className="w-full">
                        View Supplier Profile &amp; Lots
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              </div>
            </div>

            {/* Approved Quality Attributes & Traceable Batches */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader
                  title="Approved Quality Inspection"
                  description="Only admin-verified lab quality metrics are displayed."
                />
                <CardContent>
                  {!listing.quality.isCertified ? (
                    <p className="text-sm text-millet-muted">
                      No approved quality certification is published for this listing yet.
                    </p>
                  ) : (
                    <div className="space-y-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-millet-ink">
                          {listing.quality.labName}
                        </span>
                        <Badge tone="green">
                          {listing.quality.grade ? GRAIN_GRADE_LABELS[listing.quality.grade] : "Verified"}
                        </Badge>
                      </div>
                      <p className="font-mono text-xs text-millet-muted">
                        Certificate Ref: {listing.quality.certificationRef}
                      </p>
                      <div className="grid grid-cols-3 gap-2 rounded-xl bg-millet-cream p-3 text-center text-xs">
                        <div>
                          <span className="block text-millet-muted">Moisture</span>
                          <strong className="text-millet-ink">{listing.quality.moisturePercent}%</strong>
                        </div>
                        <div>
                          <span className="block text-millet-muted">Grain Purity</span>
                          <strong className="text-millet-ink">{listing.quality.grainPurityPercent}%</strong>
                        </div>
                        <div>
                          <span className="block text-millet-muted">Foreign Matter</span>
                          <strong className="text-millet-ink">
                            {listing.quality.foreignMatterPercent}%
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader
                  title="Traceable Inventory Batches"
                  description="Inspect live batch provenance via public QR traceability."
                />
                <CardContent>
                  {listing.batches.length === 0 ? (
                    <p className="text-sm text-millet-muted">
                      No available batches currently allocated to this listing.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {listing.batches.map((b) => (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-millet-border bg-white p-3 text-xs"
                        >
                          <div>
                            <span className="font-mono font-bold text-millet-green">
                              {b.batchCode}
                            </span>
                            <p className="text-millet-muted">
                              Available: {b.availableQtyKg} kg
                              {b.warehouse ? ` • ${b.warehouse.name}` : ""}
                            </p>
                          </div>
                          <Link href={`/traceability/${encodeURIComponent(b.batchCode)}`}>
                            <Button size="sm" variant="outline">
                              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                              View Traceability
                            </Button>
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <QuotationRequestForm listing={listing} />
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
