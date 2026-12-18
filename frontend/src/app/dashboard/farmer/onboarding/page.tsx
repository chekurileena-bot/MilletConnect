"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  Handshake,
  LayoutDashboard,
  ShieldCheck,
  Sprout,
  Truck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { INDIAN_STATES, INITIAL_MILLET_VARIETIES } from "@/lib/constants";
import type { AuthUser, MilletType } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { VerificationStatusTracker } from "@/components/kyc/VerificationStatusTracker";
import { KycDocumentUploader } from "@/components/kyc/KycDocumentUploader";
import { VerificationTimeline } from "@/components/kyc/VerificationTimeline";

const FARMER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck, active: true },
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Dispatches", icon: Truck, phaseTag: "Phase 6" },
];

export default function FarmerOnboardingPage() {
  const [profileUser, setProfileUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [farmOrFpoName, setFarmOrFpoName] = useState("");
  const [isFpo, setIsFpo] = useState(false);
  const [state, setState] = useState("Karnataka");
  const [district, setDistrict] = useState("");
  const [village, setVillage] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [pinCode, setPinCode] = useState("");
  const [landAreaAcres, setLandAreaAcres] = useState("");
  const [farmingExperienceYears, setFarmingExperienceYears] = useState("");
  const [primaryMillets, setPrimaryMillets] = useState<MilletType[]>(["RAGI"]);
  const [identityReferenceLast4, setIdentityReferenceLast4] = useState("");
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
      const fp = u.farmerProfile;
      if (fp) {
        setFarmOrFpoName(fp.farmOrFpoName);
        setIsFpo(fp.isFpo);
        setState(fp.state);
        setDistrict(fp.district);
        setVillage(fp.village || "");
        setAddressLine(fp.addressLine || "");
        setPinCode(fp.pinCode || "");
        setLandAreaAcres(fp.landAreaAcres ? String(fp.landAreaAcres) : "");
        setFarmingExperienceYears(
          fp.farmingExperienceYears !== null && fp.farmingExperienceYears !== undefined
            ? String(fp.farmingExperienceYears)
            : ""
        );
        setPrimaryMillets(fp.primaryMillets.length ? fp.primaryMillets : ["RAGI"]);
        setVerificationConsent(Boolean(fp.verificationConsentAt));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load onboarding profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  function toggleMillet(code: MilletType) {
    setPrimaryMillets((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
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

    if (primaryMillets.length === 0) {
      setFormError("Select at least one millet variety grown.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/profiles/farmer", {
        method: "PUT",
        body: JSON.stringify({
          farmOrFpoName,
          isFpo,
          state,
          district,
          village,
          addressLine,
          pinCode,
          landAreaAcres: Number(landAreaAcres),
          farmingExperienceYears: Number(farmingExperienceYears),
          primaryMillets,
          identityReferenceLast4: identityReferenceLast4.trim() || undefined,
          verificationConsent: true,
          submitForReview: true,
        }),
      });
      setFormSuccess("Farmer / FPO profile saved and submitted for admin verification.");
      setIdentityReferenceLast4("");
      await loadProfile();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  }

  const fp = profileUser?.farmerProfile;

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Farmer & FPO Onboarding"
        subtitle="Complete cultivation profile, farm PIN code, and encrypted KYC documents"
        navItems={FARMER_NAV}
        verificationStatus={fp?.verificationStatus}
      >
        {loading && <LoadingState message="Loading farmer onboarding workspace..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadProfile} />}
        {!loading && !error && profileUser && (
          <div className="space-y-6">
            <VerificationStatusTracker
              status={fp?.verificationStatus ?? "PENDING"}
              documentCount={profileUser.kycDocuments?.length ?? 0}
              hasConsent={Boolean(fp?.verificationConsentAt)}
              verificationNotes={fp?.verificationNotes}
              resubmissionCount={fp?.resubmissionCount ?? 0}
            />

            <Card>
              <CardHeader
                title="Farm, Location & Millet Cultivation Profile"
                description="Fields marked * are required for compliance verification."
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
                      label="Farm or FPO Name"
                      name="farmOrFpoName"
                      required
                      value={farmOrFpoName}
                      onChange={(e) => setFarmOrFpoName(e.target.value)}
                    />
                    <div className="flex items-center gap-2 pt-7">
                      <input
                        id="onboarding-isFpo"
                        type="checkbox"
                        checked={isFpo}
                        onChange={(e) => setIsFpo(e.target.checked)}
                        className="h-4 w-4 rounded border-millet-border text-millet-green"
                      />
                      <label htmlFor="onboarding-isFpo" className="text-sm text-millet-ink">
                        Farmer Producer Organization (FPO / FPC)
                      </label>
                    </div>
                    <Select
                      label="State"
                      name="state"
                      required
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </Select>
                    <Input
                      label="District"
                      name="district"
                      required
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                    />
                    <Input
                      label="Village / Taluk"
                      name="village"
                      value={village}
                      onChange={(e) => setVillage(e.target.value)}
                    />
                    <Input
                      label="Indian PIN Code"
                      name="pinCode"
                      required
                      maxLength={6}
                      placeholder="e.g. 572202"
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value)}
                    />
                  </div>

                  <Input
                    label="Full Farm / Collection Centre Address"
                    name="addressLine"
                    required
                    placeholder="Survey No. / Plot / APMC Road"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                  />

                  <div className="grid gap-4 sm:grid-cols-3">
                    <Input
                      label="Land Area (Acres)"
                      name="landAreaAcres"
                      type="number"
                      step="0.1"
                      min="0.1"
                      required
                      value={landAreaAcres}
                      onChange={(e) => setLandAreaAcres(e.target.value)}
                    />
                    <Input
                      label="Farming Experience (Years)"
                      name="farmingExperienceYears"
                      type="number"
                      min="0"
                      max="85"
                      required
                      value={farmingExperienceYears}
                      onChange={(e) => setFarmingExperienceYears(e.target.value)}
                    />
                    <Input
                      label="Optional ID Last 4 Digits"
                      name="identityReferenceLast4"
                      maxLength={4}
                      placeholder={fp?.identityReferenceMasked || "e.g. 4321"}
                      hint="Do not enter full 12-digit Aadhaar."
                      value={identityReferenceLast4}
                      onChange={(e) => setIdentityReferenceLast4(e.target.value.replace(/\D/g, ""))}
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="block text-sm font-medium text-millet-ink">
                      Millet Varieties Cultivated <span className="text-red-600">*</span>
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {INITIAL_MILLET_VARIETIES.map((m) => {
                        const selected = primaryMillets.includes(m.code);
                        return (
                          <button
                            key={m.code}
                            type="button"
                            onClick={() => toggleMillet(m.code)}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                              selected
                                ? "border-millet-green bg-millet-green text-white"
                                : "border-millet-border bg-white text-millet-ink hover:bg-millet-sage-soft"
                            }`}
                          >
                            {m.commonName} ({m.englishName})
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
                        I consent to MilletConnect verifying my farm/FPO registration and supporting
                        documents in accordance with Indian data-protection practices. Full Aadhaar
                        numbers are not collected or stored.
                      </span>
                    </label>
                  </div>

                  <Button type="submit" isLoading={saving}>
                    {fp?.verificationStatus === "REJECTED"
                      ? "Save & Resubmit for Verification"
                      : "Save & Submit for Verification"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <KycDocumentUploader
              role="FARMER"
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
