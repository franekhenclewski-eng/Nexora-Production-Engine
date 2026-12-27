/**
 * The draft briefs of Stage II Part III (tests/draft-briefs.ts) are briefs that the engine accepts, and hold no address outside
 * .example. Telephone numbers and the names of people and businesses are not checked here. What the engine plans for them is not compared with anything: part of it is wrong until their rules exist.
 */
import { readdirSync } from "node:fs";
import { parse } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateBrief } from "../src/brief/schema.js";
import { DRAFT_BRIEFS } from "./draft-briefs.js";

const EXAMPLES = readdirSync(fileURLToPath(new URL("../examples/briefs/", import.meta.url))).map((file) => parse(file).name);

/** Names of a provider and a framework that are written like an address. They are names only when they stand alone. */
const NAMES = ["home.pl", "next.js"];
/** An e-mail address, a web address or a bare host: what stands before the host, the host (a domain or an IPv4 address), a path. */
const ADDRESS =
  /(?<lead>[\p{L}\p{N}._%+-]+@|:\/\/|(?<![\p{L}\p{N}.-]))(?<host>(?:[\p{L}\p{N}-]+\.)+(?:xn--[a-z\d-]+|\p{L}{2,})|\d{1,3}(?:\.\d{1,3}){3})(?![\p{L}\p{N}@-])(?<path>\/?)/giu;
/** The hosts of the addresses in a text that do not end in .example. */
const foreignHosts = (text: string): string[] =>
  [...text.matchAll(ADDRESS)].flatMap(({ groups: { lead = "", host = "", path = "" } = {} }) => {
    const name = host.toLowerCase();
    return name.endsWith(".example") || (NAMES.includes(name) && lead === "" && path === "") ? [] : [name];
  });

describe("draft briefs", () => {
  it("have ids of their own, and none is an example brief already", () => {
    const ids = DRAFT_BRIEFS.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => EXAMPLES.includes(id))).toEqual([]);
  });

  it.each(DRAFT_BRIEFS)("$id is a valid brief", ({ brief }) => {
    const result = validateBrief(brief);
    expect(result.ok ? [] : result.errors).toEqual([]);
  });

  it("hold no address that does not end in .example", () => {
    expect(foreignHosts("https://shop.example/a, jan@shop.example. Hosting: home.pl")).toEqual([]);
    expect(foreignHosts("https://www.example.org/a, jan.k@firma.pl, sklep-żuk.com.")).toEqual(["www.example.org", "firma.pl", "sklep-żuk.com"]);
    expect(foreignHosts("jan.kowalski@shop.example, https://jan.kowalski@shop.example/a")).toEqual([]);
    expect(foreignHosts("jan@home.pl, https://home.pl/~x, home.pl/~x")).toEqual(["home.pl", "home.pl", "home.pl"]);
    expect(foreignHosts("https://firma.xn--p1ai, http://192.0.2.7/")).toEqual(["firma.xn--p1ai", "192.0.2.7"]);
    expect(DRAFT_BRIEFS.flatMap(({ brief }) => foreignHosts(JSON.stringify(brief)))).toEqual([]);
  });
});
