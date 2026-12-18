"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Sprout } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  INDIAN_STATES,
  INITIAL_MILLET_VARIETIES,
  ROLE_DASHBOARD_PATH,
  WEIGHT_UNITS,
} from "@/lib/constants";
import type { AuthUser, BuyerCategory, MilletType, WeightUnit } from "@/types/auth";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { LoadingState } from "@/components/ui/StateViews";

type SignupRole = "FARMER" | "BUYER" | "LOGISTICS_PARTNER";

function RegisterFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isLoading: authLoading, setSession } = useAuth();

  const initialRoleParam = searchParams.get("role");
  const defaultRole: SignupRole =
    initialRoleParam === "BUYER" || initialRoleParam === "LOGISTICS_PARTNER"
      ? initialRoleParam
      : "FARMER";

  const [role, setRole] = useState<SignupRole>(defaultRole);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [preferredWeightUnit, setPreferredWeightUnit] = useState<WeightUnit>("KG");

  // Farmer fields
  const [farmOrFpoName, setFarmOrFpoName] = useState("");
  const [isFpo, setIsFpo] = useState(false);
  const [farmerState, setFarmerState] = useState("Karnataka");
  const [district, setDistrict] = useState("");
  const [village, setVillage] = useState("");
  const [landAreaAcres, setLandAreaAcres] = useState("");
  const [primaryMillets, setPrimaryMillets] = useState<MilletType[]>(["RAGI"]);

  // Buyer fields
  const [organizationName, setOrganizationName] = useState("");
  const [buyerCategory, setBuyerCategory] = useState<BuyerCategory>("D2C_BRAND");
  const [gstin, setGstin] = useState("");
  const [buyerState, setBuyerState] = useState("Karnataka");
  const [city, setCity] = useState("");

  // Logistics fields
  const [companyName, setCompanyName] = useState("");
  const [fleetSize, setFleetSize] = useState("5");
  const [serviceState, setServiceState] = useState("Karnataka");
  const [vehicleType, setVehicleType] = useState("10-Ton Closed Container");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace(ROLE_DASHBOARD_PATH[user.role]);
    }
  }, [authLoading, user, router]);

  function toggleMillet(code: MilletType) {
    setPrimaryMillets((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (role === "FARMER" && primaryMillets.length === 0) {
      setError("Please select at least one primary millet variety.");
      return;
    }

    setSubmitting(true);
    try {
      const common = {
        fullName,
        email,
        phone: phone.trim() || undefined,
        password,
        preferredWeightUnit,
      };

      const payload =
        role === "FARMER"
          ? {
              ...common,
              role: "FARMER" as const,
              farmOrFpoName,
              isFpo,
              state: farmerState,
              district,
              village: village.trim() || undefined,
              landAreaAcres: landAreaAcres ? Number(landAreaAcres) : undefined,
              primaryMillets,
            }
          : role === "BUYER"
            ? {
                ...common,
                role: "BUYER" as const,
                organizationName,
                buyerCategory,
                gstin: gstin.trim() || undefined,
                state: buyerState,
                city,
              }
            : {
                ...common,
                role: "LOGISTICS_PARTNER" as const,
                companyName,
                fleetSize: Number(fleetSize),
                serviceStates: [serviceState],
                vehicleTypes: [vehicleType],
              };

      const res = await apiFetch<{ user: AuthUser; accessToken: string }>("/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
        skipAuthRefresh: true,
      });

      setSession(res.data.user, res.data.accessToken);
      router.push(ROLE_DASHBOARD_PATH[res.data.user.role]);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Registration failed. Please review your details and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-millet-cream px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="text-center">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-millet-green text-white">
              <Sprout className="h-6 w-6" aria-hidden="true" />
            </span>
            <span className="text-xl font-bold text-millet-ink">MilletConnect</span>
          </Link>
          <h1 className="mt-4 text-2xl font-bold text-millet-ink">Create your MilletConnect account</h1>
          <p className="mt-1 text-sm text-millet-muted">
            Select your stakeholder role to configure your regional India workspace
          </p>
        </div>

        <Card>
          <CardContent>
            {/* Role Tabs */}
            <div className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-3" role="tablist" aria-label="Account Role">
              {(
                [
                  { id: "FARMER", label: "Farmer / FPO" },
                  { id: "BUYER", label: "D2C / Inst. Buyer" },
                  { id: "LOGISTICS_PARTNER", label: "Logistics Partner" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={role === tab.id}
                  onClick={() => setRole(tab.id)}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors ${
                    role === tab.id
                      ? "border-millet-green bg-millet-sage-soft text-millet-green"
                      : "border-millet-border bg-white text-millet-muted hover:bg-millet-cream"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Full Name"
                  name="fullName"
                  required
                  placeholder="e.g. Basavaraj Gowda"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
                <Input
                  label="Email Address"
                  name="email"
                  type="email"
                  required
                  placeholder="name@example.in"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <Input
                  label="Mobile Number (India)"
                  name="phone"
                  type="tel"
                  placeholder="+919800000000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <Select
                  label="Preferred Weight Unit"
                  name="preferredWeightUnit"
                  value={preferredWeightUnit}
                  onChange={(e) => setPreferredWeightUnit(e.target.value as WeightUnit)}
                >
                  {WEIGHT_UNITS.map((unit) => (
                    <option key={unit.code} value={unit.code}>
                      {unit.label}
                    </option>
                  ))}
                </Select>
              </div>

              <Input
                label="Password"
                name="password"
                type="password"
                required
                hint="Minimum 8 characters with uppercase, lowercase, and a number."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />

              {/* Role-specific fields */}
              {role === "FARMER" && (
                <div className="space-y-4 rounded-xl border border-millet-border bg-millet-cream/50 p-4">
                  <h2 className="text-sm font-semibold text-millet-ink">Farm / FPO Details</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Farm or FPO Name"
                      name="farmOrFpoName"
                      required
                      placeholder="e.g. Deccan Dryland Millet FPO"
                      value={farmOrFpoName}
                      onChange={(e) => setFarmOrFpoName(e.target.value)}
                    />
                    <Select
                      label="State"
                      name="farmerState"
                      value={farmerState}
                      onChange={(e) => setFarmerState(e.target.value)}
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
                      placeholder="e.g. Tumakuru"
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                    />
                    <Input
                      label="Village / Cluster"
                      name="village"
                      placeholder="Optional"
                      value={village}
                      onChange={(e) => setVillage(e.target.value)}
                    />
                    <Input
                      label="Cultivated Land (Acres)"
                      name="landAreaAcres"
                      type="number"
                      step="0.1"
                      min="0.1"
                      placeholder="e.g. 12.5"
                      value={landAreaAcres}
                      onChange={(e) => setLandAreaAcres(e.target.value)}
                    />
                    <div className="flex items-center gap-2 pt-6">
                      <input
                        id="isFpo"
                        type="checkbox"
                        checked={isFpo}
                        onChange={(e) => setIsFpo(e.target.checked)}
                        className="h-4 w-4 rounded border-millet-border text-millet-green focus:ring-millet-green"
                      />
                      <label htmlFor="isFpo" className="text-sm text-millet-ink">
                        Registering as a Farmer Producer Organization (FPO)
                      </label>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="block text-sm font-medium text-millet-ink">
                      Primary Millets Grown <span className="text-red-600">*</span>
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
                </div>
              )}

              {role === "BUYER" && (
                <div className="space-y-4 rounded-xl border border-millet-border bg-millet-cream/50 p-4">
                  <h2 className="text-sm font-semibold text-millet-ink">Buyer Organization Details</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Organization / Brand Name"
                      name="organizationName"
                      required
                      placeholder="e.g. Satvik Harvest Foods"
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
                      label="GSTIN (Optional)"
                      name="gstin"
                      placeholder="15-character GSTIN"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    />
                    <Select
                      label="State"
                      name="buyerState"
                      value={buyerState}
                      onChange={(e) => setBuyerState(e.target.value)}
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
                      placeholder="e.g. Bengaluru"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {role === "LOGISTICS_PARTNER" && (
                <div className="space-y-4 rounded-xl border border-millet-border bg-millet-cream/50 p-4">
                  <h2 className="text-sm font-semibold text-millet-ink">Logistics Fleet Details</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="Company Name"
                      name="companyName"
                      required
                      placeholder="e.g. Sahyadri AgriFreight"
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
                    <Select
                      label="Primary Service State"
                      name="serviceState"
                      value={serviceState}
                      onChange={(e) => setServiceState(e.target.value)}
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </Select>
                    <Input
                      label="Primary Vehicle Type"
                      name="vehicleType"
                      required
                      placeholder="e.g. 10-Ton Closed Container"
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <Button type="submit" className="w-full" size="lg" isLoading={submitting}>
                Create Account
              </Button>
            </form>

            <p className="mt-5 text-center text-sm text-millet-muted">
              Already registered?{" "}
              <Link href="/login" className="font-semibold text-millet-green hover:underline">
                Sign in here
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl p-8">
          <LoadingState message="Loading registration form..." />
        </div>
      }
    >
      <RegisterFormContent />
    </Suspense>
  );
}
