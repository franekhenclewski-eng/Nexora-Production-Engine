import type { Metadata } from "next";
import { SiteDocument } from "../../../layouts/site-document.tsx";
import { viewAt } from "./view.ts";

export async function generateMetadata({ params }: LayoutProps<"/on-request/[...path]">): Promise<Metadata> {
  return { title: (await viewAt(params)).title, icons: "/favicon.svg" };
}

/** A root layout of its own: the one of the pages that are built in advance is not above this folder. */
export default async function Layout({ params, children }: LayoutProps<"/on-request/[...path]">) {
  return <SiteDocument view={await viewAt(params)}>{children}</SiteDocument>;
}
