import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/*.test.ts"], exclude: ["test/network.test.ts", "test/cost.test.ts"], testTimeout: 180_000, hookTimeout: 180_000 },
});
