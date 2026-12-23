import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Site } from "./links.ts";
import { pagesIn } from "./pages.ts";

/** What a build writes. */
export const buildFolders = ["build", ".svelte-kit/output"];

/** Runs the server that @sveltejs/adapter-node has written. Another adapter writes another one. */
export async function startSite(): Promise<Site> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The built server reads both when it is loaded: its own address, and the variables of src/env.ts.
  process.env.ORIGIN = origin;
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { handler } = (await import(pathToFileURL(resolve("build/handler.js")).href)) as { handler: RequestListener };
  server.on("request", handler);
  return { origin, pages: pagesIn("build/prerendered") };
}
