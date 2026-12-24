import type { Metadata } from "next";
import { SiteDocument } from "../layouts/site-document.tsx";
import { defaultLocale, localePath } from "../locales.ts";
import { name } from "../site.ts";

export const metadata: Metadata = { title: "404", icons: "/favicon.svg" };

/** Answers every address that no page has. No layout stands above it, so it brings its own document. */
export default function NotFound() {
  return (
    <SiteDocument locale={defaultLocale}>
      <h1 className="text-3xl text-balance">404</h1>
      <p>
        <a className="inline-block py-1 underline underline-offset-link hover:no-underline" href={localePath(defaultLocale)}>
          <bdi>{name}</bdi>
        </a>
      </p>
    </SiteDocument>
  );
}
