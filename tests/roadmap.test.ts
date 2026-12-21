import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// NEXORA-RM-1 (docs/roadmap/MASTER-ROADMAP.md) version 1.1: Stage 0 (closed) and Stages I–V, each with measurable exit
// criteria and a "Depends on" line; a stage's detailed tasks live in Part documents; docs/STATUS.md keeps the position.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROADMAP_PATH = "docs/roadmap/MASTER-ROADMAP.md";
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const ROADMAP = read(ROADMAP_PATH);
const STATUS = read("docs/STATUS.md");
const STAGES = ["0", "I", "II", "III", "IV", "V"] as const;
const ROMAN: Record<string, number> = { "0": 0, I: 1, II: 2, III: 3, IV: 4, V: 5 };

/** The `### Stage <n> — <name>` headings of §3, in order. */
function stageHeadings(text: string): { numeral: string; title: string }[] {
  return [...text.matchAll(/^### Stage (0|[IVX]+) — (.+)$/gm)].map((m) => ({ numeral: m[1] ?? "", title: m[2] ?? "" }));
}

/** The body of one stage: from its heading to the next heading of the same or a higher level. */
function stageBody(text: string, numeral: string): string {
  const start = text.search(new RegExp(`^### Stage ${numeral} — `, "m"));
  if (start < 0) return "";
  const lineEnd = text.indexOf("\n", start);
  const rest = lineEnd < 0 ? "" : text.slice(lineEnd + 1);
  const end = rest.search(/^#{1,3} /m);
  return end < 0 ? rest : rest.slice(0, end);
}

/** GitHub's heading anchor: lower case, punctuation other than "-" and "_" removed, each space a "-". */
function githubSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/ /g, "-");
}

/** Every relative Markdown link of a file, resolved: [target file, anchor or undefined]. */
function relativeLinks(path: string): { href: string; file: string; anchor: string | undefined }[] {
  const text = read(path);
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1] ?? "")
    .filter((href) => !/^[a-z]+:/i.test(href) && !href.startsWith("#"))
    .map((href) => {
      const [target = "", anchor] = href.split("#");
      return { href, file: resolve(dirname(join(ROOT, path)), target), anchor };
    });
}

const PART_DOCS = readdirSync(join(ROOT, "docs/roadmap"), { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^stage-\d+$/.test(d.name))
  .flatMap((d) => readdirSync(join(ROOT, "docs/roadmap", d.name)).map((f) => `docs/roadmap/${d.name}/${f}`));

describe("NEXORA-RM-1: stages", () => {
  it("lists Stage 0 and Stages I–V, in order, each once", () => {
    expect(stageHeadings(ROADMAP).map((s) => s.numeral)).toEqual([...STAGES]);
  });

  it("marks Stage 0 complete and no other stage", () => {
    for (const { numeral, title } of stageHeadings(ROADMAP)) expect(/\(complete\)/.test(title), `Stage ${numeral}`).toBe(numeral === "0");
  });

  it.each(STAGES.filter((s) => s !== "0"))("Stage %s has 2–4 numbered exit criteria and a completion outcome", (numeral) => {
    const body = stageBody(ROADMAP, numeral);
    const criteria = body.split("**Exit criteria:**")[1]?.split(/\n\*\*/)[0] ?? "";
    const items = criteria.match(/^\d+\. /gm) ?? [];
    expect(items.length, `Stage ${numeral}`).toBeGreaterThanOrEqual(2);
    expect(items.length, `Stage ${numeral}`).toBeLessThanOrEqual(4);
    expect(body).toMatch(/\*\*Completion outcome:\*\* \S/);
  });

  it.each(STAGES.filter((s) => s !== "0"))("Stage %s depends on the stage before it", (numeral) => {
    const line = stageBody(ROADMAP, numeral).match(/^\*\*Depends on:\*\* (.+)$/m)?.[1] ?? "";
    const before = STAGES[(ROMAN[numeral] ?? 0) - 1];
    expect(line, `Stage ${numeral}`).toMatch(new RegExp(`^Stage ${before}\\b`));
  });

  it("states the version in the header and records it last in the revision history", () => {
    const version = ROADMAP.match(/^\| Version +\| (\d+\.\d+) — /m)?.[1];
    const history = [...ROADMAP.matchAll(/^\| (\d+\.\d+) \| (\d{4}-\d{2}-\d{2}) \| \S/gm)].map((m) => m[1]);
    expect(version).toBe("1.1");
    expect(history.at(-1)).toBe(version);
    expect(history).toEqual([...history].sort((a, b) => Number(a) - Number(b)));
  });
});

describe("NEXORA-RM-1: Part documents", () => {
  it("states where Part documents live and keeps detailed tasks out of the roadmap", () => {
    expect(ROADMAP).toMatch(/`docs\/roadmap\/stage-<n>\/PART-<x>\.md`/);
    expect(ROADMAP).not.toMatch(/excessive sub-stages or unnecessary planning documents/);
  });

  it("every Part document exists under its stage's folder and is linked from that stage, and every stage folder file is a linked Part", () => {
    const linked = STAGES.flatMap((numeral) => {
      const parts = stageBody(ROADMAP, numeral).match(/^\*\*Parts:\*\* (.+)$/m)?.[1] ?? "";
      return [...parts.matchAll(/\]\((stage-(\d+)\/PART-([IVX]+)\.md)\)/g)].map((m) => {
        expect(Number(m[2]), `${m[1]} under Stage ${numeral}`).toBe(ROMAN[numeral]);
        return `docs/roadmap/${m[1]}`;
      });
    });
    expect(linked.length).toBeGreaterThan(0);
    for (const path of linked) expect(existsSync(join(ROOT, path)), path).toBe(true);
    expect([...PART_DOCS].sort()).toEqual([...linked].sort());
  });

  it.each(PART_DOCS)("%s names its stage, links resolve and anchors exist", (path) => {
    const text = read(path);
    const stage = path.match(/stage-(\d+)\//)?.[1];
    const part = path.match(/PART-([IVX]+)\.md$/)?.[1];
    const numeral = STAGES.find((s) => String(ROMAN[s]) === stage);
    expect(text.split("\n")[0]).toMatch(new RegExp(`^# NEXORA — Stage ${numeral}, Part ${part}: `));
    for (const { href, file, anchor } of relativeLinks(path)) {
      expect(existsSync(file), `${path}: ${href}`).toBe(true);
      if (anchor !== undefined && file.endsWith(".md")) {
        const slugs = [...readFileSync(file, "utf8").matchAll(/^#{1,6} (.+)$/gm)].map((m) => githubSlug(m[1] ?? ""));
        expect(slugs, `${path}: ${href}`).toContain(anchor);
      }
    }
  });
});

describe("docs/STATUS.md and NEXORA-RM-1 agree", () => {
  const position = STATUS.match(/^## Roadmap position: `NEXORA-RM-1` Stage (0|[IVX]+) — ([^,(]+?)(?:, Part ([IVX]+) in progress)? \(/m);

  it("the roadmap position names a stage of the roadmap that is not complete, under its own name", () => {
    expect(position).not.toBeNull();
    const heading = stageHeadings(ROADMAP).find((s) => s.numeral === position?.[1]);
    expect(heading).toBeDefined();
    expect(heading?.title).not.toMatch(/\(complete\)/);
    expect(heading?.title.trim()).toBe(position?.[2]?.trim());
  });

  it("a Part in progress is one of that stage's Part documents, and STATUS links to it", () => {
    const part = position?.[3];
    if (part === undefined) return;
    const path = `roadmap/stage-${ROMAN[position?.[1] ?? ""]}/PART-${part}.md`;
    expect(stageBody(ROADMAP, position?.[1] ?? "")).toContain(`](stage-${ROMAN[position?.[1] ?? ""]}/PART-${part}.md)`);
    expect(STATUS).toContain(`](${path})`);
  });

  it("STATUS presents Stage 0 as complete and no later stage as complete", () => {
    expect(STATUS).toMatch(/\*\*Stage 0 is complete\*\*/);
    expect(STATUS).not.toMatch(/\*\*Stage (?:I|II|III|IV|V) is complete\*\*/);
    expect(STATUS).toMatch(/^### Stage 0 — [^\n]*: complete \(/m);
  });

  it("README and CLAUDE.md describe the roadmap as Stage 0 and Stages I–V", () => {
    for (const path of ["README.md", "CLAUDE.md"]) {
      const row = read(path).split("\n").find((line) => line.includes("MASTER-ROADMAP.md")) ?? "";
      expect(row, path).toMatch(/Stage 0[^|]*stages I–V/);
    }
  });

  it("every relative link in the roadmap and STATUS resolves", () => {
    for (const path of [ROADMAP_PATH, "docs/STATUS.md"])
      for (const { href, file } of relativeLinks(path)) expect(existsSync(file), `${path}: ${href}`).toBe(true);
  });
});
