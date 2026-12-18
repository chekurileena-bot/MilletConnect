"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Clock, Navigation } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import type { ShipmentRecord, ShipmentStatus } from "@/types/auth";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";

const ALLOWED_NEXT: Partial<Record<ShipmentStatus, ShipmentStatus[]>> = {
  PICKED_UP: ["AT_ORIGIN_WAREHOUSE", "IN_TRANSIT"],
  AT_ORIGIN_WAREHOUSE: ["IN_TRANSIT"],
  IN_TRANSIT: ["AT_DESTINATION_WAREHOUSE", "OUT_FOR_DELIVERY"],
  AT_DESTINATION_WAREHOUSE: ["OUT_FOR_DELIVERY"],
};

const ACTIVE_TRANSIT: ShipmentStatus[] = [
  "PICKED_UP",
  "AT_ORIGIN_WAREHOUSE",
  "IN_TRANSIT",
  "AT_DESTINATION_WAREHOUSE",
  "OUT_FOR_DELIVERY",
];

const TERMINAL: ShipmentStatus[] = ["DELIVERED", "CANCELLED", "RETURNED"];

export function TrackingEventForm({
  shipment,
  onUpdated,
}: {
  shipment: ShipmentRecord;
  onUpdated: (updated: ShipmentRecord) => void;
}) {
  const nextOptions = useMemo(() => ALLOWED_NEXT[shipment.status] ?? [], [shipment.status]);
  const isActiveTransit = ACTIVE_TRANSIT.includes(shipment.status);
  const isTerminal = TERMINAL.includes(shipment.status);

  const [mode, setMode] = useState<"STATUS" | "EVENT" | "ETA">(
    nextOptions.length > 0 ? "STATUS" : isActiveTransit ? "EVENT" : "ETA"
  );
  const [targetStatus, setTargetStatus] = useState<string>(nextOptions[0] ?? "");

  useEffect(() => {
    const opts = ALLOWED_NEXT[shipment.status] ?? [];
    setTargetStatus(opts[0] ?? "");
    setMode(opts.length > 0 ? "STATUS" : ACTIVE_TRANSIT.includes(shipment.status) ? "EVENT" : "ETA");
  }, [shipment.status]);
  const [location, setLocation] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [description, setDescription] = useState("");
  const [etaInput, setEtaInput] = useState("");
  const [delayReason, setDelayReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (isTerminal || (!isActiveTransit && shipment.status === "CREATED")) {
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      if (mode === "STATUS") {
        const res = await apiFetch<{ shipment: ShipmentRecord }>(
          `/shipments/${shipment.id}/tracking-status`,
          {
            method: "PATCH",
            body: JSON.stringify({
              status: targetStatus || nextOptions[0],
              location,
              city: city || undefined,
              state: stateName || undefined,
              remarks: description || undefined,
              delayReason: delayReason || undefined,
            }),
          }
        );
        setSuccess(`Shipment transitioned to ${(targetStatus || nextOptions[0]).replace(/_/g, " ")}.`);
        onUpdated(res.data.shipment);
      } else if (mode === "EVENT") {
        const res = await apiFetch<{ shipment: ShipmentRecord }>(
          `/shipments/${shipment.id}/tracking-events`,
          {
            method: "POST",
            body: JSON.stringify({
              eventType: delayReason ? "DELAY_REPORTED" : "CHECKPOINT",
              location,
              city: city || undefined,
              state: stateName || undefined,
              description,
              isDelayed: Boolean(delayReason),
            }),
          }
        );
        setSuccess("Transit checkpoint recorded.");
        onUpdated(res.data.shipment);
      } else {
        const res = await apiFetch<{ shipment: ShipmentRecord }>(
          `/shipments/${shipment.id}/estimated-delivery`,
          {
            method: "PATCH",
            body: JSON.stringify({
              estimatedDeliveryAt: new Date(etaInput).toISOString(),
              location: location || undefined,
              delayReason: delayReason || undefined,
              markDelayed: Boolean(delayReason),
            }),
          }
        );
        setSuccess("Estimated delivery updated.");
        onUpdated(res.data.shipment);
      }
      setDescription("");
      setDelayReason("");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Tracking update failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Transit Updates & ETA Controls"
        description="Advance permitted dispatch checkpoints, log hub events, or update delivery ETA"
      />
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {nextOptions.length > 0 && (
            <Button
              size="sm"
              variant={mode === "STATUS" ? "primary" : "outline"}
              onClick={() => setMode("STATUS")}
            >
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
              Advance Status
            </Button>
          )}
          {isActiveTransit && (
            <Button
              size="sm"
              variant={mode === "EVENT" ? "primary" : "outline"}
              onClick={() => setMode("EVENT")}
            >
              Add Checkpoint
            </Button>
          )}
          <Button
            size="sm"
            variant={mode === "ETA" ? "primary" : "outline"}
            onClick={() => setMode("ETA")}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            Update Delivery ETA
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "STATUS" && (
            <Select
              label="Next Permitted Status"
              value={targetStatus || nextOptions[0] || ""}
              onChange={(e) => setTargetStatus(e.target.value)}
              required
            >
              {nextOptions.map((st) => (
                <option key={st} value={st}>
                  {st.replace(/_/g, " ")}
                </option>
              ))}
            </Select>
          )}

          {mode === "ETA" && (
            <Input
              label="Updated Estimated Delivery (IST)"
              type="datetime-local"
              value={etaInput}
              onChange={(e) => setEtaInput(e.target.value)}
              required
            />
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Hub / Corridor Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g., Tumakuru Dryland Hub"
              required={mode !== "ETA"}
            />
            <Input
              label="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Optional city"
            />
            <Input
              label="State"
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="Optional state"
            />
          </div>

          {mode !== "ETA" && (
            <Input
              label={mode === "EVENT" ? "Checkpoint Description" : "Remarks"}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Seal intact, dispatched via NH-48 corridor"
              required={mode === "EVENT"}
            />
          )}

          <Input
            label="Delay Reason (Leave blank unless delayed)"
            value={delayReason}
            onChange={(e) => setDelayReason(e.target.value)}
            placeholder="Optional delay reason"
          />

          {error && <p className="text-xs font-medium text-red-700">{error}</p>}
          {success && <p className="text-xs font-medium text-millet-green">{success}</p>}

          <Button type="submit" size="sm" disabled={submitting}>
            {submitting ? "Saving..." : "Submit Update"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
