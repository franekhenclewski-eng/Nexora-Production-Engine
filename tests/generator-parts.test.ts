/**
 * The parts of the generator that run nothing (ADR-0005): which plans it refuses and in what order, what it writes into the
 * files of a project, the metadata, the formats of the results and the report. Whole runs: generator.test.ts.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { ProjectMetadataSchema, projectMetadata } from "../src/generator/metadata.js";
import { BRAND_FILE, renderScaffold, templateFiles, TRIAL } from "../src/generator/render.js";
import { renderGenerationReport } from "../src/generator/report.js";
import { GenerationResultSchema, HARNESS_CHECKS, HarnessResultSchema, PROJECT_CHECKS, readHarnessResult } from "../src/generator/result.js";
import type { GenerationResult } from "../src/generator/result.js";
import { SCAFFOLDS } from "../src/generator/scaffold.js";
import { resolveStack } from "../src/generator/stack.js";
import { STRUCTURE_FILE } from "../src/generator/structure.js";
import type { ProjectBrief, ProjectPlan } from "../src/index.js";
import { buildPlan, loadBriefFile, validateBrief } from "../src/index.js";
import { hostId, KNOWN_HOSTS, OWN_PLATFORM_HOSTS } from "../src/knowledge/hosting.js";
import { COMMON_FILES, testScaffold, writeTemplates } from "./generator-scaffold.js";

const base = mkdtempSync(join(tmpdir(), "nexora-parts-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const astro = testScaffold(join(base, "astro"));
const next = { ...astro, id: "next-js", name: "Next.js", runsAsBuiltOn: ["vercel"] };
const svelte = { ...astro, id: "sveltekit", name: "SvelteKit", runtimes: ["static"] as const };
const scaffolds = [astro, next, svelte];

function planOf(brief: { name?: string; features?: string[]; locales?: string[]; constraints?: ProjectBrief["constraints"]; design?: ProjectBrief["design"] } = {}): ProjectPlan {
  const { name = "Acme", features = ["Contact form"], locales, constraints, design } = brief;
  const valid = validateBrief({ project: { name, purpose: "Company site", locales }, goals: { primaryOutcome: "More calls" }, audience: { primary: "Local clients" }, features, constraints, design });
  if (!valid.ok) throw new Error(valid.errors.join("\n"));
  return buildPlan(valid.brief, { today: "2026-12-23" });
}

const outcome = (plan: ProjectPlan, among = scaffolds): string => {
  const resolution = resolveStack(plan, among);
  return resolution.ok ? `${resolution.scaffold.id} ${plan.stack.runtime}` : resolution.code;
};

describe("resolveStack", () => {
  const EXAMPLES = fileURLToPath(new URL("../examples/briefs/", import.meta.url));

  it("gives every example plan its scaffold, or refuses it", () => {
    const found = readdirSync(EXAMPLES).map((file) => {
      const brief = loadBriefFile(join(EXAMPLES, file));
      if (!brief.ok) throw new Error(brief.pretty);
      const plan = buildPlan(brief.brief, { today: "2026-12-23" });
      expect(outcome(plan, [...SCAFFOLDS]), file).toBe(outcome(plan));
      return [file.replace(/\.\w+$/, ""), outcome(plan)];
    });
    expect(Object.fromEntries(found)).toEqual({
      "clinic-modernization": "astro static",
      "en-blog-cms": "astro static",
      "en-outdoor-shop": "next-js server",
      "eshop-handmade": "next-js server",
      "eshop-missing-payment": "plan-blocked",
      "member-portal": "next-js server",
      "pl-architecture-portfolio": "sveltekit static",
      "pl-bakery-website": "astro static",
      "pl-foundation-donations": "astro server",
      "pl-restaurant-booking": "astro static",
      "saas-landing-minimal": "astro static",
    });
  });

  it("refuses for the first reason that applies, and never takes another framework", () => {
    const plan = planOf();
    const stack = { ...plan.stack, frameworkId: "sveltekit", runtime: "server" as const, hostingId: "github-pages" };
    const at = (changes: Partial<ProjectPlan["stack"]>, readiness: ProjectPlan["readiness"] = "ready-with-assumptions"): string => outcome({ ...plan, readiness, stack: { ...stack, ...changes } });
    expect(at({ frameworkId: null, backendId: "django" }, "blocked")).toBe("plan-blocked");
    expect(at({ frameworkId: null, backendId: "django" })).toBe("framework-unrecognized");
    expect(at({ frameworkId: "wix", backendId: "django" })).toBe("backend-unsupported");
    expect(at({ frameworkId: "wix" })).toBe("framework-unsupported");
    expect(at({})).toBe("runtime-unsupported");
    expect(at({ frameworkId: "next-js" })).toBe("hosting-incompatible");
    expect(at({ frameworkId: "next-js", hostingId: "vercel" })).toBe("next-js server");
  });

  it("refuses what real briefs ask for and no scaffold has", () => {
    const login = ["Member login"];
    expect(outcome(planOf({ constraints: { preferredStack: "TYPO3" } }))).toBe("framework-unrecognized");
    expect(outcome(planOf({ constraints: { preferredStack: "WordPress" } }))).toBe("framework-unsupported");
    expect(outcome(planOf({ features: login, constraints: { preferredStack: "Astro with Django" } }))).toBe("backend-unsupported");
    expect(outcome(planOf({ features: login, constraints: { preferredStack: "SvelteKit" } }))).toBe("runtime-unsupported");
  });

  /** The known hosts that run no server at all, by a name that means nothing else. */
  const STATIC_ONLY = KNOWN_HOSTS.filter(({ runs }) => runs.length === 0);

  it("knows hosts that run no server", () => expect(STATIC_ONLY.map(hostId)).toEqual(["github-pages", "gitlab-pages", "amazon-s3", "static-hosting"]));

  it.each(STATIC_ONLY.map((host) => [host.name, hostId(host)]))("refuses %s for a server also where the plan only asks about it, and gives its question; static files are fine there", (hosting, hostingId) => {
    const plan = planOf({ features: ["Member login"], constraints: { preferredStack: "Astro", hosting } });
    expect(plan.readiness).toBe("ready-with-assumptions");
    const question = plan.gaps.find(({ id }) => id === "hosting-conflict")?.question ?? "";
    expect(question).toContain(`("${hosting}") cannot run the planned site`);
    const message = `The hosting "${hostingId}" cannot run the site, which needs a host that runs Node.js`;
    expect(resolveStack(plan, scaffolds)).toEqual({
      ok: false,
      code: "hosting-incompatible",
      message: `${message}. Change the hosting in the brief, or what needs the server, and plan it again`,
      questions: [question],
      hosting: { status: "incompatible", hostingId, message },
    });
    expect(resolveStack(planOf({ constraints: { preferredStack: "Astro", hosting } }), scaffolds).hosting?.status).toBe("compatible");
  });

  it("refuses such a hosting as a blocked plan where the plan itself is sure, with the same question", () => {
    const resolution = resolveStack(planOf({ features: ["Online shop"], constraints: { preferredStack: "Next.js", hosting: "GitHub Pages" } }), scaffolds);
    expect(resolution).toMatchObject({ ok: false, code: "plan-blocked" });
    expect(resolution.ok ? [] : resolution.questions).toContainEqual(expect.stringContaining('The hosting ("GitHub Pages") cannot run the planned site.'));
  });

  it("hands on the questions of a blocked plan and names the scaffolds there are", () => {
    const blocked: ProjectPlan = { ...planOf(), readiness: "blocked", blockingQuestions: ["Which provider?"] };
    expect(resolveStack(blocked, scaffolds)).toMatchObject({ questions: ["Which provider?"], hosting: null });
    const unsupported = resolveStack(planOf({ constraints: { preferredStack: "WordPress" } }), scaffolds);
    expect(unsupported).toMatchObject({ message: 'The engine has no scaffold for the framework "wordpress"; it has: astro, next-js, sveltekit', questions: [] });
  });

  it.each([
    ["no hosting", "Contact form", undefined, "not-chosen"],
    ["static files on a host the engine does not know", "Contact form", "home.pl", "unknown"],
    ["static files, with a text that names no host", "Contact form", "Our own machine", "unknown"],
    ["static files, with several hosts", "Contact form", "Vercel or Netlify", "unknown"],
    ["static files on a platform that only hosts what is built in it", "Contact form", "Wix", "unconfirmed"],
    ["a server, with a text that names no host", "Member login", "Our own machine", "unconfirmed"],
    ["static files on a known host", "Contact form", "GitHub Pages", "compatible"],
    ["static files on a host with a platform of its own", "Contact form", "Cloudflare", "compatible"],
    ["a server on a machine of one's own", "Member login", "VPS", "compatible"],
    ["a server on a hosting for Node.js", "Member login", "Node.js hosting", "compatible"],
    ["a server on a host the engine does not know", "Member login", "home.pl", "unconfirmed"],
    ["a server on shared hosting", "Member login", "Shared hosting", "unconfirmed"],
    ["a hosting that is not settled", "Member login", "GitHub Pages for now", "unconfirmed"],
    ["a server, with several hosts", "Member login", "Vercel or Netlify", "unconfirmed"],
  ])("judges the hosting: %s", (_name, feature, hosting, status) => {
    const resolution = resolveStack(planOf({ features: [feature], constraints: { hosting } }), scaffolds);
    expect(resolution.hosting?.status).toBe(status);
    expect(resolution.ok).toBe(true);
    // Only a host that the engine knows is said to run the site.
    expect(/^The hosting "[a-z-]+" runs the site/.test(resolution.hosting?.message ?? "")).toBe(status === "compatible");
    expect(/Node\.js/.test(resolution.hosting?.message.replace(/^The hosting "[^"]*"/, "") ?? "")).toBe(feature === "Member login");
  });

  it.each([
    ["Contact form", "Wix", "Wix"],
    ["Contact form", "Webflow", "Webflow"],
    ["Contact form", "WordPress", "WordPress.com"],
    ["Member login", "Webflow", "Webflow"],
  ])("%s, with %s required and %s as the hosting: warns of it also where the plan asks nothing, as the site may be built there", (feature, required, hosting) => {
    const plan = planOf({ features: [feature], constraints: { preferredStack: "Astro", mustUse: [required], hosting } });
    expect(plan.gaps.filter(({ id }) => id.startsWith("hosting"))).toEqual([]);
    expect(resolveStack(plan, scaffolds)).toMatchObject({ ok: true, hosting: { status: "unconfirmed", hostingId: null } });
  });

  it("does not warn of an unknown host of static files for a CMS that hosts no sites, nor of a known one for a site builder", () => {
    const status = (required: string, hosting: string): string | undefined => resolveStack(planOf({ constraints: { mustUse: [required], hosting } }), scaffolds).hosting?.status;
    expect(status("Sanity", "home.pl")).toBe("unknown");
    expect(status("Wix", "Vercel")).toBe("compatible");
  });

  it("says where a server needs another adapter; whether the framework does is a fact of its scaffold", () => {
    const status = (preferredStack: string, hosting: string): string | undefined => resolveStack(planOf({ features: ["Member login"], constraints: { preferredStack, hosting } }), scaffolds).hosting?.status;
    for (const id of OWN_PLATFORM_HOSTS) {
      const host = KNOWN_HOSTS.find((known) => hostId(known) === id);
      expect(status("Astro", host?.name ?? ""), id).toBe("adapter-needed");
      expect(status("Next.js", host?.name ?? ""), id).toBe(id === "vercel" ? "compatible" : "adapter-needed");
    }
  });
});

describe("renderScaffold", () => {
  const rendered = (plan: ProjectPlan, scaffold = astro): Map<string, string> => new Map(renderScaffold(scaffold, plan).files.map(({ path, content }) => [path, content.toString()]));
  /** What a program that imports a file of data gets. */
  const siteOf = (files: Map<string, string>, path = "src/site.ts"): unknown => {
    const { outputText, diagnostics } = ts.transpileModule(files.get(path) ?? "", { reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS } });
    expect(diagnostics).toEqual([]);
    const site = {};
    new Function("exports", outputText)(site);
    return site;
  };

  it("gives the stored files their names, later folders the last word and the hooks their mode", () => {
    const own = testScaffold(join(base, "own"), { "src/page.txt": "own", "harness/behaviour.json": '{"own":true}', "nested/_gitignore": "kept", ".githooks.md": "" });
    const { files, frameworkVersion, variables } = renderScaffold(own, planOf());
    expect(files.map(({ path }) => path)).toEqual([
      ".env.example", ".githooks.md", ".githooks/pre-commit", ".github/workflows/ci.yml", ".gitignore", ".npmrc", "README.md", "eslint.config.js", "harness/behaviour.json", "harness/run.js", "nested/_gitignore",
      "package-lock.json", "package.json", "public/favicon.svg", "public/robots.txt", "src/design/brand.css", "src/env.ts", "src/page.txt", "src/site.ts", "src/structure/pages.ts", "vendor/test-framework.tgz",
    ]);
    expect(files.filter(({ executable }) => executable).map(({ path }) => path)).toEqual([".githooks/pre-commit"]);
    const text = (name: string) => files.find(({ path }) => path === name)?.content;
    expect(text("harness/behaviour.json")?.toString()).toBe('{"own":true}');
    expect(text("vendor/test-framework.tgz")).toEqual(COMMON_FILES["vendor/test-framework.tgz"]);
    expect({ frameworkVersion, variables }).toEqual({ frameworkVersion: "1.2.3", variables: ["CONTENT_KEY"] });
  });

  it("names the variable that opens closed pages only where the plan has such pages, and with no value", () => {
    const [open, closed] = [planOf(), planOf({ features: ["Member login"] })];
    expect([open, closed].map(({ site }) => site.pages.some(({ access }) => access !== "public"))).toEqual([false, true]);
    const scaffold = testScaffold(join(base, "closed"));
    const of = (plan: ProjectPlan, name: string) => renderScaffold(scaffold, plan).files.find(({ path }) => path === name)?.content.toString() ?? "";
    for (const name of ["src/env.ts", ".env.example"]) expect(of(open, name)).toBe(COMMON_FILES[name]);
    expect(renderScaffold(scaffold, closed).variables).toEqual(["CONTENT_KEY", TRIAL.variable]);
    expect(of(closed, "src/env.ts")).toBe(`export const optionalEnv: readonly string[] = ["${TRIAL.variable}"];\n`);
    expect(of(closed, ".env.example")).toMatch(new RegExp(`\\b${TRIAL.value}\\b[^]*\\n${TRIAL.variable}=\\n$`));
  });

  it("reads the version of the framework also from the dependencies, which count before those for the development", () => {
    const manifest = JSON.stringify({ dependencies: { "test-framework": "4.5.6" }, devDependencies: { "test-framework": "1.0.0" } });
    expect(renderScaffold(testScaffold(join(base, "runtime"), { "package.json": manifest }), planOf()).frameworkVersion).toBe("4.5.6");
  });

  it("names the package after the slug, in both files, and changes nothing else in them", () => {
    const files = rendered(planOf({ name: "Piekarnia Złoty Kłos" }));
    const slug = "piekarnia-zloty-klos";
    const lock = JSON.parse(COMMON_FILES["package-lock.json"] as string) as { packages: Record<string, object> };
    expect(JSON.parse(files.get("package.json") ?? "")).toEqual({ ...JSON.parse(COMMON_FILES["package.json"] as string), name: slug });
    expect(JSON.parse(files.get("package-lock.json") ?? "")).toEqual({ ...lock, name: slug, packages: { ...lock.packages, "": { ...lock.packages[""], name: slug } } });
  });

  it.each([
    "\"; process.exit(1); //",
    "`${process.env.HOME}`",
    "A $& B $1 $` $' $$",
    "{{slug}} {{name}}",
    "*/ </script><script>alert(1)</script>",
    "[x](javascript:alert(1)) ![y](https://example.com/z.png)",
    "Line one\nLine two\\",
    "Łódź \u2028 日本 🥐 'single' \\u0041",
    'name: string = "Example site"',
  ])("keeps the name %j a text, in the code and in the README", (name) => {
    const files = rendered(planOf({ name, locales: ["pl", "en", "zh-Hant"] }));
    expect(siteOf(files)).toEqual({ name, locales: ["pl", "en", "zh-Hant"] });
    const readme = (files.get("README.md") ?? "").split("\n");
    expect(readme).toHaveLength(4);
    expect(readme[0]).toMatch(/^# \S/);
    // No link, no picture, no element, no code and no second token.
    expect(files.get("README.md")).not.toMatch(/(?<!\\)[[\]`]|<|\{\{example/);
  });

  it("keeps the titles of pages and blocks a text, whatever stands in them", () => {
    const plan = planOf({ locales: ["pl", "en"], features: ["Contact form", "Blog"] });
    const title = "\"; process.exit(1); // `${process.env.HOME}` $& */ </script>{{slug}} \\ \n \u2028 \ud800 \u202e قائمة";
    const titled = <Titled extends { title: string | null }>(titles: Titled[]): Titled[] => titles.map((one) => ({ ...one, title }));
    const site = { ...plan.site, pages: plan.site.pages.map((page) => ({ ...page, versions: titled(page.versions), blocks: page.blocks.map((block) => ({ ...block, titles: titled(block.titles) })) })) };
    const { structure } = siteOf(rendered({ ...plan, site }), STRUCTURE_FILE) as { structure: ProjectPlan["site"] };
    expect(structure.pages.flatMap(({ versions }) => versions)).toEqual(site.pages.flatMap(({ versions }) => versions));
    expect(structure.pages.flatMap(({ blocks }) => blocks.flatMap(({ titles }) => titles))).toEqual(site.pages.flatMap(({ blocks }) => blocks.flatMap(({ titles }) => titles)));
  });

  it("takes nothing of the brief but the name, the languages, the titles of pages and blocks, the character and the main colour, and writes the name into two files", () => {
    // This wish is too long for a title, so only a mark and an address are made of it.
    const files = [...rendered(planOf({ name: "Studio Nord", features: ["Kontakt mit Frau Musterfrau, die nur dienstags und nur nach Absprache im Hause ist"], design: { character: "calm", primaryColor: "#00a19a" } }))];
    for (const other of ["Company site", "More calls", "Local clients", "Musterfrau"]) expect(JSON.stringify(files)).not.toContain(other);
    expect(files.filter(([, content]) => content.includes("Studio Nord")).map(([path]) => path)).toEqual(["README.md", "src/site.ts"]);
    const titled = [...rendered(planOf({ features: ["Falconry weekends"] }))].filter(([, content]) => content.includes("Falconry weekends"));
    expect(titled.map(([path]) => path)).toEqual([STRUCTURE_FILE]);
    for (const look of ["calm", "#00a19a"]) expect(files.filter(([, content]) => content.includes(look)).map(([path]) => path)).toEqual([BRAND_FILE]);
  });

  it("NX-AUD-169 refuses a template file with the path of a file that it writes itself, and changes only those that it may, which the documents name", () => {
    for (const path of [BRAND_FILE, "public/favicon.svg", STRUCTURE_FILE]) {
      const scaffold = testScaffold(mkdtempSync(join(base, "own-file-")), { [path]: "own" });
      expect(() => renderScaffold(scaffold, planOf()), path).toThrow(`has a ${path}, which the generator writes itself`);
    }
    const own = testScaffold(mkdtempSync(join(base, "changed-")), { "src/other.ts": "Example site {{name}}" });
    const asStored = new Map([["_gitignore", ".gitignore"], ["_npmrc", ".npmrc"], ["_eslint.config.js", "eslint.config.js"]]);
    const stored = new Map(own.templates("static").flatMap((folder) => templateFiles(folder).map((path) => [asStored.get(path) ?? path, readFileSync(join(folder, path))])));
    const changedBy = (plan: ProjectPlan): string[] => {
      const files = new Map(renderScaffold(own, plan).files.map(({ path, content }) => [path, Buffer.from(content)]));
      return [...stored].filter(([path, content]) => files.get(path)?.equals(content) !== true).map(([path]) => path).sort();
    };
    expect(changedBy(planOf({ name: "Studio Nord" }))).toEqual([".github/workflows/ci.yml", "README.md", "package-lock.json", "package.json", "src/site.ts"]);
    const withClosedPages = changedBy(planOf({ name: "Studio Nord", features: ["Member login"] }));
    expect(withClosedPages).toEqual([".env.example", ".github/workflows/ci.yml", "README.md", "package-lock.json", "package.json", "src/env.ts", "src/site.ts"]);
    for (const [document, start] of [
      ["architecture/adr/0005-project-generator.md", "The generator changes "],
      ["architecture/adr/0009-pages-of-a-generated-project.md", "The only exceptions stand in a closed list with a test"],
      ["architecture/OVERVIEW.md", "The same few files change in every project"],
    ] as const) {
      const text = readFileSync(join(import.meta.dirname, "../docs", document), "utf8");
      expect(text, document).toContain(start);
      // To the end of the paragraph or of the point of a list.
      const passage = text.slice(text.indexOf(start)).split(/\n(?:- |\n)/)[0] ?? "";
      expect(withClosedPages.filter((path) => !passage.includes(`\`${path}\``)), document).toEqual([]);
    }
  });

  it("finds no file in the template folders of the engine that Git does not track: each would go into every project", () => {
    const untracked = (folder: string): string[] => {
      const tracked = execFileSync("git", ["-C", folder, "ls-files", "-z"], { encoding: "utf8" }).split("\0");
      return templateFiles(folder).filter((path) => !tracked.includes(path));
    };
    for (const scaffold of SCAFFOLDS) for (const runtime of scaffold.runtimes) for (const folder of scaffold.templates(runtime)) expect(untracked(folder), folder).toEqual([]);
    // The look itself works: an ignored file counts.
    const folder = writeTemplates(join(base, "tracked"), { ".gitignore": ".env\n", "src/a.ts": "" });
    for (const args of [["init", "-q"], ["add", "."]]) execFileSync("git", ["-C", folder, ...args]);
    writeTemplates(folder, { ".env": "", "src/.DS_Store": "" });
    expect(untracked(folder).filter((path) => !path.startsWith(".git/")).sort()).toEqual([".env", "src/.DS_Store"]);
  });

  it.each([
    ["src/site.ts", "export const name = 1;\n", "exactly once"],
    ["src/site.ts", `${COMMON_FILES["src/site.ts"]}${COMMON_FILES["src/site.ts"]}`, "exactly once"],
    ["README.md", "# {{nmae}}\n", "unknown placeholder {{nmae}}"],
    ["package.json", "{}", "lacks test-framework"],
  ])("refuses a defect in a template: %s with %j", (path, content, message) => {
    const broken = testScaffold(mkdtempSync(join(base, "broken-")), { [path]: content });
    expect(() => renderScaffold(broken, planOf())).toThrow(message);
  });
});

describe("the metadata of a project", () => {
  const made = { planDigest: "c".repeat(64), frameworkVersion: "7.5.3", generatedAt: "2026-12-23T10:00:00.000Z" };

  it("states what the project is and what it was made from, and nothing else of the brief", () => {
    const plan = planOf({ name: "Studio", locales: ["pl"], features: ["Contact form"], constraints: { preferredStack: "SvelteKit", mustUse: ["Sanity"], hosting: "Vercel" } });
    expect(projectMetadata(plan, svelte, made)).toEqual({
      schemaVersion: 2,
      slug: "studio",
      name: "Studio",
      framework: { id: "sveltekit", version: "7.5.3" },
      runtime: "static",
      hostingId: "vercel",
      cmsId: "sanity",
      commerceId: null,
      locales: ["pl"],
      indexing: "allowed",
      pages: [
        { id: "home", type: "home", access: "public", linked: true, versions: [{ locale: "pl", address: "/" }], blocks: [{ id: "introduction", form: null, needs: [] }] },
        { id: "contact", type: "content", access: "public", linked: true, versions: [{ locale: "pl", address: "/kontakt/" }], blocks: [{ id: "contact-form", form: "contact-form", needs: ["form-email-delivery"] }] },
        { id: "privacy", type: "legal", access: "public", linked: true, versions: [{ locale: "pl", address: "/polityka-prywatnosci/" }], blocks: [{ id: "privacy", form: null, needs: [] }] },
      ],
      everywhere: [{ id: "editing", form: null, needs: ["cms-access"] }],
      plan: { schemaVersion: 1, digest: made.planDigest },
      engineVersion: plan.engineVersion,
      scaffold: { id: "sveltekit", version: 7 },
      generatedAt: made.generatedAt,
    });
  });

  it("names the server and the shop platform that the plan has", () => {
    const plan = planOf({ features: ["Online shop with payments"], constraints: { preferredStack: "Next.js", mustUse: ["Shopify"] } });
    expect(projectMetadata(plan, next, made)).toMatchObject({ runtime: "server", commerceId: "shopify", hostingId: null });
  });

  it("names each page by its ids and addresses in every language, and no title", () => {
    const plan = planOf({ locales: ["en", "pt-BR"], features: ["Blog", "Falconry weekends"] });
    const { pages, everywhere } = projectMetadata(plan, astro, made);
    expect(pages.find(({ type }) => type === "home")?.versions).toEqual([{ locale: "en", address: "/" }, { locale: "pt-BR", address: "/pt-br/" }]);
    expect(pages.find(({ type }) => type === "entry")?.versions).toEqual([{ locale: "en", address: "/blog/:entry/" }, { locale: "pt-BR", address: "/pt-br/blog/:entry/" }]);
    expect(everywhere).toEqual(plan.site.everywhere.map(({ id, form, needs }) => ({ id, form, needs })));
    expect(JSON.stringify({ pages, everywhere })).not.toContain("Falconry weekends");
  });

  it("needs an exact version of the framework", () => {
    for (const frameworkVersion of ["^7.5.3", "latest", "file:x", "7.5"]) expect(() => projectMetadata(planOf(), astro, { ...made, frameworkVersion })).toThrow();
  });

  it("is refused by its schema when a part is missing or of another kind", () => {
    const good = projectMetadata(planOf(), astro, made);
    expect(ProjectMetadataSchema.safeParse(good).success).toBe(true);
    for (const change of [{ schemaVersion: 1 }, { slug: "../x" }, { locales: [] }, { runtime: "edge" }, { plan: { schemaVersion: 1, digest: "0" } }, { generatedAt: "today" }, { cmsId: undefined }, { indexing: "perhaps" }, { indexing: undefined }, { pages: [] }, { pages: good.pages.map((page) => ({ ...page, access: "secret" })) }, { everywhere: undefined }]) {
      expect(ProjectMetadataSchema.safeParse({ ...good, ...change }).success, JSON.stringify(change)).toBe(false);
    }
  });
});

describe("the result of the harness", () => {
  const passed = {
    schemaVersion: 3,
    status: "passed",
    startedAt: "2026-12-23T10:00:00.000Z",
    node: "v24.22.3",
    checks: HARNESS_CHECKS.map((id) => ({ id, status: "passed", durationMs: 1, details: [] as string[] })),
    pages: { versions: [], unplanned: { pages: [], forms: [] } },
    findings: [],
    tests: null,
    open: null,
  };
  const problems = (value: unknown): string[] => {
    const result = HarnessResultSchema.safeParse(value);
    return result.success ? [] : result.error.issues.map(({ path }) => path.join("."));
  };

  it("holds every check once", () => {
    expect(problems(passed)).toEqual([]);
    expect(problems({ ...passed, checks: passed.checks.slice(1) })).toEqual(["checks"]);
    expect(problems({ ...passed, checks: [] })).toEqual(["checks"]);
    expect(problems({ ...passed, checks: [...passed.checks, passed.checks[0]] })).toEqual(["checks"]);
    expect(problems({ ...passed, checks: [passed.checks[1], ...passed.checks.slice(1)] })).toEqual(["checks"]);
    expect(problems({ ...passed, checks: [{ ...passed.checks[0], id: "install" }, ...passed.checks.slice(1)] })).toEqual(["checks.0.id"]);
  });

  it("of another version is refused for that alone, as the harness of an older project writes it", () => {
    for (const schemaVersion of [1, 2, 4]) {
      const { pages: _pages, findings: _findings, tests: _tests, open: _open, ...old } = { ...passed, schemaVersion, checks: passed.checks.filter(({ id }) => id !== "pages") };
      expect(readHarnessResult(JSON.stringify(old), 0)).toEqual({ ok: false, problems: [`it has version ${schemaVersion} of the format, and this engine reads version 3`] });
      expect(problems({ ...passed, schemaVersion })).toEqual(["schemaVersion"]);
    }
  });

  it("says what its check of the pages found, unless that was skipped", () => {
    const withPages = (status: string, pages: unknown): string[] => problems({ ...passed, status: status === "passed" ? "passed" : "failed", checks: passed.checks.map((check) => (check.id === "pages" ? { ...check, status } : check)), pages });
    expect(withPages("passed", null)).toEqual(["pages"]);
    expect(withPages("skipped", passed.pages)).toEqual(["pages"]);
    expect(withPages("skipped", null)).toEqual([]);
    // One that failed has found something, or ended before it did.
    for (const pages of [passed.pages, null]) expect(withPages("failed", pages)).toEqual([]);
  });

  /** A result of which the check "project" has failed: only then there are findings. */
  const unclean = { ...passed, status: "failed", checks: passed.checks.map((check) => (check.id === "project" ? { ...check, status: "failed" } : check)) };

  it("holds findings of closed kinds, whole numbers of tests and the open points of the content", () => {
    expect(problems({ ...unclean, findings: [{ kind: "secret", message: "x".repeat(501) }], tests: { total: 3, passed: 2 }, open: { required: 1, total: 2, points: [{ id: "home/introduction", what: "text", required: true }] } })).toEqual([]);
    expect(problems({ ...unclean, findings: [{ kind: "opinion", message: "x" }] })).toEqual(["findings.0.kind"]);
    expect(problems({ ...unclean, findings: [{ kind: "secret", message: "x".repeat(502) }] })).toEqual(["findings.0.message"]);
    expect(problems({ ...unclean, findings: Array.from({ length: 41 }, () => ({ kind: "secret", message: "x" })) })).toEqual(["findings"]);
    expect(problems({ ...passed, tests: { total: 1.5, passed: -1 } })).toEqual(["tests.total", "tests.passed"]);
    expect(problems({ ...passed, open: { required: 0, total: 2001, points: Array.from({ length: 2001 }, () => 1) } })).toEqual(["open.points"]);
    for (const place of ["pages", "findings", "tests", "open"]) expect(problems({ ...passed, [place]: undefined }), place).toEqual([place]);
  });

  it("does not contradict itself: no finding of a check that passed, and no more passed tests than there are", () => {
    expect(problems({ ...passed, findings: [{ kind: "secret", message: "x" }] })).toEqual(["findings"]);
    expect(problems({ ...passed, tests: { total: 1, passed: 9 } })).toEqual(["tests.passed"]);
    expect(problems({ ...passed, tests: { total: 9, passed: 9 } })).toEqual([]);
    // It can have failed for another reason than a finding.
    expect(problems(unclean)).toEqual([]);
  });

  it("is refused for the number of its checks before these are judged one by one", () => {
    expect(readHarnessResult(JSON.stringify({ ...passed, checks: Array.from({ length: 1000 }, () => ({})) }), 0)).toEqual({ ok: false, problems: [`checks: must hold each of these once: ${HARNESS_CHECKS.join(", ")}`] });
  });

  it("knows three outcomes of a check, and its time in whole milliseconds", () => {
    const withFirst = (change: object): unknown => ({ ...passed, checks: [{ ...passed.checks[0], ...change }, ...passed.checks.slice(1)] });
    expect(problems(withFirst({ status: "warned" }))).toEqual(["checks.0.status"]);
    for (const durationMs of [-1, 0.5]) expect(problems(withFirst({ durationMs }))).toEqual(["checks.0.durationMs"]);
  });

  it("agrees with its checks: a skipped one has not passed", () => {
    for (const status of ["failed", "skipped"]) {
      const checks = [...passed.checks.slice(0, -1), { ...passed.checks.at(-1), status }];
      expect(problems({ ...passed, checks })).toEqual(["status"]);
      expect(problems({ ...passed, checks, status: "failed" })).toEqual([]);
    }
    expect(problems({ ...passed, status: "failed" })).toEqual(["status"]);
  });

  it("has at most forty details in a check, and names twenty of its mistakes", () => {
    const lines = (count: number): string[] => Array.from({ length: count }, () => "x");
    const withDetails = (details: unknown[]): unknown => ({ ...passed, checks: [{ ...passed.checks[0], details }, ...passed.checks.slice(1)] });
    expect([problems(withDetails(lines(40))), problems(withDetails(lines(41)))]).toEqual([[], ["checks.0.details"]]);
    const result = readHarnessResult(JSON.stringify(withDetails(Array.from({ length: 30 }, () => 1))), 0);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect([result.problems.length, result.problems.at(-1)]).toEqual([21, "and 10 more"]);
  });

  it("counts only when the exit code agrees with it, and a wrong file is not quoted", () => {
    const failed = { ...passed, status: "failed", checks: [{ ...passed.checks[0], status: "failed" }, ...passed.checks.slice(1)] };
    expect(readHarnessResult(JSON.stringify(passed), 0)).toEqual({ ok: true, result: passed });
    expect(readHarnessResult(JSON.stringify(failed), 1)).toMatchObject({ ok: true });
    for (const code of [1, 3, null]) expect(readHarnessResult(JSON.stringify(passed), code)).toEqual({ ok: false, problems: [`it says "passed", but the exit code is ${code}`] });
    expect(readHarnessResult(JSON.stringify(failed), 0)).toEqual({ ok: false, problems: ['it says "failed", but the exit code is 0'] });
    for (const text of ["", "{ private words", "null", "[]", '{"schemaVersion":3}']) {
      const result = readHarnessResult(text, 0);
      expect(result.ok, text).toBe(false);
      expect(JSON.stringify(result), text).not.toContain("private words");
    }
  });
});

const GENERATED: GenerationResult = {
  schemaVersion: 3,
  generationId: "0123456789ab",
  status: "generated",
  dryRun: false,
  startedAt: "2026-12-23T10:00:00.000Z",
  durationMs: 21_340,
  engineVersion: "0.2.0",
  node: "v24.22.3",
  project: { slug: "acme", name: "Acme" },
  plan: { schemaVersion: 1, digest: "a".repeat(64), planningDate: null },
  stack: { frameworkId: "astro", frameworkVersion: "7.5.3", runtime: "static", cmsId: null, commerceId: null, hosting: { status: "not-chosen", hostingId: null, message: "No hosting is chosen yet" } },
  scaffold: { id: "astro", version: 1 },
  design: { character: "calm", primaryColor: null, notes: [] },
  destination: { path: "/home/me/nexora_projects/acme", created: true },
  files: ["README.md", "package.json"],
  commit: "b".repeat(40),
  secrets: { exampleFile: ".env.example", ignored: true, variables: ["CONTENT_KEY"] },
  planned: { pages: 1, versions: 1, forms: 0 },
  pages: {
    planned: { pages: 1, versions: 1, forms: 0 },
    complete: 1,
    needsConfiguration: 0,
    incomplete: 0,
    unsupported: 0,
    missing: 0,
    versions: [{ page: "home", locale: "en", address: "/", type: "home", state: "complete", reason: null, missingBlocks: [], missingForms: [], open: [], linked: true, entries: null }],
  },
  capabilities: [],
  integrations: [],
  assets: { needed: [], placed: 0, missing: 0 },
  content: { drafts: [], missing: [] },
  locales: [{ locale: "en", state: "complete", openTexts: 0, openTitles: 0, interfaceWords: true }],
  checks: PROJECT_CHECKS.map((id) => ({ id, status: "passed", durationMs: 1000, details: [], log: null })),
  tests: { total: 12, passed: 12 },
  findings: [],
  results: "/home/me/nexora_projects/.nexora/results/acme",
  problem: null,
  warnings: [],
  limitations: [{ id: "hosting", description: "No hosting is chosen yet", impact: "It cannot be put online", severity: "medium", disposition: "needs-decision", planned: null, about: [] }],
};
/** Of a run that did not compare a built site with its plan. */
const NOT_COMPARED = { pages: null, capabilities: null, integrations: null, assets: null, content: null, locales: null } as const;
const [START] = GENERATED.pages?.versions ?? [];
if (START === undefined) throw new Error("no page");
/** What can be open of a plan, each alone. */
const OPEN: Record<string, Partial<GenerationResult>> = {
  pages: { pages: { planned: { pages: 1, versions: 1, forms: 0 }, complete: 0, needsConfiguration: 0, incomplete: 1, unsupported: 0, missing: 0, versions: [{ ...START, state: "incomplete", reason: "not-built", open: [{ block: "introduction", state: "not-built" }] }] } },
  capabilities: { capabilities: [{ id: "contact-form", kind: "capability", state: "incomplete", reason: "not-built", pages: ["home"], evidence: "not-tried", by: [] }] },
  integrations: { integrations: [{ id: "cms-access", providerId: "sanity", state: "needs-configuration", reason: null, variables: ["CONTENT_TOKEN"], pages: ["home"] }] },
  assets: { assets: { needed: [{ page: "home", block: "gallery", kind: "picture" }], placed: 0, missing: 1 } },
  drafts: { content: { drafts: [{ page: "home", block: "introduction", locale: "en", what: "text" }], missing: [] } },
  texts: { content: { drafts: [], missing: [{ page: "home", block: null, locale: "en", what: "title" }] } },
  locales: { locales: [{ locale: "is", state: "incomplete", openTexts: 0, openTitles: 0, interfaceWords: false }] },
};

describe("the result of a generation", () => {
  it("is a generated project only with a commit, a place, every check passed and no problem", () => {
    const valid = (change: Partial<GenerationResult>): boolean => GenerationResultSchema.safeParse({ ...GENERATED, ...change }).success;
    expect(valid({})).toBe(true);
    const failed = GENERATED.checks.map((check, index) => (index === 3 ? { ...check, status: "failed" as const } : check));
    const problem = { code: "x", message: "y", details: [] };
    for (const change of [{ checks: failed }, { checks: GENERATED.checks.slice(1) }, { commit: null }, { destination: null }, { destination: { path: "/x", created: false } }, { problem }]) {
      expect(valid(change), JSON.stringify(change)).toBe(false);
    }
    for (const status of ["failed", "blocked", "would-generate"] as const) expect(valid({ status })).toBe(false);
  });

  it("has warnings as soon as one place of the plan is open, and only then", () => {
    const valid = (change: Partial<GenerationResult>): boolean => GenerationResultSchema.safeParse({ ...GENERATED, ...change }).success;
    for (const [place, change] of Object.entries(OPEN)) {
      expect([valid(change), valid({ ...change, status: "generated-with-warnings" })], place).toEqual([false, true]);
    }
    expect(valid({ status: "generated-with-warnings" })).toBe(false);
  });

  it("knows all six places of the comparison or none, and a project that was made has them", () => {
    const issues = (change: Partial<GenerationResult>): string[] | undefined => GenerationResultSchema.safeParse({ ...GENERATED, ...change }).error?.issues.map(({ path }) => path.join("."));
    const failed: Partial<GenerationResult> = { status: "failed", problem: { code: "x", message: "y", details: [] }, commit: null, destination: { path: "/x", created: false } };
    expect(issues(failed)).toBeUndefined();
    expect(issues({ ...failed, ...NOT_COMPARED })).toBeUndefined();
    for (const place of ["pages", "capabilities", "integrations", "assets", "content", "locales"]) expect(issues({ ...failed, [place]: null }), place).toEqual(["pages"]);
    expect(issues(NOT_COMPARED)).toEqual(["status"]);
    expect(issues({ planned: null })).toEqual(["status"]);
  });

  it("says of each limitation where it is built, or that somebody else has to act", () => {
    const [limitation] = GENERATED.limitations;
    if (limitation === undefined) throw new Error("no limitation");
    const valid = (change: object): boolean => GenerationResultSchema.safeParse({ ...GENERATED, limitations: [{ ...limitation, ...change }] }).success;
    expect([valid({}), valid({ disposition: "needs-client" }), valid({ disposition: "later-part", planned: "Stage II, Part III" }), valid({ disposition: "later-stage", planned: "Stage III" })]).toEqual([true, true, true, true]);
    for (const change of [{ planned: "Stage III" }, { disposition: "later-part" }, { disposition: "later-stage" }, { severity: "critical" }, { id: "something" }]) expect(valid(change), JSON.stringify(change)).toBe(false);
  });

  it("names a field that an older result of the same version does not have yet, and ignores one it does not know", () => {
    const { design: _added, ...older } = GENERATED;
    expect(GenerationResultSchema.safeParse(older).error?.issues.map(({ path }) => path)).toEqual([["design"]]);
    expect(GenerationResultSchema.parse({ ...GENERATED, later: 1 })).toEqual(GENERATED);
  });

  it("is refused at its version when that is an older one", () => {
    for (const schemaVersion of [1, 2]) expect(GenerationResultSchema.safeParse({ ...GENERATED, schemaVersion }).error?.issues.map(({ path }) => path)).toEqual([["schemaVersion"]]);
  });

  it("does not contradict itself", () => {
    const valid = (change: Partial<GenerationResult>): boolean => GenerationResultSchema.safeParse({ ...GENERATED, ...change }).success;
    const problem = { code: "x", message: "y", details: [] };
    const warnings = ["careful"];
    const nothing = { ...NOT_COMPARED, commit: null, checks: [], destination: { path: "/x", created: false } };
    const good: Partial<GenerationResult>[] = [
      { status: "generated-with-warnings", warnings },
      { ...nothing, status: "would-generate", dryRun: true },
      { ...nothing, status: "would-generate", dryRun: true, warnings },
      { ...nothing, status: "blocked", dryRun: true, problem, scaffold: null },
      { ...nothing, status: "failed", problem, warnings },
      { ...nothing, status: "failed", problem, stack: null, scaffold: null },
      // Every check passed, and then Git or the place refused it.
      { ...nothing, status: "failed", problem, checks: GENERATED.checks },
    ];
    const bad: Partial<GenerationResult>[] = [
      { warnings },
      { dryRun: true },
      { status: "generated-with-warnings" },
      { status: "generated-with-warnings", warnings, dryRun: true },
      { ...nothing, status: "failed" },
      { ...nothing, status: "blocked", scaffold: null },
      // Refused is a plan whose stack was read and led to no scaffold, and only that.
      { ...nothing, status: "blocked", problem },
      { ...nothing, status: "blocked", problem, stack: null, scaffold: null },
      { ...nothing, status: "failed", problem, scaffold: null },
      { ...nothing, status: "would-generate" },
      { ...nothing, status: "would-generate", dryRun: true, problem },
      ...[{ status: "failed", problem }, { status: "blocked", problem, scaffold: null }, { status: "would-generate", dryRun: true }].flatMap((change) => [
        { ...nothing, ...change, commit: GENERATED.commit } as Partial<GenerationResult>,
        { ...nothing, ...change, destination: GENERATED.destination } as Partial<GenerationResult>,
      ]),
    ];
    expect(good.filter((change) => !valid(change))).toEqual([]);
    expect(bad.filter(valid)).toEqual([]);
  });
});

describe("renderGenerationReport", () => {
  it("shows a generated project with its place, commit and checks", () => {
    const report = renderGenerationReport(GENERATED);
    expect(report).toContain("# NEXORA project generation: Acme\n\n> **GENERATED** — ");
    for (const part of ["- Project: `acme`\n", "- Files: 2, in the first commit `", "contract version 1", "- Run: `0123456789ab`, engine 0.2.0, Node.js `v24.22.3`, 21.3 s", "- Place: `/home/me/nexora_projects/acme`", "- Result and logs: `/home/me/nexora_projects/.nexora/results/acme`", "planned without a date", "`.env`, which Git ignores; ", `\`${"b".repeat(40)}\``, "| install | passed | 1.0 s |", "| design | passed | 1.0 s |", "its variables are `CONTENT_KEY`", "- Scaffold: `astro`, version 1 (framework `7.5.3`, static)", "- Hosting: not-chosen — No hosting is chosen yet"]) expect(report).toContain(part);
    expect(report).not.toMatch(/## (?:Problem|Warnings|Functions|Connections|Texts)/);
    expect(report).toContain("## Pages\n\n1 pages in 1 versions, with 0 forms: 1 complete, 0 to be configured, 0 incomplete, 0 with a part that a plan alone cannot build, 0 missing.\n\n## Limitations\n\n| What | Effect | Severity | What happens next |\n| --- | --- | --- | --- |\n| No hosting is chosen yet | It cannot be put online | medium | somebody has to decide |\n");
    expect(report).toContain("- Unit tests of the project: 12 of 12 passed\n");
    expect(renderGenerationReport({ ...GENERATED, stack: GENERATED.stack && { ...GENERATED.stack, runtime: "server" } })).toContain("(framework `7.5.3`, server)");
  });

  it("says whose colours the design has, and what became of the client's", () => {
    expect(renderGenerationReport(GENERATED)).toContain("\n- Design: `calm`, with its default colours, as the brief gives none; the client has to approve them\n- Files: ");
    const report = renderGenerationReport({ ...GENERATED, design: { character: "warm", primaryColor: "#ffd400", notes: ["Dark text", "A darker *border*"] } });
    expect(report).toContain("\n- Design: `warm`, with the client's main colour `#ffd400`\n  - Dark text\n  - A darker \\*border\\*\n- Files: ");
  });

  it("shows what is open of the plan, each part under its own heading and at most forty lines of each", () => {
    const report = renderGenerationReport({ ...GENERATED, ...Object.assign({}, ...Object.values(OPEN)) as Partial<GenerationResult>, status: "generated-with-warnings" });
    expect(report.match(/^## .*/gm)).toEqual(["## Checks", "## Pages", "## Functions", "## Connections", "## Texts, files and languages", "## Limitations"]);
    for (const part of [
      "every check passed. Read what is still open below.",
      "| home | en | / | incomplete: not built yet | introduction \\(not-built\\) |",
      "| contact-form | incomplete: not built yet | home | no |",
      "| cms-access | sanity | needs-configuration | CONTENT\\_TOKEN | home |",
      "- Texts: 0 missing, 0 drafts; titles: 1 missing\n- Files: 1 places, 0 filled \\(home, gallery: picture\\)\n- is: incomplete, 0 open texts, 0 open titles, no words of the interface\n",
      "| home | — | en | title missing |",
    ]) expect(report).toContain(part);

    const versions = Array.from({ length: 43 }, (_, index) => ({ ...START, page: `page-${index}`, state: "missing" as const }));
    const long = renderGenerationReport({ ...GENERATED, status: "generated-with-warnings", pages: { planned: { pages: 43, versions: 43, forms: 0 }, complete: 0, needsConfiguration: 0, incomplete: 0, unsupported: 0, missing: 43, versions } });
    expect(long.match(/^\| page-\d+ /gm)).toHaveLength(40);
    expect(long).toContain("\n\nand 3 more\n");
  });

  it("shows the warnings, the planning date, secrets that Git does not ignore and why a check was skipped", () => {
    const checks = GENERATED.checks.map((check) => (check.id === "links" ? { ...check, status: "skipped" as const, details: ["there is no build"] } : check));
    const plan = GENERATED.plan && { ...GENERATED.plan, planningDate: "2026-12-23" };
    // A check that passed can say something, too; that stands in result.json only.
    checks[1] = { id: "project", status: "passed", durationMs: 1, details: ["all well"], log: null };
    checks[8] = { id: "responsive", status: "skipped", durationMs: 1, details: [], log: null };
    const report = renderGenerationReport({ ...GENERATED, status: "generated-with-warnings", warnings: ["careful"], plan, checks, secrets: { exampleFile: ".env.example", ignored: false, variables: [] } });
    for (const part of ["> **GENERATED WITH WARNINGS** — ", "## Warnings\n\n- careful\n", "planned on 2026-12-23", "which Git does **not** ignore; it needs none yet (`.env.example`)", "links:\n\n- there is no build\n"]) expect(report).toContain(part);
    for (const part of ["all well", "responsive:"]) expect(report).not.toContain(part);
  });

  it("never shows a failed or blocked run as a project", () => {
    const problem = { code: "checks-failed", message: "Not every check passed", details: [] };
    const checks = GENERATED.checks.map((check) => (check.id === "build" ? { ...check, status: "failed" as const, details: ["error in page"] } : check));
    const failed = renderGenerationReport({ ...GENERATED, status: "failed", problem, checks, commit: null, destination: { path: "/p/acme", created: false } });
    expect(failed).toContain("> **FAILED** — no project was made.");
    for (const part of ["Place it would have: `/p/acme`", "| build | failed |", "build:\n\n- error in page", "Not every check passed (`checks-failed`)"]) expect(failed).toContain(part);
    expect(renderGenerationReport({ ...GENERATED, status: "blocked" })).toContain("> **BLOCKED**");
    const dry = renderGenerationReport({ ...GENERATED, ...NOT_COMPARED, status: "would-generate", dryRun: true, commit: null });
    expect(dry).not.toContain("## Pages");
    for (const part of ["> **DRY RUN**", "- Planned: 1 pages in 1 versions, with 0 forms\n", "- Files it would write: 2\n"]) expect(dry).toContain(part);
    expect(failed).not.toContain("GENERATED");
  });

  it("escapes what comes from outside: the name, a path, output of a program", () => {
    const hostile = "# <img src=x> [a](b)\n## Problem `c`";
    const report = renderGenerationReport({
      ...GENERATED,
      status: "failed",
      project: { slug: "acme", name: hostile },
      destination: { path: "/a\n# c", created: false },
      results: "/a`c",
      stack: GENERATED.stack && { ...GENERATED.stack, hosting: { status: "unknown", hostingId: null, message: hostile } },
      problem: { code: "checks-failed", message: hostile, details: [hostile] },
      checks: [{ id: "build", status: "failed", durationMs: 1, details: [hostile], log: null }],
      warnings: [hostile],
      pages: GENERATED.pages && { ...GENERATED.pages, complete: 0, missing: 1, versions: [{ ...START, state: "missing", address: hostile }] },
      limitations: GENERATED.limitations.map((limitation) => ({ ...limitation, description: hostile })),
    });
    expect(report.match(/^#+ .*/gm)).toEqual([expect.stringMatching(/^# NEXORA project generation: \\# &lt;img/), "## Problem", "## Checks", "## Pages", "## Warnings", "## Limitations"]);
    expect(report).not.toMatch(/<img|(?<!\\)\[a|(?<!\\)`c(?!hecks-failed|alm)/);
  });

  it("can be made of a run that ended before it knew anything", () => {
    const nothing = { ...NOT_COMPARED, planned: null, tests: null, project: null, plan: null, stack: null, scaffold: null, design: null, destination: null, files: [], commit: null, secrets: null, checks: [], results: null, limitations: [] };
    const report = renderGenerationReport({ ...GENERATED, ...nothing, status: "failed", problem: { code: "plan-invalid", message: "No plan", details: ["it is empty"] } });
    expect(report).toContain("## Problem\n\nNo plan (`plan-invalid`)\n\n- it is empty\n");
    expect(report).not.toMatch(/null|undefined/);
  });
});
