import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../../config/env";
import { AppError } from "../../utils/appError";

export type StorageNamespace = "private-kyc" | "crop-images";

export interface PutObjectInput {
  namespace: StorageNamespace;
  objectKey: string;
  body: Buffer;
  contentType: string;
  sha256Hex?: string;
  metadata?: Record<string, string>;
}

export interface StoredObjectMeta {
  objectKey: string;
  contentLength: number;
  sha256Hex?: string;
  etag?: string;
}

export interface StorageProvider {
  readonly providerName: "LOCAL_DISK" | "S3_COMPATIBLE";
  putObject(input: PutObjectInput): Promise<StoredObjectMeta>;
  getObject(namespace: StorageNamespace, objectKey: string): Promise<Buffer>;
  headObject(namespace: StorageNamespace, objectKey: string): Promise<StoredObjectMeta | null>;
  deleteObject(namespace: StorageNamespace, objectKey: string): Promise<void>;
  getStatusSummary(): {
    provider: "LOCAL_DISK" | "S3_COMPATIBLE";
    configured: boolean;
    bucketOrRoot: string;
    serverSideEncryption: string;
    publicAccessBlocked: boolean;
  };
}

function validateSafeObjectKey(objectKey: string): string {
  const clean = path.basename(objectKey.trim());
  if (!clean || clean !== objectKey.trim() || !/^[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new AppError("Invalid object storage key format", 400, "INVALID_STORAGE_KEY");
  }
  return clean;
}

export class LocalStorageProvider implements StorageProvider {
  public readonly providerName = "LOCAL_DISK" as const;
  private readonly privateKycDir: string;
  private readonly cropImagesDir: string;

  constructor(privateKycDir?: string, cropImagesDir?: string) {
    this.privateKycDir = path.resolve(
      process.cwd(),
      privateKycDir ?? env.KYC_STORAGE_DIR
    );
    this.cropImagesDir = path.resolve(
      process.cwd(),
      cropImagesDir ?? path.join("storage", "crop-images")
    );
  }

  private resolveTargetPath(namespace: StorageNamespace, objectKey: string): string {
    const safeKey = validateSafeObjectKey(objectKey);
    const dir = namespace === "private-kyc" ? this.privateKycDir : this.cropImagesDir;
    return path.join(dir, safeKey);
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectMeta> {
    const target = this.resolveTargetPath(input.namespace, input.objectKey);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(
      target,
      input.body,
      input.namespace === "private-kyc" ? { mode: 0o600 } : undefined
    );
    const sha256Hex =
      input.sha256Hex ?? crypto.createHash("sha256").update(input.body).digest("hex");
    return {
      objectKey: input.objectKey,
      contentLength: input.body.length,
      sha256Hex,
      etag: `"${sha256Hex.slice(0, 32)}"`,
    };
  }

  async getObject(namespace: StorageNamespace, objectKey: string): Promise<Buffer> {
    const target = this.resolveTargetPath(namespace, objectKey);
    try {
      return await fs.readFile(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        throw new AppError(
          "Stored object could not be found in private storage",
          404,
          "STORED_OBJECT_NOT_FOUND"
        );
      }
      throw new AppError(
        "Failed to read file from local storage backend",
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }
  }

  async headObject(
    namespace: StorageNamespace,
    objectKey: string
  ): Promise<StoredObjectMeta | null> {
    const target = this.resolveTargetPath(namespace, objectKey);
    try {
      const stat = await fs.stat(target);
      const buf = await fs.readFile(target);
      const sha256Hex = crypto.createHash("sha256").update(buf).digest("hex");
      return {
        objectKey,
        contentLength: stat.size,
        sha256Hex,
        etag: `"${sha256Hex.slice(0, 32)}"`,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async deleteObject(namespace: StorageNamespace, objectKey: string): Promise<void> {
    const target = this.resolveTargetPath(namespace, objectKey);
    try {
      if (namespace === "private-kyc") {
        const stat = await fs.stat(target);
        if (stat.size > 0) {
          const randomFill = crypto.randomBytes(Math.min(stat.size, 65536));
          const handle = await fs.open(target, "r+");
          try {
            let offset = 0;
            while (offset < stat.size) {
              const chunk = Math.min(randomFill.length, stat.size - offset);
              await handle.write(randomFill, 0, chunk, offset);
              offset += chunk;
            }
            await handle.sync();
          } finally {
            await handle.close();
          }
        }
      }
      await fs.unlink(target);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw err;
      }
    }
  }

  getStatusSummary() {
    return {
      provider: "LOCAL_DISK" as const,
      configured: true,
      bucketOrRoot: this.privateKycDir,
      serverSideEncryption: "APPLICATION_AES_256_GCM",
      publicAccessBlocked: true,
    };
  }
}

export interface S3ObjectStorageConfig {
  bucket: string;
  region: string;
  endpoint?: string;
  prefix?: string;
  kmsKeyId?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
  appEnv?: string;
  fetchImpl?: typeof fetch;
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256HexBuffer(buf: Buffer | string): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function encodeS3Path(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/**
 * Private S3-compatible object storage adapter (AWS S3, Cloudflare R2, MinIO, GCS S3-interop).
 * Uses AWS Signature Version 4 cleanly without unpinned external SDK runtime dependencies,
 * enforces private ACLs, server-side KMS/AES256 encryption, and TLS in staging/production.
 */
export class S3ObjectStorageProvider implements StorageProvider {
  public readonly providerName = "S3_COMPATIBLE" as const;
  private readonly bucket: string;
  private readonly region: string;
  private readonly endpointUrl: URL;
  private readonly prefix: string;
  private readonly kmsKeyId: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly forcePathStyle: boolean;
  private readonly fetchImpl: typeof fetch;

  constructor(config?: Partial<S3ObjectStorageConfig>) {
    this.bucket = (config?.bucket ?? env.STORAGE_BUCKET ?? "").trim();
    this.region = (config?.region ?? env.STORAGE_REGION ?? "ap-south-1").trim();
    const rawEndpoint =
      config?.endpoint?.trim() ||
      env.STORAGE_ENDPOINT?.trim() ||
      `https://s3.${this.region}.amazonaws.com`;
    this.endpointUrl = new URL(rawEndpoint);
    this.prefix = (config?.prefix ?? env.STORAGE_PREFIX ?? "milletconnect").replace(/^\/+|\/+$/g, "");
    this.kmsKeyId = (config?.kmsKeyId ?? env.STORAGE_KMS_KEY_ID ?? "").trim();
    this.accessKeyId = (config?.accessKeyId ?? env.STORAGE_ACCESS_KEY_ID ?? "").trim();
    this.secretAccessKey = (config?.secretAccessKey ?? env.STORAGE_SECRET_ACCESS_KEY ?? "").trim();
    this.forcePathStyle = config?.forcePathStyle ?? env.STORAGE_FORCE_PATH_STYLE === "true";
    this.fetchImpl = config?.fetchImpl ?? fetch;

    const effectiveEnv = config?.appEnv ?? env.APP_ENV;
    if (
      (effectiveEnv === "staging" || effectiveEnv === "production") &&
      this.endpointUrl.protocol !== "https:"
    ) {
      throw new AppError(
        "Object storage endpoint must use TLS (https://) in staging and production",
        500,
        "INSECURE_STORAGE_ENDPOINT"
      );
    }

    if (!this.bucket || !this.accessKeyId || !this.secretAccessKey) {
      throw new AppError(
        "Object storage credentials (STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY) are required",
        503,
        "STORAGE_PROVIDER_NOT_CONFIGURED"
      );
    }
  }

  private buildObjectKey(namespace: StorageNamespace, objectKey: string): string {
    const safeKey = validateSafeObjectKey(objectKey);
    return this.prefix ? `${this.prefix}/${namespace}/${safeKey}` : `${namespace}/${safeKey}`;
  }

  private buildRequestTarget(fullKey: string): { url: string; host: string; canonicalUri: string } {
    const encodedKey = encodeS3Path(fullKey);
    if (this.forcePathStyle || this.endpointUrl.hostname === "localhost" || this.endpointUrl.hostname === "127.0.0.1") {
      const canonicalUri = `/${this.bucket}/${encodedKey}`;
      return {
        url: `${this.endpointUrl.origin}${canonicalUri}`,
        host: this.endpointUrl.host,
        canonicalUri,
      };
    }
    const virtualHost = `${this.bucket}.${this.endpointUrl.host}`;
    const canonicalUri = `/${encodedKey}`;
    return {
      url: `${this.endpointUrl.protocol}//${virtualHost}${canonicalUri}`,
      host: virtualHost,
      canonicalUri,
    };
  }

  private signAndBuildHeaders(
    method: "PUT" | "GET" | "HEAD" | "DELETE",
    host: string,
    canonicalUri: string,
    payloadHash: string,
    extraHeaders: Record<string, string> = {}
  ): Record<string, string> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);

    const baseHeaders: Record<string, string> = {
      host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    for (const [k, v] of Object.entries(extraHeaders)) {
      baseHeaders[k.toLowerCase()] = v;
    }

    const sortedKeys = Object.keys(baseHeaders).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${baseHeaders[k]}\n`).join("");
    const signedHeaders = sortedKeys.join(";");

    const canonicalRequest = [
      method,
      canonicalUri,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256HexBuffer(canonicalRequest),
    ].join("\n");

    const kDate = hmacSha256(`AWS4${this.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.region);
    const kService = hmacSha256(kRegion, "s3");
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = crypto
      .createHmac("sha256", kSigning)
      .update(stringToSign, "utf8")
      .digest("hex");

    return {
      ...extraHeaders,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectMeta> {
    const fullKey = this.buildObjectKey(input.namespace, input.objectKey);
    const target = this.buildRequestTarget(fullKey);
    const payloadHash = sha256HexBuffer(input.body);

    const sseHeaders: Record<string, string> = this.kmsKeyId
      ? {
          "x-amz-server-side-encryption": "aws:kms",
          "x-amz-server-side-encryption-aws-kms-key-id": this.kmsKeyId,
        }
      : {
          "x-amz-server-side-encryption": "AES256",
        };

    const headers = this.signAndBuildHeaders("PUT", target.host, target.canonicalUri, payloadHash, {
      "Content-Type": input.contentType,
      "x-amz-acl": "private",
      ...sseHeaders,
    });

    let res: Response;
    try {
      res = await this.fetchImpl(target.url, {
        method: "PUT",
        headers,
        body: new Uint8Array(input.body),
      });
    } catch {
      throw new AppError(
        "Private object storage is unreachable during upload",
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }

    if (!res.ok) {
      throw new AppError(
        `Private object storage upload failed (status ${res.status})`,
        res.status >= 500 ? 503 : 502,
        "STORAGE_UPLOAD_FAILED"
      );
    }

    return {
      objectKey: input.objectKey,
      contentLength: input.body.length,
      sha256Hex: input.sha256Hex ?? payloadHash,
      etag: res.headers.get("etag") ?? undefined,
    };
  }

  async getObject(namespace: StorageNamespace, objectKey: string): Promise<Buffer> {
    const fullKey = this.buildObjectKey(namespace, objectKey);
    const target = this.buildRequestTarget(fullKey);
    const payloadHash = sha256HexBuffer("");
    const headers = this.signAndBuildHeaders("GET", target.host, target.canonicalUri, payloadHash);

    let res: Response;
    try {
      res = await this.fetchImpl(target.url, { method: "GET", headers });
    } catch {
      throw new AppError(
        "Private object storage is unreachable during download",
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }

    if (res.status === 404) {
      throw new AppError(
        "Stored object could not be found in private object storage",
        404,
        "STORED_OBJECT_NOT_FOUND"
      );
    }
    if (!res.ok) {
      throw new AppError(
        `Private object storage read failed (status ${res.status})`,
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }

    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  }

  async headObject(
    namespace: StorageNamespace,
    objectKey: string
  ): Promise<StoredObjectMeta | null> {
    const fullKey = this.buildObjectKey(namespace, objectKey);
    const target = this.buildRequestTarget(fullKey);
    const payloadHash = sha256HexBuffer("");
    const headers = this.signAndBuildHeaders("HEAD", target.host, target.canonicalUri, payloadHash);

    let res: Response;
    try {
      res = await this.fetchImpl(target.url, { method: "HEAD", headers });
    } catch {
      throw new AppError(
        "Private object storage is unreachable during verification",
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }

    if (res.status === 404) return null;
    if (!res.ok) {
      throw new AppError(
        `Private object storage metadata check failed (status ${res.status})`,
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }

    return {
      objectKey,
      contentLength: Number(res.headers.get("content-length") ?? "0"),
      etag: res.headers.get("etag") ?? undefined,
    };
  }

  async deleteObject(namespace: StorageNamespace, objectKey: string): Promise<void> {
    const fullKey = this.buildObjectKey(namespace, objectKey);
    const target = this.buildRequestTarget(fullKey);
    const payloadHash = sha256HexBuffer("");
    const headers = this.signAndBuildHeaders("DELETE", target.host, target.canonicalUri, payloadHash);

    let res: Response;
    try {
      res = await this.fetchImpl(target.url, { method: "DELETE", headers });
    } catch {
      throw new AppError(
        "Private object storage is unreachable during deletion",
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }

    if (res.status !== 404 && !res.ok) {
      throw new AppError(
        `Private object storage deletion failed (status ${res.status})`,
        503,
        "STORAGE_PROVIDER_UNAVAILABLE"
      );
    }
  }

  getStatusSummary() {
    return {
      provider: "S3_COMPATIBLE" as const,
      configured: Boolean(this.bucket && this.accessKeyId && this.secretAccessKey),
      bucketOrRoot: `s3://${this.bucket}/${this.prefix}`,
      serverSideEncryption: this.kmsKeyId ? "AWS_KMS" : "AES256",
      publicAccessBlocked: true,
    };
  }
}

export function createStorageProviderFromEnv(): StorageProvider {
  if (env.STORAGE_PROVIDER === "s3") {
    return new S3ObjectStorageProvider();
  }
  return new LocalStorageProvider();
}

export const defaultStorageProvider: StorageProvider = createStorageProviderFromEnv();
