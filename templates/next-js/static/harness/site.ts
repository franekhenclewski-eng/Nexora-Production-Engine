import { readFileSync } from "node:fs";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath, serveFolder } from "./pages.ts";

/** What a build writes. */
export const buildFolders = [".next", "out"];

export async function startSite(): Promise<Site> {
  refuseBasePath((JSON.parse(readFileSync(".next/routes-manifest.json", "utf8")) as { basePath: string }).basePath);
  return { origin: await serveFolder("out"), pages: pagesIn("out") };
}
