import type { Metadata } from "next";
import { metadataOf } from "../../layouts/metadata.ts";
import { SiteDocument } from "../../layouts/site-document.tsx";
import { partsOf } from "../../structure/addresses.ts";
import { places, viewAt } from "./view.ts";

/** No other address is served from here: global-not-found.tsx or, with a server, src/app/on-request/ answers it. */
export const dynamicParams = false;

export function generateStaticParams() {
  return places.map(({ address }) => ({ path: partsOf(address) }));
}

export async function generateMetadata({ params }: LayoutProps<"/[[...path]]">): Promise<Metadata> {
  return metadataOf(await viewAt(params));
}

/** The root layout stands in this folder and not above it, because only here the address, and so the language, is known. */
export default async function Layout({ params, children }: LayoutProps<"/[[...path]]">) {
  return <SiteDocument view={await viewAt(params)}>{children}</SiteDocument>;
}
