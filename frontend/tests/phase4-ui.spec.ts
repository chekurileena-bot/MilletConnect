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

test.describe("Phase 4 Interactive UI: Millet Marketplace, Search, Favourites, Suppliers & Comparison", () => {
  test("Buyer searches marketplace, shortlists listing, inspects supplier profile, saves search & compares crops", async ({
    page,
    request,
  }) => {
    const seedPassword = readSeedPassword();
    const suffix = Date.now();
    const ragiTitle = `PW Marketplace Ragi ${suffix}`;
    const jowarTitle = `PW Marketplace Jowar ${suffix}`;

    // Setup 2 real ACTIVE listings + batches via API as verified farmer
    const farmerLoginRes = await request.post("http://localhost:5000/api/v1/auth/login", {
      data: { email: "farmer@milletconnect.in", password: seedPassword },
    });
    expect(farmerLoginRes.ok()).toBeTruthy();
    const farmerToken = (await farmerLoginRes.json()).data.accessToken as string;

    const ragiRes = await request.post("http://localhost:5000/api/v1/crops", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: {
        milletType: "RAGI",
        varietyName: "GPU-28",
        title: ragiTitle,
        quantity: 10,
        weightUnit: "QUINTAL",
        pricePerUnitInr: 4600,
        harvestDate: "2026-11-12",
        harvestSeason: "KHARIF",
        cultivationState: "Karnataka",
        cultivationDistrict: "Tumakuru",
        publishImmediately: true,
      },
    });
    expect(ragiRes.ok()).toBeTruthy();
    const ragiId = (await ragiRes.json()).data.listing.id as string;

    await request.post("http://localhost:5000/api/v1/batches", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { cropListingId: ragiId, quantity: 5, weightUnit: "QUINTAL" },
    });

    const jowarRes = await request.post("http://localhost:5000/api/v1/crops", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: {
        milletType: "JOWAR",
        varietyName: "Maldandi",
        title: jowarTitle,
        quantity: 8,
        weightUnit: "QUINTAL",
        pricePerUnitInr: 3900,
        harvestDate: "2026-11-15",
        harvestSeason: "RABI",
        cultivationState: "Maharashtra",
        cultivationDistrict: "Solapur",
        publishImmediately: true,
      },
    });
    expect(jowarRes.ok()).toBeTruthy();
    const jowarId = (await jowarRes.json()).data.listing.id as string;

    await request.post("http://localhost:5000/api/v1/batches", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { cropListingId: jowarId, quantity: 4, weightUnit: "QUINTAL" },
    });

    // 1. Buyer signs in
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("buyer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);

    // 2. Open Buyer Marketplace & search
    await page.getByRole("link", { name: /Open Buyer Marketplace/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer\/marketplace/);
    await expect(page.getByText(ragiTitle)).toBeVisible();
    await expect(page.getByText(jowarTitle)).toBeVisible();

    // 3. Add both crops to comparison and shortlist Ragi
    const ragiCard = page.locator("div.rounded-xl", { hasText: ragiTitle }).first();
    await ragiCard.getByRole("button", { name: /Save to favourites/i }).click();
    await expect(ragiCard.getByRole("button", { name: /Remove from favourites/i })).toBeVisible();
    await ragiCard.getByRole("button", { name: /Compare/i }).click();

    const jowarCard = page.locator("div.rounded-xl", { hasText: jowarTitle }).first();
    await jowarCard.getByRole("button", { name: /Compare/i }).click();

    await page.getByRole("link", { name: /Open Comparison/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer\/compare/);
    await expect(page.getByText(/Side-by-Side Millet Comparison \(2\/4\)/i)).toBeVisible();
    await expect(page.getByText(ragiTitle)).toBeVisible();
    await expect(page.getByText(jowarTitle)).toBeVisible();

    // 4. Verify Favourites page shows shortlisted Ragi
    await page.goto("/dashboard/buyer/favourites");
    await expect(page.getByText(ragiTitle)).toBeVisible();

    // 5. Inspect public Product Details & Public Supplier Profile
    await page.goto(`/marketplace/${ragiId}`);
    await expect(page.getByRole("heading", { name: ragiTitle })).toBeVisible();
    await page.getByRole("link", { name: /View Supplier Profile/i }).click();
    await expect(page).toHaveURL(/\/marketplace\/suppliers\//);
    await expect(page.getByRole("heading", { name: /Deccan Dryland Millet FPO/i })).toBeVisible();
  });
});
