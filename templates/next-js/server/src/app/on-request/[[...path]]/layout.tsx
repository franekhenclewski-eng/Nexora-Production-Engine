import type { Metadata } from "next";
import { metadataOf } from "../../../layouts/metadata.ts";
import { SiteDocument } from "../../../layouts/site-document.tsx";
import { viewAt } from "./view.ts";

export async function generateMetadata({ params }: LayoutProps<"/on-request/[[...path]]">): Promise<Metadata> {
  return metadataOf(await viewAt(params));
}

/** A root layout of its own: the one of the pages that are built in advance is not above this folder. */
export default async function Layout({ params, children }: LayoutProps<"/on-request/[[...path]]">) {
  return <SiteDocument view={await viewAt(params)}>{children}</SiteDocument>;
}
