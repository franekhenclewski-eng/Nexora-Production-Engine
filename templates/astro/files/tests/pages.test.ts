import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { describe, expect, it } from "vitest";
import { readPage } from "../harness/links.ts";
import { localePath, textDirection } from "../src/locales.ts";
import NotFound from "../src/pages/404.astro";
import StartPage, { getStaticPaths } from "../src/pages/[...locale]/index.astro";
import { locales, name } from "../src/site.ts";

const container = await AstroContainer.create();

/** The text of every element with this tag, as a browser shows it. */
function texts(html: string, tag: string): string[] {
  const text = (node: DefaultTreeAdapterTypes.Node): string =>
    "value" in node ? node.value : "childNodes" in node ? node.childNodes.map(text).join("") : "";
  const find = (node: DefaultTreeAdapterTypes.Node): string[] => [
    ...(node.nodeName === tag ? [shown(text(node))] : []),
    ...("childNodes" in node ? node.childNodes.flatMap(find) : []),
  ];
  return find(parse(html));
}

function shown(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

describe("the start page", () => {
  it("has the address of its language", () => {
    const paths = getStaticPaths().map(({ params }) => (params.locale === undefined ? "/" : `/${params.locale}/`));
    expect(paths).toEqual(locales.map(localePath));
  });

  it.each(locales)("shows the name of the site and states its language: %s", async (locale) => {
    const html = await container.renderToString(StartPage, { props: { locale }, partial: false });
    expect(html).toContain(`<html lang="${locale}" dir="${textDirection(locale)}">`);
    expect([texts(html, "title"), texts(html, "h1")]).toEqual([[shown(name)], [shown(name)]]);
  });

  it("links every language when there are several, and marks its own", async () => {
    const html = await container.renderToString(StartPage, { props: { locale: locales[0] }, partial: false });
    const linked = [...html.matchAll(/ hreflang="([^"]+)"/g)].map(([, locale]) => locale);
    expect(linked).toEqual(locales.length > 1 ? locales : []);
    if (locales.length > 1) expect(readPage(html).references).toEqual(expect.arrayContaining(locales.map(localePath)));
    expect(html.match(/ aria-current="page"/g) ?? []).toHaveLength(locales.length > 1 ? 1 : 0);
  });
});

it("the page for unknown addresses leads to the start page", async () => {
  const html = await container.renderToString(NotFound, { partial: false });
  expect(texts(html, "h1")).toEqual(["404"]);
  expect(readPage(html).references).toContain("/");
});
