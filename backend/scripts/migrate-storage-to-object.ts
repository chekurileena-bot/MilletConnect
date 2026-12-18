import { prisma } from "../src/config/prisma";
import { migrateObjectsNonDestructively, type MigrationManifestItem } from "../src/modules/storage/storage-migration.service";
import {
  LocalStorageProvider,
  S3ObjectStorageProvider,
} from "../src/modules/storage/storage.provider";

async function run() {
  const dryRun = process.argv.includes("--dry-run");
  const source = new LocalStorageProvider();
  const destination = new S3ObjectStorageProvider();

  const [kycDocs, qualityCerts, shipmentDocs, crops] = await Promise.all([
    prisma.kycDocument.findMany({ select: { storageKey: true } }),
    prisma.qualityCertification.findMany({
      where: { reportStorageKey: { not: null } },
      select: { reportStorageKey: true },
    }),
    prisma.shipmentDocument.findMany({ select: { storageKey: true } }),
    prisma.cropListing.findMany({ select: { imageUrls: true } }),
  ]);

  const manifest: MigrationManifestItem[] = [
    ...kycDocs.map((d) => ({
      namespace: "private-kyc" as const,
      objectKey: d.storageKey,
      contentType: "application/octet-stream",
    })),
    ...qualityCerts
      .filter((c) => Boolean(c.reportStorageKey))
      .map((c) => ({
        namespace: "private-kyc" as const,
        objectKey: c.reportStorageKey!,
        contentType: "application/octet-stream",
      })),
    ...shipmentDocs.map((s) => ({
      namespace: "private-kyc" as const,
      objectKey: s.storageKey,
      contentType: "application/octet-stream",
    })),
  ];

  for (const crop of crops) {
    for (const url of crop.imageUrls) {
      const m = url.match(/\/api\/v1\/crops\/images\/([a-f0-9-]+\.(jpg|png))$/i);
      if (m) {
        manifest.push({
          namespace: "crop-images",
          objectKey: m[1],
          contentType: m[2].toLowerCase() === "png" ? "image/png" : "image/jpeg",
        });
      }
    }
  }

  const summary = await migrateObjectsNonDestructively({
    source,
    destination,
    manifest,
    dryRun,
  });

  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

run()
  .catch((err) => {
    console.error("Storage migration aborted safely:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
