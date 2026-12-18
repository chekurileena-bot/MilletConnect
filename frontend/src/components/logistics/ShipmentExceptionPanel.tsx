"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, RotateCcw, ShieldAlert } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatISTDate } from "@/lib/formatters";
import type {
  ExceptionSeverity,
  ShipmentExceptionStatus,
  ShipmentExceptionType,
  ShipmentRecord,
} from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/StateViews";

const EXCEPTION_TYPES: ShipmentExceptionType[] = [
  "DAMAGE",
  "DELAY",
  "MISSING_ITEMS",
  "DELIVERY_FAILED",
  "QUALITY_ISSUE",
  "ROUTE_DISRUPTION",
  "OTHER",
];

const SEVERITIES: ExceptionSeverity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

const RETURN_ELIGIBLE = [
  "PICKED_UP",
  "AT_ORIGIN_WAREHOUSE",
  "IN_TRANSIT",
  "AT_DESTINATION_WAREHOUSE",
  "OUT_FOR_DELIVERY",
  "DELIVERY_FAILED",
];

export function ShipmentExceptionPanel({
  shipment,
  role,
  onReload,
}: {
  shipment: ShipmentRecord;
  role: "FARMER" | "BUYER" | "LOGISTICS_PARTNER" | "ADMIN";
  onReload: () => Promise<void> | void;
}) {
  const canReport =
    (role === "LOGISTICS_PARTNER" || role === "ADMIN") && shipment.status !== "CANCELLED";
  const isAdmin = role === "ADMIN";
  const canInitiateReturn = isAdmin && RETURN_ELIGIBLE.includes(shipment.status);
  const canAdjustReturnStock = isAdmin && shipment.status === "RETURNED";

  // Report exception form
  const [exceptionType, setExceptionType] = useState<ShipmentExceptionType>("DELAY");
  const [severity, setSeverity] = useState<ExceptionSeverity>("MEDIUM");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [affectedQtyKg, setAffectedQtyKg] = useState("");
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);

  // Admin exception resolution state
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveStatus, setResolveStatus] = useState<ShipmentExceptionStatus>("RESOLVED");
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [resolutionAction, setResolutionAction] = useState("");

  // Admin return initiation & inventory adjustment
  const [returnReason, setReturnReason] = useState("");
  const [returnQtyKg, setReturnQtyKg] = useState(String(Number(shipment.totalWeightKg)));
  const [confirmReturnOpen, setConfirmReturnOpen] = useState(false);

  const [adjBatchId, setAdjBatchId] = useState(shipment.items[0]?.batchId ?? "");
  const [adjQtyKg, setAdjQtyKg] = useState(String(Number(shipment.items[0]?.quantityKg ?? 0)));
  const [adjType, setAdjType] = useState<"RELEASE_RESERVATION" | "MARK_DAMAGED">(
    "RELEASE_RESERVATION"
  );
  const [adjReason, setAdjReason] = useState("");
  const [confirmAdjOpen, setConfirmAdjOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleRaiseException(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("exceptionType", exceptionType);
      fd.append("severity", severity);
      fd.append("title", title.trim());
      fd.append("description", description.trim());
      if (affectedQtyKg) fd.append("affectedQuantityKg", affectedQtyKg);
      if (evidenceFile) fd.append("document", evidenceFile);

      await apiFetch(`/shipments/${shipment.id}/exceptions`, {
        method: "POST",
        body: fd,
      });
      setTitle("");
      setDescription("");
      setAffectedQtyKg("");
      setEvidenceFile(null);
      setSuccess("Shipment exception logged and notifications dispatched.");
      await onReload();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to report exception.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResolveException(exceptionId: string) {
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      await apiFetch(`/shipments/${shipment.id}/exceptions/${exceptionId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: resolveStatus,
          resolutionNotes: resolutionNotes.trim() || undefined,
          resolutionAction: resolutionAction.trim() || undefined,
        }),
      });
      setResolvingId(null);
      setResolutionNotes("");
      setResolutionAction("");
      setSuccess(`Exception updated to ${resolveStatus}.`);
      await onReload();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update exception.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInitiateReturn() {
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      await apiFetch(`/shipments/${shipment.id}/return-initiation`, {
        method: "POST",
        body: JSON.stringify({
          returnReason: returnReason.trim(),
          returnQuantityKg: Number(returnQtyKg),
        }),
      });
      setConfirmReturnOpen(false);
      setReturnReason("");
      setSuccess("Shipment return authorized without altering inventory.");
      await onReload();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to initiate return.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdjustReturnInventory() {
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      await apiFetch(`/shipments/${shipment.id}/return-inventory-adjustment`, {
        method: "POST",
        body: JSON.stringify({
          batchId: adjBatchId,
          quantityKg: Number(adjQtyKg),
          adjustmentType: adjType,
          reason: adjReason.trim(),
        }),
      });
      setConfirmAdjOpen(false);
      setAdjReason("");
      setSuccess("Admin-approved return inventory adjustment recorded.");
      await onReload();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Inventory adjustment failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Shipment Exceptions & Return Controls"
        description="Track delays, damage, shortages, and Admin resolution decisions"
      />
      <CardContent className="space-y-5">
        {error && <p className="text-xs font-medium text-red-700">{error}</p>}
        {success && <p className="text-xs font-medium text-millet-green">{success}</p>}

        {shipment.exceptions.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
            title="No exceptions reported"
            description="Any transit delays, damaged cargo, or shortages will appear here."
          />
        ) : (
          <div className="space-y-3">
            {shipment.exceptions.map((exc) => (
              <div
                key={exc.id}
                className="rounded-lg border border-millet-border bg-millet-cream/30 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
                    <span className="font-bold text-millet-ink">{exc.title}</span>
                    <Badge tone="amber">{exc.exceptionType.replace(/_/g, " ")}</Badge>
                    <Badge tone={exc.severity === "CRITICAL" || exc.severity === "HIGH" ? "red" : "neutral"}>
                      {exc.severity}
                    </Badge>
                    <Badge
                      tone={
                        exc.status === "RESOLVED" || exc.status === "CLOSED"
                          ? "green"
                          : "amber"
                      }
                    >
                      {exc.status.replace(/_/g, " ")}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-millet-muted">
                    {formatISTDate(exc.createdAt)} IST
                  </span>
                </div>

                <p className="mt-1.5 text-millet-ink">{exc.description}</p>
                {exc.affectedQuantityKg && (
                  <p className="mt-1 text-millet-muted">
                    Affected Weight:{" "}
                    <strong>{Number(exc.affectedQuantityKg).toLocaleString("en-IN")} kg</strong>
                  </p>
                )}
                {exc.resolutionNotes && (
                  <p className="mt-1.5 rounded bg-white p-2 text-millet-ink">
                    <strong>Resolution:</strong> {exc.resolutionNotes}
                    {exc.resolutionAction ? ` (${exc.resolutionAction})` : ""}
                    {exc.resolvedAt ? ` • ${formatISTDate(exc.resolvedAt)} IST` : ""}
                  </p>
                )}

                {isAdmin && exc.status !== "CLOSED" && (
                  <div className="mt-2">
                    {resolvingId !== exc.id ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setResolvingId(exc.id);
                          setResolveStatus(exc.status === "RESOLVED" ? "CLOSED" : "RESOLVED");
                        }}
                      >
                        Review / Resolve Exception
                      </Button>
                    ) : (
                      <div className="mt-2 space-y-2 rounded-lg border border-millet-border bg-white p-3">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Select
                            label="New Status"
                            value={resolveStatus}
                            onChange={(e) =>
                              setResolveStatus(e.target.value as ShipmentExceptionStatus)
                            }
                          >
                            {exc.status === "OPEN" && (
                              <option value="UNDER_REVIEW">UNDER REVIEW</option>
                            )}
                            {(exc.status === "OPEN" || exc.status === "UNDER_REVIEW") && (
                              <option value="RESOLVED">RESOLVED</option>
                            )}
                            <option value="CLOSED">CLOSED</option>
                          </Select>
                          <Input
                            label="Resolution Action"
                            value={resolutionAction}
                            onChange={(e) => setResolutionAction(e.target.value)}
                            placeholder="e.g., Authorize return / penalty waived"
                          />
                        </div>
                        <Input
                          label="Resolution Notes (Required to Resolve/Close)"
                          value={resolutionNotes}
                          onChange={(e) => setResolutionNotes(e.target.value)}
                          placeholder="Document administrative decision and verification findings"
                        />
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            onClick={() => handleResolveException(exc.id)}
                            disabled={submitting}
                          >
                            {submitting ? "Updating..." : "Confirm Decision"}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setResolvingId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {canReport && (
          <form
            onSubmit={handleRaiseException}
            className="space-y-3 rounded-lg border border-millet-border p-3"
          >
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-millet-ink">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              Report Shipment Exception
            </h4>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Exception Type"
                value={exceptionType}
                onChange={(e) => setExceptionType(e.target.value as ShipmentExceptionType)}
              >
                {EXCEPTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
              <Select
                label="Severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as ExceptionSeverity)}
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
              <Input
                label="Affected Quantity (kg)"
                type="number"
                step="0.001"
                value={affectedQtyKg}
                onChange={(e) => setAffectedQtyKg(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <Input
              label="Exception Summary"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Brief exception headline"
              required
            />
            <Input
              label="Detailed Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain the incident and impact"
              required
            />
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-millet-ink">
                Supporting Evidence (Optional PDF/JPEG/PNG, max 5 MB)
              </label>
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-millet-muted"
              />
            </div>
            <Button type="submit" size="sm" variant="secondary" disabled={submitting}>
              {submitting ? "Submitting..." : "Report Exception"}
            </Button>
          </form>
        )}

        {canInitiateReturn && (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Return Authorization
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Return Quantity (kg)"
                type="number"
                step="0.001"
                value={returnQtyKg}
                onChange={(e) => setReturnQtyKg(e.target.value)}
              />
              <Input
                label="Return Authorization Reason"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Reason for authorizing return to origin"
              />
            </div>
            {!confirmReturnOpen ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmReturnOpen(true)}
                disabled={returnReason.trim().length < 5}
              >
                Authorize Return Initiation
              </Button>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-amber-900">
                  Confirm RETURN_INITIATED? Stock will NOT auto-restore.
                </span>
                <Button size="sm" onClick={handleInitiateReturn} disabled={submitting}>
                  Confirm Return
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmReturnOpen(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
        )}

        {canAdjustReturnStock && shipment.items.length > 0 && (
          <div className="space-y-3 rounded-lg border border-millet-green/30 bg-millet-sage-soft/40 p-3">
            <h4 className="text-xs font-bold text-millet-ink">
              Admin-Approved Returned Inventory Adjustment
            </h4>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select
                label="Batch"
                value={adjBatchId}
                onChange={(e) => setAdjBatchId(e.target.value)}
              >
                {shipment.items.map((it) => (
                  <option key={it.id} value={it.batchId}>
                    {it.batch?.batchCode ?? it.varietyName} ({it.quantityKg} kg)
                  </option>
                ))}
              </Select>
              <Select
                label="Adjustment Type"
                value={adjType}
                onChange={(e) =>
                  setAdjType(e.target.value as "RELEASE_RESERVATION" | "MARK_DAMAGED")
                }
              >
                <option value="RELEASE_RESERVATION">Restore to Available (Release Reservation)</option>
                <option value="MARK_DAMAGED">Write Off as Damaged</option>
              </Select>
              <Input
                label="Quantity (kg)"
                type="number"
                step="0.001"
                value={adjQtyKg}
                onChange={(e) => setAdjQtyKg(e.target.value)}
              />
            </div>
            <Input
              label="Inspection & Approval Reason"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="e.g., Grain moisture checked intact after return"
            />
            {!confirmAdjOpen ? (
              <Button
                size="sm"
                onClick={() => setConfirmAdjOpen(true)}
                disabled={adjReason.trim().length < 5}
              >
                Approve Inventory Adjustment
              </Button>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-millet-ink">
                  Confirm irreversible InventoryAdjustment audit entry?
                </span>
                <Button size="sm" onClick={handleAdjustReturnInventory} disabled={submitting}>
                  Execute Adjustment
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmAdjOpen(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
