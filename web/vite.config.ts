import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative paths, so that the built app works from any folder.
export default defineConfig({ base: "./", plugins: [react()] });
