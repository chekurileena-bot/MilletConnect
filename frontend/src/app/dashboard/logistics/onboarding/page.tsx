"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  LayoutDashboard,
  Navigation,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { INDIAN_STATES } from "@/lib/constants";
import type { AuthUser } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { VerificationStatusTracker } from "@/components/kyc/VerificationStatusTracker";
import { KycDocumentUploader } from "@/components/kyc/KycDocumentUploader";
import { VerificationTimeline } from "@/components/kyc/VerificationTimeline";

const LOGISTICS_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/logistics", icon: LayoutDashboard },
  {
    label: "Onboarding & KYC",
    href: "/dashboard/logistics/onboarding",
    icon: ShieldCheck,
    active: true,
  },
  { label: "Assigned Pickups", icon: ClipboardList, phaseTag: "Phase 6" },
  { label: "Live Transit", icon: Navigation, phaseTag: "Phase 6" },
];

export default function LogisticsOnboardingPage() {
  const [profileUser, setProfileUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState("");
  const [fleetSize, setFleetSize] = useState("1");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [serviceStates, setServiceStates] = useState<string[]>(["Karnataka"]);
  const [vehicleTypesText, setVehicleTypesText] = useState("10-Ton Closed Container");
  const [addressLine, setAddressLine] = useState("");
  const [pinCode, setPinCode] = useState("");
  const [verificationConsent, setVerificationConsent] = useState(false);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>("/profiles/me");
      const u = res.data.user;
      setProfileUser(u);
      const lp = u.logisticsProfile;
      if (lp) {
        setCompanyName(lp.companyName);
        setFleetSize(String(lp.fleetSize));
        setRegistrationNumber(lp.registrationNumber || "");
        setServiceStates(lp.serviceStates.length ? lp.serviceStates : ["Karnataka"]);
        setVehicleTypesText(lp.vehicleTypes.join(", "));
        setAddressLine(lp.addressLine || "");
        setPinCode(lp.pinCode || "");
        setVerificationConsent(Boolean(lp.verificationConsentAt));
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load logistics profile."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  function toggleState(st: string) {
    setServiceStates((prev) =>
      prev.includes(st) ? prev.filter((item) => item !== st) : [...prev, st]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!verificationConsent) {
      setFormError("Please confirm verification consent before submitting.");
      return;
    }

    const parsedVehicles = vehicleTypesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (serviceStates.length === 0 || parsedVehicles.length === 0) {
      setFormError("Select at least one service state and one vehicle type.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/profiles/logistics", {
        method: "PUT",
        body: JSON.stringify({
          companyName,
          fleetSize: Number(fleetSize),
          registrationNumber: registrationNumber.trim() || undefined,
          serviceStates,
          vehicleTypes: parsedVehicles,
          addressLine,
          pinCode,
          verificationConsent: true,
          submitForReview: true,
        }),
      });
      setFormSuccess("Logistics company profile saved and submitted for verification.");
      await loadProfile();
    } catch (err) {
      setFormError(
        err instanceof ApiClientError ? err.message : "Failed to save logistics profile."
      );
    } finally {
      setSaving(false);
    }
  }

  const lp = profileUser?.logisticsProfile;

  return (
    <RoleGuard allowedRole="LOGISTICS_PARTNER">
      <DashboardShell
        title="Logistics Partner Onboarding"
        subtitle="Submit fleet profile, service states, and vehicle compliance documents"
        navItems={LOGISTICS_NAV}
        verificationStatus={lp?.verificationStatus}
      >
        {loading && <LoadingState message="Loading logistics onboarding workspace..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadProfile} />}
        {!loading && !error && profileUser && (
          <div className="space-y-6">
            <VerificationStatusTracker
              status={lp?.verificationStatus ?? "PENDING"}
              documentCount={profileUser.kycDocuments?.length ?? 0}
              hasConsent={Boolean(lp?.verificationConsentAt)}
              verificationNotes={lp?.verificationNotes}
              resubmissionCount={lp?.resubmissionCount ?? 0}
            />

            <Card>
              <CardHeader
                title="Transport Fleet & Service Coverage"
                description="Provide transport registration, vehicle types, and operating hub address."
              />
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-5">
                  {formError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}
                  {formSuccess && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-lg border border-millet-green/30 bg-millet-sage-soft p-3 text-sm font-medium text-millet-green"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{formSuccess}</span>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Company Name"
                      name="companyName"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                    />
                    <Input
                      label="Fleet Size (Vehicles)"
                      name="fleetSize"
                      type="number"
                      min="1"
                      required
                      value={fleetSize}
                      onChange={(e) => setFleetSize(e.target.value)}
                    />
                    <Input
                      label="Transport / Carrier Registration No."
                      name="registrationNumber"
                      value={registrationNumber}
                      onChange={(e) => setRegistrationNumber(e.target.value)}
                    />
                    <Input
                      label="PIN Code"
                      name="pinCode"
                      required
                      maxLength={6}
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ""))}
                    />
                  </div>

                  <Input
                    label="Vehicle Types (Comma-Separated)"
                    name="vehicleTypes"
                    required
                    placeholder="e.g. 10-Ton Closed Container, 6-Ton Tarpaulin Truck"
                    value={vehicleTypesText}
                    onChange={(e) => setVehicleTypesText(e.target.value)}
                  />

                  <Input
                    label="Primary Hub / Office Address"
                    name="addressLine"
                    required
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                  />

                  <div className="space-y-2">
                    <span className="block text-sm font-medium text-millet-ink">
                      Service States <span className="text-red-600">*</span>
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {INDIAN_STATES.map((st) => {
                        const selected = serviceStates.includes(st);
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => toggleState(st)}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                              selected
                                ? "border-millet-green bg-millet-green text-white"
                                : "border-millet-border bg-white text-millet-ink hover:bg-millet-sage-soft"
                            }`}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-millet-border bg-millet-cream/60 p-3.5">
                    <label className="flex items-start gap-2.5 text-xs text-millet-ink">
                      <input
                        type="checkbox"
                        checked={verificationConsent}
                        onChange={(e) => setVerificationConsent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-millet-border text-millet-green"
                      />
                      <span>
                        I confirm that our fleet permits, transit insurance, and vehicle RC records
                        submitted are accurate and authorize MilletConnect verification.
                      </span>
                    </label>
                  </div>

                  <Button type="submit" isLoading={saving}>
                    {lp?.verificationStatus === "REJECTED"
                      ? "Save & Resubmit for Verification"
                      : "Save & Submit for Verification"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <KycDocumentUploader
              role="LOGISTICS_PARTNER"
              documents={profileUser.kycDocuments ?? []}
              onDocumentsChange={loadProfile}
            />

            <VerificationTimeline history={profileUser.targetVerifications ?? []} />
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
