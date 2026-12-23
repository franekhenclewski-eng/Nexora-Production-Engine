/**
 * What the wordings of a brief settle on: the host of a hosting text and the provider of an entry. The lists of words
 * behind both readings are covered word by word (tests/fixtures/hosting-and-provider-wordings.yaml).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { providerIdOf } from "../src/dependencies/services.js";
import { providerIds } from "../src/knowledge/providers.js";
import { clientHostId, clientHosting, hostingFit } from "../src/stack/hosting.js";

type Readings = Record<string, string[]>;
type Capability = Parameters<typeof providerIdOf>[1];
const wordings = parse(readFileSync(new URL("./fixtures/hosting-and-provider-wordings.yaml", import.meta.url), "utf8")) as {
  providers: Record<Capability, Readings>;
  hosting: Readings;
  none: string[];
};

const given = (text: string) => ({ text, field: "constraints.hosting" }) as const;
/** The wordings of a table that are not read as it says, with what they are read as. */
const misread = (readings: Readings, read: (text: string) => string | null): string[] =>
  Object.entries(readings).flatMap(([id, texts]) =>
    texts.filter((text) => (read(text) ?? "open") !== id).map((text) => `${text}: ${read(text)}, not ${id}`),
  );

describe("wordings of a brief", () => {
  it.each(Object.entries(wordings.providers) as [Capability, Readings][])(
    "settle on the provider for %s only when they say so",
    (capability, readings) => {
      expect(Object.keys(readings).filter((id) => id !== "open" && !providerIds(capability).includes(id))).toEqual([]);
      expect(misread(readings, (text) => providerIdOf([text], capability))).toEqual([]);
    },
  );

  it("settle on a host only when they name one and nothing else", () => {
    expect(misread(wordings.hosting, (text) => clientHostId(given(text)))).toEqual([]);
  });

  it("name a host they do not settle on, so the plan asks", () => {
    const { open = [] } = wordings.hosting;
    expect(open).not.toHaveLength(0);
    expect(open.filter((text) => hostingFit(given(text), "server", "TypeScript").fit !== "unsettled")).toEqual([]);
  });

  it("may give no hosting", () => {
    const brief = {
      project: { name: "Test", purpose: "Website" },
      goals: { primaryOutcome: "Customers" },
      audience: { primary: "All" },
      features: ["Blog"],
    };
    const hostingOf = (hosting: string) => clientHosting({ ...brief, constraints: { hosting } });
    expect(hostingOf("Vercel")).toBeDefined();
    expect(wordings.none.filter((text) => hostingOf(text) !== undefined)).toEqual([]);
  });
});
