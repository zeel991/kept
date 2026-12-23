import { defineConfig, devices } from "@playwright/test";
// The phone test on an iPhone's browser engine and on an Android one.
const { defaultBrowserType: _a, ...iphone } = devices["iPhone 14"];
const { defaultBrowserType: _b, ...android } = devices["Pixel 7"];
export default defineConfig({
  testDir: "test",
  testMatch: ["phones.spec.ts"],
  timeout: 420_000,
  fullyParallel: true,
  workers: 4,
  expect: { timeout: 60_000 },
  reporter: "list",
  use: { baseURL: process.env.APP || "https://pata-mu.vercel.app" },
  ...(process.env.APP && { webServer: { command: "npm run build && npx vite preview", port: 4173 } }),
  projects: [
    { name: "iphone", use: { ...iphone, browserName: "webkit" } },
    { name: "android", use: { ...android, browserName: "chromium", channel: "chrome" } },
  ],
});
