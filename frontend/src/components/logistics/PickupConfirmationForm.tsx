"use client";

import React, { useState } from "react";
import { CalendarClock, CheckCircle2 } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import type { ShipmentRecord } from "@/types/auth";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

function defaultFutureDateTimeLocal(): string {
  const dt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function PickupConfirmationForm({
  shipment,
  onUpdated,
}: {
  shipment: ShipmentRecord;
  onUpdated: (updated: ShipmentRecord) => void;
}) {
  const [pickupTime, setPickupTime] = useState(defaultFutureDateTimeLocal);
  const [vehicleNumber, setVehicleNumber] = useState(shipment.vehicleNumber ?? "");
  const [driverName, setDriverName] = useState(shipment.driverName ?? "");
  const [driverPhone, setDriverPhone] = useState("");
  const [location, setLocation] = useState(`${shipment.originDistrict}, ${shipment.originState}`);
  const [ewayBillNumber, setEwayBillNumber] = useState(shipment.ewayBillNumber ?? "");
  const [remarks, setRemarks] = useState("");
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (shipment.status !== "PARTNER_ASSIGNED" && shipment.status !== "PICKUP_SCHEDULED") {
    return null;
  }

  async function handleScheduleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ shipment: ShipmentRecord }>(
        `/shipments/${shipment.id}/pickup-schedule`,
        {
          method: "PATCH",
          body: JSON.stringify({
            estimatedPickupAt: new Date(pickupTime).toISOString(),
            vehicleNumber: vehicleNumber.trim() || undefined,
            driverName: driverName.trim() || undefined,
            driverPhone: driverPhone.trim() || undefined,
            remarks: remarks.trim() || undefined,
          }),
        }
      );
      setSuccess("Pickup scheduled and farmer notified.");
      setRemarks("");
      onUpdated(res.data.shipment);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to schedule pickup.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmPickup() {
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ shipment: ShipmentRecord }>(
        `/shipments/${shipment.id}/pickup-confirm`,
        {
          method: "PATCH",
          body: JSON.stringify({
            location: location.trim() || undefined,
            vehicleNumber: vehicleNumber.trim() || undefined,
            ewayBillNumber: ewayBillNumber.trim() || undefined,
            remarks: remarks.trim() || undefined,
          }),
        }
      );
      setConfirmStep(false);
      setSuccess("Cargo pickup confirmed.");
      onUpdated(res.data.shipment);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to confirm pickup.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title={
          shipment.status === "PARTNER_ASSIGNED"
            ? "Schedule Farm-Gate Pickup"
            : "Confirm Physical Pickup"
        }
        description={
          shipment.status === "PARTNER_ASSIGNED"
            ? "Set future pickup window and vehicle dispatch details"
            : "Confirm cargo loading to transition shipment to PICKED UP"
        }
      />
      <CardContent>
        {shipment.status === "PARTNER_ASSIGNED" ? (
          <form onSubmit={handleScheduleSubmit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Estimated Pickup Date & Time (IST)"
                type="datetime-local"
                value={pickupTime}
                onChange={(e) => setPickupTime(e.target.value)}
                required
              />
              <Input
                label="Vehicle Number"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="e.g., KA06AB4321"
              />
              <Input
                label="Driver Name"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Optional driver name"
              />
              <Input
                label="Driver Phone (Masked on Save)"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
                placeholder="10-digit mobile"
              />
            </div>
            <Input
              label="Dispatch Remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional pickup bay or loading instructions"
            />
            {error && <p className="text-xs font-medium text-red-700">{error}</p>}
            {success && <p className="text-xs font-medium text-millet-green">{success}</p>}
            <Button type="submit" size="sm" disabled={submitting}>
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
              {submitting ? "Scheduling..." : "Schedule Pickup"}
            </Button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Pickup Location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
              <Input
                label="Vehicle Number"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
              />
              <Input
                label="E-Way Bill Number"
                value={ewayBillNumber}
                onChange={(e) => setEwayBillNumber(e.target.value)}
                placeholder="Optional EWB reference"
              />
              <Input
                label="Pickup Remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Sealed bags & weighbridge notes"
              />
            </div>
            {error && <p className="text-xs font-medium text-red-700">{error}</p>}
            {success && <p className="text-xs font-medium text-millet-green">{success}</p>}

            {!confirmStep ? (
              <Button size="sm" onClick={() => setConfirmStep(true)}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Confirm Cargo Pickup
              </Button>
            ) : (
              <div className="space-y-2 rounded-lg border border-millet-green/30 bg-millet-sage-soft/40 p-3 text-xs">
                <p className="font-semibold text-millet-ink">
                  Confirm cargo has been physically picked up from {location}? Server timestamp will
                  be locked in IST.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleConfirmPickup} disabled={submitting}>
                    {submitting ? "Confirming..." : "Yes, Confirm Pickup"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmStep(false)}
                    disabled={submitting}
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
  );
}
