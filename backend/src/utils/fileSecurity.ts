import crypto from "node:crypto";
import path from "node:path";
import { env } from "../config/env";
import { defaultStorageProvider } from "../modules/storage/storage.provider";
import { AppError } from "./appError";

export const MAX_KYC_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedMimeType = "application/pdf" | "image/jpeg" | "image/png";

const ALLOWED_SIGNATURES: { mime: AllowedMimeType; ext: string; check: (buf: Buffer) => boolean }[] = [
  {
    mime: "application/pdf",
    ext: ".pdf",
    // %PDF-
    check: (buf) =>
      buf.length >= 5 &&
      buf[0] === 0x25 &&
      buf[1] === 0x50 &&
      buf[2] === 0x44 &&
      buf[3] === 0x46 &&
      buf[4] === 0x2d,
  },
  {
    mime: "image/jpeg",
    ext: ".jpg",
    // FF D8 FF
    check: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  {
    mime: "image/png",
    ext: ".png",
    // 89 50 4E 47 0D 0A 1A 0A
    check: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
];

export function detectAllowedFileSignature(
  buffer: Buffer,
  declaredMime?: string
): { mime: AllowedMimeType; ext: string } {
  const matched = ALLOWED_SIGNATURES.find((sig) => sig.check(buffer));
  if (!matched) {
    throw new AppError(
      "Invalid file signature. Only authentic PDF, JPEG, and PNG documents are permitted.",
      400,
      "INVALID_FILE_SIGNATURE"
    );
  }

  // Normalize image/jpg -> image/jpeg if sent by older clients
  const normalizedDeclared = declaredMime === "image/jpg" ? "image/jpeg" : declaredMime;
  if (normalizedDeclared && normalizedDeclared !== matched.mime) {
    throw new AppError(
      "File MIME type does not match actual file signature.",
      400,
      "MIME_MISMATCH"
    );
  }

  return { mime: matched.mime, ext: matched.ext };
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function getEncryptionKey(): Buffer {
  return Buffer.from(env.KYC_ENCRYPTION_KEY, "hex");
}

export function encryptBufferAtRest(plaintext: Buffer): {
  ciphertext: Buffer;
  ivHex: string;
  authTagHex: string;
} {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext,
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
  };
}

export function decryptBufferAtRest(
  ciphertext: Buffer,
  ivHex: string,
  authTagHex: string,
  explicitKeyHex?: string
): Buffer {
  const keyBuf = explicitKeyHex ? Buffer.from(explicitKeyHex, "hex") : getEncryptionKey();
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuf, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function getPrivateStorageRoot(): string {
  return path.resolve(process.cwd(), env.KYC_STORAGE_DIR);
}

export function resolvePrivateStoragePath(storageKey: string): string {
  const root = getPrivateStorageRoot();
  const safeName = path.basename(storageKey);
  if (safeName !== storageKey || !/^[a-f0-9-]+\.enc$/i.test(safeName)) {
    throw new AppError("Invalid document storage key", 400, "INVALID_STORAGE_KEY");
  }
  return path.join(root, safeName);
}

function assertValidEncryptedKey(storageKey: string): string {
  const safeName = path.basename(storageKey);
  if (safeName !== storageKey || !/^[a-f0-9-]+\.enc$/i.test(safeName)) {
    throw new AppError("Invalid document storage key", 400, "INVALID_STORAGE_KEY");
  }
  return safeName;
}

export async function writeEncryptedFile(storageKey: string, ciphertext: Buffer): Promise<void> {
  const safeKey = assertValidEncryptedKey(storageKey);
  await defaultStorageProvider.putObject({
    namespace: "private-kyc",
    objectKey: safeKey,
    body: ciphertext,
    contentType: "application/octet-stream",
  });
}

export async function readEncryptedFile(storageKey: string): Promise<Buffer> {
  const safeKey = assertValidEncryptedKey(storageKey);
  return defaultStorageProvider.getObject("private-kyc", safeKey);
}

/**
 * Overwrites local files cleanly before unlink, or issues an authenticated DELETE
 * against private cloud object storage without leaking encrypted storage keys.
 */
export async function secureDeleteEncryptedFile(storageKey: string): Promise<void> {
  const safeKey = assertValidEncryptedKey(storageKey);
  await defaultStorageProvider.deleteObject("private-kyc", safeKey);
}

export function sanitizeDownloadFilename(originalName: string): string {
  return originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "kyc-document";
}
