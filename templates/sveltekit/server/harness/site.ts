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
  // The last two are those of a build. Without them Vite sets NODE_ENV to "development", also for the server below. Not "build"
  // itself: where addresses are relative, its base is "./", whatever the path is.
  refuseBasePath((await resolveConfig({}, "serve", "production", "production")).base);
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The built server reads both when it is loaded: its own address, and the variables of src/env.ts. Those that are set
  // already win over the ones in .env: loadEnv() sees to that.
  Object.assign(process.env, loadEnv("production", ".", ""), { ORIGIN: origin });
  const { handler } = (await import(pathToFileURL(resolve("build/handler.js")).href)) as { handler: RequestListener };
  server.on("request", handler);
  // This server answers a built page without the ".html" of its file, unless that belongs to its address.
  const built: string[] = [];
  for (const page of pagesIn("build/prerendered")) {
    // SvelteKit keeps "%25" and the characters that decodeURI() does not decode, such as "%23", escaped in the names of its files.
    const name = page.replace(/%25(?=2[3-6BCF]|3[ABDF]|40)/gi, "%");
    // The check of the links asks every page again, so one that answers under neither address is reported there.
    const address = name.replace(/\.html$/, "");
    built.push((await fetch(origin + address, { method: "HEAD", signal: AbortSignal.timeout(30_000) })).ok ? address : name);
  }
  return { origin, pages: [...built, ...pagesIn("build/client")] };
}
