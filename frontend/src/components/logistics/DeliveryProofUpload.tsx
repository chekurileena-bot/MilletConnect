"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RotateCcw, Upload } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import type { ShipmentRecord } from "@/types/auth";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_BYTES = 5 * 1024 * 1024;
const PICKUP_PROOF_STATUSES = [
  "PICKED_UP",
  "AT_ORIGIN_WAREHOUSE",
  "IN_TRANSIT",
  "AT_DESTINATION_WAREHOUSE",
  "OUT_FOR_DELIVERY",
];

export function DeliveryProofUpload({
  shipment,
  onUpdated,
}: {
  shipment: ShipmentRecord;
  onUpdated: (updated: ShipmentRecord) => void;
}) {
  const hasPickupProof = (shipment.deliveryProofs ?? []).some((p) => p.proofStage === "PICKUP");
  const hasDeliveryProof = (shipment.deliveryProofs ?? []).some((p) => p.proofStage === "DELIVERY");

  const canUploadPickupProof =
    !hasPickupProof && PICKUP_PROOF_STATUSES.includes(shipment.status);
  const isOutForDelivery = shipment.status === "OUT_FOR_DELIVERY" && !hasDeliveryProof;
  const isReturnInitiated = shipment.status === "RETURN_INITIATED";

  const [activeAction, setActiveAction] = useState<
    "PICKUP_PROOF" | "DELIVERY_POD" | "DELIVERY_FAIL" | "RETURN_CONFIRM"
  >(
    isOutForDelivery
      ? "DELIVERY_POD"
      : isReturnInitiated
        ? "RETURN_CONFIRM"
        : "PICKUP_PROOF"
  );

  useEffect(() => {
    if (isOutForDelivery) {
      setActiveAction("DELIVERY_POD");
    } else if (isReturnInitiated) {
      setActiveAction("RETURN_CONFIRM");
    } else {
      setActiveAction("PICKUP_PROOF");
    }
    setDeliveredQtyKg(String(Number(shipment.totalWeightKg)));
  }, [isOutForDelivery, isReturnInitiated, shipment.status, shipment.totalWeightKg]);

  const [file, setFile] = useState<File | null>(null);
  const [receiverName, setReceiverName] = useState("");
  const [receiverRelation, setReceiverRelation] = useState("");
  const [deliveredQtyKg, setDeliveredQtyKg] = useState(String(Number(shipment.totalWeightKg)));
  const [notes, setNotes] = useState("");
  const [failureReason, setFailureReason] = useState("");
  const [location, setLocation] = useState(
    `${shipment.destinationCity}, ${shipment.destinationState}`
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!canUploadPickupProof && !isOutForDelivery && !isReturnInitiated) {
    return null;
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const f = e.target.files?.[0] ?? null;
    if (!f) {
      setFile(null);
      return;
    }
    if (!ALLOWED_TYPES.includes(f.type)) {
      setError("Only PDF, JPEG, and PNG files are permitted.");
      e.target.value = "";
      return;
    }
    if (f.size > MAX_BYTES) {
      setError("File exceeds maximum 5 MB limit.");
      e.target.value = "";
      return;
    }
    setFile(f);
  }

  async function executeAction() {
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      if (activeAction === "PICKUP_PROOF") {
        if (!file) throw new Error("Select a PDF, JPEG, or PNG pickup proof file.");
        const fd = new FormData();
        fd.append("document", file);
        if (receiverName.trim()) fd.append("receiverName", receiverName.trim());
        if (notes.trim()) fd.append("conditionNotes", notes.trim());
        const res = await apiFetch<{ shipment: ShipmentRecord }>(
          `/shipments/${shipment.id}/proofs/pickup`,
          { method: "POST", body: fd }
        );
        setSuccess("Encrypted Proof of Pickup submitted.");
        onUpdated(res.data.shipment);
      } else if (activeAction === "DELIVERY_POD") {
        if (!file) throw new Error("Select a PDF, JPEG, or PNG Proof of Delivery document.");
        if (receiverName.trim().length < 2) throw new Error("Receiver name is required.");
        const fd = new FormData();
        fd.append("document", file);
        fd.append("receiverName", receiverName.trim());
        if (receiverRelation.trim()) fd.append("receiverRoleOrRelation", receiverRelation.trim());
        fd.append("deliveredQuantityKg", deliveredQtyKg);
        if (notes.trim()) fd.append("conditionNotes", notes.trim());
        const res = await apiFetch<{ shipment: ShipmentRecord }>(
          `/shipments/${shipment.id}/proofs/delivery`,
          { method: "POST", body: fd }
        );
        setSuccess("Proof of Delivery verified and shipment marked DELIVERED.");
        onUpdated(res.data.shipment);
      } else if (activeAction === "DELIVERY_FAIL") {
        if (failureReason.trim().length < 5) {
          throw new Error("Delivery failure reason (min 5 characters) is required.");
        }
        const res = await apiFetch<{ shipment: ShipmentRecord }>(
          `/shipments/${shipment.id}/delivery-failure`,
          {
            method: "PATCH",
            body: JSON.stringify({
              failureReason: failureReason.trim(),
              location: location.trim() || undefined,
              notes: notes.trim() || undefined,
            }),
          }
        );
        setSuccess("Delivery failure recorded and participants notified.");
        onUpdated(res.data.shipment);
      } else {
        const fd = new FormData();
        if (file) fd.append("document", file);
        if (location.trim()) fd.append("location", location.trim());
        if (notes.trim()) fd.append("conditionNotes", notes.trim());
        const res = await apiFetch<{ shipment: ShipmentRecord }>(
          `/shipments/${shipment.id}/return-confirm`,
          { method: "PATCH", body: fd }
        );
        setSuccess("Physical return completion recorded.");
        onUpdated(res.data.shipment);
      }
      setConfirmOpen(false);
      setFile(null);
      setNotes("");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Operation failed."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Proofs, Delivery Completion & Failures"
        description="Submit encrypted PDF/JPEG/PNG evidence (max 5 MB) or record delivery exception outcome"
      />
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {canUploadPickupProof && (
            <Button
              size="sm"
              variant={activeAction === "PICKUP_PROOF" ? "primary" : "outline"}
              onClick={() => {
                setActiveAction("PICKUP_PROOF");
                setConfirmOpen(false);
                setError(null);
              }}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Pickup Proof
            </Button>
          )}
          {isOutForDelivery && (
            <>
              <Button
                size="sm"
                variant={activeAction === "DELIVERY_POD" ? "primary" : "outline"}
                onClick={() => {
                  setActiveAction("DELIVERY_POD");
                  setConfirmOpen(false);
                  setError(null);
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Confirm Delivery (POD)
              </Button>
              <Button
                size="sm"
                variant={activeAction === "DELIVERY_FAIL" ? "danger" : "outline"}
                onClick={() => {
                  setActiveAction("DELIVERY_FAIL");
                  setConfirmOpen(false);
                  setError(null);
                }}
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Report Delivery Failure
              </Button>
            </>
          )}
          {isReturnInitiated && (
            <Button
              size="sm"
              variant={activeAction === "RETURN_CONFIRM" ? "primary" : "outline"}
              onClick={() => {
                setActiveAction("RETURN_CONFIRM");
                setConfirmOpen(false);
                setError(null);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Confirm Physical Return
            </Button>
          )}
        </div>

        {activeAction !== "DELIVERY_FAIL" && (
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-millet-ink">
              {activeAction === "RETURN_CONFIRM"
                ? "Return Receipt (Optional PDF/JPEG/PNG, max 5 MB)"
                : "Evidence File (PDF/JPEG/PNG, max 5 MB)"}
            </label>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={handleFileSelect}
              className="block w-full text-xs text-millet-muted file:mr-3 file:rounded-lg file:border-0 file:bg-millet-sage-soft file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-millet-green"
            />
          </div>
        )}

        {(activeAction === "PICKUP_PROOF" || activeAction === "DELIVERY_POD") && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label={activeAction === "DELIVERY_POD" ? "Receiver Name (Required)" : "Handover Contact"}
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              placeholder="e.g., Meera Nair"
            />
            {activeAction === "DELIVERY_POD" && (
              <>
                <Input
                  label="Receiver Role / Designation"
                  value={receiverRelation}
                  onChange={(e) => setReceiverRelation(e.target.value)}
                  placeholder="e.g., Warehouse Manager"
                />
                <Input
                  label="Delivered Quantity (kg)"
                  type="number"
                  step="0.001"
                  value={deliveredQtyKg}
                  onChange={(e) => setDeliveredQtyKg(e.target.value)}
                />
              </>
            )}
            <Input
              label="Condition Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Seal numbers & moisture integrity notes"
            />
          </div>
        )}

        {activeAction === "DELIVERY_FAIL" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Failure Reason (Required)"
              value={failureReason}
              onChange={(e) => setFailureReason(e.target.value)}
              placeholder="e.g., Consignee warehouse closed / refused lot"
            />
            <Input
              label="Attempt Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
            <Input
              label="Additional Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        )}

        {activeAction === "RETURN_CONFIRM" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Return Arrival Location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
            <Input
              label="Cargo Inspection Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        )}

        {error && <p className="text-xs font-medium text-red-700">{error}</p>}
        {success && <p className="text-xs font-medium text-millet-green">{success}</p>}

        {!confirmOpen ? (
          <Button
            size="sm"
            variant={activeAction === "DELIVERY_FAIL" ? "danger" : "primary"}
            onClick={() => setConfirmOpen(true)}
          >
            {activeAction === "PICKUP_PROOF"
              ? "Submit Pickup Proof"
              : activeAction === "DELIVERY_POD"
                ? "Complete Delivery with POD"
                : activeAction === "DELIVERY_FAIL"
                  ? "Record Delivery Failure"
                  : "Confirm Return Arrival"}
          </Button>
        ) : (
          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
            <p className="font-semibold text-amber-900">
              {activeAction === "DELIVERY_POD"
                ? "Confirm final delivery? This marks the shipment DELIVERED with immutable POD."
                : activeAction === "DELIVERY_FAIL"
                  ? "Record DELIVERY_FAILED? Buyer, farmer, and administrators will be notified."
                  : "Confirm encrypted submission?"}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={activeAction === "DELIVERY_FAIL" ? "danger" : "primary"}
                onClick={executeAction}
                disabled={submitting}
              >
                {submitting ? "Submitting..." : "Confirm Action"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
