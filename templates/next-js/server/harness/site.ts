import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import next from "next";
import type { Site } from "./links.ts";

/** What a build writes. */
export const buildFolders = [".next"];

/** Serves the build as `next start` does, but inside this process, and on a port that is free. */
export async function startSite(): Promise<Site> {
  // `next start` sets it too; packages that are not part of the build look at it.
  Object.assign(process.env, { NODE_ENV: "production" });
  const app = next({ dev: false });
  await app.prepare();
  const server = createServer(app.getRequestHandler()).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const { routes } = JSON.parse(readFileSync(".next/prerender-manifest.json", "utf8")) as { routes: object };
  // Next.js keeps its own error pages under names that begin with "_".
  return { origin: `http://127.0.0.1:${port}`, pages: Object.keys(routes).filter((route) => !route.startsWith("/_")) };
}
