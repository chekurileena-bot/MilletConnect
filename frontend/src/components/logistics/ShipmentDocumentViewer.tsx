"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Lock,
  X,
} from "lucide-react";
import { apiDownloadBlob, ApiClientError } from "@/lib/api";
import { formatISTDate } from "@/lib/formatters";
import type { DeliveryProofItem, ShipmentDocumentItem } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/StateViews";

export function ShipmentDocumentViewer({
  shipmentId,
  documents = [],
  deliveryProofs = [],
}: {
  shipmentId: string;
  documents: ShipmentDocumentItem[];
  deliveryProofs: DeliveryProofItem[];
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    url: string;
    mimeType: string;
    fileName: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (preview?.url) {
        URL.revokeObjectURL(preview.url);
      }
    };
  }, [preview]);

  function closePreview() {
    if (preview?.url) {
      URL.revokeObjectURL(preview.url);
    }
    setPreview(null);
  }

  async function handleFetchDocument(doc: ShipmentDocumentItem, mode: "preview" | "download") {
    setError(null);
    setBusyId(doc.id);
    try {
      const { blob, filename } = await apiDownloadBlob(
        `/shipments/${shipmentId}/documents/${doc.id}`
      );
      if (mode === "preview") {
        if (preview?.url) URL.revokeObjectURL(preview.url);
        const url = URL.createObjectURL(blob);
        setPreview({ url, mimeType: doc.mimeType, fileName: filename || doc.originalFileName });
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename || doc.originalFileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setError(
          err.status === 401
            ? "Session expired. Please sign in again to access encrypted documents."
            : "Access denied: you are not authorized to view this document."
        );
      } else {
        setError(
          err instanceof ApiClientError ? err.message : "Failed to fetch shipment document."
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Verified Proofs & Encrypted Documents"
        description="Private AES-256-GCM encrypted records served only to authorized shipment participants"
      />
      <CardContent className="space-y-4">
        {deliveryProofs.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {deliveryProofs.map((proof) => (
              <div
                key={proof.id}
                className="rounded-lg border border-millet-green/30 bg-millet-sage-soft/40 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-millet-green">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {proof.proofStage === "PICKUP" ? "Pickup Proof Recorded" : "Delivery Confirmed (POD)"}
                  </span>
                  <span className="text-[11px] text-millet-muted">
                    {formatISTDate(proof.confirmedAt)} IST
                  </span>
                </div>
                {proof.receiverName && (
                  <p className="mt-1 text-millet-ink">
                    Receiver: <strong>{proof.receiverName}</strong>
                    {proof.receiverRoleOrRelation ? ` (${proof.receiverRoleOrRelation})` : ""}
                  </p>
                )}
                {proof.deliveredQuantityKg && (
                  <p className="mt-0.5 text-millet-ink">
                    Verified Quantity:{" "}
                    <strong>{Number(proof.deliveredQuantityKg).toLocaleString("en-IN")} kg</strong>
                  </p>
                )}
                {proof.conditionNotes && (
                  <p className="mt-0.5 text-millet-muted">Notes: {proof.conditionNotes}</p>
                )}
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {documents.length === 0 ? (
          <EmptyState
            icon={<Lock className="h-5 w-5" aria-hidden="true" />}
            title="No permitted documents available yet"
            description="Pickup proof, delivery POD, and exception evidence appear here after submission."
          />
        ) : (
          <div className="divide-y divide-millet-border rounded-lg border border-millet-border">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-millet-green" aria-hidden="true" />
                    <span className="truncate font-semibold text-millet-ink">
                      {doc.originalFileName}
                    </span>
                    <Badge tone="cream">{doc.documentType.replace(/_/g, " ")}</Badge>
                    <Badge tone={doc.scanStatus === "CLEAN" ? "green" : "amber"}>
                      {doc.scanStatus}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-millet-muted">
                    {doc.mimeType} • {(doc.fileSizeBytes / 1024).toFixed(1)} KB • Uploaded{" "}
                    {formatISTDate(doc.uploadedAt)} IST
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === doc.id}
                    onClick={() => handleFetchDocument(doc, "preview")}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    {busyId === doc.id ? "Decrypting..." : "Preview"}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === doc.id}
                    onClick={() => handleFetchDocument(doc, "download")}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {preview && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview ${preview.fileName}`}
          >
            <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-millet-border bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-millet-border px-4 py-3">
                <span className="truncate text-sm font-bold text-millet-ink">
                  {preview.fileName}
                </span>
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Close document preview"
                  className="rounded-lg p-1.5 text-millet-muted hover:bg-millet-cream hover:text-millet-ink"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-auto bg-millet-cream/40 p-4">
                {preview.mimeType === "application/pdf" ? (
                  <iframe
                    src={preview.url}
                    title={preview.fileName}
                    className="h-[70vh] w-full rounded border border-millet-border bg-white"
                  />
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={preview.url}
                    alt={preview.fileName}
                    className="mx-auto max-h-[70vh] rounded border border-millet-border object-contain"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
