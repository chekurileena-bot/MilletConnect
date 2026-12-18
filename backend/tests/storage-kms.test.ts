import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MalwareScanStatus } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.BANK_ACCOUNT_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

describe("Phase 8 M4 Private Object Storage, KMS Encryption, Malware Fail-Closed & Safe Migration", () => {
  const tempDirs: string[] = [];

  afterAll(async () => {
    for (const d of tempDirs) {
      await fs.rm(d, { recursive: true, force: true });
    }
  });

  it("reads/writes/deletes encrypted buffers via LocalStorageProvider and handles missing files cleanly", async () => {
    const { LocalStorageProvider } = await import("../src/modules/storage/storage.provider");
    const { encryptBufferAtRest, decryptBufferAtRest, computeSha256 } = await import(
      "../src/utils/fileSecurity"
    );

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mc-storage-"));
    tempDirs.push(dir);

    const local = new LocalStorageProvider(path.join(dir, "kyc"), path.join(dir, "crops"));
    const plaintext = Buffer.from("%PDF-1.4\nSynthetic Farmer KYC Certificate", "utf8");
    const checksum = computeSha256(plaintext);
    const enc = encryptBufferAtRest(plaintext);
    const key = `${crypto.randomUUID()}.enc`;

    await local.putObject({
      namespace: "private-kyc",
      objectKey: key,
      body: enc.ciphertext,
      contentType: "application/pdf",
      sha256Hex: checksum,
    });

    const loadedCipher = await local.getObject("private-kyc", key);
    const decrypted = decryptBufferAtRest(loadedCipher, enc.ivHex, enc.authTagHex);
    expect(computeSha256(decrypted)).toBe(checksum);

    // Wrong key MUST fail authenticated AES-256-GCM tag verification
    const wrongKeyHex = crypto.randomBytes(32).toString("hex");
    expect(() => decryptBufferAtRest(loadedCipher, enc.ivHex, enc.authTagHex, wrongKeyHex)).toThrow();

    await local.deleteObject("private-kyc", key);
    await expect(local.getObject("private-kyc", key)).rejects.toMatchObject({
      statusCode: 404,
      code: "STORED_OBJECT_NOT_FOUND",
    });
  });

  it("signs S3 SigV4 private KMS requests, rejects insecure HTTP in prod, and surfaces outage 503/404", async () => {
    const { S3ObjectStorageProvider } = await import("../src/modules/storage/storage.provider");

    expect(
      () =>
        new S3ObjectStorageProvider({
          bucket: "mc-private",
          region: "ap-south-1",
          endpoint: "http://insecure.example.com",
          accessKeyId: "AKIA_TEST",
          secretAccessKey: "SECRET_TEST",
          appEnv: "production",
        })
    ).toThrow(/https:\/\//i);

    const backingStore = new Map<string, Buffer>();
    let capturedHeaders: Record<string, string> = {};
    let forceOutage = false;

    const mockFetch: typeof fetch = async (input, init) => {
      if (forceOutage) throw new Error("Simulated S3 network timeout");
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";
      const hdrs = (init?.headers ?? {}) as Record<string, string>;

      if (method === "PUT") {
        capturedHeaders = hdrs;
        backingStore.set(url, Buffer.from(init?.body as Uint8Array));
        return new Response(null, { status: 200, headers: { etag: '"mock-etag"' } });
      }
      if (method === "HEAD") {
        const hit = backingStore.get(url);
        if (!hit) return new Response(null, { status: 404 });
        return new Response(null, {
          status: 200,
          headers: { "content-length": String(hit.length), etag: '"mock-etag"' },
        });
      }
      if (method === "GET") {
        const hit = backingStore.get(url);
        if (!hit) return new Response(null, { status: 404 });
        return new Response(new Uint8Array(hit), { status: 200 });
      }
      if (method === "DELETE") {
        backingStore.delete(url);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 405 });
    };

    const s3 = new S3ObjectStorageProvider({
      bucket: "mc-staging-private",
      region: "ap-south-1",
      kmsKeyId: "arn:aws:kms:ap-south-1:111122223333:key/test-key",
      accessKeyId: "AKIA_MOCK_KEY",
      secretAccessKey: "SECRET_MOCK_KEY",
      appEnv: "staging",
      fetchImpl: mockFetch,
    });

    const sampleKey = `${crypto.randomUUID()}.enc`;
    const sampleBuf = Buffer.from("encrypted-payload-bytes");
    await s3.putObject({
      namespace: "private-kyc",
      objectKey: sampleKey,
      body: sampleBuf,
      contentType: "application/octet-stream",
    });

    expect(capturedHeaders["x-amz-acl"]).toBe("private");
    expect(capturedHeaders["x-amz-server-side-encryption"]).toBe("aws:kms");
    expect(capturedHeaders["Authorization"]).toContain("AWS4-HMAC-SHA256");

    const downloaded = await s3.getObject("private-kyc", sampleKey);
    expect(downloaded.equals(sampleBuf)).toBe(true);

    // Missing object returns clean 404
    await expect(s3.getObject("private-kyc", `${crypto.randomUUID()}.enc`)).rejects.toMatchObject({
      statusCode: 404,
      code: "STORED_OBJECT_NOT_FOUND",
    });

    // Storage outage surfaces 503 cleanly
    forceOutage = true;
    await expect(s3.getObject("private-kyc", sampleKey)).rejects.toMatchObject({
      statusCode: 503,
      code: "STORAGE_PROVIDER_UNAVAILABLE",
    });
  });

  it("performs idempotent non-destructive storage migration with retry recovery and preserves original files", async () => {
    const { LocalStorageProvider, S3ObjectStorageProvider } = await import(
      "../src/modules/storage/storage.provider"
    );
    const { migrateObjectsNonDestructively } = await import(
      "../src/modules/storage/storage-migration.service"
    );

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mc-mig-"));
    tempDirs.push(dir);

    const source = new LocalStorageProvider(path.join(dir, "kyc"), path.join(dir, "crops"));
    const key1 = `${crypto.randomUUID()}.enc`;
    const key2 = `${crypto.randomUUID()}.enc`;
    const missingKey = `${crypto.randomUUID()}.enc`;

    await source.putObject({
      namespace: "private-kyc",
      objectKey: key1,
      body: Buffer.from("synthetic-doc-1"),
      contentType: "application/octet-stream",
    });
    await source.putObject({
      namespace: "private-kyc",
      objectKey: key2,
      body: Buffer.from("synthetic-doc-2"),
      contentType: "application/octet-stream",
    });

    const destMap = new Map<string, Buffer>();
    let key2FailOnce = true;

    const destination = new S3ObjectStorageProvider({
      bucket: "mc-mig-bucket",
      region: "ap-south-1",
      accessKeyId: "AKIA_MOCK",
      secretAccessKey: "SECRET_MOCK",
      appEnv: "staging",
      fetchImpl: async (input, init) => {
        const url = input.toString();
        const method = init?.method ?? "GET";
        if (method === "HEAD") {
          const buf = destMap.get(url);
          return buf
            ? new Response(null, { status: 200, headers: { "content-length": String(buf.length) } })
            : new Response(null, { status: 404 });
        }
        if (method === "PUT") {
          if (url.includes(key2) && key2FailOnce) {
            key2FailOnce = false;
            return new Response(null, { status: 503 });
          }
          destMap.set(url, Buffer.from(init?.body as Uint8Array));
          return new Response(null, { status: 200 });
        }
        return new Response(null, { status: 404 });
      },
    });

    const manifest = [
      { namespace: "private-kyc" as const, objectKey: key1, contentType: "application/octet-stream" },
      { namespace: "private-kyc" as const, objectKey: key2, contentType: "application/octet-stream" },
      {
        namespace: "private-kyc" as const,
        objectKey: missingKey,
        contentType: "application/octet-stream",
      },
    ];

    const firstRun = await migrateObjectsNonDestructively({
      source,
      destination,
      manifest,
      maxRetries: 3,
    });
    expect(firstRun.migrated).toBe(2);
    expect(firstRun.missingSource).toBe(1);
    expect(firstRun.failed).toBe(0);
    expect(firstRun.sourceFilesDeleted).toBe(0);
    expect(firstRun.items.find((i) => i.objectKey === key2)?.attempts).toBe(2);

    // Re-running migration skips duplicates cleanly
    const secondRun = await migrateObjectsNonDestructively({ source, destination, manifest });
    expect(secondRun.skippedExisting).toBe(2);
    expect(secondRun.migrated).toBe(0);

    // Original source files remain intact on local disk!
    expect((await source.getObject("private-kyc", key1)).toString()).toBe("synthetic-doc-1");
    expect((await source.getObject("private-kyc", key2)).toString()).toBe("synthetic-doc-2");
  });

  it("fails closed on missing or unreachable malware daemon in staging and production", async () => {
    const { scanDocumentBuffer } = await import("../src/utils/malwareScanner");
    const cleanPdf = Buffer.from("%PDF-1.4\nNormal certification report", "utf8");

    const localResult = await scanDocumentBuffer(cleanPdf, { appEnv: "local", clamHost: "" });
    expect(localResult.status).toBe(MalwareScanStatus.CLEAN);

    const stagingNoClam = await scanDocumentBuffer(cleanPdf, {
      appEnv: "staging",
      clamHost: "",
    });
    expect(stagingNoClam.status).toBe(MalwareScanStatus.FAILED);

    const prodUnreachableClam = await scanDocumentBuffer(cleanPdf, {
      appEnv: "production",
      clamHost: "127.0.0.1",
      clamPort: 19999,
    });
    expect(prodUnreachableClam.status).toBe(MalwareScanStatus.FAILED);
  });

  it("falls back cleanly to regional AWS S3 URL when endpoint is empty string", async () => {
    const { S3ObjectStorageProvider } = await import("../src/modules/storage/storage.provider");
    let seenUrl = "";
    const provider = new S3ObjectStorageProvider({
      bucket: "mc-test-bucket",
      region: "ap-south-1",
      endpoint: "",
      accessKeyId: "AKIA_TEST",
      secretAccessKey: "SECRET_TEST",
      appEnv: "staging",
      fetchImpl: async (input) => {
        seenUrl = typeof input === "string" ? input : input.toString();
        return new Response(null, { status: 404 });
      },
    });
    await expect(provider.headObject("private-kyc", "probe.enc")).resolves.toBeNull();
    expect(seenUrl).toContain("https://mc-test-bucket.s3.ap-south-1.amazonaws.com/");
  });
});
