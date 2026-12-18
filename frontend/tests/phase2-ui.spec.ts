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

test.describe("Phase 2 Interactive UI: Onboarding, KYC Upload, RBAC & Admin Approval", () => {
  test("Farmer registers, completes onboarding + KYC upload, hits RBAC guard, and Admin approves", async ({
    page,
  }) => {
    const suffix = Date.now();
    const farmerEmail = `pw.farmer.${suffix}@milletconnect.in`;
    const farmerPassword = "PwFarmer@2026!";
    const adminPassword = readSeedPassword();

    // 1. Landing page loads
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Direct farm-to-brand sourcing/i })).toBeVisible();

    // 2. Invalid login shows accessible error alert
    await page.goto("/login");
    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill("WrongPassword@1");
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page.getByText(/Invalid email or password/i)).toBeVisible();

    // 3. Farmer registers interactively
    await page.goto("/register?role=FARMER");
    await page.getByLabel(/Full Name/i).fill("Playwright Farmer");
    await page.getByLabel(/Email Address/i).fill(farmerEmail);
    await page.getByLabel(/Password/i).fill(farmerPassword);
    await page.getByLabel(/Farm or FPO Name/i).fill("Playwright Millet FPO");
    await page.getByLabel(/District/i).fill("Tumakuru");
    await page.getByRole("button", { name: /Create Account/i }).click();

    await expect(page).toHaveURL(/\/dashboard\/farmer/);
    await expect(page.getByText("Playwright Millet FPO").first()).toBeVisible();

    // 4. Cross-role UI RBAC check: Farmer visiting Admin KYC queue sees Access Restricted
    await page.goto("/dashboard/admin/verifications");
    await expect(page.getByRole("heading", { name: /Access Restricted/i })).toBeVisible();
    await page.getByRole("button", { name: /Go to My Dashboard/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/farmer/);

    // 5. Farmer navigates to Onboarding & KYC, submits form & uploads PDF KYC document
    await page.getByRole("link", { name: /Onboarding & KYC/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/farmer\/onboarding/);

    await page.getByLabel(/Indian PIN Code/i).fill("572202");
    await page.getByLabel(/Full Farm \/ Collection Centre Address/i).fill("Plot 9, Pavagada Road");
    await page.getByLabel(/Land Area \(Acres\)/i).fill("18");
    await page.getByLabel(/Farming Experience \(Years\)/i).fill("9");
    await page.getByLabel(/Optional ID Last 4 Digits/i).fill("5678");
    await page.getByLabel(/I consent to MilletConnect verifying/i).check();
    await page.getByRole("button", { name: /Save & Submit for Verification/i }).click();

    await expect(page.getByText(/submitted for admin verification/i)).toBeVisible();

    // Upload valid PDF document
    const validPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Title (Playwright FPO Doc) >>\nendobj\n");
    await page.locator("#kyc-file-input").setInputFiles({
      name: "pw-fpo-cert.pdf",
      mimeType: "application/pdf",
      buffer: validPdf,
    });
    await page.getByRole("button", { name: /Upload & Encrypt Document/i }).click();
    await expect(page.getByText(/pw-fpo-cert\.pdf/i)).toBeVisible();
    await expect(page.getByText(/Scan: CLEAN/i)).toBeVisible();

    // 6. Sign out and sign in as Admin
    await page.getByRole("button", { name: /Sign Out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel(/Email Address/i).fill("admin@milletconnect.in");
    await page.getByLabel(/Password/i).fill(adminPassword);
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/, { timeout: 15000 });

    // 7. Open KYC Verification Queue, filter, open Playwright Farmer, and Approve
    await page.getByRole("link", { name: /Open KYC Queue/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin\/verifications/);

    await page.getByLabel(/Search Applicant/i).fill(farmerEmail);
    await expect(page.getByText("Playwright Millet FPO").first()).toBeVisible();
    await page.getByRole("link", { name: /Review Application/i }).first().click();

    await expect(page.getByText(/pw-fpo-cert\.pdf/i)).toBeVisible();
    await expect(page.getByText(/XXXX-XXXX-5678/)).toBeVisible();

    await page.getByRole("button", { name: /Approve Application/i }).click();
    await page.getByLabel(/Additional Review Notes/i).fill("Verified via Playwright QA suite.");
    await page.getByRole("button", { name: /Submit Verification Decision/i }).click();

    await expect(page.getByText(/Verification decision saved/i)).toBeVisible();
    await expect(page.getByText(/UNDER_REVIEW → VERIFIED/i)).toBeVisible();
    await expect(page.getByText(/Verified via Playwright QA suite\./i)).toBeVisible();
  });
});
