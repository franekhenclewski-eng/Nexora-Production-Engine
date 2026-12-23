import type { Metadata } from "next";
import { SiteDocument } from "../../components/site-document.tsx";
import { defaultLocale, localePath } from "../../locales.ts";
import { locales, name } from "../../site.ts";

export const metadata: Metadata = { title: name, icons: "/favicon.svg" };

/** Any other address is answered by global-not-found.tsx. */
export const dynamicParams = false;

/** One start page per language; the first language has no folder. */
export function generateStaticParams() {
  return locales.map((locale) => ({ path: localePath(locale).split("/").filter(Boolean) }));
}

/** The root layout stands in this folder and not above it, because only here the address, and so the language, is known. */
export default async function Layout({ params, children }: LayoutProps<"/[[...path]]">) {
  const { path = [] } = await params;
  const locale = locales.find((candidate) => localePath(candidate) === ["", ...path, ""].join("/")) ?? defaultLocale;
  return (
    <SiteDocument locale={locale} start>
      {children}
    </SiteDocument>
  );
}
