import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { OrderStatus, WeightUnit } from "@prisma/client";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://test_user:test_pass@localhost:5432/milletconnect_test";
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
process.env.KYC_ENCRYPTION_KEY = crypto.randomBytes(32).toString("hex");
process.env.FRONTEND_URL = "http://localhost:3000";

describe("Phase 5 Negotiation, Paise Math, Order Transitions & PDF Generation", () => {
  let computePaiseAndTotals: typeof import("../src/modules/negotiations/negotiations.service").computePaiseAndTotals;
  let ALLOWED_ORDER_TRANSITIONS: typeof import("../src/modules/orders/orders.service").ALLOWED_ORDER_TRANSITIONS;
  let createQuotationRequestSchema: typeof import("../src/modules/negotiations/negotiations.schema").createQuotationRequestSchema;
  let generateQuotationPdfBuffer: typeof import("../src/utils/quotationPdf").generateQuotationPdfBuffer;

  beforeAll(async () => {
    const negMod = await import("../src/modules/negotiations/negotiations.service");
    const ordMod = await import("../src/modules/orders/orders.service");
    const schMod = await import("../src/modules/negotiations/negotiations.schema");
    const pdfMod = await import("../src/utils/quotationPdf");
    computePaiseAndTotals = negMod.computePaiseAndTotals;
    ALLOWED_ORDER_TRANSITIONS = ordMod.ALLOWED_ORDER_TRANSITIONS;
    createQuotationRequestSchema = schMod.createQuotationRequestSchema;
    generateQuotationPdfBuffer = pdfMod.generateQuotationPdfBuffer;
  });

  it("computes INR totals in integer paise without floating-point drift", () => {
    const res = computePaiseAndTotals(12.5, 4525.5);
    expect(res.totalAmountPaise).toBe(5656875n);
    expect(res.totalAmountInr).toBe(56568.75);
  });

  it("validates quotation requests and enforces strict order status transitions", () => {
    const valid = createQuotationRequestSchema.safeParse({
      cropListingId: "11111111-1111-4111-8111-111111111111",
      batchId: "22222222-2222-4222-8222-222222222222",
      requestedQuantity: 5,
      weightUnit: WeightUnit.QUINTAL,
      proposedPricePerUnitInr: 4400,
      deliveryCity: "Bengaluru",
      deliveryState: "Karnataka",
      deliveryPinCode: "560038",
      preferredDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString(),
    });
    expect(valid.success).toBe(true);

    expect(ALLOWED_ORDER_TRANSITIONS.PENDING_CONFIRMATION).toContain(OrderStatus.CONFIRMED);
    expect(ALLOWED_ORDER_TRANSITIONS.PENDING_CONFIRMATION).not.toContain(OrderStatus.DELIVERED);
    expect(ALLOWED_ORDER_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it("generates a valid PDF quotation document", async () => {
    const buf = await generateQuotationPdfBuffer({
      quotationNumber: "QT-2026-ABCDEF",
      status: "ACCEPTED",
      createdAt: new Date(),
      validUntil: new Date(Date.now() + 7 * 86400000),
      buyerName: "Satvik Harvest Foods Pvt Ltd",
      buyerLocation: "Bengaluru, Karnataka",
      buyerGstin: "29AABCS1234F1Z5",
      farmerName: "Deccan Dryland Millet FPO",
      farmerLocation: "Tumakuru, Karnataka",
      milletType: "RAGI",
      varietyName: "GPU-28",
      batchCode: "MC-RAGI-2026-112233",
      quantity: 5,
      weightUnit: "QUINTAL",
      quantityKg: 500,
      agreedPricePerUnitInr: 4500,
      agreedPricePerKgInr: 45,
      subtotalInr: 22500,
      taxInr: 0,
      totalAmountInr: 22500,
      deliveryTerms: "Delivery to Bengaluru, Karnataka (560038)",
    });
    expect(buf.slice(0, 5).toString("utf8")).toBe("%PDF-");
    expect(buf.length).toBeGreaterThan(500);
  });
});
