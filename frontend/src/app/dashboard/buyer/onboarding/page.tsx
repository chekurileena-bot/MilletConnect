"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  GitCompare,
  Handshake,
  Heart,
  LayoutDashboard,
  Search,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { INDIAN_STATES } from "@/lib/constants";
import type { AuthUser, BuyerCategory } from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { VerificationStatusTracker } from "@/components/kyc/VerificationStatusTracker";
import { KycDocumentUploader } from "@/components/kyc/KycDocumentUploader";
import { VerificationTimeline } from "@/components/kyc/VerificationTimeline";

const BUYER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/buyer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/buyer/onboarding", icon: ShieldCheck, active: true },
  { label: "Marketplace", href: "/dashboard/buyer/marketplace", icon: Search },
  { label: "Favourites", href: "/dashboard/buyer/favourites", icon: Heart },
  { label: "Compare Crops", href: "/dashboard/buyer/compare", icon: GitCompare },
  { label: "Saved Searches", href: "/dashboard/buyer/saved-searches", icon: Bookmark },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Bulk Orders", icon: ShoppingBag, phaseTag: "Phase 5" },
];

export default function BuyerOnboardingPage() {
  const [profileUser, setProfileUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [organizationName, setOrganizationName] = useState("");
  const [buyerCategory, setBuyerCategory] = useState<BuyerCategory>("D2C_BRAND");
  const [gstin, setGstin] = useState("");
  const [fssaiNumber, setFssaiNumber] = useState("");
  const [panNumber, setPanNumber] = useState("");
  const [state, setState] = useState("Karnataka");
  const [city, setCity] = useState("");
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
      const bp = u.buyerProfile;
      if (bp) {
        setOrganizationName(bp.organizationName);
        setBuyerCategory(bp.buyerCategory);
        setGstin(bp.gstin || "");
        setFssaiNumber(bp.fssaiNumber || "");
        setState(bp.state);
        setCity(bp.city);
        setAddressLine(bp.addressLine || "");
        setPinCode(bp.pinCode || "");
        setVerificationConsent(Boolean(bp.verificationConsentAt));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load buyer profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!verificationConsent) {
      setFormError("Please confirm business verification consent before submitting.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/profiles/buyer", {
        method: "PUT",
        body: JSON.stringify({
          organizationName,
          buyerCategory,
          gstin: gstin.trim().toUpperCase() || undefined,
          fssaiNumber: fssaiNumber.trim() || undefined,
          panNumber: panNumber.trim().toUpperCase() || undefined,
          state,
          city,
          addressLine,
          pinCode,
          verificationConsent: true,
          submitForReview: true,
        }),
      });
      setPanNumber("");
      setFormSuccess("Buyer organization profile saved and submitted for admin verification.");
      await loadProfile();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Failed to save buyer profile.");
    } finally {
      setSaving(false);
    }
  }

  const bp = profileUser?.buyerProfile;

  return (
    <RoleGuard allowedRole="BUYER">
      <DashboardShell
        title="Buyer Business Onboarding"
        subtitle="Verify GSTIN, FSSAI license, business address, and procurement KYC documents"
        navItems={BUYER_NAV}
        verificationStatus={bp?.verificationStatus}
      >
        {loading && <LoadingState message="Loading buyer onboarding workspace..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadProfile} />}
        {!loading && !error && profileUser && (
          <div className="space-y-6">
            <VerificationStatusTracker
              status={bp?.verificationStatus ?? "PENDING"}
              documentCount={profileUser.kycDocuments?.length ?? 0}
              hasConsent={Boolean(bp?.verificationConsentAt)}
              verificationNotes={bp?.verificationNotes}
              resubmissionCount={bp?.resubmissionCount ?? 0}
            />

            <Card>
              <CardHeader
                title="Organization & Regulatory Profile"
                description="PAN values are automatically masked on save (e.g., XXXXX1234F)."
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
                      label="Organization / Legal Name"
                      name="organizationName"
                      required
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                    />
                    <Select
                      label="Buyer Category"
                      name="buyerCategory"
                      value={buyerCategory}
                      onChange={(e) => setBuyerCategory(e.target.value as BuyerCategory)}
                    >
                      <option value="D2C_BRAND">D2C Health-Food Brand</option>
                      <option value="INSTITUTIONAL">Institutional Buyer</option>
                      <option value="PROCESSOR">Millet Processor</option>
                    </Select>
                    <Input
                      label="GSTIN (Where Applicable)"
                      name="gstin"
                      maxLength={15}
                      placeholder="29AABCS1234F1Z5"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    />
                    <Input
                      label="FSSAI License (14 Digits)"
                      name="fssaiNumber"
                      maxLength={14}
                      placeholder="11223344556677"
                      value={fssaiNumber}
                      onChange={(e) => setFssaiNumber(e.target.value.replace(/\D/g, ""))}
                    />
                    <Input
                      label="PAN (Optional — Masked on Save)"
                      name="panNumber"
                      maxLength={10}
                      placeholder={bp?.panMasked || "XXXXX1234F"}
                      value={panNumber}
                      onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                    />
                    <Input
                      label="PIN Code"
                      name="pinCode"
                      required
                      maxLength={6}
                      placeholder="560038"
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ""))}
                    />
                    <Select
                      label="State"
                      name="state"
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
                      label="City"
                      name="city"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </div>

                  <Input
                    label="Registered Business / Warehouse Address"
                    name="addressLine"
                    required
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                  />

                  <div className="rounded-lg border border-millet-border bg-millet-cream/60 p-3.5">
                    <label className="flex items-start gap-2.5 text-xs text-millet-ink">
                      <input
                        type="checkbox"
                        checked={verificationConsent}
                        onChange={(e) => setVerificationConsent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-millet-border text-millet-green"
                      />
                      <span>
                        I confirm that the business details and GST/FSSAI records submitted are
                        accurate and authorize MilletConnect to verify them.
                      </span>
                    </label>
                  </div>

                  <Button type="submit" isLoading={saving}>
                    {bp?.verificationStatus === "REJECTED"
                      ? "Save & Resubmit for Verification"
                      : "Save & Submit for Verification"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <KycDocumentUploader
              role="BUYER"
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
