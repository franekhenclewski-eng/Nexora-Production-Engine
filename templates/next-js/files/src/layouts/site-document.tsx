import type { ReactNode } from "react";
import { Cluster } from "../components/cluster.tsx";
import { Header } from "../components/header.tsx";
import { Link } from "../components/link.tsx";
import { Section } from "../components/section.tsx";
import { Stack } from "../components/stack.tsx";
import "../design/design.css";
import type { Frame } from "../structure/view.ts";

/** The common frame of all pages, from <html> on. Its head comes from the metadata of the route (metadata.ts). */
export function SiteDocument({ view, children }: { view: Frame; children: ReactNode }) {
  const { footer, languages, words, wordsLang } = view;
  return (
    <html lang={view.locale} dir={view.dir}>
      <body className="flex min-h-dvh flex-col">
        <Header {...view.header} />
        <main id="main" className="grow">{children}</main>
        {footer.length + languages.length > 0 && (
          <Section as="footer" tone="muted">
            <Stack>
              {footer.length > 0 && (
                <nav aria-label={words.footerNavigation} lang={wordsLang}>
                  <Cluster as="ul">
                    {footer.map(({ href, label, current }) => (
                      <li key={href}><Link href={href} lang={label.lang} aria-current={current}><bdi>{label.text}</bdi></Link></li>
                    ))}
                  </Cluster>
                </nav>
              )}
              {languages.length > 0 && (
                <nav id={view.languagesId} data-needs={view.languagesNeeds} aria-label={words.languages} lang={wordsLang}>
                  <Cluster as="ul">
                    {languages.map(({ href, locale, name, dir, current }) => (
                      <li key={locale}><Link href={href} hrefLang={locale} lang={locale} dir={dir} aria-current={current ? "page" : undefined}>{name}</Link></li>
                    ))}
                  </Cluster>
                </nav>
              )}
            </Stack>
          </Section>
        )}
      </body>
    </html>
  );
}
