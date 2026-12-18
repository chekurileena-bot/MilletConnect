"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  Handshake,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  Sprout,
  Truck,
} from "lucide-react";
import { apiDownloadBlob, apiFetch, ApiClientError } from "@/lib/api";
import { GRAIN_GRADE_LABELS } from "@/lib/constants";
import { formatISTDate, formatWeightFromKg } from "@/lib/formatters";
import type {
  BatchMovementType,
  GrainGrade,
  InventoryAdjustmentType,
  InventoryBatchItem,
  WarehouseItem,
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
  { label: "Crop Listings", href: "/dashboard/farmer/crops", icon: Sprout },
  { label: "Inventory Batches", href: "/dashboard/farmer/batches", icon: Boxes, active: true },
  { label: "Negotiations", icon: Handshake, phaseTag: "Phase 5" },
  { label: "Dispatches", icon: Truck, phaseTag: "Phase 6" },
];

export default function FarmerBatchDetailPage() {
  const params = useParams<{ id: string }>();
  const batchId = params?.id;

  const [batch, setBatch] = useState<InventoryBatchItem | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");
  const [traceabilityUrl, setTraceabilityUrl] = useState<string>("");
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Inventory adjustment form
  const [adjustmentType, setAdjustmentType] = useState<InventoryAdjustmentType>("ADD_STOCK");
  const [adjustQtyKg, setAdjustQtyKg] = useState("50");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjusting, setAdjusting] = useState(false);

  // Movement form
  const [movementType, setMovementType] = useState<BatchMovementType>("WAREHOUSE_TRANSFER");
  const [toWarehouseId, setToWarehouseId] = useState("");
  const [moveQtyKg, setMoveQtyKg] = useState("100");
  const [locationLabel, setLocationLabel] = useState("");
  const [moveNotes, setMoveNotes] = useState("");
  const [moving, setMoving] = useState(false);

  // Quality certification form
  const [moisturePercent, setMoisturePercent] = useState("11.2");
  const [grainPurityPercent, setGrainPurityPercent] = useState("98.5");
  const [foreignMatterPercent, setForeignMatterPercent] = useState("0.4");
  const [grainGrade, setGrainGrade] = useState<GrainGrade>("GRADE_A");
  const [inspectionDate, setInspectionDate] = useState(new Date().toISOString().slice(0, 10));
  const [labName, setLabName] = useState("");
  const [certificationRef, setCertificationRef] = useState("");
  const [isOrganicCert, setIsOrganicCert] = useState(false);
  const [reportFile, setReportFile] = useState<File | null>(null);
  const [submittingCert, setSubmittingCert] = useState(false);

  const loadBatch = useCallback(async () => {
    if (!batchId) return;
    setLoading(true);
    setError(null);
    try {
      const [detailRes, whRes] = await Promise.all([
        apiFetch<{
          batch: InventoryBatchItem;
          qrCodeDataUrl: string;
          traceabilityUrl: string;
        }>(`/batches/${batchId}`),
        apiFetch<{ warehouses: WarehouseItem[] }>("/warehouses"),
      ]);
      setBatch(detailRes.data.batch);
      setQrCodeDataUrl(detailRes.data.qrCodeDataUrl);
      setTraceabilityUrl(detailRes.data.traceabilityUrl);
      setWarehouses(whRes.data.warehouses);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load batch details.");
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    loadBatch();
  }, [loadBatch]);

  async function handleAdjustInventory(e: React.FormEvent) {
    e.preventDefault();
    if (!batchId) return;
    setActionError(null);
    setActionBanner(null);
    setAdjusting(true);
    try {
      await apiFetch(`/batches/${batchId}/adjust`, {
        method: "POST",
        body: JSON.stringify({
          adjustmentType,
          quantityKg: Number(adjustQtyKg),
          reason: adjustReason,
        }),
      });
      setAdjustReason("");
      setActionBanner("Inventory balance updated atomically.");
      await loadBatch();
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Inventory adjustment failed.");
    } finally {
      setAdjusting(false);
    }
  }

  async function handleRecordMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!batchId) return;
    setActionError(null);
    setActionBanner(null);
    setMoving(true);
    try {
      await apiFetch(`/batches/${batchId}/movements`, {
        method: "POST",
        body: JSON.stringify({
          movementType,
          toWarehouseId: toWarehouseId || undefined,
          quantityKg: Number(moveQtyKg),
          locationLabel: locationLabel || "Regional Millet Hub",
          notes: moveNotes,
        }),
      });
      setMoveNotes("");
      setActionBanner("Batch movement & traceability event recorded.");
      await loadBatch();
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to record movement.");
    } finally {
      setMoving(false);
    }
  }

  async function handleSubmitQuality(e: React.FormEvent) {
    e.preventDefault();
    if (!batchId || !reportFile) {
      setActionError("Please attach a supporting lab quality report (PDF, JPEG, or PNG).");
      return;
    }
    setActionError(null);
    setActionBanner(null);
    setSubmittingCert(true);
    try {
      const fd = new FormData();
      fd.append("batchId", batchId);
      fd.append("moisturePercent", moisturePercent);
      fd.append("grainPurityPercent", grainPurityPercent);
      fd.append("foreignMatterPercent", foreignMatterPercent);
      fd.append("grainGrade", grainGrade);
      fd.append("inspectionDate", inspectionDate);
      fd.append("labName", labName);
      fd.append("certificationRef", certificationRef);
      fd.append("isOrganicCert", String(isOrganicCert));
      fd.append("document", reportFile);

      await apiFetch("/quality/certifications", {
        method: "POST",
        body: fd,
      });
      setLabName("");
      setCertificationRef("");
      setReportFile(null);
      const inputEl = document.getElementById("quality-report-input") as HTMLInputElement | null;
      if (inputEl) inputEl.value = "";
      setActionBanner("Quality certification submitted for Admin verification.");
      await loadBatch();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to submit quality report."
      );
    } finally {
      setSubmittingCert(false);
    }
  }

  async function handleDownloadQualityReport(certId: string) {
    setActionError(null);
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
      setActionError(err instanceof ApiClientError ? err.message : "Failed to download report.");
    }
  }

  return (
    <RoleGuard allowedRole="FARMER">
      <DashboardShell
        title={batch ? `Batch ${batch.batchCode}` : "Batch Management"}
        subtitle={
          batch?.cropListing
            ? `${batch.cropListing.title} • ${batch.cropListing.varietyName}`
            : "Inventory adjustments, quality certification, warehouse movements & QR traceability"
        }
        navItems={FARMER_NAV}
      >
        <div className="mb-4">
          <Link href="/dashboard/farmer/batches">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Batches
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading batch inventory & traceability..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadBatch} />}
        {!loading && !error && batch && (
          <div className="space-y-6">
            {actionError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{actionError}</span>
              </div>
            )}
            {actionBanner && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-millet-green/30 bg-millet-sage-soft p-3.5 text-sm font-medium text-millet-green"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{actionBanner}</span>
              </div>
            )}

            {/* KPIs */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Available Stock"
                value={formatWeightFromKg(Number(batch.availableQtyKg), "KG")}
                hint={batch.isLowStock ? `Low-stock alert (<= ${batch.lowStockThresholdKg} kg)` : batch.status}
                icon={Boxes}
              />
              <StatCard
                label="Reserved Stock"
                value={formatWeightFromKg(Number(batch.reservedQtyKg), "KG")}
                hint="Held for orders"
                icon={ShieldCheck}
              />
              <StatCard
                label="Sold Stock"
                value={formatWeightFromKg(Number(batch.soldQtyKg), "KG")}
                hint={`Initial: ${formatWeightFromKg(Number(batch.initialQtyKg), "KG")}`}
                icon={CheckCircle2}
              />
              <StatCard
                label="Damaged / Loss"
                value={formatWeightFromKg(Number(batch.damagedQtyKg), "KG")}
                hint={batch.warehouse ? batch.warehouse.name : "Farm-Gate"}
                icon={AlertCircle}
              />
            </div>

            {/* QR Code & Public Traceability */}
            <Card>
              <CardHeader
                title="QR Batch Traceability"
                description="Share this QR code on packaging. Only approved, non-sensitive provenance data is public."
              />
              <CardContent className="flex flex-wrap items-center gap-6">
                {qrCodeDataUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrCodeDataUrl}
                    alt={`QR code for batch ${batch.batchCode}`}
                    className="h-36 w-36 rounded-xl border border-millet-border bg-white p-2"
                  />
                )}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-4 w-4 text-millet-green" aria-hidden="true" />
                    <span className="font-mono font-bold text-millet-ink">{batch.batchCode}</span>
                    <Badge tone="green">{batch.status}</Badge>
                  </div>
                  <p className="text-xs text-millet-muted break-all">{traceabilityUrl}</p>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/traceability/${encodeURIComponent(batch.batchCode)}`}>
                      <Button size="sm">
                        Open Public Traceability Page
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </Link>
                    {qrCodeDataUrl && (
                      <a href={qrCodeDataUrl} download={`${batch.batchCode}-qr.png`}>
                        <Button size="sm" variant="outline" type="button">
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download QR PNG
                        </Button>
                      </a>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Inventory Adjustment & Adjustment History */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader
                  title="Inventory Adjustment"
                  description="Atomic PostgreSQL transaction prevents negative balances & overselling."
                />
                <CardContent>
                  <form onSubmit={handleAdjustInventory} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Select
                        label="Adjustment Type"
                        name="adjustmentType"
                        value={adjustmentType}
                        onChange={(e) => setAdjustmentType(e.target.value as InventoryAdjustmentType)}
                      >
                        <option value="ADD_STOCK">Add Harvest Stock (+kg)</option>
                        <option value="RESERVE">Reserve Stock</option>
                        <option value="RELEASE_RESERVATION">Release Reservation</option>
                        <option value="MARK_SOLD">Mark Available as Sold</option>
                        <option value="MARK_DAMAGED">Mark Damaged / Spoilage</option>
                        <option value="CORRECTION">Audit Correction (+/- kg)</option>
                      </Select>
                      <Input
                        label="Quantity (kg)"
                        name="adjustQtyKg"
                        type="number"
                        step="0.01"
                        required
                        value={adjustQtyKg}
                        onChange={(e) => setAdjustQtyKg(e.target.value)}
                      />
                    </div>
                    <Input
                      label="Adjustment Reason"
                      name="adjustReason"
                      required
                      placeholder="e.g. Moisture re-drying shrinkage or buyer order hold"
                      value={adjustReason}
                      onChange={(e) => setAdjustReason(e.target.value)}
                    />
                    <Button type="submit" size="sm" isLoading={adjusting}>
                      Apply Inventory Adjustment
                    </Button>
                  </form>

                  <div className="mt-5 border-t border-millet-border pt-4">
                    <h3 className="mb-2 text-xs font-semibold uppercase text-millet-muted">
                      Adjustment History
                    </h3>
                    {!batch.adjustments?.length ? (
                      <p className="text-xs text-millet-muted">No adjustments recorded.</p>
                    ) : (
                      <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                        {batch.adjustments.map((adj) => (
                          <div
                            key={adj.id}
                            className="rounded-lg border border-millet-border bg-millet-cream/50 p-2.5 text-xs"
                          >
                            <div className="flex justify-between font-semibold text-millet-ink">
                              <span>{adj.adjustmentType}</span>
                              <span className="tabular-nums">
                                {adj.previousAvailableKg} → {adj.newAvailableKg} kg
                              </span>
                            </div>
                            <p className="mt-0.5 text-millet-muted">{adj.reason}</p>
                            <p className="text-[11px] text-millet-muted">
                              {formatISTDate(adj.createdAt)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Warehouse & Batch Movement */}
              <Card>
                <CardHeader
                  title="Warehouse & Batch Movements"
                  description="Log warehouse transfers, quality sampling, and dispatches."
                />
                <CardContent>
                  <form onSubmit={handleRecordMovement} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Select
                        label="Movement Type"
                        name="movementType"
                        value={movementType}
                        onChange={(e) => setMovementType(e.target.value as BatchMovementType)}
                      >
                        <option value="WAREHOUSE_IN">Warehouse Intake</option>
                        <option value="WAREHOUSE_TRANSFER">Warehouse Transfer</option>
                        <option value="QUALITY_SAMPLING">Quality Lab Sampling</option>
                        <option value="DISPATCH_OUT">Dispatch Out</option>
                      </Select>
                      <Input
                        label="Quantity Moved (kg)"
                        name="moveQtyKg"
                        type="number"
                        step="0.01"
                        min="0.1"
                        required
                        value={moveQtyKg}
                        onChange={(e) => setMoveQtyKg(e.target.value)}
                      />
                      <Select
                        label="Destination Warehouse"
                        name="toWarehouseId"
                        value={toWarehouseId}
                        onChange={(e) => setToWarehouseId(e.target.value)}
                      >
                        <option value="">External / Lab / Transit</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.district})
                          </option>
                        ))}
                      </Select>
                      <Input
                        label="Location Label"
                        name="locationLabel"
                        required
                        placeholder="e.g. Tumakuru Hub or ICAR Lab"
                        value={locationLabel}
                        onChange={(e) => setLocationLabel(e.target.value)}
                      />
                    </div>
                    <Input
                      label="Movement Notes (Optional)"
                      name="moveNotes"
                      value={moveNotes}
                      onChange={(e) => setMoveNotes(e.target.value)}
                    />
                    <Button type="submit" size="sm" variant="secondary" isLoading={moving}>
                      Record Movement
                    </Button>
                  </form>

                  <div className="mt-5 border-t border-millet-border pt-4">
                    <h3 className="mb-2 text-xs font-semibold uppercase text-millet-muted">
                      Batch Movement Timeline
                    </h3>
                    {!batch.movements?.length ? (
                      <p className="text-xs text-millet-muted">No movements recorded.</p>
                    ) : (
                      <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                        {batch.movements.map((mv) => (
                          <div
                            key={mv.id}
                            className="rounded-lg border border-millet-border bg-millet-cream/50 p-2.5 text-xs"
                          >
                            <div className="flex justify-between font-semibold text-millet-ink">
                              <span>{mv.movementType.replace(/_/g, " ")}</span>
                              <span className="tabular-nums">{mv.quantityKg} kg</span>
                            </div>
                            <p className="mt-0.5 text-millet-muted">{mv.locationLabel}</p>
                            <p className="text-[11px] text-millet-muted">
                              {formatISTDate(mv.movedAt)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Quality Certification Submission & Status Tracker */}
            <Card>
              <CardHeader
                title="Quality Certification & Lab Report"
                description="Submit lab test parameters and supporting PDF/JPEG/PNG report for Admin verification."
              />
              <CardContent className="space-y-6">
                <form
                  onSubmit={handleSubmitQuality}
                  className="space-y-4 rounded-xl border border-millet-border bg-millet-cream/50 p-4"
                >
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Input
                      label="Moisture (%)"
                      name="moisturePercent"
                      type="number"
                      step="0.1"
                      min="0"
                      max="35"
                      required
                      value={moisturePercent}
                      onChange={(e) => setMoisturePercent(e.target.value)}
                    />
                    <Input
                      label="Grain Purity (%)"
                      name="grainPurityPercent"
                      type="number"
                      step="0.1"
                      min="50"
                      max="100"
                      required
                      value={grainPurityPercent}
                      onChange={(e) => setGrainPurityPercent(e.target.value)}
                    />
                    <Input
                      label="Foreign Matter (%)"
                      name="foreignMatterPercent"
                      type="number"
                      step="0.1"
                      min="0"
                      max="25"
                      required
                      value={foreignMatterPercent}
                      onChange={(e) => setForeignMatterPercent(e.target.value)}
                    />
                    <Select
                      label="Grain Grade"
                      name="grainGrade"
                      value={grainGrade}
                      onChange={(e) => setGrainGrade(e.target.value as GrainGrade)}
                    >
                      {Object.entries(GRAIN_GRADE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </Select>
                    <Input
                      label="Inspection Date"
                      name="inspectionDate"
                      type="date"
                      required
                      value={inspectionDate}
                      onChange={(e) => setInspectionDate(e.target.value)}
                    />
                    <Input
                      label="Testing Lab Name"
                      name="labName"
                      required
                      placeholder="e.g. ICAR-IIMR Hyderabad Lab"
                      value={labName}
                      onChange={(e) => setLabName(e.target.value)}
                    />
                    <Input
                      label="Certificate Reference"
                      name="certificationRef"
                      required
                      placeholder="e.g. LAB-2026-9941"
                      value={certificationRef}
                      onChange={(e) => setCertificationRef(e.target.value)}
                    />
                    <div className="flex items-center gap-2 pt-7">
                      <input
                        id="isOrganicCert"
                        type="checkbox"
                        checked={isOrganicCert}
                        onChange={(e) => setIsOrganicCert(e.target.checked)}
                        className="h-4 w-4 rounded border-millet-border text-millet-green"
                      />
                      <label htmlFor="isOrganicCert" className="text-xs font-medium text-millet-ink">
                        Includes NPOP / Organic Certification
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="quality-report-input"
                      className="block text-sm font-medium text-millet-ink"
                    >
                      Quality Lab Report Attachment (PDF, JPEG, PNG • Max 5 MB) *
                    </label>
                    <input
                      id="quality-report-input"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      required
                      onChange={(e) => setReportFile(e.target.files?.[0] ?? null)}
                      className="block w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink"
                    />
                  </div>

                  <Button type="submit" isLoading={submittingCert}>
                    <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                    Submit Quality Report for Verification
                  </Button>
                </form>

                {!batch.certifications?.length ? (
                  <EmptyState
                    icon={<FileCheck2 className="h-6 w-6" aria-hidden="true" />}
                    title="No quality certifications submitted yet"
                    description="Submit your lab inspection values and supporting certificate above."
                  />
                ) : (
                  <div className="space-y-3">
                    {batch.certifications.map((c) => (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-millet-border bg-white p-4"
                      >
                        <div className="space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-millet-ink">
                              {c.labName} ({c.certificationRef})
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
                            {c.isOrganicCert && <Badge tone="green">Organic Cert</Badge>}
                          </div>
                          <p className="text-millet-muted">
                            Grade: {GRAIN_GRADE_LABELS[c.grainGrade]} • Moisture: {c.moisturePercent}% •
                            Purity: {c.grainPurityPercent}% • Foreign Matter: {c.foreignMatterPercent}%
                          </p>
                          {c.adminRemarks && (
                            <p className="text-red-700 font-medium">Remarks: {c.adminRemarks}</p>
                          )}
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDownloadQualityReport(c.id)}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download Report
                        </Button>
                      </div>
                    ))}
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
