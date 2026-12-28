/// <reference types="vitest/config" />
import { getViteConfig } from "astro/config";

// The harness reads in the JSON file how many tests there are.
export default getViteConfig({ test: { include: ["tests/**/*.test.ts"], reporters: ["default", "json"], outputFile: { json: ".harness/tests.json" } } });
