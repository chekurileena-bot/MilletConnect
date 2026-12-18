import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { KycDocumentType, MalwareScanStatus } from "@prisma/client";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

describe("Milestone 3: KYC File Signature, Encryption & Malware Scanning", () => {
  let detectAllowedFileSignature: typeof import("../src/utils/fileSecurity").detectAllowedFileSignature;
  let encryptBufferAtRest: typeof import("../src/utils/fileSecurity").encryptBufferAtRest;
  let decryptBufferAtRest: typeof import("../src/utils/fileSecurity").decryptBufferAtRest;
  let computeSha256: typeof import("../src/utils/fileSecurity").computeSha256;
  let scanDocumentBuffer: typeof import("../src/utils/malwareScanner").scanDocumentBuffer;
  let uploadKycDocumentSchema: typeof import("../src/modules/kyc/kyc.schema").uploadKycDocumentSchema;

  beforeAll(async () => {
    const fileSec = await import("../src/utils/fileSecurity");
    const scanner = await import("../src/utils/malwareScanner");
    const schema = await import("../src/modules/kyc/kyc.schema");
    detectAllowedFileSignature = fileSec.detectAllowedFileSignature;
    encryptBufferAtRest = fileSec.encryptBufferAtRest;
    decryptBufferAtRest = fileSec.decryptBufferAtRest;
    computeSha256 = fileSec.computeSha256;
    scanDocumentBuffer = scanner.scanDocumentBuffer;
    uploadKycDocumentSchema = schema.uploadKycDocumentSchema;
  });

  it("detects authentic PDF, JPEG, and PNG signatures and rejects spoofed files", () => {
    const pdfBuf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
    expect(detectAllowedFileSignature(pdfBuf, "application/pdf").mime).toBe("application/pdf");

    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(detectAllowedFileSignature(jpgBuf, "image/jpeg").mime).toBe("image/jpeg");

    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(detectAllowedFileSignature(pngBuf, "image/png").mime).toBe("image/png");

    // Spoofed extension/MIME: plain text pretending to be PDF
    const fakePdf = Buffer.from("<html><body>not a pdf</body></html>");
    expect(() => detectAllowedFileSignature(fakePdf, "application/pdf")).toThrow();

    // MIME mismatch: PNG bytes claiming to be PDF
    expect(() => detectAllowedFileSignature(pngBuf, "application/pdf")).toThrow();
  });

  it("encrypts and decrypts documents with AES-256-GCM and detects tampering", () => {
    const original = Buffer.from("%PDF-1.4\nSensitive FPO Registration Record\n");
    const originalHash = computeSha256(original);
    const { ciphertext, ivHex, authTagHex } = encryptBufferAtRest(original);

    expect(ciphertext.equals(original)).toBe(false);
    const decrypted = decryptBufferAtRest(ciphertext, ivHex, authTagHex);
    expect(computeSha256(decrypted)).toBe(originalHash);

    // Tamper 1 byte of ciphertext -> auth tag verification must fail
    const tampered = Buffer.from(ciphertext);
    tampered[0] = tampered[0] ^ 0xff;
    expect(() => decryptBufferAtRest(tampered, ivHex, authTagHex)).toThrow();
  });

  it("blocks EICAR test signatures, executables, and embedded script payloads", async () => {
    const cleanPdf = Buffer.from("%PDF-1.7\nClean verified document\n");
    expect((await scanDocumentBuffer(cleanPdf)).status).toBe(MalwareScanStatus.CLEAN);

    const eicar = Buffer.from(
      "%PDF-1.4\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
    );
    expect((await scanDocumentBuffer(eicar)).status).toBe(MalwareScanStatus.INFECTED);

    const peHeader = Buffer.from([0x4d, 0x5a, 0x90, 0x00]);
    expect((await scanDocumentBuffer(peHeader)).status).toBe(MalwareScanStatus.INFECTED);

    const scriptPayload = Buffer.from("%PDF-1.4\n<script>alert(1)</script>");
    expect((await scanDocumentBuffer(scriptPayload)).status).toBe(MalwareScanStatus.INFECTED);
  });

  it("rejects raw 12-digit Aadhaar or full PAN in KYC metadata", () => {
    const rawAadhaar = uploadKycDocumentSchema.safeParse({
      documentType: KycDocumentType.FARMER_DECLARATION,
      maskedIdentifier: "123456789012",
    });
    expect(rawAadhaar.success).toBe(false);

    const rawPan = uploadKycDocumentSchema.safeParse({
      documentType: KycDocumentType.PAN_CARD_MASKED,
      maskedIdentifier: "ABCDE1234F",
    });
    expect(rawPan.success).toBe(false);

    const masked = uploadKycDocumentSchema.safeParse({
      documentType: KycDocumentType.PAN_CARD_MASKED,
      maskedIdentifier: "XXXXX1234F",
    });
    expect(masked.success).toBe(true);
  });
});
