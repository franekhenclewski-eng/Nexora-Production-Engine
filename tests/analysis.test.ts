import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import type { Capability, Classification, ProjectType } from "../src/types.js";
import { collectCapabilities, normalizeFeatures } from "../src/analysis/features.js";
import { KNOWN_PLATFORMS } from "../src/knowledge/platforms.js";
import { BOOKING_PROVIDER_TERMS, PAYMENT_PROVIDER_TERMS } from "../src/knowledge/providers.js";
import { anyTerm, containsTerm, normalizeText, remembered } from "../src/knowledge/text.js";
import { classifyProject } from "../src/analysis/classify.js";
import { briefLanguage, languageDoubt, resolveLocales } from "../src/analysis/locale.js";
import { buildProfile } from "../src/analysis/profile.js";
import { analyzeGaps } from "../src/analysis/gaps.js";
import { buildPlan } from "../src/plan/build.js";

type BriefOverrides = Partial<Omit<ProjectBrief, "project">> & { project?: Partial<ProjectBrief["project"]> };

function makeBrief(overrides: BriefOverrides = {}): ProjectBrief {
  const { project, ...rest } = overrides;
  return {
    project: { name: "Acme", purpose: "Present the company and its services", ...project },
    goals: { primaryOutcome: "More enquiries" },
    audience: { primary: "Small businesses" },
    features: ["contact form"],
    ...rest,
  };
}

function capsOf(feature: string): Capability[] {
  const [normalized] = normalizeFeatures([feature]);
  return normalized?.capabilities ?? [];
}

describe("normalizeText / containsTerm", () => {
  it("strips diacritics, maps ł and turns hyphens into spaces", () => {
    expect(normalizeText("  Płatności   E-Commerce ŻÓŁW ")).toBe("platnosci e commerce zolw");
  });

  it("matches stems at word starts and whole words with plurals only", () => {
    expect(containsTerm("Rezerwacje online", ["rezerwac*"])).toBe(true);
    expect(containsTerm("Google Maps", ["map"])).toBe(true);
    expect(containsTerm("data mapping", ["map"])).toBe(false);
    expect(containsTerm("newsletter", ["news"])).toBe(false);
  });
});

describe("products named by an ordinary word", () => {
  const PRODUCTS = [...KNOWN_PLATFORMS.map(({ term }) => term), ...PAYMENT_PROVIDER_TERMS, ...BOOKING_PROVIDER_TERMS];
  /** The product keywords found in a text, looked up one by one and as one list (which compiles another pattern). */
  const productsIn = (text: string): string[] => {
    const found = PRODUCTS.filter((term) => containsTerm(text, [term]));
    expect(anyTerm(PRODUCTS).test(normalizeText(text)), text).toBe(found.length > 0);
    return found;
  };

  it.each([
    "Add sanity checks on form input",
    "Sanity-test the contact form",
    "Keep the request payload under 1 MB",
    "Small JSON payloads",
    "Payload size below 100 kB",
    "Photos of the town square",
    "Prices per square metre",
    "Square logo and square thumbnails",
    "Event in the square",
    "A grid of squares",
    "Mews house in London",
    "Homes in a cobbled mews",
    "Paddle tennis court",
    "Stand-up paddle lessons",
    "Visual acuity test",
    "Hugo Boss collection",
  ])("%s names no product", (text) => {
    expect(productsIn(text)).toEqual([]);
  });

  it.each([
    ["Sanity", "sanity"],
    ["Sanity CMS, tested by the client", "sanity"],
    ["Payload", "payload"],
    ["Next.js with Payload CMS", "payload"],
    ["Square", "square"],
    ["Card payments with Square", "square"],
    ["Square Point of Sale", "square"],
    ["Mews", "mews"],
    ["Integration with the Mews booking system", "mews"],
    ["Paddle", "paddle"],
    ["Acuity Scheduling", "acuity*"],
    ["Hugo", "hugo"],
  ])("%s still names its product", (text, term) => {
    expect(productsIn(text)).toContain(term);
  });

  it("a constraint in ordinary words settles no CMS and no provider", () => {
    const constraints = { mustUse: ["Sanity checks on form input", "Request payload under 1 MB", "Photos of the town square", "Mews house style"] };
    const plan = buildPlan(makeBrief({ features: ["Blog", "Contact form"], constraints }));
    expect(plan.stack.cms).not.toMatch(/Sanity|Payload/);
    expect(plan.profile.capabilities).not.toEqual(expect.arrayContaining(["payments"]));
    expect(plan.profile.capabilities).not.toEqual(expect.arrayContaining(["booking"]));
  });
});

describe("remembered", () => {
  it("computes each text once, and no module keeps one for longer than a call", () => {
    const seen: string[] = [];
    const length = remembered((text) => seen.push(text));
    expect([length("a"), length("b"), length("a")]).toEqual([1, 2, 1]);
    expect(seen).toEqual(["a", "b"]);
    const src = fileURLToPath(new URL("../src/", import.meta.url));
    const atModuleLevel = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
      (path) => path.endsWith(".ts") && /^\S.*\bremembered\((?!compute)/m.test(readFileSync(join(src, path), "utf8")),
    );
    expect(atModuleLevel).toEqual([]);
  });
});

describe("normalizeFeatures", () => {
  it.each<[string, Capability[]]>([
    ["Contact form", ["contact-form"]],
    ["Formularz kontaktowy", ["contact-form"]],
    ["Online shop", ["e-commerce", "payments"]],
    ["Sklep internetowy z koszykiem", ["e-commerce", "payments"]],
    ["Płatności online", ["payments"]],
    ["PLATNOSCI BLIK", ["payments"]],
    ["Rezerwacja wizyt", ["booking"]],
    ["Book an appointment", ["booking"]],
    ["Newsletter sign-up", ["newsletter"]],
    ["Sign up for members area", ["user-accounts"]],
    ["Customer sign-up", ["user-accounts"]],
    ["Wersja wielojęzyczna", ["multilingual"]],
    ["Multi-language site", ["multilingual"]],
    ["Logowanie i konto klienta", ["user-accounts"]],
    ["Wyszukiwarka", ["search"]],
    ["Galeria zdjęć", ["gallery"]],
    ["Mapa dojazdu", ["maps"]],
    ["Czat na żywo", ["live-chat"]],
    ["Live chat", ["live-chat"]],
    ["Aktualności", ["blog"]],
    ["Blog with articles", ["blog"]],
    ["Panel administracyjny", ["cms"]],
    ["Editable content (CMS)", ["cms"]],
    ["Pliki do pobrania", ["file-downloads"]],
    ["Analytics and tracking", ["analytics"]],
    ["Analityka", ["analytics"]],
  ])("maps %s", (feature, expected) => {
    expect(capsOf(feature)).toEqual(expected);
  });

  it("maps one feature to several capabilities in canonical order", () => {
    expect(capsOf("Online shop with card payments and a store locator map")).toEqual([
      "e-commerce",
      "payments",
      "maps",
    ]);
    expect(capsOf("Sklep z płatnościami Przelewy24 i wyszukiwarką produktów")).toEqual([
      "e-commerce",
      "payments",
      "search",
    ]);
  });

  it("marks unmatched features as custom with no capabilities", () => {
    const [feature] = normalizeFeatures(["Kalkulator kosztów remontu"]);
    expect(feature).toEqual({ source: "Kalkulator kosztów remontu", capabilities: [], standardPage: false, custom: true });
  });

  it("returns an empty list for no features", () => {
    expect(normalizeFeatures([])).toEqual([]);
  });

  it("collectCapabilities deduplicates in CAPABILITIES order", () => {
    const features = normalizeFeatures(["Blog", "Kontakt", "Sklep", "Blog z aktualnościami", "custom thing"]);
    expect(collectCapabilities(features)).toEqual(["contact-form", "e-commerce", "payments", "blog"]);
  });
});

describe("classifyProject", () => {
  const classify = (brief: ProjectBrief): Classification =>
    classifyProject(brief, collectCapabilities(normalizeFeatures(brief.features)));

  it("uses an explicit type with confidence 1", () => {
    const result = classify(makeBrief({ project: { type: "portfolio" }, features: ["Online shop"] }));
    expect(result.type).toBe("portfolio");
    expect(result.confidence).toBe(1);
    expect(result.hasExistingSite).toBe(false);
  });

  it("detects modernization (EN and PL) only with an existing website", () => {
    const en = classify(
      makeBrief({
        project: { purpose: "Redesign our outdated company website" },
        business: { existingWebsite: "https://example.com" },
        features: ["Online shop"],
      }),
    );
    expect(en.type).toBe("modernization");
    expect(en.hasExistingSite).toBe(true);
    expect(en.confidence).toBe(0.9);

    const pl = classify(
      makeBrief({
        project: { purpose: "Strona firmowa" },
        notes: "Potrzebujemy odświeżenia i nowej wersji strony",
        business: { existingWebsite: "https://example.pl" },
      }),
    );
    expect(pl.type).toBe("modernization");

    const noSite = classify(makeBrief({ project: { purpose: "Przebudowa wizerunku marki" } }));
    expect(noSite.type).toBe("marketing-site");
  });

  it("keeps an existing site without modernization intent as a new build", () => {
    const result = classify(makeBrief({ business: { existingWebsite: "https://example.com" } }));
    expect(result.type).toBe("marketing-site");
    expect(result.hasExistingSite).toBe(true);
    expect(result.reasons).toHaveLength(2);
  });

  it("classifies e-commerce, web-application, blog-content, portfolio and landing-page", () => {
    expect(classify(makeBrief({ features: ["Sklep internetowy"] })).type).toBe("e-commerce");
    expect(classify(makeBrief({ features: ["Member login area"] })).type).toBe("web-application");
    expect(
      classify(makeBrief({ project: { purpose: "Blog kulinarny z przepisami" }, features: ["Blog", "Newsletter"] })).type,
    ).toBe("blog-content");
    expect(classify(makeBrief({ project: { name: "Anna Portfolio" }, features: ["Galeria"] })).type).toBe("portfolio");
    expect(classify(makeBrief({ project: { purpose: "Moje portfolio fotograficzne" } })).type).toBe("portfolio");
    expect(classify(makeBrief({ project: { purpose: "Landing page for the product launch" } })).type).toBe(
      "landing-page",
    );
    expect(classify(makeBrief({ project: { purpose: "Strona jednostronicowa kampanii" } })).type).toBe("landing-page");
  });

  it("does not classify as blog-content when another content capability exists or purpose is not editorial", () => {
    expect(
      classify(makeBrief({ project: { purpose: "Magazine about design" }, features: ["Blog", "Photo gallery"] })).type,
    ).toBe("marketing-site");
    expect(classify(makeBrief({ project: { purpose: "Company site" }, features: ["Blog"] })).type).toBe(
      "marketing-site",
    );
  });

  it("falls back to marketing-site with low confidence", () => {
    const result = classify(makeBrief());
    expect(result.type).toBe("marketing-site");
    expect(result.confidence).toBe(0.5);
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it.each<[ProjectType, number, BriefOverrides]>([
    ["modernization", 0.9, { project: { purpose: "Redesign our outdated company website" } }],
    ["e-commerce", 0.85, { features: ["Online shop"] }],
    ["web-application", 0.75, { features: ["Member login area"] }],
    ["blog-content", 0.8, { project: { purpose: "Cooking blog" }, features: ["Blog"] }],
    ["portfolio", 0.8, { project: { purpose: "Portfolio of a photographer" } }],
    ["landing-page", 0.7, { project: { purpose: "Landing page for the product launch" } }],
    ["marketing-site", 0.5, {}],
  ])("NX-AUD-102: an inferred %s has the confidence %d", (type, confidence, overrides) => {
    expect(classify(makeBrief(overrides))).toMatchObject({ type, confidence });
  });
});

describe("resolveLocales", () => {
  const localesOf = (brief: ProjectBrief, capabilities: Capability[]) =>
    resolveLocales(brief, capabilities, normalizeFeatures(brief.features));

  it("uses explicit locales (deduplicated) without assumption", () => {
    expect(localesOf(makeBrief({ project: { locales: ["pl", "en", "pl"] } }), [])).toEqual({
      locales: ["pl", "en"],
      assumed: false,
    });
  });

  it("detects Polish from diacritics and common words, and not from the region of the audience", () => {
    expect(localesOf(makeBrief({ project: { purpose: "Strona dla gabinetu weterynaryjnego" } }), [])).toEqual({
      locales: ["pl"],
      assumed: true,
    });
    expect(briefLanguage(makeBrief({ project: { purpose: "Prosta strona" }, notes: "Zalezy nam na czasie" })).language).toBe("pl");
    // One Polish sentence beside an English brief makes no Polish site, and neither does an audience in Poland (NX-AUD-171).
    expect(briefLanguage(makeBrief({ notes: "Zależy nam na czasie" })).language).toBe("en");
    const inPoland = makeBrief({ audience: { primary: "Locals", regions: ["Poland"] } });
    expect(briefLanguage(inPoland).language).toBe("en");
    expect(languageDoubt(inPoland, [], ["en"])).toBe("the brief is in English and its audience is where people speak Polish");
    expect(briefLanguage(makeBrief()).language).toBe("en");
    expect(languageDoubt(makeBrief(), [], ["en"])).toBeUndefined();
  });

  it("defaults to English", () => {
    expect(localesOf(makeBrief(), [])).toEqual({ locales: ["en"], assumed: true });
  });

  it("adds a second locale for multilingual sites", () => {
    // English primary with no other language named and nothing Polish: the second language stays open.
    expect(localesOf(makeBrief(), ["multilingual"])).toEqual({ locales: ["en"], assumed: true });
    expect(
      localesOf(makeBrief({ audience: { primary: "Tourists", regions: ["Poland"] }, project: { locales: ["en"] } }), [
        "multilingual",
      ]).locales,
    ).toEqual(["en", "pl"]);
    // The language of the brief comes first; a note in Polish does not change it (NX-AUD-171).
    expect(localesOf(makeBrief({ project: { purpose: "Strona dla firmy" } }), ["multilingual"]).locales).toEqual(["pl", "en"]);
    expect(localesOf(makeBrief({ project: { locales: ["de"] } }), ["multilingual"])).toEqual({
      locales: ["de", "en"],
      assumed: true,
    });
    expect(localesOf(makeBrief({ project: { locales: ["pl", "de"] } }), ["multilingual"])).toEqual({
      locales: ["pl", "de"],
      assumed: false,
    });
  });

  // The primary locale is one no row names, so each language, English and Polish included, is an added one.
  it.each([
    ["en", "Multilingual site: English", "Strona wielojęzyczna, wersja angielska"],
    ["pl", "Multilingual site: Polish", "Strona wielojęzyczna, wersja polska"],
    ["de", "Multilingual site: German", "Strona wielojęzyczna, wersja niemiecka"],
    ["fr", "Multilingual site: French", "Strona wielojęzyczna, wersja francuska"],
    ["es", "Multilingual site: Spanish", "Strona wielojęzyczna, wersja hiszpańska"],
    ["it", "Multilingual site: Italian", "Strona wielojęzyczna, wersja włoska"],
    ["uk", "Multilingual site: Ukrainian", "Strona wielojęzyczna, wersja ukraińska"],
    ["ru", "Multilingual site: Russian", "Strona wielojęzyczna, wersja rosyjska"],
    ["cs", "Multilingual site: Czech", "Strona wielojęzyczna, wersja czeska"],
    ["sk", "Multilingual site: Slovak", "Strona wielojęzyczna, wersja słowacka"],
    ["lt", "Multilingual site: Lithuanian", "Strona wielojęzyczna, wersja litewska"],
    ["nl", "Multilingual site: Dutch", "Strona wielojęzyczna, wersja niderlandzka"],
    ["nl", "Multilingual site: Dutch", "Strona wielojęzyczna, wersja holenderska"],
    ["pt", "Multilingual site: Portuguese", "Strona wielojęzyczna, wersja portugalska"],
    ["sv", "Multilingual site: Swedish", "Strona wielojęzyczna, wersja szwedzka"],
    ["no", "Multilingual site: Norwegian", "Strona wielojęzyczna, wersja norweska"],
    ["da", "Multilingual site: Danish", "Strona wielojęzyczna, wersja duńska"],
    ["fi", "Multilingual site: Finnish", "Strona wielojęzyczna, wersja fińska"],
    ["hu", "Multilingual site: Hungarian", "Strona wielojęzyczna, wersja węgierska"],
    ["ro", "Multilingual site: Romanian", "Strona wielojęzyczna, wersja rumuńska"],
    ["zh", "Multilingual site: Chinese", "Strona wielojęzyczna, wersja chińska"],
    ["ja", "Multilingual site: Japanese", "Strona wielojęzyczna, wersja japońska"],
    ["ar", "Multilingual site: Arabic", "Strona wielojęzyczna, wersja arabska"],
  ])("NX-AUD-102: %s is named by '%s' and '%s'", (tag, english, polish) => {
    for (const feature of [english, polish]) {
      const brief = makeBrief({ project: { locales: ["el"] }, features: [feature] });
      expect(localesOf(brief, ["multilingual"]).locales).toEqual(["el", tag]);
    }
  });
});

describe("buildProfile", () => {
  it("applies defaults", () => {
    const brief = makeBrief({ features: ["Kontakt", "Konfigurator mebli"] });
    const features = normalizeFeatures(brief.features);
    const classification = classifyProject(brief, collectCapabilities(features));
    expect(buildProfile(brief, classification, features, ["pl"])).toEqual({
      type: "marketing-site",
      capabilities: ["contact-form"],
      hasExistingSite: false,
      hasCustomFeatures: true,
      locales: ["pl"],
      budgetTier: "medium",
      contentReadiness: "none",
      access: "public",
      indexing: "allowed",
    });
  });

  it("uses brief values when given", () => {
    const brief = makeBrief({ constraints: { budgetTier: "high" }, assets: { content: "ready" } });
    const features = normalizeFeatures(brief.features);
    const profile = buildProfile(brief, classifyProject(brief, []), features, ["en"]);
    expect(profile.budgetTier).toBe("high");
    expect(profile.contentReadiness).toBe("ready");
    expect(profile.hasCustomFeatures).toBe(false);
  });
});

describe("analyzeGaps", () => {
  function run(brief: ProjectBrief) {
    const features = normalizeFeatures(brief.features);
    const capabilities = collectCapabilities(features);
    const classification = classifyProject(brief, capabilities);
    const { locales } = resolveLocales(brief, capabilities, features);
    const profile = buildProfile(brief, classification, features, locales);
    return analyzeGaps(brief, profile, classification, features);
  }
  const ids = (gaps: ReturnType<typeof run>): string[] => gaps.map((gap) => gap.id);

  it("raises a blocking payment-provider gap without assumption, ordered first", () => {
    const gaps = run(makeBrief({ project: { purpose: "Sklep z ceramiką" }, features: ["Sklep internetowy"] }));
    expect(gaps[0]?.id).toBe("payment-provider");
    expect(gaps[0]?.severity).toBe("blocking");
    expect(gaps[0]?.assumption).toBeUndefined();
    expect(gaps[0]?.question).toMatch(/Stripe.*PayU.*Przelewy24/);
    expect(ids(gaps)).toContain("product-catalog");
    expect(ids(gaps)).toContain("privacy-compliance");
  });

  it("orders gaps blocking > important > optional and gives non-blocking gaps an assumption", () => {
    const gaps = run(makeBrief({ features: ["Online shop", "Booking"] }));
    const ranks = gaps.map((gap) => ({ blocking: 0, important: 1, optional: 2 })[gap.severity]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    for (const gap of gaps) {
      if (gap.severity !== "blocking") expect(gap.assumption).toBeTruthy();
      expect(gap.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
    expect(ids(gaps)).toContain("booking-provider");
  });

  it("has no blocking gap when the payment provider is named in mustUse", () => {
    const gaps = run(
      makeBrief({
        features: ["Sklep online z płatnościami", "Rezerwacje"],
        constraints: { mustUse: ["Przelewy24", "Booksy"] },
      }),
    );
    expect(gaps.some((gap) => gap.severity === "blocking")).toBe(false);
    expect(ids(gaps)).not.toContain("booking-provider");
  });

  it("produces only the expected defaults for a minimal English brief", () => {
    const gaps = run(makeBrief());
    expect(ids(gaps)).toEqual([
      "project-type",
      "brand-assets",
      "content-readiness",
      "privacy-compliance",
      "domain",
      "hosting",
      "locales",
      "budget",
      "deadline",
      "brand-colors",
      "design-character",
      "kpis",
    ]);
    expect(gaps.find((gap) => gap.id === "project-type")?.severity).toBe("important");
    expect(gaps.find((gap) => gap.id === "kpis")?.assumption).toContain("More enquiries");
    expect(gaps.find((gap) => gap.id === "kpis")?.assumption).toContain("contact-form leads");
  });

  it("drops gaps that the brief answers", () => {
    const gaps = run(
      makeBrief({
        project: { type: "marketing-site", locales: ["en"] },
        business: { domain: "acme.example" },
        audience: { primary: "US clinics", regions: ["United States"] },
        goals: { primaryOutcome: "Leads", kpis: ["20 leads/month"] },
        constraints: { budgetTier: "low", deadline: "2027-03-01", hosting: "Netlify" },
        assets: { logo: true, brandGuidelines: true, content: "ready" },
        design: { character: "calm", primaryColor: "#2f4f4f" },
      }),
    );
    expect(gaps).toEqual([]);
  });

  it("handles partial assets, inferred-type confidence and existing sites", () => {
    const gaps = run(
      makeBrief({
        project: { purpose: "Modernizacja strony kancelarii" },
        business: { existingWebsite: "https://kancelaria.example.pl" },
        assets: { logo: true, content: "partial" },
      }),
    );
    expect(ids(gaps)).toContain("existing-site-access");
    expect(ids(gaps)).toContain("brand-colors");
    expect(ids(gaps)).toContain("content-completion");
    expect(ids(gaps)).not.toContain("brand-assets");
    const projectType = gaps.find((gap) => gap.id === "project-type");
    expect(projectType?.severity).toBe("optional");
    expect(gaps.find((gap) => gap.id === "domain")).toMatchObject({
      severity: "optional",
      assumption: "The existing domain kancelaria.example.pl is reused.",
    });
  });

  it("skips privacy compliance for non-EU audiences and when no personal data is processed", () => {
    expect(
      ids(run(makeBrief({ audience: { primary: "US buyers", regions: ["USA"] }, project: { locales: ["en"] } }))),
    ).not.toContain("privacy-compliance");
    expect(ids(run(makeBrief({ features: ["Galeria zdjęć"] })))).not.toContain("privacy-compliance");
    expect(ids(run(makeBrief({ audience: { primary: "Buyers", regions: ["Germany"] } })))).toContain(
      "privacy-compliance",
    );
  });
});
