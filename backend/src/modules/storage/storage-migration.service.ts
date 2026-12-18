import crypto from "node:crypto";
import type { StorageNamespace, StorageProvider } from "./storage.provider";

export interface MigrationManifestItem {
  namespace: StorageNamespace;
  objectKey: string;
  contentType: string;
}

export interface MigrationItemResult {
  namespace: StorageNamespace;
  objectKey: string;
  status: "MIGRATED" | "SKIPPED_EXISTS" | "MISSING_SOURCE" | "FAILED";
  sourceBytes?: number;
  sha256Hex?: string;
  attempts: number;
  error?: string;
}

export interface StorageMigrationSummary {
  dryRun: boolean;
  totalScanned: number;
  migrated: number;
  skippedExisting: number;
  missingSource: number;
  failed: number;
  sourceFilesDeleted: 0;
  items: MigrationItemResult[];
}

/**
 * Safely migrates files from source storage (e.g., LocalStorageProvider) into private
 * cloud object storage (`S3ObjectStorageProvider`) without ever deleting original source files.
 * Idempotent: skips objects already present at destination with matching byte length.
 */
export async function migrateObjectsNonDestructively(options: {
  source: StorageProvider;
  destination: StorageProvider;
  manifest: MigrationManifestItem[];
  dryRun?: boolean;
  maxRetries?: number;
}): Promise<StorageMigrationSummary> {
  const dryRun = Boolean(options.dryRun);
  const maxRetries = Math.max(1, options.maxRetries ?? 3);

  const summary: StorageMigrationSummary = {
    dryRun,
    totalScanned: options.manifest.length,
    migrated: 0,
    skippedExisting: 0,
    missingSource: 0,
    failed: 0,
    sourceFilesDeleted: 0,
    items: [],
  };

  for (const item of options.manifest) {
    let sourceBuf: Buffer;
    try {
      sourceBuf = await options.source.getObject(item.namespace, item.objectKey);
    } catch {
      summary.missingSource += 1;
      summary.items.push({
        namespace: item.namespace,
        objectKey: item.objectKey,
        status: "MISSING_SOURCE",
        attempts: 0,
        error: "Source file not found in local storage",
      });
      continue;
    }

    const sha256Hex = crypto.createHash("sha256").update(sourceBuf).digest("hex");

    const existingDest = await options.destination.headObject(item.namespace, item.objectKey);
    if (existingDest && existingDest.contentLength === sourceBuf.length) {
      summary.skippedExisting += 1;
      summary.items.push({
        namespace: item.namespace,
        objectKey: item.objectKey,
        status: "SKIPPED_EXISTS",
        sourceBytes: sourceBuf.length,
        sha256Hex,
        attempts: 0,
      });
      continue;
    }

    if (dryRun) {
      summary.migrated += 1;
      summary.items.push({
        namespace: item.namespace,
        objectKey: item.objectKey,
        status: "MIGRATED",
        sourceBytes: sourceBuf.length,
        sha256Hex,
        attempts: 0,
      });
      continue;
    }

    let attempts = 0;
    let lastError: string | undefined;
    let uploaded = false;

    while (attempts < maxRetries && !uploaded) {
      attempts += 1;
      try {
        await options.destination.putObject({
          namespace: item.namespace,
          objectKey: item.objectKey,
          body: sourceBuf,
          contentType: item.contentType,
          sha256Hex,
        });
        const verifyDest = await options.destination.headObject(item.namespace, item.objectKey);
        if (!verifyDest || verifyDest.contentLength !== sourceBuf.length) {
          throw new Error("Destination size verification mismatch after upload");
        }
        uploaded = true;
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Unknown upload error";
      }
    }

    if (uploaded) {
      summary.migrated += 1;
      summary.items.push({
        namespace: item.namespace,
        objectKey: item.objectKey,
        status: "MIGRATED",
        sourceBytes: sourceBuf.length,
        sha256Hex,
        attempts,
      });
    } else {
      summary.failed += 1;
      summary.items.push({
        namespace: item.namespace,
        objectKey: item.objectKey,
        status: "FAILED",
        sourceBytes: sourceBuf.length,
        sha256Hex,
        attempts,
        error: lastError,
      });
    }
  }

  return summary;
}
