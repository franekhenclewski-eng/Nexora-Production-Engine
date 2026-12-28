import type { Metadata } from "next";
import type { Frame } from "../structure/view.ts";

/** What stands in the head of a page: its route gives it to Next.js, and SiteDocument draws the rest of the page. */
export const metadataOf = ({ title, head }: Frame): Metadata => ({ title, icons: "/favicon.svg", ...(head.noindex && { robots: { index: false } }) });
