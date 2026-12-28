import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LIMITATIONS } from "../src/generator/limitations.js";

// NEXORA-RM-1 (docs/roadmap/MASTER-ROADMAP.md) since version 1.2: Stage 0 (closed) and Stages I–V, each open stage with
// measurable exit criteria, a "Depends on" line and Parts that settle those criteria; a Part's detailed tasks live in
// its document under docs/roadmap/stage-<n>/, created when it starts; docs/STATUS.md keeps the current position and its evidence.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROADMAP_PATH = "docs/roadmap/MASTER-ROADMAP.md";
const STATUS_PATH = "docs/STATUS.md";
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const ROADMAP = read(ROADMAP_PATH);
const STATUS = read(STATUS_PATH);
const STAGES = ["0", "I", "II", "III", "IV", "V"] as const;
const OPEN_STAGES = STAGES.filter((s) => s !== "0");
const ROMAN: Record<string, number> = { "0": 0, I: 1, II: 2, III: 3, IV: 4, V: 5 };
/** The bold fields a stage of the roadmap may have; anything else (a task list, say) belongs in a Part document. */
const STAGE_FIELDS = new Set(["Objective:", "Scope", "Boundaries:", "Closed against:", "Exit criteria:", "Depends on:", "Completion outcome:"]);
/** The bold fields a Part has in the roadmap, in order; "Document:" comes first once the Part has started. */
const PART_FIELDS = ["Objective:", "Scope:", "Delivers:", "Complete when:"];

/** Text outside fenced code blocks. */
const withoutFences = (text: string): string => text.replace(/^```[\s\S]*?^```/gm, "");

/** The `### Stage <n> — <name>` headings of the roadmap, in order. */
function stageHeadings(text: string): { numeral: string; title: string }[] {
  return [...text.matchAll(/^### Stage (0|[IVX]+) — (.+)$/gm)].map((m) => ({ numeral: m[1] ?? "", title: m[2] ?? "" }));
}

/** The body of one stage: from the line after its heading to the next heading of level 1 to 3. */
function stageBody(text: string, numeral: string): string {
  const start = text.search(new RegExp(`^### Stage ${numeral} — `, "m"));
  if (start < 0) return "";
  const lineEnd = text.indexOf("\n", start);
  const rest = lineEnd < 0 ? "" : text.slice(lineEnd + 1);
  const end = rest.search(/^#{1,3} /m);
  return end < 0 ? rest : rest.slice(0, end);
}

/** GitHub's heading anchors: lower case, punctuation other than "-" and "_" removed, spaces as "-", "-n" for repeats. */
function anchorsOf(file: string): Set<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  for (const m of withoutFences(readFileSync(file, "utf8")).matchAll(/^#{1,6} (.+?)#*\s*$/gm)) {
    const base = (m[1] ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/ /g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    anchors.add(n === 0 ? base : `${base}-${n}`);
  }
  return anchors;
}

/** Every Markdown link of a file outside fenced code, external ones excluded, resolved against the repository. */
function links(path: string): { href: string; file: string; anchor: string | undefined }[] {
  return [...withoutFences(read(path)).matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)]
    .map((m) => m[1] ?? "")
    .filter((href) => !/^[a-z][a-z0-9+.-]*:/i.test(href))
    .map((href) => {
      const hash = href.indexOf("#");
      const target = decodeURIComponent(hash < 0 ? href : href.slice(0, hash));
      const anchor = hash < 0 ? undefined : decodeURIComponent(href.slice(hash + 1));
      const file =
        target === "" ? join(ROOT, path) : target.startsWith("/") ? join(ROOT, target) : resolve(dirname(join(ROOT, path)), target);
      return { href, file, anchor };
    });
}

/** Every link of a file resolves to a file inside the repository, and every anchor to a heading of its Markdown file. */
function expectLinksResolve(path: string): void {
  for (const { href, file, anchor } of links(path)) {
    expect(relative(ROOT, file).startsWith(".."), `${path}: ${href} leaves the repository`).toBe(false);
    expect(existsSync(file), `${path}: ${href}`).toBe(true);
    if (anchor !== undefined && file.endsWith(".md")) expect([...anchorsOf(file)], `${path}: ${href}`).toContain(anchor);
  }
}

/**
 * The rows of a Part document's Progress table, [PR cell, State cell], in order and with repeats. The section ends at
 * the next level-2 heading or the end of the file, and the cells are found by the header's names, so neither the last
 * row of the file nor a further column is lost.
 */
function progressRows(part: string): [string, string][] {
  const section = part.split(/^## Progress$/m)[1]?.split(/^## /m)[0] ?? "";
  const [header = [], , ...rows] = section
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()));
  const pr = header.indexOf("PR");
  const state = header.indexOf("State");
  if (pr < 0 || state < 0) throw new Error("no Progress table with the columns PR and State");
  return rows.map((cells) => [cells[pr] ?? "", cells[state] ?? ""]);
}

const ROADMAP_DIR = join(ROOT, "docs/roadmap");
const PART_DOCS = readdirSync(ROADMAP_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(join(ROADMAP_DIR, d.name)).map((f) => `docs/roadmap/${d.name}/${f}`));

const ADRS = readdirSync(join(ROOT, "docs/architecture/adr")).map((file) => `docs/architecture/adr/${file}`);

/** The `#### Part <n> — <title>` sections of a stage, in order, with the text below each heading. */
function roadmapParts(numeral: string): { part: string; title: string; body: string }[] {
  return stageBody(ROADMAP, numeral)
    .split(/^(?=#### )/m)
    .slice(1)
    .map((section) => {
      const [heading = "", ...lines] = section.split("\n");
      const m = /^#### Part ([IVX]+) — (.+)$/.exec(heading);
      expect(m, `Stage ${numeral}: ${heading}`).not.toBeNull();
      return { part: m?.[1] ?? "", title: m?.[2] ?? "", body: lines.join("\n") };
    });
}

/** The Parts of a stage that have a document: [numeral, title, path]. Its link names the Part as the heading does. */
function partsOf(numeral: string): { part: string; title: string; path: string }[] {
  return roadmapParts(numeral).flatMap(({ part, title, body }) => {
    const field = /^\*\*Document:\*\* (.+)$/m.exec(body)?.[1];
    if (field === undefined) return [];
    const path = `stage-${ROMAN[numeral]}/PART-${part}.md`;
    expect(field, `Stage ${numeral}, Part ${part}`).toBe(`[Part ${part} — ${title}](${path})`);
    return [{ part, title, path: `docs/roadmap/${path}` }];
  });
}

/** The stage's exit criteria that a Part says it settles; only partly when it settles "part of" one or one "except" something. */
function settledCriteria(body: string): { criterion: number; partial: boolean }[] {
  const condition = (body.split("**Complete when:**")[1] ?? "").replace(/\s+/g, " ");
  return [...condition.matchAll(/\bsettles? ([^.]*)/g)].flatMap((m) =>
    [...(m[1] ?? "").matchAll(/(\bpart of )?\bexit criteri(?:on|a) (\d(?:(?:, | and )\d)*)( except\b)?/g)].flatMap((c) =>
      (c[2]?.match(/\d/g) ?? []).map((d) => ({ criterion: Number(d), partial: c[1] !== undefined || c[3] !== undefined })),
    ),
  );
}

/** STATUS's roadmap position: the current stage, its name, its latest Part and whether that is in progress or complete. */
const POSITION = STATUS.match(
  /^## Roadmap position: `NEXORA-RM-1` Stage (0|[IVX]+) — ([^,(]+?)(?:, Part ([IVX]+) (in progress|complete))? \(/m,
);

/** The state a Part document's own Status field gives; undefined when it gives neither. */
const partState = (part: string): string | undefined => part.match(/^\| Status \| (In progress|Complete)\b/m)?.[1]?.toLowerCase();

/** The text after the heading a pattern matches (whole line), up to the next heading of level 1 to 3; "" without one. */
function sectionOf(text: string, heading: RegExp): string {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) return "";
  const end = lines.findIndex((line, k) => k > start && /^#{1,3} /.test(line));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/** The body rows of the first Markdown table of a text, each a list of trimmed cells. */
function tableRows(text: string): string[][] {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith("|"));
  if (start < 0) return [];
  const end = lines.findIndex((line, k) => k > start && !line.startsWith("|"));
  return lines
    .slice(start + 2, end < 0 ? undefined : end)
    .map((line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()));
}

/** A value still to be filled in: "@@AFTER-MERGE:commit@@", or a name such as "@@MAIN". */
const LEFT_TO_FILL = /@@AFTER-MERGE:[^@]*@@|@@\w*/g;

/**
 * What contradicts a completed Part in its own document: no final engineering report, no phases or completion criteria
 * under the expected headings, a phase that is not done, a completion criterion without a "Yes" in the report, a Progress row that is not merged, or a value still to be filled
 * in after the last merge.
 */
function openPoints(part: string): string[] {
  const rows = progressRows(part).filter(([, state]) => !state.startsWith("Merged on "));
  const allPhases = tableRows(sectionOf(part, /^## Phases$/));
  const phases = allPhases.filter((cells) => !/^Done\b/.test(cells.at(-1) ?? ""));
  const criteria = [...sectionOf(part, /^## Completion criteria$/).matchAll(/^(\d+)\. /gm)].map((m) => m[1] ?? "");
  const report = tableRows(sectionOf(part, /^### \d+\.\d+ Result against the completion criteria$/));
  const met = new Map(report.map((cells) => [cells[0] ?? "", cells.at(-1) ?? ""]));
  return [
    ...(/^## \d+\. Final engineering report$/m.test(part) ? [] : ["no final engineering report"]),
    ...(allPhases.length > 0 ? [] : ["no phases"]),
    ...(criteria.length > 0 ? [] : ["no completion criteria"]),
    ...phases.map((cells) => `phase ${cells[0]}: ${cells.at(-1)}`),
    ...criteria.filter((n) => !/^Yes\b/.test(met.get(n) ?? "")).map((n) => `criterion ${n}: ${met.get(n) ?? "no result"}`),
    ...rows.map(([key, state]) => `${key}: ${state}`),
    ...[...part.matchAll(LEFT_TO_FILL)].map((m) => m[0]),
  ];
}

/**
 * What a text says of the state of its Parts ("Part I is not complete", "its Part II, which …, has started"): the Part,
 * whether the statement is negated, and the state word. A statement ends with its sentence or at the next Part or Stage.
 * Only these plain forms with the state words below are read; other wordings (plural Parts, "no longer", a condition
 * such as "until Part II is complete") are not interpreted.
 */
function partClaims(text: string): { part: string; negated: boolean; word: string; said: string }[] {
  const plain = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]/g, "")
    .replace(/\n(?=\s*\n|#|\s*[-|] |\s*\d+\. )/g, ". ")
    .replace(/\s+/g, " ");
  const word = "(complete|completed|finished|closed|done|in progress|started|begun)\\b";
  // "Part I complete", "Part I (audit), now in progress": the state follows the name without a verb.
  const bare = new RegExp(`^(?: \\([^)]*\\))?,? (?:(not|never) )?(?:(?:now|already) )?${word}`);
  // The negation may stand before "been" ("has not yet been completed") or after it ("has been almost completed").
  const adverb = "(?: now| already| yet| fully)?";
  const verb = new RegExp(
    `\\b(?:is|was|has|has been|remains)(?: still)?(n't| not| never| almost| nearly)?${adverb}(?: been)?${adverb} ${word}`,
  );
  const condition = "(?<!\\b(?:[Uu]ntil|[Oo]nce|[Ww]hen|[Aa]fter|[Bb]efore|[Ii]f|[Uu]nless|[Ww]hether) (?:its |the )?)";
  const statement = new RegExp(`${condition}\\bPart ([IVX]+)\\b((?:(?!\\b(?:Part|Stage) [0IVX]+\\b|[.;:] ).)*)`, "g");
  return [...plain.matchAll(statement)].flatMap((m) => {
    const clause = m[2] ?? "";
    const state = bare.exec(clause) ?? verb.exec(clause);
    return state ? [{ part: m[1] ?? "", negated: state[1] !== undefined, word: state[2] ?? "", said: `Part ${m[1]}${clause}` }] : [];
  });
}

/** STATUS without the sections of the other stages, whose Parts have the same numerals as the given stage's. */
function ownSections(status: string, numeral: string): string {
  const stageOf = (section: string): string | undefined => /^### Stage (0|[IVX]+)\b/.exec(section)?.[1];
  return status
    .split(/\n(?=#{2,3} )/)
    .filter((section) => [undefined, numeral].includes(stageOf(section)))
    .join("\n");
}

/** Whether such a statement fits the state of the Part's document; a Part without a document has not started. */
function claimHolds({ negated, word }: { negated: boolean; word: string }, state: string | undefined): boolean {
  if (word === "in progress") return (state === "in progress") !== negated;
  if (word === "started" || word === "begun") return (state !== undefined) !== negated;
  return (state === "complete") !== negated;
}

/** The Parts a stage has in the roadmap whose document is missing or not complete. */
function openPartsOf(numeral: string): Set<string> {
  const complete = new Set(partsOf(numeral).filter((p) => partState(read(p.path)) === "complete").map((p) => p.part));
  return new Set(roadmapParts(numeral).map(({ part }) => part).filter((part) => !complete.has(part)));
}

/**
 * Whether a criterion's state is unmet, that is, keeps the latest Part from being complete. It is not: "Met"; "Met, counting
 * <how it was read>", which leaves nothing open; "Met, except <one thing>: open until Part <n>…" or exactly "Not met yet:
 * open until Part <n>", both only while that Part is open, so never in a stage whose Parts are all complete; or a value to be
 * filled in after the last merge.
 */
function criterionUnmet(state: string, openParts: ReadonlySet<string>): boolean {
  if (/^@@AFTER-MERGE:|^Met(?:, counting (?!.*\bopen until\b)[^:;]+)?$/.test(state)) return false;
  const settledBy = /^(?:Met, except [^:;]+: open until Part ([IVX]+)\b[^:;]*|Not met yet: open until Part ([IVX]+))$/.exec(state)?.slice(1).find(Boolean);
  return settledBy === undefined || !openParts.has(settledBy);
}

/**
 * The rows of a stage's table of exit criteria ("<n>. <criterion>" first, the state last) that are unmet. A criterion can be
 * left only to an open Part that settles it, or a part of it, in the roadmap's words.
 */
function unmetRows(numeral: string, rows: readonly string[][], openParts: ReadonlySet<string>): string[][] {
  const parts = roadmapParts(numeral).filter(({ part }) => openParts.has(part));
  return rows.filter((cells) => {
    const criterion = Number.parseInt(cells[0] ?? "", 10);
    const settling = parts.filter(({ body }) => settledCriteria(body).some((s) => s.criterion === criterion));
    return criterionUnmet(cells.at(-1) ?? "", new Set(settling.map(({ part }) => part)));
  });
}
const CURRENT = ROMAN[POSITION?.[1] ?? ""] ?? -1;
/** The Part documents of the stages after the given one: a stage has started as soon as one of its Parts has a document. */
const startedAfter = (stage: number, documents: readonly string[]): string[] =>
  documents.filter((path) => Number(/stage-(\d)/.exec(path)?.[1]) > stage);
/**
 * Every Part of the current stage is complete, and so is the stage, whether or not the next one has started. Once it has,
 * STATUS must name it as the current stage (`startedAfter`).
 */
const CURRENT_CLOSED = OPEN_STAGES.some((s) => ROMAN[s] === CURRENT) && openPartsOf(POSITION?.[1] ?? "").size === 0;
/** The stages before the current one, which must be complete, and the current one once all its Parts are. */
const DONE = STAGES.filter((s) => (ROMAN[s] ?? 0) < CURRENT || (CURRENT_CLOSED && ROMAN[s] === CURRENT));

describe("NEXORA-RM-1: stages", () => {
  it("lists Stage 0 and Stages I–V, in order, each once", () => {
    expect(stageHeadings(ROADMAP).map((s) => s.numeral)).toEqual([...STAGES]);
  });

  it("marks complete exactly the stages before STATUS's current stage (Stage 0 at least), and that one once its Parts are", () => {
    expect(CURRENT).toBeGreaterThan(0);
    for (const { numeral, title } of stageHeadings(ROADMAP))
      expect(/\(complete\)/.test(title), `Stage ${numeral}`).toBe((DONE as readonly string[]).includes(numeral));
  });

  it.each([...STAGES])("Stage %s has an objective, a completion outcome and only the known fields", (numeral) => {
    const body = stageBody(ROADMAP, numeral).split(/^#### /m)[0] ?? "";
    expect(body).toMatch(/^\*\*Objective:\*\* \S/m);
    expect(body).toMatch(/^\*\*Completion outcome:\*\* \S/m);
    for (const m of body.matchAll(/^\*\*([^*]+)\*\*/gm)) expect(STAGE_FIELDS, `Stage ${numeral}: **${m[1]}**`).toContain(m[1]);
  });

  it.each(DONE)("complete Stage %s records what it was closed against", (numeral) => {
    expect(stageBody(ROADMAP, numeral)).toMatch(/^\*\*Closed against:\*\* \S/m);
    expect([...openPartsOf(numeral)], `Stage ${numeral}: Parts that are not complete`).toEqual([]);
  });

  it.each(OPEN_STAGES)("Stage %s has 2–4 numbered exit criteria", (numeral) => {
    const criteria = stageBody(ROADMAP, numeral).split("**Exit criteria:**")[1]?.split(/\n\*\*/)[0] ?? "";
    const items = criteria.match(/^\d+\. /gm) ?? [];
    expect(items.length, `Stage ${numeral}`).toBeGreaterThanOrEqual(2);
    expect(items.length, `Stage ${numeral}`).toBeLessThanOrEqual(4);
  });

  it.each(OPEN_STAGES)("Stage %s depends on the stage before it", (numeral) => {
    const line = stageBody(ROADMAP, numeral).match(/^\*\*Depends on:\*\* (.+)$/m)?.[1] ?? "";
    expect(line, `Stage ${numeral}`).toMatch(new RegExp(`^Stage ${STAGES[(ROMAN[numeral] ?? 0) - 1]}\\b`));
  });

  it.each(OPEN_STAGES)("Stage %s is divided into Parts, numbered in order, each with exactly the fields of a Part", (numeral) => {
    const parts = roadmapParts(numeral);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts.map(({ part }) => ROMAN[part])).toEqual(parts.map((_, k) => k + 1));
    expect(new Set(parts.map(({ title }) => title)).size).toBe(parts.length);
    for (const { part, body } of parts) {
      const fields = [...body.matchAll(/^\*\*([^*]+)\*\*(?=\s+(?!\*\*|#)\S)/gm)].map((m) => m[1]);
      expect(fields.filter((field) => field !== "Document:"), `Stage ${numeral}, Part ${part}`).toEqual(PART_FIELDS);
      expect(fields.indexOf("Document:"), `Stage ${numeral}, Part ${part}: Document: comes first`).toBeLessThanOrEqual(0);
    }
  });

  it.each(OPEN_STAGES)("each exit criterion of Stage %s is settled by its Parts, in full or by at least two of them in part, and no Part settles another", (numeral) => {
    const criteria = stageBody(ROADMAP, numeral).split("**Exit criteria:**")[1]?.split(/\n\*\*/)[0] ?? "";
    const numbers = [...criteria.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    const settled = roadmapParts(numeral).flatMap(({ body }) => settledCriteria(body));
    expect([...new Set(settled.map((s) => s.criterion))].sort()).toEqual(numbers);
    for (const n of numbers) {
      const own = settled.filter((s) => s.criterion === n);
      expect(own.some((s) => !s.partial) || own.length >= 2, `Stage ${numeral}: exit criterion ${n} is settled only in part`).toBe(true);
    }
  });

  it("reads the criteria a Part settles, not those it only mentions", () => {
    const part = (condition: string): string[] =>
      settledCriteria(`**Complete when:** ${condition}`).map((s) => `${s.criterion}${s.partial ? " in part" : ""}`);
    expect(part("It settles exit criteria 1, 2 and 3, and\nexit criterion 4 except the contract.")).toEqual(["1", "2", "3", "4 in part"]);
    expect(part("It settles exit criterion 3 and the remaining part of exit\ncriterion 1.")).toEqual(["3", "1 in part"]);
    expect(part("Every check of exit criterion 2 runs. It settles exit criterion 1.")).toEqual(["1"]);
    expect(part("The checks of exit criterion 2 pass.")).toEqual([]);
  });

  it("the overview lists every stage under its name with its number of Parts", () => {
    const overview = tableRows(sectionOf(ROADMAP, /^## 3\. Master Roadmap$/));
    expect(overview.map(([stage, parts]) => [stage, parts])).toEqual(
      stageHeadings(ROADMAP).map(({ numeral, title }) => {
        const count = roadmapParts(numeral).length;
        return [`${numeral} — ${title.replace(/\s*\(complete\)$/, "")}`, count === 0 ? "—" : String(count)];
      }),
    );
  });

  it("keeps Part-level detail out of the roadmap: no audit IDs, plan items or ledger entries", () => {
    expect(ROADMAP).not.toMatch(/\bNX-AUD-\d{3}\b|\bP\d{1,2}\b|\bGF-\d{4}\b/);
    // Nor their bare forms, as Part documents write them ("059", "0047"): a number with a leading zero that is not part
    // of a prefixed identifier (ADR-0001 is stage-level architecture and may be cited).
    expect(ROADMAP).not.toMatch(/(?<![\w-])0\d{2,3}\b/);
  });

  it("Stage III's Lighthouse budgets are the workflow catalog's", () => {
    const catalog = read("workflows/catalog/performance-optimization.yaml").match(
      /Lighthouse: performance >= (\d+), accessibility >= (\d+), SEO >= (\d+)/,
    );
    expect(catalog).not.toBeNull();
    const [, performance, accessibility, seo] = catalog ?? [];
    expect(stageBody(ROADMAP, "III").replace(/\s+/g, " ")).toContain(
      `Lighthouse budgets of the workflow catalog (performance at least ${performance}, accessibility at least ${accessibility}, SEO at least ${seo})`,
    );
  });

  it("states the version in the header and records it, with the same date, last in the revision history", () => {
    const header = ROADMAP.match(/^\| Version +\| (\d+)\.(\d+) — [^(|]*\((\d{4}-\d{2}-\d{2})/m);
    const history = [...ROADMAP.matchAll(/^\|\s*(\d+)\.(\d+)\s*\|\s*(\d{4}-\d{2}-\d{2})\s*\|\s*\S/gm)].map((m) => ({
      version: [Number(m[1]), Number(m[2])] as const,
      date: m[3] ?? "",
    }));
    expect(header).not.toBeNull();
    expect(history.length).toBeGreaterThan(0);
    const last = history.at(-1);
    expect(last?.version).toEqual([Number(header?.[1]), Number(header?.[2])]);
    expect(last?.date).toBe(header?.[3]);
    for (let k = 1; k < history.length; k++) {
      const [a, b] = [history[k - 1], history[k]];
      const increases = (b?.version[0] ?? 0) > (a?.version[0] ?? 0) || (b?.version[0] === a?.version[0] && (b?.version[1] ?? 0) > (a?.version[1] ?? 0));
      expect(increases, `revision ${b?.version.join(".")} after ${a?.version.join(".")}`).toBe(true);
      expect((b?.date ?? "") >= (a?.date ?? "")).toBe(true);
    }
    // STATUS names the same version and date.
    expect(STATUS).toContain(`version ${header?.[1]}.${header?.[2]} since ${header?.[3]}`);
  });
});

describe("NEXORA-RM-1: Part documents", () => {
  it("states where Part documents live", () => {
    expect(ROADMAP).toMatch(/`docs\/roadmap\/stage-<n>\/PART-<x>\.md`/);
  });

  it("has every Stage and Part to which the generator leaves something that a project lacks", () => {
    const places = new Set(Object.values(LIMITATIONS).flatMap(({ planned }) => planned ?? []));
    expect(places.size).toBeGreaterThan(0);
    for (const place of places) {
      const [, stage = "", part] = /^Stage ([IVX]+)(?:, Part ([IVX]+))?$/.exec(place) ?? [];
      expect(OPEN_STAGES, place).toContain(stage);
      if (part !== undefined) expect(roadmapParts(stage).map((one) => one.part), place).toContain(part);
    }
  });

  it("docs/roadmap holds only the roadmap and stage folders of Part documents", () => {
    for (const entry of readdirSync(ROADMAP_DIR, { withFileTypes: true }))
      expect(entry.isDirectory() ? /^stage-[1-5]$/.test(entry.name) : entry.name === "MASTER-ROADMAP.md", entry.name).toBe(true);
    for (const path of PART_DOCS) expect(path).toMatch(/^docs\/roadmap\/stage-[1-5]\/PART-[IVX]+\.md$/);
  });

  it("every Part document is linked from its stage under its own title, and every linked Part exists", () => {
    const linked = STAGES.flatMap((numeral) => partsOf(numeral));
    expect(linked.length).toBeGreaterThan(0);
    for (const { part, title, path } of linked) {
      expect(existsSync(join(ROOT, path)), path).toBe(true);
      expect(read(path).split("\n")[0], path).toMatch(new RegExp(`^# NEXORA — Stage [IVX]+, Part ${part}: ${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
    }
    expect([...PART_DOCS].sort()).toEqual(linked.map((l) => l.path).sort());
  });

  it.each(PART_DOCS)("%s names its stage in its title, and its links and anchors resolve", (path) => {
    const stage = Number(path.match(/stage-(\d+)\//)?.[1]);
    const numeral = STAGES.find((s) => ROMAN[s] === stage);
    expect(read(path).split("\n")[0]).toMatch(new RegExp(`^# NEXORA — Stage ${numeral}, Part [IVX]+: `));
    expectLinksResolve(path);
  });
});

describe("docs/roadmap/stage-1/PART-I.md: every audit finding is classified", () => {
  const PART = read("docs/roadmap/stage-1/PART-I.md");
  const section = (from: string, to: string): string => PART.slice(PART.indexOf(from), PART.indexOf(to));
  const register = section("\n## 2. ", "\n## 3. ");
  const plan = section("\n## 3. ", "\n## 4. ");
  const ids = [...register.matchAll(/^\| (\d{3}) \|/gm)].map((m) => m[1] ?? "");

  it("the register holds NX-AUD-001 to NX-AUD-080, each once", () => {
    expect(ids).toEqual(Array.from({ length: 80 }, (_, k) => String(k + 1).padStart(3, "0")));
  });

  // Only the places that classify a finding count: a PR bullet's text after its title (its list and its "Also …"
  // notes; the later-stage part of such a finding still needs its deferred row), a user-action bullet's lead, a
  // deferred row's first cell. A mention elsewhere in §3 (the constraints, a reason) classifies nothing.
  const idsIn = (text: string): string[] => [...text.matchAll(/\b(\d{3})\b/g)].map((m) => m[1] ?? "");
  // A bullet's continuation lines (indented) belong to it.
  const bullets = plan.replace(/\n {2}(?=\S)/g, " ").split("\n");
  const prIds = bullets
    .filter((line) => /^- \*\*P\d+ `/.test(line))
    .flatMap((line) => idsIn(line.slice(line.indexOf("**:") + 3)));
  const userActions = plan.slice(plan.indexOf("**User actions"), plan.indexOf("**Deferred"));
  const userActionBullets = userActions
    .replace(/\n {2}(?=\S)/g, " ")
    .split("\n")
    .filter((line) => /^- \d{3}\b/.test(line));
  const userIds = userActionBullets.flatMap((line) => idsIn(line.split(":")[0] ?? ""));
  const deferredRows = plan
    .slice(plan.indexOf("**Deferred"))
    .split("\n")
    .filter((line) => /^\| \d{3} /.test(line));
  const deferredIds = deferredRows.flatMap((row) => idsIn(row.split("|")[1] ?? ""));

  it("each finding is in a PR of the plan, a user action or the deferred table (Stage I exit criterion 2)", () => {
    const classified = new Set([...prIds, ...userIds, ...deferredIds]);
    expect(prIds.length).toBeGreaterThan(0);
    // "No change" is none of criterion 2's outcomes: such a finding belongs in the deferred table as a known limitation.
    // An ID marked so in its own clause counts ("074: no change", "076 (stale count: no change)"), wrapped lines
    // joined; "no change to the gate file" in another clause of the bullet does not. "Unchanged" counts only right
    // after the ID ("074: unchanged"): elsewhere in a clause it describes something else ("golden plans stay unchanged").
    const noChange = /\b\d{3}\b(?:[^;,.]*?\b(?:no changes?|left as is|kept as is)\b|\s*(?::|\(|—|-)\s*unchanged\b)/i;
    const classifying = [...bullets.filter((line) => /^- \*\*P\d+ `/.test(line)), ...userActionBullets];
    expect(classifying.filter((line) => noChange.test(line))).toEqual([]);
    expect(ids.filter((id) => !classified.has(id))).toEqual([]);
  });

  it("each finding of later-stage scope (L) has its row in the deferred table, whatever a PR does now", () => {
    // A PR may take up the doc part of such a finding ("Also the doc-only parts of 029 …"); its later-stage part stays
    // classified only by its deferred row.
    const later = [...register.matchAll(/^\| (\d{3}) \|[^|\n]*\|[^|\n]*\|\s*L\b[^|\n]*\|/gm)].map((m) => m[1] ?? "");
    expect(later.length).toBeGreaterThan(0);
    expect(later.filter((id) => !deferredIds.includes(id))).toEqual([]);
  });

  it("each deferred item names one later stage or is a known limitation", () => {
    expect(deferredRows.length).toBeGreaterThan(0);
    for (const row of deferredRows)
      expect(row.split("|")[2]?.trim(), row).toMatch(/^(?:Stage (?:II|III|IV|V)|Known limitation)$/);
  });

  it("each remainder without an NX-AUD ID names one later stage or is a known limitation, too", () => {
    const rows = plan
      .slice(plan.indexOf("**Remainders without"))
      .split("\n")
      .filter((line) => line.startsWith("|"))
      .slice(2);
    expect(plan).toContain("**Remainders without");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.split("|")[2]?.trim(), row).toMatch(/^(?:Stage (?:II|III|IV|V)|Known limitation)$/);
  });

  it("each finding of Part I's scope (P or D) says which package applied it, or is a user action", () => {
    const own = register.split("\n").filter((line) => /^\| \d{3} \|[^|]*\|[^|]*\| [PD]\b/.test(line));
    expect(own.length).toBeGreaterThan(50);
    const unmarked = own.filter((line) => !/\bApplied in P\d+\b/.test(line) && !/^(?:\|[^|]*){3}\| P \(user action\) \|/.test(line));
    expect(unmarked.map((line) => line.slice(0, 80))).toEqual([]);
  });

  // The readiness tables: §1 is the baseline; §6.3 repeats its components in the same order and adds the new ones.
  const STATUSES = ["PRODUCTION-READY", "RWDL", "NEEDS IMPROVEMENT", "NOT IMPLEMENTED", "BLOCKED"] as const;
  const level = (status: string): string => status.replace(/ \(first assessed .*\)$/, "");
  const baseline = tableRows(sectionOf(PART, /^## 1\. Readiness matrix/)).map(([name = "", status = ""]) => ({ name, status: level(status) }));
  const readiness = sectionOf(PART, /^### 6\.3 Component readiness now$/);
  const now = tableRows(readiness.slice(readiness.indexOf("\n| Component |") + 1)).map(
    ([name = "", was = "", status = "", , remaining = ""]) => ({ name, was, status, remaining }),
  );
  const [same, added] = [now.slice(0, baseline.length), now.slice(baseline.length)];
  const count = (rows: { status: string }[], status: string): number => rows.filter((row) => row.status === status).length;

  it("the report re-assesses every baseline component, and its summary counts the rows", () => {
    expect(baseline.length).toBeGreaterThan(0);
    expect(same.map(({ name, was }) => ({ name, status: was }))).toEqual(baseline);
    expect(added.filter((row) => row.was !== "— (new)")).toEqual([]);
    for (const row of now) expect(STATUSES as readonly string[], row.name).toContain(row.status);
    expect(tableRows(readiness)).toEqual(STATUSES.map((s) => [s, count(baseline, s), count(same, s), count(added, s)].map(String)));
  });

  it("each component that is not production-ready names a stage, a user action or a known limitation (exit criterion 3)", () => {
    const names = /\bStage (?:I|II|III|IV|V)\b|known limitation|user action/i;
    const silent = now.filter((row) => row.status !== "PRODUCTION-READY" && !names.test(row.remaining));
    expect(silent.map((row) => `${row.name}: ${row.remaining}`)).toEqual([]);
  });

  it("the report and STATUS give the real counts of findings and components", () => {
    const scopes = [...register.matchAll(/^\| \d{3} \|(?:[^|\n]|\\\|)*\|[^|\n]*\| ([PDL])\b( \(user action\))?/gm)];
    const own = scopes.filter((m) => m[1] !== "L" && m[2] === undefined).length;
    const later = scopes.filter((m) => m[1] === "L").length;
    expect([scopes.length, own + later + 1]).toEqual([ids.length, ids.length]);
    expect(PART.replace(/\s+/g, " ")).toContain(`${own} are applied, 1 is a user action (005) and ${later} are deferred`);
    const status = STATUS.replace(/\s+/g, " ");
    expect(status).toContain(`applied ${own} of them; 005 is a user action, and ${later} are deferred`);
    const n = (s: (typeof STATUSES)[number]): string => String(count(same, s));
    const before = (s: (typeof STATUSES)[number]): string => String(count(baseline, s));
    expect(status).toContain(
      `Of the ${baseline.length} components ${n("PRODUCTION-READY")} are now production-ready (${before("PRODUCTION-READY")} before), ` +
        `${n("RWDL")} ready with documented limitations (${before("RWDL")}), ${n("NEEDS IMPROVEMENT")} need improvement (${before("NEEDS IMPROVEMENT")}), ` +
        `${n("NOT IMPLEMENTED")} are not implemented (${before("NOT IMPLEMENTED")};`,
    );
    expect(status).toContain(`and ${n("BLOCKED")} is blocked`);
  });

  it("no finding or matrix row is assigned to a range of stages", () => {
    expect(PART).not.toMatch(/Stages? (?:I|II|III|IV|V)\s*(?:\/|–|-)\s*(?:I|II|III|IV|V)\b(?! area)/);
  });
});

describe("docs/STATUS.md and NEXORA-RM-1 agree", () => {
  const position = POSITION;
  // Every stage heading of STATUS, parsed strictly: one that does not read "<name>: complete|in progress[ (…)]" fails.
  // Any heading that names a stage, whatever its punctuation, except the "Stage <n> assessment" sections.
  const headingLines = STATUS.split("\n").filter((line) => /^#{2,4} Stage (0|[IVX]+)(?![IVX\w])(?! assessment\b)/.test(line));
  const headings = headingLines.map((line) => {
    const m = line.match(/^### Stage (0|[IVX]+) — (.+?): (complete|in progress)(?: \(.*\))?$/);
    return { line, numeral: m?.[1] ?? "", title: m?.[2] ?? "", state: m?.[3] ?? "" };
  });
  const roadmapTitle = (numeral: string): string =>
    (stageHeadings(ROADMAP).find((s) => s.numeral === numeral)?.title ?? "").replace(/\s*\(complete\)$/, "").trim();

  it("the roadmap position names an open stage of the roadmap, under its own name", () => {
    expect(position).not.toBeNull();
    expect(OPEN_STAGES as readonly string[]).toContain(position?.[1]);
    expect(position?.[2]?.trim()).toBe(roadmapTitle(position?.[1] ?? ""));
  });

  it("no stage after the one the roadmap position names has started", () => {
    expect(startedAfter(CURRENT, PART_DOCS)).toEqual([]);
    const next = "docs/roadmap/stage-2/PART-I.md";
    expect(startedAfter(1, ["docs/roadmap/stage-1/PART-II.md", next])).toEqual([next]);
    expect(startedAfter(2, [next])).toEqual([]);
  });

  it("a stage with Part documents is reported with its latest Part, in the state that Part gives itself, and a link", () => {
    const numeral = position?.[1] ?? "";
    const parts = partsOf(numeral);
    if (parts.length === 0) {
      expect(position?.[3]).toBeUndefined();
      return;
    }
    expect(position?.[3]).toBe(parts.at(-1)?.part);
    expect(STATUS).toContain(`](roadmap/stage-${ROMAN[numeral]}/PART-${position?.[3]}.md)`);
    // Parts follow each other: none before the latest is left out, and each of those is complete.
    expect(parts.map((p) => p.part)).toEqual(roadmapParts(numeral).slice(0, parts.length).map((p) => p.part));
    expect(parts.map((p) => partState(read(p.path)))).toEqual(parts.map((_, k) => (k < parts.length - 1 ? "complete" : position?.[4])));
  });

  it("STATUS's plain statements about a Part of the current stage agree with that Part's document; a Part without one has not started", () => {
    const states = new Map(partsOf(position?.[1] ?? "").map((p) => [p.part, partState(read(p.path))]));
    const claims = partClaims(ownSections(STATUS, position?.[1] ?? ""));
    // The position heading states the latest Part's state, so a stage with Part documents has at least one statement.
    if (states.size > 0) expect(claims.length).toBeGreaterThan(0);
    expect(claims.filter((claim) => !claimHolds(claim, states.get(claim.part))).map((claim) => claim.said)).toEqual([]);
  });

  it("reads negated and distant statements about a Part, too", () => {
    const wrong = (text: string): number =>
      partClaims(text).filter((claim) => !claimHolds(claim, claim.part === "I" ? "complete" : undefined)).length;
    expect(wrong("Its Part I ([`PART-I.md`](x/PART-I.md)) is complete, and its Part II, which the user\nhas defined, is next and has not started.")).toBe(0);
    expect(wrong("### Stage I: in progress (Part I complete, Part II next)")).toBe(0);
    expect(wrong("Stage I stays open until Part II is complete. Once Part II is complete, it closes.")).toBe(0);
    const later = "Opening text.\n\n### Stage I: complete (Part I complete, Part II complete)\n\n### Stage II: in progress (Part II has started)";
    expect(wrong(later)).toBe(2);
    expect(ownSections(later, "II")).not.toContain("Stage I:");
    expect(wrong(ownSections(later, "I"))).toBe(1);
    for (const text of [
      "Part I is not complete.",
      "**Part I** (audit) is in progress",
      "Part I has not started",
      "its Part II, which the user has defined, is next and has started.",
      "Part II is complete",
      "Part II in progress",
      "Part I is still in progress.",
      "Part I remains in progress.",
      "Part I is almost complete.",
      "Part I isn't complete",
      "Part I is still not complete.",
      "Part I has not been completed.",
      "Part I has not yet been fully completed.",
      "Part I hasn't been finished",
      "Part I has never been closed.",
      "Part II has already been started.",
    ])
      expect(wrong(text), text).toBe(1);
  });

  it("STATUS checks every exit criterion of the current stage in the roadmap's words; once its latest Part is complete, none is unmet unless it names a later Part that settles it", () => {
    const numeral = position?.[1] ?? "";
    const body = stageBody(ROADMAP, numeral).split("**Exit criteria:**")[1]?.split(/\n\*\*/)[0] ?? "";
    const criteria = body.split(/\n(?=\d+\. )/).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
    const start = STATUS.indexOf(`**Check of the Stage ${numeral} exit criteria**`);
    if (position?.[4] !== "complete" && start < 0) return;
    expect(start).toBeGreaterThan(0);
    const rows = tableRows(STATUS.slice(start));
    expect(rows.map((cells) => cells[0])).toEqual(criteria);
    if (position?.[4] !== "complete") return;
    // A value still to be filled in after the last merge is reported by the test of the completed Part.
    expect(unmetRows(numeral, rows, openPartsOf(numeral))).toEqual([]);
  });

  it("a criterion can be left only to the Part that settles it, not to any open one", () => {
    // In the roadmap, Part I of Stage II settles criterion 3, Part III criterion 2 and Part IV criterion 1.
    const later = new Set(["II", "III", "IV"]);
    const right = [["1. a", "Met, except b: open until Part IV"], ["2. a", "Not met yet: open until Part III"], ["3. a", "Met"]];
    expect(unmetRows("II", right, later)).toEqual([]);
    const wrong = [["1. a", "Met, except b: open until Part II"], ["2. a", "Not met yet: open until Part II"], ["3. a", "Not met yet: open until Part II"]];
    expect(unmetRows("II", wrong, later)).toEqual(wrong);
  });

  it("a complete stage has only criteria that are met: with all its Parts closed, none can be left to a later Part", () => {
    for (const numeral of DONE) {
      const start = STATUS.indexOf(`**Check of the Stage ${numeral} exit criteria**`);
      if (start < 0) {
        // Only Stage 0 was closed without such a table: its evidence is of another form.
        expect(numeral).toBe("0");
        continue;
      }
      const states = tableRows(STATUS.slice(start)).map((cells) => cells.at(-1) ?? "");
      expect(states.length, `Stage ${numeral}`).toBeGreaterThan(0);
      expect(states.filter((state) => criterionUnmet(state, new Set())), `Stage ${numeral}`).toEqual([]);
    }
  });

  it("a criterion is met without a qualification, or left, in part or as a whole, to a Part that is still open", () => {
    const open = 'Met, except "that Stage II can consume": open until Part II\'s verdict on the contract';
    const notYet = "Not met yet: open until Part II";
    for (const state of ["Met", "Met, counting a known limitation as a remaining finding", open, notYet])
      expect(criterionUnmet(state, new Set(["II"])), state).toBe(false);
    for (const state of [open, notYet]) {
      expect(criterionUnmet(state, new Set(["III"])), `${state}, which is closed`).toBe(true);
      expect(criterionUnmet(state, new Set()), `${state}, in a stage whose Parts are all closed`).toBe(true);
    }
    for (const state of [
      "Not met",
      "Not met yet",
      "Not met: open until Part II",
      "Not met yet, open until Part II",
      "Not met yet: open until Part II or III",
      "Not met yet: open until Part IX",
      "Not met yet: open until a later Part",
      "Met, counting the ledger: open until Part II",
      "Met, counting the ledger, open until Part II",
      "Met in part",
      "Met, but the ledger has two open entries",
      "Met, with the exception of the plan contract",
      "Met, except the report",
      "Met, except the golden plans, which fail; the contract is open until Part II",
      "Met, except the contract: open until Part IX",
    ])
      expect(criterionUnmet(state, new Set(["II"])), state).toBe(true);
  });

  it("a Part that calls itself complete has its report, only merged packages and no value left to fill in", () => {
    for (const path of PART_DOCS) {
      const part = read(path);
      expect(partState(part), `${path}: Status is neither "In progress" nor "Complete"`).toBeDefined();
      if (partState(part) !== "complete") continue;
      expect(openPoints(part), path).toEqual([]);
      if (path.startsWith(`docs/roadmap/stage-${CURRENT}/`)) expect(STATUS.match(LEFT_TO_FILL) ?? [], STATUS_PATH).toEqual([]);
    }
  });

  it("a complete Part is refused without its report, with an unmerged package or with a value left to fill in", () => {
    const done = [
      "| Status | Complete. |\n\n## Progress\n\n| PR | State |\n| --- | --- |\n| #1 | Merged on 2026-01-01 (abcdef0) |\n",
      "## Phases\n\n| Phase | State |\n|---|---|\n| A | Done: all |\n",
      "## Completion criteria\n\n1. Verified.\n",
      "## 6. Final engineering report\n",
      "### 6.1 Result against the completion criteria\n\n| # | Met |\n|---|---|\n| 1 | Yes, with a limit |\n",
    ].join("\n");
    expect(partState(done)).toBe("complete");
    expect(openPoints(done)).toEqual([]);
    expect(openPoints(done.replace("## 6. Final engineering report", ""))).toEqual(["no final engineering report"]);
    expect(openPoints(done.replace("Merged on 2026-01-01 (abcdef0)", "In progress"))).toEqual(["#1: In progress"]);
    expect(openPoints(`${done}\n@@AFTER-MERGE:commit@@ and #@@PR3 (@@MERGE3)`)).toEqual(["@@AFTER-MERGE:commit@@", "@@PR3", "@@MERGE3"]);
    expect(partState(done.replace("Complete.", "Nearly complete"))).toBeUndefined();
    expect(openPoints(done.replace("Done: all", "In progress"))).toEqual(["phase A: In progress"]);
    expect(openPoints(done.replace("Yes, with a limit", "No"))).toEqual(["criterion 1: No"]);
    expect(openPoints(done.replace("| 1 | Yes, with a limit |\n", ""))).toEqual(["criterion 1: no result"]);
    expect(openPoints(done.replace("## Phases", "## Stages"))).toEqual(["no phases"]);
    expect(openPoints(done.replace("## Completion criteria", "## Completion criteria of Part I"))).toEqual(["no completion criteria"]);
  });

  it("each stage heading of STATUS uses the roadmap's name; complete exactly when the roadmap says so; only the current stage in progress, until it is complete", () => {
    expect(headings.length).toBeGreaterThan(0);
    expect(new Set(headings.map((h) => h.numeral)).size).toBe(headings.length);
    for (const { line, numeral, title, state } of headings) {
      expect(["complete", "in progress"], `unparsed STATUS heading: ${line}`).toContain(state);
      expect(title.trim(), `Stage ${numeral}`).toBe(roadmapTitle(numeral));
      const complete = /\(complete\)/.test(stageHeadings(ROADMAP).find((s) => s.numeral === numeral)?.title ?? "");
      expect(state === "complete", `Stage ${numeral}: ${state}`).toBe(complete);
      if (state === "in progress") expect(numeral).toBe(position?.[1]);
    }
    expect(headings.find((h) => h.numeral === position?.[1])?.state).toBe(CURRENT_CLOSED ? "complete" : "in progress");
  });

  it("STATUS calls each complete stage complete, and no later stage complete or started", () => {
    const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const numeral of DONE)
      expect(STATUS).toMatch(new RegExp(`\\*\\*Stage ${numeral}(?: — ${escape(roadmapTitle(numeral))})? is complete\\*\\*`));
    for (const numeral of STAGES.filter((s) => !DONE.includes(s))) {
      const name = new RegExp(
        `Stage ${numeral}(?![IVX])(?: — [^*\\n]+?)?\\*{0,2} (?:is|was|has|has been|have been)(?: now| already)? (complete|completed|closed|finished|done|in progress|started|begun)`,
        "g",
      );
      for (const m of STATUS.matchAll(name)) {
        expect(["complete", "completed", "closed", "finished", "done"], `Stage ${numeral}: "${m[0]}"`).not.toContain(m[1]);
        if (["in progress", "started", "begun"].includes(m[1] ?? "")) expect(numeral, m[0]).toBe(position?.[1]);
      }
    }
  });

  it("README and CLAUDE.md describe the roadmap as Stage 0 and Stages I–V and leave the current Part to STATUS", () => {
    for (const path of ["README.md", "CLAUDE.md"]) {
      const row = read(path).split("\n").find((line) => line.includes("MASTER-ROADMAP.md")) ?? "";
      expect(row, path).toMatch(/Stage 0[^|]*stages I–V(?![IVX])/);
      expect(row, path).toMatch(/current stage and Part in [^|]*STATUS/);
      expect(row, `${path}: names a Part document`).not.toMatch(/PART-[IVX]+\.md/);
    }
  });

  it("reads the Progress table up to the end of the file, by its column names", () => {
    const table = "## Progress\n\n| PR | Topic | Merged | State |\n| --- | --- | --- | --- |\n| P1 | a \\| b | - | Done |\n| P2 | c | - | Planned |";
    const rows = [["P1", "Done"], ["P2", "Planned"]];
    expect(progressRows(table)).toEqual(rows);
    expect(progressRows(`${table}\n\n## Next\n\n| P3 | x | y | z |\n`)).toEqual(rows);
    expect(() => progressRows("## Progress\n\n| PR | Topic |\n| --- | --- |\n")).toThrow(/columns PR and State/);
  });

  it("every PR a finding row names as \"Applied in P<n>\" has its own Progress row that is not Planned", () => {
    const part = read("docs/roadmap/stage-1/PART-I.md");
    const applied = [...new Set([...part.matchAll(/Applied in (P\d+)\b/g)].map((m) => m[1] ?? ""))];
    expect(applied.length).toBeGreaterThan(0);
    const rows = new Map(progressRows(part));
    for (const pr of applied) {
      expect(rows.has(pr), `${pr} has no Progress row`).toBe(true);
      expect(rows.get(pr), pr).not.toBe("Planned");
    }
  });

  it("a Progress row is planned, in progress or merged with its date, PR and commit, and packages of one PR name one merge", () => {
    const merges = new Map<string, string>();
    for (const path of PART_DOCS) {
      for (const [key, state] of progressRows(read(path))) {
        if (state === "Planned" || state === "In progress") continue;
        const merged = /^Merged on (\d{4}-\d{2}-\d{2})(?: as PR (#\d+))? \(([0-9a-f]{7,40})\)$/.exec(state);
        expect(merged, `${path}, ${key}: "${state}"`).not.toBeNull();
        // A row is named after its package (P7, merged as a PR of its own number) or after the PR itself (#3).
        const pr = merged?.[2] ?? key;
        expect(pr, `${path}, ${key}: names no PR`).toMatch(/^#\d+$/);
        const merge = `${merged?.[1]} (${merged?.[3]})`;
        expect(merges.get(pr) ?? merge, `${path}, ${key}: PR ${pr} is recorded with two merges`).toBe(merge);
        merges.set(pr, merge);
      }
    }
    expect(merges.size).toBeGreaterThan(0);
    expect(new Set(merges.values()).size, "two PRs share one merge commit").toBe(merges.size);
  });

  it("the Progress table gives every PR of PART-I's plan one state: its own row or the row of planned ranges, never both", () => {
    const part = read("docs/roadmap/stage-1/PART-I.md");
    const plan = [...part.matchAll(/^- \*\*P(\d+) `/gm)].map((m) => Number(m[1]));
    expect(plan.length).toBeGreaterThan(0);
    const listed = progressRows(part).map(([key]) => key).filter((key) => /^P\d/.test(key)).flatMap((key) =>
      [...key.matchAll(/P(\d+)(?:–P(\d+))?/g)].flatMap((m) => {
        const from = Number(m[1]);
        return Array.from({ length: Number(m[2] ?? m[1]) - from + 1 }, (_, i) => from + i);
      }),
    );
    const sorted = (numbers: number[]): number[] => [...numbers].sort((a, b) => a - b);
    expect(sorted(listed)).toEqual(sorted(plan));
  });

  it.each([ROADMAP_PATH, STATUS_PATH, "README.md", "CLAUDE.md", ...ADRS])("every link in %s resolves, anchors included", (path) => {
    expectLinksResolve(path);
  });
});

describe("docs/roadmap/stage-1/PART-II.md: every audit finding is resolved or handed to a named stage", () => {
  const PART = read("docs/roadmap/stage-1/PART-II.md");
  const section = (from: string, to: string): string => PART.slice(PART.indexOf(from), PART.indexOf(to));
  const rows = section("\n## 2. ", "\n## 3. ")
    .split("\n")
    .filter((line) => /^\| \d{3} \|/.test(line))
    .map((line) => line.split(" | ").map((cell) => cell.replace(/^\| | \|$/g, "")));

  it("the register goes on from Part I, NX-AUD-081 to NX-AUD-115, each once", () => {
    expect(rows.map(([id]) => id)).toEqual(Array.from({ length: 35 }, (_, k) => String(k + 81).padStart(3, "0")));
  });

  it("Stage II Part I is complete only when the isolation of projects is enforced (NX-AUD-112)", () => {
    const first = roadmapParts("II").find(({ part }) => part === "I");
    const condition = (first?.body.split("**Complete when:**")[1] ?? "").replace(/\s+/g, " ");
    expect(condition).toContain("(../architecture/OVERVIEW.md#project-isolation) is enforced");
  });

  it("each finding has a severity, an answer on Stage II and a state; no blocking one is deferred", () => {
    for (const [id, , , severity, blocks, state] of rows) {
      expect(["critical", "high", "medium", "low"], id).toContain(severity);
      expect(["yes", "no"], id).toContain(blocks);
      expect(state, id).toMatch(blocks === "yes" ? /^Fixed\b/ : /^(?:Fixed\b|Deferred to Stage (?:II|III|IV|V)\b)/);
    }
  });

  it("a fixed finding names a test that exists, or why there is none; a deferred one is a dependency of Stage II", () => {
    const dependencies = sectionOf(PART, /^### 5\.2 /);
    for (const [id = "", , , , , state = "", test = ""] of rows) {
      if (state.startsWith("Deferred")) {
        expect(dependencies, id).toContain(id);
        continue;
      }
      const files = [...test.matchAll(/tests\/[\w-]+\.test\.ts/g)].map(([file]) => file);
      expect(files.length > 0 || test.startsWith("None: "), id).toBe(true);
      for (const file of files) expect(existsSync(join(ROOT, file)), `${id}: ${file}`).toBe(true);
    }
  });

  it("the dependency register keeps the stage Part I gave to each item it deferred", () => {
    const PART_I = read("docs/roadmap/stage-1/PART-I.md");
    const from = PART_I.indexOf("**Deferred to later stages, with reasons:**");
    const deferred = PART_I.slice(from, PART_I.indexOf("**Remainders without an NX-AUD ID**"))
      .split("\n")
      .map((line) => /^\| (.+?) \| Stage (II|III|IV|V) \|/.exec(line))
      .filter((match) => match !== null)
      .flatMap(([, items = "", stage = ""]) => [...items.matchAll(/\b\d{3}\b/g)].map(([id]) => [id, stage] as const));
    expect(deferred.length).toBeGreaterThan(20);
    const register = sectionOf(PART, /^### 5\.2 /)
      .split("\n")
      .filter((line) => line.startsWith("| "));
    for (const [id, stage] of deferred) {
      const rows = register.filter((line) => new RegExp(`\\b${id}\\b`).test(line));
      expect(rows, `NX-AUD-${id} is missing from PART-II §5.2`).not.toHaveLength(0);
      // A row without a stage in its last column belongs to Stage II, whose register this is.
      const stages = rows.map((row) => / Stage (III|IV|V)\b[^|]*\|$/.exec(row)?.[1] ?? "II");
      expect(stages, `NX-AUD-${id}`).toContain(stage);
      expect(rows.some((row) => / — \|$/.test(row)), `NX-AUD-${id} has no stage`).toBe(false);
    }
  });

  it("STATUS hands Stage II the reader of the plan and this register", () => {
    const status = read("docs/STATUS.md");
    const assessment = status.slice(status.indexOf("### Stage II assessment"), status.indexOf("**Dependencies between stages:**"));
    expect(assessment).toContain("`readPlan`");
    expect(assessment).toContain("PART-II.md#52-stage-ii-dependency-register");
  });
});

describe("Stage II: the matrix, the findings and the components of its Parts", () => {
  const paths = PART_DOCS.filter((path) => path.startsWith("docs/roadmap/stage-2/"));
  const complete = paths.filter((path) => partState(read(path)) === "complete");
  const PART_I = read("docs/roadmap/stage-2/PART-I.md");
  /** The checks that a project had when the matrix of a Part was recorded. */
  const CHECKS_OF_PART_I = ["install", "project", "types", "lint", "test", "build", "links", "responsive"];
  const CHECKS: Record<string, readonly string[]> = {
    "docs/roadmap/stage-2/PART-I.md": CHECKS_OF_PART_I,
    "docs/roadmap/stage-2/PART-II.md": [...CHECKS_OF_PART_I, "design"],
  };
  const VARIANTS = ["astro", "next-js", "sveltekit"].flatMap((framework) => [`${framework} server`, `${framework} static`]);

  /**
   * What is wrong with the matrix of the example plans in a Part's report. It is the record of one CI run, so it is held to the
   * plans of Part I, §1.2, and to the checks of its time, not to the present briefs, plans and checks, which go on changing. A
   * cell is the time in seconds of a check that passed, the state of any other, "—" for none.
   */
  function matrixFaults(part: string, checks: readonly string[]): string[] {
    const matrix = sectionOf(part, /^### \d+\.\d+ Matrix of the example plans$/);
    const header = (/^\| Brief \|.*$/m.exec(matrix)?.[0] ?? "").split("|").slice(1, -1).map((cell) => cell.trim());
    const [from, to] = [header.indexOf("install"), header.indexOf("clone")];
    if (header.slice(from, to).join() !== checks.join()) return [`the columns are ${header.join(", ")}`];

    const plans = tableRows(sectionOf(PART_I, /^### 1\.2 Planning output and stack coverage$/)).map(([brief, readiness = "", framework = "", , , runtime]) =>
      [brief, framework.toLowerCase().replace(".", "-"), runtime, readiness.includes("Blocked") ? "blocked" : "generated"].join(" "),
    );
    expect(plans).toHaveLength(11);
    const rows = tableRows(matrix).map((cells) => {
      const [brief = "", framework = "", runtime = "", result = ""] = cells;
      const variant = `${framework.split(" ")[0]} ${runtime}`;
      return { brief, variant, plan: `${brief} ${variant} ${result.replace(/-with-warnings$/, "")}`, blocked: result === "blocked", checks: cells.slice(from, to), clone: cells[to] ?? "" };
    });
    const examples = rows.filter(({ brief }) => !brief.startsWith("scenario-")).map(({ plan }) => plan);
    const cloned = rows.filter(({ clone }) => /^\d+\.\d$/.test(clone)).map(({ variant }) => variant);
    return [
      ...(examples.sort().join() === plans.sort().join() ? [] : [`the example plans are ${examples.join(", ")}`]),
      ...rows.filter(({ brief, plan }) => brief.startsWith("scenario-") && !plan.endsWith(" generated")).map(({ plan }) => plan),
      ...rows.filter(({ blocked, checks: cells }) => cells.length !== checks.length || !cells.every((cell) => (blocked ? /^—$/ : /^\d+\.\d$/).test(cell))).map(({ brief, checks: cells }) => `${brief}: ${cells.join(" ")}`),
      ...(cloned.sort().join() === VARIANTS.join() ? [] : [`cloned: ${cloned.join(", ")}`]),
    ];
  }

  /** The findings of a Part that are neither fixed, handed to a later stage or Part, nor a known limitation with its reason, or of which a half is still planned. */
  const openFindings = (part: string): string[] => {
    const own = ROMAN[/^# NEXORA — Stage II, Part ([IVX]+):/.exec(part)?.[1] ?? ""] ?? Infinity;
    const settled = (state: string): boolean => {
      const later = /^Deferred to Stage (?:III|IV|V|II Part ([IVX]+))\b/.exec(state);
      return !/\bPlanned\b/.test(state) && (/^(?:Fixed\b|Known limitation: \S)/.test(state) || (later !== null && (later[1] === undefined || (ROMAN[later[1]] ?? 0) > own)));
    };
    return tableRows(sectionOf(part, /^## 2\. Findings register$/)).filter((cells) => !settled(cells.at(-1) ?? "")).map(([id, , , state]) => `${id}: ${state}`);
  };

  it("the matrix of a complete Part has every example plan, a pass in each check of each project, and one clone of each variant", () => {
    const recorded = complete.filter((path) => CHECKS[path] !== undefined || /^### \d+\.\d+ Matrix of the example plans$/m.test(read(path)));
    expect(recorded).toContain("docs/roadmap/stage-2/PART-I.md");
    expect(recorded.filter((path) => CHECKS[path] === undefined), "a matrix without its checks in CHECKS").toEqual([]);
    for (const path of recorded) expect(matrixFaults(read(path), CHECKS[path] ?? []), path).toEqual([]);
  });

  it("a matrix is refused without a check, a pass, a plan, a variant or a clone, and with a second clone", () => {
    // The matrix of Part I with one column more, as Part II has it.
    const checks = CHECKS["docs/roadmap/stage-2/PART-II.md"] ?? [];
    const matrix = PART_I.replace("| responsive | clone |", "| responsive | design | clone |").replace(/^(\| [a-z-]+ \|.*)( \| (?:—|[\d.]+) \| [\d.]+ \|)$/gm, (_, row: string, end: string) => `${row} | ${row.includes("blocked") ? "—" : "1.1"}${end}`);
    const faults = (from: string | RegExp, to: string): string[] => {
      expect(matrix.replace(from, to)).not.toBe(matrix);
      return matrixFaults(matrix.replace(from, to), checks);
    };
    expect(matrixFaults(matrix, checks)).toEqual([]);
    expect(matrixFaults(PART_I, checks)).toEqual([expect.stringMatching(/^the columns are Brief, .*, responsive, clone, Total$/)]);
    expect(faults("| 1.1 | 26.2 |", "| failed | 26.2 |")).toEqual(["clinic-modernization: 4.1 0.1 4.4 1.3 4.1 1.6 0.1 1.3 failed"]);
    expect(faults("| — | — | 0.3 |", "| 1.1 | — | 0.3 |")).toEqual(["eshop-missing-payment: — — — — — — — — 1.1"]);
    expect(faults(/^\| member-portal \| next-js 16.*\n/m, "")).toEqual([expect.stringMatching(/^the example plans are /)]);
    expect(faults(/^(\| scenario-next-js-static .*)generated/m, "$1failed")).toEqual(["scenario-next-js-static next-js static failed"]);
    expect(faults(/^\| scenario-sveltekit-server \| .*\n/m, "")).toEqual(["cloned: astro server, astro static, next-js server, next-js static, sveltekit static"]);
    expect(faults("| 1.1 | — | 18.7 |", "| 1.1 | 20.0 | 18.7 |")).toEqual(["cloned: astro server, astro static, astro static, next-js server, next-js static, sveltekit server, sveltekit static"]);
  });

  it("a complete Part has fixed each finding, handed it to a later stage or Part or recorded it as a known limitation, and left none only planned", () => {
    for (const path of complete) {
      expect(tableRows(sectionOf(read(path), /^## 2\. Findings register$/)).length, path).toBeGreaterThan(0);
      expect(openFindings(read(path)), path).toEqual([]);
    }
    expect(openFindings(PART_I.replace("| Fixed in P8 |", "| Planned: P8 |"))).toEqual(["126: Planned: P8"]);
    for (const state of ["Deferred to Stage II Part II: x", "Deferred to Stage III: x", "Known limitation: x"]) expect(openFindings(PART_I.replace("| Fixed in P8 |", `| ${state} |`)), state).toEqual([]);
    // Without a Part, to the Part itself, or without a reason.
    for (const state of ["Deferred to Stage II: x", "Deferred to Stage II Part I: x", "Known limitation"]) expect(openFindings(PART_I.replace("| Fixed in P8 |", `| ${state} |`))).toEqual([`126: ${state}`]);
    expect(openFindings(PART_I.replace("| Fixed in P8 |", "| Fixed in P8: STATUS. Planned: P9 |"))).toEqual(["126: Fixed in P8: STATUS. Planned: P9"]);
  });

  it("each component of a project has a need in the document of a Part, and each that stands in the document of a complete Part exists in every framework", () => {
    const needsOf = (documents: readonly string[]) => documents.flatMap((path) => tableRows(sectionOf(read(path), /^### \d+\.\d+ Components and their need$/)));
    // A name can stand in several rows.
    const namesOf = (documents: readonly string[]) => new Set(needsOf(documents).flatMap(([names = ""]) => [...names.matchAll(/`([A-Z]\w+)`/g)].map((m) => (m[1] ?? "").toLowerCase())));
    expect(needsOf(paths).filter(([, need = ""]) => need === "")).toEqual([]);
    // A Part in progress names what it is going to build.
    const [named, built] = [namesOf(paths), namesOf(complete)];
    expect(named.size).toBeGreaterThan(0);
    for (const folder of ["astro/files/src/components", "next-js/files/src/components", "sveltekit/files/src/lib/components"]) {
      const names = readdirSync(join(ROOT, "templates", folder)).flatMap((file) => /^(.+)\.(?:astro|tsx|svelte)$/.exec(file)?.[1]?.replaceAll("-", "").toLowerCase() ?? []);
      // The common frame of the fields of a form; no page uses it.
      expect(names.filter((name) => name !== "field" && !named.has(name)), `${folder}: without a need`).toEqual([]);
      expect([...built].filter((name) => !names.includes(name)), `${folder}: missing`).toEqual([]);
    }
  });
});
