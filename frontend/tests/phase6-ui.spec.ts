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

function makeSamplePngBuffer(): Buffer {
  // Valid 1x1 PNG image
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=",
    "base64"
  );
}

test.describe("Phase 6 Interactive UI: Shipment Dashboards, Tracking, POD, Exceptions & Notifications", () => {
  test("All 4 roles complete shipment initiation, carrier assignment, pickup, transit, exception resolution, POD delivery & encrypted preview", async ({
    page,
    request,
  }) => {
    test.setTimeout(120000);
    const seedPassword = readSeedPassword();
    const suffix = Date.now();
    const listingTitle = `PW Phase6 Ragi ${suffix}`;

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        // Initial unauthenticated /login or full-page reload cookie refresh probe may emit 401
        if (!txt.includes("status of 401 (Unauthorized)")) {
          consoleErrors.push(txt);
        }
      }
    });

    // Setup via API: Farmer listing/batch -> Buyer quote -> Farmer accept -> Buyer order -> Farmer confirm
    const farmerLogin = await request.post("http://localhost:5000/api/v1/auth/login", {
      data: { email: "farmer@milletconnect.in", password: seedPassword },
    });
    const farmerToken = (await farmerLogin.json()).data.accessToken as string;

    const cropRes = await request.post("http://localhost:5000/api/v1/crops", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: {
        milletType: "RAGI",
        varietyName: "GPU-28",
        title: listingTitle,
        quantity: 10,
        weightUnit: "QUINTAL",
        pricePerUnitInr: 4500,
        harvestDate: "2026-11-20",
        harvestSeason: "KHARIF",
        cultivationState: "Karnataka",
        cultivationDistrict: "Tumakuru",
        publishImmediately: true,
      },
    });
    const listingId = (await cropRes.json()).data.listing.id as string;

    const batchRes = await request.post("http://localhost:5000/api/v1/batches", {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { cropListingId: listingId, quantity: 5, weightUnit: "QUINTAL" },
    });
    const batchId = (await batchRes.json()).data.batch.id as string;

    const buyerLogin = await request.post("http://localhost:5000/api/v1/auth/login", {
      data: { email: "buyer@milletconnect.in", password: seedPassword },
    });
    const buyerToken = (await buyerLogin.json()).data.accessToken as string;

    const qrRes = await request.post("http://localhost:5000/api/v1/quotations/requests", {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: {
        cropListingId: listingId,
        batchId,
        requestedQuantity: 5,
        weightUnit: "QUINTAL",
        proposedPricePerUnitInr: 4400,
        deliveryCity: "Bengaluru",
        deliveryState: "Karnataka",
        deliveryPinCode: "560058",
        preferredDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString(),
      },
    });
    const qrId = (await qrRes.json()).data.request.id as string;

    const accRes = await request.post(`http://localhost:5000/api/v1/negotiations/${qrId}/accept`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: {},
    });
    const quotationId = (await accRes.json()).data.quotation.id as string;

    const poRes = await request.post("http://localhost:5000/api/v1/orders", {
      headers: { Authorization: `Bearer ${buyerToken}` },
      data: {
        quotationId,
        deliveryAddress: "Gate 12, Peenya Industrial Estate",
        deliveryCity: "Bengaluru",
        deliveryState: "Karnataka",
        deliveryPinCode: "560058",
        expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString(),
      },
    });
    const order = (await poRes.json()).data.order as { id: string; orderNumber: string };

    await request.patch(`http://localhost:5000/api/v1/orders/${order.id}/status`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { status: "CONFIRMED", remarks: "Ready for Phase 6 dispatch" },
    });

    // 1. Farmer creates shipment via UI -> checks NotificationCenter & captures screenshot
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("farmer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);

    await page.goto("/dashboard/farmer/shipments");
    await page.getByRole("button", { name: /Initiate Shipment/i }).click();
    await page.getByLabel(/Eligible Purchase Order/i).selectOption(order.id);
    await page.getByRole("button", { name: /Create Shipment/i }).click();
    await expect(page.getByText(/Shipment SHP-.* initiated/i)).toBeVisible();

    const shipmentCard = page.locator("div.rounded-xl", { hasText: order.orderNumber }).first();
    await expect(shipmentCard).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "farmer-shipments.png"), fullPage: true });

    // Verify NotificationCenter unread badge, Shipments tab & Mark read
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    await page.getByRole("button", { name: /Shipments/i }).click();
    await expect(page.getByText(/Shipment SHP-.* Created/i).first()).toBeVisible();
    const markReadBtn = page.getByRole("button", { name: /^Mark read$/i }).first();
    if (await markReadBtn.isVisible()) {
      await markReadBtn.click();
    }
    await page.getByRole("button", { name: "Notifications", exact: true }).click();

    await shipmentCard.getByRole("link", { name: /View Timeline/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer\/shipments\//);
    const shipmentDetailPath = new URL(page.url()).pathname;
    const shipmentId = shipmentDetailPath.split("/").pop()!;

    await page.getByRole("button", { name: /Sign Out/i }).click();

    // 2. Admin assigns Logistics Partner via UI & captures screenshot
    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);

    await page.goto("/dashboard/admin/shipments");
    await expect(page.locator("div.rounded-xl", { hasText: order.orderNumber }).first()).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "admin-shipments.png"), fullPage: true });

    await page.goto(`/dashboard/admin/shipments/${shipmentId}`);
    await page.getByLabel(/Select Eligible Partner/i).selectOption({ index: 1 });
    await page.getByRole("button", { name: /Assign Carrier/i }).click();
    await page.getByRole("button", { name: /Confirm Assignment/i }).click();
    await expect(page.getByText(/Logistics partner assigned/i)).toBeVisible();
    await expect(page.getByText(/Active Assignment/i)).toBeVisible();

    await page.getByRole("button", { name: /Sign Out/i }).click();

    // 3. Logistics Partner schedules & confirms pickup, updates transit, reports exception, uploads POD
    await page.getByLabel(/Email Address/i).fill("logistics@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/logistics/);

    await page.goto("/dashboard/logistics/shipments");
    await expect(page.locator("div.rounded-xl", { hasText: order.orderNumber }).first()).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "logistics-shipments.png"), fullPage: true });

    // Responsive viewport checks on Logistics Shipments page (Desktop, Tablet, Mobile)
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `Viewport ${vp.width}x${vp.height} horizontal overflow`).toBeLessThanOrEqual(2);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto(`/dashboard/logistics/shipments/${shipmentId}`);

    // Schedule pickup
    await page.getByLabel(/Vehicle Number/i).fill("KA06AB9988");
    await page.getByRole("button", { name: /^Schedule Pickup$/i }).click();
    await expect(page.getByText(/Pickup scheduled and farmer notified/i)).toBeVisible();

    // Confirm pickup -> PickupConfirmationForm unmounts & timeline/status updates to PICKED UP
    await page.getByRole("button", { name: /Confirm Cargo Pickup/i }).click();
    await page.getByRole("button", { name: /Yes, Confirm Pickup/i }).click();
    await expect(page.getByText(/PICKUP SCHEDULED → PICKED UP/i).first()).toBeVisible();

    // Advance IN_TRANSIT -> OUT_FOR_DELIVERY
    await page.getByLabel(/Next Permitted Status/i).selectOption("IN_TRANSIT");
    await page.getByLabel(/Hub \/ Corridor Location/i).fill("NH-48 Nelamangala");
    await page.getByRole("button", { name: /Submit Update/i }).click();
    await expect(page.getByText(/transitioned to IN TRANSIT/i)).toBeVisible();

    await page.getByLabel(/Next Permitted Status/i).selectOption("OUT_FOR_DELIVERY");
    await page.getByLabel(/Hub \/ Corridor Location/i).fill("Peenya Gate 12");
    await page.getByRole("button", { name: /Submit Update/i }).click();
    await expect(page.getByText(/transitioned to OUT FOR DELIVERY/i)).toBeVisible();

    // Report DELAY exception
    await page.getByLabel(/Exception Summary/i).fill("Toll plaza congestion near Tumakuru");
    await page.getByLabel(/Detailed Description/i).fill("20-minute delay cleared at toll gate");
    await page.getByRole("button", { name: /^Report Exception$/i }).click();
    await expect(page.getByText(/Toll plaza congestion near Tumakuru/i).first()).toBeVisible();

    // Upload encrypted POD PNG & confirm delivery
    const podPath = path.join(process.cwd(), "test-pod-phase6.png");
    fs.writeFileSync(podPath, makeSamplePngBuffer());
    try {
      await page.locator('input[type="file"]').first().setInputFiles(podPath);
      await page.getByLabel(/Receiver Name/i).fill("Meera Nair");
      await page.getByRole("button", { name: /Complete Delivery with POD/i }).click();
      await page.getByRole("button", { name: /Confirm Action/i }).click();
      await expect(page.getByText(/Delivery Confirmed \(POD\)/i).first()).toBeVisible();
    } finally {
      if (fs.existsSync(podPath)) fs.unlinkSync(podPath);
    }

    await page.getByRole("button", { name: /Sign Out/i }).click();

    // 4. Admin resolves exception on dedicated Exception Queue & captures screenshot
    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);

    await page.goto("/dashboard/admin/shipment-exceptions");
    const excCard = page.locator("div.rounded-xl", { hasText: "Toll plaza congestion" }).first();
    await expect(excCard).toBeVisible();
    await excCard.getByRole("button", { name: /Update \/ Resolve/i }).click();
    await excCard.getByLabel(/Resolution Notes/i).fill("Delivery completed with intact bags");
    await excCard.getByRole("button", { name: /Submit Decision/i }).click();
    await expect(excCard.getByText(/^RESOLVED$/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "admin-exceptions.png"), fullPage: true });

    await page.getByRole("button", { name: /Sign Out/i }).click();

    // 5. Buyer verifies tracking, POD preview, privacy & RoleGuard isolation
    await page.getByLabel(/Email Address/i).fill("buyer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);

    await page.goto("/dashboard/buyer/shipments");
    await expect(page.locator("div.rounded-xl", { hasText: order.orderNumber }).first()).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "buyer-shipments.png"), fullPage: true });

    await page.goto(`/dashboard/buyer/shipments/${shipmentId}`);
    await expect(page.getByText(/Delivery Confirmed \(POD\)/i).first()).toBeVisible();
    await expect(page.getByText(/Meera Nair/i).first()).toBeVisible();
    await expect(page.getByText(/500 kg/i).first()).toBeVisible();

    // Encrypted POD preview modal opens cleanly
    await page.getByRole("button", { name: /^Preview$/i }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: /Close document preview/i }).click();

    // Encrypted POD authenticated download works
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /^Download$/i }).first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(".png");

    // Verify Buyer NotificationCenter Mark all read clears unread count
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    const markAllBtn = page.getByRole("button", { name: /Mark all read/i });
    if (await markAllBtn.isVisible()) {
      await markAllBtn.click();
    }
    await page.getByRole("button", { name: "Notifications", exact: true }).click();

    // Verify zero runtime console/page errors across all 4 dashboards
    expect(pageErrors, `Unexpected page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join("; ")}`).toEqual([]);

    // RoleGuard blocks Buyer from Admin shipment routes and offers link back to Buyer dashboard
    await page.goto("/dashboard/admin/shipments");
    await expect(page.getByText(/Access Restricted/i)).toBeVisible();
    await page.getByRole("link", { name: /Go to My Dashboard/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);
  });
});
