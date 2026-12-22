import { defineConfig } from "@playwright/test";
import app from "./playwright.config";

// The app as it will be on the real network, but on the test network. See `scripts/launch.sh rehearsal`.
export default defineConfig({
  ...app,
  testMatch: ["wallet.spec.ts"],
  workers: 1, // Aquarius has so little on the test network that two people would move each other's price.
  use: { ...app.use, baseURL: "http://localhost:4174" },
  webServer: { command: "npm run build && npx vite preview --port 4174", port: 4174, env: { VITE_NETWORK: "rehearsal" } },
});
