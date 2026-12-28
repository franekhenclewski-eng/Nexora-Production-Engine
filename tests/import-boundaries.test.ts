/**
 * Import boundaries of src/ (Part I finding 031): src/knowledge/ and src/input/ are leaves, and neither files nor
 * directories import each other in a loop, type-only imports included. A new shared table goes into src/knowledge/, not
 * into a consumer.
 * The rules that read a feature (src/analysis/features/) stand in one order: each module imports only earlier ones, and only
 * src/analysis/features.ts gives them to other modules.
 * The generator (src/generator/, ADR-0005) reads a plan and never plans, so it imports only the modules listed below.
 * What a site has of its plan (src/plan/completeness.ts, ADR-0009) is judged with the types of the plan and src/knowledge/ alone.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
type Edge = readonly [from: string, to: string];

const slashed = (path: string): string => path.split(sep).join("/");

/** Stands for an import() or require() whose module cannot be read from the source text. */
const UNREADABLE = "(unreadable)";

/** An expression without the parentheses and type assertions around it. */
const bare = (node: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node)
    ? bare(node.expression)
    : node;

/** The modules a source text imports or re-exports, in any form. Read from the syntax tree: ts.preProcessFile misses some. */
function importsOf(text: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    let target: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) target = node.moduleSpecifier;
    else if (ts.isExternalModuleReference(node)) target = node.expression;
    else if (ts.isImportTypeNode(node)) target = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === "require")) {
      const argument = node.arguments[0] && bare(node.arguments[0]);
      if (argument && ts.isStringLiteralLike(argument)) target = argument;
      else found.push(UNREADABLE);
    }
    if (target && ts.isStringLiteralLike(target)) found.push(target.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("source.ts", text, ts.ScriptTarget.Latest, true));
  return found;
}

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((path) => /\.[cm]?tsx?$/.test(path)).map(slashed);
const edges: Edge[] = files.flatMap((from) =>
  importsOf(readFileSync(join(SRC, from), "utf8"))
    .filter((name) => name.startsWith("."))
    .map((name): Edge => [from, slashed(relative(SRC, join(SRC, dirname(from), name))).replace(/\.js$/, ".ts")]),
);
/** The directory of a file; a file of src/ itself (types.ts, index.ts, cli.ts) stands for itself. */
const directory = (path: string): string => (path.includes("/") ? path.slice(0, path.indexOf("/")) : path);

/** The nodes that can reach themselves. */
function inLoops(graph: readonly Edge[]): string[] {
  const reachable = (start: string): Set<string> => {
    const seen = new Set<string>();
    const open = [start];
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      for (const [from, to] of graph) {
        if (from !== at || seen.has(to)) continue;
        seen.add(to);
        open.push(to);
      }
    }
    return seen;
  };
  return [...new Set(graph.map(([from]) => from))].filter((node) => reachable(node).has(node)).sort();
}

const FEATURE_RULES = "analysis/features/";
const FEATURES_DOOR = "analysis/features.ts";
/** The modules of src/analysis/features/ in their order. The head comment of features.ts and OVERVIEW §1 tell the same order. */
const FEATURE_RULE_ORDER = [
  "words",
  "keywords",
  "booking",
  "payments",
  "payment-on-site",
  "selling",
  "pages",
  "capabilities",
  "negation",
  "refusals",
].map((name) => `${FEATURE_RULES}${name}.ts`);

/** The order that a text gives after "in this order:", in a comment or in a code block. */
const statedOrder = (text: string): string | undefined =>
  /in this order:(?: ```text)? ([a-z-]+(?:, [a-z-]+)*)/.exec(text.replace(/\s+(?:\* )?/g, " "))?.[1];

/** The imports that break the order of the feature rules or go around their public door. */
const againstFeatureRuleOrder = (graph: readonly Edge[]): Edge[] =>
  graph.filter(([from, to]) => {
    const inside = from.startsWith(FEATURE_RULES);
    if (!to.startsWith(FEATURE_RULES)) return inside && to === FEATURES_DOOR;
    return inside ? FEATURE_RULE_ORDER.indexOf(to) >= FEATURE_RULE_ORDER.indexOf(from) : from !== FEATURES_DOOR;
  });

/** What the generator may import besides itself: no planning step, and no repository tooling (github/, quality/). In plan/ that is buildPlan. */
const GENERATOR_MAY_IMPORT = new Set(["generator", "plan", "knowledge", "input", "report", "brief", "types.ts"]);
const MAY_IMPORT_GENERATOR = new Set(["generator", "cli.ts", "index.ts"]);

/** The imports that break the boundary of the generator, in either direction. */
const acrossGeneratorBoundary = (graph: readonly Edge[]): Edge[] =>
  graph.filter(
    ([from, to]) =>
      (directory(from) === "generator" && (!GENERATOR_MAY_IMPORT.has(directory(to)) || to === "plan/build.ts")) ||
      (directory(to) === "generator" && !MAY_IMPORT_GENERATOR.has(directory(from))),
  );

describe("import boundaries of src/", () => {
  it("reads every form of import in a source text", () => {
    const text = [
      'import a from "./a.js";',
      'import type { B } from "./b.js";',
      'import "./c.js";',
      'export { d } from "./d.js";',
      'export * from "./e.js";',
      'export * as f from "./f.js";',
      'export type * from "./g.js";',
      'import h = require("./h.js");',
      "const TICK = /`/;",
      'type I = import("./i.js").I;',
      'const j = () => import("./j.js");',
      'const k = require("./k.js");',
      '// import l from "./l.js";',
      "const m = 'import m from \"./m.js\"';",
    ].join("\n");
    expect(importsOf(text)).toEqual("abcdefghijk".split("").map((name) => `./${name}.js`));
  });

  it("reads an import() behind parentheses and type assertions, and reports one that it cannot read", () => {
    const readable = ['import(("./a.js"))', 'import("./a.js" as string)', 'import(<string>"./a.js")', "import(`./a.js`)", 'require(("./a.js"))'];
    for (const call of readable) expect(importsOf(`const a = ${call};`), call).toEqual(["./a.js"]);
    const unreadable = ["import(`./${name}.js`)", "import(name)", 'import("./" + name)', "require(name)"];
    for (const call of unreadable) expect(importsOf(`const a = ${call};`), call).toEqual([UNREADABLE]);
  });

  it("src/ has no import() or require() whose module cannot be read", () => {
    expect(files.filter((path) => importsOf(readFileSync(join(SRC, path), "utf8")).includes(UNREADABLE))).toEqual([]);
  });

  it("reads the imports of src/, type-only ones included", () => {
    expect(files.length).toBeGreaterThan(30);
    expect(files.filter((path) => !path.endsWith(".ts"))).toEqual([]);
    expect(edges).toContainEqual(["types.ts", "brief/schema.ts"]);
    expect(edges.filter(([, to]) => !files.includes(to))).toEqual([]);
  });

  it.each(["knowledge", "input"])("src/%s/ imports nothing of src/ outside itself", (leaf) => {
    expect(files.some((file) => directory(file) === leaf)).toBe(true);
    expect(edges.filter(([from, to]) => directory(from) === leaf && directory(to) !== leaf)).toEqual([]);
  });

  it("no file imports itself through a chain", () => {
    expect(inLoops(edges)).toEqual([]);
  });

  it("no directory imports itself through another one", () => {
    expect(inLoops(edges.map(([from, to]): Edge => [directory(from), directory(to)]).filter(([from, to]) => from !== to))).toEqual([]);
  });

  it("a module of the feature rules imports only earlier ones, and only features.ts imports them from outside", () => {
    expect(files.filter((path) => path.startsWith(FEATURE_RULES)).sort()).toEqual([...FEATURE_RULE_ORDER].sort());
    expect(againstFeatureRuleOrder(edges)).toEqual([]);
  });

  it.each(["src/analysis/features.ts", "docs/architecture/OVERVIEW.md"])("%s tells the order of the feature rules as it is", (path) => {
    const stated = statedOrder(readFileSync(join(SRC, "..", path), "utf8"));
    expect(stated?.split(", ").map((name) => `${FEATURE_RULES}${name}.ts`)).toEqual(FEATURE_RULE_ORDER);
  });

  it("finds an import against the order of the feature rules in a fictional graph", () => {
    const allowed: Edge[] = [
      ["analysis/features/booking.ts", "analysis/features/words.ts"],
      ["analysis/features/refusals.ts", "analysis/features/negation.ts"],
      ["analysis/features/keywords.ts", "analysis/languages.ts"],
      ["analysis/features/words.ts", "knowledge/text.ts"],
      ["analysis/features.ts", "analysis/features/words.ts"],
      ["analysis/gaps.ts", "analysis/features.ts"],
    ];
    const refused: Edge[] = [
      ["analysis/features/words.ts", "analysis/features/booking.ts"],
      ["analysis/features/capabilities.ts", "analysis/features/negation.ts"],
      ["analysis/features/words.ts", "analysis/features.ts"],
      ["analysis/gaps.ts", "analysis/features/words.ts"],
      ["plan/build.ts", "analysis/features/pages.ts"],
    ];
    expect(againstFeatureRuleOrder([...allowed, ...refused])).toEqual(refused);
  });

  it("the generator imports only what it may, and only the CLI and the package entry import it", () => {
    expect(acrossGeneratorBoundary(edges)).toEqual([]);
  });

  it("finds an import across the generator's boundary in a fictional graph", () => {
    const allowed: Edge[] = [
      ["cli.ts", "generator/index.ts"],
      ["index.ts", "generator/index.ts"],
      ["generator/index.ts", "generator/project/git.ts"],
      ["generator/generate.ts", "plan/load.ts"],
      ["generator/stack.ts", "knowledge/hosting.ts"],
      ["generator/generate.ts", "input/text-file.ts"],
      ["generator/report.ts", "report/markdown.ts"],
      ["generator/metadata.ts", "types.ts"],
      ["generator/project/root.ts", "brief/schema.ts"],
      ["plan/build.ts", "stack/select.ts"],
    ];
    const refused: Edge[] = [
      ["generator/stack.ts", "stack/select.ts"],
      ["generator/generate.ts", "analysis/gaps.ts"],
      ["generator/generate.ts", "workflows/planner.ts"],
      ["generator/generate.ts", "plan/build.ts"],
      ["generator/project/git.ts", "github/merge-readiness.ts"],
      ["generator/report.ts", "quality/graphify-ledger.ts"],
      ["generator/generate.ts", "cli.ts"],
      ["generator/generate.ts", "index.ts"],
      ["plan/build.ts", "generator/index.ts"],
      ["types.ts", "generator/result.ts"],
    ];
    expect(acrossGeneratorBoundary([...allowed, ...refused])).toEqual(refused);
  });

  it("finds a loop in a fictional graph", () => {
    expect(inLoops([["a", "b"], ["b", "c"], ["c", "a"], ["d", "a"]])).toEqual(["a", "b", "c"]);
  });

  it("src/plan/completeness.ts imports only the types of the plan and src/knowledge/, so that everybody who judges a project can use it", () => {
    const targets = edges.filter(([from]) => from === "plan/completeness.ts").map(([, to]) => to);
    expect(targets).toContain("types.ts");
    expect(targets.filter((to) => to !== "types.ts" && directory(to) !== "knowledge")).toEqual([]);
  });
});
