import type { ReactNode } from "react";
import { languageName, localePath, textDirection } from "../locales.ts";
import { locales } from "../site.ts";
import "../styles/global.css";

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
      <body className="flex min-h-dvh flex-col bg-white text-neutral-900 antialiased">
        <main className="mx-auto flex w-full max-w-3xl grow flex-col justify-center gap-6 px-6 py-16">{children}</main>
        {locales.length > 1 && (
          <nav className="mx-auto w-full max-w-3xl px-6 py-8">
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              {locales.map((other) => (
                <li key={other}>
                  {/* Not next/link: another language is another document. */}
                  <a
                    className="inline-block py-1 underline underline-offset-4 aria-[current]:font-semibold aria-[current]:no-underline"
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
