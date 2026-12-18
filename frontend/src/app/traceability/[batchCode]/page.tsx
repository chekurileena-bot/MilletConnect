"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  BadgeCheck,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Sprout,
  Warehouse,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { CULTIVATION_PRACTICE_LABELS, GRAIN_GRADE_LABELS, HARVEST_SEASON_LABELS } from "@/lib/constants";
import { formatISTDate, formatWeightFromKg } from "@/lib/formatters";
import type { PublicTraceabilityData } from "@/types/auth";
import { Navbar } from "@/components/layout/Navbar";
import { Badge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function PublicTraceabilityPage() {
  const params = useParams<{ batchCode: string }>();
  const batchCode = params?.batchCode;

  const [data, setData] = useState<PublicTraceabilityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTraceability = useCallback(async () => {
    if (!batchCode) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ traceability: PublicTraceabilityData }>(
        `/traceability/${encodeURIComponent(batchCode)}`,
        { skipAuthRefresh: true }
      );
      setData(res.data.traceability);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to load batch traceability record."
      );
    } finally {
      setLoading(false);
    }
  }, [batchCode]);

  useEffect(() => {
    loadTraceability();
  }, [loadTraceability]);

  return (
    <div className="min-h-screen bg-millet-cream">
      <Navbar />

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {loading && <LoadingState message="Verifying public batch provenance..." />}
        {!loading && error && <ErrorState title="Traceability Not Found" message={error} onRetry={loadTraceability} />}

        {!loading && !error && data && (
          <>
            {/* Provenance Hero */}
            <Card className="border-millet-green/25 bg-white">
              <CardContent className="flex flex-wrap items-center justify-between gap-6">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="green" icon={<Sprout className="h-3.5 w-3.5" aria-hidden="true" />}>
                      {data.crop.milletType}
                    </Badge>
                    <Badge tone="cream" className="font-mono">
                      {data.batchCode}
                    </Badge>
                    {data.origin.isVerifiedSupplier && (
                      <Badge
                        tone="green"
                        icon={<BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Verified Supplier
                      </Badge>
                    )}
                    {data.crop.organicVerified && (
                      <Badge
                        tone="green"
                        icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Organic Verified
                      </Badge>
                    )}
                  </div>
                  <h1 className="text-2xl font-bold text-millet-ink sm:text-3xl">
                    {data.crop.title}
                  </h1>
                  <p className="text-sm text-millet-muted">
                    Cultivar: <strong className="text-millet-ink">{data.crop.varietyName}</strong> •
                    Practice:{" "}
                    <strong className="text-millet-ink">
                      {CULTIVATION_PRACTICE_LABELS[data.crop.cultivationPractice]}
                    </strong>
                  </p>
                  <p className="text-xs text-millet-muted">
                    Harvested: {formatISTDate(data.crop.harvestDate)} (
                    {HARVEST_SEASON_LABELS[data.crop.harvestSeason]}) • Batch Size:{" "}
                    {formatWeightFromKg(Number(data.initialQtyKg), "KG")}
                  </p>
                </div>

                {data.qrCodeDataUrl && (
                  <div className="text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={data.qrCodeDataUrl}
                      alt={`QR Code for ${data.batchCode}`}
                      className="h-28 w-28 rounded-xl border border-millet-border bg-white p-1.5"
                    />
                    <span className="mt-1 block text-[11px] font-medium text-millet-muted">
                      Verified Provenance QR
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Origin & Warehouse (Sanitized non-sensitive fields only) */}
            <div className="grid gap-5 md:grid-cols-2">
              <Card>
                <CardHeader
                  title="Regional Farm / FPO Origin"
                  description="Public district & state provenance (confidential details masked)."
                />
                <CardContent className="space-y-2 text-sm">
                  <p className="flex items-center gap-2 font-semibold text-millet-ink">
                    <MapPin className="h-4 w-4 text-millet-green" aria-hidden="true" />
                    {data.origin.farmOrFpoName} {data.origin.isFpo ? "(FPO)" : ""}
                  </p>
                  <p className="text-millet-muted">
                    {data.origin.district}, {data.origin.state}, India
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader
                  title="Storage & Warehouse Hub"
                  description="Current storage facility handling this batch."
                />
                <CardContent className="space-y-2 text-sm">
                  {data.warehouse ? (
                    <>
                      <p className="flex items-center gap-2 font-semibold text-millet-ink">
                        <Warehouse className="h-4 w-4 text-millet-green" aria-hidden="true" />
                        {data.warehouse.name} ({data.warehouse.code})
                      </p>
                      <p className="text-millet-muted">
                        {data.warehouse.city}, {data.warehouse.district}, {data.warehouse.state} •{" "}
                        {data.warehouse.storageType}
                      </p>
                    </>
                  ) : (
                    <p className="text-millet-muted">Direct Farm-Gate Storage ({data.origin.district})</p>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Approved Quality Certifications */}
            <Card>
              <CardHeader
                title="Verified Lab Quality Certifications"
                description="Only compliance-approved inspection records appear publicly."
              />
              <CardContent>
                {data.approvedCertifications.length === 0 ? (
                  <EmptyState
                    title="Quality verification pending"
                    description="No admin-approved quality lab certificates are published for this batch yet."
                  />
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {data.approvedCertifications.map((cert) => (
                      <div
                        key={cert.id}
                        className="rounded-xl border border-millet-green/25 bg-millet-sage-soft/40 p-4 text-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-millet-ink">{cert.labName}</span>
                          <Badge tone="green">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            {GRAIN_GRADE_LABELS[cert.grainGrade]}
                          </Badge>
                        </div>
                        <p className="mt-1 font-mono text-xs text-millet-muted">
                          Ref: {cert.certificationRef}
                        </p>
                        <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-white p-2.5 text-center text-xs">
                          <div>
                            <span className="block text-millet-muted">Moisture</span>
                            <strong className="text-millet-ink">{cert.moisturePercent}%</strong>
                          </div>
                          <div>
                            <span className="block text-millet-muted">Purity</span>
                            <strong className="text-millet-ink">{cert.grainPurityPercent}%</strong>
                          </div>
                          <div>
                            <span className="block text-millet-muted">Foreign</span>
                            <strong className="text-millet-ink">{cert.foreignMatterPercent}%</strong>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Farm-to-Warehouse Traceability Timeline */}
            <Card>
              <CardHeader
                title="Batch Provenance & Movement Timeline"
                description="Verified lifecycle events recorded in Asia/Kolkata (IST)."
              />
              <CardContent>
                <ol className="space-y-4">
                  {data.timeline.map((ev) => (
                    <li key={ev.id} className="border-l-2 border-millet-green/30 pl-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Badge tone="green">{ev.stage.replace(/_/g, " ")}</Badge>
                          <span className="text-sm font-semibold text-millet-ink">{ev.title}</span>
                        </div>
                        <span className="text-xs text-millet-muted">
                          {formatISTDate(ev.occurredAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-millet-muted">
                        {ev.location}
                        {ev.details ? ` — ${ev.details}` : ""}
                      </p>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>

            <div className="text-center text-xs text-millet-muted">
              <Link href="/" className="font-semibold text-millet-green hover:underline">
                Powered by MilletConnect Traceability
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
