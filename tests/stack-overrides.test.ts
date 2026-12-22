/**
 * Part I finding 001 (P12): a preferredStack or mustUse framework override leaves a consistent
 * stack — the language follows the framework, the replaced framework's rationale is superseded
 * rather than listed first, the i18n library is matched by whole term, a server or CMS framework
 * re-checks the rule-based hosting and CMS, and a mustUse framework sets `overridden` and
 * `frameworkSource`. Every framework named counts (site framework first, a server back end after
 * it), the rendered plan's scaffold step, validation and unit runner follow the stack's languages,
 * and a preferredStack of only "Next" is Next.js. Each case fails without the change; the
 * counter-cases must not regress.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan } from "../src/plan/build.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
import { selectStack } from "../src/stack/select.js";
import type { Capability, ProjectProfile, ProjectType } from "../src/types.js";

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
