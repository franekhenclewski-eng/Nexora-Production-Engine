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
  const { handler } = await load<{ handler: RequestListener }>("handler.js");
  server.on("request", handler);
  // The table in which this server looks up the address of a built page: "/about" for about.html, but also "/legal.html".
  const { prerendered_assets: built } = await load<{ prerendered_assets: { entries: [string, { file: string }][] } }>("adapter-node.js");
  // It is decoded there, apart from escapes such as "%23", and the server takes a "%" as it is.
  const pages = built.entries.filter(([, { file }]) => file.endsWith(".html")).map(([address]) => encodeURI(address).replaceAll("%25", "%"));
  return { origin, pages: [...pages, ...pagesIn("build/client")] };
}

async function load<Module>(file: string): Promise<Module> {
  return (await import(pathToFileURL(resolve("build", file)).href)) as Module;
}
