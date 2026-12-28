/**
 * Part I finding 001 (P12): a preferredStack or mustUse framework override leaves a consistent
 * stack — the language follows the framework, the replaced framework's rationale is superseded
 * rather than listed first, the i18n library is matched by whole term, a server or CMS framework
 * re-checks the rule-based hosting and CMS, and a mustUse framework sets `overridden` and
 * `frameworkSource`. Every framework named counts (site framework first, a server back end after
 * it), the rendered plan's scaffold step, validation and unit runner follow the stack's languages,
 * and a preferredStack of only "Next" is Next.js. The cases PART-I names for 001 fail without the
 * change; many others guard a result the earlier rules already gave.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
import { selectStack } from "../src/stack/select.js";
import type { Capability, ProjectProfile, ProjectType } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";

type Constraints = NonNullable<ProjectBrief["constraints"]>;

function brief(constraints: Constraints, features: string[] = ["Contact form"]): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features,
    constraints,
  };
}

function profile(type: ProjectType = "marketing-site", capabilities: Capability[] = [], locales = ["en"]): ProjectProfile {
  return {
    type,
    capabilities,
    hasExistingSite: false,
    hasCustomFeatures: false,
    locales,
    budgetTier: "medium",
    contentReadiness: "ready",
    access: "public",
    indexing: "allowed",
  };
}

const ASTRO_LINE = /^Astro: content-focused/;
const NEXT_LINE = /^Next\.js \(App Router\):/;
const GIT_CMS = "Git-based CMS (Decap CMS / Keystatic) — free";
const i18nLine = (rationale: string[]) => rationale.find((line) => line.startsWith("Multilingual"));

describe("001: mustUse framework override", () => {
  it("mustUse Django gives Python, no TypeScript and no Astro line first", () => {
    const stack = selectStack(brief({ mustUse: ["Django"] }), profile("marketing-site", ["cms"]));
    expect(stack.framework).toBe("Django");
    expect(stack.language).toBe("Python");
    expect(JSON.stringify(stack)).not.toMatch(/TypeScript/);
    expect(stack.rationale[0]).not.toMatch(ASTRO_LINE);
    expect(stack.rationale[0]).toMatch(/^Django is required by constraints\.mustUse/);
    // The Astro line is kept only as superseded, after every active line.
    const superseded = stack.rationale.filter((line) => line.startsWith("Superseded"));
    expect(superseded.some((line) => line.includes("Astro: content-focused"))).toBe(true);
    expect(stack.rationale.slice(-superseded.length)).toEqual(superseded);
    expect(stack.rationale.filter((line) => ASTRO_LINE.test(line))).toEqual([]);
  });

  it("mustUse Django sets overridden and frameworkSource", () => {
    const stack = selectStack(brief({ mustUse: ["Django"] }), profile());
    expect(stack.overridden).toBe(true);
    expect(stack.frameworkSource).toBe("mustUse");
  });

  it("mustUse Django re-checks the static hosting and the Git-based CMS", () => {
    const stack = selectStack(brief({ mustUse: ["Django"] }), profile("marketing-site", ["cms"]));
    expect(stack.hosting).toMatch(/^Application hosting for Django \(Python\)/);
    expect(stack.hosting).not.toMatch(/Static hosting/);
    expect(stack.cms).toBe("Django admin or a headless CMS (chosen in the architecture workflow)");
    expect(stack.alternatives).toContain(`${GIT_CMS} (rule-based recommendation)`);
    const active = stack.rationale.filter((line) => !line.startsWith("Superseded"));
    expect(active.some((line) => line.startsWith("Static output") || line.startsWith("Git-based CMS"))).toBe(false);
  });

  it("mustUse Django in a web application replaces the TypeScript-only data and auth tooling", () => {
    const stack = selectStack(brief({ mustUse: ["Django"] }), profile("web-application"));
    expect(stack.language).toBe("Python");
    expect(stack.data).toBe("PostgreSQL (Supabase / Neon free tier) + the ORM and migrations of Django");
    const active = stack.rationale.filter((line) => !line.startsWith("Superseded"));
    expect(active.some((line) => /Drizzle|Auth\.js|^Next\.js/.test(line))).toBe(false);
    expect(stack.rationale[0]).not.toMatch(NEXT_LINE);
  });

  it("mustUse Laravel in a shop keeps Node hosting for Medusa as an option", () => {
    const stack = selectStack(brief({ mustUse: ["Laravel"] }), profile("e-commerce"));
    expect(stack.language).toBe("PHP");
    expect(stack.hosting).toMatch(/^Application hosting for Laravel \(PHP\).*Node hosting for Medusa/);
  });

  it("the Markdown report labels a required framework as required, not as a preference", () => {
    const markdown = renderPlanMarkdown(buildPlan(brief({ mustUse: ["Django"] })));
    expect(markdown).toContain("Django (required by constraints.mustUse)");
    expect(markdown).not.toContain("Django (client preference)");
  });

  it("a mustUse framework adds no 'preferred stack' assumption (it has its own constraint note)", () => {
    const plan = buildPlan(brief({ mustUse: ["Django"] }));
    expect(plan.assumptions.some((entry) => entry.includes("preferred stack from the brief"))).toBe(false);
    expect(plan.assumptions.some((entry) => /^stack: Django is required/.test(entry))).toBe(true);
  });

  it("must not regress: a mustUse framework the rules already chose is not an override", () => {
    const stack = selectStack(brief({ mustUse: ["Astro"] }), profile());
    expect(stack.framework).toBe("Astro");
    expect(stack.overridden).toBe(false);
    expect(stack.frameworkSource).toBeUndefined();
    expect(stack.rationale[0]).toMatch(ASTRO_LINE);
    expect(stack.rationale.some((line) => line.startsWith("Superseded"))).toBe(false);
  });

  it("must not regress: a TypeScript framework keeps TypeScript, the static hosting and the Git-based CMS", () => {
    const stack = selectStack(brief({ mustUse: ["Next.js"] }), profile("blog-content", ["blog"]));
    expect(stack.framework).toBe("Next.js");
    expect(stack.language).toBe("TypeScript");
    expect(stack.hosting).toMatch(/^Static hosting with free tier/);
    expect(stack.cms).toBe(GIT_CMS);
    expect(stack.rationale[0]).not.toMatch(ASTRO_LINE);
  });

  it("must not regress: without an override nothing is superseded and frameworkSource is absent", () => {
    for (const type of ["marketing-site", "e-commerce", "web-application"] as const) {
      const stack = selectStack(brief({}), profile(type, ["cms"]));
      expect(stack.overridden).toBe(false);
      expect("frameworkSource" in stack).toBe(false);
      expect(stack.rationale.some((line) => line.startsWith("Superseded"))).toBe(false);
    }
  });
});

describe("001: preferredStack override", () => {
  it("preferredStack Django gives Python, application hosting and no Astro line first", () => {
    const stack = selectStack(brief({ preferredStack: "Django" }), profile("marketing-site", ["cms"]));
    expect(stack.language).toBe("Python");
    expect(stack.hosting).toMatch(/^Application hosting for Django/);
    expect(stack.cms).toMatch(/^Django admin or a headless CMS/);
    expect(stack.rationale[0]).not.toMatch(ASTRO_LINE);
    expect(stack.frameworkSource).toBe("preferredStack");
  });

  it("preferredStack WordPress makes WordPress the CMS and PHP the language", () => {
    const stack = selectStack(brief({ preferredStack: "WordPress" }), profile("marketing-site", ["cms"]));
    expect(stack.language).toBe("PHP");
    expect(stack.cms).toBe("WordPress (the framework is the CMS)");
    expect(stack.alternatives).toContain(`${GIT_CMS} (rule-based recommendation)`);
    expect(stack.hosting).toMatch(/^Application hosting for WordPress \(PHP\)/);
  });

  it("a CMS required by mustUse is never replaced by the framework re-check", () => {
    const stack = selectStack(brief({ preferredStack: "Django", mustUse: ["Sanity"] }), profile("marketing-site", ["cms"]));
    expect(stack.cms).toMatch(/^Sanity \(required by constraints\.mustUse/);
  });

  it("constraints.hosting still wins over the re-checked hosting", () => {
    const stack = selectStack(brief({ preferredStack: "Django", hosting: "Client's own VPS" }), profile());
    expect(stack.hosting).toBe("Client's own VPS");
  });

  it("an unknown preferred framework keeps the rule-based language but supersedes the Astro line", () => {
    const stack = selectStack(brief({ preferredStack: "Our in-house framework" }), profile());
    expect(stack.language).toBe("TypeScript");
    expect(stack.hosting).toMatch(/^Static hosting with free tier/);
    expect(stack.rationale[0]).not.toMatch(ASTRO_LINE);
  });

  it("must not regress: preferredStack naming the rule-based framework supersedes nothing", () => {
    for (const preferred of ["Astro", "astro"]) {
      const stack = selectStack(brief({ preferredStack: preferred }), profile());
      expect(stack.rationale[0]).toMatch(ASTRO_LINE);
      expect(stack.rationale.some((line) => line.startsWith("Superseded"))).toBe(false);
    }
    const next = selectStack(brief({ preferredStack: "Next.js" }), profile("web-application"));
    expect(next.rationale[0]).toMatch(NEXT_LINE);
    expect(next.data).toMatch(/Drizzle ORM/);
  });
});

describe("001: i18n library matched by whole term", () => {
  const multilingual = profile("marketing-site", ["multilingual"], ["pl", "en"]);

  it('"WordPress next to our CRM" gives no next-intl', () => {
    const stack = selectStack(brief({ preferredStack: "WordPress next to our CRM" }), multilingual);
    expect(i18nLine(stack.rationale)).not.toMatch(/next-intl/);
    expect(stack.language).toBe("PHP");
  });

  it('"Nuxt" gives Nuxt i18n', () => {
    const stack = selectStack(brief({ preferredStack: "Nuxt" }), multilingual);
    expect(i18nLine(stack.rationale)).toMatch(/i18n routing with Nuxt i18n/);
    expect(stack.language).toBe("TypeScript");
  });

  it('"Disastrous" does not read as Astro', () => {
    const stack = selectStack(brief({ preferredStack: "Disastrous CMS" }), multilingual);
    expect(i18nLine(stack.rationale)).not.toMatch(/Astro i18n/);
  });

  it.each([
    ["Next.js", "next-intl"],
    ["NextJS", "next-intl"],
    ["Astro", "Astro i18n"],
    ["SvelteKit", "SvelteKit's i18n routing"],
  ])("must not regress: %s gives %s", (preferred, library) => {
    const stack = selectStack(brief({ preferredStack: preferred }), multilingual);
    expect(i18nLine(stack.rationale)).toContain(`i18n routing with ${library}`);
  });
});

describe("001: the plan follows the override's language (not only the stack)", () => {
  const plan = (constraints: Constraints) => buildPlan(brief(constraints, ["Contact form", "Blog", "Online payments"]));

  it.each([
    [{ mustUse: ["Django"] }, "Python", "pytest", "ruff + mypy"],
    [{ preferredStack: "WordPress" }, "PHP", "PHPUnit", "PHP_CodeSniffer + PHPStan"],
  ])("%j: no TypeScript, tsc or Vitest anywhere in the rendered plan", (constraints, language, unit, lint) => {
    const built = plan(constraints);
    const markdown = renderPlanMarkdown(built);
    expect(markdown).not.toMatch(/TypeScript|\btsc\b|vitest/i);
    expect(markdown).toContain(`| Language | ${language} |`);
    expect(markdown).toContain(`Scaffold the repository with ${language} \\(strict type checking where available\\), linting and formatting`);
    expect(built.stack.testing[0]).toBe(unit);
    expect(built.validationPlan).toEqual(expect.arrayContaining([unit, lint]));
  });

  it.each([
    ["Django", "pytest"],
    ["Laravel", "PHPUnit"],
    ["Spring Boot", "JUnit"],
    ["Hugo", "go test"],
    ["Ruby on Rails", "RSpec or Minitest"],
  ])("preferredStack %s replaces the Vitest unit runner with %s", (preferred, unit) => {
    const stack = selectStack(brief({ preferredStack: preferred }), profile());
    expect(stack.testing[0]).toBe(unit);
    expect(stack.testing).not.toContain("Vitest");
    expect(stack.testing).toContain("Playwright (e2e + visual regression)");
  });

  it("a TypeScript front end with a Python back end validates both languages", () => {
    const built = plan({ preferredStack: "Next.js with Django REST API" });
    expect(built.stack.language).toBe("TypeScript");
    expect(built.stack.testing.slice(0, 2)).toEqual(["Vitest", "pytest"]);
    expect(built.validationPlan).toEqual(expect.arrayContaining(["eslint + tsc", "ruff + mypy", "vitest", "pytest"]));
    expect(renderPlanMarkdown(built)).toContain(
      "Scaffold the repository with TypeScript strict mode and Python \\(strict type checking where available\\), linting and formatting",
    );
  });

  it("a catalog step that names TypeScript strict mode twice is reworded in both places", () => {
    const catalog = loadCatalog().map((workflow) =>
      workflow.id === "architecture-and-stack"
        ? { ...workflow, steps: ["Set up TypeScript strict mode; CI checks TypeScript strict mode"] }
        : workflow,
    );
    const { workflows } = buildPlan(brief({ mustUse: ["Django"] }), { catalog });
    expect(workflows.find(({ id }) => id === "architecture-and-stack")?.steps).toEqual([
      "Set up Python (strict type checking where available); CI checks Python (strict type checking where available)",
    ]);
  });

  it("must not regress: a plan without an override keeps the catalog's TypeScript toolchain", () => {
    const built = plan({});
    expect(built.stack.testing[0]).toBe("Vitest");
    expect(built.validationPlan).toEqual(expect.arrayContaining(["eslint + tsc", "vitest"]));
    expect(renderPlanMarkdown(built)).toContain("Scaffold the repository with TypeScript strict mode, linting and formatting");
  });
});

describe("001: every framework named in preferredStack counts", () => {
  const active = (rationale: string[]) => rationale.filter((line) => !line.startsWith("Superseded"));

  it('"Django backend with an Astro frontend" gets Django application hosting, not static hosting', () => {
    const stack = selectStack(brief({ preferredStack: "Django backend with an Astro frontend" }), profile("marketing-site", ["cms"]));
    expect(stack.language).toBe("TypeScript");
    expect(stack.hosting).toMatch(/^Application hosting for Django \(Python\).*Astro front end/);
    expect(stack.hosting).not.toMatch(/^Static hosting/);
    expect(stack.cms).toBe("Django admin or a headless CMS (chosen in the architecture workflow)");
    expect(active(stack.rationale).some((line) => line.startsWith("Static output"))).toBe(false);
    expect(stack.rationale).toContain(
      "Astro is the site (front-end) framework, so the language is TypeScript; Django is the back end (Python).",
    );
    expect(stack.testing).toContain("pytest");
  });

  it.each([
    [["Astro frontend", "Django backend"], "Astro with Django", []],
    [["Next.js", "Django"], "Next.js with Django", ["Astro (rule-based recommendation)"]],
  ])("mustUse %j keeps both: the front end sets the language, the back end the hosting", (mustUse, framework, alternatives) => {
    const stack = selectStack(brief({ mustUse }), profile());
    expect(stack).toMatchObject({ framework, language: "TypeScript", overridden: true, frameworkSource: "mustUse" });
    expect(stack.hosting).toMatch(/^Application hosting for Django \(Python\)/);
    expect(stack.testing.slice(0, 2)).toEqual(["Vitest", "pytest"]);
    expect(stack.alternatives.filter((line) => /^(Astro|Next\.js|Django)[^,]*\(rule-based recommendation\)$/.test(line))).toEqual(alternatives);
    expect(stack.constraintNotes.join(" ")).toMatch(/both required by constraints\.mustUse: .* is the front end and Django the back end/);
  });

  it('"Next.js with Django REST API" supersedes the Astro and static-output lines', () => {
    const stack = selectStack(brief({ preferredStack: "Next.js with Django REST API" }), profile());
    expect(stack.hosting).toMatch(/^Application hosting for Django \(Python\).*Next\.js front end/);
    expect(active(stack.rationale).some((line) => ASTRO_LINE.test(line) || line.startsWith("Static output"))).toBe(false);
  });

  it('"Nuxt with Laravel API" in a web application moves the data layer to Laravel', () => {
    const stack = selectStack(brief({ preferredStack: "Nuxt with Laravel API" }), profile("web-application"));
    expect(stack.language).toBe("TypeScript");
    expect(stack.data).toBe("PostgreSQL (Supabase / Neon free tier) + the ORM and migrations of Laravel");
    expect(stack.hosting).toMatch(/^Application hosting for Laravel \(PHP\)/);
    expect(active(stack.rationale).some((line) => /Drizzle|Auth\.js|^Next\.js/.test(line))).toBe(false);
  });

  it("a content site that takes payments drops the serverless-adapter line for a server back end", () => {
    const stack = selectStack(
      brief({ preferredStack: "Astro frontend, Django backend" }),
      profile("marketing-site", ["payments"]),
    );
    expect(stack.hosting).toMatch(/^Application hosting for Django/);
    expect(active(stack.rationale).some((line) => line.startsWith("Payments need server endpoints"))).toBe(false);
  });
});

describe("001: a static non-TypeScript generator has no ORM or server of its own", () => {
  it("preferredStack Hugo in a web application needs a separate back end", () => {
    const stack = selectStack(brief({ preferredStack: "Hugo" }), profile("web-application", ["user-accounts"]));
    expect(stack.language).toBe("Go");
    expect(stack.data).not.toMatch(/of Hugo|Drizzle/);
    expect(stack.data).toMatch(/separate back end/);
    expect(stack.hosting).toMatch(/^Static hosting for the Hugo site plus application hosting for a separate back end/);
    expect(stack.rationale).toContain(
      "Hugo is a static site generator with no server runtime: the accounts, payments or database the project needs require a separate back end, chosen in the architecture workflow.",
    );
  });

  it("must not regress: Hugo on a content site keeps static hosting and adds no back-end note", () => {
    const stack = selectStack(brief({ preferredStack: "Hugo" }), profile());
    expect(stack.hosting).toMatch(/^Static hosting with free tier/);
    expect(stack.data).toBeNull();
    expect(stack.rationale.some((line) => line.includes("separate back end"))).toBe(false);
    expect(stack.rationale.some((line) => line.startsWith("Static output"))).toBe(true);
  });
});

describe('001: "Next" alone is shorthand for Next.js', () => {
  const multilingual = profile("web-application", ["user-accounts", "multilingual"], ["en", "pl"]);

  it.each(["Next", "next 14", "Next 14 App Router"])("%s keeps next-intl and supersedes nothing", (preferred) => {
    const stack = selectStack(brief({ preferredStack: preferred }), multilingual);
    expect(i18nLine(stack.rationale)).toContain("i18n routing with next-intl");
    expect(stack.rationale[0]).toMatch(NEXT_LINE);
    expect(stack.rationale.some((line) => line.startsWith("Superseded"))).toBe(false);
    expect(stack.data).toMatch(/Drizzle ORM/);
  });

  it('must not regress: "WordPress next to our CRM" and "Next steps TBD" are not Next.js', () => {
    expect(i18nLine(selectStack(brief({ preferredStack: "WordPress next to our CRM" }), multilingual).rationale)).not.toMatch(
      /next-intl/,
    );
    expect(i18nLine(selectStack(brief({ preferredStack: "Next steps TBD" }), multilingual).rationale)).not.toMatch(/next-intl/);
  });
});

const activeLines = (rationale: string[]) => rationale.filter((line) => !line.startsWith("Superseded"));

describe("001: a preferred stack that rules out or offers alternatives", () => {
  it.each(["Next.js, not WordPress", "Next.js (not WordPress)", "Astro instead of WordPress", "Not WordPress but Next.js", "Next.js zamiast WordPress"])(
    '"%s" does not build on WordPress',
    (preferredStack) => {
      const built = buildPlan(brief({ preferredStack }, ["Contact form", "Blog"]));
      expect(built.stack).toMatchObject({ framework: preferredStack, language: "TypeScript", cms: GIT_CMS });
      expect(built.stack.hosting).toMatch(/^Static hosting with free tier/);
      expect(built.stack.testing).not.toContain("PHPUnit");
      expect(built.validationPlan).not.toContain("PHPUnit");
    },
  );

  it('"WordPress or Astro" is the first alternative, not a front end with a back end', () => {
    const stack = selectStack(brief({ preferredStack: "WordPress or Astro" }), profile("blog-content", ["blog"]));
    expect(stack.language).toBe("PHP");
    expect(stack.hosting).not.toMatch(/front end/);
    expect(stack.testing).not.toContain("Vitest");
  });

  it('"WordPress or Astro" is the alternative constraints.mustUse requires', () => {
    const stack = selectStack(brief({ preferredStack: "WordPress or Astro", mustUse: ["Astro"] }), profile("blog-content", ["blog"]));
    expect(stack).toMatchObject({ framework: "Astro", language: "TypeScript", cms: GIT_CMS, frameworkSource: "preferredStack" });
  });

  it('"No WordPress" overrides nothing', () => {
    expect(selectStack(brief({ preferredStack: "No WordPress" }), profile())).toMatchObject({ framework: "Astro", overridden: false });
    expect(selectStack(brief({ preferredStack: "No WordPress", mustUse: ["Django"] }), profile()).framework).toBe("Django");
  });

  it.each([
    ["Next.js front end", "Django backend", "Next.js front end with Django"],
    ["Django backend", "Next.js", "Next.js with Django backend"],
    ["Next.js, not WordPress", "Django", "Next.js with Django"],
  ])("preferredStack %s with mustUse %s keeps both frameworks", (preferredStack, required, framework) => {
    const stack = selectStack(brief({ preferredStack, mustUse: [required] }), profile());
    expect(stack).toMatchObject({ framework, language: "TypeScript", frameworkSource: "preferredStack" });
    expect(stack.hosting).toMatch(/^Application hosting for Django \(Python\).*Next\.js front end/);
    expect(stack.testing.slice(0, 2)).toEqual(["Vitest", "pytest"]);
    expect(stack.constraintNotes.join(" ")).toMatch(/is required by constraints\.mustUse and is combined with the preferred/);
  });
});

describe("001: a preferredStack without a framework is used with the required one", () => {
  it.each<[string, string[], string, string, RegExp]>([
    ["TypeScript and Tailwind CSS", ["Next.js"], "Next.js + TypeScript and Tailwind CSS", "TypeScript", /next-intl/],
    ["React", ["Next.js"], "Next.js + React", "TypeScript", /next-intl/],
    ["TypeScript i Tailwind CSS", ["Nuxt"], "Nuxt + TypeScript i Tailwind CSS", "TypeScript", /Nuxt i18n/],
    // Words the reader does not know next to a required framework do not change its i18n routing.
    ["TypeScript, NextAuth", ["SvelteKit"], "SvelteKit + TypeScript, NextAuth", "TypeScript", /SvelteKit's i18n/],
    ["TypeScript, decide on the rest next month", ["Nuxt"], "Nuxt + TypeScript, decide on the rest next month", "TypeScript", /Nuxt i18n/],
    ["Material UI, Gastrofy", ["Nuxt"], "Nuxt + Material UI, Gastrofy", "TypeScript", /Nuxt i18n/],
    ["Tailwind CSS, no jQuery", ["Django"], "Django + Tailwind CSS", "Python", /Django's i18n/],
    ["React with a FastAPI backend", ["Next.js"], "Next.js with React with a FastAPI backend", "TypeScript", /next-intl/],
  ])("preferredStack %s with mustUse %j gives %s", (preferredStack, mustUse, framework, language, i18n) => {
    const stack = selectStack(brief({ preferredStack, mustUse }), profile("marketing-site", ["cms"], ["pl", "en"]));
    expect(stack).toMatchObject({ framework, overridden: true });
    expect(stack.language).toContain(language);
    expect(i18nLine(stack.rationale)).toMatch(i18n);
  });

  it("the framework is labelled as required, and the rationale names both", () => {
    const constraints = { preferredStack: "TypeScript and Tailwind CSS", mustUse: ["Next.js"] };
    const built = buildPlan(brief(constraints));
    expect(built.stack.frameworkSource).toBe("mustUse");
    expect(built.stack.rationale.filter((line) => line.startsWith("Next.js, required by constraints.mustUse, and the preferred stack"))).toHaveLength(1);
    expect(built.stack.rationale.some((line) => line.startsWith("Framework overridden by client preference"))).toBe(false);
    expect(renderPlanMarkdown(built)).toContain("Next.js + TypeScript and Tailwind CSS (required by constraints.mustUse)");
  });

  it("the rule-based framework is no alternative to itself", () => {
    const alternatives = (preferredStack: string, mustUse: string[], type: ProjectType) =>
      selectStack(brief({ preferredStack, mustUse }), profile(type)).alternatives.filter((line) => line.endsWith("(rule-based recommendation)"));
    expect(alternatives("React and Tailwind CSS", ["Astro"], "marketing-site")).toEqual([]);
    expect(alternatives("React", ["Next.js"], "web-application")).toEqual([]);
    expect(alternatives("React", ["Next.js"], "marketing-site")).toEqual(["Astro (rule-based recommendation)"]);
  });

  it.each<[string, string[], string[], string, string]>([
    ["Sanity or Strapi", ["Next.js", "Strapi"], ["Contact form"], "Next.js + Strapi", "Strapi"],
    ["Strapi or Sanity", ["Next.js", "Strapi"], ["Contact form"], "Next.js + Strapi", "Strapi"],
    ["WooCommerce or Shopify", ["Next.js", "Shopify"], ["Online shop"], "Next.js + Shopify", "Commerce platform: Shopify"],
    ["Shopify or WooCommerce", ["Next.js", "WooCommerce"], ["Online shop"], "Next.js + WooCommerce", "Commerce platform: WooCommerce"],
  ])("of %s the alternative %j requires is used", (preferredStack, mustUse, features, framework, platform) => {
    const { stack } = buildPlan(brief({ preferredStack, mustUse }, features));
    expect(stack.framework).toBe(framework);
    expect([stack.cms, stack.data].some((layer) => layer?.startsWith(`${platform} (required by constraints.mustUse`))).toBe(true);
  });

  it("a required CMS built in the language it names is the framework", () => {
    const built = buildPlan(brief({ preferredStack: "PHP and MySQL", mustUse: ["WordPress"] }));
    expect(built.stack).toMatchObject({ framework: "WordPress + PHP and MySQL", language: "PHP", frameworkSource: "mustUse" });
    expect(built.stack.cms).toMatch(/^WordPress \(required by constraints\.mustUse/);
    expect(built.stack.hosting).toMatch(/^Application hosting for WordPress \(PHP\)/);
    expect(built.validationPlan).toContain("PHPUnit");
    expect(renderPlanMarkdown(built)).not.toMatch(/TypeScript/);
    // Headless: the tools are not those of the CMS.
    const headless = selectStack(brief({ preferredStack: "TypeScript and Tailwind CSS", mustUse: ["WordPress"] }), profile());
    expect(headless).toMatchObject({ framework: "TypeScript and Tailwind CSS", language: "TypeScript" });
  });

  it("a CMS named in it still fills the CMS layer", () => {
    const stack = selectStack(brief({ preferredStack: "Sanity and Tailwind CSS", mustUse: ["Next.js"] }), profile());
    expect(stack).toMatchObject({ framework: "Next.js + Sanity and Tailwind CSS", cms: "Sanity (constraints.preferredStack)" });
  });
});

describe("001: platforms named in preferredStack fill their layers", () => {
  const dependency = (constraints: Constraints, features: string[], id: string) =>
    buildPlan(brief(constraints, features)).dependencies.find((entry) => entry.id === id)?.reason;

  it('"WordPress + WooCommerce" gives a WooCommerce shop, not a Shopify subscription', () => {
    const constraints = { preferredStack: "WordPress + WooCommerce" };
    const stack = selectStack(brief(constraints), profile("e-commerce", ["e-commerce", "payments"]));
    expect(stack.data).toBe("Commerce platform: WooCommerce (constraints.preferredStack)");
    expect(stack.alternatives.some((line) => /^Shopify.*\(rule-based recommendation\)$/.test(line))).toBe(true);
    expect(dependency(constraints, ["Online shop"], "commerce-platform-account")).toBe(
      "WooCommerce account (named in constraints.preferredStack) in the client's name.",
    );
  });

  it.each([
    "Next.js, not WordPress with WooCommerce",
    "Next.js, nie WordPress z WooCommerce",
    "Next.js zamiast WordPressa z WooCommerce",
    "Next.js, not WordPress with WooCommerce or PrestaShop",
    "Next.js, not WordPress with a WooCommerce shop",
    "Next.js, nie WordPress z Medusą",
  ])('"%s" does not select the shop platform it rules out', (preferredStack) => {
    const constraints = { preferredStack };
    const stack = selectStack(brief(constraints), profile("e-commerce", ["e-commerce", "payments"]));
    expect(stack.data).toBe(selectStack(brief({}), profile("e-commerce", ["e-commerce", "payments"])).data);
    expect(dependency(constraints, ["Online shop"], "commerce-platform-account")).not.toMatch(/WooCommerce|PrestaShop/);
  });

  it('"Astro, not WordPress with Strapi" does not select Strapi', () => {
    const stack = selectStack(brief({ preferredStack: "Astro, not WordPress with Strapi" }), profile("blog-content", ["blog"]));
    expect(stack.cms).toBe(GIT_CMS);
  });

  it("must not regress: a platform wanted next to a negation is selected", () => {
    const data = (constraints: Constraints) => selectStack(brief(constraints), profile("e-commerce", ["e-commerce"])).data;
    expect(data({ preferredStack: "Not WordPress but Next.js with Shopify" })).toContain("Shopify (constraints.preferredStack)");
    expect(data({ preferredStack: "Not WordPress with WooCommerce but Next.js with Shopify" })).toContain(
      "Shopify (constraints.preferredStack)",
    );
    expect(data({ preferredStack: "WordPress with WooCommerce" })).toContain("WooCommerce (constraints.preferredStack)");
    // After "instead of", "without" or a negation that names no platform, "with" joins the wanted stack.
    for (const preferredStack of [
      "Zamiast WordPressa Next.js z Shopify",
      "Next.js instead of Gatsby with Shopify",
      "Next.js without WordPress with Shopify",
      "Next.js, no templates with Shopify",
    ]) {
      expect(data({ preferredStack }), preferredStack).toContain("Shopify (constraints.preferredStack)");
    }
    // "and with" and "anymore with" start a new wanted item; they join nothing to the ruled-out platform.
    expect(data({ preferredStack: "Astro, not WordPress and with Shopify" })).toContain("Shopify (constraints.preferredStack)");
    for (const preferredStack of [
      "Next.js, no WordPress and with Sanity",
      "Astro, nie WordPress i z Sanity",
      "Next.js, not WordPress anymore with Sanity",
      "Next.js, not WordPress any longer with Sanity",
    ]) {
      expect(selectStack(brief({ preferredStack }), profile("blog-content", ["blog"])).cms, preferredStack).toBe(
        "Sanity (constraints.preferredStack)",
      );
    }
    const planned = buildPlan(brief({ preferredStack: "Next.js instead of Gatsby with Shopify", mustUse: ["Shopify"] }, ["Online shop"]));
    expect(planned.gaps.map((entry) => entry.id)).not.toContain("preferred-stack-conflict");
  });

  it.each<[Constraints, string]>([
    [{ preferredStack: "Next.js + Shopify", budgetTier: "high" }, "paid"],
    [{ mustUse: ["Shopify"], budgetTier: "high" }, "paid"],
    [{ preferredStack: "Next.js + Medusa", budgetTier: "low" }, "freemium"],
    [{ mustUse: ["Medusa"], budgetTier: "low" }, "freemium"],
    [{ mustUse: ["WooCommerce"], budgetTier: "low" }, "freemium"],
    [{ mustUse: ["Magento"], budgetTier: "low" }, "varies"],
    // No platform named: the budget decides.
    [{ budgetTier: "low" }, "paid"],
    [{ budgetTier: "high" }, "freemium"],
  ])("the commerce account of %j costs %s", (constraints, cost) => {
    const account = buildPlan(brief(constraints, ["Online shop"])).dependencies.find((entry) => entry.id === "commerce-platform-account");
    expect(account?.cost).toBe(cost);
  });

  it.each<[Constraints, string]>([
    [{ preferredStack: "Next.js front end", mustUse: ["Django"] }, "(Next.js front end, planned as Next.js front end with Django)"],
    [{ preferredStack: "WordPress or Astro", mustUse: ["Astro"] }, "(WordPress or Astro, planned as Astro)"],
    [{ preferredStack: "Next.js, not WordPress" }, "(Next.js, not WordPress)"],
  ])("the assumption quotes the preferred stack of %j as the brief gives it", (constraints, quoted) => {
    expect(buildPlan(brief(constraints)).assumptions).toContainEqual(
      expect.stringContaining(`the preferred stack from the brief ${quoted} overrides`),
    );
  });

  it('"Next.js + Sanity" gives Sanity as the CMS', () => {
    const constraints = { preferredStack: "Next.js + Sanity" };
    const stack = selectStack(brief(constraints), profile("blog-content", ["blog"]));
    expect(stack.cms).toBe("Sanity (constraints.preferredStack)");
    expect(stack.alternatives).toContain(`${GIT_CMS} (rule-based recommendation)`);
    expect(activeLines(stack.rationale).some((line) => line.startsWith("Git-based CMS"))).toBe(false);
    expect(dependency(constraints, ["Blog"], "cms-access")).not.toMatch(/Git provider/);
  });

  it("a platform required by constraints.mustUse still wins", () => {
    const shop = selectStack(
      brief({ preferredStack: "Next.js + Sanity + WooCommerce", mustUse: ["Shopify", "Contentful"] }),
      profile("e-commerce", ["e-commerce", "blog"]),
    );
    expect(shop.data).toBe("Commerce platform: Shopify (required by constraints.mustUse)");
    expect(shop.cms).toMatch(/^Contentful \(required by constraints\.mustUse/);
  });

  it("a current platform the preferred stack names is kept, not migrated away from", () => {
    const planBrief = brief({ preferredStack: "WordPress + WooCommerce" }, ["Online shop", "Redesign of our WooCommerce store"]);
    const stack = selectStack(planBrief, { ...profile("e-commerce", ["e-commerce"]), hasExistingSite: true });
    expect(stack.data).toBe("Commerce platform: WooCommerce (constraints.preferredStack)");
    expect(stack.constraintNotes).toEqual([]);
  });
});

describe("001: a front end the site rules do not choose keeps its toolchain next to a back end", () => {
  it.each<[Constraints, string, string, string]>([
    [{ mustUse: ["Eleventy", "Django"] }, "Eleventy", "pytest", "ruff + mypy"],
    [{ preferredStack: "React with a FastAPI backend" }, "React", "pytest", "ruff + mypy"],
    [{ preferredStack: "Vue + Laravel" }, "Vue", "PHPUnit", "PHP_CodeSniffer + PHPStan"],
    [{ preferredStack: "Angular and Spring Boot" }, "Angular", "JUnit", "Checkstyle + javac"],
  ])("%j", (constraints, frontEnd, unit, lint) => {
    const built = buildPlan(brief(constraints));
    expect(built.stack.language).toBe("TypeScript");
    expect(built.stack.testing.slice(0, 2)).toEqual(["Vitest", unit]);
    expect(built.validationPlan).toEqual(expect.arrayContaining(["eslint + tsc", lint]));
    expect(built.stack.hosting).toContain(`${frontEnd} front end`);
  });

  it("the i18n line names the site framework, not the pair", () => {
    const stack = selectStack(brief({ mustUse: ["Eleventy", "Django"] }), profile("marketing-site", [], ["pl", "en"]));
    expect(i18nLine(stack.rationale)).toContain("i18n routing with Eleventy's i18n routing");
  });
});

describe("001: what depends on the overridden stack follows it", () => {
  it.each<[Constraints, string[], RegExp]>([
    [{ mustUse: ["Django"] }, ["User accounts"], /\(the authentication of Django with OAuth apps, or Supabase Auth\)/],
    [{ preferredStack: "Ruby on Rails" }, ["User accounts"], /the authentication of Ruby on Rails/],
    [{ preferredStack: "Nuxt with Laravel API" }, ["Online shop", "User accounts"], /the authentication of Laravel/],
    [{ preferredStack: "Hugo" }, ["User accounts"], /the authentication of the separate back end/],
    [{ preferredStack: "SvelteKit" }, ["User accounts"], /\(Auth\.js with OAuth apps, or Supabase Auth\)/],
  ])("the auth provider of %j", (constraints, features, expected) => {
    const reason = buildPlan(brief(constraints, features)).dependencies.find((entry) => entry.id === "auth-provider")?.reason;
    expect(reason).toMatch(expected);
    if (!expected.source.includes("Auth\\.js")) expect(reason).not.toMatch(/Auth\.js/);
  });

  it("Node hosting for Medusa follows the chosen commerce platform", () => {
    const hosting = (constraints: Constraints) => selectStack(brief(constraints), profile("e-commerce", ["e-commerce"])).hosting;
    expect(hosting({ mustUse: ["WooCommerce", "Django"] })).not.toMatch(/Medusa/);
    expect(hosting({ preferredStack: "WordPress + WooCommerce" })).not.toMatch(/Medusa/);
    expect(hosting({ mustUse: ["Medusa", "Laravel"] })).toMatch(/\(plus Node hosting for Medusa\)$/);
    expect(hosting({ preferredStack: "Laravel with Medusa" })).toMatch(/\(plus Node hosting for Medusa\)$/);
    expect(hosting({ mustUse: ["Laravel"] })).toMatch(/\(plus Node hosting for Medusa if it is chosen\)$/);
    // Also without a server framework, where the front end keeps the rule-based hosting.
    const serverless = "Vercel / Netlify (serverless)";
    expect(hosting({ mustUse: ["Shopify"] })).toBe(serverless);
    expect(hosting({ preferredStack: "Next.js + Shopify" })).toBe(serverless);
    expect(hosting({ preferredStack: "WooCommerce" })).toBe(serverless);
    expect(hosting({ mustUse: ["Medusa"] })).toBe(`${serverless} or Node hosting for Medusa`);
    expect(hosting({ preferredStack: "Shopify" })).toBe(serverless);
    expect(hosting({ preferredStack: "Next.js + Medusa" })).toBe(`${serverless} or Node hosting for Medusa`);
    expect(hosting({})).toBe(`${serverless} or Node hosting for Medusa`);
  });

  it.each<[string, Constraints, ProjectProfile]>([
    ["preferredStack and mustUse WordPress", { preferredStack: "WordPress", mustUse: ["WordPress"] }, profile("blog-content", ["blog"])],
    ["mustUse WordPress alone", { mustUse: ["WordPress"] }, profile("blog-content", ["blog"])],
    ["mustUse WordPress in a shop", { mustUse: ["WordPress"] }, profile("e-commerce", ["e-commerce", "blog"])],
  ])("the rule-based CMS line is superseded with %s", (_, constraints, planProfile) => {
    const stack = selectStack(brief(constraints), planProfile);
    expect(activeLines(stack.rationale).some((line) => /^(?:Git-based|Headless) CMS/.test(line))).toBe(false);
    expect(stack.rationale.filter((line) => /^Superseded.*: (?:Git-based|Headless) CMS/.test(line))).toHaveLength(1);
  });

  it("must not regress: a required CMS the rules already chose keeps its line", () => {
    const stack = selectStack(brief({ mustUse: ["Decap CMS"] }), profile("blog-content", ["blog"]));
    expect(activeLines(stack.rationale).some((line) => line.startsWith("Git-based CMS"))).toBe(true);
  });
});

describe("001: two required frameworks of one kind are described truthfully", () => {
  const stackOf = (...mustUse: string[]) => selectStack(brief({ mustUse }), profile());

  it("[Django, Laravel]: the replaced one is required, not rule-based", () => {
    const stack = stackOf("Django", "Laravel");
    expect(stack.alternatives.slice(0, 2)).toEqual(["Laravel (required by constraints.mustUse)", "Astro (rule-based recommendation)"]);
    expect(stack.constraintNotes[1]).toMatch(/^Django is required by constraints\.mustUse and replaces the required Laravel;/);
  });

  it("[Nuxt, Astro]: the rules' own choice is no alternative to itself", () => {
    const stack = stackOf("Nuxt", "Astro");
    expect(stack).toMatchObject({ framework: "Astro", overridden: false });
    expect(stack.alternatives[0]).toBe("Nuxt (required by constraints.mustUse)");
    expect(stack.alternatives).not.toContain("Astro (rule-based recommendation)");
  });

  it("[Nuxt, Django, Laravel]: one back end, the other an alternative", () => {
    const stack = stackOf("Nuxt", "Django", "Laravel");
    expect(stack.framework).toBe("Nuxt with Django");
    expect(stack.alternatives).toContain("Laravel (required by constraints.mustUse)");
    expect(stack.rationale.join(" ")).not.toMatch(/Django the back end/);
    expect(stack.constraintNotes[2]).toBe(
      "Django is required by constraints.mustUse and replaces the required Laravel as the back end of Nuxt.",
    );
  });
});

const planOf = (constraints: Constraints, features: string[]) => buildPlan(brief(constraints, features));
const reasonOf = (plan: ReturnType<typeof planOf>, id: string) => plan.dependencies.find((entry) => entry.id === id)?.reason;
/** The recommendation itself: everything but the client's own text and the superseded lines. */
const recommended = (plan: ReturnType<typeof planOf>): string =>
  JSON.stringify({ ...plan.stack, framework: undefined, constraintNotes: undefined, rationale: undefined, dependencies: plan.dependencies });

describe("001: a platform preferredStack rules out is not recommended", () => {
  it.each(["Next.js, not Shopify", "No Shopify"])('"%s" plans a shop without Shopify', (preferredStack) => {
    const plan = planOf({ preferredStack }, ["Online shop"]);
    expect(recommended(plan)).not.toMatch(/Shopify/);
    expect(plan.stack.data).toMatch(/^Commerce platform: BigCommerce/);
    expect(reasonOf(plan, "commerce-platform-account")).toBe(
      "Managed commerce platform subscription (e.g. BigCommerce) in the client's name.",
    );
  });

  it("with every managed option ruled out, none is named", () => {
    const plan = planOf({ preferredStack: "Next.js, not Shopify or BigCommerce" }, ["Online shop"]);
    expect(recommended(plan)).not.toMatch(/Shopify|BigCommerce/);
    expect(reasonOf(plan, "commerce-platform-account")).toBe("Managed commerce platform subscription in the client's name.");
  });

  it('"Next.js, not Medusa" offers Saleor, also as the hosting and the high-budget example', () => {
    const plan = planOf({ preferredStack: "Next.js, not Medusa", budgetTier: "high" }, ["Online shop"]);
    expect(recommended(plan)).not.toMatch(/Medusa/);
    expect(plan.stack.hosting).toBe("Vercel / Netlify (serverless) or container hosting for Saleor");
    expect(reasonOf(plan, "commerce-platform-account")).toMatch(/e\.g\. Saleor, open-source/);
  });

  it('"Not Astro" builds a blog with the next rule option and says why', () => {
    const plan = planOf({ preferredStack: "Not Astro" }, ["Blog"]);
    expect(plan.stack).toMatchObject({ framework: "Next.js (App Router)", overridden: false });
    expect(activeLines(plan.stack.rationale).some((line) => ASTRO_LINE.test(line))).toBe(false);
    expect(plan.stack.alternatives.some((line) => /^Next\.js|Astro/.test(line))).toBe(false);
    expect(plan.stack.constraintNotes).toEqual([
      "Astro, the rule-based framework, is ruled out by constraints.preferredStack: Next.js, the next option, is recommended instead.",
    ]);
  });

  it('"No Next.js" builds an application with SvelteKit; a required framework is never replaced', () => {
    expect(selectStack(brief({ preferredStack: "No Next.js" }), profile("web-application")).framework).toBe("SvelteKit");
    expect(selectStack(brief({ preferredStack: "Not Astro", mustUse: ["Astro"] }), profile()).framework).toBe("Astro");
  });

  it.each([
    ["Next.js, not Sanity", ["Online shop", "Blog"], "Headless CMS for editorial content (Payload, open-source)"],
    ["Next.js, not Sanity or Payload", ["Online shop", "Blog"], "Headless CMS for editorial content (chosen in the architecture workflow)"],
    ["Astro, not Decap", ["Blog"], "Git-based CMS (Keystatic) — free"],
  ])('"%s" leaves the CMS out of the rule-based one', (preferredStack, features, cms) => {
    expect(planOf({ preferredStack }, features).stack.cms).toBe(cms);
  });

  it.each(["No preference between Shopify and BigCommerce", "Not sure whether Astro"])("\"%s\" rules nothing out", (preferredStack) => {
    const plain = planOf({}, ["Online shop"]).stack;
    expect(planOf({ preferredStack }, ["Online shop"]).stack).toMatchObject({ framework: plain.framework, data: plain.data, overridden: false });
    expect(planOf({ preferredStack }, ["Blog"]).stack.framework).toBe("Astro");
  });

  it("a ruled-out framework is no alternative either", () => {
    const stack = selectStack(brief({ preferredStack: "Next.js, not Astro" }), profile("blog-content", ["blog"]));
    expect(stack.alternatives.some((line) => line.includes("Astro"))).toBe(false);
  });
});

describe("001: where a negation in preferredStack ends", () => {
  it.each([
    ["Instead of WordPress use Next.js", "next-intl"],
    ["Nie WordPress tylko Next.js", "next-intl"],
    ["Nie WordPress, tylko Next.js", "next-intl"],
    ["Zamiast WordPressa Next.js", "next-intl"],
    ["Instead of WordPress and Joomla Next.js", "next-intl"],
    ["Next.js, never WordPress", "next-intl"],
    ["Next.js, don't use WordPress", "next-intl"],
    ["Next.js, we don’t want to use WordPress", "next-intl"],
    ["Instead of WordPress use Nuxt", "Nuxt i18n"],
  ])('"%s" builds the wanted framework only', (preferredStack, library) => {
    const stack = selectStack(brief({ preferredStack }), profile("blog-content", ["blog"], ["pl", "en"]));
    expect(stack).toMatchObject({ framework: preferredStack, language: "TypeScript", cms: GIT_CMS, overridden: true });
    expect(i18nLine(stack.rationale)).toContain(`i18n routing with ${library}`);
    expect(stack.testing).not.toContain("PHPUnit");
  });

  it.each(["Anything but WordPress", "Never WordPress", "We don't use WordPress", "Nigdy WordPress", "No WordPress and Next.js"])(
    '"%s" names nothing wanted',
    (preferredStack) => {
      const stack = selectStack(brief({ preferredStack }), profile("blog-content", ["blog"]));
      expect(stack).toMatchObject({ framework: "Astro", language: "TypeScript", cms: GIT_CMS, overridden: false });
    },
  );

  it.each(["Next.js, not WordPress with WooCommerce", "Next.js, not WordPress + WooCommerce", "Next.js instead of WordPress WooCommerce"])(
    '"%s" does not sell with WooCommerce',
    (preferredStack) => {
      const plan = planOf({ preferredStack }, ["Online shop"]);
      expect(recommended(plan)).not.toMatch(/WooCommerce|WordPress/);
      expect(plan.stack.data).toMatch(/^Commerce platform: Shopify Storefront API/);
    },
  );

  it('must not regress: "with" still ends a negation', () => {
    const stack = selectStack(brief({ preferredStack: "Astro instead of WordPress with Sanity" }), profile("blog-content", ["blog"]));
    expect(stack).toMatchObject({ language: "TypeScript", cms: "Sanity (constraints.preferredStack)" });
  });
});

describe("001: the platform preferredStack moves away from is not built", () => {
  const blogStack = (preferredStack: string) => selectStack(brief({ preferredStack }), profile("blog-content", ["blog"]));

  it.each([
    "Move from WordPress to Next.js",
    "Next.js (currently WordPress)",
    "Next.js; the current site is on WordPress",
    "Replace WordPress with Astro",
    "Przejście z WordPress na Next.js",
    "Migrate from our old WordPress site to Next.js",
    "Migracja z Drupal 7 na Astro",
  ])('"%s" builds the new framework without the old CMS', (preferredStack) => {
    const stack = blogStack(preferredStack);
    expect(stack).toMatchObject({ framework: preferredStack, language: "TypeScript", cms: GIT_CMS });
    expect(stack.hosting).not.toMatch(/PHP/);
  });

  it.each([
    "Migrate from WooCommerce to Shopify",
    "Migracja z WooCommerce na Shopify",
    "Migrate from our WordPress + WooCommerce shop to Shopify",
    "Migracja z WordPress na Shopify",
  ])('"%s" sells with Shopify', (preferredStack) => {
    const plan = planOf({ preferredStack }, ["Online shop"]);
    expect(plan.stack.data).toBe("Commerce platform: Shopify (constraints.preferredStack)");
    expect(plan.stack.hosting).not.toMatch(/PHP/);
    expect(reasonOf(plan, "commerce-platform-account")).toMatch(/^Shopify account/);
  });

  it("a move between site builders and CMSs builds the target", () => {
    expect(blogStack("Move from Wix to Webflow").cms).toBe("Webflow (hosted site builder, constraints.preferredStack)");
    expect(blogStack("Move from Wix to WordPress").cms).toBe("WordPress (the framework is the CMS)");
    expect(blogStack("Move from Wix to WordPress").hosting).not.toMatch(/Wix/);
  });

  it("must not regress: a platform used together with the wanted one stays", () => {
    expect(blogStack("Next.js z WordPress na VPS").cms).toBe("WordPress (the framework is the CMS)");
    expect(blogStack("Currently WordPress, keep it").cms).toBe("WordPress (the framework is the CMS)");
    expect(blogStack("Blog z Sanity na Next.js").cms).toBe("Sanity (constraints.preferredStack)");
    const shop = (preferredStack: string) => planOf({ preferredStack }, ["Online shop"]).stack.data;
    expect(shop("Sklep z WooCommerce na WordPressie")).toBe("Commerce platform: WooCommerce (constraints.preferredStack)");
    expect(shop("Next.js (currently Shopify)")).toBe("Commerce platform: Shopify (constraints.preferredStack)");
  });
});

describe("001: a refusal to leave a platform keeps it", () => {
  it.each(["We don't want to leave Shopify", "Nie chcemy zmieniać Shopify", "Next.js without replacing Shopify"])(
    '"%s" keeps Shopify',
    (preferredStack) => {
      const plan = planOf({ preferredStack, mustUse: ["Stripe"] }, ["Online shop"]);
      expect(plan.stack).toMatchObject({ framework: preferredStack, data: "Commerce platform: Shopify (constraints.preferredStack)" });
      expect(reasonOf(plan, "commerce-platform-account")).toMatch(/^Shopify account/);
    },
  );

  it.each([
    "We don't want to leave WordPress",
    "Do not change WordPress",
    "Don't replace WordPress",
    "Don't replace WordPress with Wix",
    "We don't want to move from WordPress to Wix",
    "Nie chcemy przechodzić z WordPress na Wix",
    "We don't mind WordPress",
  ])('"%s" builds WordPress', (preferredStack) => {
    const stack = selectStack(brief({ preferredStack }), profile("blog-content", ["blog"]));
    expect(stack).toMatchObject({ framework: preferredStack, language: "PHP", cms: "WordPress (the framework is the CMS)" });
    expect(stack.hosting).not.toMatch(/Wix/);
  });

  it.each(["Nie chcemy odchodzić od WordPressa", "Nie zmieniamy WordPressa", "Nie mamy nic przeciwko WordPressowi"])(
    '"%s" is not read as ruling WordPress out',
    (preferredStack) => {
      const stack = selectStack(brief({ preferredStack }), profile("blog-content", ["blog"]));
      expect(stack).toMatchObject({ framework: preferredStack, overridden: true });
    },
  );

  it.each(["Don't switch to Wix", "nie chcemy zmieniać na Wix", "Never mind WordPress"])('must not regress: "%s" names nothing wanted', (preferredStack) => {
    const stack = selectStack(brief({ preferredStack }), profile("blog-content", ["blog"]));
    expect(stack).toMatchObject({ framework: "Astro", cms: GIT_CMS, overridden: false });
  });

  it.each(["No code tool like Webflow", "No code: Webflow", "No-code tool like Webflow"])('"%s" is Webflow', (preferredStack) => {
    const stack = selectStack(brief({ preferredStack }), profile("blog-content", ["blog"]));
    expect(stack.cms).toBe("Webflow (hosted site builder, constraints.preferredStack)");
  });
});

describe("001: only the chosen alternative of preferredStack is built", () => {
  it('"WordPress, Astro or Next.js" is WordPress alone', () => {
    const stack = selectStack(brief({ preferredStack: "WordPress, Astro or Next.js" }), profile("blog-content", ["blog"]));
    expect(stack).toMatchObject({ language: "PHP", cms: "WordPress (the framework is the CMS)" });
    expect(stack.hosting).not.toMatch(/front end/);
    expect(stack.testing).not.toContain("Vitest");
  });

  it('"Next.js, Laravel or Django" is Next.js alone', () => {
    const plan = planOf({ preferredStack: "Next.js, Laravel or Django" }, ["User accounts"]);
    expect(plan.stack.data).toMatch(/Drizzle ORM/);
    expect(plan.stack.hosting).toBe("Vercel / Netlify or container hosting");
    expect(reasonOf(plan, "auth-provider")).toMatch(/Auth\.js/);
  });

  it('"Next.js, Nuxt or Astro" is the Nuxt constraints.mustUse requires', () => {
    const stack = selectStack(
      brief({ preferredStack: "Next.js, Nuxt or Astro", mustUse: ["Nuxt"] }),
      profile("marketing-site", ["multilingual"], ["pl", "en"]),
    );
    expect(stack.framework).toBe("Nuxt");
    expect(i18nLine(stack.rationale)).toMatch(/i18n routing with Nuxt i18n/);
  });

  it("commas that list no alternative frameworks keep the parts together", () => {
    const cms = selectStack(brief({ preferredStack: "Next.js, Sanity or Strapi" }), profile("blog-content", ["blog"]));
    expect(cms.cms).toBe("Sanity (constraints.preferredStack)");
    const pair = selectStack(brief({ preferredStack: "Next.js front end, Laravel API or Django" }), profile());
    expect(pair.hosting).toMatch(/^Application hosting for Laravel \(PHP\).*Next\.js front end/);
  });

  it.each<[Constraints, RegExp]>([
    [{ preferredStack: "WordPress + WooCommerce or Next.js", mustUse: ["Next.js"] }, /^Vercel \/ Netlify/],
    [{ preferredStack: "Astro or WordPress + WooCommerce" }, /^Vercel \/ Netlify/],
  ])("%j does not take the shop of the other alternative", (constraints, hosting) => {
    const plan = planOf(constraints, ["Online shop"]);
    expect(plan.stack.language).toBe("TypeScript");
    expect(plan.stack.data).toMatch(/^Commerce platform: Shopify Storefront API/);
    expect(plan.stack.hosting).toMatch(hosting);
    expect(reasonOf(plan, "commerce-platform-account")).not.toMatch(/WooCommerce/);
  });

  it.each<[Constraints, string]>([
    [{ preferredStack: "WordPress or Webflow", mustUse: ["Webflow"] }, "Webflow (hosted site builder required by constraints.mustUse)"],
    [{ preferredStack: "Webflow or WordPress" }, "Webflow (hosted site builder, constraints.preferredStack)"],
    [{ preferredStack: "Sanity or Webflow" }, "Webflow (hosted site builder, constraints.preferredStack)"],
  ])("%j is the site builder without PHP hosting", (constraints, cms) => {
    const { stack } = planOf(constraints, ["Contact form"]);
    expect(stack).toMatchObject({ language: "TypeScript", cms });
    expect(stack.hosting).toMatch(/^Static hosting with free tier/);
  });

  it('"Next.js + Shopify or Medusa" still takes the shop of the chosen one', () => {
    const stack = selectStack(brief({ preferredStack: "Next.js + Shopify or Medusa" }), profile("e-commerce", ["e-commerce"]));
    expect(stack.data).toBe("Commerce platform: Shopify (constraints.preferredStack)");
  });
});

describe("001: the CMS layer keeps the CMS the client names", () => {
  it("mustUse [Decap CMS, Django] keeps Decap", () => {
    const stack = selectStack(brief({ mustUse: ["Decap CMS", "Django"] }), profile("blog-content", ["blog"]));
    expect(stack.cms).toBe(GIT_CMS);
    expect(stack.alternatives.some((line) => line.includes("Decap"))).toBe(false);
  });

  it('"Django + Decap CMS" keeps Decap, edited through the Git provider', () => {
    const plan = planOf({ preferredStack: "Django + Decap CMS" }, ["Blog"]);
    expect(plan.stack.cms).toBe("Decap CMS (Git-based CMS, constraints.preferredStack)");
    expect(reasonOf(plan, "cms-access")).toMatch(/through the Git provider/);
  });

  it('"Next.js + Sanity" without a blog plans Sanity, its access and its workflow', () => {
    const plan = planOf({ preferredStack: "Next.js + Sanity" }, ["Contact form"]);
    expect(plan.stack.cms).toBe("Sanity (constraints.preferredStack)");
    expect(reasonOf(plan, "cms-access")).toMatch(/^Content editing via Sanity/);
    expect(plan.workflows.map((workflow) => workflow.id)).toContain("cms-integration");
    // Also for a caller whose profile lacks the cms capability.
    const stack = selectStack(brief({ preferredStack: "Next.js + Sanity" }), profile());
    expect(stack.cms).toBe("Sanity (constraints.preferredStack)");
    expect(stack.alternatives.join(" ")).not.toMatch(/null|CMS/);
  });

  it.each(["WordPress", "Drupal", "Next.js with WordPress"])(
    '"%s" without a blog plans the framework as the CMS, its access and its workflow',
    (preferredStack) => {
      const plan = planOf({ preferredStack }, ["Contact form"]);
      expect(plan.profile.capabilities).toContain("cms");
      expect(plan.stack.cms).toMatch(/^(?:WordPress|Drupal) \(the framework is the CMS\)$/);
      expect(reasonOf(plan, "cms-access")).toBeDefined();
      expect(plan.workflows.map((workflow) => workflow.id)).toContain("cms-integration");
    },
  );

  it('"Next.js + Payload" names Payload alone', () => {
    const plan = planOf({ preferredStack: "Next.js + Payload" }, ["User accounts", "Blog"]);
    expect(plan.stack.cms).toBe("Payload CMS (constraints.preferredStack)");
  });

  it('"Webflow" is the site builder, not a Git-based CMS beside it', () => {
    const plan = planOf({ preferredStack: "Webflow" }, ["Blog"]);
    expect(plan.stack.cms).toBe("Webflow (hosted site builder, constraints.preferredStack)");
    expect(reasonOf(plan, "cms-access")).not.toMatch(/Git provider/);
    expect(plan.stack.rationale.join(" ")).toMatch(/Webflow \(a hosted site builder\) .* decided in the architecture workflow/);
  });

  it("a framework only mentioned in constraints.mustUse is not combined with the preferred stack, but asked about", () => {
    const plan = planOf({ preferredStack: "Tailwind CSS", mustUse: ["Integration with Nuxt"] }, ["Contact form"]);
    expect(plan.stack.framework).toBe("Tailwind CSS");
    expect(plan.gaps.find((gap) => gap.id === "preferred-stack-conflict")?.severity).toBe("important");
  });

  it.each(["No React", "Without React", "No React, no Angular"])('"%s" builds an application without a React framework', (preferredStack) => {
    const { stack } = planOf({ preferredStack }, ["User accounts"]);
    expect(stack.framework).toBe("SvelteKit");
    expect(stack.framework + stack.alternatives.join(" ")).not.toMatch(/React|Next\.js|Remix|Gatsby/);
  });

  it.each(["No Supabase", "No Vercel", "Next.js, no Vercel", "Netlify, no Vercel", "Keep our WordPress, no Docker", "No Tailwind", "Next.js, no Tailwind CSS"])(
    '"%s" asks about the refused tool or host',
    (preferredStack) => {
      const plan = planOf({ preferredStack }, ["User accounts"]);
      const found = plan.gaps.find((gap) => gap.id === "preferred-stack-unclear");
      expect(found?.severity).toBe("important");
      expect(found?.assumption).toContain(`"${preferredStack}"`);
      expect(plan.readiness).toBe("ready-with-assumptions");
    },
  );

  it.each([
    "Next.js, no WordPress or PHP",
    "Next.js, no PHP",
    "Next.js instead of PHP",
    "Next.js + Sanity, no PHP",
    "Django instead of PHP",
    "Next.js, no Python",
    "Next.js, bez Ruby",
    "Medusa, no PHP",
  ])('"%s" is plain: no framework of the plan brings the refused language', (preferredStack) => {
    const plan = planOf({ preferredStack }, ["Contact form", "Blog"]);
    expect(plan.gaps.map((gap) => gap.id)).not.toContain("preferred-stack-unclear");
    expect(plan.stack.language).toBe(preferredStack.startsWith("Django") ? "Python" : "TypeScript");
  });

  it.each<[string, string[]]>([
    ["WordPress, no PHP", []],
    ["WooCommerce, no PHP", []],
    ["PrestaShop, no PHP", []],
    ["Saleor, no Python", []],
    ["Bez PHP", ["PrestaShop"]],
    ["Next.js, no PHP", ["Magento 2"]],
    ["Bez PHP", ["Symfony"]],
    ["No Python", ["Flask"]],
    ["No Ruby", ["Ruby on Rails"]],
    ["No PHP", ["PHP 8"]],
    // A platform whose language the engine does not know.
    ["Next.js + Shopify, no PHP", []],
    ["Next.js, no PHP", ["Contentful"]],
    ["Next.js, no PHP", ["No WordPress"]],
  ])('"%s" with mustUse %j is asked about: a platform it names may use the refused language', (preferredStack, mustUse) => {
    const plan = planOf({ preferredStack, mustUse }, ["Online shop"]);
    expect(plan.gaps.map((gap) => gap.id)).toContain("preferred-stack-unclear");
  });

  it('"Next.js, no PHP" is plain next to a constraints.mustUse that refuses PHP too', () => {
    const plan = planOf({ preferredStack: "Next.js, no PHP", mustUse: ["No PHP"] }, ["Contact form"]);
    expect(plan.gaps.map((gap) => gap.id)).not.toContain("preferred-stack-unclear");
  });

  it("asks about a refused language that a required framework brings", () => {
    const plan = planOf({ preferredStack: "Bez PHP", mustUse: ["Laravel"] }, ["Contact form"]);
    expect(plan.stack.language).toBe("PHP");
    expect(plan.gaps.map((gap) => gap.id)).toContain("preferred-stack-unclear");
  });

  it('"Preferably not WordPress" names nothing wanted', () => {
    expect(planOf({ preferredStack: "Preferably not WordPress" }, ["Contact form"]).stack).toMatchObject({
      framework: "Astro",
      overridden: false,
    });
  });
});

describe("NX-AUD-093: of alternatives in preferredStack one framework is planned", () => {
  it.each([
    ["Next.js or Astro", "Next.js"],
    ["Next.js albo Nuxt", "Next.js"],
    ["Astro lub Next.js", "Astro"],
    ["React or Vue", "React"],
    ["WordPress or Astro", "WordPress"],
    ["Next.js, Nuxt or Astro", "Next.js"],
    ["Django or Laravel", "Django"],
    ["React (Next.js or Remix) + PostgreSQL", "React (Next.js)"],
    ["Next.js (or Astro)", "Next.js"],
  ])("%s is planned as %s", (preferred, framework) => {
    const built = planOf({ preferredStack: preferred }, ["Contact form"]);
    expect(built.stack.framework).toBe(framework);
    expect(built.assumptions.join("\n")).toContain(`(${preferred}, planned as ${framework})`);
  });

  it("the alternative constraints.mustUse requires is planned", () => {
    expect(planOf({ preferredStack: "WordPress or Astro", mustUse: ["Astro"] }, ["Contact form"]).stack.framework).toBe("Astro");
    expect(planOf({ preferredStack: "WordPress (or Astro)", mustUse: ["Astro"] }, ["Contact form"]).stack.framework).toBe("Astro");
  });

  it.each([
    ["Shopify or WooCommerce", "Shopify"],
    ["Shopify albo WooCommerce", "Shopify"],
    ["WooCommerce lub Shopify", "WooCommerce"],
    ["Shopify, WooCommerce or Medusa", "Shopify"],
    ["Shopify (or WooCommerce)", "Shopify"],
    ["Sanity or Strapi", "Sanity"],
    ["(Sanity or Strapi)", "(Sanity)"],
    ["Storyblok or Contentful", "Storyblok"],
    ["PHP or Python", "PHP"],
  ])("%s, without a framework, is planned exactly as %s", (preferred, only) => {
    for (const features of [["Online shop", "Card payments"], ["Blog", "Contact form"]]) {
      const built = planOf({ preferredStack: preferred }, features);
      const single = planOf({ preferredStack: only }, features);
      const { rationale: _given, ...stack } = built.stack;
      const { rationale: _single, ...expected } = single.stack;
      expect(stack).toEqual(expected);
      expect(stack.framework).toBe(only);
      expect(built.workflows).toEqual(single.workflows);
      expect(built.dependencies).toEqual(single.dependencies);
      expect(built.assumptions.join("\n")).toContain(`(${preferred}, planned as ${only})`);
    }
  });

  it.each<[string, string[], string]>([
    ["Shopify or WooCommerce", ["WooCommerce"], "WooCommerce"],
    ["Sanity or Strapi", ["Strapi"], "Strapi"],
    ["Sanity or Webflow", ["Next.js"], "Webflow"],
    ["(Sanity or Strapi)", ["Next.js"], "Next.js + (Sanity)"],
    ["Sanity or Strapi, not WordPress", [], "Sanity"],
  ])("%s with mustUse %j is planned as %s", (preferredStack, mustUse, framework) => {
    expect(planOf({ preferredStack, mustUse }, ["Online shop", "Blog"]).stack.framework).toBe(framework);
  });

  it.each(["Shopify or Wix", "Shopify, WooCommerce", "Shopify or something similar"])("must not regress: %s is still asked about", (preferred) => {
    const plan = planOf({ preferredStack: preferred }, ["Online shop"]);
    expect(plan.stack.framework).toBe(preferred);
    expect(plan.gaps.map((gap) => gap.id)).toContain("preferred-stack-unclear");
  });

  it.each([
    "Next.js, not WordPress",
    "Next.js",
    "Nuxt with Laravel API",
    "Next.js + TypeScript and Tailwind CSS",
    "Our in-house framework",
    "Whatever is best or cheapest",
    "Shopify",
    "Sanity + Shopify",
  ])(
    "must not regress: %s, without alternatives, stays as written",
    (preferred) => {
      expect(planOf({ preferredStack: preferred }, ["Contact form"]).stack.framework).toBe(preferred);
    },
  );
});

describe("sweep: a CMS or shop named with the other framework is not dropped silently", () => {
  it.each<[string, string[]]>([
    ["Next.js or Nuxt with Sanity", ["Blog"]],
    ["Next.js or Remix with Shopify", ["Online shop"]],
    ["Next.js or Remix, Shopify", ["Online shop"]],
  ])("%s is asked about", (preferredStack, features) => {
    expect(planOf({ preferredStack }, features).gaps.map((gap) => gap.id)).toContain("preferred-stack-unclear");
  });

  it.each<[string, string[], string[]]>([
    ["Next.js with Sanity or Strapi", [], ["Blog"]],
    ["Next.js or WordPress", [], ["Blog"]],
    ["Next.js + Sanity or Astro + Decap", [], ["Blog"]],
    ["Next.js or Nuxt with Sanity", ["Sanity"], ["Blog"]],
  ])("%s with mustUse %j is not", (preferredStack, mustUse, features) => {
    expect(planOf({ preferredStack, mustUse }, features).gaps.map((gap) => gap.id)).not.toContain("preferred-stack-unclear");
  });
});
