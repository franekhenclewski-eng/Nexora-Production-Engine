import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      // Pages are still built in advance. One with `export const prerender = false` in its +page.ts is made for each request.
      // A host with an adapter of its own (Vercel, Netlify, Cloudflare) replaces this one.
      adapter: adapter(),
      // The page for unknown addresses is shown at any depth, where a relative address leads nowhere.
      paths: { relative: false },
      // Which pages the server makes for each request is in src/params.ts, and the browser asks for that instead of getting the whole list.
      router: { resolution: "server" },
    }),
  ],
  // Given here, even if empty: otherwise Vite may use a PostCSS configuration from a folder above the project.
  css: { postcss: {} },
  // The harness reads in the JSON file how many tests there are.
  test: { include: ["tests/**/*.test.ts"], reporters: ["default", "json"], outputFile: { json: ".harness/tests.json" } },
});
