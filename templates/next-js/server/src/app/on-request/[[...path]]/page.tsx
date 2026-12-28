import { connection } from "next/server";
import { Content } from "../../../blocks/content.tsx";
import { viewAt } from "./view.ts";

/**
 * The pages that the server makes for each request, the start page too where the whole site is closed, and the page for an address
 * that no page has. next.config.ts leads here, and src/proxy.ts gives the second one its status. It protects nothing: a page that is
 * not for everybody has to check that here.
 */
export default async function Page({ params }: PageProps<"/on-request/[[...path]]">) {
  await connection();
  return <Content view={await viewAt(params)} />;
}
