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

test.describe("Phase 7 M5 Farmer Earnings, Bank Encryption & Admin Settlements UI", () => {
  test("Farmer submits encrypted bank account & views earnings workspace; Admin verifies bank & reviews settlements; RoleGuard enforced", async ({
    page,
  }) => {
    const seedPassword = readSeedPassword();
    const acctSuffix = String(Date.now()).slice(-4);
    const fullAcc = `1122334455${acctSuffix}`;

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("status of 401 (Unauthorized)")) {
        consoleErrors.push(msg.text());
      }
    });

    // 1. Farmer opens Earnings & Payouts workspace
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("farmer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);

    await page.getByRole("link", { name: /Earnings & Payouts/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/farmer\/earnings/);
    await expect(page.getByText(/Farmer Earnings & Settlement Ledger/i)).toBeVisible();
    await expect(page.getByText(/Available for Settlement/i)).toBeVisible();
    await expect(page.getByText(/PENDING_OWNER_APPROVAL/i)).toBeVisible();

    // Add encrypted bank account via UI
    await page.getByRole("button", { name: /Add Bank Account/i }).click();
    await page.getByPlaceholder(/Account Holder Name/i).fill("Basavaraj Gowda");
    await page.getByPlaceholder(/Bank Name/i).fill("Canara Bank");
    await page.getByPlaceholder(/11-char IFSC/i).fill("CNRB0001234");
    await page.getByPlaceholder(/^Account Number/i).fill(fullAcc);
    await page.getByPlaceholder(/Confirm Account Number/i).fill(fullAcc);
    await page.getByLabel(/explicitly consent/i).check();
    await page.getByRole("button", { name: /Submit Encrypted Bank Account/i }).click();

    await expect(page.getByText(new RegExp(`XXXXXX${acctSuffix}`))).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "phase7-m5-farmer-earnings.png"), fullPage: true });

    // Farmer blocked from /dashboard/admin/settlements
    await page.goto("/dashboard/admin/settlements");
    await expect(page.getByText(/Access Restricted/i)).toBeVisible();
    await page.getByRole("link", { name: /Go to My Dashboard/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // 2. Admin signs in, verifies Farmer bank account & checks Settlements console + mobile overflow
    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);

    await page.getByRole("link", { name: /Settlements/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/settlements/);
    await expect(page.getByText(/Admin Farmer Settlements & Bank Verification/i)).toBeVisible();
    await expect(page.getByText(/External Payout Provider Disabled/i)).toBeVisible();

    await page.getByRole("button", { name: /Bank Verification/i }).click();
    await expect(page.getByText(new RegExp(`XXXXXX${acctSuffix}`))).toBeVisible();
    await page.getByPlaceholder(/Verification notes/i).fill("Verified Canara Bank details in UI test");
    await page.getByRole("button", { name: /^Verify$/i }).first().click();
    await expect(page.getByText(/Bank account marked VERIFIED/i)).toBeVisible();

    await page.screenshot({ path: path.join(ARTIFACT_DIR, "phase7-m5-admin-settlements.png"), fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);
    await page.setViewportSize({ width: 1280, height: 800 });

    expect(pageErrors, `Unexpected page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });
});
