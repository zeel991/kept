import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/keeper.network.ts"],
    env: { VITE_NETWORK: "rehearsal" },
    testTimeout: 1_500_000,
    reporters: "verbose",
  },
});
