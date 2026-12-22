import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/network.test.ts"], testTimeout: 180_000, hookTimeout: 180_000, reporters: "verbose" },
});
