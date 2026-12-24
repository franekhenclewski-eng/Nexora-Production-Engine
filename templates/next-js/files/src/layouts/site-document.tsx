import type { ReactNode } from "react";
import "../design/design.css";
import { languageName, localePath, textDirection } from "../locales.ts";
import { locales } from "../site.ts";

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
        <main className="mx-auto flex w-full max-w-page grow flex-col justify-center gap-6 px-gutter py-section">{children}</main>
        {locales.length > 1 && (
          <nav className="bg-surface-muted">
            <ul className="mx-auto flex w-full max-w-page flex-wrap gap-x-6 gap-y-2 px-gutter py-6">
              {locales.map((other) => (
                <li key={other}>
                  {/* Not next/link: another language is another document. */}
                  <a
                    className="inline-block py-1 underline underline-offset-link hover:no-underline aria-[current]:font-bold aria-[current]:no-underline"
                    href={localePath(other)}
                    hrefLang={other}
                    lang={other}
                    dir={textDirection(other)}
                    aria-current={start && other === locale ? "page" : undefined}
                  >
                    {languageName(other)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </body>
    </html>
  );
}
