import type { Metadata } from "next";
import { Heading } from "../components/heading.tsx";
import { Link } from "../components/link.tsx";
import { Section } from "../components/section.tsx";
import { Stack } from "../components/stack.tsx";
import { SiteDocument } from "../layouts/site-document.tsx";
import { defaultLocale, localePath } from "../locales.ts";
import { name } from "../site.ts";

export const metadata: Metadata = { title: "404", icons: "/favicon.svg" };

/** Answers every address that no page has. No layout stands above it, so it brings its own document. */
export default function NotFound() {
  return (
    <SiteDocument locale={defaultLocale}>
      <Section>
        <Stack>
          <Heading level={1}>404</Heading>
          <p>
            <Link href={localePath(defaultLocale)}>
              <bdi>{name}</bdi>
            </Link>
          </p>
        </Stack>
      </Section>
    </SiteDocument>
  );
}
