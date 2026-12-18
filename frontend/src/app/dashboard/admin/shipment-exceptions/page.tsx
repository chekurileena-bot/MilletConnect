"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, ShieldAlert } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatISTDate } from "@/lib/formatters";
import { getAdminNav } from "@/lib/role-nav";
import type { ShipmentExceptionItem, ShipmentExceptionStatus } from "@/types/auth";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { RoleGuard } from "@/components/layout/RoleGuard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export default function AdminShipmentExceptionsPage() {
  const [exceptions, setExceptions] = useState<ShipmentExceptionItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState<ShipmentExceptionStatus>("RESOLVED");
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [resolutionAction, setResolutionAction] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadExceptions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : "";
      const res = await apiFetch<{ exceptions: ShipmentExceptionItem[] }>(
        `/shipments/exceptions${qs}`
      );
      setExceptions(res.data.exceptions);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load shipment exceptions."
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadExceptions();
  }, [loadExceptions]);

  async function handleUpdate(exc: ShipmentExceptionItem) {
    setActionError(null);
    setSubmitting(true);
    try {
      await apiFetch(`/shipments/${exc.shipmentId}/exceptions/${exc.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: nextStatus,
          resolutionNotes: resolutionNotes.trim() || undefined,
          resolutionAction: resolutionAction.trim() || undefined,
        }),
      });
      setActiveId(null);
      setResolutionNotes("");
      setResolutionAction("");
      await loadExceptions();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to update exception."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <RoleGuard allowedRole="ADMIN">
      <DashboardShell
        title="Shipment Exception Review Queue"
        subtitle="Inspect damage, shortage, delay, and failed delivery incidents across all shipments"
        navItems={getAdminNav("/dashboard/admin/shipment-exceptions")}
        verificationStatus="VERIFIED"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <select
            aria-label="Filter exceptions by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-millet-border bg-white px-3 py-2 text-sm text-millet-ink"
          >
            <option value="">All Exception Statuses</option>
            <option value="OPEN">Open</option>
            <option value="UNDER_REVIEW">Under Review</option>
            <option value="RESOLVED">Resolved</option>
            <option value="CLOSED">Closed</option>
          </select>

          <Link href="/dashboard/admin/shipments">
            <Button size="sm" variant="outline">
              All Platform Shipments
            </Button>
          </Link>
        </div>

        {loading && <LoadingState message="Loading shipment exceptions..." />}
        {!loading && error && <ErrorState message={error} onRetry={loadExceptions} />}
        {!loading && !error && (
          <div className="space-y-3">
            {actionError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                {actionError}
              </div>
            )}

            {exceptions.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6" aria-hidden="true" />}
                title="No shipment exceptions found"
                description="Exception reports submitted by carriers or admins appear here."
              />
            ) : (
              exceptions.map((exc) => (
                <Card key={exc.id}>
                  <CardContent className="space-y-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
                          <span className="text-sm font-bold text-millet-ink">{exc.title}</span>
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
                        {exc.shipment && (
                          <p className="text-millet-muted">
                            {exc.shipment.shipmentNumber} •{" "}
                            {exc.shipment.order?.orderNumber ?? ""} •{" "}
                            {exc.shipment.originDistrict}, {exc.shipment.originState} →{" "}
                            {exc.shipment.destinationCity}, {exc.shipment.destinationState}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-millet-muted">
                          {formatISTDate(exc.createdAt)} IST
                        </span>
                        <Link href={`/dashboard/admin/shipments/${exc.shipmentId}`}>
                          <Button size="sm" variant="secondary">
                            Open Shipment
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </Link>
                      </div>
                    </div>

                    <p className="text-millet-ink">{exc.description}</p>
                    {exc.affectedQuantityKg && (
                      <p className="text-millet-muted">
                        Affected Quantity:{" "}
                        <strong>{Number(exc.affectedQuantityKg).toLocaleString("en-IN")} kg</strong>
                      </p>
                    )}

                    {exc.resolutionNotes && (
                      <div className="rounded-lg bg-millet-cream/50 p-2.5 text-millet-ink">
                        <strong>Resolution:</strong> {exc.resolutionNotes}
                        {exc.resolutionAction ? ` (${exc.resolutionAction})` : ""}
                      </div>
                    )}

                    {exc.status !== "CLOSED" && (
                      <div>
                        {activeId !== exc.id ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setActiveId(exc.id);
                              setNextStatus(exc.status === "RESOLVED" ? "CLOSED" : "RESOLVED");
                            }}
                          >
                            Update / Resolve
                          </Button>
                        ) : (
                          <div className="mt-2 space-y-2 rounded-lg border border-millet-border bg-millet-cream/30 p-3">
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Select
                                label="Target Status"
                                value={nextStatus}
                                onChange={(e) =>
                                  setNextStatus(e.target.value as ShipmentExceptionStatus)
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
                                placeholder="e.g., Return authorized"
                              />
                            </div>
                            <Input
                              label="Resolution Notes (Required for Resolve/Close)"
                              value={resolutionNotes}
                              onChange={(e) => setResolutionNotes(e.target.value)}
                              placeholder="Enter mandatory resolution explanation"
                            />
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                onClick={() => handleUpdate(exc)}
                                disabled={submitting}
                              >
                                {submitting ? "Saving..." : "Submit Decision"}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setActiveId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        )}
      </DashboardShell>
    </RoleGuard>
  );
}
