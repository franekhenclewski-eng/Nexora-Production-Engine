import js from "@eslint/js";
import astro from "eslint-plugin-astro";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["dist/", ".astro/", ".netlify/", ".vercel/", ".harness/", "public/"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  astro.configs.recommended,
  {
    files: ["**/*.astro", "**/*.astro/*"],
    // `npm run types` finds unknown names, and it knows those of Astro and of the browser.
    rules: { "no-undef": "off" },
  },
);
