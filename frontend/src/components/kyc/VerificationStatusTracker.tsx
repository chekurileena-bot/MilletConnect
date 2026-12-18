import React from "react";
import { AlertCircle, CheckCircle2, Clock, FileCheck2, ShieldCheck } from "lucide-react";
import type { VerificationStatus } from "@/types/auth";
import { Card, CardContent } from "@/components/ui/Card";
import { VerificationBadge } from "@/components/ui/Badge";

export function VerificationStatusTracker({
  status,
  documentCount,
  hasConsent,
  verificationNotes,
  resubmissionCount = 0,
}: {
  status: VerificationStatus;
  documentCount: number;
  hasConsent: boolean;
  verificationNotes?: string | null;
  resubmissionCount?: number;
}) {
  const steps = [
    { label: "Profile & Consent", done: hasConsent },
    { label: "KYC Documents Uploaded", done: documentCount > 0 },
    {
      label: "Admin Compliance Review",
      done: status === "UNDER_REVIEW" || status === "VERIFIED" || status === "REJECTED",
    },
    { label: "Verified & Active", done: status === "VERIFIED" },
  ];

  return (
    <Card>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-millet-ink">Verification Progress</h2>
            <p className="text-xs text-millet-muted">
              Complete your regional profile, upload required KYC documents, and track admin review.
              {resubmissionCount > 0 ? ` • Resubmissions: ${resubmissionCount}` : ""}
            </p>
          </div>
          <VerificationBadge status={status} />
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          {steps.map((step, index) => (
            <div
              key={step.label}
              className={`flex items-center gap-2.5 rounded-lg border p-3 text-xs font-medium ${
                step.done
                  ? "border-millet-green/30 bg-millet-sage-soft/60 text-millet-green"
                  : "border-millet-border bg-millet-cream/50 text-millet-muted"
              }`}
            >
              {step.done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : index === 2 && status === "UNDER_REVIEW" ? (
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <FileCheck2 className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
              )}
              <span>{step.label}</span>
            </div>
          ))}
        </div>

        {status === "REJECTED" && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">Action Required — Resubmission Needed</p>
              <p className="mt-0.5 text-xs text-red-700">
                {verificationNotes ||
                  "Please review your submitted details and KYC documents below, update them, and submit again."}
              </p>
            </div>
          </div>
        )}

        {status === "VERIFIED" && (
          <div className="flex items-center gap-2 rounded-lg border border-millet-green/20 bg-millet-sage-soft p-3 text-xs font-medium text-millet-green">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Your profile and KYC documents are verified. You are cleared for full MilletConnect
              operations.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
