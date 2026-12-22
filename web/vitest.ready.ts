import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/ready.network.ts"], testTimeout: 900_000, hookTimeout: 900_000, reporters: "verbose" },
});
