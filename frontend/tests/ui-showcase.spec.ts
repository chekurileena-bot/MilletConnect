import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const ARTIFACT_DIR =
  process.env.PLAYWRIGHT_ARTIFACT_DIR || path.resolve(process.cwd(), "test-results", "screenshots");
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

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

async function assertImagesLoadedAndNoOverflow(page: import("@playwright/test").Page, label: string) {
  await page.waitForLoadState("networkidle");
    // Scroll gently so below-the-fold lazy-loaded Next/Image assets trigger and finish loading
    await page.evaluate(async () => {
      for (let y = 0; y <= document.body.scrollHeight; y += 500) {
        window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
        await new Promise((r) => setTimeout(r, 80));
      }
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    });
  await page.waitForLoadState("networkidle");
  await expect(async () => {
    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll("img"))
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute("src") || img.alt)
    );
    expect(brokenImages, `Broken images on ${label}: ${brokenImages.join(", ")}`).toEqual([]);
  }).toPass({ timeout: 10000 });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, `Horizontal overflow on ${label}`).toBeLessThanOrEqual(2);
}

test.describe("Agricultural UI/UX Showcase: Public Pages, Dashboards, Responsive Views & Image Integrity", () => {
  test("Homepage, Marketplace, Product Details & all 4 role dashboards render cleanly with verified agricultural images", async ({
    page,
    request,
  }) => {
    test.setTimeout(120000);
    const seedPassword = readSeedPassword();
    const suffix = Date.now();
    const listingTitle = `PW UI Showcase Ragi ${suffix}`;

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("status of 401 (Unauthorized)")) {
        consoleErrors.push(msg.text());
      }
    });

    // Seed real active crop listing + batch for Marketplace & Product Detail capture
    const farmerLogin = await request.post("http://localhost:5000/api/v1/auth/login", {
      data: { email: "farmer@milletconnect.in", password: seedPassword },
    });
    expect(farmerLogin.ok()).toBeTruthy();
    const farmerToken = (await farmerLogin.json()).data.accessToken as string;

    const cropRes = await request.post("http://localhost:5000/api/v1/crops", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: {
        milletType: "RAGI",
        varietyName: "GPU-28 Finger Millet",
        title: listingTitle,
        quantity: 12,
        weightUnit: "QUINTAL",
        pricePerUnitInr: 4750,
        harvestDate: "2026-11-25",
        harvestSeason: "KHARIF",
        cultivationState: "Karnataka",
        cultivationDistrict: "Tumakuru",
        publishImmediately: true,
      },
    });
    expect(cropRes.ok()).toBeTruthy();
    const listingId = (await cropRes.json()).data.listing.id as string;

    const batchRes = await request.post("http://localhost:5000/api/v1/batches", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { cropListingId: listingId, quantity: 6, weightUnit: "QUINTAL" },
    });
    expect(batchRes.ok()).toBeTruthy();

    // 1. Homepage (Desktop & Mobile)
    await page.setViewportSize({ width: 1366, height: 820 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Direct farm-to-brand sourcing/i })).toBeVisible();
    await assertImagesLoadedAndNoOverflow(page, "Homepage Desktop");
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "showcase-homepage.png"), fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await assertImagesLoadedAndNoOverflow(page, "Homepage Mobile");
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "showcase-homepage-mobile.png") });
    await page.setViewportSize({ width: 1366, height: 820 });

    // 2. Marketplace
    await page.goto("/marketplace");
    await expect(page.getByText(listingTitle)).toBeVisible();
    await assertImagesLoadedAndNoOverflow(page, "Marketplace Desktop");
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "showcase-marketplace.png"), fullPage: true });

    // 3. Product Details
    await page.goto(`/marketplace/${listingId}`);
    await expect(page.getByRole("heading", { name: listingTitle })).toBeVisible();
    await assertImagesLoadedAndNoOverflow(page, "Product Details Desktop");
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "showcase-product-details.png"), fullPage: true });

    // 4. Role Dashboards (Farmer, Buyer, Logistics Partner, Admin)
    const roles = [
      {
        email: "farmer@milletconnect.in",
        url: "/dashboard/farmer",
        screenshot: "showcase-farmer-dashboard.png",
        label: "Farmer Dashboard",
      },
      {
        email: "buyer@milletconnect.in",
        url: "/dashboard/buyer",
        screenshot: "showcase-buyer-dashboard.png",
        label: "Buyer Dashboard",
      },
      {
        email: "logistics@milletconnect.in",
        url: "/dashboard/logistics",
        screenshot: "showcase-logistics-dashboard.png",
        label: "Logistics Dashboard",
      },
      {
        email: "admin@milletconnect.in",
        url: "/dashboard/admin",
        screenshot: "showcase-admin-dashboard.png",
        label: "Admin Dashboard",
      },
    ];

    for (const r of roles) {
      await page.goto("/login");
      await page.getByLabel(/Email Address/i).fill(r.email);
      await page.getByLabel(/Password/i).fill(seedPassword);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await expect(page).toHaveURL(new RegExp(r.url));
      await assertImagesLoadedAndNoOverflow(page, r.label);
      await page.screenshot({ path: path.join(ARTIFACT_DIR, r.screenshot), fullPage: true });
      await page.getByRole("button", { name: /Sign Out/i }).click();
    }

    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });
});
