/**
 * Planning time of large briefs (docs/architecture/OVERVIEW.md, "Planning time"). The time must grow with the length of
 * the brief, not with its square: a refusal used to read the rest of its feature again. So the same amount of text is
 * planned in short and in long features, on the machine that runs the test: a slow runner does not fail it. Nor does a busy one:
 * what counts is the time of the processor, without that spent waiting for it. The bounds in seconds are far above what is measured.
 */
import { describe, expect, it } from "vitest";
import { welcomeThings, withoutHowMuch } from "../src/analysis/features/refusals.js";
import { namedInSeveralLanguages, splitLanguages, splitLanguagesInside, wantedInAnother } from "../src/analysis/languages.js";
import { buildPlan } from "../src/index.js";
import type { ProjectBrief } from "../src/index.js";

const WANTED = ["blog", "shop", "chat", "newsletter", "booking", "gallery", "map", "forum", "login", "payments", "search", "reviews"];
const REFUSED = WANTED.map((name) => `no ${name}`);
const REFUSED_PL = ["bloga", "sklepu", "czatu", "newslettera", "rezerwacji", "galerii", "mapy", "logowania", "płatności", "wyszukiwarki"].map((name) => `bez ${name}`);
const MIXED = REFUSED.flatMap((text, index) => [text, REFUSED_PL[index % REFUSED_PL.length] ?? "", WANTED[(index + 5) % WANTED.length] ?? ""]);
const PLAIN = ["responsive", "layout", "for", "visitors", "with", "photos", "of", "our", "work", "and", "a", "short", "story"];

const NINE = ["no blog, shop, chat, gallery, map, login, search, booking or newsletter"];

/** A text of at most `length` characters that goes round the words. */
function text(words: readonly string[], separator: string, length: number, start: number): string {
  let result = "";
  for (let index = start; ; index++) {
    const next = `${result}${result === "" ? "" : separator}${words[index % words.length] ?? ""}`;
    if (next.length > length) return result;
    result = next;
  }
}

const brief = (features: string[], more: Partial<ProjectBrief> = {}): ProjectBrief => ({
  project: { name: "Studio", purpose: "Company website" },
  goals: { primaryOutcome: "Enquiries" },
  audience: { primary: "Clients" },
  features,
  ...more,
});
const features = (words: readonly string[], separator: string, count: number, length: number): ProjectBrief =>
  brief(Array.from({ length: count }, (_, index) => `F${index} ${text(words, separator, length - 6, index)}`));

/** The time that the processor has worked for this thread, in milliseconds. Planning runs in it alone and without a pause, so nothing else counts. */
const worked = (): number => {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
};
const planningTime = (of: ProjectBrief): number => {
  const start = worked();
  buildPlan(of);
  return worked() - start;
};

/** The best of three runs of each, in turns, so that nothing that starts in between counts for one of them. */
function bestTimes(first: ProjectBrief, second: ProjectBrief): [number, number] {
  const runs = [1, 2, 3].map(() => [planningTime(first), planningTime(second)] as const);
  return [Math.min(...runs.map((run) => run[0])), Math.min(...runs.map((run) => run[1]))];
}

const CASES: readonly [string, readonly string[], string][] = [
  ["wanted things in a list", WANTED, ", "],
  ["the same refusal again and again", ["no blog"], " "],
  ["refusals with commas", REFUSED, ", "],
  ["refusals without punctuation", REFUSED, " "],
  ["refusals in sentences of their own", REFUSED, ". "],
  ["a long refused list", ["blog", "shop", "chat"], " or no "],
  ["lists of nine refused things", NINE, ". "],
  ["Polish refusals without punctuation", REFUSED_PL, " "],
  ["Polish and English, wanted and refused", MIXED, " "],
  ["Polish and English, wanted and refused, with dashes", MIXED, " - "],
];

describe("planning time", () => {
  it.each(CASES)("grows with the length of a feature: %s", { timeout: 60_000 }, (_, words, separator) => {
    const [short, long] = bestTimes(features(words, separator, 80, 250), features(words, separator, 10, 2000));
    // The same amount of text. With one refusal reading the rest of its feature again, the long form takes twice as long and more.
    expect(long).toBeLessThan(1.6 * short + 50);
  });

  it("grows with the number of features", { timeout: 60_000 }, () => {
    planningTime(features(MIXED, " ", 10, 500));
    const [few, many] = bestTimes(features(MIXED, " ", 20, 500), features(MIXED, " ", 80, 500));
    expect(many).toBeLessThan(8 * few + 300);
  });

  it.each([
    ["the same page again and again", () => "faq, "],
    ["pages and functions", () => "services, prices, contact form, map, gallery and calculator, "],
    ["forms that all differ", (index: number, at: number) => `quote form for w${index}x${at}, `],
  ])("grows with the number of wishes for the start page that list %s", { timeout: 120_000 }, (_, listed) => {
    // Each part of such a list was compared with those of all other lists: 200 features took 90 s.
    const lists = (count: number): ProjectBrief => brief(Array.from({ length: count }, (_, index) => `Homepage: r${index}, ${Array.from({ length: 400 }, (_, at) => listed(index, at)).join("").slice(0, 1900)}`));
    planningTime(lists(10));
    const [few, many] = bestTimes(lists(20), lists(80));
    expect(many).toBeLessThan(8 * few + 300);
  });

  it("grows with the length of the notes", { timeout: 60_000 }, () => {
    const notes = (length: number): ProjectBrief => brief(WANTED, { notes: text(MIXED, ", ", length, 0) });
    planningTime(notes(5000));
    const [short, long] = bestTimes(notes(5000), notes(20_000));
    expect(long).toBeLessThan(8 * short + 300);
  });

  it.each([
    ["marks", "!"],
    ["the word i", "i "],
    ["a word of buying", "buy "],
    ["a waived account", "login no "],
  ])("grows with the length of notes that repeat %s", { timeout: 60_000 }, (_, repeated) => {
    const notes = (length: number): ProjectBrief => brief(["Blog"], { notes: `${repeated.repeat(length).slice(0, length - 1)}x` });
    const [short, long] = bestTimes(notes(5000), notes(20_000));
    // Four times the text. When each mark or word had the row read again, it took nine times as long and more.
    expect(long).toBeLessThan(6 * short + 50);
  });

  it.each([
    ["a refusal", "a place", `No prices${" on website".repeat(170)} x`],
    ["a refusal", "spaces behind the word that gives it up", `Zamiast${" ".repeat(1900)}x`],
    ["a wish", "words of a translator", `Translations${" to document".repeat(24)} 7x`],
    ["a wish", "language codes", `Prices${",AA ".repeat(490)}x`],
    ["a wish", "commas before a language", `Prices${",".repeat(1900)}only x`],
    ["a wish", "refusals behind the languages", `PL/EN${" (we don't need".repeat(130)}x`],
    ["a wish", "refusals behind dashes", `PL / EN${" - no x".repeat(100)}, y`],
    ["a wish", "refusals in brackets", `PL / EN${" (no x".repeat(100)} ()`],
    ["a wish", "refusals behind and", `PL / EN${" and no x".repeat(100)}, y`],
    ["a wish", "refusals behind i", `PL / EN${" bez x i bez y".repeat(60)}, z`],
    ["a wish", "refusals behind a sentence", `We sell bread${" - no ads".repeat(100)}, please`],
    ["a wish", "words that say how much", `Blog${" but optional".repeat(150)}x`],
  ])("%s with a long row of %s is read at once", { timeout: 20_000 }, (_kind, _row, feature) => {
    const twenty = (text: string): ProjectBrief => brief(Array.from({ length: 20 }, (_, index) => `${text}${index}`));
    const [ordinary, long] = bestTimes(twenty("No prices on the website "), twenty(feature));
    // Each further " on website" or " to document" doubled the time: 30 of them took half a minute, and the row of spaces eleven seconds.
    expect(long).toBeLessThan(20 * ordinary + 500);
  });

  it.each<[string, (text: string) => unknown]>([
    ["splitLanguages", splitLanguages],
    ["splitLanguagesInside", splitLanguagesInside],
    ["wantedInAnother", wantedInAnother],
    ["namedInSeveralLanguages", (text) => namedInSeveralLanguages(text, () => false)],
    ["withoutHowMuch", withoutHowMuch],
    ["welcomeThings", welcomeThings],
  ])("%s reads a long row of the same mark once", { timeout: 60_000 }, (_, read) => {
    const best = (text: string): number =>
      Math.min(...[1, 2, 3].map(() => {
        const start = worked();
        read(text);
        return worked() - start;
      }));
    const slow = [" ", "\t", "–", "-", ".", "1", ", ", " - ", ". ", ": ", "( ", ") ", " / ", " and", "\n", " i"].flatMap((mark) =>
      [["Prices", "x"], ["Prices", "only in English"], ["PL/EN", "no x"], ["Prices,", "x"], ["Prices (", "x"], ["Prices", "blog( not required, but nice to have"]].flatMap(([before = "", behind = ""]) => {
        const text = (length: number): string => `${before}${mark.repeat(length / mark.length)}${behind}`;
        // Four times the text. Where the row was read again from each of its marks, it took sixteen times as long.
        const [short, long] = [best(text(10_000)), best(text(40_000))];
        return long < 8 * short + 60 ? [] : [`${JSON.stringify(mark)} before "${behind}": ${Math.round(short)} and ${Math.round(long)} ms`];
      }),
    );
    expect(slow).toEqual([]);
  });

  it("the largest list of ordinary features is planned within five seconds", () => {
    expect(planningTime(features(PLAIN, " ", 200, 2000))).toBeLessThan(5000);
  });

  it.each([
    ["Polish and English without punctuation", MIXED, " "],
    ["lists of nine", NINE, ". "],
  ])("the largest list full of refusals is planned within thirty seconds: %s", { timeout: 60_000 }, (_, words, separator) => {
    expect(planningTime(features(words, separator, 200, 2000))).toBeLessThan(30_000);
  });
});
