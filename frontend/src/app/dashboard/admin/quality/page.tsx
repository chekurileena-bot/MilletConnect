"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  LayoutDashboard,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { apiDownloadBlob, apiFetch, ApiClientError } from "@/lib/api";
import { GRAIN_GRADE_LABELS } from "@/lib/constants";
import { formatISTDate } from "@/lib/formatters";
import type { QualityCertificationItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const ADMIN_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/admin", icon: LayoutDashboard },
  { label: "KYC Approvals", href: "/dashboard/admin/verifications", icon: ShieldCheck },
  { label: "Cert Audits", href: "/dashboard/admin/quality", icon: ClipboardCheck, active: true },
  { label: "Analytics", icon: BarChart3, phaseTag: "Phase 8" },
];

export default function AdminQualityVerificationPage() {
  const [certs, setCerts] = useState<QualityCertificationItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});
  const [actingId, setActingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const loadCerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : "";
      const res = await apiFetch<{ certifications: QualityCertificationItem[] }>(
        `/admin/quality/certifications${qs}`
      );
      setCerts(res.data.certifications);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load quality certification queue."
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadCerts();
  }, [loadCerts]);

  async function handleDownloadReport(certId: string) {
    setActionErr(null);
    try {
      const { blob, filename } = await apiDownloadBlob(`/quality/certifications/${certId}/report`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionErr(err instanceof ApiClientError ? err.message : "Unable to download report.");
    }
  }

  async function handleDecision(certId: string, decision: "APPROVE" | "REJECT") {
    setActionErr(null);
    setActionMsg(null);
    const remarks = (remarksMap[certId] || "").trim();
    if (decision === "REJECT" && remarks.length < 5) {
      setActionErr("Please enter clear rejection remarks (at least 5 characters).");
      return;
    }

    setActingId(certId);
    try {
      await apiFetch(`/admin/quality/certifications/${certId}/decision`, {
        method: "PATCH",
        body: JSON.stringify({
          decision,
          adminRemarks: remarks || undefined,
        }),
      });
      setActionMsg(
        decision === "APPROVE"
          ? "Quality certification approved and public batch traceability updated."
          : "Quality certification rejected."
      );
      await loadCerts();
    } catch (err) {
      setActionErr(err instanceof ApiClientError ? err.message : "Decision failed.");
    } finally {
      setActingId(null);
    }
  }

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Quality & Organic Certification Review"
        subtitle="Audit lab moisture, purity, foreign matter reports and verify organic claims"
        navItems={ADMIN_NAV}
        verificationStatus="VERIFIED"
      >
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <label htmlFor="quality-status-filter" className="mr-2 text-xs font-medium text-millet-muted">
                Filter Status:
              </label>
              <select
                id="quality-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
              >
                <option value="">All Submissions</option>
                <option value="UNDER_REVIEW">Under Review</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>
          </div>

          {actionErr && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{actionErr}</span>
            </div>
          )}
          {actionMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-millet-green/30 bg-millet-sage-soft p-3.5 text-sm font-medium text-millet-green"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{actionMsg}</span>
            </div>
          )}

          {loading && <LoadingState message="Loading submitted quality certifications..." />}
          {!loading && error && <ErrorState message={error} onRetry={loadCerts} />}
          {!loading && !error && (
            <Card>
              <CardHeader
                title={`Quality Certification Queue (${certs.length})`}
                description="Organic certification flags promote crop listings to ORGANIC_VERIFIED only upon approval."
              />
              <CardContent>
                {certs.length === 0 ? (
                  <EmptyState
                    icon={<FileCheck2 className="h-6 w-6" aria-hidden="true" />}
                    title="No quality certifications in queue"
                    description="Quality lab reports submitted by verified farmers will appear here."
                  />
                ) : (
                  <div className="space-y-4">
                    {certs.map((c) => (
                      <div
                        key={c.id}
                        className="space-y-3 rounded-xl border border-millet-border bg-white p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold text-millet-green">
                                {c.batch?.batchCode}
                              </span>
                              <span className="text-sm font-semibold text-millet-ink">
                                {c.batch?.cropListing?.title} ({c.batch?.cropListing?.varietyName})
                              </span>
                              <Badge
                                tone={
                                  c.status === "APPROVED"
                                    ? "green"
                                    : c.status === "REJECTED"
                                      ? "red"
                                      : "amber"
                                }
                              >
                                {c.status}
                              </Badge>
                              {c.isOrganicCert && <Badge tone="green">Organic Claim</Badge>}
                            </div>
                            <p className="text-xs text-millet-muted">
                              Supplier: {c.batch?.farmerProfile?.farmOrFpoName} (
                              {c.batch?.farmerProfile?.district}, {c.batch?.farmerProfile?.state}) •
                              Lab: {c.labName} • Ref: {c.certificationRef} • Inspected:{" "}
                              {formatISTDate(c.inspectionDate)}
                            </p>
                            <p className="text-xs font-medium text-millet-ink">
                              Grade: {GRAIN_GRADE_LABELS[c.grainGrade]} • Moisture:{" "}
                              {c.moisturePercent}% • Purity: {c.grainPurityPercent}% • Foreign
                              Matter: {c.foreignMatterPercent}%
                            </p>
                          </div>

                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleDownloadReport(c.id)}
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            Inspect Report
                          </Button>
                        </div>

                        {c.status === "UNDER_REVIEW" && (
                          <div className="flex flex-wrap items-center gap-3 border-t border-millet-border pt-3">
                            <input
                              type="text"
                              placeholder="Review remarks (required if rejecting)..."
                              value={remarksMap[c.id] || ""}
                              onChange={(e) =>
                                setRemarksMap((prev) => ({ ...prev, [c.id]: e.target.value }))
                              }
                              className="min-w-[240px] flex-1 rounded-lg border border-millet-border px-3 py-1.5 text-xs text-millet-ink"
                            />
                            <Button
                              size="sm"
                              isLoading={actingId === c.id}
                              onClick={() => handleDecision(c.id, "APPROVE")}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="danger"
                              isLoading={actingId === c.id}
                              onClick={() => handleDecision(c.id, "REJECT")}
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Reject
                            </Button>
                          </div>
                        )}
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
