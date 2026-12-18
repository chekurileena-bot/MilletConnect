"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  LayoutDashboard,
  ShieldCheck,
} from "lucide-react";
import { apiDownloadBlob, apiFetch, ApiClientError } from "@/lib/api";
import { KYC_DOCUMENT_LABELS, ROLE_LABELS } from "@/lib/constants";
import { formatISTDate } from "@/lib/formatters";
import type { AuthUser, KycDocumentItem } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge, VerificationBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { VerificationTimeline } from "@/components/kyc/VerificationTimeline";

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

type DecisionType = "APPROVE" | "REQUEST_RESUBMISSION" | "REJECT";

export default function AdminVerificationDetailPage() {
  const params = useParams<{ userId: string }>();
  const userId = params?.userId;

  const [applicant, setApplicant] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [decision, setDecision] = useState<DecisionType>("APPROVE");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ applicant: AuthUser }>(`/admin/verifications/${userId}`);
      setApplicant(res.data.applicant);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load applicant details."
      );
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function handleDownload(doc: KycDocumentItem) {
    setActionError(null);
    setDownloadingId(doc.id);
    try {
      const { blob, filename } = await apiDownloadBlob(`/kyc/documents/${doc.id}/download`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Unable to download KYC document."
      );
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDecisionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    setActionError(null);
    setActionSuccess(null);

    if ((decision === "REJECT" || decision === "REQUEST_RESUBMISSION") && reason.trim().length < 5) {
      setActionError("Please enter a clear reason (at least 5 characters).");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch(`/admin/verifications/${userId}/decision`, {
        method: "PATCH",
        body: JSON.stringify({
          decision,
          reason: reason.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      setReason("");
      setNotes("");
      setActionSuccess("Verification decision saved and audit trail updated.");
      await loadDetail();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to record verification decision."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const currentStatus =
    applicant?.farmerProfile?.verificationStatus ??
    applicant?.buyerProfile?.verificationStatus ??
    applicant?.logisticsProfile?.verificationStatus;

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Application Review"
        subtitle="Inspect applicant details, verify encrypted KYC documents, and record compliance decisions"
        navItems={ADMIN_NAV}
        verificationStatus="VERIFIED"
      >
        <div className="mb-4">
          <Link href="/dashboard/admin/verifications">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Verification Queue
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading applicant record and KYC documents..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadDetail} />}
        {!loading && !error && applicant && (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title={applicant.fullName}
                description={`${applicant.email} • ${ROLE_LABELS[applicant.role]}`}
                action={<VerificationBadge status={currentStatus} />}
              />
              <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {applicant.farmerProfile && (
                  <>
                    <div>
                      <p className="text-xs text-millet-muted">Farm / FPO</p>
                      <p className="font-semibold text-millet-ink">
                        {applicant.farmerProfile.farmOrFpoName}{" "}
                        {applicant.farmerProfile.isFpo ? "(FPO)" : "(Individual)"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-millet-muted">Location &amp; PIN</p>
                      <p className="font-medium text-millet-ink">
                        {[
                          applicant.farmerProfile.addressLine,
                          applicant.farmerProfile.village,
                          applicant.farmerProfile.district,
                          applicant.farmerProfile.state,
                          applicant.farmerProfile.pinCode,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-millet-muted">Cultivation &amp; Experience</p>
                      <p className="font-medium text-millet-ink">
                        {applicant.farmerProfile.landAreaAcres ?? "—"} acres •{" "}
                        {applicant.farmerProfile.farmingExperienceYears ?? "—"} yrs experience
                      </p>
                      <p className="mt-1 text-xs text-millet-muted">
                        ID Ref: {applicant.farmerProfile.identityReferenceMasked || "Not provided"}
                      </p>
                    </div>
                  </>
                )}

                {applicant.buyerProfile && (
                  <>
                    <div>
                      <p className="text-xs text-millet-muted">Organization</p>
                      <p className="font-semibold text-millet-ink">
                        {applicant.buyerProfile.organizationName}
                      </p>
                      <p className="text-xs text-millet-muted">
                        Category: {applicant.buyerProfile.buyerCategory}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-millet-muted">Regulatory IDs</p>
                      <p className="font-mono text-xs text-millet-ink">
                        GSTIN: {applicant.buyerProfile.gstin || "N/A"}
                      </p>
                      <p className="font-mono text-xs text-millet-ink">
                        FSSAI: {applicant.buyerProfile.fssaiNumber || "N/A"}
                      </p>
                      <p className="font-mono text-xs text-millet-ink">
                        PAN: {applicant.buyerProfile.panMasked || "N/A"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-millet-muted">Business Address</p>
                      <p className="font-medium text-millet-ink">
                        {[
                          applicant.buyerProfile.addressLine,
                          applicant.buyerProfile.city,
                          applicant.buyerProfile.state,
                          applicant.buyerProfile.pinCode,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    </div>
                  </>
                )}

                {applicant.logisticsProfile && (
                  <>
                    <div>
                      <p className="text-xs text-millet-muted">Company &amp; Fleet</p>
                      <p className="font-semibold text-millet-ink">
                        {applicant.logisticsProfile.companyName}
                      </p>
                      <p className="text-xs text-millet-muted">
                        Fleet Size: {applicant.logisticsProfile.fleetSize} • Reg:{" "}
                        {applicant.logisticsProfile.registrationNumber || "N/A"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-millet-muted">Service States</p>
                      <p className="font-medium text-millet-ink">
                        {applicant.logisticsProfile.serviceStates.join(", ")}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-millet-muted">Hub Address</p>
                      <p className="font-medium text-millet-ink">
                        {[
                          applicant.logisticsProfile.addressLine,
                          applicant.logisticsProfile.pinCode,
                        ]
                          .filter(Boolean)
                          .join(", ") || "N/A"}
                      </p>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Encrypted Documents Review */}
            <Card>
              <CardHeader
                title={`Submitted KYC Documents (${applicant.kycDocuments?.length ?? 0})`}
                description="All downloads decrypt on-the-fly and are recorded in the platform AuditLog."
              />
              <CardContent>
                {!applicant.kycDocuments?.length ? (
                  <EmptyState
                    icon={<FileText className="h-6 w-6" aria-hidden="true" />}
                    title="No KYC documents submitted"
                    description="You may request resubmission if supporting documents are missing."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {applicant.kycDocuments.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-millet-border bg-white p-3.5"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-millet-ink">
                              {KYC_DOCUMENT_LABELS[doc.documentType]}
                            </span>
                            <Badge tone={doc.scanStatus === "CLEAN" ? "green" : "amber"}>
                              Scan: {doc.scanStatus}
                            </Badge>
                          </div>
                          <p className="text-xs text-millet-muted">
                            {doc.originalFileName} • {(doc.fileSizeBytes / 1024).toFixed(1)} KB •
                            Uploaded {formatISTDate(doc.uploadedAt)}
                            {doc.maskedIdentifier ? ` • Ref: ${doc.maskedIdentifier}` : ""}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={downloadingId === doc.id}
                          onClick={() => handleDownload(doc)}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Secure Download
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Admin Decision Form */}
            <Card>
              <CardHeader
                title="Compliance Decision"
                description="Approve verified accounts, request resubmission with guidance, or reject."
              />
              <CardContent>
                <form onSubmit={handleDecisionSubmit} className="space-y-4">
                  {actionError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{actionError}</span>
                    </div>
                  )}
                  {actionSuccess && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-millet-green/30 bg-millet-sage-soft p-3 text-sm font-medium text-millet-green"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{actionSuccess}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: "APPROVE", label: "Approve Application" },
                        { id: "REQUEST_RESUBMISSION", label: "Request Resubmission" },
                        { id: "REJECT", label: "Reject Application" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDecision(opt.id)}
                        className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                          decision === opt.id
                            ? opt.id === "APPROVE"
                              ? "border-millet-green bg-millet-green text-white"
                              : opt.id === "REQUEST_RESUBMISSION"
                                ? "border-amber-600 bg-amber-600 text-white"
                                : "border-red-600 bg-red-600 text-white"
                            : "border-millet-border bg-white text-millet-ink hover:bg-millet-cream"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {(decision === "REJECT" || decision === "REQUEST_RESUBMISSION") && (
                    <div className="space-y-1.5">
                      <label htmlFor="decision-reason" className="block text-sm font-medium text-millet-ink">
                        Reason <span className="text-red-600">*</span>
                      </label>
                      <textarea
                        id="decision-reason"
                        rows={3}
                        required
                        placeholder="Explain clearly what needs correction or why the application was rejected..."
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        className="w-full rounded-lg border border-millet-border bg-white px-3.5 py-2 text-sm text-millet-ink focus:border-millet-green focus:outline-none focus:ring-2 focus:ring-millet-green/30"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="decision-notes" className="block text-sm font-medium text-millet-ink">
                      Additional Review Notes (Optional)
                    </label>
                    <textarea
                      id="decision-notes"
                      rows={2}
                      placeholder="Optional internal or applicant guidance notes..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full rounded-lg border border-millet-border bg-white px-3.5 py-2 text-sm text-millet-ink focus:border-millet-green focus:outline-none focus:ring-2 focus:ring-millet-green/30"
                    />
                  </div>

                  <Button
                    type="submit"
                    variant={decision === "REJECT" ? "danger" : "primary"}
                    isLoading={submitting}
                  >
                    Submit Verification Decision
                  </Button>
                </form>
              </CardContent>
            </Card>

            <VerificationTimeline history={applicant.targetVerifications ?? []} />
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
