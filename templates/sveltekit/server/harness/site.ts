import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadEnv, resolveConfig } from "vite";
import type { Site } from "./links.ts";
import { pagesIn, refuseBasePath } from "./pages.ts";

/** What a build writes. */
export const buildFolders = ["build", ".svelte-kit/output"];

/** Runs the server that @sveltejs/adapter-node has written. Another adapter writes another one. */
export async function startSite(): Promise<Site> {
  refuseBasePath((await resolveConfig({}, "serve")).base);
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The built server reads both when it is loaded: its own address, and the variables of src/env.ts.
  Object.assign(process.env, loadEnv("production", ".", ""), { ORIGIN: origin });
  const { handler } = (await import(pathToFileURL(resolve("build/handler.js")).href)) as { handler: RequestListener };
  server.on("request", handler);
  // This server answers a built page without the ".html" of its file.
  const built = pagesIn("build/prerendered").map((page) => page.replace(/\.html$/, ""));
  return { origin, pages: [...built, ...pagesIn("build/client")] };
}
