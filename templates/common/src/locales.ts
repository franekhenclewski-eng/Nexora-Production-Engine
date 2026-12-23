import { locales } from "./site.ts";

const [first] = locales;
if (first === undefined) throw new Error("src/site.ts must name at least one language.");

export const defaultLocale: string = first;

/** The address of a language's start page: "/" for the first language, "/pt-br/" for "pt-BR". */
export function localePath(locale: string): string {
  return locale === defaultLocale ? "/" : `/${locale.toLowerCase()}/`;
}

/**
 * The name of a language in that language: "polski", "English"; in English where Node has no data for the language. Call it
 * on the server or during the build only: a browser knows fewer languages, and would write other names over these.
 */
export function languageName(locale: string): string {
  // Without extensions, such as those of "en-u-ca-buddhist": they are not part of the name.
  const { baseName } = new Intl.Locale(locale);
  return new Intl.DisplayNames([baseName, "en"], { type: "language" }).of(baseName) ?? baseName;
}

const RIGHT_TO_LEFT = ["Adlm", "Arab", "Aran", "Hebr", "Mand", "Nkoo", "Rohg", "Samr", "Syrc", "Thaa"];

export function textDirection(locale: string): "ltr" | "rtl" {
  const { script = "" } = new Intl.Locale(locale).maximize();
  return RIGHT_TO_LEFT.includes(script) ? "rtl" : "ltr";
}
