import type { ReactNode } from "react";
import { Cluster } from "../components/cluster.tsx";
import { Header } from "../components/header.tsx";
import { Link } from "../components/link.tsx";
import { Section } from "../components/section.tsx";
import "../design/design.css";
import { languageName, localePath, textDirection } from "../locales.ts";
import { locales, name } from "../site.ts";

interface Props {
  locale: string;
  /** The page is the start page of its language. */
  start?: boolean;
  children: ReactNode;
}

/** The common frame of all pages, from <html> on. */
export function SiteDocument({ locale, start = false, children }: Props) {
  return (
    <html lang={locale} dir={textDirection(locale)}>
      <body className="flex min-h-dvh flex-col">
        <Header name={name} home={localePath(locale)} />
        <main id="main" className="grow">{children}</main>
        {locales.length > 1 && (
          <Section as="footer" tone="muted">
            <nav>
              <Cluster as="ul">
                {locales.map((other) => (
                  <li key={other}>
                    <Link href={localePath(other)} hrefLang={other} lang={other} dir={textDirection(other)} aria-current={start && other === locale ? "page" : undefined}>
                      {languageName(other)}
                    </Link>
                  </li>
                ))}
              </Cluster>
            </nav>
          </Section>
        )}
      </body>
    </html>
  );
}
