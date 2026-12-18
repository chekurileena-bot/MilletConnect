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

test.describe("Phase 7 M3 Admin Reconciliation Console & RoleGuard", () => {
  test("Admin reconciliation page renders metrics, event tables, mobile view, and blocks non-admin access", async ({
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

    // 1. Admin opens Reconciliation console
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);

    await page.getByRole("link", { name: /Reconciliation/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/reconciliation/);
    await expect(page.getByText(/Payment Reconciliation & Webhook Recovery/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Run Reconciliation Batch/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Retry Failed Webhooks/i })).toBeVisible();

    await page.screenshot({ path: path.join(ARTIFACT_DIR, "phase7-m3-reconciliation.png"), fullPage: true });

    // Mobile layout check
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 2. Non-admin Buyer blocked by RoleGuard
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await page.getByLabel(/Email Address/i).fill("buyer@milletconnect.in");
    await page.getByLabel(/Password/i).fill(seedPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/buyer/);

    await page.goto("/dashboard/admin/reconciliation");
    await expect(page.getByText(/Access Restricted/i)).toBeVisible();

    expect(pageErrors, `Unexpected page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });
});
