import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: adapter(),
      // The page for unknown addresses is shown at any depth, where a relative address leads nowhere.
      paths: { relative: false },
    }),
  ],
  // Given here, even if empty: otherwise Vite may use a PostCSS configuration from a folder above the project.
  css: { postcss: {} },
  test: { include: ["tests/**/*.test.ts"] },
});
