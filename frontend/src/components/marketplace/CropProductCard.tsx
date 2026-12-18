"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, GitCompare, MapPin, QrCode } from "lucide-react";
import type { MarketplaceListingItem } from "@/types/auth";
import { MILLET_VARIETY_IMAGES } from "@/lib/millet-images";
import { AgriImage } from "@/components/ui/AgriImage";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { FavouriteButton } from "./FavouriteButton";
import { InventoryAvailability } from "./InventoryAvailability";
import { PriceDisplay } from "./PriceDisplay";
import { QualityCertificationBadge } from "./QualityCertificationBadge";
import { SupplierVerificationBadge } from "./SupplierVerificationBadge";

const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1"
).replace(/\/api\/v1$/, "");

export function CropProductCard({
  listing,
  isFavourited = false,
  isCompared = false,
  onToggleCompare,
  onFavouriteChange,
}: {
  listing: MarketplaceListingItem;
  isFavourited?: boolean;
  isCompared?: boolean;
  onToggleCompare?: (id: string) => void;
  onFavouriteChange?: (listingId: string, state: boolean) => void;
}) {
  const varietyPhoto = MILLET_VARIETY_IMAGES[listing.milletType];
  const customImage = listing.imageUrls[0]
    ? listing.imageUrls[0].startsWith("/")
      ? `${API_ORIGIN}${listing.imageUrls[0]}`
      : listing.imageUrls[0]
    : null;

  return (
    <Card className="group flex h-full flex-col justify-between overflow-hidden hover:border-millet-green/40 hover:shadow-md">
      <div>
        <Link
          href={`/marketplace/${listing.id}`}
          className="relative block aspect-[4/3] w-full overflow-hidden border-b border-millet-border bg-millet-cream"
        >
          <AgriImage
            src={customImage || varietyPhoto.src}
            fallbackSrc={varietyPhoto.src}
            alt={`${listing.title} — ${varietyPhoto.alt}`}
            className="transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
            <Badge tone="cream" className="bg-white/95 shadow-sm backdrop-blur-sm">
              {listing.milletType}
            </Badge>
            {listing.organicVerified && (
              <Badge tone="gold" className="shadow-sm">
                Organic
              </Badge>
            )}
          </div>
        </Link>

        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
            <Link
              href={`/marketplace/${listing.id}`}
              className="line-clamp-1 text-base font-bold text-millet-ink transition-colors hover:text-millet-green"
            >
              {listing.title}
            </Link>
            <p className="text-xs font-medium text-millet-muted">{listing.varietyName}</p>
          </div>

          <div className="space-y-1 text-xs text-millet-muted">
            <Link
              href={`/marketplace/suppliers/${listing.supplier.id}`}
              className="flex items-center gap-1.5 font-medium text-millet-ink hover:text-millet-green"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-millet-green" aria-hidden="true" />
              <span className="truncate">
                {listing.supplier.farmOrFpoName} • {listing.cultivationDistrict},{" "}
                {listing.cultivationState}
              </span>
            </Link>
            {listing.batches[0] && (
              <Link
                href={`/traceability/${encodeURIComponent(listing.batches[0].batchCode)}`}
                className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-millet-green hover:underline"
              >
                <QrCode className="h-3 w-3" aria-hidden="true" />
                {listing.batches[0].batchCode}
              </Link>
            )}
          </div>

          <InventoryAvailability
            availableQtyKg={listing.availableQtyKg}
            minOrderQtyKg={listing.minOrderQtyKg}
          />

          <PriceDisplay
            perKg={listing.pricing.perKg}
            perQuintal={listing.pricing.perQuintal}
            perTonne={listing.pricing.perTonne}
            compact
          />
        </CardContent>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-millet-border bg-millet-cream/50 px-4 py-3">
        <div className="flex items-center gap-1.5">
          <FavouriteButton
            listingId={listing.id}
            initialFavourited={isFavourited}
            onToggle={(state) => onFavouriteChange?.(listing.id, state)}
          />
          {onToggleCompare && (
            <Button
              type="button"
              size="sm"
              variant={isCompared ? "secondary" : "outline"}
              onClick={() => onToggleCompare(listing.id)}
            >
              <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
              {isCompared ? "Compared" : "Compare"}
            </Button>
          )}
        </div>
        <Link href={`/marketplace/${listing.id}`}>
          <Button size="sm">
            View Product
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </Link>
      </div>
    </Card>
  );
}
