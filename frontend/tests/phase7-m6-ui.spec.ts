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

test.describe("Phase 7 M6 Admin Financial Analytics, Charts, Consistency & CSV UI", () => {
  test("Admin views financial overview, filters IST ranges, switches ledgers, exports CSV, and RoleGuard blocks Buyers", async ({
    page,
  }) => {
    const seedPassword = readSeedPassword();

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error" && !msg.text().includes("status of 401 (Unauthorized)")) {
        consoleErrors.push(msg.text());
      }
    });

    // 1. Buyer is blocked by RoleGuard on /dashboard/admin/finance
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("buyer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);

    await page.goto("/dashboard/admin/finance");
    await expect(page.getByText(/Access Restricted/i)).toBeVisible();
    await page.getByRole("link", { name: /Go to My Dashboard/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // 2. Admin accesses Financial Ops console
    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);

    await page.getByRole("link", { name: /Financial Ops/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/finance/);

    await expect(
      page.getByRole("heading", { name: /Financial Analytics & Operations/i })
    ).toBeVisible();
    await expect(page.getByText(/Fee Policy: PENDING_OWNER_APPROVAL/i)).toBeVisible();
    await expect(page.getByText("Captured Collections", { exact: true })).toBeVisible();
    await expect(page.getByText("Processed Refunds", { exact: true })).toBeVisible();
    await expect(page.getByText("Net Farmer Earnings", { exact: true })).toBeVisible();
    await expect(page.getByText("Actually Paid to Farmers", { exact: true })).toBeVisible();
    await expect(page.getByText("Read-Only Consistency Checks", { exact: true })).toBeVisible();

    // Switch date preset & verify reload
    await page.locator("#finance-preset").selectOption("30d");
    await expect(page.getByText("Captured Collections", { exact: true })).toBeVisible();

    // Switch ledger tabs
    await page.getByRole("button", { name: /^Refunds$/i }).click();
    await page.getByRole("button", { name: /^Farmer Earnings$/i }).click();
    await page.getByRole("button", { name: /^Settlements$/i }).click();
    await page.getByRole("button", { name: /Ledger Transactions/i }).click();
    await page.getByRole("button", { name: /^Payments$/i }).click();

    // Download CSV report via authenticated fetch
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Payments Report CSV/i }).click(),
    ]);
    expect(download.suggestedFilename()).toContain("milletconnect-payments-");
    await expect(page.getByText(/Exported milletconnect-payments-/i)).toBeVisible();

    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "phase7-m6-admin-finance.png"),
      fullPage: true,
    });

    // Responsive check at mobile viewport (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
