import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["build/", ".svelte-kit/", ".netlify/", ".vercel/", ".harness/", "static/"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  svelte.configs.recommended,
  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    // `npm run types` finds unknown names, and it knows those of the browser.
    rules: { "no-undef": "off" },
  },
  {
    // A component gets a finished address: the page that names it calls resolve(). The check "links" follows each one.
    files: ["src/lib/components/*.svelte"],
    rules: { "svelte/no-navigation-without-resolve": ["error", { ignoreLinks: true }] },
  },
);
