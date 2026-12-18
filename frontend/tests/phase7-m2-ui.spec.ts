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

test.describe("Phase 7 M2 Interactive UI: Buyer Checkout, Verification States, Payment History & RBAC", () => {
  test("Buyer checkout displays authoritative INR order breakdown, handles Razorpay states, shows payment history & enforces RBAC", async ({
    page,
    request,
  }) => {
    test.setTimeout(120000);
    const seedPassword = readSeedPassword();
    const suffix = Date.now();
    const listingTitle = `PW Phase7M2 Ragi ${suffix}`;

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("status of 401 (Unauthorized)")) {
        consoleErrors.push(msg.text());
      }
    });

    // Setup CONFIRMED PurchaseOrder via live APIs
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
        requestedQuantity: 3,
        weightUnit: "QUINTAL",
        proposedPricePerUnitInr: 4400,
        deliveryCity: "Bengaluru",
        deliveryState: "Karnataka",
        deliveryPinCode: "560038",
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
        deliveryAddress: "Gate 7, Whitefield Hub",
        deliveryCity: "Bengaluru",
        deliveryState: "Karnataka",
        deliveryPinCode: "560066",
        expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString(),
      },
    });
    const order = (await poRes.json()).data.order as { id: string; orderNumber: string };

    await request.patch(`http://localhost:5000/api/v1/orders/${order.id}/status`, {
      headers: { Authorization: `Bearer ${farmerToken}` },
      data: { status: "CONFIRMED" },
    });

    // 1. Buyer logs in -> checks empty Payment History & opens Order Checkout
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("buyer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);

    await page.goto("/dashboard/buyer/payments");
    await expect(page.getByText(/No payment records yet/i)).toBeVisible();

    await page.goto(`/dashboard/buyer/orders/${order.id}`);
    await page.getByRole("link", { name: /Proceed to Checkout/i }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/buyer/orders/${order.id}/checkout`));
    await expect(page.getByText(order.orderNumber)).toBeVisible();
    await expect(page.getByText(/₹13,200\.00/).first()).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "phase7-m2-checkout.png"), fullPage: true });

    // Mobile responsiveness check on checkout page
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBeLessThanOrEqual(2);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 2. Deterministic browser simulation of Razorpay checkout script & backend verify/pending/confirmed states
    let mockMode: "CANCEL" | "PENDING" | "CAPTURED" = "CANCEL";
    await page.route("https://checkout.razorpay.com/v1/checkout.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `window.Razorpay = function(opts) {
          return {
            on: function() {},
            open: function() {
              if (window.__MC_MOCK_RZP_MODE === "CANCEL") {
                opts.modal && opts.modal.ondismiss && opts.modal.ondismiss();
              } else {
                opts.handler && opts.handler({
                  razorpay_order_id: opts.order_id,
                  razorpay_payment_id: "pay_MockPw001",
                  razorpay_signature: "${"a".repeat(64)}"
                });
              }
            }
          };
        };`,
      });
    });

    await page.route(`**/api/v1/payments/orders/${order.id}/initiate`, async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "Payment checkout initiated",
          data: {
            reused: false,
            payment: { id: "11111111-1111-4111-8111-111111111111", paymentNumber: "PAY-2026-PW01" },
            checkoutSession: {
              provider: "RAZORPAY",
              mode: "test",
              keyId: "rzp_test_pw_mock",
              gatewayOrderId: "order_PwMock01",
              amountPaise: "1320000",
              currency: "INR",
              orderNumber: order.orderNumber,
              paymentNumber: "PAY-2026-PW01",
              prefillName: "Meera Nair",
              prefillEmail: "buyer@milletconnect.in",
            },
          },
        }),
      });
    });

    await page.route("**/api/v1/payments/checkout-failure", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, message: "Recorded", data: { payment: {} } }),
      });
    });

    await page.route("**/api/v1/payments/verify-checkout", async (route) => {
      const status = mockMode === "CAPTURED" ? "CAPTURED" : "PENDING_CONFIRMATION";
      const payStatus = mockMode === "CAPTURED" ? "CAPTURED" : "PENDING";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "Verified",
          data: {
            verificationState: status,
            payment: {
              id: "11111111-1111-4111-8111-111111111111",
              paymentNumber: "PAY-2026-PW01",
              paymentStatus: payStatus,
            },
          },
        }),
      });
    });

    // Cancellation flow
    await page.evaluate(() => {
      (window as unknown as { __MC_MOCK_RZP_MODE: string }).__MC_MOCK_RZP_MODE = "CANCEL";
    });
    await page.getByRole("button", { name: /Pay Full Amount via Razorpay/i }).click();
    await expect(page.getByText(/Checkout window was closed/i)).toBeVisible();

    // Pending verification flow
    mockMode = "PENDING";
    await page.evaluate(() => {
      (window as unknown as { __MC_MOCK_RZP_MODE: string }).__MC_MOCK_RZP_MODE = "PENDING";
    });
    await page.getByRole("button", { name: /Pay Full Amount via Razorpay/i }).click();
    await expect(page.getByText(/Awaiting final server capture confirmation/i)).toBeVisible();

    // Confirmed captured flow
    mockMode = "CAPTURED";
    await page.getByRole("button", { name: /Pay Full Amount via Razorpay/i }).click();
    await expect(page.getByText(/Payment confirmed by Razorpay/i)).toBeVisible();

    // Unroute mocks and verify RBAC isolation (Farmer blocked from Buyer Payments UI)
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await page.getByLabel(/Email Address/i).fill("farmer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);

    await page.goto("/dashboard/buyer/payments");
    await expect(page.getByText(/Access Restricted/i)).toBeVisible();

    expect(pageErrors, `Unexpected page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });
});
