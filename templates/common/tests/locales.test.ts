import { execFileSync } from "node:child_process";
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

  it("are named by the language alone when they have an extension or a part for private use", () => {
    expect([languageName("pl-x-kids"), languageName("en-u-ca-buddhist")]).toEqual(["polski", "English"]);
  });

  it("have an English name where Node knows no other, whatever the language of the computer is", () => {
    const code = `import("./src/locales.ts").then(({ languageName }) => console.log(languageName("csb"), languageName("la")))`;
    for (const LC_ALL of ["en_US.UTF-8", "pl_PL.UTF-8"]) {
      const names = execFileSync(process.execPath, ["-e", code], { encoding: "utf8", env: { ...process.env, LC_ALL } });
      expect(names).toBe("Kashubian Latin\n");
    }
  });

  it.each(["ar", "he", "fa", "ur", "ur-Aran", "az-Arab"])("%s is written from right to left", (locale) => {
    expect(textDirection(locale)).toBe("rtl");
  });

  it.each(["en", "pl", "zh-Hant", "az"])("%s is written from left to right", (locale) => {
    expect(textDirection(locale)).toBe("ltr");
  });
});
