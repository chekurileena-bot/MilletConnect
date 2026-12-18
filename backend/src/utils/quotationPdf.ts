import PDFDocument from "pdfkit";
import { formatINR } from "./units";

export interface QuotationPdfData {
  quotationNumber: string;
  status: string;
  createdAt: Date;
  validUntil: Date;
  buyerName: string;
  buyerLocation: string;
  buyerGstin?: string | null;
  farmerName: string;
  farmerLocation: string;
  milletType: string;
  varietyName: string;
  batchCode: string;
  quantity: number;
  weightUnit: string;
  quantityKg: number;
  agreedPricePerUnitInr: number;
  agreedPricePerKgInr: number;
  subtotalInr: number;
  taxInr: number;
  totalAmountInr: number;
  deliveryTerms: string;
}

export async function generateQuotationPdfBuffer(data: QuotationPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // Header
    doc.fillColor("#2E6F40").fontSize(20).text("MilletConnect", { align: "left" });
    doc
      .fillColor("#526056")
      .fontSize(10)
      .text("Millets & Climate-Resilient Crop Value-Chain Platform • India (INR / IST)");
    doc.moveDown(0.5);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor("#D1D8CE").stroke();
    doc.moveDown(1);

    // Title & Metadata
    doc.fillColor("#1B261E").fontSize(15).text("OFFICIAL B2B QUOTATION", { align: "left" });
    doc.fontSize(10).fillColor("#526056");
    doc.text(`Quotation Number: ${data.quotationNumber}`);
    doc.text(`Status: ${data.status}`);
    doc.text(`Issued Date (IST): ${new Date(data.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`);
    doc.text(`Valid Until (IST): ${new Date(data.validUntil).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`);
    doc.moveDown(1);

    // Parties
    doc.fillColor("#2E6F40").fontSize(11).text("Supplier (Farmer / FPO)");
    doc.fillColor("#1B261E").fontSize(10).text(`${data.farmerName} (${data.farmerLocation})`);
    doc.moveDown(0.6);

    doc.fillColor("#2E6F40").fontSize(11).text("Buyer Organization");
    doc
      .fillColor("#1B261E")
      .fontSize(10)
      .text(`${data.buyerName} (${data.buyerLocation})${data.buyerGstin ? ` • GSTIN: ${data.buyerGstin}` : ""}`);
    doc.moveDown(1);

    // Commercial Details Table-like block
    doc.fillColor("#2E6F40").fontSize(11).text("Agreed Commercial Terms");
    doc.moveDown(0.3);
    doc.fillColor("#1B261E").fontSize(10);
    doc.text(`Millet Commodity: ${data.milletType} — ${data.varietyName}`);
    doc.text(`Batch Reference: ${data.batchCode}`);
    doc.text(`Agreed Quantity: ${data.quantity} ${data.weightUnit} (${data.quantityKg} kg)`);
    doc.text(`Agreed Unit Price: ${formatINR(data.agreedPricePerUnitInr)} / ${data.weightUnit} (${formatINR(data.agreedPricePerKgInr)} / kg)`);
    doc.text(`Delivery Terms: ${data.deliveryTerms}`);
    doc.moveDown(1);

    // Totals
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor("#D1D8CE").stroke();
    doc.moveDown(0.6);
    doc.fontSize(10).fillColor("#526056");
    doc.text(`Subtotal: ${formatINR(data.subtotalInr)}`);
    doc.text(`Applicable Taxes: ${formatINR(data.taxInr)}`);
    doc.moveDown(0.3);
    doc.fontSize(13).fillColor("#2E6F40").text(`Total Agreed Amount: ${formatINR(data.totalAmountInr)}`);
    doc.moveDown(1.5);

    doc
      .fontSize(8.5)
      .fillColor("#526056")
      .text(
        "Generated electronically by MilletConnect. Inventory is reserved upon bulk order confirmation. Payment settlement is handled separately.",
        { align: "left" }
      );

    doc.end();
  });
}
