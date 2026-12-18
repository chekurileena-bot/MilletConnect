import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

function readSeedPassword(): string {
  const envPath = path.resolve(process.cwd(), "..", "backend", ".env");
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    if (line.startsWith("SEED_DEFAULT_PASSWORD=")) {
      return line.slice("SEED_DEFAULT_PASSWORD=".length).trim();
    }
  }
  throw new Error("SEED_DEFAULT_PASSWORD not found in backend/.env");
}

test.describe("Phase 3 Interactive UI: Crop Listing, Batch, Quality Cert & Public QR Traceability", () => {
  test("Verified Farmer creates crop & batch, submits quality cert, Admin approves, and Public QR page renders", async ({
    page,
  }) => {
    const seedPassword = readSeedPassword();
    const suffix = Date.now();
    const listingTitle = `PW Foxtail Lot ${suffix}`;
    const certRef = `PW-LAB-${suffix}`;

    // 1. Verified Farmer logs in
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("farmer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);

    // 2. Navigate to Crop Listings and create a new listing
    await page.getByRole("link", { name: /Open Crop Listings/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer\/crops/);

    await page.getByRole("button", { name: /Add Crop Listing/i }).first().click();
    await page.getByLabel(/Millet Variety/i).selectOption("FOXTAIL");
    await page.getByLabel(/Cultivar \/ Variety Name/i).fill("SIA-3085 Foxtail");
    await page.getByLabel(/Listing Title/i).fill(listingTitle);
    await page.getByLabel(/Cultivation District/i).fill("Tumakuru");
    await page.getByRole("button", { name: /Create Crop Listing/i }).click();

    await expect(page.getByText(listingTitle)).toBeVisible();

    // 3. Create Inventory Batch from the listing row
    const row = page.locator("tr", { hasText: listingTitle });
    await row.getByRole("button", { name: /Batch/i }).click();
    await page.getByRole("button", { name: /Create Traceable Batch/i }).click();
    await expect(page.getByText(/Created inventory batch MC-FOXTAIL-/i)).toBeVisible();

    // Open Batch Detail page via generated batch code link
    await row.locator("a", { hasText: /MC-FOXTAIL-/ }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/farmer\/batches\//);
    await expect(page.locator("h1")).toContainText("MC-FOXTAIL-");

    const batchCodeText = (await page.locator("h1").textContent())?.replace("Batch ", "").trim() || "";
    expect(batchCodeText).toMatch(/^MC-FOXTAIL-/);

    // Verify QR Code image is rendered
    await expect(page.getByAltText(new RegExp(`QR code for batch ${batchCodeText}`))).toBeVisible();

    // 4. Perform an Inventory Adjustment (+50 kg)
    await page.getByLabel(/Adjustment Reason/i).fill("Playwright moisture re-weigh gain");
    await page.getByRole("button", { name: /Apply Inventory Adjustment/i }).click();
    await expect(page.getByText(/Inventory balance updated atomically/i)).toBeVisible();

    // 5. Submit Quality Certification with PDF attachment
    await page.getByLabel(/Testing Lab Name/i).fill("ICAR-IIMR Playwright Lab");
    await page.getByLabel(/Certificate Reference/i).fill(certRef);
    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Title (Playwright Quality Cert) >>\nendobj\n");
    await page.locator("#quality-report-input").setInputFiles({
      name: "pw-quality.pdf",
      mimeType: "application/pdf",
      buffer: validPdf,
    });
    await page.getByRole("button", { name: /Submit Quality Report for Verification/i }).click();
    await expect(page.getByText(/Quality certification submitted for Admin verification/i)).toBeVisible();

    // 6. Sign out and sign in as Admin to approve quality report
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);

    await page.getByRole("link", { name: /Review Quality Certs/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/quality/);

    await expect(page.getByText(certRef)).toBeVisible();
    const certCard = page.locator("div.rounded-xl.p-4", { hasText: certRef }).first();
    await certCard.getByRole("button", { name: /Approve/i }).click();
    await expect(page.getByText(/Quality certification approved/i)).toBeVisible();

    // 7. Visit Public QR Traceability page (unauthenticated)
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await page.goto(`/traceability/${encodeURIComponent(batchCodeText)}`);
    await expect(page.getByRole("heading", { name: listingTitle })).toBeVisible();
    await expect(page.getByText("ICAR-IIMR Playwright Lab", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/QUALITY CERTIFIED/i)).toBeVisible();
  });
});
