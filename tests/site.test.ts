/**
 * The list of pages in the plan (ADR-0009, Stage II Part III, P3): the engine reads and verifies every plan that it makes itself,
 * whatever the features say; ids and addresses do not depend on the order of the features; and readPlan refuses each planted defect.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { wordingLanguages } from "../src/analysis/locale.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { loadBriefFile } from "../src/brief/load.js";
import { buildPlan, ENGINE_VERSION, readPlan, renderPlanMarkdown } from "../src/index.js";
import { titleIds } from "../src/knowledge/identifiers.js";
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
const example = (name: string): ProjectPlan => name === "landing" ? planned(brief(["About us", "Pricing", "Contact form"], { type: "landing-page" })) : planned((ALL.find(([id]) => id.startsWith(name)) as [string, ProjectBrief])[1]);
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

  it("a wish that is called like the main part of every page, or like a folder of the routes, gets an id and an address of its own (NX-AUD-197)", () => {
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

  it("titles are the client's words in the language of the brief only, and known names in Polish, English and German", () => {
    const plan = planned(brief(["Doctor profiles and services list", "Pricing"], { locales: ["pl", "en-GB", "uk"] }));
    expect(page(plan, "doctor-profiles-and-services-list").versions.map(({ title }) => title)).toEqual([null, "Doctor profiles and services list", null]);
    expect(page(plan, "prices").versions).toEqual([
      { locale: "pl", path: "cennik", title: "Cennik" },
      { locale: "en-GB", path: "prices", title: "Prices" },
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
    // Loan words and the words that neighbours share are no evidence beside a third language.
    for (const [wishes, locales] of [
      [["Rechner für Baukosten online", "Karte der Baustellen"], ["de", "en"]],
      [["Neuigkeiten", "Stellenangebote", "Online-Buchung", "Website"], ["en", "de"]],
      [["Calculadora online de presupuestos"], ["es", "en"]],
      [["Kalkulačka na hypotéky", "Ceník", "Okolí", "Mapa na web"], ["cs", "pl"]],
      [["Contact of afspraak", "Priser for bedrifter"], ["nl", "nb", "en"]],
      [["قائمة الطعام", "من نحن"], ["ar", "en"]],
      [["Rechner für Baukosten", "Stellenangebote"], ["en"]],
    ] as [string[], string[]][]) {
      expect([wishes, wordingLanguages(wishes, locales).filter(Boolean)]).toEqual([wishes, []]);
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
    // The delivery alone promises no returns.
    expect(titles(["Koszty dostawy", "Zwroty i reklamacje"], "delivery", ["pl"])).toEqual(["Koszty dostawy"]);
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

  it("an access of 'public' everywhere, as no rule for restricted sites exists yet", () => {
    for (const [, of] of ALL) expect(new Set(buildPlan(of).site.pages.map(({ access }) => access))).toEqual(new Set(["public"]));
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

  it("with a very long chain of parents, in a short time", () => {
    const plan = example("pl-bakery");
    const model = page(plan, "gallery");
    for (let at = 0; at < 20_000; at += 1) plan.site.pages.push({ ...model, id: `p${at}`, parent: `p${(at + 1) % 20_000}`, navigation: "none" });
    const start = performance.now();
    expect(problems(plan)).toMatch(/page "p0" lies below itself/);
    expect(performance.now() - start).toBeLessThan(10_000);
  });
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
