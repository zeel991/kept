import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import mainnet from "../deployments/mainnet.json" with { type: "json" };

// Relative paths, so that the built app works from any folder.
export default defineConfig(({ mode, command }) => {
  const isReal = loadEnv(mode, ".", "VITE_").VITE_NETWORK === "real";
  if (isReal && command === "build" && !mainnet.desk) {
    throw new Error("The contracts aren't on the real network yet. See scripts/launch.sh.");
  }
  return { base: "./", plugins: [react()] };
});
