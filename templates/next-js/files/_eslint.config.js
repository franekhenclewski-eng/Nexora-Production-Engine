import js from "@eslint/js";
import next from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([".next/", "out/", ".netlify/", ".vercel/", "next-env.d.ts", ".harness/", "public/"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  next.configs["core-web-vitals"],
  // Their <img> is the same as in every framework. next/image writes other HTML and refuses an SVG, and a static export makes no smaller versions.
  { files: ["src/components/figure.tsx", "src/components/header.tsx"], rules: { "@next/next/no-img-element": "off" } },
);
