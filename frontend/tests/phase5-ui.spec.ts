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

test.describe("Phase 5 Interactive UI: Quotation Request, Negotiation, Bulk Order & Fulfillment", () => {
  test("Buyer requests quote, Farmer counteroffers, Buyer accepts & orders, Farmer confirms order", async ({
    page,
    request,
  }) => {
    const seedPassword = readSeedPassword();
    const suffix = Date.now();
    const listingTitle = `PW Phase5 Ragi ${suffix}`;

    // Setup ACTIVE listing + 500 kg batch via verified Farmer API
    const farmerLoginRes = await request.post("http://localhost:5000/api/v1/auth/login", {
      data: { email: "farmer@milletconnect.in", password: seedPassword },
    });
    const farmerToken = (await farmerLoginRes.json()).data.accessToken as string;

    const cropRes = await request.post("http://localhost:5000/api/v1/crops", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: {
        milletType: "RAGI",
        varietyName: "GPU-28",
        title: listingTitle,
        quantity: 10,
        weightUnit: "QUINTAL",
        pricePerUnitInr: 4600,
        harvestDate: "2026-11-20",
        harvestSeason: "KHARIF",
        cultivationState: "Karnataka",
        cultivationDistrict: "Tumakuru",
        publishImmediately: true,
      },
    });
    const listingId = (await cropRes.json()).data.listing.id as string;

    await request.post("http://localhost:5000/api/v1/batches", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { cropListingId: listingId, quantity: 5, weightUnit: "QUINTAL" },
    });

    // 1. Buyer logs in & submits Quotation Request from Product Detail page
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("buyer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);

    await page.goto(`/marketplace/${listingId}`);
    await page.getByLabel(/Required Quantity/i).fill("2");
    await page.getByLabel(/Proposed Price/i).fill("4300");
    await page.getByRole("button", { name: /Submit Quotation Request/i }).click();
    await expect(page.getByText(/Quotation request QR-/i)).toBeVisible();

    // Sign out
    await page.goto("/dashboard/buyer");
    await page.getByRole("button", { name: /Sign Out/i }).click();

    // 2. Farmer logs in -> Negotiations -> sends Counteroffer (₹4,500)
    await page.getByLabel(/Email Address/i).fill("farmer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);

    await page.goto("/dashboard/farmer/negotiations");
    const farmerNegCard = page.locator("div.rounded-xl", { hasText: listingTitle }).first();
    await farmerNegCard.getByLabel(/Counter Price/i).fill("4500");
    await farmerNegCard.getByRole("button", { name: /Send Counteroffer/i }).click();
    await expect(farmerNegCard.getByText(/4,500/).first()).toBeVisible();

    await page.getByRole("button", { name: /Sign Out/i }).click();

    // 3. Buyer logs in -> Accepts Counteroffer -> Places Bulk Order
    await page.getByLabel(/Email Address/i).fill("buyer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);

    await page.goto("/dashboard/buyer/negotiations");
    const buyerNegCard = page.locator("div.rounded-xl", { hasText: listingTitle }).first();
    await buyerNegCard.getByRole("button", { name: /Accept Offer/i }).click();
    await expect(buyerNegCard.getByText(/Quotation QT-/i).first()).toBeVisible();

    await page.goto("/dashboard/buyer/quotations");
    const quoteCard = page.locator("div.rounded-xl", { hasText: listingTitle }).first();
    await quoteCard.getByRole("button", { name: /Place Bulk Order/i }).click();
    await quoteCard.getByLabel(/Delivery Street \/ Warehouse Address/i).fill("Plot 42, Indiranagar");
    await quoteCard.getByRole("button", { name: /Confirm Bulk Order/i }).click();

    await expect(page).toHaveURL(/\/dashboard\/buyer\/orders\//);
    await expect(page.getByText(/NOT_INITIATED/i).first()).toBeVisible();
    await page.getByRole("button", { name: /Sign Out/i }).click();

    // 4. Farmer logs in -> Confirms Bulk Order
    await page.getByLabel(/Email Address/i).fill("farmer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);

    await page.goto("/dashboard/farmer/orders");
    await page.getByRole("link", { name: /Process Order/i }).first().click();
    await page.getByRole("button", { name: /Confirm Order/i }).click();
    await expect(page.getByText(/Order status updated to CONFIRMED/i).first()).toBeVisible();
  });
});
