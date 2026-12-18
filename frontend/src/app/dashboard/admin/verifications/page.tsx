"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  ClipboardCheck,
  ExternalLink,
  FileText,
  LayoutDashboard,
  Search,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/constants";
import { formatISTDate } from "@/lib/formatters";
import type { AdminApplicationSummary } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const ADMIN_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/admin", icon: LayoutDashboard },
  {
    label: "KYC Approvals",
    href: "/dashboard/admin/verifications",
    icon: ShieldCheck,
    active: true,
  },
  { label: "Cert Audits", href: "/dashboard/admin/quality", icon: ClipboardCheck },
  { label: "Analytics", icon: BarChart3, phaseTag: "Phase 8" },
];

export default function AdminVerificationsQueuePage() {
  const [applications, setApplications] = useState<AdminApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [roleFilter, setRoleFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [search, setSearch] = useState("");

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const qs = params.toString();
      const res = await apiFetch<{ applications: AdminApplicationSummary[] }>(
        `/admin/verifications${qs ? `?${qs}` : ""}`
      );
      setApplications(res.data.applications);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load verification queue."
      );
    } finally {
      setLoading(false);
    }
  }, [roleFilter, statusFilter, search]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="KYC Verification Queue"
        subtitle="Review Farmer, Buyer, and Logistics Partner onboarding applications"
        navItems={ADMIN_NAV}
        verificationStatus="VERIFIED"
      >
        <div className="space-y-6">
          <Card>
            <CardContent className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label htmlFor="kyc-search" className="mb-1 block text-xs font-medium text-millet-muted">
                  Search Applicant / Entity
                </label>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-millet-muted"
                    aria-hidden="true"
                  />
                  <input
                    id="kyc-search"
                    type="search"
                    placeholder="Name, email, farm, FPO, or company..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-lg border border-millet-border bg-white py-2 pl-9 pr-3 text-sm text-millet-ink focus:border-millet-green focus:outline-none focus:ring-2 focus:ring-millet-green/30"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="kyc-role-filter" className="mb-1 block text-xs font-medium text-millet-muted">
                  Filter by Role
                </label>
                <select
                  id="kyc-role-filter"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                >
                  <option value="">All Roles</option>
                  <option value="FARMER">Farmer / FPO</option>
                  <option value="BUYER">Buyer</option>
                  <option value="LOGISTICS_PARTNER">Logistics Partner</option>
                </select>
              </div>

              <div>
                <label htmlFor="kyc-status-filter" className="mb-1 block text-xs font-medium text-millet-muted">
                  Filter by Status
                </label>
                <select
                  id="kyc-status-filter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
                >
                  <option value="">All Statuses</option>
                  <option value="UNDER_REVIEW">Under Review</option>
                  <option value="PENDING">Pending</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="VERIFIED">Verified</option>
                </select>
              </div>
            </CardContent>
          </Card>

          {loading && <LoadingState message="Loading stakeholder verification queue..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadQueue} />}
          {!loading && !error && (
            <Card>
              <CardHeader
                title={`Applications (${applications.length})`}
                description="Select an application to inspect submitted details, documents, and audit history."
              />
              <CardContent>
                {applications.length === 0 ? (
                  <EmptyState
                    icon={<ShieldCheck className="h-6 w-6" aria-hidden="true" />}
                    title="No matching applications"
                    description="Try clearing your search or changing the role/status filter."
                  />
                ) : (
                  <div className="space-y-3">
                    {applications.map((app) => (
                      <div
                        key={app.userId}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-millet-border bg-white p-4 transition-colors hover:bg-millet-cream/40"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-semibold text-millet-ink">
                              {app.entityName}
                            </span>
                            <Badge tone="cream">{ROLE_LABELS[app.role]}</Badge>
                            <VerificationBadge status={app.verificationStatus} />
                          </div>
                          <p className="text-xs text-millet-muted">
                            {app.fullName} ({app.email}) • {app.location}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-millet-muted">
                            <span className="inline-flex items-center gap-1">
                              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                              {app.documentCount} document(s)
                            </span>
                            {app.resubmissionCount > 0 && (
                              <span>Resubmissions: {app.resubmissionCount}</span>
                            )}
                            {app.lastSubmittedAt && (
                              <span>Submitted: {formatISTDate(app.lastSubmittedAt)}</span>
                            )}
                          </div>
                        </div>

                        <Link href={`/dashboard/admin/verifications/${app.userId}`}>
                          <Button size="sm" variant="secondary">
                            Review Application
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </DashboardShell>
    </RoleGuard>
  );
}
