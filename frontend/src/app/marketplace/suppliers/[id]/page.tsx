"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Award, MapPin, QrCode } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { GRAIN_GRADE_LABELS } from "@/lib/constants";
import type {
  GrainGrade,
  MarketplaceListingItem,
  MarketplaceSupplierSummary,
  MilletType,
} from "@/types/auth";
import { Navbar } from "@/components/layout/Navbar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { CropProductCard } from "@/components/marketplace/CropProductCard";
import { SupplierVerificationBadge } from "@/components/marketplace/SupplierVerificationBadge";

interface SupplierDetailPayload {
  supplier: MarketplaceSupplierSummary;
  activeListings: MarketplaceListingItem[];
  publicBatches: {
    id: string;
    batchCode: string;
    availableQtyKg: number;
    listingTitle: string;
    milletType: MilletType;
  }[];
  approvedCertifications: {
    id: string;
    batchCode: string;
    labName: string;
    certificationRef: string;
    grainGrade: GrainGrade;
    moisturePercent: string;
    grainPurityPercent: string;
  }[];
}

export default function PublicSupplierProfilePage() {
  const params = useParams<{ id: string }>();
  const supplierId = params?.id;

  const [data, setData] = useState<SupplierDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSupplier = useCallback(async () => {
    if (!supplierId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<SupplierDetailPayload>(`/marketplace/suppliers/${supplierId}`, {
        skipAuthRefresh: true,
      });
      setData(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load supplier profile.");
    } finally {
      setLoading(false);
    }
  }, [supplierId]);

  useEffect(() => {
    loadSupplier();
  }, [loadSupplier]);

  return (
    <div className="min-h-screen bg-millet-cream">
      <Navbar />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <Link href="/marketplace/suppliers">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All Verified Suppliers
          </Button>
        </Link>

        {loading && <LoadingState message="Loading public supplier profile..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadSupplier} />}
        {!loading && !error && data && (
          <>
            <Card>
              <CardContent className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-2xl font-bold text-millet-ink">
                      {data.supplier.farmOrFpoName}
                    </h1>
                    <SupplierVerificationBadge
                      status={data.supplier.verificationStatus}
                      isFpo={data.supplier.isFpo}
                    />
                  </div>
                  <p className="flex items-center gap-1.5 text-sm text-millet-muted">
                    <MapPin className="h-4 w-4 text-millet-green" aria-hidden="true" />
                    {data.supplier.district}, {data.supplier.state}, India
                    {data.supplier.farmingExperienceYears !== null &&
                    data.supplier.farmingExperienceYears !== undefined
                      ? ` • ${data.supplier.farmingExperienceYears} yrs experience`
                      : ""}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {data.supplier.primaryMillets.map((m) => (
                      <Badge key={m} tone="cream">
                        {m}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="rounded-xl bg-millet-cream p-3.5 text-xs text-millet-muted">
                  Public KYC-verified profile. Personal identity documents and private contact
                  details are never exposed.
                </div>
              </CardContent>
            </Card>

            <section className="space-y-4">
              <h2 className="text-lg font-bold text-millet-ink">
                Active Crop Listings ({data.activeListings.length})
              </h2>
              {data.activeListings.length === 0 ? (
                <EmptyState
                  title="No active listings right now"
                  description="Check back soon for upcoming millet harvests from this supplier."
                />
              ) : (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {data.activeListings.map((listing) => (
                    <CropProductCard key={listing.id} listing={listing} />
                  ))}
                </div>
              )}
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Public Batch Traceability" />
                <CardContent>
                  {data.publicBatches.length === 0 ? (
                    <p className="text-sm text-millet-muted">No public batches available.</p>
                  ) : (
                    <div className="space-y-2">
                      {data.publicBatches.map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between rounded-lg border border-millet-border bg-white p-3 text-xs"
                        >
                          <div>
                            <span className="font-mono font-bold text-millet-green">
                              {b.batchCode}
                            </span>
                            <p className="text-millet-muted">
                              {b.listingTitle} • {b.availableQtyKg} kg
                            </p>
                          </div>
                          <Link href={`/traceability/${encodeURIComponent(b.batchCode)}`}>
                            <Button size="sm" variant="outline">
                              <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                              QR Trace
                            </Button>
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Approved Quality Certifications" />
                <CardContent>
                  {data.approvedCertifications.length === 0 ? (
                    <p className="text-sm text-millet-muted">
                      No approved quality certificates published yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.approvedCertifications.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg border border-millet-border bg-millet-sage-soft/40 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-millet-ink">{c.labName}</span>
                            <Badge
                              tone="green"
                              icon={<Award className="h-3 w-3" aria-hidden="true" />}
                            >
                              {GRAIN_GRADE_LABELS[c.grainGrade]}
                            </Badge>
                          </div>
                          <p className="mt-1 text-millet-muted">
                            Batch: {c.batchCode} • Moisture: {c.moisturePercent}% • Purity:{" "}
                            {c.grainPurityPercent}%
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
