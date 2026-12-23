import { describe, expect, it } from "vitest";
import { defaultLocale, languageName, localePath, textDirection } from "../src/locales.ts";
import { locales } from "../src/site.ts";

describe("languages", () => {
  it("have an address each, in lower case, with the first one at the root", () => {
    const paths = locales.map(localePath);
    expect(localePath(defaultLocale)).toBe("/");
    expect(new Set(paths).size).toBe(locales.length);
    expect(paths).toEqual(paths.map((path) => path.toLowerCase()));
  });

  it("are named in their own language", () => {
    expect([languageName("pl"), languageName("en")]).toEqual(["polski", "English"]);
  });

  it.each(["ar", "he", "fa", "ur", "az-Arab"])("%s is written from right to left", (locale) => {
    expect(textDirection(locale)).toBe("rtl");
  });

  it.each(["en", "pl", "zh-Hant", "az"])("%s is written from left to right", (locale) => {
    expect(textDirection(locale)).toBe("ltr");
  });
});
