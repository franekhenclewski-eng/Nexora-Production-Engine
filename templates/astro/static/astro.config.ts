import { existsSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// Without this, Astro reports usage data from every dev, build and preview run.
process.env.ASTRO_TELEMETRY_DISABLED = "1";
// src/env.ts reads process.env, which is also where a host puts its variables; those win over the file.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  vite: {
    plugins: [tailwindcss()],
    // Given here, even if empty: otherwise Vite may use a PostCSS configuration from a folder above the project.
    css: { postcss: {} },
  },
});
