/**
 * Integrity of a plan and of the files the CLI writes (Stage I Part II): verifyPlan plans the embedded brief again, so
 * it also refuses an edit that keeps the parts of a plan in agreement; an injected catalog is checked; `--out` writes a
 * plan in one step and does not replace the file of another project.
 */
import { chmodSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EXIT_ERROR, EXIT_OK, main } from "../src/cli.js";
import { buildPlan, digestBrief, loadCatalog, parseBrief, readPlan, verifyPlan } from "../src/index.js";
import type { ProjectBrief, ProjectPlan, WorkflowDefinition } from "../src/index.js";

const GOLDEN = readdirSync("tests/golden").filter((file) => file.endsWith(".plan.json"));
const golden = (name: string): ProjectPlan => JSON.parse(readFileSync(join("tests/golden", `${name}.plan.json`), "utf8")) as ProjectPlan;

describe("verifyPlan", () => {
  it.each(GOLDEN)("accepts %s and returns the plan made here", (file) => {
    const plan = golden(file.replace(".plan.json", ""));
    expect(verifyPlan(plan)).toStrictEqual({ ok: true, plan });
  });

  it("accepts a plan without a planning date, with its keys in another order", () => {
    const { planningDate: _, ...plan } = JSON.parse(JSON.stringify(buildPlan(golden("member-portal").brief))) as ProjectPlan;
    expect(verifyPlan({ ...plan, planningDate: null }).ok).toBe(true);
  });

  it.each<[string, string, (plan: ProjectPlan) => void, string]>([
    ["a blocking gap taken out with its question", "eshop-missing-payment", (plan) => {
      plan.gaps = plan.gaps.filter((gap) => gap.severity !== "blocking");
      Object.assign(plan, { blockingQuestions: [], readiness: "ready-with-assumptions" });
    }, "gaps, blockingQuestions, readiness"],
    ["a blocking gap turned into an assumption", "eshop-missing-payment", (plan) => {
      for (const gap of plan.gaps) if (gap.severity === "blocking") Object.assign(gap, { severity: "important", assumption: "The client decides later." });
      Object.assign(plan, { blockingQuestions: [], readiness: "ready-with-assumptions" });
    }, "gaps, blockingQuestions, readiness"],
    ["dependencies declared free and not the user's", "eshop-handmade", (plan) => {
      for (const dependency of plan.dependencies) Object.assign(dependency, { requiresUser: false, cost: "free" });
    }, "dependencies"],
    ["another stack", "member-portal", (plan) => Object.assign(plan.stack, { hosting: "A server of ours" }), "stack"],
    ["workflow steps removed", "member-portal", (plan) => void plan.workflows[0]?.steps.pop(), "workflows"],
    ["validation removed", "member-portal", (plan) => void plan.validationPlan.pop(), "validationPlan"],
    ["an assumption edited", "member-portal", (plan) => void plan.assumptions.splice(0, 1, "All agreed."), "assumptions"],
  ])("refuses %s, which readPlan accepts, and names what differs", (_, name, edit, fields) => {
    const plan = golden(name);
    edit(plan);
    expect(readPlan(plan).ok).toBe(true);
    const result = verifyPlan(plan);
    const named = result.ok ? [] : result.problems.map((problem) => problem.split(" ")[0]);
    expect(named.sort()).toEqual(fields.split(", ").sort());
  });

  it("refuses what readPlan refuses, with the same reasons", () => {
    const plan = { ...golden("member-portal"), readiness: "ready" };
    expect(verifyPlan(plan)).toStrictEqual(readPlan(plan));
    expect(verifyPlan(null).ok).toBe(false);
  });

  it("refuses a plan of another engine version", () => {
    expect(verifyPlan({ ...golden("member-portal"), engineVersion: "9.9.9" })).toMatchObject({ ok: false, problems: [expect.stringContaining("engine 9.9.9")] });
  });

  it("refuses an embedded brief that validateBrief refuses, instead of throwing", () => {
    const plan = golden("member-portal");
    plan.brief = { ...plan.brief, business: { ...plan.brief.business, existingWebsite: "javascript:alert(1)" } };
    plan.briefDigest = digestBrief(plan.brief);
    expect(readPlan(plan).ok).toBe(true);
    expect(verifyPlan(plan)).toMatchObject({ ok: false, problems: [expect.stringContaining("brief: business.existingWebsite")] });
  });

  it("leaves a blocked plan blocked: the caller checks readiness", () => {
    expect(verifyPlan(golden("eshop-missing-payment"))).toMatchObject({ ok: true, plan: { readiness: "blocked" } });
  });
});

describe("readPlan", () => {
  it("names tens of thousands of repeated ids without running out of stack", () => {
    const plan = golden("member-portal");
    const [gap] = plan.gaps;
    if (gap === undefined) throw new Error("the golden plan has no gap");
    const ids = Array.from({ length: 150_000 }, (_, index) => `gap-${index}`);
    const read = readPlan({ ...plan, gaps: [...ids, ...ids].map((id) => ({ ...gap, id })) });
    expect(read.ok ? [] : read.problems).toContain('gap "gap-149999" occurs more than once');
  });

  it("leaves out a field that the schema does not know, and so does verifyPlan", () => {
    const plan = golden("member-portal");
    const verified = verifyPlan({ ...plan, approvedBy: "client" });
    expect(verified.ok && !("approvedBy" in verified.plan)).toBe(true);
  });

  it("refuses a brief at every depth that is too deep for one of its checks, instead of throwing", () => {
    const plan = golden("pl-bakery-website");
    for (let depth = 1000; depth <= 6000; depth += 250) {
      const nested = JSON.parse(`${"[".repeat(depth)}${"]".repeat(depth)}`) as unknown;
      const value = { ...plan, brief: { ...plan.brief, added: nested } };
      expect(readPlan(value).ok, `${depth} levels`).toBe(false);
      expect(verifyPlan(value).ok, `${depth} levels`).toBe(false);
    }
  });

  it("refuses a brief nested deeper than it can be read, instead of throwing", () => {
    const deep = JSON.parse(`${"[".repeat(50_000)}${"]".repeat(50_000)}`) as unknown;
    const plan = golden("member-portal");
    const result = readPlan({ ...plan, brief: { ...plan.brief, added: deep } });
    expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining("nested too deeply")] });
  });
});

describe("an injected workflow catalog is checked", () => {
  const brief = golden("pl-bakery-website").brief;
  const changed = (id: string, change: Record<string, unknown>): WorkflowDefinition[] =>
    loadCatalog().map((workflow) => (workflow.id === id ? { ...workflow, ...change } : workflow) as WorkflowDefinition);

  it.each<[string, () => WorkflowDefinition[], RegExp]>([
    ["a dependency on an unknown workflow", () => changed("responsive-implementation", { dependsOn: ["core-developmnt"] }), /Invalid workflow catalog:[^]*core-developmnt/],
    ["two workflows with one id", () => [...loadCatalog(), ...loadCatalog().slice(0, 1)], /Invalid workflow catalog:[^]*Duplicate/],
    ["a mistyped condition", () => changed("payments-integration", { appliesWhen: { anyCapabilty: ["payments"] } }), /Invalid workflow catalog:[^]*anyCapabilty/],
  ])("%s", (_, catalog, message) => {
    expect(() => buildPlan(brief, { catalog: catalog() })).toThrow(message);
  });

  it("a workflow that leaves out the fields with a default is planned as the bundled one", () => {
    const optional = ["dependsOn", "adaptation", "clientDocuments", "validation", "outputs", "agents"] as const;
    const catalog = loadCatalog().map((workflow) =>
      Object.fromEntries(Object.entries(workflow).filter(([key, value]) => !(optional as readonly string[]).includes(key) || !Array.isArray(value) || value.length > 0)),
    ) as unknown as WorkflowDefinition[];
    expect(catalog.some((workflow) => !("dependsOn" in workflow))).toBe(true);
    expect(buildPlan(brief, { catalog })).toStrictEqual(buildPlan(brief));
  });
});

describe("plan --out", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "nexora-out-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const save = (file: string, name: string, more: Partial<ProjectBrief> = {}): string => {
    const path = join(folder, file);
    const brief = { project: { name, purpose: "Company website" }, goals: { primaryOutcome: "Enquiries" }, audience: { primary: "Local customers" }, features: ["Contact form"], ...more };
    writeFileSync(path, JSON.stringify(brief), "utf8");
    return path;
  };
  const plan = async (brief: string, out: string, ...more: string[]): Promise<{ code: number; output: string }> => {
    let output = "";
    const io = { stdout: (text: string) => void (output += text), stderr: (text: string) => void (output += text) };
    return { code: await main(["plan", brief, "--out", out, "--today", "2026-12-01", ...more], io), output };
  };

  it.each([["--format", "json"], ["--format", "md"]])("a plan is replaced by a later one of the same project (%s %s), readable by its owner only", async (...format) => {
    const out = join(folder, "plan.out");
    expect((await plan(save("a.json", "Studio Anna"), out, ...format)).code).toBe(EXIT_OK);
    const first = readFileSync(out, "utf8");
    expect((await plan(save("a.json", "Studio Anna", { features: ["Contact form", "Blog"] }), out, ...format)).code).toBe(EXIT_OK);
    expect(readFileSync(out, "utf8")).not.toBe(first);
    expect(statSync(out).mode & 0o777).toBe(0o600);
    expect(readdirSync(folder).sort()).toEqual(["a.json", "plan.out"]);
  });

  it.each([["--format", "json"], ["--format", "md"]])("a plan of another project with the same slug is not replaced (%s %s)", async (...format) => {
    const out = join(folder, "plan.out");
    await plan(save("a.json", "Studio Anna"), out, ...format);
    const first = readFileSync(out, "utf8");
    const { code, output } = await plan(save("b.json", "Studio ANNA!"), out, ...format);
    expect(code).toBe(EXIT_ERROR);
    expect(output).toContain("not a plan of this project (studio-anna)");
    expect(readFileSync(out, "utf8")).toBe(first);
  });

  it.each([["--format", "json"], ["--format", "md"]])("a renamed project that states its slug replaces its own plan (%s %s)", async (...format) => {
    const out = join(folder, "plan.out");
    await plan(save("a.json", "Studio Anna"), out, ...format);
    const { code } = await plan(save("a.json", "Studio Hanna", { project: { name: "Studio Hanna", purpose: "Website", slug: "studio-anna" } }), out, ...format);
    expect(code).toBe(EXIT_OK);
    expect(readFileSync(out, "utf8")).toContain("Studio Hanna");
  });

  it("a plan that only shares its name, or an id somewhere in its text, is not replaced", async () => {
    const out = join(folder, "plan.md");
    await plan(save("a.json", "Studio Anna"), out);
    const first = readFileSync(out, "utf8");
    const other = save("b.json", "Studio Anna", { project: { name: "Studio Anna", purpose: "Website", slug: "core-development" } });
    expect((await plan(other, out)).code).toBe(EXIT_ERROR);
    expect(readFileSync(out, "utf8")).toBe(first);
  });

  it.each([
    ["Windows line ends in the report", "md", (text: string) => text.replaceAll("\n", "\r\n")],
    ["a byte order mark in the report", "md", (text: string) => `\ufeff${text}`],
    ["a byte order mark in the JSON", "json", (text: string) => `\ufeff${text}`],
  ])("the project's plan is replaced after an editor saved it with %s", async (_, format, saved) => {
    const out = join(folder, "plan.out");
    const brief = save("a.json", "Studio Anna");
    await plan(brief, out, "--format", format);
    const first = readFileSync(out, "utf8");
    writeFileSync(out, saved(first), "utf8");
    expect((await plan(brief, out, "--format", format)).code).toBe(EXIT_OK);
    expect(readFileSync(out, "utf8")).toBe(first);
  });

  it("a link to nothing is refused and stays a link", async () => {
    const out = join(folder, "link.md");
    symlinkSync(join(folder, "missing.md"), out);
    const { code, output } = await plan(save("a.json", "Studio Anna"), out);
    expect(code).toBe(EXIT_ERROR);
    expect(output).toContain("it is a link to a file that does not exist");
    expect(lstatSync(out).isSymbolicLink()).toBe(true);
    expect(readdirSync(folder).sort()).toEqual(["a.json", "link.md"]);
  });

  it("a name as long as a file system allows can be written", async () => {
    const name = `${"p".repeat(248)}.md`;
    expect((await plan(save("a.json", "Studio Anna"), join(folder, name))).code).toBe(EXIT_OK);
    expect(readdirSync(folder).sort()).toEqual(["a.json", name]);
  });

  it("a missing folder is named as the user wrote it", async () => {
    const out = join(folder, "no", "plan.md");
    const { code, output } = await plan(save("a.json", "Studio Anna"), out);
    expect(code).toBe(EXIT_ERROR);
    expect(output).toContain(`Cannot write the plan to ${out} (ENOENT)`);
    expect(output).not.toContain(".tmp");
  });

  it.skipIf(process.getuid?.() === 0)("a plan made read-only is not replaced", async () => {
    const out = join(folder, "plan.md");
    await plan(save("a.json", "Studio Anna"), out);
    const first = readFileSync(out, "utf8");
    chmodSync(out, 0o444);
    expect((await plan(save("a.json", "Studio Anna", { features: ["Blog"] }), out)).code).toBe(EXIT_ERROR);
    expect(readFileSync(out, "utf8")).toBe(first);
  });

  it("another project's brief is not replaced", async () => {
    const other = save("b.json", "Studio Anna");
    const before = readFileSync(other, "utf8");
    expect((await plan(save("a.json", "Studio Anna"), other)).code).toBe(EXIT_ERROR);
    expect(readFileSync(other, "utf8")).toBe(before);
  });

  it("a link to the plan stays a link, and its target is the new plan", async () => {
    const brief = save("a.json", "Studio Anna");
    await plan(brief, join(folder, "target.md"));
    const first = readFileSync(join(folder, "target.md"), "utf8");
    symlinkSync(join(folder, "target.md"), join(folder, "link.md"));
    expect((await plan(save("a.json", "Studio Anna", { features: ["Blog"] }), join(folder, "link.md"))).code).toBe(EXIT_OK);
    expect(lstatSync(join(folder, "link.md")).isSymbolicLink()).toBe(true);
    const second = readFileSync(join(folder, "target.md"), "utf8");
    expect(second).toContain("Studio Anna");
    expect(second).not.toBe(first);
  });

  it("a folder is refused, and a refused brief says that the earlier plan is still there", async () => {
    expect((await plan(save("a.json", "Studio Anna"), folder)).code).toBe(EXIT_ERROR);
    const out = join(folder, "PLAN.md");
    await plan(save("a.json", "Studio Anna"), out);
    const { code, output } = await plan(save("a.json", ""), out);
    expect(code).toBe(EXIT_ERROR);
    expect(output).toContain(`${out} was not changed: it is still from an earlier brief and may hold what was refused now.`);
    const missing = await plan(join(folder, "missing.json"), out);
    expect(missing.code).toBe(EXIT_ERROR);
    expect(missing.output).toContain(`${out} was not changed: it is still from an earlier brief.`);
  });
});

describe("a credential in a YAML comment", () => {
  const brief = (more: string): string => `project:\n  name: Studio\n  purpose: Company website\ngoals:\n  primaryOutcome: Enquiries\naudience:\n  primary: Local customers\nfeatures:\n  - Contact form\n${more}`;

  it.each([
    ["a line of its own", "# admin password: Hunter2-Qz9\n"],
    ["after a value", "notes: Call us #password: Hunter2-Qz9\n".replace("#", " # ")],
  ])("%s is refused, with its line and without its text", (_, more) => {
    const result = parseBrief(brief(more), "yaml");
    expect(result).toMatchObject({ ok: false, errors: [expect.stringContaining("A comment in line 10 looks like it holds")] });
    expect(JSON.stringify(result)).not.toContain("Hunter2");
  });

  it("a label and its value in the comments of two lines are found, also after values", () => {
    expect(parseBrief(brief("# Password:\n# Hunter2-Qz9\n"), "yaml").ok).toBe(false);
    expect(parseBrief(brief("notes: a # Password:\nsuccessMetrics: [b] # Hunter2-Qz9\n"), "yaml").ok).toBe(false);
  });

  it("a comment further down is no value of a label in an earlier one", () => {
    expect(parseBrief(`# Password:\n${brief("# Summer2026\n")}`, "yaml").ok).toBe(true);
  });

  it("ordinary comments and a # inside a value are none", () => {
    expect(parseBrief(brief('# Password reset is wanted\nnotes: "Colour #password"\n'), "yaml").ok).toBe(true);
  });
});
