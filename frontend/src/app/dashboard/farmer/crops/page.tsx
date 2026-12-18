"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  Boxes,
  CheckCircle2,
  Edit3,
  Handshake,
  IndianRupee,
  LayoutDashboard,
  PackagePlus,
  Plus,
  ShieldCheck,
  Sprout,
  Truck,
  Upload,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import {
  CULTIVATION_PRACTICE_LABELS,
  HARVEST_SEASON_LABELS,
  INDIAN_STATES,
  INITIAL_MILLET_VARIETIES,
  WEIGHT_UNITS,
} from "@/lib/constants";
import { formatINR, formatWeightFromKg } from "@/lib/formatters";
import type {
  CropListingItem,
  CultivationPractice,
  FarmerAnalyticsData,
  HarvestSeason,
  MilletType,
  VerificationStatus,
  WarehouseItem,
  WeightUnit,
} from "@/types/auth";
import { DashboardShell, type NavItem } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { StatCard } from "@/components/dashboard/StatCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

const FARMER_NAV: NavItem[] = [
  { label: "Overview", href: "/dashboard/farmer", icon: LayoutDashboard },
  { label: "Onboarding & KYC", href: "/dashboard/farmer/onboarding", icon: ShieldCheck },
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout, active: true },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Dispatches", icon: Truck, phaseTag: "Phase 6" },
];

export default function FarmerCropsPage() {
  const [listings, setListings] = useState<CropListingItem[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [analytics, setAnalytics] = useState<FarmerAnalyticsData | null>(null);
  const [farmerStatus, setFarmerStatus] = useState<VerificationStatus>("PENDING");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Crop form state
  const [milletType, setMilletType] = useState<MilletType>("RAGI");
  const [varietyName, setVarietyName] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState("10");
  const [weightUnit, setWeightUnit] = useState<WeightUnit>("QUINTAL");
  const [pricePerUnitInr, setPricePerUnitInr] = useState("4200");
  const [harvestDate, setHarvestDate] = useState(new Date().toISOString().slice(0, 10));
  const [harvestSeason, setHarvestSeason] = useState<HarvestSeason>("KHARIF");
  const [cultivationState, setCultivationState] = useState("Karnataka");
  const [cultivationDistrict, setCultivationDistrict] = useState("");
  const [cultivationVillage, setCultivationVillage] = useState("");
  const [cultivationPractice, setCultivationPractice] =
    useState<CultivationPractice>("CONVENTIONAL");
  const [organicEvidenceSubmitted, setOrganicEvidenceSubmitted] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [publishImmediately, setPublishImmediately] = useState(false);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Quick Batch Creation modal state
  const [batchCrop, setBatchCrop] = useState<CropListingItem | null>(null);
  const [batchQty, setBatchQty] = useState("");
  const [batchUnit, setBatchUnit] = useState<WeightUnit>("QUINTAL");
  const [batchWarehouseId, setBatchWarehouseId] = useState("");
  const [batchThresholdKg, setBatchThresholdKg] = useState("100");
  const [creatingBatch, setCreatingBatch] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cropsRes, whRes, analyticsRes] = await Promise.all([
        apiFetch<{ farmerVerificationStatus: VerificationStatus; listings: CropListingItem[] }>(
          "/crops/mine"
        ),
        apiFetch<{ warehouses: WarehouseItem[] }>("/warehouses"),
        apiFetch<FarmerAnalyticsData>("/analytics/farmer"),
      ]);
      setListings(cropsRes.data.listings);
      setFarmerStatus(cropsRes.data.farmerVerificationStatus);
      setWarehouses(whRes.data.warehouses);
      setAnalytics(analyticsRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load crop inventory.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function resetForm() {
    setEditingId(null);
    setMilletType("RAGI");
    setVarietyName("");
    setTitle("");
    setDescription("");
    setQuantity("10");
    setWeightUnit("QUINTAL");
    setPricePerUnitInr("4200");
    setHarvestDate(new Date().toISOString().slice(0, 10));
    setHarvestSeason("KHARIF");
    setCultivationState("Karnataka");
    setCultivationDistrict("");
    setCultivationVillage("");
    setCultivationPractice("CONVENTIONAL");
    setOrganicEvidenceSubmitted(false);
    setImageUrls([]);
    setPublishImmediately(farmerStatus === "VERIFIED");
    setFormError(null);
  }

  function startEdit(item: CropListingItem) {
    setEditingId(item.id);
    setMilletType(item.milletType);
    setVarietyName(item.varietyName);
    setTitle(item.title);
    setDescription(item.description || "");
    setQuantity(String(item.quantity));
    setWeightUnit(item.weightUnit);
    setPricePerUnitInr(String(item.pricePerUnitInr));
    setHarvestDate(item.harvestDate.slice(0, 10));
    setHarvestSeason(item.harvestSeason);
    setCultivationState(item.cultivationState);
    setCultivationDistrict(item.cultivationDistrict);
    setCultivationVillage(item.cultivationVillage || "");
    setCultivationPractice(
      item.cultivationPractice === "ORGANIC_VERIFIED"
        ? "ORGANIC_CLAIMED"
        : item.cultivationPractice
    );
    setOrganicEvidenceSubmitted(item.organicEvidenceSubmitted);
    setImageUrls(item.imageUrls);
    setPublishImmediately(item.status === "ACTIVE");
    setFormError(null);
    setShowForm(true);
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setUploadingImage(true);
    try {
      const fd = new FormData();
      fd.append("document", file);
      const res = await apiFetch<{ imageUrl: string }>("/crops/images", {
        method: "POST",
        body: fd,
      });
      setImageUrls((prev) => [...prev, res.data.imageUrl]);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Crop image upload failed.");
    } finally {
      setUploadingImage(false);
      e.target.value = "";
    }
  }

  async function handleSaveCrop(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setBannerMsg(null);
    setSaving(true);

    try {
      const basePayload = {
        milletType,
        varietyName,
        title,
        description,
        quantity: Number(quantity),
        weightUnit,
        pricePerUnitInr: Number(pricePerUnitInr),
        harvestDate,
        harvestSeason,
        cultivationState,
        cultivationDistrict,
        cultivationVillage,
        cultivationPractice,
        organicEvidenceSubmitted,
        imageUrls,
      };

      if (editingId) {
        await apiFetch(`/crops/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...basePayload,
            status: publishImmediately ? "ACTIVE" : "DRAFT",
          }),
        });
        setBannerMsg("Crop listing updated successfully.");
      } else {
        await apiFetch("/crops", {
          method: "POST",
          body: JSON.stringify({
            ...basePayload,
            publishImmediately,
          }),
        });
        setBannerMsg("Crop listing created successfully.");
      }

      setShowForm(false);
      resetForm();
      await loadData();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Failed to save crop listing.");
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(cropId: string) {
    setBannerMsg(null);
    try {
      await apiFetch(`/crops/${cropId}/archive`, { method: "POST" });
      setBannerMsg("Crop listing archived.");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to archive listing.");
    }
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!batchCrop) return;
    setCreatingBatch(true);
    setFormError(null);
    try {
      const res = await apiFetch<{ batch: { batchCode: string } }>("/batches", {
        method: "POST",
        body: JSON.stringify({
          cropListingId: batchCrop.id,
          warehouseId: batchWarehouseId || undefined,
          quantity: Number(batchQty),
          weightUnit: batchUnit,
          lowStockThresholdKg: Number(batchThresholdKg),
        }),
      });
      setBannerMsg(`Created inventory batch ${res.data.batch.batchCode} with QR traceability.`);
      setBatchCrop(null);
      await loadData();
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : "Failed to create batch.");
    } finally {
      setCreatingBatch(false);
    }
  }

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title="Crop Listings & Harvest Inventory"
        subtitle="Manage millet crop listings, INR pricing, cultivation practices, and inventory batches"
        navItems={FARMER_NAV}
        verificationStatus={farmerStatus}
      >
        {loading && <LoadingState message="Loading crop listings and inventory analytics..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadData} />}
        {!loading && !error && (
          <div className="space-y-6">
            {farmerStatus !== "VERIFIED" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <span>
                  Your KYC status is <strong>{farmerStatus}</strong>. You can create{" "}
                  <strong>DRAFT</strong> crop listings now; only verified farmers can publish{" "}
                  <strong>ACTIVE</strong> listings.
                </span>
                <Link href="/dashboard/farmer/onboarding">
                  <Button size="sm" variant="outline">
                    Complete KYC
                  </Button>
                </Link>
              </div>
            )}

            {bannerMsg && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-millet-green/30 bg-millet-sage-soft px-4 py-3 text-sm font-medium text-millet-green"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{bannerMsg}</span>
              </div>
            )}

            {analytics && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Active / Total Listings"
                  value={`${analytics.summary.activeListings} / ${analytics.summary.totalListings}`}
                  hint="Verified crops live"
                  icon={Sprout}
                />
                <StatCard
                  label="Available Inventory"
                  value={formatWeightFromKg(analytics.summary.totalAvailableKg, "QUINTAL")}
                  hint={`${analytics.summary.totalBatches} batch(es)`}
                  icon={Boxes}
                />
                <StatCard
                  label="Estimated Stock Value"
                  value={formatINR(analytics.summary.estimatedInventoryValueInr)}
                  hint="Based on active batch stock"
                  icon={IndianRupee}
                />
                <StatCard
                  label="Low-Stock Alerts"
                  value={analytics.summary.lowStockBatches}
                  hint={`${analytics.summary.approvedCertifications} approved quality cert(s)`}
                  icon={AlertCircle}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-millet-ink">My Crop Listings</h2>
                <p className="text-xs text-millet-muted">
                  Create millet lots, attach photos, and generate traceable inventory batches.
                </p>
              </div>
              <Button
                onClick={() => {
                  if (showForm) {
                    setShowForm(false);
                    resetForm();
                  } else {
                    resetForm();
                    setShowForm(true);
                  }
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {showForm ? "Close Form" : "Add Crop Listing"}
              </Button>
            </div>

            {showForm && (
              <Card>
                <CardHeader
                  title={editingId ? "Edit Crop Listing" : "Add New Millet Crop Listing"}
                  description="Organic certification claims remain unverified until supporting lab/NPOP evidence is approved by an Admin."
                />
                <CardContent>
                  <form onSubmit={handleSaveCrop} className="space-y-4">
                    {formError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <Select
                        label="Millet Variety"
                        name="milletType"
                        value={milletType}
                        onChange={(e) => setMilletType(e.target.value as MilletType)}
                      >
                        {INITIAL_MILLET_VARIETIES.map((m) => (
                          <option key={m.code} value={m.code}>
                            {m.commonName} ({m.englishName})
                          </option>
                        ))}
                      </Select>
                      <Input
                        label="Cultivar / Variety Name"
                        name="varietyName"
                        required
                        placeholder="e.g. GPU-28 Finger Millet"
                        value={varietyName}
                        onChange={(e) => setVarietyName(e.target.value)}
                      />
                      <Input
                        label="Listing Title"
                        name="title"
                        required
                        placeholder="e.g. Rainfed Tumakuru Ragi Lot"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                      <Input
                        label="Quantity"
                        name="quantity"
                        type="number"
                        step="0.01"
                        min="0.1"
                        required
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                      />
                      <Select
                        label="Weight Unit"
                        name="weightUnit"
                        value={weightUnit}
                        onChange={(e) => setWeightUnit(e.target.value as WeightUnit)}
                      >
                        {WEIGHT_UNITS.map((u) => (
                          <option key={u.code} value={u.code}>
                            {u.label}
                          </option>
                        ))}
                      </Select>
                      <Input
                        label={`Price per ${weightUnit} (₹ INR)`}
                        name="pricePerUnitInr"
                        type="number"
                        step="0.01"
                        min="1"
                        required
                        value={pricePerUnitInr}
                        onChange={(e) => setPricePerUnitInr(e.target.value)}
                      />
                      <Input
                        label="Harvest Date"
                        name="harvestDate"
                        type="date"
                        required
                        value={harvestDate}
                        onChange={(e) => setHarvestDate(e.target.value)}
                      />
                      <Select
                        label="Harvest Season"
                        name="harvestSeason"
                        value={harvestSeason}
                        onChange={(e) => setHarvestSeason(e.target.value as HarvestSeason)}
                      >
                        {Object.entries(HARVEST_SEASON_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </Select>
                      <Select
                        label="Cultivation Practice"
                        name="cultivationPractice"
                        value={cultivationPractice}
                        onChange={(e) =>
                          setCultivationPractice(e.target.value as CultivationPractice)
                        }
                      >
                        <option value="CONVENTIONAL">Conventional Dryland</option>
                        <option value="NATURAL_ZBNF">Natural / ZBNF</option>
                        <option value="ORGANIC_CLAIMED">Organic (Claimed — Requires Evidence)</option>
                      </Select>
                      <Select
                        label="Cultivation State"
                        name="cultivationState"
                        value={cultivationState}
                        onChange={(e) => setCultivationState(e.target.value)}
                      >
                        {INDIAN_STATES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </Select>
                      <Input
                        label="Cultivation District"
                        name="cultivationDistrict"
                        required
                        placeholder="e.g. Tumakuru"
                        value={cultivationDistrict}
                        onChange={(e) => setCultivationDistrict(e.target.value)}
                      />
                      <Input
                        label="Village / Cluster (Optional)"
                        name="cultivationVillage"
                        value={cultivationVillage}
                        onChange={(e) => setCultivationVillage(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="crop-desc" className="block text-sm font-medium text-millet-ink">
                        Lot Description &amp; Grading Notes
                      </label>
                      <textarea
                        id="crop-desc"
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        className="w-full rounded-lg border border-millet-border bg-white px-3.5 py-2 text-sm text-millet-ink"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-6 rounded-lg border border-millet-border bg-millet-cream/50 p-3.5 text-xs">
                      {cultivationPractice === "ORGANIC_CLAIMED" && (
                        <label className="flex items-center gap-2 font-medium text-millet-ink">
                          <input
                            type="checkbox"
                            checked={organicEvidenceSubmitted}
                            onChange={(e) => setOrganicEvidenceSubmitted(e.target.checked)}
                            className="h-4 w-4 rounded border-millet-border text-millet-green"
                          />
                          I have organic/NPOP supporting evidence to upload in Quality Certification
                        </label>
                      )}

                      <label className="flex items-center gap-2 font-medium text-millet-ink">
                        <input
                          type="checkbox"
                          checked={publishImmediately}
                          disabled={farmerStatus !== "VERIFIED"}
                          onChange={(e) => setPublishImmediately(e.target.checked)}
                          className="h-4 w-4 rounded border-millet-border text-millet-green"
                        />
                        Publish as ACTIVE listing{" "}
                        {farmerStatus !== "VERIFIED" ? "(Requires Verified Farmer KYC)" : ""}
                      </label>

                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-millet-border bg-white px-3 py-1.5 font-medium text-millet-ink hover:bg-millet-sage-soft">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {uploadingImage ? "Uploading..." : "Add Crop Photo (JPEG/PNG)"}
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                          onChange={handleImageUpload}
                          className="hidden"
                        />
                      </label>
                      {imageUrls.length > 0 && (
                        <span className="text-millet-green font-medium">
                          {imageUrls.length} image(s) attached
                        </span>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <Button type="submit" isLoading={saving}>
                        {editingId ? "Save Changes" : "Create Crop Listing"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setShowForm(false);
                          resetForm();
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            {/* Quick Batch Creation Modal/Card */}
            {batchCrop && (
              <Card className="border-millet-green/30">
                <CardHeader
                  title={`Create Inventory Batch for: ${batchCrop.title}`}
                  description={`Total Listing: ${formatWeightFromKg(Number(batchCrop.quantityKg), "KG")}`}
                />
                <CardContent>
                  <form onSubmit={handleCreateBatch} className="grid gap-4 sm:grid-cols-4">
                    <Input
                      label="Batch Quantity"
                      name="batchQty"
                      type="number"
                      step="0.01"
                      min="0.1"
                      required
                      value={batchQty}
                      onChange={(e) => setBatchQty(e.target.value)}
                    />
                    <Select
                      label="Weight Unit"
                      name="batchUnit"
                      value={batchUnit}
                      onChange={(e) => setBatchUnit(e.target.value as WeightUnit)}
                    >
                      {WEIGHT_UNITS.map((u) => (
                        <option key={u.code} value={u.code}>
                          {u.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      label="Assign Warehouse"
                      name="batchWarehouseId"
                      value={batchWarehouseId}
                      onChange={(e) => setBatchWarehouseId(e.target.value)}
                    >
                      <option value="">Farm-Gate / Direct</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.state})
                        </option>
                      ))}
                    </Select>
                    <Input
                      label="Low-Stock Alert (kg)"
                      name="batchThresholdKg"
                      type="number"
                      min="0"
                      value={batchThresholdKg}
                      onChange={(e) => setBatchThresholdKg(e.target.value)}
                    />
                    <div className="flex gap-2 sm:col-span-4">
                      <Button type="submit" isLoading={creatingBatch}>
                        Create Traceable Batch
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setBatchCrop(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            {/* Crop Inventory Table */}
            <Card>
              <CardHeader
                title={`Crop Inventory Table (${listings.length})`}
                description="All quantities normalized to INR/kg alongside your chosen unit."
              />
              <CardContent>
                {listings.length === 0 ? (
                  <EmptyState
                    icon={<Sprout className="h-6 w-6" aria-hidden="true" />}
                    title="No crop listings yet"
                    description="Add your first millet harvest listing to start creating batches and submitting lab quality certifications."
                    action={
                      <Button
                        size="sm"
                        onClick={() => {
                          resetForm();
                          setShowForm(true);
                        }}
                      >
                        Add Crop Listing
                      </Button>
                    }
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-sm">
                      <thead className="border-b border-millet-border bg-millet-cream-deep/60 text-xs uppercase text-millet-muted">
                        <tr>
                          <th className="px-3 py-2.5">Millet &amp; Title</th>
                          <th className="px-3 py-2.5">Quantity</th>
                          <th className="px-3 py-2.5">Price (INR)</th>
                          <th className="px-3 py-2.5">Practice</th>
                          <th className="px-3 py-2.5">Batches</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-millet-border">
                        {listings.map((item) => (
                          <tr key={item.id} className="hover:bg-millet-cream/40">
                            <td className="px-3 py-3">
                              <p className="font-semibold text-millet-ink">{item.title}</p>
                              <p className="text-xs text-millet-muted">
                                {item.milletType} • {item.varietyName} • {item.cultivationDistrict},{" "}
                                {item.cultivationState}
                              </p>
                            </td>
                            <td className="px-3 py-3 tabular-nums">
                              <span className="font-medium text-millet-ink">
                                {item.quantity} {item.weightUnit}
                              </span>
                              <span className="block text-xs text-millet-muted">
                                ({formatWeightFromKg(Number(item.quantityKg), "KG")})
                              </span>
                            </td>
                            <td className="px-3 py-3 tabular-nums">
                              <span className="font-medium text-millet-ink">
                                {formatINR(Number(item.pricePerUnitInr))}/{item.weightUnit}
                              </span>
                              <span className="block text-xs text-millet-muted">
                                {formatINR(Number(item.pricePerKgInr))}/kg
                              </span>
                            </td>
                            <td className="px-3 py-3">
                              <Badge tone={item.organicVerified ? "green" : "cream"}>
                                {CULTIVATION_PRACTICE_LABELS[item.cultivationPractice]}
                              </Badge>
                            </td>
                            <td className="px-3 py-3">
                              {item.batches && item.batches.length > 0 ? (
                                <div className="flex flex-col gap-1">
                                  {item.batches.map((b) => (
                                    <Link
                                      key={b.id}
                                      href={`/dashboard/farmer/batches/${b.id}`}
                                      className="font-mono text-xs font-semibold text-millet-green hover:underline"
                                    >
                                      {b.batchCode}
                                    </Link>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-millet-muted">No batch</span>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <Badge
                                tone={
                                  item.status === "ACTIVE"
                                    ? "green"
                                    : item.status === "DRAFT"
                                      ? "amber"
                                      : "neutral"
                                }
                              >
                                {item.status}
                              </Badge>
                            </td>
                            <td className="px-3 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setBatchCrop(item);
                                    setBatchQty(String(item.quantity));
                                    setBatchUnit(item.weightUnit);
                                  }}
                                >
                                  <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                                  Batch
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => startEdit(item)}
                                  aria-label={`Edit ${item.title}`}
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleArchive(item.id)}
                                  aria-label={`Archive ${item.title}`}
                                >
                                  <Archive className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
