import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://localhost:3000",
    ...(process.env.CI && !process.env.PLAYWRIGHT_CHANNEL
      ? {}
      : { channel: process.env.PLAYWRIGHT_CHANNEL || "msedge" }),
    headless: true,
    trace: "retain-on-failure",
  },
});
