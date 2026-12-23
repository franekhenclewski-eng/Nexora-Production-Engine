import type { NextConfig } from "next";
import { readEnv, requiredEnv } from "./src/env.ts";

// Next.js reads this file before it decides whether to report usage data.
process.env.NEXT_TELEMETRY_DISABLED = "1";
// And after it has read .env.
readEnv(requiredEnv);

const nextConfig: NextConfig = {
  // Writes plain files into out/, for a host that runs no code of the site. In `next dev`, an unknown address then shows
  // an error of Next.js, not the 404 page.
  output: "export",
  // Resizing pictures needs a server, so next/image shows them as they are.
  images: { unoptimized: true },
  trailingSlash: true,
  // Without these two lines, `next dev` writes into AGENTS.md, and a build started by a coding agent can stop.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // The root layout depends on the address, so the page for unknown addresses needs a file of its own.
    globalNotFound: true,
    // The build checks the types in its own processes. Otherwise it starts tsc apart from them, and tsc goes on running
    // when they are killed. TypeScript 7 will need `true` here.
    useTypeScriptCli: false,
  },
  turbopack: {
    // The project is this folder. Without this line, Next.js looks for lockfiles in the folders above it.
    root: import.meta.dirname,
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"] } },
  },
};

export default nextConfig;
