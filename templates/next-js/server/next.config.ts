import type { NextConfig } from "next";
import { readEnv, requiredEnv } from "./src/env.ts";
import { isMadeOnRequest, partsOf, placesOf } from "./src/structure/addresses.ts";
import { structure } from "./src/structure/pages.ts";

// Next.js reads this file before it decides whether to report usage data.
process.env.NEXT_TELEMETRY_DISABLED = "1";
// And after it has read .env.
readEnv(requiredEnv);

/** The address "index", in which a visitor may have encoded any of the letters: "%69ndex". */
const INDEX = [..."index"].map((letter) => `(?:${letter}|%${letter.charCodeAt(0).toString(16)})`).join("");

const nextConfig: NextConfig = {
  trailingSlash: true,
  // What src/app/[[...path]]/ does not build in advance comes from src/app/on-request/, because two such routes cannot stand at one place.
  rewrites: async () => ({
    beforeFiles: [
      // The address of that folder is that of no page.
      { source: "/on-request/:path*", destination: "/on-request/on-request/:path*/" },
      // Next.js itself takes this one for the start page. No page has it either, nor the address that it gets here. Next.js reads the
      // encoded letters only after these rules.
      { source: `/:path(${INDEX})`, destination: "/on-request/on-request/index/" },
      // With the last rule alone these pages would open, but not when a link of the site asks for them without a new document. The
      // address goes on as it was asked for, because a source also matches it in capital letters.
      ...placesOf(structure)
        .filter(({ page }) => isMadeOnRequest(structure, page))
        // The start page is one of them where the whole site is closed. Its address has no part that a rule could take over.
        .map(({ address }) => (address === "/" ? { source: "/", destination: "/on-request/" } : { source: `/:path(${partsOf(address).join("/")})`, destination: "/on-request/:path/" })),
    ],
    afterFiles: [],
    // Not an address with a dot: that is a file. Nor one below /_next/, where the files of Next.js are. src/proxy.ts sees neither, so
    // the page would come with the status 200.
    fallback: [{ source: "/:path((?!_next/)[^.]+?)", destination: "/on-request/:path/" }],
  }),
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
