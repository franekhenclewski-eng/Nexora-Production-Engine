import { defineConfig } from "vitest/config";

export default defineConfig({
  // Given here, even if empty: otherwise Vite may use a PostCSS configuration from a folder above the project.
  css: { postcss: {} },
  test: { include: ["tests/**/*.test.{ts,tsx}"] },
});
