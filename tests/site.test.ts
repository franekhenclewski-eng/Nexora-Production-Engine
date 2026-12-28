/**
 * The list of pages in the plan (ADR-0009, Stage II Part III, P3): the engine reads and verifies every plan that it makes itself,
 * whatever the features say; ids and addresses do not depend on the order of the features; and readPlan refuses each planted defect.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { wordingLanguages } from "../src/analysis/locale.js";
import { readWish } from "../src/analysis/refused-wishes.js";
import { validateBrief, type ProjectBrief } from "../src/brief/schema.js";
import { loadBriefFile } from "../src/brief/load.js";
import { buildPlan, ENGINE_VERSION, readPlan, renderPlanMarkdown } from "../src/index.js";
import { slugify, titleIds } from "../src/knowledge/identifiers.js";
import {
  CAPABILITY_BLOCKS,
  entryId,
  isTakenWord,
  MAX_HEADER_ENTRIES,
  MAX_PAGE_VERSIONS,
  NAMED_LANGUAGES,
  pageVersions,
  TOPIC_IDS,
  topicPath,
  TOPICS,
} from "../src/knowledge/pages.js";
import { isAboutWholeSite, isWayThere, legalTopics, onlyRefuses, refusedTopics, saysOnly, topicNamed } from "../src/knowledge/page-wording.js";
import { verifyPlan } from "../src/plan/verify.js";
import type { PlannedBlock, PlannedPage, ProjectPlan } from "../src/types.js";
import { DRAFT_BRIEFS } from "./draft-briefs.js";
import { worked } from "./worked.js";

const DIR = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const examples: [string, ProjectBrief][] = readdirSync(DIR).map((file) => {
  const loaded = loadBriefFile(DIR + file);
  if (!loaded.ok) throw new Error(loaded.pretty);
  return [file, loaded.brief];
});
const ALL: [string, ProjectBrief][] = [...examples, ...DRAFT_BRIEFS.map(({ id, brief }): [string, ProjectBrief] => [id, brief])];

const brief = (features: string[], project: Partial<ProjectBrief["project"]> = {}): ProjectBrief => ({
  project: { name: "Studio", purpose: "Company website", type: "marketing-site", locales: ["en"], ...project },
  goals: { primaryOutcome: "More enquiries" },
  audience: { primary: "Clients" },
  features,
});
/** The plan as a reader of its JSON has it. */
const planned = (of: ProjectBrief): ProjectPlan => JSON.parse(JSON.stringify(buildPlan(of))) as ProjectPlan;
const example = (name: string): ProjectPlan => name === "landing" ? planned(brief(["About us", "Pricing", "Contact form"], { type: "landing-page" })) : name === "bespoke" ? planned(brief(["Calculator", "About us"])) : planned((ALL.find(([id]) => id.startsWith(name)) as [string, ProjectBrief])[1]);
const problems = (plan: unknown): string => {
  const read = readPlan(plan);
  return read.ok ? "" : read.problems.join("\n");
};
const ids = (plan: ProjectPlan): string[] => plan.site.pages.map(({ id }) => id);
const page = (plan: ProjectPlan, id: string): PlannedPage => plan.site.pages.find((one) => one.id === id) as PlannedPage;
const block = (plan: ProjectPlan, on: string, at = 0): PlannedBlock => page(plan, on).blocks[at] as PlannedBlock;
const addresses = (plan: ProjectPlan): string[] => plan.site.pages.flatMap(({ versions }) => versions.map(({ locale, path }) => `${locale} ${path}`)).sort();

describe("the site of the example briefs and the drafts", () => {
  it.each(ALL)("%s: is read, verified and shown", (_, of) => {
    const plan = planned(of);
    expect(readPlan(plan)).toEqual({ ok: true, plan });
    expect(verifyPlan(plan).ok).toBe(true);
    const report = renderPlanMarkdown(plan).split("\n## Pages\n")[1]?.split("\n## ")[0] ?? "";
    for (const { id } of plan.site.pages) expect(report).toContain(`(\`${id}\`)`);
    for (const { id } of plan.site.forms) expect(report).toContain(`| \`${id}\` |`);
  });

  it("the table of capabilities has blocks for each", () => {
    expect(Object.values(CAPABILITY_BLOCKS).every((kinds) => kinds.length > 0)).toBe(true);
  });
});

/** Features that give one id for two things when nothing keeps them apart. Each was refused by readPlan once, or is a near case. */
const CLASHES: readonly string[][] = [
  ["Calculator", "calculator.", "- Calculator", "We want a calculator"],
  ["FAQ", "Najczęstsze pytania", "Czeste pytania"],
  ["Certificates", "Certyfikaty"],
  ["Introduction", "Home", "Home page", "Strona główna"],
  ["Blog", "Blog entry", "News entry", "News"],
  ["Editing", "Editable content (CMS)"],
  ["Languages", "Analytics", "Live-chat", "Live chat"],
  ["Order", "Order form", "Online shop with cart", "Shop entry"],
  ["Contact", "Contact form", "Contact details", "Contact form for dealers"],
  ["Enquiry form with newsletter sign-up", "Newsletter", "Waiting list sign-up"],
  ["Enquiry form with waiting list sign-up"],
  ["Events", "Events calendar", "Wydarzenia"],
  ["Photo gallery", "photo gallery", "Gallery of interiors"],
  ["Payment", "Donations by card", "Card payments"],
  ["Wycena #1", "Wycena 1", "Wycena nr 1"],
  ["Календар подій", "календар подій", "Правила спільноти", "C++", "C#", "24/7"],
  ["Introduction", "Introduction custom"],
  ["Editing", "Editing custom", "Editable content (CMS)"],
  ["Application form", "Application form enquiry", "Application form newsletter", "Application form and waiting list sign-up"],
  ["Room booking", "Table booking", "Online booking"],
  ["Projects?", "Projects", "Our work", "O mnie", "O nas", "Returns", "Delivery and returns"],
  ["ข่าว", "ข้าว", "ขาว", "パン", "バン", "दान", "दिन"],
  ["Responsive design", "Languages", "Dark mode"],
  ["404", "Sitemap", "de", "Privacy", "Privacy policy", "Terms", "Regulamin"],
  // Names of one subject, of which the feature rules mark some as pages and others as bespoke (176).
  ["Jobs", "Careers", "FAQ", "Questions and answers", "Reviews", "Bewertungen", "Certyfikaty", "Certificates"],
  ["O nas", "About us", "O nas / About us", "Usługi", "Services", "Cennik", "Prices"],
  ["Homepage with slider", "Home with slider", "Slider on the homepage", "Reviews on the home page", "Reviews"],
  ["No contact page", "Opening hours", "Map", "Address", "Phone and address"],
  ["No shop, only a catalogue", "Catalogue", "Offer, no FAQ", "Offer", "No blog, only our team"],
];

describe("ids and addresses", () => {
  it.each(CLASHES)("stay apart for %s", (...features) => {
    for (const type of ["landing-page", "marketing-site", "e-commerce"] as const) {
      for (const locales of [["en"], ["pl", "en"], ["de", "ar"]]) {
        const plan = planned(brief(features, { type, locales }));
        expect(problems(plan), `${type} ${locales.join()}`).toBe("");
        const other = planned(brief([...features].reverse(), { type, locales }));
        expect(addresses(other)).toEqual(addresses(plan));
        const marks = (of: ProjectPlan): string[] => [...of.site.pages.flatMap(({ id, blocks }) => blocks.map((one) => `${id} ${one.id}`)), ...of.site.forms.map((form) => form.id)].sort();
        expect(marks(other)).toEqual(marks(plan));
      }
    }
  });

  it("a title that gives no word, the word of another one or a taken word gets a digest of its words (168)", () => {
    const long = "A very long title of a page that goes on and on";
    const made = titleIds(["Календар", "Правила", `${long} one`, `${long} two`, "C++", "C#", "24/7", "Shop", "en", "Team trips", "team  trips"], (slug) => isTakenWord(slug, ["pl", "en"]));
    const digest = "[0-9a-f]{8}";
    const shapes = [`page-${digest}`, `page-${digest}`, `a-very-long-title-of-a-page-tha-${digest}`, `a-very-long-title-of-a-page-tha-${digest}`, `c-${digest}`, `c-${digest}`, "24-7", `shop-${digest}`, `en-${digest}`, "team-trips", "team-trips"];
    for (const [index, shape] of shapes.entries()) expect(made[index]).toMatch(new RegExp(`^${shape}$`));
    // The same title again is the same page.
    expect(new Set(made).size).toBe(made.length - 1);
  });

  it("the marks of a script that writes vowels, tones or voiced sounds with them tell titles apart, also in the list of features (168)", () => {
    // News, rice and white; bread and van; donation and day.
    const words = ["ข่าว", "ข้าว", "ขาว", "パン", "バン", "दान", "दिन"];
    expect(new Set(titleIds(words, () => false)).size).toBe(words.length);
    const plan = planned(brief(words, { locales: ["th"] }));
    expect(plan.features.map(({ source }) => source)).toEqual(words);
    expect(ids(plan)).toHaveLength(words.length + 1);
    // Another way to write the same letters is no other title, and Latin letters are the same with and without a mark.
    expect(new Set(titleIds(["バン", "バン".normalize("NFD"), " バン "], () => false)).size).toBe(1);
    expect(planned(brief(["Aktualności szkolne", "aktualnosci  szkolne"])).features).toHaveLength(1);
  });

  it("a cut address ends with a whole word", () => {
    const plan = planned(brief(["Catalogue of about 400 products in categories with specification tables"]));
    expect(addresses(plan)).toContain("en catalogue-of-about-400-products-in");
  });

  it("the id of a known subject, and of the page of its entries, is kept from titles", () => {
    for (const id of TOPIC_IDS) expect([id, isTakenWord(id, ["en"])]).toEqual([id, true]);
    for (const list of ["blog", "news", "shop"]) expect([list, isTakenWord(entryId(list), ["en"])]).toEqual([list, true]);
  });

  it("a wish that is called like the main part of every page, or like a folder of the routes, gets an id and an address of its own (NX-AUD-200)", () => {
    const plan = planned(brief(["Main", "On request"]));
    expect(problems(plan)).toBe("");
    const [, main, request] = plan.site.pages;
    for (const made of [main?.blocks[0]?.id, main?.versions[0]?.path]) expect(made).toMatch(/^main-[0-9a-f]{8}$/);
    expect(request?.versions[0]?.path).toMatch(/^on-request-[0-9a-f]{8}$/);
    const landing = planned(brief(["Main"], { type: "landing-page" }));
    expect(block(landing, "home", 1).id).toMatch(/^main-[0-9a-f]{8}$/);
  });

  it("each known subject has an address of its own in every language, and none is reserved", () => {
    const onPages = TOPIC_IDS.filter((id) => !["contact-form", "map", "newsletter"].includes(id));
    for (const locale of [...NAMED_LANGUAGES, "fr"]) {
      const paths = onPages.map((id) => topicPath(id, locale));
      expect(new Set(paths).size).toBe(paths.length);
      expect(paths.filter((path) => /^(?:404|500|api|assets|favicon|index|robots|sitemap)$/.test(path))).toEqual([]);
    }
  });
});

describe("what a feature is about", () => {
  it("is a known subject only when the feature says nothing else", () => {
    const named: [string, string | undefined][] = [
      ["Menu z cenami i daniami sezonowymi", "menu"],
      ["Menu dla dzieci", undefined],
      ["Our story", "about"],
      ["Strona O nas", "about"],
      ["About our history", undefined],
      ["Pricing (monthly and yearly)", "prices"],
      ["Contact us page", "contact"],
      ["Öffnungszeiten", "contact"],
      ["Team with photos", "team"],
      ["Oferta: wesela, chrzciny", "offer"],
      ["Services with prices", "services"],
      // What stands behind the name gives it another meaning.
      ["Praca", "careers"],
      ["Praca z młodzieżą", undefined],
      ["Praca z trudnym psem", undefined],
      ["Zespół z Podhala", undefined],
      ["Projects with schools", undefined],
      ["Program: loyalty points for customers", undefined],
      ["History (browser) of orders", undefined],
      ["Partners with a discount", undefined],
      ["Services (for companies)", undefined],
      // Contact data in any words and order, but nothing else.
      ["Kontakt i mapa dojazdu", "contact"],
      ["Kontakt i lokalizacja", "contact"],
      ["Kontakt, mapa i godziny otwarcia", "contact"],
      ["Contact details and opening hours", "contact"],
      ["Contact and directions", "contact"],
      ["Dojazd i kontakt", "contact"],
      ["Strona kontaktowa", "contact"],
      ["Kontakt z redakcją", undefined],
      ["Contact lenses", undefined],
      ["Map", undefined],
      // Also without the word: two kinds of data in any order, or a clear name of one.
      ["Address and phone number", "contact"],
      ["Phone and address", "contact"],
      ["Phone, e-mail, address", "contact"],
      ["Telefon i adres", "contact"],
      ["Adres i numer telefonu", "contact"],
      ["Adresse und Telefon", "contact"],
      ["Phone number", "contact"],
      ["Our address", "contact"],
      ["Numer telefonu", "contact"],
      ["Adres", "contact"],
      // With another word it is what a phone shop, a telephone company or a virtual office offers.
      ["Business phone", undefined],
      ["Mobile phone", undefined],
      ["Telefony", undefined],
      ["Business address", undefined],
      ["E-mail and phone support", undefined],
      ["Phone and internet", undefined],
      // A clear name of the start page and what is on it.
      ["Homepage with hero image and call to action", "home"],
      ["Home page with slider", "home"],
      ["Homepage: hero, services, testimonials", "home"],
      ["Homepage - hero and offer", "home"],
      ["Homepage (slider and news)", "home"],
      ["Our homepage with a short film", "home"],
      ["Homepage slider", "home"],
      ["Strona główna ze sliderem", "home"],
      ["Strona główna: baner, usługi, opinie", "home"],
      ["Strona startowa z dużym zdjęciem", "home"],
      ["Startseite mit Slider", "home"],
      ["Home with slider", "home"],
      // The bare word is also what an estate agent and a care home offer; and other pages, or a page for somebody else.
      ["Home with garden", undefined],
      ["Home: care for the elderly", undefined],
      ["Home (for sale)", undefined],
      ["Home page for dealers", undefined],
      ["Homepage, about us, contact", undefined],
      ["Homepage design for small companies", undefined],
      // Names in the two languages of a site.
      ["O nas / About us", "about"],
      ["Cennik | Prices", "prices"],
      ["Zespół (Team)", "team"],
      ["About us / Services", undefined],
      ["Team / Building", undefined],
    ];
    expect(named.map(([wording]) => [wording, topicNamed(wording)])).toEqual(named);
  });

  it("each name that the engine gives a page is recognised, so a client can write back what the plan offers", () => {
    for (const id of TOPIC_IDS) {
      if (!("terms" in TOPICS[id])) continue;
      for (const name of Object.values(TOPICS[id].names)) expect([name, topicNamed(name)]).toEqual([name, id]);
    }
  });

  it("the start page is not planned twice when the brief names it, and 'Contact' is the contact page", () => {
    const plan = planned(brief(["Home page", "Contact", "We want a calculator", "English only"]));
    expect(ids(plan)).toEqual(["home", "calculator", "contact", "privacy"]);
    expect(page(plan, "home").sources).toEqual([{ from: "site" }, { from: "feature", feature: 0 }, { from: "feature", feature: 3 }]);
    expect(page(plan, "home").blocks.map(({ id }) => id)).toEqual(["introduction"]);
    expect(page(plan, "calculator").versions).toEqual([{ locale: "en", path: "calculator", title: "Calculator" }]);
  });

  it("a wish for the start page and what is on it is a source of that page, and no second page in the menu", () => {
    for (const wish of ["Homepage with hero image and call to action", "Homepage: hero, services, testimonials", "Strona główna ze sliderem", "Slider on the homepage"]) {
      const plan = planned(brief([wish, "Services"]));
      expect([wish, ids(plan)]).toEqual([wish, ["home", "services"]]);
      expect(page(plan, "home").sources).toEqual([{ from: "site" }, { from: "feature", feature: 0 }]);
    }
    const landing = planned(brief(["Homepage with hero image", "About us"], { type: "landing-page" }));
    expect(page(landing, "home").blocks.map(({ id }) => id)).toEqual(["introduction", "about"]);
    // A known subject keeps its place on the start page, and what only begins like it keeps its page.
    expect(page(planned(brief(["Reviews on the home page", "Services"])), "home").blocks.map(({ id }) => id)).toEqual(["introduction", "reviews"]);
    expect(ids(planned(brief(["Home with garden", "Home: care for the elderly"])))).toEqual(["home", "home-with-garden", "home-care-for-the-elderly"]);
  });

  /** The blocks of the start page without its introduction, the other pages, and the forms. */
  const start = (features: string[], project?: Partial<ProjectBrief["project"]>): [blocks: string[], pages: string[], forms: string[]] => {
    const plan = planned(brief(features, project));
    expect([features, problems(plan)]).toEqual([features, ""]);
    return [page(plan, "home").blocks.slice(1).map(({ id }) => id), ids(plan).filter((id) => id !== "home" && id !== "privacy"), plan.site.forms.map(({ id }) => id)];
  };
  const PL = { locales: ["pl"] };

  it("a wish for the start page gives no second one, whatever it names there", () => {
    expect(start(["Homepage with contact form", "Services", "Contact"])).toEqual([["contact-form"], ["services", "contact"], ["contact-form"]]);
    expect(start(["Strona główna z formularzem kontaktowym", "Kontakt"], PL)).toEqual([["contact-form"], ["contact"], ["contact-form"]]);
    for (const [wish, blocks, forms, project] of [
      ["Homepage: about us, services, contact", ["contact-form", "about", "services"], ["contact-form"]],
      ["Strona główna: o nas, usługi, kontakt", ["contact-form", "about", "services"], ["contact-form"], PL],
      ["Homepage with map and opening hours", ["contact", "map"], []],
      ["Strona główna z mapą i godzinami otwarcia", ["contact", "map"], [], PL],
      ["Homepage – video, services and contact", ["contact-form", "services"], ["contact-form"]],
      ["Map on the home page", ["map"], []],
      ["Opening hours on the homepage", ["contact"], []],
      ["Quote form on the homepage", ["quote-form"], ["quote-form"]],
      ["Formularz wyceny na stronie głównej", ["formularz-wyceny"], ["formularz-wyceny"], PL],
      ["Startseite mit Kontaktformular", ["contact-form"], ["contact-form"], { locales: ["de"] }],
    ] as [string, string[], string[], Partial<ProjectBrief["project"]>?][]) {
      expect([wish, start([wish], project)]).toEqual([wish, [blocks, [], forms]]);
    }
    for (const wish of ["Homepage without slider", "Homepage, no slider", "Strona główna bez slidera", "Nasza strona główna", "New homepage", "Modern homepage", "Nowoczesna strona główna"]) {
      expect([wish, start([wish, "Services"])]).toEqual([wish, [[], ["services"], []]]);
    }
    // The start page and others: each has its place.
    for (const wish of ["Homepage & contact", "Homepage, contact"]) expect([wish, start([wish])]).toEqual([wish, [[], ["contact"], ["contact-form"]]]);
    expect(start(["Homepage, about us, contact"])).toEqual([[], ["about", "contact"], ["contact-form"]]);
    expect(start(["Home, about us, services and contact pages"])).toEqual([[], ["about", "services", "contact"], ["contact-form"]]);
    // A function with pages of its own keeps them.
    expect(start(["Homepage with booking"])).toEqual([[], ["booking"], []]);
    expect(start(["Homepage builder"])).toEqual([[], ["homepage-builder"], []]);
  });

  it("what a wish for the start page lists stands there, and what is not known is asked about", () => {
    const LANDING = { type: "landing-page" } as const;
    for (const [wish, blocks, unknown, project] of [
      ["Homepage: hero, services, testimonials", ["services", "reviews"], "hero", LANDING],
      ["Homepage: hero, services, testimonials", ["services", "reviews"], "hero"],
      ["Strona główna: baner, usługi, opinie", ["services", "reviews"], "baner", { ...LANDING, ...PL }],
      ["Homepage with about us, offer and prices", ["about", "offer", "prices"], undefined],
      ["Homepage with a loan calculator", ["loan-calculator"], undefined],
      ["Christmas offer on the front page", [], "Christmas offer"],
      ["Logos of clients on the homepage", [], "Logos of clients"],
    ] as [string, string[], string | undefined, Partial<ProjectBrief["project"]>?][]) {
      expect([wish, start([wish], project)]).toEqual([wish, [blocks, [], []]]);
      const asked = planned(brief([wish], project)).gaps.find(({ id }) => id === "start-page-parts");
      expect([wish, asked?.question.match(/"([^"]*)"/)?.[1], asked?.severity]).toEqual([wish, unknown, unknown === undefined ? undefined : "optional"]);
    }
    // A page of the same name keeps its own block.
    expect(start(["Homepage: hero, services, testimonials", "Services"])).toEqual([["services", "reviews"], ["services"], []]);
  });

  /** Things that a start page may list: as they are called alone, in Polish also behind "z", and what the plan has for them. */
  type Thing = { alone: string; behindZ?: string; topic?: string; capability?: string };
  const THINGS: Record<"en" | "pl", Thing[]> = {
    en: [
      ...[["about us", "about"], ["prices", "prices"], ["reviews", "reviews"], ["services", "services"], ["opening hours", "contact"], ["our team", "team"]].map(([alone = "", topic]) => ({ alone, topic })),
      ...[["latest news", "blog"], ["online booking", "booking"], ["gallery", "gallery"], ["map", "maps"], ["contact form", "contact-form"], ["newsletter", "newsletter"], ["live chat", "live-chat"]].map(([alone = "", capability]) => ({ alone, capability })),
      ...["calculator", "loan calculator", "product configurator", "logos of clients", "welcome text", "Christmas wishes"].map((alone) => ({ alone })),
    ],
    pl: [
      ...[["o nas", "o nas", "about"], ["cennik", "cennikiem", "prices"], ["opinie", "opiniami", "reviews"], ["usługi", "usługami", "services"], ["godziny otwarcia", "godzinami otwarcia", "contact"]].map(([alone = "", behindZ, topic]) => ({ alone, behindZ, topic })),
      ...[["aktualności", "aktualnościami", "blog"], ["rezerwacja online", "rezerwacją online", "booking"], ["galeria zdjęć", "galerią zdjęć", "gallery"], ["mapa", "mapą", "maps"], ["formularz kontaktowy", "formularzem kontaktowym", "contact-form"], ["czat", "czatem", "live-chat"]].map(([alone = "", behindZ, capability]) => ({ alone, behindZ, capability })),
      ...[["kalkulator", "kalkulatorem"], ["konfigurator produktów", "konfiguratorem produktów"], ["logotypy klientów", "logotypami klientów"], ["tekst powitalny", "tekstem powitalnym"]].map(([alone = "", behindZ]) => ({ alone, behindZ })),
    ],
  };
  /** The things for which the plan has neither a block nor a page nor a question with the client's words. */
  const lost = (wish: string, things: Thing[], said: (thing: Thing) => string, project: Partial<ProjectBrief["project"]>): string[] => {
    const plan = planned(brief([wish], project));
    expect([wish, problems(plan)]).toEqual([wish, ""]);
    const blocks = [...plan.site.pages.flatMap((one) => one.blocks), ...plan.site.everywhere].filter(({ sources }) => sources.some(({ from }) => from === "feature"));
    const questions = plan.gaps.filter(({ id }) => id === "start-page-parts").map(({ question }) => question.toLowerCase());
    return things
      .filter(({ topic, capability }) => !blocks.some((one) => (topic !== undefined && one.topic === topic) || (capability !== undefined && one.capability === capability)))
      .filter((thing) => {
        // A bespoke block is called by the client's words, or by the thing alone.
        const words = [said(thing), thing.alone].map((name) => name.toLowerCase().replace(/^our /, ""));
        const bespoke = blocks.filter(({ kind }) => kind === "custom");
        return !words.some((name) => questions.some((question) => question.includes(name)) || bespoke.some(({ id, titles }) => id === slugify(name) || (titles[0]?.title ?? "").toLowerCase().includes(name)));
      })
      .map(said);
  };

  it("whatever a wish for the start page joins in whatever way, each thing is a block, a page or named in a question", { timeout: 120_000 }, () => {
    const failed: string[] = [];
    const check = (wish: string, things: Thing[], said: (thing: Thing) => string, project: Partial<ProjectBrief["project"]>): void => {
      const missing = lost(wish, things, said, project);
      if (missing.length > 0) failed.push(`${wish}: ${missing.join(", ")}`);
    };
    const alone = ({ alone: name }: Thing): string => name;
    const behindZ = ({ alone: name, behindZ: form = name }: Thing): string => form;
    const pairs = (things: Thing[]): [Thing, Thing][] => things.flatMap((a) => things.filter((b) => b !== a).map((b): [Thing, Thing] => [a, b]));
    const EN = [
      (a: string, b: string) => `Homepage with ${a} with ${b}`,
      (a: string, b: string) => `Homepage: ${a}, ${b}`,
      (a: string, b: string) => `Homepage: ${a}: ${b}`,
      (a: string, b: string) => `Homepage that shows ${a} as well as ${b}`,
      (a: string, b: string) => `${a} & ${b} on the home page`,
    ];
    // Each pair with "and", and with one of the other ways in turn.
    for (const [at, [a, b]] of pairs(THINGS.en).entries()) {
      for (const wish of [`Homepage with ${a.alone} and ${b.alone}`, EN[at % EN.length]?.(a.alone, b.alone) ?? ""]) check(wish, [a, b], alone, {});
    }
    for (const [at, [a, b]] of pairs(THINGS.pl).entries()) {
      check(`Strona główna z ${behindZ(a)} i ${behindZ(b)}`, [a, b], behindZ, PL);
      if (at % 3 === 0) check(`Strona główna z ${behindZ(a)}, ${behindZ(b)}`, [a, b], behindZ, PL);
      else if (at % 3 === 1) check(`Strona główna: ${alone(a)} oraz ${alone(b)}`, [a, b], alone, PL);
      else if (b.behindZ !== b.alone) check(`Strona główna: ${alone(a)} z ${behindZ(b)}`, [a, b], (thing) => (thing === b ? behindZ(b) : alone(a)), PL);
    }
    // Longer lists, each beginning somewhere else.
    for (const [language, things] of [["en", THINGS.en], ["pl", THINGS.pl]] as const) {
      const [lead, and] = language === "en" ? ["Homepage: ", " and "] : ["Strona główna: ", " i "];
      things.forEach((_, at) => {
        const some = [0, 3, 7, 11].map((step) => things[(at + step) % things.length] as Thing);
        for (const wish of [some.map(alone).join(and), `${some.slice(0, 3).map(alone).join(", ")}${and}${alone(some[3] as Thing)}`]) check(`${lead}${wish}`, some, alone, language === "pl" ? PL : {});
      });
    }
    expect(failed).toEqual([]);
  });

  it("a known page or function that any other word joins to a planned thing is a block, a page or named in a question", { timeout: 120_000 }, () => {
    const failed: string[] = [];
    const known = (things: Thing[]): Thing[] => things.filter(({ topic, capability }) => topic !== undefined || capability !== undefined);
    for (const [language, ways] of [
      ["en", ["under", "underneath", "linking to", "showing", "in front of", "or", "/"]],
      ["pl", ["nad", "pod", "przed", "lub"]],
    ] as const) {
      const things = known(THINGS[language]);
      const said = ({ alone, behindZ }: Thing): string => (language === "pl" ? (behindZ ?? alone) : alone);
      for (const [at, a] of things.entries()) {
        for (const [by, b] of things.entries()) {
          const way = ways[(at + by) % ways.length] ?? "";
          const wish = `${language === "pl" ? "Strona główna z" : "Homepage with"} ${said(a)}${way === "/" ? "/" : ` ${way} `}${said(b)}`;
          const missing = a === b ? [] : lost(wish, [a, b], said, language === "pl" ? PL : {});
          if (missing.length > 0) failed.push(`${wish}: ${missing.join(", ")}`);
        }
      }
    }
    expect(failed).toEqual([]);
  });

  /** The question about the start page: its severity and the words that it quotes. */
  const askedAbout = (features: string[], project?: Partial<ProjectBrief["project"]>): [severity: string | undefined, ...words: string[]] => {
    const gap = planned(brief(features, project)).gaps.find(({ id }) => id === "start-page-parts");
    return [gap?.severity, ...(gap?.question ?? "").split('"').filter((_, at) => at % 2 === 1)];
  };

  it("a function that a wish for the start page names beside a planned one is an important question, and other things are an optional one", () => {
    for (const [wish, project, ...asked] of [
      ["Homepage with calculator and latest news", {}, "important", "calculator"],
      ["Strona główna z kalkulatorem i rezerwacją online", PL, "important", "kalkulatorem"],
      ["Homepage with news on top of a calculator", {}, "important", "news on top of a calculator"],
      ["Homepage with news with logos of clients", {}, "optional", "logos of clients"],
      ["Homepage with logos of clients and partners", {}, "optional", "logos of clients and partners"],
      ["Homepage with offer (weddings, christenings), contact", {}, "optional", "weddings", "christenings"],
      ["Homepage with contact form with phone number", {}, "optional", "phone number"],
      // What a page or a function usually shows is no thing of its own.
      ["Homepage with team with photos and bios", {}, undefined],
      ["Homepage with latest news and about us", {}, undefined],
      ["Homepage with map with opening hours", {}, undefined],
      ["Homepage with news and updates", {}, undefined],
      ["Strona główna z galerią zdjęć z wesel", PL, undefined],
      ["Strona główna: kontakt z nami, opinie", PL, undefined],
      // A known page that another word joins to the planned thing, with the whole part.
      ["Homepage with news under our team", {}, "optional", "news under our team"],
      ["Homepage with news/prices", {}, "optional", "news/prices"],
      ["Homepage with news under shop", {}, "important", "news under shop"],
      ["Homepage with newsletter for members under our team", {}, "optional", "newsletter for members under our team"],
      ["Homepage with video or news", {}, "optional", "video"],
      ["Strona główna z galerią nad opiniami", PL, "optional", "galerią nad opiniami"],
      // A name that is a part of the thing, or what the thing is about, is none.
      ["Homepage with team photo gallery", {}, undefined],
      ["Homepage with photo gallery of our latest projects", {}, undefined],
      ["Homepage with news from our team", {}, undefined],
      ["Strona główna z galerią najnowszych realizacji", PL, undefined],
    ] as [string, Partial<ProjectBrief["project"]>, string | undefined, ...string[]][]) {
      expect([wish, askedAbout([wish], project)]).toEqual([wish, asked]);
    }
    expect(start(["Homepage with booking and prices"])).toEqual([["prices"], ["booking"], []]);
    // What is asked about as a whole gives the planned thing no title.
    expect(planned(brief(["Homepage with prices underneath map"])).site.pages[0]?.blocks[1]).toMatchObject({ kind: "map", titles: [{ title: null }] });
  });

  it("a shop that a wish for the start page lists beside a payment is asked about and gives no page of the payment", () => {
    for (const [wish, project, shop] of [
      ["Homepage with shop and donation button", {}, "shop"],
      ["Homepage with shop and card payments", {}, "shop"],
      ["Homepage with shop and gift vouchers", {}, "shop"],
      ["Homepage with shop, blog and donations", {}, "shop"],
      ["Strona główna ze sklepem i płatnościami online", PL, "sklepem"],
      ["Strona główna: sklep, wpłaty", PL, "sklep"],
      ["Strona główna: sklep, bony podarunkowe", PL, "sklep"],
    ] as [string, Partial<ProjectBrief["project"]>, string][]) {
      const { site } = planned(brief([wish], project));
      expect([wish, askedAbout([wish], project)]).toEqual([wish, ["important", shop]]);
      expect([wish, site.pages.filter(({ versions }) => /^(?:shop|sklep)/i.test(versions[0]?.title ?? ""))]).toEqual([wish, []]);
    }
  });

  it("a list of pages that begins with the start page gives one page for each, and where a function brings one of them a question names the rest", () => {
    for (const [wish, pages] of [
      ["Home, about, portfolio, contact", ["about", "portfolio", "contact"]],
      ["Homepage, about us, terms and conditions", ["about", "terms"]],
    ] as [string, string[]][]) {
      expect([wish, start([wish])[1]]).toEqual([wish, pages]);
      expect(askedAbout([wish])).toEqual([undefined]);
    }
    for (const [wish, project, ...rest] of [
      ["Strona główna, o nas, galeria", PL, "o nas"],
      ["Home, about, services, news, contact", {}, "about", "services"],
      ["Home, portfolio, blog, contact", {}, "portfolio"],
      ["Strona główna, menu, rezerwacja, kontakt", PL, "menu"],
      // A bare "shop" beside other words is read as the place where the client works; in a list of pages it is a page.
      ["Homepage, shop, contact", {}, "shop"],
      ["Home, about, shop, contact", {}, "about", "shop"],
      ["Home, shop, blog, contact", {}, "shop"],
      ["Home, shop, about us", {}, "shop"],
      ["Homepage and shop", {}, "shop"],
      ["Strona główna, sklep, kontakt", PL, "sklep"],
      ["Homepage. It shows prices and photo gallery", {}, "prices"],
    ] as [string, Partial<ProjectBrief["project"]>, ...string[]][]) {
      const asked = planned(brief([wish], project)).gaps.find(({ id }) => id === "feature-parts-unplanned");
      expect([wish, asked?.severity]).toEqual([wish, "important"]);
      for (const part of rest) expect(asked?.question).toContain(`"${part}"`);
    }
    const asks = (features: string[]): boolean => planned(brief(features)).gaps.some(({ id }) => id === "feature-parts-unplanned");
    expect([["Homepage, no shop, contact"], ["Home, barber shop, contact"], ["Homepage, shop, contact", "Online shop"]].map(asks)).toEqual([false, false, false]);
  });

  it("where nobody knows what a thing behind 'z' is called alone, its title stays open and the question has the client's words", () => {
    const titles = (wish: string): (string | null | undefined)[] => {
      const { site } = planned(brief([wish], PL));
      return [...site.pages.filter(({ topic, id }) => topic === null && id !== "home"), ...site.pages.filter(({ type }) => type !== "legal").flatMap(({ blocks }) => blocks)].flatMap((one) => ("versions" in one ? one.versions : one.titles).map(({ title }) => title));
    };
    // The page and its payment, and the answer of the provider.
    for (const thing of ["wpłatami online", "przyciskiem wpłaty"]) expect([thing, titles(`Strona główna z ${thing}`)]).toEqual([thing, [null, null, null, "Wynik płatności"]]);
    expect(titles("Strona główna ze zbiórką pieniędzy")).toEqual([null, null, null, "Wynik płatności"]);
    expect(titles("Bez formularza, tylko z przyciskiem wpłaty")).toEqual([null, null, null, "Wynik płatności"]);
    expect(titles("Strona główna z kalkulatorem kredytowym")).toEqual([null, null]);
    expect(titles("Strona główna z prostym formularzem kontaktowym")).toEqual([null, null]);
    // What is sure keeps its name, and a wish as a whole is none.
    expect(titles("Strona główna z kalkulatorem dla firm")).toEqual([null, "Kalkulator dla firm"]);
    expect(titles("Strona główna z danymi kontaktowymi")).toEqual([null, "Formularz kontaktowy"]);
    expect(titles("Strona główna z rezerwacją i cennikiem")).toEqual([null, "Cennik", "Rezerwacja"]);
    expect(askedAbout(["Strona główna z dużym filmem"], PL)).toEqual(["optional", "dużym filmem"]);
  });

  it("two things of one function are called apart also where one of them stands on the start page", () => {
    const called = (features: string[]): (string | null | undefined)[] =>
      planned(brief(features)).site.pages.flatMap(({ blocks }) => blocks.filter(({ capability }) => capability !== null).map(({ titles }) => titles[0]?.title));
    expect(called(["Homepage with wedding gallery", "Interior gallery"])).toEqual(["Wedding gallery", "Interior gallery"]);
    expect(called(["Homepage with price list download", "Forms to download"])).toEqual(["Price list download", "Forms to download"]);
    expect(called(["Homepage with contact form", "Contact form for dealers"])).toEqual(["Contact form", "Contact form for dealers"]);
    expect(called(["Homepage with gallery", "Gallery"])).toEqual(["Gallery", "Gallery"]);
  });

  it("a wish of how the shop should be refuses no shop and is asked about", () => {
    for (const wish of ["a complicated shop", "a big shop", "a slow shop", "shop errors", "a shop without photos", "a shop that is hard to use", "a shop like our competitors", "the shop to be slow"].map((thing) => `We don't want ${thing}`)) {
      const plan = planned(brief([wish]));
      expect([wish, plan.features[0]?.custom, plan.features[0]?.excluded]).toEqual([wish, true, undefined]);
      expect(plan.gaps.find(({ id }) => id === "custom-features")).toMatchObject({ severity: "important", question: expect.stringContaining(`"${wish}"`) as string });
    }
    for (const wish of ["We don't want a shop", "We don't want an online shop yet", "We don't want a mobile app", "We do not need a calculator"]) expect([wish, planned(brief([wish])).features[0]?.excluded]).toEqual([wish, true]);
  });

  it("a sentence of how a thing should not be gives no second one and no title", () => {
    for (const [features, id, forms, project] of [
      [["Contact form", "We don't want the contact form to be spammed"], "contact-form", ["contact-form"]],
      [["Contact form", "We don't want a complicated contact form"], "contact-form", ["contact-form"]],
      [["Formularz kontaktowy", "Nie chcemy, żeby formularz kontaktowy był długi"], "contact-form", ["contact-form"], PL],
      [["Map", "We don't want the map to load slowly"], "map", []],
    ] as [string[], string, string[], Partial<ProjectBrief["project"]>?][]) {
      const plan = planned(brief(features, project));
      expect([features, start(features, project)]).toEqual([features, [[], ["contact"], forms]]);
      expect(page(plan, "contact").blocks.map((one) => one.id)).toEqual([id]);
    }
    const plan = planned(brief(["Wedding gallery", "We don't want the gallery to be slow", "We don't want a complicated shop"]));
    expect(page(plan, "gallery").blocks).toHaveLength(1);
    expect(JSON.stringify(plan.site)).not.toContain("We don't want");
  });

  it("a sentence of what is not wanted keeps the second thing that a later clause asks for, with an open title", () => {
    for (const [features, capability, project] of [
      [["Contact form", "We don't want phone calls, we want a complaint form"], "contact-form"],
      [["Contact form", "We don't have a contact form for dealers yet"], "contact-form"],
      [["Contact form", "I don't want calls. Quote form for roofs"], "contact-form"],
      [["Contact form", "We don't want to miss enquiries, so a quote request form"], "contact-form"],
      [["Formularz kontaktowy", "Nie chcemy telefonów, chcemy formularz zgłoszenia awarii"], "contact-form", PL],
      [["Formularz kontaktowy", "Nie chcemy dzwonić do klientów, formularz wyceny dachu"], "contact-form", PL],
      [["Table booking", "We don't want people to queue: online court booking"], "booking"],
      [["Directions map", "We don't want paper maps, an online map of the trails"], "maps"],
      [["Directions map", "We don't have a map of our trails, please add one"], "maps"],
    ] as [string[], string, Partial<ProjectBrief["project"]>?][]) {
      const blocks = planned(brief(features, project)).site.pages.flatMap((one) => one.blocks).filter((one) => one.capability === capability);
      expect([features, blocks.map(({ sources, titles }) => [sources, titles[0]?.title === null]).sort()]).toEqual([
        features,
        [0, 1].map((feature) => [[{ from: "feature", feature }], feature === 1]).sort(),
      ]);
    }
  });

  it("a sentence of how a thing should not be belongs to the things of its kind that the brief wants, in any order", () => {
    const kinds = (features: string[], project?: Partial<ProjectBrief["project"]>): [string, number[]][] =>
      planned(brief(features, project)).site.pages.flatMap(({ blocks }) =>
        blocks.filter(({ capability }) => capability !== null).map(({ id, sources }): [string, number[]] => [id, sources.flatMap((source) => (source.from === "feature" ? [source.feature] : [])).sort()]),
      );
    const slow = "We don't want the map to load slowly";
    for (const features of [["Map of the trails", slow], [slow, "Map of the trails"]]) expect(kinds(features)).toEqual([["map-of-the-trails", [0, 1]]]);
    expect(kinds(["Mapa szlaków", "Nie chcemy, żeby mapa wolno się ładowała"], PL)).toEqual([["mapa-szlakow", [0, 1]]]);
    expect(kinds(["Quote form for roofs", "We don't want the quote form to be long"])).toEqual([["quote-form-for-roofs", [0, 1]]]);
    expect(kinds(["Homepage with interior gallery", "We don't want the gallery to be slow"])).toEqual([["gallery", [0, 1]]]);
    expect(kinds(["Table booking", "Court booking", "We don't want the booking to be slow"])).toEqual([["table-booking", [0, 2]], ["court-booking", [1, 2]]]);
    // The usual one, where there is one, and alone it is a wish for the usual one.
    expect(kinds(["Quote form for roofs", "Contact form", "We don't want the contact form to be long"])).toEqual([["quote-form-for-roofs", [0]], ["contact-form", [1, 2]]]);
    expect(kinds([slow])).toEqual([["map", [0]]]);
  });

  it("titles are the client's words in the language of the brief only, and known names in Polish, English and German", () => {
    const plan = planned(brief(["Doctor profiles and services list", "Pricing"], { locales: ["pl", "en-GB", "uk"] }));
    expect(page(plan, "doctor-profiles-and-services-list").versions.map(({ title }) => title)).toEqual([null, "Doctor profiles and services list", null]);
    expect(page(plan, "prices").versions).toEqual([
      { locale: "pl", path: "cennik", title: "Cennik" },
      // The client's own name for it: beside a third language, too, "Pricing" is an English word (P5).
      { locale: "en-GB", path: "prices", title: "Pricing" },
      { locale: "uk", path: "prices", title: null },
    ]);
    const long = planned(brief([`Price comparison of ${"many ".repeat(12)}products`]));
    expect(long.site.pages[1]?.versions[0]?.title).toBeNull();
  });

  it("reads the language of each wish by its own words, and leaves open what is not sure", () => {
    expect(wordingLanguages(["Doctor profiles and services list", "Calculator"], ["pl", "en"])).toEqual(["en", "en"]);
    expect(wordingLanguages(["Pakiety i ceny", "Galeria"], ["en", "pl"])).toEqual(["pl", "pl"]);
    expect(wordingLanguages(["Kalkulator odszkodowań"], ["pl", "en"])).toEqual(["pl"]);
    // Nothing shows the language: that of a site in one language, and else none.
    expect(wordingLanguages(["Galeria"], ["pl"])).toEqual(["pl"]);
    expect(wordingLanguages(["Galeria"], ["pl", "en"])).toEqual([undefined]);
    // Each language of the site has its evidence (P5); before, only Polish and English had, and these had no title.
    for (const [wishes, locales, languages] of [
      [["Rechner für Baukosten online", "Karte der Baustellen"], ["de", "en"], ["de", "de"]],
      [["Neuigkeiten", "Stellenangebote", "Online-Buchung", "Website"], ["en", "de"], ["de", "de", "de", "de"]],
      [["Calculadora online de presupuestos"], ["es", "en"], ["es"]],
      [["Kalkulačka na hypotéky", "Ceník", "Okolí", "Mapa na web"], ["cs", "pl"], ["cs", "cs", "cs", "cs"]],
      [["Contact of afspraak", "Priser for bedrifter"], ["nl", "nb", "en"], ["nl", "nb"]],
      [["قائمة الطعام", "من نحن"], ["ar", "en"], ["ar", "ar"]],
      [["Послуги та ціни", "Калькулятор"], ["uk", "ru"], ["uk", "uk"]],
      // None of the site's languages, or words that both of them have.
      [["Rechner für Baukosten", "Stellenangebote"], ["en"], [undefined, undefined]],
      [["Kontakt", "Galeria"], ["pl", "de"], [undefined, undefined]],
      [["Café"], ["de", "en"], [undefined]],
      [["Галерея"], ["uk", "ru"], [undefined]],
    ] as [string[], string[], (string | undefined)[]][]) {
      expect([wishes, wordingLanguages(wishes, locales)]).toEqual([wishes, languages]);
    }
    // "of" is Dutch, and no word of German; a word that every object has is an ordinary word.
    expect(wordingLanguages(["Price of a trip"], ["en", "de"])).toEqual(["en"]);
    expect(wordingLanguages(["Constructor", "toString"], ["en", "de"])).toEqual([undefined, undefined]);
    // An English list beside German: enough words in the others show it.
    expect(wordingLanguages(["Price calculator", "Trips with our guides and boats"], ["en", "de"])).toEqual(["en", "en"]);
  });

  it("a wish that the brief repeats in other words has one title, whatever stands first", () => {
    const wishes = ["We want a photo-wall", "Photo wall"];
    for (const features of [wishes, [...wishes].reverse()]) expect(page(planned(brief(features)), "photo-wall").versions[0]?.title).toBe("Photo wall");
  });

  it("a wish in another language than the purpose is no title of the purpose's language", () => {
    const plan = planned(brief(["Kalkulator odszkodowań"], { locales: ["pl", "en"], purpose: "Website of the law firm with offices for our clients" }));
    expect(page(plan, "kalkulator-odszkodowan").versions.map(({ title }) => title)).toEqual(["Kalkulator odszkodowań", null]);
  });

  it("the client's own name of a known subject is its title, and the known name stands in the other languages", () => {
    const titles = (features: string[], id: string, locales = ["en"]): (string | null)[] => page(planned(brief(features, { locales })), id).versions.map(({ title }) => title);
    expect(titles(["Projects"], "portfolio")).toEqual(["Projects"]);
    expect(titles(["Projects?", "Projects"], "portfolio")).toEqual(["Projects"]);
    expect(titles(["faq"], "faq")).toEqual(["Faq"]);
    expect(titles(["O mnie i moja praca dla dzieci", "O mnie", "Realizacje"], "about-me", ["pl", "en", "de"])).toEqual(["O mnie", "About me", "Über mich"]);
    expect(titles(["Articles"], "blog")).toEqual(["Articles"]);
    // Two names, a longer wording, or a name of another language: the known name.
    expect(titles(["Pricing", "Price list"], "prices")).toEqual(["Prices"]);
    expect(titles(["Menu with wines"], "menu")).toEqual(["Menu"]);
    expect(titles(["Cennik"], "prices")).toEqual(["Prices"]);
    // "Our" belongs to the name, but not the words that call it a page.
    expect(titles(["Our projects"], "portfolio")).toEqual(["Our projects"]);
    expect(titles(["our staff"], "team")).toEqual(["Our staff"]);
    expect(titles(["Nasza kadra"], "team", ["pl"])).toEqual(["Nasza kadra"]);
    expect(titles(["Strona O nas"], "about", ["pl"])).toEqual(["O nas"]);
    expect(titles(["Zakładka Cennik"], "prices", ["pl"])).toEqual(["Cennik"]);
    expect(titles(["The team"], "team")).toEqual(["Team"]);
    expect(titles(["Projects page"], "portfolio")).toEqual(["Projects"]);
    for (const features of [["Projects", "Our projects"], ["Our projects", "Projects"]]) expect(titles(features, "portfolio")).toEqual(["Projects"]);
    expect(titles(["Projects", "Our work"], "portfolio")).toEqual(["Our work"]);
    // The plain name of a list is a name too, so two wishes do not agree on the longer one.
    for (const [features, id, locale, title] of [
      [["Blog", "Articles"], "blog", "en", "Blog"],
      [["News", "News and events"], "news", "en", "News"],
      [["Aktualności", "Aktualności i ogłoszenia"], "news", "pl", "Aktualności"],
    ] as const) {
      for (const order of [[...features], [...features].reverse()]) expect([order, titles(order, id, [locale])]).toEqual([order, [title]]);
    }
    expect(titles(["News and events"], "news")).toEqual(["News and events"]);
    // A name in both languages of the site.
    expect(titles(["O nas / About us"], "about", ["pl", "en"])).toEqual(["O nas", "About us"]);
    expect(titles(["Our projects / Realizacje"], "portfolio", ["pl", "en"])).toEqual(["Realizacje", "Our projects"]);
    // The delivery alone promises no returns.
    expect(titles(["Koszty dostawy", "Zwroty i reklamacje"], "delivery", ["pl"])).toEqual(["Koszty dostawy"]);
  });
});

describe("titles in lower case", () => {
  const menu = (features: string[], locale: string): (string | null | undefined)[] =>
    planned(brief(features, { locales: [locale] })).site.pages.filter(({ navigation }) => navigation === "primary").map(({ versions }) => versions[0]?.title);

  it("get a capital letter like the known names beside them", () => {
    expect(menu(["cennik", "plan zajęć", "nasi trenerzy", "wynajem sali"], "pl")).toEqual(["Cennik", "Plan zajęć", "Nasi trenerzy", "Wynajem sali"]);
    expect(menu(["calculator"], "en")).toEqual(["Calculator"]);
  });

  it("keep a name that begins with a small letter, and the mark that belongs to a question", () => {
    expect(menu(["eBike rental", "iPhone repair", "Why us?", "how it works!"], "en")).toEqual(["eBike rental", "iPhone repair", "Why us?", "How it works!"]);
    expect(menu(["Jak zacząć?"], "pl")).toEqual(["Jak zacząć?"]);
  });
});

describe("one wish, one place", () => {
  const holds = (features: string[], project: Partial<ProjectBrief["project"]> = {}): Record<string, string[]> => {
    for (const order of [features, [...features].reverse()]) expect(problems(planned(brief(order, project)))).toBe("");
    const { site } = planned(brief(features, project));
    return Object.fromEntries(site.pages.filter(({ type }) => type !== "legal" && type !== "entry").map((one) => [one.id, one.blocks.map(({ id }) => id)]));
  };

  it.each([
    ["Kontakt", "Formularz kontaktowy"],
    ["Contact page", "Contact form"],
    ["Contact us", "Contact form"],
    ["Contact", "Contact form with file upload"],
    ["Contact and directions", "Contact form"],
  ])("'%s' and '%s' are one form", (...features) => {
    const plan = planned(brief(features, { locales: ["pl", "en"] }));
    expect(plan.site.forms.map(({ id }) => id)).toEqual(["contact-form"]);
    expect(ids(plan)).toEqual(["home", "contact", "privacy"]);
  });

  it("all names of one subject are one block, with a title in each language", () => {
    const both = planned(brief(["O nas", "About us", "Usługi", "Services", "Cennik", "Prices"], { locales: ["pl", "en"] }));
    expect(["about", "services", "prices"].map((id) => page(both, id).blocks.map(({ id: one, titles }) => [one, ...titles.map(({ title }) => title)]))).toEqual([
      [["about", "O nas", "About us"]],
      [["services", "Usługi", "Services"]],
      [["prices", "Cennik", "Prices"]],
    ]);
    expect(holds(["FAQ", "Frequently asked questions"])).toMatchObject({ faq: ["faq"] });
    expect(holds(["Reviews", "Testimonials"])).toMatchObject({ reviews: ["reviews"] });
    expect(page(planned(brief(["Privacy policy", "Terms and privacy policy"])), "privacy").blocks.map(({ id }) => id)).toEqual(["privacy"]);
    // A wording that says more is a text of its own.
    expect(holds(["Menu", "Menu with wines"]).menu).toHaveLength(2);
  });

  it("contact data is one page in any words, and its question speaks of a map only where one is", () => {
    expect(holds(["Dojazd", "Godziny otwarcia", "Telefon i adres"], { locales: ["pl"] })).toEqual({ home: ["introduction"], contact: ["map", "contact"] });
    expect(holds(["Address and map"])).toMatchObject({ contact: ["contact", "map"] });
    const question = (features: string[]): string | undefined => planned(brief(features)).gaps.find(({ id }) => id === "usual-pages")?.question;
    for (const wish of ["Address", "Address and map", "Phone and address"]) expect([wish, question([wish])]).toEqual([wish, 'Does the site also need "About us"? Such a site usually has this, and the plan does not.']);
    expect(question(["Map"])).toContain("contact data beside the map");
    expect(Object.keys(holds(["Business phone", "Business address"]))).toEqual(["home", "business-phone", "business-address"]);
  });

  it("a refused contact page is not brought back by the hours, the address or the map: they stand on the start page", () => {
    expect(holds(["No contact page", "Opening hours"])).toEqual({ home: ["introduction", "contact"] });
    expect(holds(["No contact page", "Map", "Address"])).toEqual({ home: ["introduction", "map", "contact"] });
    expect(holds(["Bez kontaktu", "Mapa dojazdu"], { locales: ["pl"] })).toEqual({ home: ["introduction", "map"] });
    expect(holds(["Bez strony kontaktowej", "Godziny otwarcia", "Usługi"], { locales: ["pl"] })).toEqual({ home: ["introduction", "contact"], services: ["services"] });
    // A form for something else is no wish for contact.
    expect(holds(["No contact page", "Application form for volunteers", "Map"])).toMatchObject({ home: ["introduction", "map"] });
    // The client contradicts himself, and another question asks; and a refused form is no refused page.
    expect(holds(["No contact page", "Contact form", "Map"])).toMatchObject({ contact: ["contact-form", "map"] });
    expect(planned(brief(["No contact page", "Contact form", "Map"])).gaps.map(({ id }) => id)).toContain("capability-conflict");
    expect(holds(["No contact form", "Map"])).toMatchObject({ contact: ["map"] });
  });

  it("a contact form for somebody else is another one", () => {
    expect(planned(brief(["Contact", "Contact form for dealers"])).site.forms.map(({ id }) => id)).toEqual(["contact-form", "contact-form-for-dealers"]);
  });

  it("a wish that names contact and more is one page", () => {
    expect(holds(["Kontakt i dojazd"], { locales: ["pl"] })).toEqual({ home: ["introduction"], contact: ["contact-form", "map"] });
    expect(holds(["Kontakt z redakcją i mapa dojazdu"], { locales: ["pl"] })).toMatchObject({ "kontakt-z-redakcja-i-mapa-dojazdu": ["kontakt-z-redakcja-i-mapa-dojazdu", "map"] });
  });

  it("a payment stands where its own thing is paid for, also beside a shop", () => {
    expect(holds(["Online shop with gifts", "Donations by card"])).toMatchObject({ donations: ["donations"], checkout: ["checkout", "payment"] });
    expect(holds(["Sklep internetowy z cegiełkami", "Darowizny online"], { locales: ["pl"] })).toMatchObject({ donations: ["donations"] });
    expect(holds(["Online shop with ceramics", "Workshop booking with online prepayment"])).toMatchObject({ booking: ["payment", "booking"] });
    expect(holds(["Online shop with ceramics", "Gift cards", "Card payments"])).toMatchObject({ "gift-cards": ["gift-cards"], checkout: ["checkout", "payment"] });
    expect(holds(["Online shop with ceramics, donations"])).toMatchObject({ donations: ["donations"], checkout: ["checkout", "payment"] });
  });

  it("what is sold keeps the client's words, and a mere way of paying gets no page beside it", () => {
    expect(Object.keys(holds(["Gift vouchers online", "Card payments"]))).toEqual(["home", "gift-vouchers-online", "payment-result"]);
    expect(Object.keys(holds(["Membership fee payment"]))).toEqual(["home", "membership-fee-payment", "payment-result"]);
    expect(holds(["Room booking", "Card and BLIK payments"])).toMatchObject({ booking: ["booking", "payment"] });
    expect(Object.keys(holds(["Online payments"]))).toEqual(["home", "payment", "payment-result"]);
  });

  it("a map of anything but the way to the client has its own name and page", () => {
    for (const way of ["Map", "Mapa dojazdu z godzinami otwarcia", "Google map with our location", "Directions", "Map of our office", "Jak dojechać"]) expect([way, isWayThere(way)]).toEqual([way, true]);
    for (const other of ["Interactive map of the trails", "Mapa terenu festiwalu", "Map of our offices", "Property search with map", "Store locator"]) expect([other, isWayThere(other)]).toEqual([other, false]);
    expect(holds(["Map of the trails", "Map of the district"])).toEqual({ home: ["introduction"], "map-of-the-trails": ["map-of-the-trails"], "map-of-the-district": ["map-of-the-district"] });
  });

  it("two wishes of one kind keep their names, and one that says nothing more joins the other", () => {
    expect(holds(["Room booking", "Table booking in the restaurant"])).toMatchObject({ booking: ["room-booking", "table-booking-in-the-restaurant"] });
    expect(holds(["Online booking", "Table booking"])).toMatchObject({ booking: ["booking"] });
    expect(holds(["Newsletter for parents", "Newsletter for teachers"]).home).toEqual(["introduction", "newsletter-for-parents", "newsletter-for-teachers"]);
    expect(holds(["Newsletter", "Newsletter sign-up"]).home).toEqual(["introduction", "newsletter"]);
    expect(holds(["Site search", "Property search by price and rooms"])).toMatchObject({ search: ["site-search", "property-search-by-price-and-rooms"] });
    expect(holds(["Gallery", "Photo gallery"])).toMatchObject({ gallery: ["gallery"] });
    expect(holds(["Wedding gallery", "Portrait gallery"])).toMatchObject({ gallery: ["wedding-gallery", "portrait-gallery"] });
    expect([saysOnly("payments", "Szybkie płatności online BLIK i kartą"), saysOnly("payments", "Rating by card")]).toEqual([true, false]);
  });

  it("a wish about the whole site is no page", () => {
    const wishes = [
      ...["Responsive design", "Fast loading", "SEO friendly", "Dark mode", "WCAG 2.2 AA", "Mobile friendly", "Cookie banner", "Social media links", "Responsive design and fast loading", "Only guests with the password can see the site"],
      ...["Szybkie ładowanie", "Baner cookies", "Strona responsywna", "Tryb ciemny", "Cała strona chroniona hasłem", "Linki do mediów społecznościowych"],
    ];
    for (const wish of wishes) expect([wish, isAboutWholeSite(wish)]).toEqual([wish, true]);
    for (const other of ["SEO services", "Responsive customer service", "Galerie klientów chronione hasłem", "Password protected page for dealers", "Accessibility statement", "Fast delivery", "Cookies"]) expect([other, isAboutWholeSite(other)]).toEqual([other, false]);
    const plan = planned(brief(["Responsive design", "Cookie banner", "Services"]));
    expect(problems(plan)).toBe("");
    expect(ids(plan)).toEqual(["home", "services"]);
    expect(plan.site.everywhere.map(({ id }) => id)).toEqual(["responsive-design", "cookie-banner"]);
  });

  it("each legal text of a list has its page in the footer", () => {
    expect(legalTopics("Regulamin i polityka prywatności")).toEqual(["terms", "privacy"]);
    expect(legalTopics("Terms and conditions, privacy policy and cookies")).toEqual(["terms", "privacy", "cookie-policy"]);
    for (const other of ["Terms and conditions", "Regulamin i cennik", "Cookies", "Privacy policy consulting"]) expect([other, legalTopics(other)]).toEqual([other, []]);
    const plan = planned(brief(["Terms and privacy policy", "Contact form"]));
    expect(problems(plan)).toBe("");
    expect(plan.site.pages.map(({ id, type, navigation }) => `${id} ${type} ${navigation}`)).toEqual(["home home none", "contact content primary", "terms legal footer", "privacy legal footer"]);
  });

  it("a refused page is not planned, built or offered (195)", () => {
    const features = ["No about us page", "No FAQ", "Without a pricing page", "Bez cennika", "Bez strony o nas", "No timetable", "Services"];
    const plan = planned(brief(features));
    expect(problems(plan)).toBe("");
    expect(verifyPlan(plan).ok).toBe(true);
    expect(ids(plan)).toEqual(["home", "services"]);
    const text = renderPlanMarkdown(plan);
    for (const refused of features.slice(0, -1)) {
      expect(text).toContain(`| ${refused} | — | excluded (negated in the brief) |`);
      expect(plan.workflows.flatMap(({ notes }) => notes).join()).not.toContain(refused);
    }
    expect(plan.gaps.find(({ id }) => id === "usual-pages")?.question).toMatch(/^Does the site also need "Contact"\?/);
    expect(refusedTopics("No FAQ or careers page")).toEqual(["faq", "careers"]);
    for (const wanted of ["Services without hidden fees", "No-obligation price list", "Nie tylko oferta", "About us", "Offer, no FAQ"]) expect([wanted, onlyRefuses(wanted)]).toEqual([wanted, false]);
    page(plan, "home").sources.push({ from: "feature", feature: 1 });
    expect(problems(plan)).toMatch(/features\.1 is refused/);
  });

  it("a refusal also counts with where, for how long, or behind its thing", () => {
    for (const wish of ["No prices on the site", "Brak cennika na stronie", "No testimonials (yet)", "Bez opinii na razie", "There is no FAQ", "Nie ma cennika", "FAQ not needed", "Cennik nie jest potrzebny", "No need for a price list", "Not needed: FAQ", "Niepotrzebne: blog", "No online sales"]) {
      expect([wish, ids(planned(brief([wish, "Services"])))]).toEqual([wish, ["home", "services"]]);
    }
    for (const wish of ["No services in August", "No menu for children", "No returns on sale items"]) expect([wish, ids(planned(brief([wish])))[1]]).not.toEqual([wish, undefined]);
  });

  /** The plan of one wish: the pages of the menu by id and title, and the question about what stands beside the refusal. */
  const beside = (wish: string, locale = "en"): { menu: string[]; asked: boolean } => {
    const plan = planned(brief([wish], { locales: [locale] }));
    expect([wish, problems(plan), verifyPlan(plan).ok]).toEqual([wish, "", true]);
    return {
      menu: plan.site.pages.filter(({ navigation }) => navigation === "primary").map(({ id, versions }) => `${id}: ${versions[0]?.title ?? ""}`),
      asked: plan.gaps.some(({ id, question }) => id === "refused-features" && question.includes(wish)),
    };
  };

  it("a refusal of one page, a list of refusals and a shop that is not there yet refuse only that, and are no title", () => {
    const LANDING = { type: "landing-page" } as const;
    for (const [wish, project] of [
      ...[["Bez filmu na stronie głównej", LANDING], ["Bez slidera na stronie głównej", LANDING], ["No video on the front page", LANDING]],
      ...[["No form on the contact page"], ["No prices on the services page"]],
      ...[["Not needed: shop, blog"], ["Niepotrzebne: sklep, blog"], ["Not needed: blog, gallery, newsletter"], ["We don't sell online yet"]],
    ] as [string, Partial<ProjectBrief["project"]>?][]) {
      const plan = planned(brief([wish, "Services"], project));
      expect([wish, problems(plan), ids(plan).filter((id) => id !== "services"), plan.site.everywhere, plan.site.forms]).toEqual([wish, "", ["home"], [], []]);
      expect(page(plan, "home").blocks.map(({ id }) => id).filter((id) => id !== "services")).toEqual(["introduction"]);
    }
    for (const wish of ["We don't sell online; orders by phone", "We don't sell online yet, but you can order by e-mail", "No need for a shop, we sell at markets", "Instead of a shop, a catalogue"]) {
      expect([wish, beside(wish)]).toEqual([wish, { menu: [], asked: true }]);
    }
    // What one page goes without, another one may have.
    expect(holds(["No prices on the services page", "Prices", "Services"])).toMatchObject({ prices: ["prices"], services: ["services"] });
    expect(planned(brief(["No form on the contact page", "Contact"])).gaps.map(({ id }) => id)).toContain("capability-conflict");
  });

  it("a refused bespoke function with another way of doing it is no page, and is asked about", () => {
    for (const [wish, locale] of [
      ...[["No app, only by phone"], ["No app, just call us"], ["No delivery, only in the restaurant"], ["No delivery, in-store only"], ["No forum, only e-mail"], ["No quiz, just text"], ["No calculator, we quote by hand"]],
      ...[["Bez dowozu, tylko na miejscu", "pl"], ["Bez dostawy, tylko w lokalu", "pl"], ["Bez aplikacji, wystarczy strona", "pl"], ["Bez forum, tylko e-mail", "pl"], ["Bez kalkulatora, wyceniamy ręcznie", "pl"]],
    ] as [string, string?][]) {
      expect([wish, beside(wish, locale)]).toEqual([wish, { menu: [], asked: true }]);
      expect([wish, planned(brief([wish])).features[0]]).toEqual([wish, { source: wish, capabilities: [], standardPage: false, custom: false, excluded: true }]);
    }
    for (const [wish, menu, locale] of [
      ["No calculator, but a price list", "prices: Price list"],
      ["No app, only a blog", "blog: Blog"],
      ["No app, only a loan calculator", "loan-calculator: Loan calculator"],
      ["Bez aplikacji, tylko telefon", "contact: Kontakt", "pl"],
      // A wish of its own beside the refusal.
      ["No app; baking workshops", "baking-workshops: Baking workshops"],
    ] as [string, string, string?][]) {
      expect([wish, beside(wish, locale)]).toEqual([wish, { menu: [menu], asked: false }]);
    }
    expect(planned(brief(["No calculator, but a price list"])).features[0]).toMatchObject({ standardPage: true, custom: false });
  });

  it("a refusal with an alternative is no page, and what stands beside it is asked about", () => {
    for (const wish of [
      ...["No online payments, cash only", "No online booking - only by phone", "No shop, only a catalogue", "No shop only a catalogue", "Not a shop, a catalogue", "No price list, prices on request"],
      ...["No menu online, only PDF", "No contact page, just a phone number in the footer", "We don't want a shop, just a catalogue", "No gallery but a video", "No blog, FAQ or team page"],
      ...["No online sales, only in the shop", "We don't sell online, only in our store in Leeds"],
      ...["Bez płatności online, tylko przelew", "Bez sklepu - tylko katalog produktów", "Nie chcemy sklepu, tylko katalog"],
    ]) {
      expect([wish, beside(wish)]).toEqual([wish, { menu: [], asked: true }]);
    }
  });

  it("an alternative that names a page or a function is planned by its own name", () => {
    for (const [wish, menu, locale] of [
      ["No contact form, only phone number", "contact: Contact"],
      ["No FAQ, only a phone number", "contact: Contact"],
      ["Bez rezerwacji online, tylko telefon", "contact: Kontakt", "pl"],
      ["No about us page, but a team page", "team: Team"],
      ["Bez galerii, tylko opinie klientów", "reviews: Opinie klientów", "pl"],
      ["No shop, only offer and prices", "offer-and-prices: Offer and prices"],
      ["No online shop, but gift vouchers", "gift-vouchers: Gift vouchers"],
      ["Bez cennika, ceny na zapytanie", "ceny-na-zapytanie: Ceny na zapytanie", "pl"],
      ["Nie chcemy cennika, tylko formularz kontaktowy", "contact: Kontakt", "pl"],
      ["No careers page; send applications by e-mail", "send-applications-by-e-mail: Send applications by e-mail"],
      ["No video, only photos", "photos: Photos"],
      // The refusal behind the page, or in place of another one.
      ["Offer, no FAQ", "offer: Offer"],
      ["Team (no photos)", "team: Team"],
      ["Services without prices", "services: Services"],
      ["Catalogue instead of a shop", "catalogue: Catalogue"],
      ["Katalog zamiast sklepu", "katalog: Katalog", "pl"],
      ["Events instead of news", "events: Events"],
      ["Bez formularza kontaktowego, ale z numerem telefonu", "contact: Kontakt", "pl"],
      ["Bez opinii, ale z realizacjami", "portfolio: Realizacje", "pl"],
      ["Bez FAQ; za to cennik", "prices: Cennik", "pl"],
      ["Wystarczy numer telefonu, bez formularza", "contact: Kontakt", "pl"],
      ["A phone number is enough, no form", "contact: Contact"],
    ] as [string, string, string?][]) {
      expect([wish, beside(wish, locale)]).toEqual([wish, { menu: [menu], asked: false }]);
    }
    expect(beside("We don't want a blog, only a newsletter").menu).toEqual([]);
    const booking = planned(brief(["No need for an account to book"]));
    expect(ids(booking)).toEqual(["home", "booking", "privacy"]);
    expect(booking.gaps.map(({ id }) => id)).not.toContain("accounts-unplanned");
    // A refused part is not offered again as something that was forgotten.
    const gaps = planned(brief(["No careers page; send applications by e-mail"])).gaps.map(({ id }) => id);
    expect(gaps).not.toContain("feature-parts-unplanned");
    expect(planned(brief(["No about us page, but prices", "Contact"])).gaps.map(({ id }) => id)).not.toContain("usual-pages");
  });

  it("what only sounds like a refusal keeps the client's words", () => {
    for (const wish of ["No win no fee", "No waste cooking tips", "Not only weddings", "Not just coffee", "No-obligation price list", "No smoking policy", "Meals without meat", "Services, no hidden fees"]) {
      expect([wish, beside(wish)]).toEqual([wish, { menu: [expect.stringMatching(`: ${wish}$`)], asked: false }]);
    }
    // What no page and no function of a site is, describes the subject, in whatever way it is written.
    for (const [wish, locale] of [
      ...[["Menu (no gluten)"], ["Menu, no gluten"], ["Menu without gluten"], ["Events, no tickets needed"], ["Services, no appointment needed"], ["Renting instead of buying"], ["Delivery without contact"]],
      ...[["Menu, bez mięsa", "pl"], ["Menu (bez glutenu)", "pl"], ["Menu bez mięsa", "pl"], ["Leasing zamiast kupna", "pl"]],
    ] as [string, string?][]) {
      expect([wish, beside(wish, locale)]).toEqual([wish, { menu: [expect.stringContaining(`: ${wish}`)], asked: false }]);
      expect([wish, readWish(wish).wanted]).toEqual([wish, wish]);
    }
    for (const [wish, wanted] of [["Rooms, no booking", "Rooms"], ["Menu, no prices", "Menu"], ["Menu (bez cen)", "Menu"], ["Team without photos", "Team"]]) expect([wish, readWish(wish ?? "").wanted]).toEqual([wish, wanted]);
    expect(beside("Zbędne kilogramy", "pl").menu).toEqual(["zbedne-kilogramy: Zbędne kilogramy"]);
    expect(beside("Brak barier - oferta dla niepełnosprawnych", "pl").menu).toEqual([expect.stringMatching(/: Brak barier - oferta dla niepełnosprawnych$/)]);
    expect(readWish("We don't want an app, only for doctors").wanted).toBe("We don't want an app, only for doctors");
  });

  it("contact without a form has the contact data and no form", () => {
    for (const wish of [
      ...["Contact but no form", "Contact, no form", "Contact without a form", "Contact by phone only, no form", "Phone instead of a contact form", "Kontakt bez formularza", "Telefon zamiast formularza"],
      ...["Contact, but no form", "Contact, but without a form", "Contact page, but no form", "Contact, no forms please", "Contact, we don't want a form", "Contact, no form and no map", "Contact, form not needed", "Contact: 0123 456 789, no form"],
      ...["Kontakt, ale bez formularza", "Kontakt, lecz bez formularza", "Kontakt - ale bez formularza", "Kontakt (ale bez formularza)", "Kontakt, nie chcemy formularza", "Kontakt, bez formularza i mapy", "Kontakt bez mapy i formularza", "Kontakt: 123 456 789, bez formularza"],
    ]) {
      const plan = planned(brief([wish]));
      expect([wish, page(plan, "contact").blocks.map(({ kind }) => kind), plan.site.forms]).toEqual([wish, ["contact"], []]);
    }
    for (const wish of ["Contact page with map, no form", "Contact without a form, with a map"]) expect([wish, holds([wish])]).toMatchObject([wish, { contact: ["contact", "map"] }]);
    for (const wish of ["Contact the team, no form", "Contact in German, no form"]) expect([wish, planned(brief([wish])).site.forms]).toEqual([wish, []]);
    // One form that is refused leaves the other one.
    expect(planned(brief(["Application form, no contact form"])).site.forms.map(({ id }) => id)).toEqual(["application-form"]);
    for (const wish of ["Contact", "Contact form, no newsletter", "Contact form without file upload", "Contact, no booking form", "Contact form, no long forms", "Contact, no newsletter and contact form"]) expect([wish, planned(brief([wish])).site.forms.map(({ id }) => id)]).toEqual([wish, ["contact-form"]]);
  });

  it("what stands in place of the contact form is a wish of its own, and there is no form", () => {
    for (const [wish, held, same] of [
      ["Prices instead of a contact form", { prices: ["prices"] }, "Prices"],
      ["FAQ instead of a contact form", { faq: ["faq"] }, "FAQ"],
      ["Reviews instead of a contact form", { reviews: ["reviews"] }, "Reviews"],
      ["Cennik zamiast formularza kontaktowego", { prices: ["prices"] }, "Cennik"],
      ["FAQ zamiast formularza kontaktowego", { faq: ["faq"] }, "FAQ"],
      ["Calculator instead of a contact form", { calculator: ["calculator"] }, "Calculator"],
      ["Newsletter instead of a contact form", { home: ["introduction", "newsletter"] }, "Newsletter"],
      ["Live chat instead of a contact form", { home: ["introduction"] }, "Live chat"],
    ] as [string, Record<string, string[]>, string][]) {
      for (const features of [[wish], [wish, same]]) {
        expect([features, holds(features)]).toEqual([features, { home: ["introduction"], ...held }]);
        expect([features, planned(brief(features)).site.forms.map(({ id }) => id).filter((id) => id !== "newsletter")]).toEqual([features, []]);
      }
    }
    expect(planned(brief(["Live chat instead of a contact form"])).site.everywhere.map(({ id }) => id)).toEqual(["live-chat"]);
  });

  it("what the whole site goes without is no page", () => {
    for (const wish of ["No animations", "No stock photos", "No cookies", "No animations or pop-ups", "Bez animacji", "Bez zdjęć stockowych", "Bez reklam", "No app, only a website"]) {
      const plan = planned(brief([wish, "Services"]));
      expect([wish, ids(plan), plan.site.everywhere.length]).toEqual([wish, ["home", "services"], 1]);
    }
    // The one language of the site is no thing on its pages: the site has that language, as with "English only".
    for (const [wish, language] of [["No Polish, only English", "en"], ["Tylko po polsku, bez angielskiego", "pl"], ["Bez polskiego, tylko po angielsku", "en"], ["Only English, no Polish", "en"]]) {
      const plan = planned(brief([wish!, "Services"], { locales: undefined }));
      expect([wish, ids(plan), plan.site.everywhere, plan.profile.locales]).toEqual([wish, ["home", "services"], [], [language]]);
    }
    // A language school offers them.
    expect(ids(planned(brief(["English", "German for beginners"])))).toEqual(["home", "english", "german-for-beginners"]);
    for (const other of ["No sugar cakes", "Animations for children", "Cookies", "Bez glutenu"]) expect([other, isAboutWholeSite(other)]).toEqual([other, false]);
  });
});

describe("the order and the places", () => {
  it("menu pages in the client's order, the contact page last but never beyond the header, then controls and footer", () => {
    const eight = ["Contact form", "Services", "Pricing", "Team", "History", "Careers", "Reviews", "Partners", "Site search", "Terms"];
    const plan = planned(brief(eight));
    expect(ids(plan)).toEqual(["home", "services", "prices", "team", "history", "careers", "reviews", "contact", "partners", "search", "terms", "privacy"]);
    expect(plan.site.pages.filter(({ navigation }) => navigation === "primary").findIndex(({ id }) => id === "contact")).toBe(MAX_HEADER_ENTRIES - 1);
    expect(renderPlanMarkdown(plan)).toContain("The header has room for 7 entries, so these stand in the footer only: Partners (`partners`).");
    expect(ids(planned(brief(["Contact form", "Services", "Blog"])))).toEqual(["home", "services", "blog", "blog-entry", "contact", "privacy"]);
  });

  it("a site of one page has blocks, and pages only where an address is needed", () => {
    const plan = planned(brief(["About us", "Pricing", "Photo gallery", "Contact form", "Blog", "Site search", "AI cost calculator", "Donations by card"], { type: "landing-page" }));
    expect(problems(plan)).toBe("");
    expect(ids(plan)).toEqual(["home", "blog", "blog-entry", "search", "payment-result", "privacy"]);
    expect(plan.site.pages[0]?.blocks.map(({ id }) => id)).toEqual(["introduction", "about", "prices", "gallery", "contact-form", "ai-cost-calculator", "donations"]);
  });

  it("an access of 'public' everywhere but on the account page and what the brief closes", () => {
    const closed = ALL.flatMap(([id, of]) => buildPlan(of).site.pages.filter(({ access }) => access !== "public").map((page) => `${id.replace(/\.\w+$/, "")} ${page.id} ${page.access}`));
    expect(closed).toEqual([
      "en-outdoor-shop account accounts",
      "member-portal account accounts",
      "en-community-forum account accounts",
      ...["home", "plan-of-the-day", "rsvp-form-with-meal-choice", "travel-and-accommodation-tips", "gift-list"].map((page) => `en-wedding-guests ${page} guests`),
      "pl-fotograf-slubny galerie-klientow-chronione-haslem guests",
      "pl-kursy-online account accounts",
    ]);
  });
});

describe("what the brief leaves open", () => {
  const usual = (plan: ProjectPlan) => plan.gaps.find(({ id }) => id === "usual-pages");

  it("usual pages are offered and never added", () => {
    const plan = planned(brief(["Services"]));
    expect(ids(plan)).toEqual(["home", "services"]);
    expect(usual(plan)).toMatchObject({ severity: "optional" });
    expect(usual(plan)?.question).toBe('Does the site also need "About us" and "Contact"? Such a site usually has these, and the plan does not.');
    expect(usual(plan)?.assumption).toContain('"About us" and "Contact" are not planned');
  });

  it("the offer is important when nothing but the start page is planned, and leaves out what is there or refused", () => {
    expect(usual(planned(brief(["Newsletter"])))).toMatchObject({ severity: "important" });
    expect(usual(planned(brief(["Team", "Contact details"])))).toBeUndefined();
    // A map alone tells nobody how to reach the client.
    expect(usual(planned(brief(["Team", "Map"])))?.question).toBe('Does the site also need contact data beside the map on "Contact"? Such a site usually has this, and the plan does not.');
    expect(usual(planned(brief(["Online shop", "No contact page"], { type: "e-commerce" })))?.question).toBe(
      'Does the site also need "About us", "Delivery" and "Returns"? Such a site usually has these, and the plan does not.',
    );
    expect(usual(planned(brief(["Newsletter"], { type: "landing-page" })))).toBeUndefined();
    // Named in other words, and a refused form, which is no refusal of the page.
    for (const features of [["O przychodni", "Strona kontaktowa"], ["About the hosts", "Contact for bookings"], ["O mnie", "Kontakt"]]) expect(usual(planned(brief(features)))).toBeUndefined();
    expect(usual(planned(brief(["Services", "No contact form"])))?.question).toContain('"About us" and "Contact"');
    expect(usual(planned(brief(["Contact lenses", "O nas"])))?.question).toContain('"Contact"');
  });

  it("a site that is too large blocks the plan and asks what is left out (193)", () => {
    const languages = ["en", "de", "fr", "es", "it", "pt", "nl", "sv", "da", "fi", "cs", "sk", "hu", "ro", "bg", "el", "uk", "lt", "lv", "et"];
    const tools = (count: number): string[] => Array.from({ length: count }, (_, index) => `AI tool number ${index}`);
    const largest = planned(brief(tools(24), { locales: languages }));
    expect(pageVersions(largest.site)).toBe(MAX_PAGE_VERSIONS);
    expect(largest.readiness).toBe("ready-with-assumptions");
    const plan = planned(brief(tools(25), { locales: languages }));
    expect(plan.readiness).toBe("blocked");
    expect(plan.blockingQuestions).toEqual([expect.stringContaining(`26 pages in 20 languages, which is 520 page versions; NEXORA builds and checks at most ${MAX_PAGE_VERSIONS}`)]);
    expect(problems(plan)).toBe("");
    Object.assign(plan, { gaps: plan.gaps.filter(({ id }) => id !== "site-size"), blockingQuestions: [], readiness: "ready-with-assumptions" });
    expect(problems(plan)).toMatch(/520 page versions/);
  });

  it("the largest brief is planned and read", () => {
    const largest = brief(
      Array.from({ length: 200 }, (_, index) => `AI tool number ${index} ${"word ".repeat(100)}`),
      { locales: Array.from({ length: 200 }, (_, index) => `en-x-a${index}`) },
    );
    expect(problems(planned(largest))).toBe("");
  });
});

type Defect = [what: string, plan: string, change: (plan: ProjectPlan) => void, message: RegExp];
const drop = (plan: ProjectPlan, id: string): void => {
  plan.site.pages = plan.site.pages.filter((one) => one.id !== id);
};
const move = (plan: ProjectPlan, id: string, locale: string, path: string): void => {
  Object.assign(page(plan, id).versions.find((version) => version.locale === locale) ?? {}, { path });
};
const form = { id: "x", purpose: "order" as const, fields: [{ id: "a", type: "text" as const, required: true }] };

describe("readPlan refuses a site", () => {
  it.each<Defect>([
    // Pages
    ["without a page that a feature asks for", "en-outdoor", (p) => drop(p, "booking"), /features\.3 stands on no page/],
    ["of one page without the block that a feature asks for", "landing", (p) => void (page(p, "home").blocks = page(p, "home").blocks.filter(({ id }) => id !== "about")), /features\.0 stands on no page/],
    ["without the page of an entry", "en-outdoor", (p) => drop(p, "blog-entry"), /the collection "blog" has 0 entry pages/],
    ["with an entry that has no list", "en-outdoor", (p) => void (page(p, "blog-entry").parent = "booking"), /"blog-entry" is an entry, but no collection stands above it/],
    ["without a privacy policy that it needs", "en-outdoor", (p) => drop(p, "privacy"), /needs "legal-documents", but no legal page/],
    ["without a start page", "en-outdoor", (p) => drop(p, "home"), /has 0 start pages/],
    ["with two start pages", "en-outdoor", (p) => void (page(p, "booking").type = "home"), /has 2 start pages/],
    ["with a page id twice", "en-outdoor", (p) => void (page(p, "booking").id = "search"), /page "search" occurs more than once/],
    ["with an unknown parent", "en-outdoor", (p) => void (page(p, "blog-entry").parent = "news"), /lies below "news", which is not planned/],
    ["with parents that go round", "en-outdoor", (p) => void [page(p, "booking").parent = "search", page(p, "search").parent = "booking"], /page "booking" lies below itself/],
    ["with a page below another one in the menu", "en-outdoor", (p) => void (page(p, "blog-entry").navigation = "primary"), /cannot stand in the navigation/],
    ["with a page that nobody finds", "pl-architecture", (p) => void (page(p, "about").navigation = "none"), /page "about" stands in no navigation/],
    ["with a bespoke function that nobody finds", "bespoke", (p) => void (page(p, "calculator").navigation = "none"), /page "calculator" stands in no navigation/],
    ["with a page that lacks a language", "en-outdoor", (p) => void page(p, "booking").versions.pop(), /"booking" does not have one version in each language/],
    ["with a title on the page of an entry", "en-outdoor", (p) => void Object.assign(page(p, "blog-entry").versions[0] ?? {}, { title: "Trip" }), /that of an entry comes from the content/],
    // Addresses
    ["with an address twice", "en-outdoor", (p) => move(p, "booking", "de", "kasse"), /have the same address "kasse" \(de\)/],
    ["with the address of a further language", "en-outdoor", (p) => move(p, "booking", "en", "de"), /"de" \(en\) is reserved/],
    ["with a reserved address", "en-outdoor", (p) => move(p, "booking", "de", "404"), /"404" \(de\) is reserved/],
    ["with a block that has the id of the main part of every page", "en-outdoor", (p) => void (block(p, "booking").id = "main"), /block "main" on page "booking" has an id that every page uses/],
    ["with a page at the address of the start page", "pl-bakery", (p) => move(p, "gallery", "pl", ""), /is that of the start page/],
    ["with a start page elsewhere", "pl-bakery", (p) => move(p, "home", "pl", "start"), /is not that of a start page/],
    ["with an entry at a fixed address", "en-outdoor", (p) => move(p, "blog-entry", "en", "blog/one"), /only an entry page ends in ":entry"/],
    ["with an entry outside its list", "en-outdoor", (p) => move(p, "blog-entry", "de", "news/:entry"), /does not lie below that of "blog"/],
    [
      "with the address of a further page of a list",
      "en-outdoor",
      (p) => void Object.assign(page(p, "booking"), { parent: "blog", navigation: "none", versions: ["en", "de"].map((locale) => ({ locale, path: "blog/2", title: null })) }),
      /that of a further page of the list/,
    ],
    [
      "with a page at the address of a further page of a list that is not above it",
      "en-outdoor",
      (p) => void ["en", "de"].forEach((locale) => move(p, "booking", locale, "blog/2")),
      /"blog\/2" \(de\) lies below the list "blog", which is not above it/,
    ],
    ["with a page at the address of an entry of a list that is not above it", "en-outdoor", (p) => move(p, "booking", "de", "blog/foo"), /"blog\/foo" \(de\) lies below the list "blog"/],
    // Blocks and forms
    ["with a block id twice on a page", "pl-bakery", (p) => void (block(p, "contact", 1).id = "map"), /page "contact": block "map" occurs more than once/],
    ["with a block id twice on every page", "en-outdoor", (p) => void p.site.everywhere.push(...p.site.everywhere.slice(0, 1)), /block for every page "live-chat" occurs more than once/],
    ["with the id of a block that stands everywhere", "en-outdoor", (p) => void (block(p, "booking").id = "live-chat"), /"live-chat" stands on page "booking" and on every page/],
    ["with a form that is not planned", "pl-bakery", (p) => void (p.site.forms = []), /shows the form "contact-form", which is not planned/],
    ["with a form that stands nowhere", "pl-bakery", (p) => void p.site.forms.push(form), /form "x" stands on no page/],
    ["with a form id twice", "pl-bakery", (p) => void p.site.forms.push(...p.site.forms), /form "contact-form" occurs more than once/],
    ["with a field twice", "pl-bakery", (p) => void p.site.forms[0]?.fields.push({ id: "email", type: "text", required: false }), /form "contact-form": field "email" occurs more than once/],
    ["with a form block without a form", "pl-bakery", (p) => void (block(p, "contact").form = null), /is of the kind "form" and names no form/],
    ["with a form in a block that shows none", "pl-bakery", (p) => void (block(p, "gallery").form = "contact-form"), /is of the kind "gallery" and names a form/],
    ["with an unknown need", "pl-bakery", (p) => void block(p, "contact").needs.push("crm"), /needs "crm", which is no dependency/],
    ["without a title in one language", "en-outdoor", (p) => void block(p, "booking").titles.pop(), /does not have the titles of its languages/],
    ["with a title on a block that has no heading", "en-outdoor", (p) => void (block(p, "blog-entry").titles = [{ locale: "en", title: "Trip" }, { locale: "de", title: null }]), /does not have the titles of its languages/],
    // The site against the rest of the plan
    ["without a part of a capability", "en-outdoor", (p) => drop(p, "checkout"), /"e-commerce" has no block of the kind "checkout"/],
    ["without a capability that stands on every page", "en-outdoor", (p) => void (p.site.everywhere = p.site.everywhere.filter(({ kind }) => kind !== "live-chat")), /"live-chat" has no block/],
    ["where a capability is not delivered for each of its features", "en-outdoor", (p) => void (block(p, "checkout", 1).sources = [{ from: "feature", feature: 0 }], block(p, "payment-result").sources = [{ from: "feature", feature: 0 }]), /features\.1 asks for "payments", which no block delivers for it/],
    ["with a capability that the profile does not have", "pl-bakery", (p) => void (block(p, "gallery").capability = "blog"), /has the capability "blog", which the profile does not/],
    ["with a kind that does not deliver its capability", "pl-bakery", (p) => void (block(p, "gallery").kind = "text"), /is of the kind "text", which does not deliver "gallery"/],
    ["that delivers a refused feature", "pl-architecture", (p) => void page(p, "gallery").sources.push({ from: "feature", feature: 4 }), /features\.4 is refused/],
    ["without a bespoke function", "member-portal", (p) => void (block(p, "ai-generated-training-plans").kind = "text"), /features\.1 is bespoke, but no block of the kind "custom"/],
    ["with a feature that does not exist", "pl-bakery", (p) => void page(p, "gallery").sources.push({ from: "feature", feature: 9 }), /features\.9, which does not exist/],
    ["with a capability as a source that is not planned", "pl-bakery", (p) => void page(p, "gallery").sources.push({ from: "capability", capability: "blog" }), /the capability "blog" as a source/],
    ["with a legal need that is not planned", "pl-bakery", (p) => void page(p, "privacy").sources.push({ from: "legal", dependency: "imprint" }), /the dependency "imprint" as a source/],
    ["without a choice of the language", "en-outdoor", (p) => void (p.site.everywhere = p.site.everywhere.filter(({ kind }) => kind !== "languages")), /2 language\(s\) but no choice of the language/],
  ])("%s", (_, name, change, message) => {
    const plan = example(name);
    expect(problems(plan)).toBe("");
    change(plan);
    expect(problems(plan)).toMatch(message);
  });

  it.each<[string, (plan: ProjectPlan) => object]>([
    ["an address that leaves the site", (p) => Object.assign(page(p, "gallery").versions[0] ?? {}, { path: "../secret" })],
    ["an address with a slash at its end", (p) => Object.assign(page(p, "gallery").versions[0] ?? {}, { path: "galeria/" })],
    ["an unknown kind of block", (p) => Object.assign(block(p, "gallery"), { kind: "carousel" })],
    ["a page without a block", (p) => Object.assign(page(p, "gallery"), { blocks: [] })],
    ["a page without a source", (p) => Object.assign(page(p, "gallery"), { sources: [] })],
    ["a form without a field", (p) => Object.assign(p.site.forms[0] ?? {}, { fields: [] })],
  ])("with %s, by its structure", (_, change) => {
    const plan = example("pl-bakery");
    change(plan);
    expect(problems(plan)).toMatch(/→ at site\./);
  });

  it("with parents that go round, and names no page that only lies below them", () => {
    const plan = example("en-outdoor");
    page(plan, "booking").parent = "search";
    page(plan, "search").parent = "booking";
    page(plan, "privacy").parent = "booking";
    const round = [...problems(plan).matchAll(/page "([^"]+)" lies below itself/g)].map(([, id]) => id);
    expect(round.sort()).toEqual(["booking", "search"]);
  });

  it("with a very long chain of parents, in a short time", () => {
    const plan = example("pl-bakery");
    const model = page(plan, "gallery");
    for (let at = 0; at < 20_000; at += 1) plan.site.pages.push({ ...model, id: `p${at}`, parent: `p${(at + 1) % 20_000}`, navigation: "none" });
    const start = worked();
    expect(problems(plan)).toMatch(/page "p0" lies below itself/);
    expect(worked() - start).toBeLessThan(10_000);
  });
});

it("a language in capitals gives the pages of that language, and one with an underscore is refused by the brief", () => {
  const read = (locale: string) =>
    validateBrief({ project: { name: "Studio", purpose: "Company website", locales: [locale] }, goals: { primaryOutcome: "Enquiries" }, audience: { primary: "Clients" }, features: ["Gallery"] });
  const brief = read("PL");
  if (!brief.ok) throw new Error("the brief is refused");
  const gallery = buildPlan(brief.brief).site.pages.find(({ id }) => id === "gallery");
  expect(gallery?.versions).toEqual([{ locale: "pl", path: "galeria", title: "Galeria" }]);
  expect(read("pl_PL").ok).toBe(false);
});

describe("a plan of another engine", () => {
  it("is refused with its version before a missing field (170)", () => {
    const { site: _site, ...old } = example("pl-bakery");
    expect(verifyPlan({ ...old, engineVersion: "0.2.0" })).toEqual({ ok: false, problems: [`the plan was made by engine 0.2.0, this is ${ENGINE_VERSION}: plan the brief again`] });
    // The same version without the field is an edited plan, and the message names the field.
    const same = verifyPlan(old);
    expect(same.ok ? "" : same.problems.join()).toMatch(/→ at site/);
  });

  it("is refused when it was edited so that its parts still agree", () => {
    const plan = example("en-blog");
    page(plan, "home").versions = [{ locale: "en", path: "", title: "Welcome" }];
    expect(problems(plan)).toBe("");
    const verified = verifyPlan(plan);
    expect(verified.ok ? [] : verified.problems).toEqual(["site is not what the engine makes of the brief: plan the brief again"]);
  });
});

describe("the section Pages of the report", () => {
  const section = (plan: ProjectPlan): string => renderPlanMarkdown(plan).split("\n## Pages\n")[1]?.split("\n## ")[0] ?? "";

  it("says for each page what it is, where it stands and why, and what each form asks for", () => {
    const report = section(example("pl-bakery"));
    expect(report).toContain('| Kontakt (`contact`) | content | menu | `/kontakt/` | "Formularz kontaktowy do zamówień okolicznościowych"; "Mapa dojazdu z godzinami otwarcia" |');
    expect(report).toContain("| `contact-form` | a message that the client answers | name\\*, email\\*, message\\* |");
    expect(section(planned(brief(["Services"])))).not.toContain("Forms");
  });

  it("shows few addresses of a site with many languages, and the titles and addresses that are not settled", () => {
    const report = section(planned(brief(["Price of a trip", "Services"], { locales: ["en", "de", "uk", "fr", "es", "it"] })));
    expect(report).toContain("`/services/`, `/de/leistungen/`, `/uk/services/`, `/fr/services/`, and 2 more");
    expect(report).toContain("- The client gives the title, which is not known in every language, of Home (`home`), Price of a trip (`price-of-a-trip`), Services (`services`).");
    expect(report).toContain("- The address comes from the words of the feature and changes with them: Price of a trip (`price-of-a-trip`).");
  });

  it("names the titles of blocks that are not settled, each with its page", () => {
    const report = section(planned(brief(["Guided tour booking for the groups", "School booking with a teacher"], { locales: ["en", "de"] })));
    expect(report).toContain(
      "- The client gives the title, which is not known in every language, of booking `guided-tour-booking-for-the-groups` on Booking (`booking`), booking `school-booking-with-a-teacher` on Booking (`booking`).",
    );
    // The introduction has no title on any site, and a block that is called as its page is named with it.
    expect(section(planned(brief(["Services"], { locales: ["en", "de"] })))).not.toContain("The client gives the title");
    const same = section(planned(brief(["Price of a trip"], { locales: ["en", "de"] })));
    expect(same).toContain("of Price of a trip (`price-of-a-trip`).");
  });

  it("shows on a site of one page what its sections are called, and when the header has no room for all", () => {
    const wishes = ["Loan calculator for the family", "About us", "Pricing", "Team", "Reviews", "Partners", "FAQ"];
    const landing = (features: string[]): string => section(planned(brief(features, { type: "landing-page", locales: ["en", "de"] })));
    const report = landing(wishes);
    expect(report).toContain('custom `loan-calculator-for-the-family` "Loan calculator for the family", text `about` "About us"');
    expect(report).toContain("- The client gives the title, which is not known in every language, of custom `loan-calculator-for-the-family` on Home (`home`).");
    expect(report).not.toContain("The header has room");
    expect(landing([...wishes, "Blog"])).toContain("- The header has room for 7 entries, and the site has 8 sections and pages for it: not all of them can stand there.");
    expect(section(planned(brief(["About us"])))).not.toContain('text `about` "About us"');
  });

  it("shows the client's words as words, not as Markdown", () => {
    const report = section(planned(brief(["Tool | with [a link](https://x.example) `code` <b>"])));
    expect(report).toContain("Tool \\| with \\[a link\\]\\(https\\://x.example\\) \\`code\\` &lt;b>");
    expect(report).not.toMatch(/(?<!\\)\[a link|<b>/);
  });
});

describe("the texts of the workflows", () => {
  it("name the plan's list of pages, and no sitemap that an agent has to define", () => {
    const folder = fileURLToPath(new URL("../workflows/catalog/", import.meta.url));
    const naming = readdirSync(folder).filter((file) => /sitemap/i.test(readFileSync(folder + file, "utf8")));
    // The file for search engines, which is something else.
    expect(naming).toEqual(["seo-accessibility.yaml"]);
    for (const [, of] of examples) {
      for (const workflow of buildPlan(of).workflows) if (workflow.id !== "seo-accessibility") expect(JSON.stringify(workflow)).not.toMatch(/sitemap/i);
    }
  });
});
