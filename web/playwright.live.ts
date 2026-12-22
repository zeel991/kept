import { defineConfig } from "@playwright/test";

// Uses the app on the real test network, in the Chrome that is already installed.
export default defineConfig({
  testDir: "test",
  testMatch: ["app.spec.ts", "live.spec.ts"],
  timeout: 360_000,
  fullyParallel: true,
  workers: 3,
  expect: { timeout: 90_000 },
  reporter: "list",
  use: { channel: "chrome", baseURL: "https://pata-mu.vercel.app", trace: "retain-on-failure" },
});
