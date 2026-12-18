"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, MapPin, Users } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { INDIAN_STATES, INITIAL_MILLET_VARIETIES } from "@/lib/constants";
import type { MarketplacePagination, MarketplaceSupplierSummary } from "@/types/auth";
import { Navbar } from "@/components/layout/Navbar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { Pagination } from "@/components/marketplace/Pagination";
import { SupplierVerificationBadge } from "@/components/marketplace/SupplierVerificationBadge";

export default function MarketplaceSuppliersPage() {
  const [suppliers, setSuppliers] = useState<MarketplaceSupplierSummary[]>([]);
  const [pagination, setPagination] = useState<MarketplacePagination>({
    page: 1,
    limit: 12,
    totalCount: 0,
    totalPages: 1,
  });
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const [milletType, setMilletType] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (state) params.set("state", state);
      if (milletType) params.set("milletType", milletType);
      params.set("page", String(page));
      params.set("limit", "12");

      const res = await apiFetch<{
        suppliers: MarketplaceSupplierSummary[];
        pagination: MarketplacePagination;
      }>(`/marketplace/suppliers?${params.toString()}`, { skipAuthRefresh: true });
      setSuppliers(res.data.suppliers);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load verified suppliers.");
    } finally {
      setLoading(false);
    }
  }, [q, state, milletType, page]);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  return (
    <div className="min-h-screen bg-millet-cream">
      <Navbar />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
        <div>
          <Badge tone="green" icon={<Users className="h-3.5 w-3.5" aria-hidden="true" />}>
            Verified Supplier Directory
          </Badge>
          <h1 className="mt-2 text-2xl font-bold text-millet-ink sm:text-3xl">
            Verified Millet Farmers &amp; FPOs
          </h1>
          <p className="mt-1 text-sm text-millet-muted">
            Public regional profiles of KYC-verified dryland millet producers.
          </p>
        </div>

        <Card>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <input
              type="search"
              aria-label="Search suppliers"
              placeholder="Search FPO, farmer, or district..."
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
              className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
            />
            <select
              aria-label="Filter by state"
              value={state}
              onChange={(e) => {
                setPage(1);
                setState(e.target.value);
              }}
              className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
            >
              <option value="">All States</option>
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by millet"
              value={milletType}
              onChange={(e) => {
                setPage(1);
                setMilletType(e.target.value);
              }}
              className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
            >
              <option value="">All Millet Varieties</option>
              {INITIAL_MILLET_VARIETIES.map((v) => (
                <option key={v.code} value={v.code}>
                  {v.commonName}
                </option>
              ))}
            </select>
          </CardContent>
        </Card>

        {loading && <LoadingState message="Loading verified suppliers..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadSuppliers} />}
        {!loading && !error && suppliers.length === 0 && (
          <EmptyState
            title="No verified suppliers found"
            description="Try adjusting your state or millet filters."
          />
        )}
        {!loading && !error && suppliers.length > 0 && (
          <>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {suppliers.map((sup) => (
                <Card key={sup.id}>
                  <CardContent className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="text-base font-bold text-millet-ink">{sup.farmOrFpoName}</h2>
                      <SupplierVerificationBadge status={sup.verificationStatus} isFpo={sup.isFpo} />
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-millet-muted">
                      <MapPin className="h-3.5 w-3.5 text-millet-green" aria-hidden="true" />
                      {sup.district}, {sup.state}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {sup.primaryMillets.map((m) => (
                        <Badge key={m} tone="cream">
                          {m}
                        </Badge>
                      ))}
                    </div>
                    <div className="flex items-center justify-between pt-2 text-xs">
                      <span className="text-millet-muted">
                        Active Listings: <strong>{sup.activeListingCount ?? 0}</strong>
                      </span>
                      <Link href={`/marketplace/suppliers/${sup.id}`}>
                        <Button size="sm" variant="secondary">
                          View Profile
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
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
      </main>
    </div>
  );
}
