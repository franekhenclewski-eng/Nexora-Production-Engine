import nextEnv from "@next/env";
import { defineConfig } from "vitest/config";

// Reads .env as Next.js does.
nextEnv.loadEnvConfig(import.meta.dirname);

export default defineConfig({
  // Given here, even if empty: otherwise Vite may use a PostCSS configuration from a folder above the project.
  css: { postcss: {} },
  // next/link writes an address as the build does, with trailingSlash of next.config.ts.
  test: { include: ["tests/**/*.test.{ts,tsx}"], env: { __NEXT_TRAILING_SLASH: "true" } },
});
