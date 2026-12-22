import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/inbox.network.ts"], testTimeout: 600_000, hookTimeout: 180_000, reporters: "verbose" },
});
