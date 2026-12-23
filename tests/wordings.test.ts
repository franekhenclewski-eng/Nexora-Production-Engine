/**
 * What the wordings of a brief settle on: the host of a hosting text and the provider of an entry. Both are read by
 * nameReader with closed lists of harmless words, so the tests go through those lists word by word.
 */
import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { PROVIDER_WORDS, providerIdOf, ROLE_WORDS } from "../src/dependencies/services.js";
import { KNOWN_HOSTS } from "../src/knowledge/hosting.js";
import { nameReader } from "../src/knowledge/names.js";
import { PROVIDER_TERMS, type ProviderCapability } from "../src/knowledge/providers.js";
import { normalizeText } from "../src/knowledge/text.js";
import { clientHosting, HOSTING_WORDS, NO_HOSTING, readHost, SERVER_WORDS } from "../src/stack/hosting.js";

type Subject = "hosting" | ProviderCapability;
const FIXTURE = new URL("./fixtures/hosting-and-provider-wordings.yaml", import.meta.url);
const { settles, open } = parse(readFileSync(FIXTURE, "utf8")) as {
  settles: Record<Subject, Record<string, string[]>>;
  open: Record<Subject, string[]>;
};
const SUBJECTS = Object.keys(settles) as Subject[];
const CAPABILITIES = SUBJECTS.filter((subject) => subject !== "hosting");

const read = (subject: Subject, text: string): string | null =>
  subject === "hosting" ? readHost(text) : providerIdOf([text], subject);
const settling = (subject: Subject): string[] => Object.values(settles[subject]).flat();
const wordsOf = (texts: readonly string[]): string[] =>
  texts.flatMap((text) => normalizeText(text).split(/[ ,;:()–]+|\.(?= |$)/));
const ROLES = Object.values(ROLE_WORDS);
const HOST_TERMS = KNOWN_HOSTS.flatMap(({ terms, ambiguousTerms = [] }) => [...terms, ...ambiguousTerms]);

describe("wordings of a brief", () => {
  it.each(SUBJECTS)("settle on one name when every other word is harmless: %s", (subject) => {
    for (const [id, texts] of Object.entries(settles[subject])) {
      expect(texts.map((text) => [text, read(subject, text)])).toEqual(texts.map((text) => [text, id]));
    }
  });

  it.each(SUBJECTS)("stay open with any other word, a question or a second name: %s", (subject) => {
    expect(open[subject].filter((text) => read(subject, text) !== null)).toEqual([]);
  });

  it.each(SUBJECTS)("that settle are open with one word more that is not in the lists, before or after: %s", (subject) => {
    const listed = [HOSTING_WORDS, SERVER_WORDS, PROVIDER_WORDS, ...ROLES].flatMap((words) => [...words]);
    const names = [...HOST_TERMS, ...Object.values(PROVIDER_TERMS).flat()].flatMap((term) => term.split(" "));
    const isNamed = (word: string): boolean =>
      names.some((name) => (name.endsWith("*") ? word.startsWith(name.slice(0, -1)) : word === name));
    const others = [...new Set(wordsOf(Object.values(open).flat()))].filter(
      (word) => word !== "" && !listed.includes(word) && !isNamed(word),
    );
    expect(others.length).toBeGreaterThan(150);
    expect(others).toEqual(expect.arrayContaining(["not", "nie", "from", "z", "or", "current", "domain"]));
    const longer = settling(subject).flatMap((text) => others.flatMap((word) => [`${word} ${text}`, `${text}, ${word}`]));
    expect(longer.filter((text) => read(subject, text) !== null)).toEqual([]);
  });

  it("use every harmless word and every spelling of a host", () => {
    // Used beside the name, not in it: without the word the text settles as before.
    const uses = (subject: Subject, word: string): boolean =>
      settling(subject).some((text) => {
        const words = wordsOf([text]);
        return words.includes(word) && read(subject, words.filter((other) => other !== word).join(" ")) !== null;
      });
    const unused = (words: Iterable<string>, subjects: readonly Subject[]): string[] =>
      [...words].filter((word) => !subjects.some((subject) => uses(subject, word)));
    expect(unused([...HOSTING_WORDS, ...SERVER_WORDS], ["hosting"])).toEqual([]);
    expect(unused(PROVIDER_WORDS, CAPABILITIES)).toEqual([]);
    for (const capability of CAPABILITIES) expect(unused(ROLE_WORDS[capability], [capability])).toEqual([]);
    const spelled = (term: string): boolean =>
      settling("hosting").some((text) => nameReader([{ id: "it", terms: [term] }], new Set(wordsOf([text])))(text) !== null);
    expect(HOST_TERMS.filter((term) => !spelled(term))).toEqual([]);
  });

  it("the lists of harmless words stay short, and hold none that can turn a meaning round", () => {
    expect(HOSTING_WORDS.size).toBeLessThanOrEqual(30);
    expect(PROVIDER_WORDS.size + ROLES.reduce((sum, { size }) => sum + size, 0)).toBeLessThanOrEqual(60);
    const turning = "not no nie bez from z ze od to do for dla and i or now current existing new domain ssl site is has own";
    for (const word of turning.split(" ")) {
      expect([HOSTING_WORDS, SERVER_WORDS, PROVIDER_WORDS, ...ROLES].some((words) => words.has(word)), word).toBe(false);
    }
  });

  it("several entries settle on a provider only when each of them does, on the same one", () => {
    expect(providerIdOf(["Stripe", "Online payments via Stripe"], "payments")).toBe("stripe");
    expect(providerIdOf(["Stripe", "Payments, leaving Stripe"], "payments")).toBeNull();
    expect(providerIdOf(["Stripe", "PayU"], "payments")).toBeNull();
    expect(providerIdOf([], "payments")).toBeNull();
  });

  it("give no hosting only as one of a few whole texts", () => {
    const hostingOf = (hosting: string) =>
      clientHosting({
        project: { name: "Test", purpose: "Website" },
        goals: { primaryOutcome: "More" },
        audience: { primary: "All" },
        features: ["Blog"],
        constraints: { hosting },
      });
    const none = [
      ...["None", "no", "n/a", "TBD", "unknown", "any", "Undecided", "Not decided.", "not decided yet", "not sure", "To be decided"],
      ...["To be determined", "no hosting", "No hosting yet", "no preference", "brak", "brak hostingu", "Nie wiem", "jeszcze nie wiem"],
      ...["nie mamy", "nie mamy hostingu", "do ustalenia", "dowolny", "Bez preferencji"],
    ];
    expect(none.map(hostingOf).filter((hosting) => hosting !== undefined)).toEqual([]);
    expect(none).toHaveLength(NO_HOSTING.size);
    for (const hosting of ["we have hosting", "none of the big ones", "no GitHub Pages", "Vercel, nie wiem"]) {
      expect(hostingOf(hosting)).toMatchObject({ text: hosting, hostId: null });
    }
  });

  it("of 2000 characters are read at once", () => {
    // Processor time: other programs of the machine do not count.
    const start = process.cpuUsage();
    for (const part of ["hosting our ", "hosting ", "aws ", "s3 on ", "wlasny ", "(", ".", "- ", "vercel-", "stripe via ", "a, "]) {
      const text = `${part.repeat(2000 / part.length)}x`;
      for (const subject of SUBJECTS) read(subject, text);
      expect(read("hosting", `${text} vercel`)).toBeNull();
    }
    const { user, system } = process.cpuUsage(start);
    expect((user + system) / 1000).toBeLessThan(500);
  });
});
