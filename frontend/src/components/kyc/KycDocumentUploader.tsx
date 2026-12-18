"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Download,
  FileText,
  Lock,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { apiDownloadBlob, apiFetch, ApiClientError } from "@/lib/api";
import { KYC_DOCUMENT_LABELS, ROLE_KYC_DOCUMENT_TYPES } from "@/lib/constants";
import { formatISTDate } from "@/lib/formatters";
import type { KycDocumentItem, KycDocumentType, UserRole } from "@/types/auth";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/StateViews";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png"];

export function KycDocumentUploader({
  role,
  documents,
  onDocumentsChange,
}: {
  role: Exclude<UserRole, "ADMIN">;
  documents: KycDocumentItem[];
  onDocumentsChange: () => Promise<void> | void;
}) {
  const allowedDocTypes = ROLE_KYC_DOCUMENT_TYPES[role];
  const [documentType, setDocumentType] = useState<KycDocumentType>(allowedDocTypes[0]);
  const [maskedIdentifier, setMaskedIdentifier] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    setSuccessMsg(null);
    const selected = e.target.files?.[0] ?? null;
    if (!selected) {
      setFile(null);
      return;
    }

    if (!ALLOWED_TYPES.includes(selected.type)) {
      setError("Only PDF, JPEG, and PNG documents are accepted.");
      e.target.value = "";
      setFile(null);
      return;
    }

    if (selected.size > MAX_BYTES) {
      setError("File size exceeds 5 MB limit.");
      e.target.value = "";
      setFile(null);
      return;
    }

    setFile(selected);
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!file) {
      setError("Please select a PDF, JPEG, or PNG document to upload.");
      return;
    }

    const formData = new FormData();
    formData.append("documentType", documentType);
    if (maskedIdentifier.trim()) {
      formData.append("maskedIdentifier", maskedIdentifier.trim());
    }
    formData.append("document", file);

    setUploading(true);
    try {
      await apiFetch<{ document: KycDocumentItem }>("/kyc/documents", {
        method: "POST",
        body: formData,
      });
      setFile(null);
      setMaskedIdentifier("");
      const inputEl = document.getElementById("kyc-file-input") as HTMLInputElement | null;
      if (inputEl) inputEl.value = "";
      setSuccessMsg("Document scanned, encrypted at rest (AES-256-GCM), and uploaded securely.");
      await onDocumentsChange();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to upload KYC document.");
    } finally {
      setUploading(false);
    }
  }

  async function handleDownload(doc: KycDocumentItem) {
    setError(null);
    setDownloadingId(doc.id);
    try {
      const { blob, filename } = await apiDownloadBlob(`/kyc/documents/${doc.id}/download`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to download document.");
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDelete(docId: string) {
    setError(null);
    setDeletingId(docId);
    try {
      await apiFetch<null>(`/kyc/documents/${docId}`, { method: "DELETE" });
      await onDocumentsChange();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to delete document.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Encrypted KYC Documents"
        description="PDF, JPEG, or PNG up to 5 MB. Files are malware-scanned and encrypted at rest."
        action={
          <Badge tone="green" icon={<Lock className="h-3 w-3" aria-hidden="true" />}>
            Private Storage
          </Badge>
        }
      />
      <CardContent className="space-y-6">
        <form onSubmit={handleUpload} className="space-y-4 rounded-xl border border-millet-border bg-millet-cream/50 p-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-millet-green/30 bg-millet-sage-soft p-3 text-xs font-medium text-millet-green"
            >
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Document Type"
              name="documentType"
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value as KycDocumentType)}
            >
              {allowedDocTypes.map((type) => (
                <option key={type} value={type}>
                  {KYC_DOCUMENT_LABELS[type]}
                </option>
              ))}
            </Select>

            <Input
              label="Masked Reference / Reg. No. (Optional)"
              name="maskedIdentifier"
              placeholder="e.g. XXXXX1234F or FPO-KA-2024"
              hint="Never enter a full 12-digit Aadhaar or unmasked PAN."
              value={maskedIdentifier}
              onChange={(e) => setMaskedIdentifier(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="kyc-file-input" className="block text-sm font-medium text-millet-ink">
              Select Document (PDF, JPEG, PNG • Max 5 MB)
            </label>
            <input
              id="kyc-file-input"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={handleFileChange}
              className="block w-full rounded-lg border border-millet-border bg-white px-3 py-2 text-xs text-millet-ink file:mr-3 file:rounded-md file:border-0 file:bg-millet-sage-soft file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-millet-green hover:file:bg-[#d7ebd9]"
            />
          </div>

          <Button type="submit" size="sm" isLoading={uploading}>
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload &amp; Encrypt Document
          </Button>
        </form>

        {documents.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" aria-hidden="true" />}
            title="No KYC documents uploaded yet"
            description="Upload at least one supporting document so administrators can verify your profile."
          />
        ) : (
          <div className="space-y-2.5">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-millet-border bg-white p-3.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-millet-ink">
                      {KYC_DOCUMENT_LABELS[doc.documentType]}
                    </span>
                    <Badge tone={doc.scanStatus === "CLEAN" ? "green" : "amber"}>
                      Scan: {doc.scanStatus}
                    </Badge>
                    <Badge tone={doc.status === "VERIFIED" ? "green" : doc.status === "REJECTED" ? "red" : "amber"}>
                      {doc.status}
                    </Badge>
                  </div>
                  <p className="truncate text-xs text-millet-muted">
                    {doc.originalFileName} • {(doc.fileSizeBytes / 1024).toFixed(1)} KB • Uploaded{" "}
                    {formatISTDate(doc.uploadedAt)}
                    {doc.maskedIdentifier ? ` • Ref: ${doc.maskedIdentifier}` : ""}
                  </p>
                  <p className="font-mono text-[11px] text-millet-muted">
                    SHA-256: {doc.sha256Checksum.slice(0, 16)}…
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={downloadingId === doc.id}
                    onClick={() => handleDownload(doc)}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </Button>
                  {doc.status !== "VERIFIED" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      isLoading={deletingId === doc.id}
                      onClick={() => handleDelete(doc.id)}
                      aria-label={`Delete ${doc.originalFileName}`}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
