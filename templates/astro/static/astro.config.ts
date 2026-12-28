import { existsSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { readEnv, requiredEnv } from "./src/env.ts";

// Without these two, Astro reports usage data, and its development server asks the npm registry for a newer Astro.
process.env.ASTRO_TELEMETRY_DISABLED = "1";
process.env.ASTRO_DISABLE_UPDATE_CHECK = "true";
// src/env.ts reads process.env, which is also where a host puts its variables; those win over the file.
if (existsSync(".env")) process.loadEnvFile(".env");
readEnv(requiredEnv);

export default defineConfig({
  // Every page has one address, which ends in "/", as src/structure/addresses.ts writes it.
  trailingSlash: "always",
  vite: {
    plugins: [tailwindcss()],
    // Given here, even if empty: otherwise Vite may use a PostCSS configuration from a folder above the project.
    css: { postcss: {} },
  },
});
