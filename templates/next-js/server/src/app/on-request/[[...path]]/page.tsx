import { connection } from "next/server";
import { Content } from "../../../blocks/content.tsx";
import { viewAt } from "./view.ts";

/**
 * The pages that the server makes for each request, the start page too where the whole site is closed, and the page for an address
 * that no page has. next.config.ts leads here, and src/proxy.ts gives the status 404, or 403 for a page that is closed. What is shown
 * here does not depend on it: view.ts asks itself whether a page may be shown.
 */
export default async function Page({ params }: PageProps<"/on-request/[[...path]]">) {
  await connection();
  return <Content view={await viewAt(params)} />;
}
