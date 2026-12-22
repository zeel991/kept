import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["test/cost.test.ts"], testTimeout: 120000 } });
