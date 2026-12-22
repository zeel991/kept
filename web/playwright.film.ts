import { defineConfig } from "@playwright/test";

// Uses the app on the real test network, in the Chrome that is already installed.
export default defineConfig({
  testDir: "test",
  testMatch: "film.spec.ts",
  timeout: 600_000,
  fullyParallel: true,
  workers: 2,
  expect: { timeout: 90_000 },
  reporter: "list",
  use: { channel: "chrome", baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  webServer: { command: "npm run build && npx vite preview", port: 4173 },
});
