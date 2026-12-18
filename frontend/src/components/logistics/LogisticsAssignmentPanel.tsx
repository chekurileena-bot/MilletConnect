"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Truck } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatISTDate } from "@/lib/formatters";
import type { EligibleLogisticsPartnerItem, ShipmentRecord } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";

const ASSIGNABLE = ["CREATED", "PARTNER_ASSIGNED", "PICKUP_SCHEDULED"];

export function LogisticsAssignmentPanel({
  shipment,
  onUpdated,
}: {
  shipment: ShipmentRecord;
  onUpdated: (updated: ShipmentRecord) => void;
}) {
  const [partners, setPartners] = useState<EligibleLogisticsPartnerItem[]>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [loadingPartners, setLoadingPartners] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isReassignment = Boolean(shipment.logisticsProfileId);
  const canAssign = ASSIGNABLE.includes(shipment.status);

  const loadPartners = useCallback(async () => {
    setLoadingPartners(true);
    try {
      const qs = new URLSearchParams({
        originState: shipment.originState,
        destinationState: shipment.destinationState,
      });
      const res = await apiFetch<{ partners: EligibleLogisticsPartnerItem[] }>(
        `/shipments/partners?${qs.toString()}`
      );
      setPartners(res.data.partners);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load eligible logistics partners."
      );
    } finally {
      setLoadingPartners(false);
    }
  }, [shipment.originState, shipment.destinationState]);

  useEffect(() => {
    if (canAssign) {
      loadPartners();
    } else {
      setLoadingPartners(false);
    }
  }, [canAssign, loadPartners]);

  const selectedPartner = partners.find((p) => p.id === selectedPartnerId) ?? null;

  async function handleAssignSubmit() {
    setError(null);
    setSuccess(null);
    if (!selectedPartnerId) {
      setError("Select an eligible verified logistics partner.");
      return;
    }
    if (isReassignment && reason.trim().length < 3) {
      setError("Reassignment reason (minimum 3 characters) is required.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ shipment: ShipmentRecord }>(
        `/shipments/${shipment.id}/assignment`,
        {
          method: "PATCH",
          body: JSON.stringify({
            logisticsProfileId: selectedPartnerId,
            ...(vehicleType ? { vehicleType } : {}),
            ...(reason.trim() ? { reason: reason.trim() } : {}),
          }),
        }
      );
      setConfirming(false);
      setReason("");
      setVehicleType("");
      setSelectedPartnerId("");
      setSuccess("Logistics partner assigned and stakeholders notified.");
      onUpdated(res.data.shipment);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Assignment failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Logistics Partner Assignment"
        description="Assign or reassign an active, verified carrier covering this route"
      />
      <CardContent className="space-y-4">
        <div className="rounded-lg border border-millet-border bg-millet-cream/50 p-3 text-xs">
          <p className="text-millet-muted">Current Active Carrier</p>
          {shipment.logisticsProfile ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Truck className="h-4 w-4 text-millet-green" aria-hidden="true" />
              <span className="font-semibold text-millet-ink">
                {shipment.logisticsProfile.companyName}
              </span>
              <Badge tone="green">
                <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                Verified Partner
              </Badge>
            </div>
          ) : (
            <p className="mt-1 font-semibold text-amber-800">Unassigned</p>
          )}
        </div>

        {canAssign && (
          <div className="space-y-3 rounded-lg border border-millet-border p-3">
            {loadingPartners ? (
              <p className="text-xs text-millet-muted">Loading eligible carriers for route...</p>
            ) : partners.length === 0 ? (
              <p className="text-xs text-amber-800">
                No verified logistics partners cover {shipment.originState} →{" "}
                {shipment.destinationState}.
              </p>
            ) : (
              <>
                <Select
                  label={isReassignment ? "Select New Carrier for Reassignment" : "Select Eligible Partner"}
                  value={selectedPartnerId}
                  onChange={(e) => {
                    setSelectedPartnerId(e.target.value);
                    setVehicleType("");
                    setConfirming(false);
                  }}
                >
                  <option value="">Choose verified partner...</option>
                  {partners
                    .filter((p) => p.id !== shipment.logisticsProfileId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.companyName} (Fleet: {p.fleetSize})
                      </option>
                    ))}
                </Select>

                {selectedPartner && selectedPartner.vehicleTypes.length > 0 && (
                  <Select
                    label="Vehicle Type (Optional)"
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value)}
                  >
                    <option value="">Any compatible vehicle</option>
                    {selectedPartner.vehicleTypes.map((vt) => (
                      <option key={vt} value={vt}>
                        {vt}
                      </option>
                    ))}
                  </Select>
                )}

                <Input
                  label={isReassignment ? "Reassignment Reason (Required)" : "Assignment Note (Optional)"}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    isReassignment
                      ? "e.g., Original vehicle breakdown at Tumakuru depot"
                      : "e.g., Priority closed-container dispatch"
                  }
                />

                {error && <p className="text-xs font-medium text-red-700">{error}</p>}
                {success && <p className="text-xs font-medium text-millet-green">{success}</p>}

                {!confirming ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setError(null);
                      if (!selectedPartnerId) {
                        setError("Please select a logistics partner first.");
                        return;
                      }
                      if (isReassignment && reason.trim().length < 3) {
                        setError("Reassignment reason (at least 3 characters) is required.");
                        return;
                      }
                      setConfirming(true);
                    }}
                  >
                    {isReassignment ? "Reassign Carrier" : "Assign Carrier"}
                  </Button>
                ) : (
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                    <p className="font-semibold text-amber-900">
                      Confirm {isReassignment ? "carrier reassignment" : "carrier assignment"} to{" "}
                      {selectedPartner?.companyName}?
                    </p>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={handleAssignSubmit} disabled={submitting}>
                        {submitting ? "Saving..." : "Confirm Assignment"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setConfirming(false)}
                        disabled={submitting}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {shipment.assignments && shipment.assignments.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-millet-muted">
              Assignment History ({shipment.assignments.length})
            </h4>
            <div className="space-y-2">
              {shipment.assignments.map((a) => (
                <div
                  key={a.id}
                  className="rounded-lg border border-millet-border bg-white p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-millet-ink">
                      {a.logisticsProfile.companyName}
                    </span>
                    <Badge tone={a.isActive ? "green" : "neutral"}>
                      {a.isActive ? "Active Assignment" : "Unassigned"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-millet-muted">
                    Assigned by {a.assignedBy.fullName} on {formatISTDate(a.assignedAt)} IST
                    {a.unassignedAt ? ` • Unassigned ${formatISTDate(a.unassignedAt)} IST` : ""}
                  </p>
                  {a.reason && <p className="mt-0.5 text-millet-ink">Reason: {a.reason}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
