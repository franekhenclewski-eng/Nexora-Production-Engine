/**
 * Stage II Part III, P5 (NX-AUD-045, 156, 171, 186): the language of a brief and of the site, what a translator offers, a page
 * that exists only in some of the languages, and the addresses that are no old site of a client.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizeFeatures } from "../src/analysis/features.js";
import { briefLanguage } from "../src/analysis/locale.js";
import { loadBriefFile } from "../src/brief/load.js";
import { validateBrief, type ProjectBrief } from "../src/brief/schema.js";
import { languageSigns } from "../src/knowledge/language-signs.js";
import { TOPIC_IDS, topicTitle, type TopicId } from "../src/knowledge/pages.js";
import { regionLanguages } from "../src/knowledge/regions.js";
import { buildPlan } from "../src/plan/build.js";
import { readPlan } from "../src/plan/read.js";
import type { PlannedPage, ProjectPlan, RequirementGap } from "../src/types.js";

interface Told {
  purpose?: string;
  outcome?: string;
  audience?: string;
  regions?: string[];
  locales?: string[];
  industry?: string;
  name?: string;
  client?: string;
  context?: string;
  type?: ProjectBrief["project"]["type"];
}
const brief = (features: string[], { purpose = "Company website", outcome = "More enquiries", audience = "Clients", regions, locales, industry, client, context, name = "Fabrikam", type = "marketing-site" }: Told = {}): ProjectBrief => ({
  project: { name, purpose, type, ...(locales && { locales }) },
  ...((industry ?? client ?? context) !== undefined && { business: { ...(industry !== undefined && { industry }), ...(client !== undefined && { name: client }), ...(context !== undefined && { brandContext: context }) } }),
  goals: { primaryOutcome: outcome },
  audience: { primary: audience, ...(regions && { regions }) },
  features,
});
const wordsOf = (text: string): string[] => text.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** The titles of pages that have a word which no wish has, but for the usual names that the engine gives to pages. */
const inventedTitles = (plan: ProjectPlan, features: readonly string[]): string[] => {
  const said = new Set(features.flatMap(wordsOf));
  const titles = plan.site.pages.flatMap(({ versions }) => versions.flatMap(({ locale, title }) => (title === null || TOPIC_IDS.some((id) => topicTitle(id, locale) === title) ? [] : [title])));
  return titles.filter((title) => !wordsOf(title).every((word) => said.has(word)));
};
/** Every wish list that a test of this file plans, with what is wrong with its titles: the last test looks at all of them. */
const lists: { features: string[]; invented: string[] }[] = [];
/** A plan that readPlan accepts as well: whatever the rules plan, its check of the site agrees with it. */
const planned = (features: string[], told?: Told): ProjectPlan => {
  const plan = buildPlan(brief(features, told));
  lists.push({ features, invented: inventedTitles(plan, features) });
  const read = readPlan(structuredClone(plan));
  expect(read.ok ? [] : read.problems).toEqual([]);
  return plan;
};
const gap = (plan: ProjectPlan, id: string): RequirementGap | undefined => plan.gaps.find((entry) => entry.id === id);
const page = (plan: ProjectPlan, id: string): PlannedPage => {
  const found = plan.site.pages.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no page ${id}: ${plan.site.pages.map((entry) => entry.id).join(", ")}`);
  return found;
};
const languagesOf = (plan: ProjectPlan, id: string): string[] => page(plan, id).versions.map(({ locale }) => locale);

describe("the language of a brief", () => {
  it.each<[string, string, string, string, string[]]>([
    ["en", "Website for a dental clinic", "More appointments", "Families", ["About us", "Contact form"]],
    ["pl", "Strona gabinetu dentystycznego", "Więcej wizyt", "Rodziny", ["O nas", "Formularz kontaktowy"]],
    // Typed without the marks (NX-AUD-045).
    ["pl", "Wizytowka lokalnej piekarni", "Wiecej zamowien tortow", "Rodziny z osiedla", ["Galeria wypiekow"]],
    ["pl", "Sklep z rowerami", "Sprzedaz w calej Polsce", "Mieszkancy miast", ["Dostawa i zwroty"]],
    ["de", "Website für unsere Bäckerei", "Mehr Kunden", "Familien in Köln", ["Über uns", "Speisekarte"]],
    ["de", "Online-Shop fuer Moebel", "Mehr Bestellungen", "Junge Familien", ["Zahlung mit Karte"]],
    ["uk", "Сайт стоматологічної клініки", "Більше записів на прийом", "Мешканці Львова", ["Про нас", "Послуги та ціни"]],
    ["ru", "Сайт пекарни", "Больше заказов", "Семьи с детьми", ["Услуги и цены"]],
    ["bg", "Сайт на пекарна", "Повече поръчки", "Семейства в София", ["За нас"]],
    ["ar", "موقع لمطعم في دبي", "المزيد من الحجوزات", "العائلات", ["قائمة الطعام", "من نحن"]],
    ["fa", "وب‌سایت برای کلینیک دندانپزشکی", "بیماران بیشتر", "خانواده‌ها", ["درباره ما"]],
    ["he", "אתר למאפייה", "יותר הזמנות", "משפחות", ["אודות"]],
    ["el", "Ιστοσελίδα για φούρνο", "Περισσότερες παραγγελίες", "Οικογένειες", ["Επικοινωνία"]],
    ["cs", "Web pro pekárnu", "Více objednávek", "Místní obyvatelé", ["O nás", "Ceník"]],
    ["sk", "Web pre pekáreň", "Viac objednávok", "Miestni obyvatelia", ["O nás", "Cenník"]],
    ["fr", "Site d'un restaurant à Lyon", "Plus de réservations", "Les familles du quartier", ["La carte", "À propos"]],
    ["es", "Sitio web de una clínica dental", "Más citas", "Familias de Málaga", ["Nuestros servicios"]],
    ["pt", "Site de uma clínica dentária", "Mais marcações", "Famílias de Lisboa", ["Os nossos serviços"]],
    ["it", "Sito di un ristorante a Roma", "Più prenotazioni", "Famiglie e turisti", ["Chi siamo"]],
    ["lt", "Kepyklos svetainė", "Daugiau užsakymų", "Šeimos", ["Apie mus"]],
    ["ro", "Site pentru o brutărie", "Mai multe comenzi", "Familii din Cluj", ["Despre noi"]],
    ["tr", "Fırın için web sitesi", "Daha fazla sipariş", "Aileler", ["Hakkımızda"]],
    ["ja", "パン屋のウェブサイト", "注文を増やす", "家族", ["お問い合わせ"]],
    ["zh", "面包店网站", "更多订单", "家庭", ["联系我们"]],
    ["ko", "빵집 웹사이트", "더 많은 주문", "가족", ["문의"]],
    ["hi", "बेकरी की वेबसाइट", "अधिक ऑर्डर", "परिवार", ["हमारे बारे में"]],
  ])("%s: %s", (language, purpose, outcome, audience, features) => {
    const plan = planned(features, { purpose, outcome, audience });
    expect(plan.profile.locales).toEqual([language]);
    expect(gap(plan, "locales")).toMatchObject({ severity: "optional", question: "Which language versions should the website have?" });
  });

  it("an English brief that names a Polish town, or a Polish client, is one for an English site (171)", () => {
    for (const told of [
      { purpose: "Website for a bakery in Kraków", audience: "Tourists in Łódź and Poznań" },
      { purpose: "Website for a law office", name: "Kancelaria Żółkiewski" },
      { purpose: "Website for the Café Müller in São Paulo" },
    ]) {
      expect([told, planned(["About us"], told).profile.locales]).toEqual([told, ["en"]]);
    }
    // In Polish the same town is no reason against it.
    expect(planned(["O nas"], { purpose: "Strona piekarni w Krakowie", outcome: "Więcej klientów", audience: "Turyści" }).profile.locales).toEqual(["pl"]);
  });

  it("asks what the brief leaves open, and says why", () => {
    const why = (features: string[], told: Told): RequirementGap | undefined => gap(planned(features, told), "locales");
    expect(why(["About us"], { regions: ["Poland"] })).toMatchObject({ severity: "important", question: expect.stringContaining("its audience is where people speak Polish") as string });
    expect(why(["About us"], { regions: ["United Kingdom"] })?.severity).toBe("optional");
    expect(why(["About us"], { regions: ["Europe"] })?.severity).toBe("optional");
    // The wishes are in another language than the rest.
    expect(why(["Oferta dla firm i instytucji", "O nas"], {})).toMatchObject({ severity: "important", question: expect.stringContaining("point to English and nearly as much to Polish") as string });
    expect(why(["Offer for companies", "About us"], {})?.severity).toBe("optional");
    // Croatian and Serbian share their words; Ukrainian does not bring Belarusian along.
    expect(why(["O nama"], { purpose: "Web stranica pekare", outcome: "Kupci", audience: "Obitelji" })?.question).toContain("Croatian and nearly as much to Serbian");
    expect(why(["About us", "Contact form"], { purpose: "Сайт пекарні", outcome: "Більше замовлень", audience: "Родини" })?.question).toMatch(/to Ukrainian and nearly as much to English\.$/);
    // Nothing tells the language at all.
    expect(why(["Blog"], { purpose: "Fabrikam", outcome: "SEO", audience: "B2B" })?.question).toContain("no word of the brief shows which language it is in");
    // Languages that the brief gives or states are not doubted.
    expect(why(["English only"], { regions: ["Poland"] })?.severity).toBe("optional");
  });

  it("says that functions are hardly recognized in a third language, where that changes the plan", () => {
    const german = { purpose: "Website für unsere Bäckerei", outcome: "Mehr Kunden", audience: "Familien" };
    expect(gap(planned(["Stellenangebote und Ausbildung"], german), "wishes-language")).toMatchObject({ severity: "important", question: expect.stringContaining("The wishes are in German") as string });
    // Every wish is known, or in English.
    expect(gap(planned(["Über uns", "Speisekarte"], german), "wishes-language")).toBeUndefined();
    expect(gap(planned(["Mileage calculator for our drivers"], german), "wishes-language")).toBeUndefined();
    // Two capitals are a code and no Danish or Dutch "en", and one foreign word makes no foreign list.
    expect(gap(planned(["PL-EN", "Mileage calculator"], {}), "wishes-language")).toBeUndefined();
    expect(gap(planned(["Biergarten", "Mileage calculator"], {}), "wishes-language")).toBeUndefined();
    expect(languageSigns("PL-EN")).toEqual([]);
    expect(gap(planned(["Kalkulator odszkodowań"], {}), "wishes-language")).toBeUndefined();
  });

  it("says it in every language, and names that of the brief", () => {
    for (const [language, purpose, features] of [
      ["French", "Boutique en ligne", ["Catalogue", "Panier", "Paiement"]], ["Spanish", "Tienda online de ropa", ["Carrito", "Pago", "Cuenta"]], ["Dutch", "Webwinkel voor kleding", ["Winkelwagen", "Betaling", "Afrekenen"]],
      ["German", "Website für unsere Praxis", ["Preisliste", "Online-Termin"]], ["French", "Site de notre association", ["Adhésion"]], ["Hungarian", "Étterem honlapja", ["Asztalfoglalás"]], ["Russian", "Интернет-магазин одежды", ["Корзина", "Оплата"]],
      ["Italian", "Ristorante", ["Contatti"]], ["Japanese", "パン屋のウェブサイト", ["お問い合わせ"]],
    ] as [string, string, string[]][]) {
      expect([purpose, gap(planned(features, { purpose, outcome: "SEO", audience: "B2B" }), "wishes-language")?.question]).toEqual([purpose, expect.stringContaining(`The wishes are in ${language},`)]);
    }
    // The wishes of an English brief in German; one foreign word makes no foreign list.
    expect(gap(planned(["Stellenangebote und Ausbildung", "Über unsere Bäckerei"]), "wishes-language")?.question).toContain("The wishes are in German,");
    expect(gap(planned(["Stellenangebote"]), "wishes-language")).toBeUndefined();
    expect(gap(planned(["Kalkulator odszkodowań"], { purpose: "Website für unsere Bäckerei" }), "wishes-language")).toBeUndefined();
  });

  it("a wish for a language in a third language is asked about, and codes are read behind any heading for them", () => {
    const why = (feature: string, purpose: string): [string[], string | undefined] => {
      const plan = planned([feature], { purpose, outcome: "SEO", audience: "B2B" });
      const asked = gap(plan, "locales");
      return [plan.profile.locales, asked?.severity === "important" ? asked.question : undefined];
    };
    const [german, french, spanish, ukrainian, czech] = ["Website für unsere Bäckerei", "Site d'un restaurant à Lyon", "Sitio web de una clínica dental", "Сайт стоматологічної клініки", "Web pro pekárnu"];
    for (const [feature, purpose, language] of [
      ["Website auf Deutsch und Englisch", german, "de"], ["Englische Version", german, "de"], ["Nur auf Englisch", german, "de"], ["Version anglaise", french, "fr"], ["Versión en inglés", spanish, "es"],
      ["Англійська версія", ukrainian, "uk"], ["Anglická verze", czech, "cs"],
    ] as [string, string, string][]) {
      expect([feature, ...why(feature, purpose)]).toEqual([feature, [language], expect.stringContaining(`"${feature}" may ask for English, which the site does not have`)]);
    }
    expect(why("Mehrsprachige Website", german)[1]).toContain("may ask for a site in several languages");
    for (const [feature, purpose, locales] of [
      ["Sprachen: DE, EN", german, ["de", "en"]], ["Langues : FR, EN", french, ["fr", "en"]], ["Мови: UA, EN", ukrainian, ["uk", "en"]], ["Verze: CZ, EN, DE", czech, ["cs", "en", "de"]], ["Idiomas: ES, EN", spanish, ["es", "en"]],
    ] as [string, string, string[]][]) {
      expect([feature, ...why(feature, purpose)]).toEqual([feature, locales, undefined]);
    }
    // A cuisine, a course, two departments and a delivery are no versions of the site.
    for (const feature of ["Deutsche Küche", "Englischkurse", "Abteilungen: IT, HR", "Lieferung: PL, DE"]) expect([feature, ...why(feature, german)]).toEqual([feature, ["de"], undefined]);
  });

  it("a site in several languages that names none takes those of its audience", () => {
    const locales = (features: string[], told: Told): string[] => planned(features, told).profile.locales;
    // The language of the brief stays the first: the regions are a guess.
    expect(locales(["Multilingual site"], { regions: ["Germany"] })).toEqual(["en", "de"]);
    expect(locales(["Multilingual site"], { regions: ["Poland"] })).toEqual(["en", "pl"]);
    expect(locales(["Multilingual site"], { regions: ["Germany", "United Kingdom"] })).toEqual(["en", "de"]);
    expect(locales(["Multilingual site"], { regions: ["Germany", "France"] })).toEqual(["en", "de", "fr"]);
    expect(locales(["Strona wielojęzyczna"], { purpose: "Strona hotelu", regions: ["Polska", "Niemcy"] })).toEqual(["pl", "de"]);
    // What is said of the whole site is kept as the first language.
    expect(locales(["English only", "Multilingual site"], { regions: ["Germany"] })).toEqual(["en", "de"]);
    expect(locales(["Strona wielojęzyczna"], { purpose: "Strona hotelu", regions: ["Niemcy"] })).toEqual(["pl", "de"]);
    expect(locales(["Strona wielojęzyczna"], { purpose: "Strona hotelu" })).toEqual(["pl", "en"]);
    // Named ones stand before a guess.
    expect(locales(["English and French versions"], { regions: ["Germany"] })).toEqual(["en", "fr"]);
    expect(regionLanguages(["Kraków, Poland"])).toEqual(["pl"]);
    // Several languages, or no country at all.
    for (const region of ["Switzerland", "Belgium", "Europe", "Worldwide", "Policealna"]) expect([region, regionLanguages([region])]).toEqual([region, []]);
  });

  it("a language taken from the regions is asked about, and a region that proves none gives none", () => {
    const read = (features: string[], regions: string[], told: Told = {}): [string[], RequirementGap | undefined] => {
      const plan = planned(features, { regions, ...told });
      return [plan.profile.locales, gap(plan, "locales")];
    };
    for (const features of [["Bilingual website"], ["Multilingual site"]]) {
      const [locales, asked] = read(features, ["Germany"]);
      expect(locales).toEqual(["en", "de"]);
      expect(asked).toMatchObject({ severity: "important", question: expect.stringContaining("the plan takes German from the regions of the audience") as string });
      // With the first language given, the second one is the same guess.
      expect(read(features, ["Germany"], { locales: ["en"] })[1]).toMatchObject({ severity: "important", question: expect.stringContaining("takes German from the regions") as string });
      for (const regions of [["IL", "WI"], ["AL", "GA"], ["AR"], ["ID"], ["DE"], ["US", "DE"], ["New Mexico"], ["Worldwide except Germany"], ["Outside Poland"], ["Cały świat poza Polską"], ["Germany", "France", "Italy", "Spain", "Netherlands", "Sweden"]]) {
        const [none, question] = read(features, regions);
        expect([regions, none, question?.severity]).toEqual([regions, ["en"], "important"]);
      }
    }
    // Two languages have room for one guess.
    expect(read(["Bilingual website"], ["Germany", "France"])[0]).toEqual(["en", "de"]);
    expect(read(["Strona dwujęzyczna"], ["Niemcy", "Francja"], { purpose: "Strona hotelu" })[0]).toEqual(["pl", "de"]);
    // More languages than the plan takes are named in the question.
    expect(read(["Multilingual site"], ["Germany", "France", "Italy"])[1]?.question).toContain("where people speak German, French and Italian");
    // A named language is no guess.
    expect(read(["English and German versions"], ["Germany"])[1]?.severity).toBe("optional");
  });

  it("reads each country by its names and its code", () => {
    const countries: [string, string[]][] = [
      ["pl", ["Poland", "Polska", "PL"]], ["en", ["United Kingdom", "USA", "Irlandia", "UK", "US"]], ["de", ["Germany", "Austria", "Niemcy", "Österreich", "AT"]], ["fr", ["France", "Francja", "FR"]],
      ["es", ["Spain", "Mexico", "Hiszpania", "España", "ES", "MX"]], ["pt", ["Portugal", "Brazil", "Brazylia", "PT"]], ["it", ["Italy", "Włochy", "IT"]], ["nl", ["Netherlands", "Holandia", "NL"]],
      ["cs", ["Czechia", "Czechy", "CZ"]], ["sk", ["Slovakia", "Słowacja", "SK"]], ["uk", ["Ukraine", "Ukraina", "Україна", "UA"]], ["ru", ["Russia", "Rosja", "RU"]], ["lt", ["Lithuania", "Litwa", "LT"]],
      ["lv", ["Latvia", "Łotwa", "LV"]], ["et", ["Estonia", "EE"]], ["sv", ["Sweden", "Szwecja", "SE"]], ["no", ["Norway", "Norwegia", "NO"]], ["da", ["Denmark", "Dania", "DK"]], ["fi", ["Finland", "Suomi", "FI"]],
      ["hu", ["Hungary", "Węgry", "HU"]], ["ro", ["Romania", "Rumunia", "RO"]], ["bg", ["Bulgaria", "България", "BG"]], ["el", ["Greece", "Cyprus", "Grecja", "GR"]], ["hr", ["Croatia", "Chorwacja", "HR"]],
      ["sr", ["Serbia", "Србија", "RS"]], ["sl", ["Slovenia", "Słowenia", "SI"]], ["tr", ["Turkey", "Türkiye", "TR"]], ["is", ["Iceland", "Islandia", "IS"]], ["sq", ["Albania"]], ["ar", ["Egypt", "Saudi Arabia", "UAE", "AE"]],
      ["he", ["Israel", "ישראל"]], ["fa", ["Iran", "IR"]], ["zh", ["China", "中国", "CN"]], ["ja", ["Japan", "日本", "JP"]], ["ko", ["South Korea", "한국", "KR"]], ["vi", ["Vietnam", "VN"]], ["th", ["Thailand", "TH"]], ["id", ["Indonesia"]],
    ];
    for (const [language, regions] of countries) for (const region of regions) expect([region, regionLanguages([region])]).toEqual([region, [language]]);
    // The codes that are a US state as well need a country beside them.
    for (const [code, language] of [["AL", "sq"], ["AR", "es"], ["DE", "de"], ["ID", "id"], ["IL", "he"]] as const) {
      expect([code, regionLanguages(["PL", code]).includes(language), regionLanguages([code]).includes(language), regionLanguages(["USA", code]).includes(language)]).toEqual([code, true, false, false]);
    }
    expect(regionLanguages(["UK", "DE"])).toEqual(["en", "de"]);
  });

  describe("the shortest briefs, whose words several languages share", () => {
    const short = (purpose: string, features: string[], regions?: string[], outcome = "Telefony", audience = "Domy"): string[] =>
      planned(features, { purpose, outcome, audience, ...(regions && { regions }) }).profile.locales;
    it.each(["Elektryk", "Biuro rachunkowe", "Fotograf", "Cukiernia", "Ogrodnik", "Tapicer", "Warsztat samochodowy"])("%s is Polish, with a region and without", (purpose) => {
      expect(short(purpose, ["Oferta", "Kontakt"])).toEqual(["pl"]);
      expect(short(purpose, ["Oferta", "Kontakt"], ["Polska"])).toEqual(["pl"]);
      expect(short(purpose, ["Oferta", "Kontakt", "Wersja angielska"])).toEqual(["pl", "en"]);
      expect(short(purpose, ["Oferta", "Kontakt", "Wersja angielska"], ["Polska"])).toEqual(["pl", "en"]);
    });
    it.each<[string, string, string[], string]>([
      ["fr", "Association", ["Actualités", "Adhésion"], "France"],
      ["pt", "Padaria", ["Menu"], "Portugal"],
      ["hu", "Étterem", ["Étlap"], "Hungary"],
      ["ru", "Стоматология", ["Врачи", "Цены"], "Россия"],
      ["ru", "Салон красоты", ["Цены"], "Россия"],
      ["uk", "Готель", ["Номери", "Контакти"], "Україна"],
      ["bn", "বেকারির ওয়েবসাইট", ["আমাদের সম্পর্কে"], "Bangladesh"],
    ])("%s: %s", (language, purpose, features, region) => {
      expect(short(purpose, features, undefined, "SEO", "B2B")).toEqual([language]);
      expect(short(purpose, features, [region], "SEO", "B2B")).toEqual([language]);
    });
    it("the audience decides between languages with the same words, then the names, and never the alphabet", () => {
      expect(short("Web stranica pekare", ["O nama"], ["Serbia"], "SEO", "B2B")).toEqual(["sr"]);
      expect(short("Web stranica pekare", ["O nama"], ["Croatia"], "SEO", "B2B")).toEqual(["hr"]);
      expect(briefLanguage(brief(["O nama"], { purpose: "Web stranica pekare", regions: ["Serbia"], outcome: "SEO", audience: "B2B" })).rivals).toEqual([]);
      // The one letter is in eleven languages, of which Polish is the most likely here and Catalan the first by the alphabet.
      expect(short("Ogród", ["Blog"], undefined, "SEO", "B2B")).toEqual(["pl"]);
      // Belarusian writes the letters of both words, and has none of its own here: a Ukrainian brief with a Russian word.
      expect(short("Квіти", ["Розы"], undefined, "SEO", "B2B")).toEqual(["uk"]);
    });
  });

  it("doubts the language where the evidence is thin or divided, and only there", () => {
    const why = (features: string[], told: Told): string | undefined => {
      const asked = gap(planned(features, { outcome: "SEO", audience: "B2B", ...told }), "locales");
      return asked?.severity === "important" ? asked.question : undefined;
    };
    for (const [purpose, features] of [
      ["Yoga studio", ["Schedule", "Teachers", "Online booking"]], ["Church website", ["Sermons", "Members"]], ["Kindergarten", ["Teachers", "Stories"]], ["Builders", ["Projects"]], ["Blog", ["Subscribers", "Mothers"]],
      ["NGO site", ["Donations"]], ["E-commerce", ["Catalog", "Cart", "Checkout"]], ["Brewery", ["Beers", "Tours", "Shop"]],
    ] as [string, string[]][]) {
      expect([purpose, planned(features, { purpose, outcome: "SEO", audience: "B2B" }).profile.locales, why(features, { purpose })]).toEqual([purpose, ["en"], undefined]);
    }
    expect(planned(["Rezervace stolů"], { purpose: "Restaurace v Praze", outcome: "Turisté", audience: "B2B" }).profile.locales).toEqual(["cs"]);
    expect(planned(["Galerie", "Mariés"], { purpose: "Photographe", outcome: "SEO", audience: "B2B" }).profile.locales).toEqual(["fr"]);
    // One word against it that two languages share proves neither of them.
    expect(briefLanguage(brief(["Blog"], { purpose: "Pekara", outcome: "More guests", audience: "B2B" }))).toEqual({ language: "en", rivals: [] });
    // A word that several languages share is no reason to doubt an English brief, unless it is all there is.
    for (const purpose of ["Restaurant Site", "NGO site"]) {
      expect(briefLanguage(brief(["Menu"], { purpose, outcome: "More bookings", audience: "B2B" }))).toEqual({ language: "en", rivals: [] });
      expect(why(["Menu"], { purpose })).toContain('read as English by one word alone, "site"');
    }
    expect(why(["Kontakt"], { purpose: "Bäckerei" })).toContain('read as German by one word alone, "bäckerei"');
    expect(why(["Kontakt"], { purpose: "Bäckerei", regions: ["Germany"] })).toBeUndefined();
    // Half as much for another language is where the doubt begins; the purpose counts three times.
    const rivals = (outcome: string): string[] => briefLanguage(brief(["Blog"], { purpose: "Strona piekarni", outcome, audience: "B2B" })).rivals;
    expect(rivals("Mehr Kunden")).toEqual([]);
    expect(rivals("Mehr Kunden für unsere")).toEqual(["de"]);
  });

  it("knows more languages by their name than those that briefs are mostly in", () => {
    for (const [feature, language] of [
      ["Greek version", "el"], ["Wersja chorwacka", "hr"], ["Wersja turecka strony", "tr"], ["Hebrew version", "he"], ["Wersja koreańska", "ko"], ["Vietnamese version", "vi"], ["Languages: EN, HR", "hr"],
    ] as const) {
      expect([feature, planned([feature]).profile.locales]).toEqual([feature, ["en", language]]);
    }
    // Two departments, and a cuisine.
    for (const feature of ["IT / HR", "Greek cuisine", "Kuchnia turecka"]) expect([feature, planned([feature]).profile.locales]).toEqual([feature, ["en"]]);
  });

  it("reads what is said about the technology as well", () => {
    const of = brief(["Blog"], { purpose: "Portfolio", outcome: "SEO", audience: "B2B" });
    const language = (preferredStack: string): string | undefined => briefLanguage({ ...of, constraints: { preferredStack } }).language;
    expect([language("WordPress, bo znamy go z poprzedniej strony"), language("Next.js + Sanity")]).toEqual(["pl", undefined]);
  });

  it.each([
    ["Site vitrine", "Plus de clients", "Familles", "Laravel with Vue and MySQL", "fr"],
    ["Portfolio", "Más clientes", "Familias", "Laravel with Vue and MySQL", "es"],
    ["Landing page", "Anfragen", "Familien", "Laravel with Vue and MySQL", "de"],
    ["Portfolio", "Sales", "B2B", "WordPress lub Webflow", "en"],
  ])("lets the technology outvote nothing else: %s, %s", (purpose, outcome, audience, preferredStack, language) => {
    const told = brief(["Blog"], { purpose, outcome, audience });
    expect([briefLanguage(told).language, briefLanguage({ ...told, constraints: { preferredStack } }).language]).toEqual([language, language]);
  });

  it("reads a brief again that was changed since", () => {
    const told = brief(["Blog"], { purpose: "Portfolio", outcome: "Sales", audience: "Families" });
    const before = briefLanguage(told).language;
    Object.assign(told.project, { purpose: "Strona dla piekarni" });
    Object.assign(told.audience, { primary: "Rodziny z okolicy" });
    expect([before, briefLanguage(told).language]).toEqual(["en", "pl"]);
  });

  it("takes neither the pronoun I, a brand nor a loan word for a sign", () => {
    expect(languageSigns("I").map(({ word }) => word)).toEqual([]);
    expect(languageSigns("WhatsApp WooCommerce")).toEqual([]);
    expect(languageSigns("booking catering newsletter")).toEqual([]);
    // They end as Polish words do ("budynków", "klientow").
    for (const word of ["bestow", "undertow", "kowtow", "minnow", "winnow", "shadowy", "willowy", "billowy", "pillowy", "meadowy", "marshmallowy", "yellowy", "tallowy"]) expect([word, languageSigns(word).flatMap(({ languages }) => languages)]).toEqual([word, ["en"]]);
    expect(briefLanguage(brief(["Café and catering"], { purpose: "Website for our café" }))).toEqual({ language: "en", rivals: [] });
  });
});

describe("what a translator offers (156)", () => {
  const kindOf = (feature: string, translator = false): string => {
    const [read] = normalizeFeatures([feature], { translator });
    return read === undefined ? "none" : read.capabilities.join() || (read.standardPage ? "page" : read.custom ? "custom" : "excluded");
  };
  it.each([
    "Translations from German and Polish into English", "Legal translations into English and French", "Medical translations (EN/DE)", "Sworn translations English-German", "Translation and interpreting", "Document translation", "Technical translations",
    "Tłumaczenia z angielskiego i niemieckiego", "Tłumaczenia przysięgłe niemiecki, angielski i ukraiński", "Tłumacz angielskiego, niemieckiego", "Tłumaczenia ustne po angielsku i niemiecku", "Tłumaczenia dokumentów",
  ])("%s: a page, and no language of the site", (feature) => {
    expect(kindOf(feature)).toBe("page");
    expect(planned([feature]).profile).toMatchObject({ locales: ["en"], capabilities: [] });
  });
  it.each(["Website translation", "Translations", "Translations into English and German", "Multilingual site", "Translations of the offer, terms and conditions and privacy policy", "English, German and French versions", "Wersje językowe: angielska, niemiecka"])(
    "%s: still the languages of the site",
    (feature) => {
      expect(kindOf(feature)).toBe("multilingual");
    },
  );
  it("the trade of the client decides about wishes that say no more than the languages", () => {
    for (const told of [{ industry: "translation agency" }, { purpose: "Strona biura tłumaczeń" }, { purpose: "Website of a sworn translator" }]) {
      for (const feature of ["Languages: English, German, French", "Translations", "Translations into English and German"]) {
        const plan = planned([feature], told);
        expect([told, feature, plan.features[0]?.standardPage, plan.profile.capabilities]).toEqual([told, feature, true, []]);
      }
    }
    // It is a reading, so the plan says so; anybody else means the site.
    expect(gap(planned(["Languages: English, German, French"], { industry: "translation agency" }), "locales")).toMatchObject({
      severity: "important",
      question: expect.stringContaining('"Languages: English, German, French" is read as the languages the client translates') as string,
    });
    expect(planned(["Languages: English, German, French"], { industry: "hotel" }).profile.locales).toEqual(["en", "de", "fr"]);
    // A translator has a site in several languages, too, and tools.
    expect(planned(["English, German and French versions"], { industry: "translation agency" }).profile.locales).toEqual(["en", "de", "fr"]);
    expect(planned(["Website translation"], { industry: "translation agency" }).profile.capabilities).toEqual(["multilingual"]);
    expect(planned(["Translation quote calculator"], { industry: "translation agency" }).features[0]?.custom).toBe(true);
  });
  it.each<[string, Told, string[]]>([
    ["Languages: English, German", { purpose: "Website for a clinic; patients can bring an interpreter" }, ["en", "de"]],
    ["Languages: English, German", { purpose: "Website for a conference venue with rooms for interpreters" }, ["en", "de"]],
    ["Languages: English, German", { purpose: "Python interpreter documentation site" }, ["en", "de"]],
    ["Languages: English, German", { industry: "AI translator app" }, ["en", "de"]],
    ["Languages: English, German, Spanish", { purpose: "Landing page for an AI translator app" }, ["en", "de", "es"]],
    ["Languages: English, German", { context: "Our clinic works with a translation agency" }, ["en", "de"]],
    ["Języki: polski, angielski", { purpose: "Strona szkoły językowej, oferujemy też usługi tłumaczeniowe" }, ["pl", "en"]],
  ])("%s, %j: no translator, so the languages are those of the site", (feature, told, locales) => {
    expect(planned([feature], told).profile.locales).toEqual(locales);
  });
  it.each<[Told]>([[{ purpose: "Website of a sworn German translator" }], [{ purpose: "Strona tłumacza przysięgłego" }], [{ name: "Kowalski Translations" }], [{ client: "Kowalski Translations" }], [{ name: "Biuro Tłumaczeń Kowalski" }], [{ context: "We are a small translation agency in Leeds." }], [{ industry: "translation agency" }]])(
    "%j: a translator, also by nothing but that",
    (told) => {
      const plan = planned(["Languages: English, German, French"], told);
      expect(plan.profile.capabilities).toEqual([]);
      expect(gap(plan, "locales")).toMatchObject({ severity: "important", question: expect.stringContaining("the languages the client translates") as string });
    },
  );
  it("what a translator lists and the site lacks is asked about, also where the brief gives the languages", () => {
    const asked = (feature: string, locales?: string[]): RequirementGap | undefined => gap(planned([feature, "Quote form"], { industry: "translation agency", ...(locales && { locales }) }), "locales");
    for (const locales of [undefined, ["en"], ["en", "pl"]]) {
      for (const feature of ["Languages: English, German, French", "Translations into English, German and French"]) {
        expect([locales, feature, asked(feature, locales)]).toEqual([locales, feature, expect.objectContaining({ severity: "important", question: expect.stringMatching(/"(?:Languages|Translations).* which lacks German and French/) as string })]);
      }
    }
    expect(asked("Languages: English, German", ["en", "de"])).toBeUndefined();
    expect(asked("Translations")?.question).toContain('"Translations" is read as what the client offers, not as translations of the site');
    expect(asked("Translations", ["en"])).toBeUndefined();
  });
  it("people who speak several languages make no site in several, and take none from it", () => {
    for (const [feature, locales] of [
      ["Website in English and German, multilingual staff", ["en", "de"]], ["Bilingual school website in English and Polish", ["en", "pl"]], ["Multilingual reception and website in English and German", ["en", "de"]],
      ["Strona dwujęzycznego przedszkola po polsku i angielsku", ["en", "pl"]],
    ] as [string, string[]][]) {
      expect([feature, planned([feature]).profile.locales]).toEqual([feature, locales]);
    }
    // Whether the school or its site has two languages is asked.
    for (const feature of ["Bilingual school website", "Strona szkoły dwujęzycznej"]) expect([feature, gap(planned([feature]), "locales")?.severity]).toEqual([feature, "important"]);
    expect(gap(planned(["Bilingual school website"], { regions: ["Germany"] }), "locales")?.question).toContain("may speak of the people and not of the languages of the site");
    expect(kindOf("Bilingual school")).not.toBe("multilingual");
    for (const feature of ["Multilingual staff", "Obsługa wielojęzyczna", "Bilingual guides"]) expect([feature, kindOf(feature)]).toEqual([feature, "page"]);
    expect(kindOf("Multilingual site and multilingual staff")).toBe("multilingual");
    for (const feature of ["Multilingual staff at the reception", "Multilingual staff and free parking"]) expect([feature, kindOf(feature)]).toEqual([feature, "page"]);
    // Another thing beside them may be the one in several languages: it is kept, and the plan asks.
    for (const feature of ["Bilingual school portal", "Multilingual staff profiles", "Formularz dwujęzyczny szkoły", "Szkoła / dwujęzyczne formularze"]) {
      // A form beside the people is planned as one, whatever becomes of the languages.
      expect([feature, kindOf(feature)]).toEqual([feature, feature.includes("ormularz") ? "contact-form,multilingual" : "multilingual"]);
      expect([feature, gap(planned([feature]), "locales")?.severity]).toEqual([feature, "important"]);
    }
    for (const feature of ["Dwujęzyczna szkoła – informacje w obu językach", "Dwujęzyczne szkolenia", "Dwujęzyczne klasyczne menu"]) expect([feature, kindOf(feature)]).toEqual([feature, "multilingual"]);
  });
});

describe("a thing in several languages, where the brief gives them", () => {
  const two = { locales: ["en", "pl"] };
  const pagesOf = (plan: ProjectPlan): string[] => plan.site.pages.map(({ id }) => id).filter((id) => !["home", "privacy"].includes(id));

  it.each([
    ["Cennik dwujęzycznego przedszkola", "cennik-dwujezycznego-przedszkola"],
    ["Bilingual staff profiles", "bilingual-staff-profiles"],
    ["Bilingual classes timetable", "bilingual-classes-timetable"],
    ["Regulamin dwujęzycznego żłobka", "regulamin-dwujezycznego-zlobka"],
    ["Lista dwujęzycznych lekarzy", "lista-dwujezycznych-lekarzy"],
    ["Dwujęzyczna strona kariery", "strona-kariery"],
  ])("%s is a page of its own, which the plan names", (feature, id) => {
    const plan = planned([feature], two);
    expect(plan.profile.capabilities).toEqual(["multilingual"]);
    expect(pagesOf(plan)).toEqual([id]);
    expect(languagesOf(plan, id)).toEqual(["en", "pl"]);
    expect(gap(plan, "content-pages")?.question).toContain(`"${feature}"`);
    expect(plan.workflows.some(({ notes }) => notes.some((note) => note.includes(`Standard pages: "${feature}"`)))).toBe(true);
  });

  it.each([
    ["Bilingual price list", "prices"],
    ["Dwujęzyczny cennik", "prices"],
    ["Menu w kilku językach", "menu"],
    ["Bilingual price list, no FAQ", "prices"],
  ])("%s is the usual page, without the words about the languages in its name", (feature, id) => {
    const plan = planned([feature], two);
    expect(pagesOf(plan)).toEqual([id]);
    expect(gap(plan, "content-pages")).toBeUndefined();
  });

  it.each(["Bilingual kindergarten enrolment form", "Multilingual customer support form", "Formularz dwujęzyczny szkoły", "Dwujęzyczny formularz zapisów"])("%s has its form", (feature) => {
    const plan = planned([feature], two);
    expect(plan.profile.capabilities).toEqual(["contact-form", "multilingual"]);
    expect(plan.site.forms).toHaveLength(1);
    expect(pagesOf(plan)).toHaveLength(1);
    // With one language given, the second one stays open, and the wish is quoted there too.
    const one = planned([feature], { locales: ["en"] });
    expect(one.site.forms).toHaveLength(1);
    expect(gap(one, "locales")?.severity).toBe("important");
  });

  it.each([
    ["Bilingual teachers directory", "teachers directory"],
    ["Kalendarz szkoły dwujęzycznej", "Kalendarz szkoły"],
    ["Prywatna dwujęzyczna szkoła", "Prywatna szkoła"],
    ["Bilingual school admissions calculator", "Bilingual school admissions calculator"],
    ["Bilingual wedding ceremony", "wedding ceremony"],
    ["Multilingual text messages", "text messages"],
    ["Bilingual price list, gallery", "price list"],
  ])("%s: what the plan has no place for is asked about", (feature, part) => {
    expect(gap(planned([feature], two), "feature-parts-unplanned")).toMatchObject({ severity: "important", question: expect.stringContaining(`"${feature}" also names "${part}"`) as string });
  });

  it("the site itself, a version of it and its texts are no such thing", () => {
    for (const feature of ["Multilingual website", "Bilingual school website", "Strona szkoły dwujęzycznej", "Dwujęzyczna strona internetowa", "Wersja wielojęzyczna", "Multilingual content", "Multilingual content for foreign patients", "Wielojęzyczne treści dla turystów", "Multilingual interface", "Multilingual", "Wielojęzyczność", "Strona w dwóch językach"]) {
      const plan = planned([feature], two);
      expect([feature, plan.profile.capabilities, pagesOf(plan), gap(plan, "feature-parts-unplanned"), gap(plan, "content-pages")]).toEqual([feature, ["multilingual"], [], undefined, undefined]);
    }
  });
});

describe("wishes for a language of the site", () => {
  const hotel = { purpose: "Strona hotelu", industry: "hotel" };
  it.each<[string, Told, string[]]>([
    ["Tłumaczenie strony na angielski", hotel, ["pl", "en"]],
    ["Strona przetłumaczona na litewski", hotel, ["pl", "lt"]],
    ["Wersja EN", hotel, ["pl", "en"]],
    ["Dodatkowy język: słoweński", hotel, ["pl", "sl"]],
    ["Strona w językach polskim, angielskim i hebrajskim", hotel, ["pl", "en", "he"]],
    ["Website translated into Norwegian and Danish", {}, ["en", "no", "da"]],
    ["Second language: Slovenian", {}, ["en", "sl"]],
    ["DE version", {}, ["en", "de"]],
    // What is refused or replaced is not wanted.
    ["Wersja angielska, ale nie niemiecka", hotel, ["pl", "en"]],
    ["Wersja ukraińska zamiast rosyjskiej", hotel, ["pl", "uk"]],
    ["Armenian version instead of the Russian version", {}, ["en", "hy"]],
    // The version of the brief's own language, and countries.
    ["Wersja PL", hotel, ["pl"]],
    ["Kariera tylko w polskiej wersji językowej", hotel, ["pl"]],
    ["Version UK", {}, ["en"]],
  ])("%s, %j", (feature, told, locales) => {
    expect(planned([feature], told).profile.locales).toEqual(locales);
  });
  it.each<[string, Told, string]>([
    ["Tłumaczenia na angielski i niemiecki", hotel, "English and German"],
    ["English and Polish, but no German", {}, "Polish"],
    ["Polish website", {}, "Polish"],
    ["Site in Norwegian Bokmål", {}, "Norwegian"],
  ])("%s, %j: not read, so asked", (feature, told, languages) => {
    for (const locales of [undefined, [told === hotel ? "pl" : "en"]]) {
      const plan = planned([feature], { ...told, ...(locales && { locales }) });
      expect(plan.profile.locales).toHaveLength(1);
      expect(gap(plan, "locales")).toMatchObject({ severity: "important", question: expect.stringContaining(`"${feature}" may ask for ${languages}, which the site does not have`) as string });
    }
  });
  it.each(["Polish pottery", "French manicure", "Spanish wine list", "Books translated into Polish", "Kuchnia włoska", "German courses", "Kurs: język angielski", "Zajęcia: angielski, niemiecki", "Thai massage", "English website", "German site map"])("%s is about something else", (feature) => {
    const plan = planned([feature]);
    expect(plan.profile.locales).toEqual(["en"]);
    expect(gap(plan, "locales")?.severity).toBe("optional");
  });
});

describe("a page that exists only in some of the languages", () => {
  const two = { locales: ["pl", "en"] };
  const three = { locales: ["pl", "en-GB", "de"] };

  it.each<[string, Told, string, string[]]>([
    ["Careers page only in English", two, "careers", ["en"]],
    ["Careers, English only", two, "careers", ["en"]],
    ["Kariera (tylko po polsku)", two, "careers", ["pl"]],
    ["Careers (PL only)", two, "careers", ["pl"]],
    ["Cennik wyłącznie w języku polskim", two, "prices", ["pl"]],
    ["Cennik w wersji polskiej i angielskiej", three, "prices", ["pl", "en-GB"]],
    ["FAQ in English and German", three, "faq", ["en-GB", "de"]],
    ["FAQ (EN/DE)", three, "faq", ["en-GB", "de"]],
    ["Oferta bez tłumaczeń", three, "offer", ["pl"]],
    ["Reviews without translations", three, "reviews", ["pl"]],
    ["Services page only in English", two, "services", ["en"]],
    ["Contact form, English only", two, "contact", ["en"]],
    ["Cennik tylko PL", two, "prices", ["pl"]],
    ["Blog [PL only]", two, "blog", ["pl"]],
    ["Kariera na razie tylko po polsku", two, "careers", ["pl"]],
    ["Careers only in English for now", two, "careers", ["en"]],
    ["Kariera tylko w polskiej wersji językowej", two, "careers", ["pl"]],
  ])("%s", (feature, told, id, languages) => {
    const plan = planned([feature, "About us"], told);
    expect(languagesOf(plan, id)).toEqual(languages);
    for (const { titles } of page(plan, id).blocks) if (titles.length > 0) expect(titles.map(({ locale }) => locale)).toEqual(languages);
    // The others have all, and the question names the page.
    for (const other of ["home", "about"]) expect(languagesOf(plan, other)).toEqual(told.locales);
    const question = gap(plan, "page-languages");
    expect(question?.severity).toBe("optional");
    expect(question?.question).toContain(`(\`${id}\`) only in `);
    expect(question?.assumption).toContain(`(\`${id}\`) only in `);
    // The words about the language are no part of the title.
    expect(page(plan, id).versions.every(({ title }) => title === null || !/only|tylko|wyłącznie|PL|EN|bez|razie|now|wersj/.test(title))).toBe(true);
  });

  it.each([
    ["Blog nie tylko po polsku", "blog"], ["Aktualności nie tylko po polsku", "news"], ["Blog nie tylko po angielsku", "blog"], ["Blog not only in Polish", "blog"], ["Blog, but not only in Polish", "blog"], ["News not only in English", "news"],
    ["Blog not just in English", "blog"], ["Blog, ale nie tylko po polsku", "blog"], ["Contact form (not only in Polish)", "contact"], ["Kontakt nie tylko po polsku", "contact"], ["Contact not only in Polish", "contact"], ["Kariera (nie tylko PL)", "careers"],
  ])("%s limits nothing", (feature, id) => {
    const plan = planned([feature, "About us"], two);
    expect(languagesOf(plan, id)).toEqual(["pl", "en"]);
    expect(gap(plan, "page-languages")).toBeUndefined();
    expect(page(plan, id).versions.every(({ title, path }) => !/not|nie |only|tylko|but|ale/i.test(`${title ?? ""} ${path}`))).toBe(true);
    // The site has to have another language for it.
    const other = /angielsk|English/.test(feature) ? "en" : "pl";
    expect(gap(planned([feature], { locales: [other] }), "page-languages")).toMatchObject({ severity: "important", question: expect.stringContaining("asks for further languages") as string });
  });
  it("a function that is not limited to one language needs a second one as well", () => {
    expect(gap(planned(["Client portal, not only in Polish"], two), "page-languages")).toBeUndefined();
    expect(gap(planned(["Client portal, not only in English"], { locales: ["en"] }), "page-languages")?.question).toContain("asks for further languages");
  });

  it.each([
    ["Kariera, wersja angielska", "careers", "Kariera", "does not say whether the page has no other language"],
    ["Menu, wersja angielska", "menu", "Menu", "does not say whether"],
    ["Cennik, wersja angielska", "prices", "Cennik", "does not say whether"],
    ["Cennik - wersja angielska i polska", "prices", "Cennik", undefined],
  ])("%s: the page is planned beside the version", (feature, id, title, why) => {
    const plan = planned([feature, "O nas"], two);
    expect(languagesOf(plan, id)).toEqual(["pl", "en"]);
    expect(page(plan, id).versions[0]?.title).toBe(title);
    expect(page(plan, id).blocks.length).toBeGreaterThan(0);
    if (why === undefined) expect(gap(plan, "page-languages")).toBeUndefined();
    else expect(gap(plan, "page-languages")?.question).toContain(why);
    // The workflow that builds the pages lists it.
    expect(plan.workflows.flatMap(({ notes }) => notes).join("\n")).toContain(`"${feature}"`);
    expect(planned([feature], { purpose: "Strona firmy" }).profile.locales).toEqual(["pl", "en"]);
  });

  it("a list and its entries, and a shop and its basket, have the same languages", () => {
    const blog = planned(["Blog tylko po polsku", "About us"], two);
    expect([languagesOf(blog, "blog"), languagesOf(blog, "blog-entry")]).toEqual([["pl"], ["pl"]]);
    const shop = planned(["Online shop only in Polish", "Card payments"], two);
    for (const id of ["shop", "shop-entry", "cart", "checkout"]) expect([id, languagesOf(shop, id)]).toEqual([id, ["pl"]]);
    expect(languagesOf(planned(["Online shop"], two), "cart")).toEqual(["pl", "en"]);
  });

  it.each<[string[], Told, string]>([
    [["Contact form, English only", "Map"], two, "other wishes stand on it"],
    [["Regulamin tylko po polsku"], two, "a legal page"],
    [["Strona główna tylko po polsku"], two, "the start page"],
    [["Newsletter only in Polish"], two, "the start page"],
    [["Contact form, English only"], { ...two, type: "landing-page" }, "the start page"],
    [["Blog tylko po polsku", "Blog firmowy"], two, "other wishes stand on it"],
    [["Careers page only in German"], two, "names German, which the site does not have"],
    [["Kariera tylko po ukraińsku"], { locales: ["pl"] }, "names Ukrainian, which the site does not have"],
    [["Kariera po angielsku"], two, "does not say whether the page has no other language"],
    [["Events only in English"], two, "may mean the language of the page or of what the page is about"],
    [["English only", "Contact form"], two, "is about the whole site, which has Polish and English"],
    [["Blog nie po angielsku"], two, "refuses English, and the page is planned with it all the same"],
    [["Blog not in Polish"], two, "refuses Polish, and"],
    [["Blog, but not in English"], two, "refuses English, and"],
    [["Aktualności bez wersji angielskiej"], two, "refuses English, and"],
    ...[
      "English-only careers page", "Polish-only blog", "Blog only in Polish, no translations", "Tylko po polsku: kariera", "Documentation only in English", "Case studies only in English", "Baza wiedzy tylko po polsku", "Online booking, English only",
      "Portal klienta tylko po polsku", "Downloads only in Polish", "Sklep internetowy bez tłumaczeń", "Warsztaty tylko po polsku", "Szkolenia tylko po angielsku", "Workshops in English only", "Bez tłumaczeń bloga", "Downloads - only PL here", "Strona bez tłumaczeń",
    ].map((feature): [string[], Told, string] => [[feature], two, "may take a language from the site or a part of it, and the plan leaves out none for it"]),
  ])("%j is asked about, and every page keeps all languages", (features, told, why) => {
    const plan = planned(features, told);
    for (const { id } of plan.site.pages) expect([id, languagesOf(plan, id)]).toEqual([id, told.locales]);
    const question = gap(plan, "page-languages");
    expect(question?.severity).toBe("important");
    expect(question?.question).toContain(why);
    expect(question?.question).toContain(`"${features[0] ?? ""}"`);
  });

  it.each([
    // The language of a thing, a subject, all the languages, or the site's only one. A limit is asked about (above), also that
    // of a workshop and one that names its page behind it: before, the plan left both out without a word (ADR-0009).
    "Only Polish cuisine", "Tylko polskie produkty", "Guided tours in German", "Blog about Polish cuisine", "English courses", "Books in Polish", "Kariera po polsku i angielsku", "Contact (UK)", "Careers",
  ])("%s says nothing about the languages of a page", (feature) => {
    const plan = planned([feature, "About us"], two);
    for (const { id } of plan.site.pages) expect([id, languagesOf(plan, id)]).toEqual([id, ["pl", "en"]]);
    expect(gap(plan, "page-languages")).toBeUndefined();
  });
  describe("a wish about something else than a page", () => {
    const held = [
      "Books only in German", "Mass only in Polish", "Guided tours only in German", "Talks only in French", "Theatre plays only in German", "Audio guide only in French", "Therapy sessions only in Polish", "Phone support only in German",
      "Podcasts only in Spanish", "Magazines only in French", "Msze tylko po ukraińsku", "Wycieczki tylko po angielsku", "Szkolenia tylko po niemiecku", "Spektakle tylko po ukraińsku", "Obsługa telefoniczna tylko po angielsku",
      "Zwiedzanie z przewodnikiem tylko po niemiecku",
    ];
    it.each(held)("%s: nobody is asked for a page in a language that a site in one does not have", (feature) => {
      const locale = /tylko/.test(feature) ? "pl" : "en";
      expect(gap(planned([feature, locale === "pl" ? "O nas" : "About us"], { locales: [locale] }), "page-languages")).toBeUndefined();
    });
    it.each(held)("%s: a site in several languages is only asked whether it means a part of it", (feature) => {
      expect(gap(planned([feature, "About us"], { locales: ["en", "pl", "it"] }), "page-languages")?.question ?? "may take a language from the site").toContain("may take a language from the site");
    });
    it.each(["Client portal only in German", "Loan calculator only in German", "Careers and FAQ only in German", "Knowledge base only in German", "Portal klienta tylko po niemiecku"])("%s: a page or a function in it is told of", (feature) => {
      expect(gap(planned([feature, "About us"], { locales: ["en"] }), "page-languages")?.question).toContain("names German, which the site does not have");
    });
    it.each([
      "Online shop, UK only", "Shop (UK only)", "Free delivery (UK only)", "Tickets, UK only", "Volunteering, UK only", "Staff area for HR only", "HR only documents", "Job board, IT only", "Prices, UK only", "Prices (UK only)", "Careers, IT only",
      "Contact form, UK only", "Dokumenty tylko HR", "Oferty pracy tylko IT", "Sklep tylko UK", "Cennik (tylko UK)", "Kariera tylko IT",
    ])("%s: the code is a country or a department", (feature) => {
      for (const locales of [["en"], ["pl"], ["en", "pl"]]) expect(gap(planned([feature, "Map"], { locales }), "page-languages")).toBeUndefined();
    });
    it.each<[string[], string, string, string[]]>([
      [["en", "it"], "Menu (IT only)", "menu", ["it"]],
      [["en", "it"], "Menu, IT only", "menu", ["it"]],
      [["en", "it"], "Careers (IT only)", "careers", ["it"]],
      [["en", "it"], "Blog only IT", "blog", ["it"]],
      [["en", "it"], "Prices, only IT", "prices", ["it"]],
      [["en", "it"], "News (IT only)", "news", ["it"]],
      [["en", "it"], "Contact form (IT only)", "contact", ["it"]],
      [["pl", "it"], "Kariera tylko IT", "careers", ["it"]],
      [["pl", "uk"], "Cennik (tylko UK)", "prices", ["uk"]],
      [["pl", "uk"], "Cennik, tylko UK", "prices", ["uk"]],
      [["en", "uk"], "Careers (UK only)", "careers", ["uk"]],
      [["en", "uk"], "FAQ (UK only)", "faq", ["uk"]],
      [["en", "hr"], "Blog (HR only)", "blog", ["hr"]],
      [["en", "hr"], "FAQ (HR only)", "faq", ["hr"]],
      [["en", "it", "hr"], "FAQ (IT/HR)", "faq", ["it", "hr"]],
      [["en", "it", "hr"], "Blog (IT, HR)", "blog", ["it", "hr"]],
      [["en", "it", "hr"], "Blog IT/HR only", "blog", ["it", "hr"]],
    ])("%j, %s: a site that has the language follows the code", (locales, feature, id, languages) => {
      const plan = planned([feature, "About us"], { locales });
      expect(languagesOf(plan, id)).toEqual(languages);
      expect(plan.site.pages.flatMap(({ versions }) => versions.map(({ title }) => title ?? "")).filter((title) => /IT|UK|HR|only|tylko/.test(title))).toEqual([]);
      expect(gap(plan, "page-languages")).toMatchObject({ severity: "optional" });
    });
    it("codes of which the site has only some may be either, and are asked about", () => {
      const plan = planned(["FAQ (IT/HR)", "Map"], { locales: ["en", "it"] });
      expect(languagesOf(plan, "faq")).toEqual(["en", "it"]);
      expect(gap(plan, "page-languages")?.question).toContain("may take a language from the site or a part of it");
      expect(gap(planned(["Blog only IT, not in Polish", "Map"], { locales: ["en", "pl"] }), "page-languages")?.question).toContain("names Italian, which the site does not have");
    });
    it.each<[string[], string, string[]]>([
      [["About us", "Contact form", "Contact, UK only"], "en", ["home", "about", "contact", "privacy"]],
      [["About us", "Contact", "Contact (UK only)"], "en", ["home", "about", "contact", "privacy"]],
      [["About us", "Contact form", "Privacy policy (UK only)"], "en", ["home", "about", "contact", "privacy"]],
      [["About us", "Terms and conditions (UK only)"], "en", ["home", "about", "terms"]],
      [["O nas", "Kontakt (tylko UK)"], "pl", ["home", "about", "contact", "privacy"]],
      [["About us", "Opening hours (UK only)"], "en", ["home", "about", "contact"]],
    ])("%j: a page with such a code is the page that it names", (features, locale, ids) => {
      const plan = planned(features, { locales: [locale] });
      expect(plan.site.pages.map(({ id }) => id)).toEqual(ids);
      expect(gap(plan, "page-languages")).toBeUndefined();
    });
    it.each([
      "Tour booking form only in German", "Therapy booking only in German", "Class booking only in German", "Book a consultation only in German", "Training portal only in German", "Learning portal only in German",
      "Course FAQ only in German", "FAQ about tours only in German", "Prices for workshops only in German", "Careers and training only in German", "Book shop only in German", "Vacancies only in German",
      "Job vacancies only in German", "Job offers only in German",
      "Formularz rezerwacji wycieczki tylko po niemiecku", "Rezerwacja konsultacji tylko po niemiecku", "Panel kursanta tylko po niemiecku", "Sklep z książkami tylko po niemiecku", "Cennik szkoleń tylko po niemiecku",
      "FAQ o wycieczkach tylko po niemiecku", "Oferty pracy tylko po niemiecku", "Rekrutacja tylko po niemiecku",
    ])("%s: a page or a function is one, whatever it is about", (feature) => {
      expect(gap(planned([feature, "Map"], { locales: [/tylko/.test(feature) ? "pl" : "en"] }), "page-languages")?.question).toContain("names German, which the site does not have");
    });
    it.each(["Panel discussions only in German", "Area tours only in German", "Panele dyskusyjne tylko po niemiecku"])("%s: the word for a part of the site is none here", (feature) => {
      expect(gap(planned([feature, "Map"], { locales: ["en"] }), "page-languages")).toBeUndefined();
    });
    it("offers of jobs are the careers page", () => {
      expect(planned(["Job offers", "Careers"]).site.pages.map(({ id }) => id)).toEqual(["home", "careers"]);
      expect(planned(["Oferty pracy", "Kariera"], { locales: ["pl"] }).site.pages.map(({ id }) => id)).toEqual(["home", "careers"]);
      // A guest house has vacancies, and a school a "Rekrutacja": these two alone are no jobs.
      for (const wish of ["Vacancies", "Rekrutacja"]) expect(planned([wish, "Map"]).site.pages.map(({ id }) => id)).not.toContain("careers");
    });
    it.each(["Photo gallery (PL/DE)", "Wysyłka (PL/DE)"])("%s: with a language that the site lacks the codes are countries", (feature) => {
      expect(gap(planned([feature, "About us"], two), "page-languages")).toBeUndefined();
    });
    it("a code of a language that the site lacks is asked about without a name for it", () => {
      expect(gap(planned(["Client portal, DE only", "About us"], { locales: ["en"] }), "page-languages")).toBeUndefined();
      expect(gap(planned(["Client portal, DE only", "About us"], two), "page-languages")?.question).toContain("may take a language from the site");
    });
  });
  it("on a site in that one language there is nothing to ask", () => {
    const plan = planned(["Careers page only in English", "Blog in English"], { locales: ["en"] });
    expect(gap(plan, "page-languages")).toBeUndefined();
    expect(page(plan, "careers").versions).toEqual([{ locale: "en", path: "careers", title: "Careers" }]);
  });

  // The languages of a wish beside what the rules of the pages read in it: a refusal, a start page, two names of one page, a trade phrase.
  describe("beside the other parts of a wish", () => {
    const gaps = (plan: ProjectPlan): string[] => plan.gaps.map(({ id }) => id).filter((id) => ["page-languages", "content-pages", "custom-features", "refused-features", "start-page-parts"].includes(id));
    const pagesOf = (plan: ProjectPlan): string[] => plan.site.pages.map(({ id }) => id);

    it.each([
      ["Cennik, bez FAQ, tylko po polsku", "prices", "Cennik"],
      ["Cennik tylko po polsku, bez FAQ", "prices", "Cennik"],
      ["No calculator, but a price list only in Polish", "prices", "Cennik"],
      ["Contact without a form, only in Polish", "contact", "Kontakt"],
      ["Contact, only in Polish, no form", "contact", "Kontakt"],
    ])("%s: the refusal names no page, and the page has the language", (feature, id, title) => {
      const plan = planned([feature], two);
      expect(pagesOf(plan)).toEqual(["home", id]);
      expect(page(plan, id).versions).toEqual([{ locale: "pl", path: title.toLowerCase(), title }]);
      expect(gaps(plan)).toEqual(["page-languages"]);
      expect(plan.site.forms).toEqual([]);
    });

    it.each([
      ["No prices page in English", "prices", "Prices"],
      ["Bez cennika po angielsku", "prices", "Prices"],
      ["Nie chcemy cennika po angielsku", "prices", "Prices"],
      ["We don't want the blog in English", "blog", "Blog"],
    ])("%s refuses a language and not the page, which is asked about", (feature, id, title) => {
      const plan = planned([feature], two);
      expect(languagesOf(plan, id)).toEqual(["pl", "en"]);
      expect(page(plan, id).versions[1]?.title).toBe(title);
      expect(gap(plan, "page-languages")).toMatchObject({ severity: "important", question: expect.stringContaining(`"${feature}" refuses English`) as string });
    });

    it.each([
      ["Homepage with reviews and a map, only in Polish", ["introduction", "map", "reviews"]],
      ["Strona główna z opiniami, tylko po polsku", ["introduction", "reviews"]],
      ["Homepage with about us, English version", ["introduction", "about"]],
    ])("%s: the start page keeps its parts and every language", (feature, blocks) => {
      const plan = planned([feature], two);
      expect(pagesOf(plan)).toEqual(["home"]);
      expect(languagesOf(plan, "home")).toEqual(["pl", "en"]);
      expect(page(plan, "home").blocks.map(({ id }) => id)).toEqual(blocks);
      expect(gaps(plan)).toEqual(feature.includes("version") ? [] : ["page-languages"]);
    });
    it("a page beside the start page takes the language", () => {
      const plan = planned(["Homepage and contact, only in Polish"], two);
      expect([languagesOf(plan, "home"), languagesOf(plan, "contact")]).toEqual([["pl", "en"], ["pl"]]);
    });

    it.each([
      ["O nas / About us", ["pl", "en"]],
      ["O nas / About us, tylko po polsku", ["pl"]],
      ["O nas (PL) / About us (EN)", ["pl", "en"]],
      ["O nas (PL) | About us (EN)", ["pl", "en"]],
    ])("%s is one page by its two names", (feature, languages) => {
      const plan = planned([feature], two);
      expect(pagesOf(plan)).toEqual(["home", "about"]);
      expect(page(plan, "about").versions).toEqual([{ locale: "pl", path: "o-nas", title: "O nas" }, { locale: "en", path: "about-us", title: "About us" }].filter(({ locale }) => languages.includes(locale)));
    });

    it.each(["Articles of association", "Articles of association, only in English", "Articles of association in English and Polish"])("%s: the trade phrase stays one, and is no blog", (feature) => {
      const plan = planned([feature], two);
      expect(plan.profile.capabilities).toEqual([]);
      expect(plan.site.pages).toHaveLength(2);
      expect(gap(plan, "custom-features")?.question).toContain(feature);
      expect(gap(plan, "page-languages") !== undefined).toBe(feature.includes("only"));
    });

    it.each(["No Polish, only English", "Bez polskiego, tylko po angielsku", "Only English, no Polish"])("%s gives the site its language, and is asked about where the brief gives others", (feature) => {
      const alone = planned([feature, "Cennik"], { purpose: "Strona firmy" });
      expect([alone.profile.locales, pagesOf(alone)]).toEqual([["en"], ["home", "prices"]]);
      const given = planned([feature], two);
      expect([given.profile.locales, gaps(given)]).toEqual([["pl", "en"], ["page-languages"]]);
    });

    it.each([
      ["Blog only in English, not in Polish", "blog", "en"],
      ["Blog, not in Polish, only in English", "blog", "en"],
      ["Prices in English, not in Polish", "prices", "en"],
      ["Prices only in English, no Polish", "prices", "en"],
      ["Cennik tylko po polsku, bez angielskiego", "prices", "pl"],
      ["Blog tylko po polsku, nie po angielsku", "blog", "pl"],
      // The refusal of one language and the wish for the other one speak of the same page.
      ["No prices in Polish, only in English", "prices", "en"],
      ["No blog in Polish, only in English", "blog", "en"],
      ["We don't want a blog in Polish, only in English", "blog", "en"],
      ["Bez cennika po angielsku, tylko po polsku", "prices", "pl"],
      ["Bez bloga po angielsku, tylko po polsku", "blog", "pl"],
      ["No FAQ, careers only in Polish", "careers", "pl"],
    ])("%s limits the page to the wanted language", (feature, id, language) => {
      const plan = planned([feature], two);
      expect([pagesOf(plan).filter((page) => !page.endsWith("-entry")), languagesOf(plan, id)]).toEqual([["home", id], [language]]);
      expect(gaps(plan)).toEqual(["page-languages"]);
    });
    it("a language refused with nothing said of another one limits no page", () => {
      expect(gap(planned(["Site only in English, not in Polish", "Blog"], two), "page-languages")?.question).toContain("is about the whole site");
      expect(languagesOf(planned(["Careers, no Polish required"], two), "careers-no-polish-required")).toEqual(["pl", "en"]);
      expect(gap(planned(["Client portal only in English, not in Polish"], two), "page-languages")?.question).toContain("may take a language");
    });

    // The same words about the language alone, before a refusal and behind one.
    const wordings: [string, string][] = [
      ...["in Polish only", "(Polish only)", ", Polish only", "(PL only)", "only in Polish", ": Polish only"].map((words): [string, string] => ["Careers", words]),
      ...["po polsku tylko", "(tylko PL)", ", tylko po polsku", "- tylko po polsku", "tylko w wersji polskiej"].map((words): [string, string] => ["Kariera", words]),
    ];
    it.each(wordings)("%s %s is read alone, before a refusal and behind one", (name, words) => {
      const said = `${name}${/^[,:]/.test(words) ? "" : " "}${words}`;
      for (const feature of name === "Careers" ? [said, `${said}, no FAQ`, `${said} and no FAQ`, `No gallery, ${said}`] : [said, `${said}, bez FAQ`, `${said} i bez FAQ`, `Bez galerii, ${said}`]) {
        const plan = planned([feature], two);
        expect([feature, pagesOf(plan), page(plan, "careers").versions]).toEqual([feature, ["home", "careers"], [{ locale: "pl", path: "kariera", title: "Kariera" }]]);
      }
    });
    it.each(["Prices (EN), no FAQ", "Cennik (PL), bez FAQ", "Prices (EN)", "Services (EN)"])("%s: a code alone limits nothing, is no part of the title and is asked about", (feature) => {
      const plan = planned([feature], two);
      const id = feature.startsWith("Services") ? "services" : "prices";
      expect([pagesOf(plan), languagesOf(plan, id)]).toEqual([["home", id], ["pl", "en"]]);
      expect(gap(plan, "page-languages")?.question).toContain(`"${feature}"`);
    });

    it.each([
      ["No blog, only our team in English", "team"],
      ["No FAQ, only services in English", "services"],
      ["No shop, services only in English", "services"],
      ["Bez bloga, tylko wydarzenia po polsku", "events"],
      ["Bez bloga, tylko oferta tylko po polsku", "offer"],
      ["Bez cennika, oferta tylko po polsku", "offer"],
    ])("%s keeps the page, and asks whose language it is", (feature, id) => {
      const plan = planned([feature], two);
      expect([pagesOf(plan), languagesOf(plan, id)]).toEqual([["home", id], ["pl", "en"]]);
      expect(gap(plan, "page-languages")?.question).toContain(`"${feature}" may mean the language of the page or of what the page is about`);
    });

    it("the case of a Polish name says whether it is refused too", () => {
      expect(pagesOf(planned(["Bez cennika, oferta"], two))).toEqual(["home", "offer"]);
      expect(pagesOf(planned(["Bez cennika, oferty"], two))).toEqual(["home"]);
    });

    it.each([
      ["No careers page in Polish and no blog", "careers", "Polish"],
      ["No careers page in Polish and no FAQ", "careers", "Polish"],
      ["No FAQ in Polish, no blog", "faq", "Polish"],
      ["No blog, no FAQ in Polish", "faq", "Polish"],
      ["Bez regulaminu po angielsku", "terms", "English"],
    ])("%s: the page has its usual name, and one question asks about it", (feature, id, language) => {
      const plan = planned([feature], two);
      expect(pagesOf(plan)).toEqual(["home", id]);
      expect(page(plan, id).versions.map(({ title }) => title)).toEqual(["pl", "en"].map((locale) => topicTitle(id as TopicId, locale)));
      expect(gaps(plan)).toEqual(["page-languages"]);
      expect(gap(plan, "page-languages")?.question).toContain(`"${feature}" refuses ${language}`);
    });
    it("two pages refused in one language are no title, and the plan says that it has none of them", () => {
      for (const feature of ["No FAQ or reviews in Polish", "Bez cennika i opinii po polsku"]) {
        const plan = planned([feature], two);
        expect([pagesOf(plan), gap(plan, "page-languages")?.question.includes(`"${feature}" refuses several pages in Polish only`)]).toEqual([["home"], true]);
      }
    });
    it("a page that is more than its usual name is still told of", () => {
      expect(gap(planned(["Prices for our partners, not in English"], two), "content-pages")?.question).toContain("Prices for our partners");
    });

    it("a function that a page is named beside keeps being one with a language behind it", () => {
      for (const feature of ["Delivery without contact", "Dostawa bez kontaktu", "Delivery without minimum order"]) {
        for (const said of [feature, `${feature}, only in English`, `${feature}, tylko po polsku`]) expect([said, normalizeFeatures([said])[0]?.custom]).toEqual([said, true]);
      }
      for (const feature of ["Delivery, only in English", "Dostawa, tylko po polsku", "Cennik tylko po polsku, bez FAQ"]) expect([feature, normalizeFeatures([feature])[0]?.standardPage]).toEqual([feature, true]);
    });

    it.each([
      ["Wersja EN, bez bloga", ["pl", "en"]],
      ["PL/EN, bez sklepu", ["pl", "en"]],
      ["Bez bloga, wersja EN", ["pl", "en"]],
      ["PL/EN (bez sklepu)", ["pl", "en"]],
      ["Wersja EN i bez bloga", ["pl", "en"]],
      ["Języki: PL, EN, bez DE", ["pl", "en"]],
      ["Bez sklepu", ["pl"]],
      ["Bez wersji EN", ["pl"]],
    ])("%s: codes beside a refusal are languages of the site", (feature, languages) => {
      const plan = planned([feature], { purpose: "Strona firmy" });
      expect(plan.profile.locales).toEqual(languages);
      if (languages.length > 1) expect([plan.profile.capabilities, pagesOf(plan)]).toEqual([["multilingual"], ["home"]]);
    });

    it("a line of its own behind a colon wants its page as well", () => {
      for (const feature of ["Online shop:\nBlog not required, but nice to have", "Online shop:\n\nBlog not required, but nice to have"]) {
        expect([feature, pagesOf(planned([feature], two))]).toEqual([feature, expect.arrayContaining(["shop", "blog"])]);
      }
    });

    it.each([
      ["Contact form not required, but nice to have", "contact", "contact-form"],
      ["Formularz kontaktowy niepotrzebny, ale mile widziany", "contact", "contact-form"],
      ["Bez formularza kontaktowego, ale mile widziany", "contact", "contact-form"],
      ["Map not needed, but welcome", "contact", "maps"],
      ["FAQ not needed, but nice to have", "faq", undefined],
      ["FAQ (optional)", "faq", undefined],
    ])("%s: how much it is wanted is no thing and no title", (feature, id, capability) => {
      const plan = planned([feature], two);
      // A form brings the privacy page.
      expect([pagesOf(plan), plan.profile.capabilities]).toEqual([["home", id, ...(capability === "contact-form" ? ["privacy"] : [])], capability === undefined ? [] : [capability]]);
      expect(page(plan, id).versions[0]?.title).toBe(topicTitle(id as TopicId, "pl"));
    });
    it("a refusal without such a remark stays one, and who is welcome is no remark", () => {
      expect(pagesOf(planned(["Contact form not required", "FAQ"], two))).toEqual(["home", "faq"]);
      expect(normalizeFeatures(["Dogs welcome"])[0]).toMatchObject({ source: "Dogs welcome", custom: true });
      expect(planned(["Dogs welcome"], two).site.pages.map(({ id }) => id)).toContain("dogs-welcome");
    });

    it("a name of a page before a refusal, and a start page with a thing on it, are kept as they are", () => {
      for (const feature of ["Delivery without contact", "Home with slider", "Strona startowa z dużym zdjęciem", "Startseite mit Slider"]) expect([feature, normalizeFeatures([feature])[0]?.custom]).toEqual([feature, true]);
      for (const feature of ["Startseite", "Delivery", "Öffnungszeiten"]) expect([feature, normalizeFeatures([feature])[0]?.standardPage]).toEqual([feature, true]);
    });
  });

  describe("readPlan", () => {
    const problemsOf = (change: (plan: ProjectPlan) => void, features = ["Careers page only in English", "Blog only in Polish", "About us"]): string[] => {
      const plan = structuredClone(planned(features, two));
      change(plan);
      const read = readPlan(plan);
      return read.ok ? [] : read.problems;
    };
    const drop = (plan: ProjectPlan, id: string, locale: string): void => {
      const from = page(plan, id);
      from.versions = from.versions.filter((version) => version.locale !== locale);
      for (const block of from.blocks) block.titles = block.titles.filter((title) => title.locale !== locale);
    };
    it.each<[string, (plan: ProjectPlan) => void, RegExp]>([
      ["a page without a reason to lack a language", (plan) => drop(plan, "about", "en"), /page "about" does not have one version in each language of the site \(pl, en\)/],
      ["a legal or start page that lacks one", (plan) => drop(plan, "home", "en"), /page "home" does not have one version in each language of the site/],
      ["an entry in another language than its list", (plan) => { page(plan, "blog-entry").versions = [{ locale: "en", path: "blog/:entry", title: null }]; }, /page "blog-entry" does not have one version in each language that the brief gives it \(pl\)/],
      ["an entry in a language that its list lacks", (plan) => { page(plan, "blog-entry").versions.push({ locale: "en", path: "blog/:entry", title: null }); }, /is in a language that the page above it does not have/],
      ["the language that the wish excludes", (plan) => { page(plan, "careers").versions.unshift({ locale: "pl", path: "kariera", title: "Kariera" }); }, /page "careers" does not have one version in each language that the brief gives it \(en\)/],
      ["another language than the wish names", (plan) => { page(plan, "careers").versions = [{ locale: "pl", path: "kariera", title: "Kariera" }]; }, /page "careers" does not have/],
      ["no question about it", (plan) => { plan.gaps = plan.gaps.filter(({ id }) => id !== "page-languages"); }, /page "careers" lacks a language of the site, and no question names it/],
      ["a question that names another page", (plan) => { for (const entry of plan.gaps) if (entry.id === "page-languages") entry.question = entry.question.replace("(`careers`)", "(`team`)"); }, /page "careers" lacks a language of the site, and no question names it/],
      ["a source without that reason", (plan) => { page(plan, "careers").sources.push({ from: "feature", feature: 2 }); }, /page "careers" does not have one version in each language of the site/],
      ["a block with the title of a language the page lacks", (plan) => { page(plan, "careers").blocks[0]?.titles.push({ locale: "pl", title: "Kariera" }); }, /does not have the titles of its languages/],
    ])("refuses %s", (_, change, problem) => {
      expect(problemsOf(change).join("\n")).toMatch(problem);
    });
    it("accepts the plan as it was made", () => {
      expect(problemsOf(() => undefined)).toEqual([]);
    });
  });
});

describe("words that English shares with other languages", () => {
  it.each<[string, Told, string[]]>([
    ["client files", { purpose: "Client portal", outcome: "Fewer calls", audience: "Existing clients" }, ["Login", "Invoices", "Client files"]],
    ["garage doors", { purpose: "Garage door supplier", outcome: "Quotes", audience: "Landlords" }, ["Door catalogue", "Contact form"]],
    ["a door fitter", { purpose: "Door fitter", outcome: "Calls", audience: "Homeowners" }, ["Prices", "Contact form"]],
    ["a hotel", { purpose: "Boutique hotel, Brighton", outcome: "Direct bookings", audience: "Couples" }, ["Rooms", "Booking", "Photo gallery"]],
    ["fashion", { purpose: "Fashion boutique", outcome: "Online sales", audience: "Women over 40" }, ["Shop", "Contact form"]],
    ["a barber", { purpose: "Male barber", outcome: "Bookings", audience: "Male adults" }, ["Prices", "Booking"]],
    ["photographs", { purpose: "Client gallery", outcome: "Print orders", audience: "Couples" }, ["Photo gallery", "Contact form"]],
  ])("a brief about %s is English", (_, told, features) => {
    expect(planned(features, told).profile.locales).toEqual(["en"]);
  });

  it.each<[string, Told, string[]]>([
    ["rooms", { purpose: "Boutique hotel", outcome: "Fewer empty rooms", audience: "Couples" }, ["Rooms", "Menu", "Map"]],
    ["a male barber", { purpose: "Male barber", outcome: "Reservations", audience: "Men over 30" }, ["Prices", "Booking"]],
    ["a mums club", { purpose: "Mums club", outcome: "Members", audience: "Mums" }, ["Events", "Contact"]],
    ["an ale brewery", { purpose: "Ale brewery", outcome: "Orders", audience: "Pubs" }, ["Ales", "Contact"]],
    ["insurance", { purpose: "Insurance broker", outcome: "Quotes", audience: "Drivers" }, ["Quote form", "Documents"]],
    ["exhibitions", { purpose: "Museum", outcome: "Tickets", audience: "Tourists" }, ["Exhibitions", "Tickets"]],
    ["fares", { purpose: "Taxi firm", outcome: "Rides", audience: "Commuters" }, ["Fares", "App"]],
  ])("a short brief about %s is English, and nothing important is asked", (_, told, features) => {
    const plan = planned(features, told);
    expect(plan.profile.locales).toEqual(["en"]);
    expect(gap(plan, "locales")).not.toMatchObject({ severity: "important" });
  });

  it.each<[string, Told, string[]]>([
    ["fr", { purpose: "Portail client", outcome: "Moins d'appels", audience: "Clients" }, ["Connexion", "Factures"]],
    ["fr", { purpose: "Boutique", outcome: "Commandes", audience: "Clients" }, ["Catalogue", "Contact"]],
    ["fr", { purpose: "Restaurant", outcome: "Reservations", audience: "Touristes" }, ["Menu", "Contact"]],
    ["fr", { purpose: "Site pour association", outcome: "Dons", audience: "Benevoles" }, ["Dons", "Contact"]],
    ["nl", { purpose: "Hotel met restaurant", outcome: "Boekingen", audience: "Toeristen" }, ["Kamers", "Menu"]],
    ["nl", { purpose: "Garage met werkplaats", outcome: "Afspraken", audience: "Autobezitters" }, ["Tarieven", "Contact"]],
    ["nl", { purpose: "Opleiding", outcome: "Aanmeldingen", audience: "Studenten" }, ["Agenda", "Contact"]],
    ["nl", { purpose: "Museum over water", outcome: "Bezoekers", audience: "Scholen" }, ["Rondleidingen", "Tickets"]],
  ])("a brief in %s with words that English has too is read as it is: %j", (language, told, features) => {
    expect(planned(features, told).profile.locales).toEqual([language]);
  });

  it.each<[Told, string[]]>([
    [{ purpose: "Service client", outcome: "Satisfaction", audience: "Clients" }, ["FAQ", "Contact"]],
    [{ purpose: "Site pour restaurant", outcome: "Reservations", audience: "Clients" }, ["Menu", "Contact"]],
    [{ purpose: "Boutique photos", outcome: "Contacts", audience: "Clients" }, ["Photos", "Catalogue"]],
  ])("a brief that has nothing but such words is asked about: %j", (told, features) => {
    expect(gap(planned(features, told), "locales")).toMatchObject({ severity: "important" });
  });

  it.each<[Told, string[]]>([
    [{ purpose: "Law firm", outcome: "Clients", audience: "Clients" }, ["Services", "Contact"]],
    [{ purpose: "Consulting firm", outcome: "Contacts", audience: "Clients" }, ["Services", "FAQ"]],
    [{ purpose: "IT services", outcome: "Clients", audience: "Local clients" }, ["Services", "Contact"]],
    [{ purpose: "Photo services", outcome: "Contacts", audience: "Clients" }, ["Photos", "Services", "Contact"]],
    [{ purpose: "Boutique", outcome: "Clients", audience: "Women" }, ["Gallery", "Contact"]],
  ])("a word or an order of words that only English has ends the doubt: %j", (told, features) => {
    const plan = planned(features, told);
    expect(plan.profile.locales).toEqual(["en"]);
    expect(gap(plan, "locales")).not.toMatchObject({ severity: "important" });
  });

  describe("an English name of a trade as the purpose", () => {
    it.each<[string, string, string, string, string[], string[]?]>([
      ["pl", "Office cleaning", "Zapytania ofertowe", "Biura", ["Cennik", "Kontakt"]],
      ["pl", "Office cleaning", "Zapytania ofertowe", "Biura", ["Cennik", "Kontakt"], ["Kraków"]],
      ["pl", "Office cleaning", "Zapytania ofertowe", "Biura", ["Cennik", "Kontakt"], ["Polska"]],
      ["pl", "Office cleaning", "Więcej klientów", "Firmy", ["O nas", "Cennik", "Kontakt"]],
      ["pl", "Holiday cottages", "Rezerwacje", "Rodziny z dziećmi", ["Galeria", "Cennik", "Kontakt"]],
      ["pl", "Travel planner", "Sprzedaż wycieczek", "Rodziny", ["Oferta", "Blog", "Kontakt"]],
      ["pl", "Property rentals", "Zapytania", "Studenci", ["Mieszkania", "Kontakt"]],
      ["pl", "Wine bar", "Rezerwacje", "Goście", ["Menu", "Galeria", "Kontakt"]],
      ["pl", "Car repairs", "Wizyty", "Kierowcy", ["Usługi", "Cennik", "Kontakt"]],
      ["pl", "Funeral home", "Telefony", "Rodziny", ["Usługi", "Kontakt"]],
      ["pl", "Kitchen furniture", "Zapytania", "Rodziny", ["Realizacje", "Kontakt"]],
      ["pl", "Wedding planner", "Zapytania", "Pary", ["Oferta", "Portfolio"]],
      ["pl", "Kids furniture", "Zamówienia", "Rodzice", ["Katalog", "Kontakt"]],
      ["pl", "Wine tastings", "Rezerwacje", "Turyści", ["Kalendarz", "Galeria", "Kontakt"]],
      ["de", "Travel planner", "Buchungen", "Familien", ["Angebote", "Blog", "Kontakt"]],
      ["cs", "Office cleaning", "Poptávky", "Firmy", ["Ceník", "Kontakt"]],
      ["es", "Travel planner", "Reservas", "Empresas", ["Precios", "Contacto"]],
      ["it", "Wine bar", "Prenotazioni", "Turisti", ["Menu", "Contatti"]],
    ])("leaves the brief in %s: %s | %s | %s | %j", (language, purpose, outcome, audience, features, regions) => {
      const plan = planned(features, { purpose, outcome, audience, ...(regions && { regions }) });
      expect(plan.profile.locales).toEqual([language]);
      expect(gap(plan, "locales")).not.toMatchObject({ severity: "important" });
    });
    it.each<[string, string, string, string, string[]]>([
      ["Polish", "A website for a wine bar", "Rezerwacje", "Goście", ["Menu", "Galeria", "Kontakt"]],
      ["French", "Wine bar", "Bar", "Bar", ["Menu", "Crème brûlée", "Contact"]],
    ])("is asked about where a whole sentence or a single wish stands against %s: %s | %s | %s | %j", (language, purpose, outcome, audience, features) => {
      const plan = planned(features, { purpose, outcome, audience });
      expect(plan.profile.locales).toEqual(["en"]);
      expect(gap(plan, "locales")).toMatchObject({ severity: "important" });
      expect(gap(plan, "locales")?.question).toContain(language);
    });
    it.each<[string, string, string, string, string[]]>([
      ["pl", "Office cleaning", "Zapytania", "Biura", ["Galeria", "FAQ"]],
      ["it", "Wine bar", "Prenotazioni", "Aziende", ["Menu", "FAQ"]],
    ])("leaves the brief in %s where one word shows it, and that is asked about: %s | %s | %s | %j", (language, purpose, outcome, audience, features) => {
      const plan = planned(features, { purpose, outcome, audience });
      expect(plan.profile.locales).toEqual([language]);
      expect(gap(plan, "locales")).toMatchObject({ severity: "important" });
    });
    it.each<[string, string, string, string, string[]]>([
      ["pl", "Wine bar", "Więcej klientów", "Kobiety", ["O nas", "Blog"]],
      ["de", "Car repairs", "Buchungen", "Familien", ["Galerie", "Preise"]],
    ])("is no reason to ask about a brief in %s that outweighs it: %s | %s | %s | %j", (language, purpose, outcome, audience, features) => {
      const plan = planned(features, { purpose, outcome, audience });
      expect(plan.profile.locales).toEqual([language]);
      expect(gap(plan, "locales")).not.toMatchObject({ severity: "important" });
    });
    it("stays English beside a word that only English has", () => {
      const plan = planned(["Prices", "Contact"], { purpose: "Office cleaning", outcome: "More enquiries", audience: "Offices in Kraków" });
      expect(plan.profile.locales).toEqual(["en"]);
      expect(gap(plan, "locales")).not.toMatchObject({ severity: "important" });
    });
  });

  it("a word that ordinary English has stands under English, whatever other language has it", () => {
    // "die" is not in the row: it is the German article first, and a brief of a website hardly has the English word.
    const ordinary = (
      "a about above account across after again age all along also always among an and another any are area around as ask at available away back bad bank bar base be beach because bed been before behind being " +
      "best better between big bill black blue board body book both bottom box brand bread bring brown build but buy by cafe cake call camp can car card care case cat chef child city class clean clear client close club " +
      "coach coat code cold colour come commander company cook cost could country course craft cream credit cup cut daily dance data date day deal deep design desk diet dinner do doctor dog done door doors down draft " +
      "drink drive dry due each early ease east eat edge else end enter even event ever every eye face fact fair fall family fan far farm fast few field file fill film find fine fire first fish fit five floor flow " +
      "food for form found four free fresh from front full fun game garage garden gas get gift give glass go gold good grand great green grill group grow guest guide hair half hall hand hard have head health hear heat help " +
      "her here high him his hold home hope horse host hot hotel hour house how human ice idea if in into iron is it its item job join just keep key kind kitchen know lab land lane large last late law lead learn " +
      "left legal lesson let level life lift light like line list live local long look low lunch made main make male man map mark market match material may meal mean meet men met middle mind mine modern money month more most move much " +
      "museum music must near need never new news next night no north not note now number of off office old on one open or order other our out over own pack page paint paper park part past pay people per person pet place " +
      "plan plant play plus point pool post power price print problem product public put quick quiet race rain range read ready real red rent repair rest rich ride right river road rock role roof room route run safe sale salon same " +
      "sauna save school sea seat second see self sell send sense set seven shape she shop short show side sign simple single site six size skin small so soap soft some son song soon sort sound south space spa sport spring staff stage stand " +
      "star start stay step still stone stop store story street strong student studio such summer sun sure table take talk tall tax tea team test text than that the their them then there these they thing this three tie time to today tone too top tour toward " +
      "town trade train travel tree trip true try turn two type under until up upon us use value van version very via vice view visit voice wait walk wall want war warm was water way we wear web week well west what wheel when where which white who " +
      "why wide wife will win wind window wine winter with woman wood word work world would write year yes yet you young your zone"
    ).split(" ");
    const foreign = ordinary.filter((word) => languageSigns(word).some(({ languages }) => !languages.includes("en")));
    expect(foreign).toEqual([]);
  });

  it("one such word in a wish of an English site leaves its title English", () => {
    const wishes = ["Print version", "Mobile app version", "Client list", "Garage door quotes", "Craft ale list", "Male grooming", "Over 60s club", "Over-the-counter medicines", "Boutique hotel guide", "Co-op board minutes", "Tone of voice guide", "Au pair matching", "Tai chi planner", "Le Mans results"];
    const titles = planned(wishes).site.pages.flatMap(({ versions }) => versions.map(({ title }) => title));
    expect(titles).toEqual(expect.arrayContaining(wishes));
    expect(titles).not.toContain(null);
  });

  it("a wish that is in another language keeps its title open", () => {
    for (const wish of ["Panier de saison", "Regulamin zwrotów", "Unsere Werkstatt"]) {
      expect(planned(["About us", "Opening hours", wish]).site.pages.flatMap(({ versions }) => versions.map(({ title }) => title)), wish).toContain(null);
    }
  });

  // The one short word that is known is no borrowed one: nothing beside it is in the language of the site.
  it.each(["El equipo", "Das Team", "Nos produits", "Nos prix", "Nos photos", "Mes photos", "La carte", "Le menu", "Das Restaurant", "Over ons", "Il menu"])("%s: nor is a short article taken for a borrowed word", (wish) => {
    for (const others of [["About us", "Opening hours", "Prices"], ["O nas", "Godziny otwarcia", "Cennik"]]) {
      const titles = planned([...others, wish]).site.pages.flatMap(({ versions }) => versions.map(({ title }) => title));
      expect(titles).toContain(null);
      expect(titles).not.toContain(wish);
    }
  });

  it.each<[string[], string[], Told]>([
    [["About us", "Opening hours", "Prices"], ["Al dente cooking class", "Los Angeles office", "Tour de France travel"], {}],
    [["O nas", "Godziny otwarcia", "Cennik"], ["Restauracja Le Petit", "Zapisy au pair"], { locales: ["pl"] }],
  ])("beside %j a word that is really borrowed leaves the title in the language of the site", (others, wishes, told) => {
    expect(planned([...others, ...wishes], told).site.pages.flatMap(({ versions }) => versions.map(({ title }) => title))).toEqual(expect.arrayContaining(wishes));
  });
});

describe("wishes about a language that no rule may pass over", () => {
  it.each<[string, Told, string]>([
    ["Translation of texts from English to Polish", { purpose: "Hotel in Kraków", industry: "hotel" }, "Polish"],
    ["Translations from Polish into German and English", { purpose: "Hotel in Kraków", industry: "hotel" }, "German"],
    ["Tłumaczenie tekstów na niemiecki", { purpose: "Strona hotelu", outcome: "Więcej rezerwacji", audience: "Rodziny" }, "German"],
    ["Tłumaczenie tekstów z polskiego na angielski", { purpose: "Strona hotelu", outcome: "Więcej rezerwacji", audience: "Rodziny" }, "English"],
    ["Website: Polish, English", {}, "Polish"],
    ["Website (Polish, English)", {}, "Polish"],
    ["Website Polish/English", {}, "Polish"],
    ["All content in Polish and English", {}, "Polish"],
    ["Everything in English and Polish", {}, "Polish"],
    ["Main language Polish, second English", {}, "Polish"],
    ["English first, German in phase two", {}, "German"],
    ["AR version", {}, "Arabic"],
  ])("%s is asked about", (feature, told, language) => {
    const plan = planned(["About us", feature], told);
    expect(plan.profile.locales).toHaveLength(1);
    expect(gap(plan, "locales")).toMatchObject({ severity: "important" });
    expect(gap(plan, "locales")?.question).toMatch(new RegExp(`"${feature.replace(/[\\()]/g, "\\$&")}" may ask for [^.]*${language}`));
  });

  it.each(["Books in Polish", "Guided tours in German", "All guided tours in German", "Every menu in German", "Only Polish cuisine", "German courses", "Kurs: język angielski", "First aid course", "Content strategy"])("%s is none", (feature) => {
    expect(gap(planned(["About us", feature]), "locales")).not.toMatchObject({ severity: "important" });
  });

  it.each([
    "Content writing in English and German", "Content marketing in German", "Exhibition texts in Polish", "Text messages in Polish", "Song texts in Italian", "Texts by local poets in Polish", "Texts for exhibitions in Polish",
    "SEO content in Polish", "Subtitled content in French",
  ])("%s: what is written or shown for somebody gives the site no language", (feature) => {
    expect(gap(planned(["About us", feature]), "locales")).not.toMatchObject({ severity: "important" });
  });
  it.each(["Teksty reklamowe po angielsku", "Teksty piosenek po angielsku", "Teksty wystawy po angielsku", "Tworzenie treści po niemiecku", "Teksty na zamówienie po niemiecku"])("%s: nor does it in Polish", (feature) => {
    expect(gap(planned(["O nas", feature], { purpose: "Strona agencji", outcome: "Więcej klientów", audience: "Firmy" }), "locales")).not.toMatchObject({ severity: "important" });
  });
  it.each([
    "Everything has to be in German and English", "All content has to be in German and English", "Content needs to be in German and English", "All content of the platform in German and English", "All content of the shop in German",
    "Content of the app in German", "All content provided in German and English", "All text content in English and Spanish", "Page content in English and German", "Complete content in German", "Everything on it written in German",
  ])("%s: nor is it passed over how the texts of the site are called", (feature) => {
    expect(gap(planned(["About us", feature]), "locales")).toMatchObject({ severity: "important" });
  });
  it.each([
    "Całość powinna być po niemiecku", "Wszystko powinno być po niemiecku", "Wszystkie teksty powinny być po niemiecku", "Treści na wszystkich podstronach po niemiecku", "Cała treść portalu po niemiecku",
    "Cała treść sklepu po niemiecku i angielsku", "Całość sklepu po niemiecku", "Pełna treść po niemiecku", "Teksty na www po angielsku", "Całość ma być po niemiecku",
  ])("%s: nor in Polish", (feature) => {
    expect(gap(planned(["O nas", feature], { purpose: "Strona firmowa", outcome: "Więcej klientów", audience: "Firmy" }), "locales")).toMatchObject({ severity: "important" });
  });
  it.each(["Content of the website in English and German", "Everything available in German", "All our texts in Welsh and English", "Texts for the website in Polish"])("%s: the texts of the site itself do", (feature) => {
    expect(gap(planned(["About us", feature]), "locales")).toMatchObject({ severity: "important" });
  });

  it.each<[string, Told, string[]]>([
    ["Second language: Spanish", { purpose: "Primary school" }, ["en", "es"]],
    ["Drugi język: niemiecki", { purpose: "Strona szkoły", outcome: "Więcej zapisów", audience: "Rodzice" }, ["pl", "de"]],
  ])("%s is planned, and the plan says that it may be a subject", (feature, told, locales) => {
    const plan = planned([feature], told);
    expect(plan.profile.locales).toEqual(locales);
    expect(gap(plan, "locales")).toMatchObject({ severity: "important", question: expect.stringContaining("may be a subject that is taught") as string });
  });

  it.each<[string, string]>([
    ["Client portal only in German", "German"],
    ["Careers and FAQ only in German", "German"],
    ["Loan calculator only in Polish", "Polish"],
  ])("%s, on a site in English, names a language that the site does not have", (feature, language) => {
    expect(gap(planned(["About us", feature], { locales: ["en"] }), "page-languages")).toMatchObject({
      severity: "important",
      question: expect.stringContaining(`"${feature}" names ${language}, which the site does not have`) as string,
    });
  });

  it.each<[string, string[]]>([
    ["Strona także po angielsku", ["pl", "en"]],
    ["Strona również po niemiecku", ["pl", "de"]],
    ["Strona internetowa także po angielsku", ["pl", "en"]],
    ["Strona dostępna też po angielsku", ["pl", "en"]],
    ["Strona także po angielsku i niemiecku", ["pl", "en", "de"]],
    ["Website also in German", ["en", "de"]],
  ])("%s is the whole site and no question about a page", (feature, locales) => {
    const plan = planned([feature], locales[0] === "pl" ? { purpose: "Strona gabinetu", outcome: "Więcej wizyt", audience: "Rodziny" } : {});
    expect(plan.profile.locales).toEqual(locales);
    expect(gap(plan, "page-languages")).toBeUndefined();
  });

  it.each(["Dokumenty do pobrania (PL)", "Do pobrania (PL)", "Wolontariat (PL)", "Photo gallery (PL)", "Online booking (EN)"])("%s: the code is asked about and changes nothing", (feature) => {
    const [plan, bare] = [feature, feature.replace(/ \(..\)$/, "")].map((wish) => planned(["About us", wish], { locales: ["pl", "en"] }));
    expect(gap(plan!, "page-languages")?.question).toContain(`"${feature}"`);
    expect(gap(bare!, "page-languages")).toBeUndefined();
    expect(plan!.site.pages.map(({ versions }) => versions.map(({ locale }) => locale))).toEqual(bare!.site.pages.map(({ versions }) => versions.map(({ locale }) => locale)));
  });

  it.each(["Photo gallery (UK)", "Photo gallery (PL/EN)", "Online booking (24/7)", "Photo gallery (HD)"])("%s names no language that is left out", (feature) => {
    expect(gap(planned(["About us", feature], { locales: ["pl", "en"] }), "page-languages")).toBeUndefined();
  });
});

describe("the result of a payment", () => {
  it.each<[string[], string[]]>([
    [["O nas", "Sklep internetowy tylko po polsku", "Płatności online"], ["pl"]],
    [["O nas", "Sklep internetowy tylko po polsku", "Płatności kartą"], ["pl"]],
    [["About us", "Online shop only in English", "Stripe payments"], ["en"]],
    [["About us", "Online shop", "Stripe payments"], ["pl", "en"]],
  ])("%j: it has the languages of the shop", (features, languages) => {
    const plan = planned(features, { locales: ["pl", "en"] });
    expect(["shop", "checkout", "payment-result"].map((id) => languagesOf(plan, id))).toEqual([languages, languages, languages]);
  });

  it("has all of them together where each wish behind a page names another one", () => {
    const plan = planned(["About us", "Careers only in Polish", "Careers only in German"], { locales: ["pl", "en", "de"] });
    expect(languagesOf(plan, "careers")).toEqual(["pl", "de"]);
  });

  it("has those of each page where something is paid for", () => {
    const plan = planned(["About us", "Online shop only in English", "Donations only in Polish"], { locales: ["pl", "en"] });
    const paid = plan.site.pages.filter(({ id, blocks }) => id !== "payment-result" && blocks.some(({ kind }) => kind === "payment"));
    expect(paid.length).toBeGreaterThan(1);
    expect(languagesOf(plan, "payment-result")).toEqual(["pl", "en"]);
  });
});

describe("a refusal before a remark that something is welcome", () => {
  it.each<[string, string[], string[]]>([
    ["Online booking, no payments, nice to have", ["booking"], ["payments"]],
    ["Rezerwacja, bez płatności, mile widziana", ["booking"], ["payments"]],
    ["Katalog produktów, bez sklepu, opcjonalnie", [], ["e-commerce", "payments"]],
    ["Blog, no newsletter, optional", ["blog"], ["newsletter"]],
    ["Blog, bez newslettera, opcjonalnie", ["blog"], ["newsletter"]],
    ["Events page, no booking - nice to have", [], ["booking"]],
  ])("%s refuses what it refuses", (feature, wanted, refused) => {
    const capabilities = planned([feature]).features.flatMap((entry) => entry.capabilities);
    expect(capabilities).toEqual(expect.arrayContaining(wanted));
    expect(capabilities.filter((capability) => refused.includes(capability))).toEqual([]);
  });

  it.each<[string, string]>([
    ["Contact form not required, nice to have", "contact-form"],
    ["Contact form not needed, optional", "contact-form"],
    ["Contact form (not required, nice to have)", "contact-form"],
    ["Newsletter not necessary, optional", "newsletter"],
    ["Gallery - not required - nice to have", "gallery"],
    ["Blog not needed (nice to have)", "blog"],
    ["Not required: blog, nice to have", "blog"],
    ["Newsletter nie jest wymagany, mile widziany", "newsletter"],
    ["Formularz kontaktowy nie jest wymagany, mile widziany", "contact-form"],
    ["Mapa niepotrzebna, mile widziana", "maps"],
    ["Rezerwacja online nie jest wymagana - opcjonalna", "booking"],
    ["Shop: not needed, nice to have", "e-commerce"],
    ["Shop: not required, optional", "e-commerce"],
    ["Newsletter: not needed, nice to have", "newsletter"],
    ["Blog: not necessary, optional", "blog"],
    ["Sklep: niepotrzebny, opcjonalny", "e-commerce"],
    ["Newsletter: niepotrzebny, mile widziany", "newsletter"],
    ["Blog: nie jest wymagany, opcjonalnie", "blog"],
    ["Niepotrzebne: blog, mile widziane", "blog"],
    ["Niepotrzebny: newsletter, opcjonalnie", "newsletter"],
    ["Not needed: newsletter, optional", "newsletter"],
  ])("%s: a thing that is only not required is wanted", (feature, capability) => {
    expect(planned(["About us", feature]).features.flatMap((entry) => entry.capabilities)).toContain(capability);
  });
  it.each([
    "No contact form, nice to have", "We don't want a contact form, optional", "Contact form not required", "Contact form not wanted, nice to have", "Bez formularza kontaktowego, mile widziany", "Formularz kontaktowy nie jest wymagany",
    "Online booking, contact form not required, nice to have", "Rezerwacja, formularz kontaktowy niepotrzebny, mile widziana",
  ])("%s: any other refusal stays one", (feature) => {
    expect(planned(["About us", feature]).features.flatMap((entry) => entry.capabilities)).not.toContain("contact-form");
  });

  it.each<[string, string, string]>([
    ["Shop where registration is not required, optional", "e-commerce", "user-accounts"],
    ["Shop with registration not required, nice to have", "e-commerce", "user-accounts"],
    ["Guest checkout with account not required, optional", "e-commerce", "user-accounts"],
    ["Newsletter where login is not required, welcome", "newsletter", "user-accounts"],
    ["Donations with account not needed, optional", "payments", "user-accounts"],
    ["Online booking with deposit not required, nice to have", "booking", "payments"],
    ["Booking form where payment is not required, nice to have", "booking", "payments"],
    ["Sklep gdzie rejestracja nie jest wymagana, opcjonalnie", "e-commerce", "user-accounts"],
    ["Sklep w którym rejestracja nie jest wymagana, opcjonalnie", "e-commerce", "user-accounts"],
    ["Rezerwacja online gdzie zaliczka nie jest wymagana, mile widziana", "booking", "payments"],
  ])("%s: only %s is wanted, and the detail that is not required stays out", (feature, wanted, detail) => {
    const capabilities = planned(["About us", feature]).features.flatMap((entry) => entry.capabilities);
    expect(capabilities).toContain(wanted);
    expect(capabilities).not.toContain(detail);
  });
  it.each(["Not needed: newsletter, blog, optional", "Niepotrzebne: newsletter, blog, opcjonalnie", "Shop: not needed", "Niepotrzebne: blog"])("%s: a list and a plain refusal stay refused", (feature) => {
    expect(planned(["About us", feature]).features.flatMap((entry) => entry.capabilities)).toEqual([]);
  });

  it.each(["Price list, no shop, optional", "Grafik zajęć, bez zapisów, mile widziany", "No pets - welcome"])("%s: no title has the refused thing as a wanted one", (feature) => {
    const titles = planned(["About us", feature]).site.pages.flatMap(({ versions }) => versions.map(({ title }) => title ?? ""));
    expect(titles.filter((title) => /, shop|, zapisów|^pets/i.test(title))).toEqual([]);
  });
});

describe("the address of the old site (186)", () => {
  const accepted = (existingWebsite: string): boolean => validateBrief({ ...brief(["Contact form"]), business: { existingWebsite } }).ok;
  it.each([
    "http://localhost", "http://localhost:3000", "localhost", "https://LOCALHOST/", "http://app.localhost", "http://localhost.localdomain",
    "http://127.0.0.1", "127.0.0.1", "http://127.1", "http://2130706433", "http://0x7f.1", "http://0x7f000001", "http://0177.0.0.1", "http://0", "http://１２７.0.0.1", "http://127。0。0。1", "http://%31%32%37.0.0.1",
    "http://10.0.0.1", "http://172.16.0.1", "http://192.168.0.1:8080/index.html", "http://169.254.169.254/latest/meta-data", "http://100.64.0.1", "http://0.0.0.0",
    "http://[::1]", "http://[::]", "http://[fe80::1]", "http://[fd00::1]", "http://[::ffff:127.0.0.1]", "http://[::ffff:7f00:1]",
    // A public one as well: the site of a client has a name.
    "http://93.184.216.34", "http://[2606:2800:220:1::1]",
    "http://intranet", "http://printer.local", "http://shop.internal", "http://files.lan", "http://nas.home", "http://nas.home.arpa", "http://mail.corp", "http://Wiki.Intranet", "http://metadata.google.internal",
  ])("refuses %s", (address) => {
    expect(accepted(address)).toBe(false);
  });
  it.each([
    "https://www.fabrikam.example", "www.fabrikam.example", "fabrikam.example/oferta?x=1", "http://fabrikam.example:8080", "https://piekarnia-złoty-kłos.example", "https://xn--80ak6aa92e.xn--p1ai", "https://пекарня.укр",
    // Only the end of a name makes it a private one.
    "https://localhost.example", "https://local.example", "https://internal-doors.example", "https://127.fabrikam.example", "https://home.example", "https://1.fabrikam.example",
  ])("accepts %s", (address) => {
    expect(accepted(address)).toBe(true);
  });
  it("says what it wants", () => {
    const read = validateBrief({ ...brief(["Contact form"]), business: { existingWebsite: "http://127.1" } });
    expect(read.ok ? "" : read.pretty).toMatch(/public address of a website .*no IP address or name inside a network/);
  });
});

/**
 * The rules of words above are held here as rules, not wish by wish: each grid crosses wordings, so that a word added for one of them
 * shows what it does to its neighbours. Every grid names all of its failures at once.
 */
describe("what holds for every wording", () => {
  const asksAbout = (plan: ProjectPlan, ...ids: string[]): boolean => ids.some((id) => gap(plan, id)?.severity === "important");

  describe("the language of the brief is right, or the plan asks", () => {
    const TRADES = [
      "Office cleaning", "Wedding planner", "Insurance broker", "Travel agency", "Law firm", "Property rentals", "Wine bar", "Dog grooming", "Nail salon", "Bed and breakfast", "Car repairs", "Team building", "Event management", "Interior design",
      "Yoga studio", "Coffee shop", "Barber shop", "Escape room", "Food truck", "Arts and crafts", "Boutique hotel", "Client portal",
    ];
    /** Goal, audience and wishes as clients write them, with diacritics and without; everyday words that no table knows are among them. */
    const RESTS: Readonly<Record<string, readonly [string, string, string[]][]>> = {
      pl: [["Więcej zleceń", "Pary młode", ["Usługi", "Opinie"]], ["Wiecej zlecen", "Pary mlode", ["Uslugi", "Opinie"]], ["Telefony", "Firmy", ["Oferta", "Kontakt"]], ["Leady", "Deweloperzy", ["Realizacje", "Blog"]], ["Sprzedaz", "Rodziny", ["O nas", "Reviews", "Kontakt"]]],
      de: [["Mehr Anfragen", "Büros", ["Leistungen", "Kontakt"]], ["Auftraege", "Firmen", ["Ueber uns", "Referenzen"]], ["Buchungen", "Paare", ["Angebot", "Galerie"]], ["Bekanntheit", "Urlauber", ["Zimmer", "Lage", "Service"]], ["Anrufe", "Hausbesitzer", ["Preise", "Team", "Reviews"]]],
      fr: [["Plus de réservations", "Familles", ["À propos", "Galerie"]], ["Plus de reservations", "Familles", ["A propos", "Galerie"]], ["Demandes de devis", "Bureaux", ["Prestations", "Contact"]], ["Notoriete", "Vacanciers", ["Chambres", "Acces"]], ["Honoraires", "Clients", ["Services", "Contact"]]],
      es: [["Presupuestos", "Oficinas", ["Servicios", "Contacto"]], ["Más reservas", "Parejas", ["Galería", "Opiniones"]], ["Mas reservas", "Parejas", ["Galeria", "Opiniones"]], ["Ingresos", "Hoteles", ["Trabajos", "Blog"]], ["Alquileres", "Turistas", ["Habitaciones", "Reviews"]]],
      it: [["Preventivi", "Sposi", ["Servizi", "Contatti"]], ["Più clienti", "Privati", ["Chi siamo", "Galleria"]], ["Piu clienti", "Privati", ["Chi siamo", "Galleria"]], ["Telefonate", "Aziende", ["Offerta", "Recensioni"]], ["Noleggi", "Vacanzieri", ["Camere", "Reviews"]]],
      nl: [["Aanvragen", "Kantoren", ["Diensten", "Contact"]], ["Telefoontjes", "Huiseigenaren", ["Werkwijze", "Beoordelingen"]], ["Omzet", "Hotels", ["Projecten", "Blog"]], ["Meer klanten", "Bedrijven", ["Prijzen", "Reviews"]], ["Verhuringen", "Vakantiegangers", ["Kamers", "Reviews"]]],
      cs: [["Poptávky", "Firmy", ["Služby", "Kontakt"]], ["Poptavky", "Firmy", ["Sluzby", "Kontakt"]], ["Více rezervací", "Snoubenci", ["Ceník", "O nás"]], ["Vice rezervaci", "Snoubenci", ["Cenik", "O nas"]], ["Novi zaci", "Mladez", ["Rozvrh", "Prihlaska"]]],
      pt: [["Reservas diretas", "Turistas estrangeiros", ["Quartos", "Contactos"]], ["Reservas", "Casais", ["Casas", "Contacto"]], ["Mais marcações", "Famílias", ["Preços", "Sobre nós"]], ["Orcamentos", "Empresas", ["Servicos", "Contato"]], ["Matriculas", "Criancas", ["Horarios", "Reviews"]]],
      sk: [["Klienti", "Firmy", ["Sluzby", "Kontakt"]], ["Viac objednávok", "Rodiny", ["Cenník", "O nás"]], ["Rezervacie", "Rodiny", ["Izby", "Cennik"]], ["Dopyty", "Domacnosti", ["Realizacie", "Reviews"]]],
    };
    /** The same where the trade is named in the language as well, typed without diacritics, and most words are shared with a neighbour. */
    const AT_HOME: Readonly<Record<string, readonly [string, string, string, string[]][]>> = {
      pt: [["Alojamento local no Porto", "Reservas diretas", "Turistas estrangeiros", ["Quartos", "Contactos"]], ["Site para restaurante", "Reservas", "Clientes", ["Cardapio", "Contato"]], ["Hotel rural", "Reservas", "Casais", ["Quartos", "Atividades"]], ["Turismo rural", "Reservas", "Familias", ["Casas", "Contacto"]], ["Escola de musica", "Matriculas", "Criancas", ["Professores", "Mensalidades"]]],
      es: [["Hotel rural", "Reservas", "Parejas", ["Habitaciones", "Actividades"]], ["Restaurante", "Reservas", "Clientes", ["Carta", "Contacto"]], ["Turismo rural", "Reservas", "Familias", ["Casas", "Contacto"]], ["Academia de musica", "Matriculas", "Alumnos", ["Profesores", "Tarifas"]]],
      sk: [["Advokatska kancelaria", "Klienti", "Firmy", ["Sluzby", "Kontakt"]], ["Stolarstvo", "Objednavky", "Domacnosti", ["Realizacie", "Kontakt"]], ["Penzion v Tatrach", "Rezervacie", "Rodiny", ["Izby", "Cennik"]]],
      cs: [["Advokatni kancelar", "Klienti", "Firmy", ["Sluzby", "Kontakt"]], ["Truhlarstvi", "Poptavky", "Firmy", ["Sluzby", "Kontakt"]], ["Penzion", "Rezervace", "Rodiny", ["Pokoje", "Cenik"]]],
      sr: [["Stolarija", "Upiti", "Firme", ["Usluge", "Kontakt"]], ["Frizerski salon", "Zakazivanje", "Zene", ["Cene", "Galerija"]]],
      hr: [["Stolarija", "Upiti", "Firme", ["Usluge", "Kontakt"]], ["Odvjetnicki ured", "Klijenti", "Tvrtke", ["Usluge", "Kontakt"]]],
      pl: [["Kancelaria adwokacka", "Klienci", "Firmy", ["Uslugi", "Kontakt"]], ["Serwis rowerowy", "Klienci", "Rowerzysci", ["Cennik", "Kontakt"]], ["Hydraulik", "Telefony", "Mieszkancy", ["Uslugi", "Cennik"]]],
    };
    /** The briefs that are planned in another language without an important question. */
    const silent = (language: string, briefs: readonly [string, string, string, string[]][], told: Told = {}): string[] =>
      briefs.flatMap(([purpose, outcome, audience, features]) => {
        const plan = planned(features, { ...told, purpose, outcome, audience });
        return plan.profile.locales[0] === language || asksAbout(plan, "locales") ? [] : [`${purpose} | ${outcome} | ${audience} | ${features.join(", ")}: ${plan.profile.locales.join()}`];
      });

    // In two halves, since each trade is planned with every rest of a language.
    const HALVES = [TRADES.slice(0, TRADES.length / 2), TRADES.slice(TRADES.length / 2)];
    it.each(Object.entries(RESTS).flatMap(([language, rests]) => HALVES.map((trades) => [language, trades[0], trades, rests] as const)))("%s: whatever trade is named in English, from %s on", (language, _, trades, rests) => {
      expect(silent(language, trades.flatMap((trade) => rests.map((rest): [string, string, string, string[]] => [trade, ...rest])))).toEqual([]);
    });
    it.each(Object.entries(AT_HOME))("%s: whatever a neighbour has of its words", (language, briefs) => {
      expect(silent(language, briefs)).toEqual([]);
    });
    it("nor do words that nobody knows make sure of a language that hardly any word shows", () => {
      const briefs = [["Forn de pa", "Comandes", "Veïns", ["Productes", "Contacte"]], ["Perruqueria", "Cites", "Dones", ["Serveis", "Preus"]], ["Panaderia", "Eskaerak", "Bezeroak", ["Produktuak", "Harremanak"]], ["Restorant", "Rezervime", "Familje", ["Menuja", "Kontakti"]]] as const;
      expect(briefs.filter(([purpose, outcome, audience, features]) => !asksAbout(planned([...features], { purpose, outcome, audience }), "locales"))).toEqual([]);
    });
    it("an industry in English says no more than such a purpose", () => {
      for (const [language, rests] of Object.entries(RESTS)) expect(silent(language, rests.map((rest) => ["Office cleaning", ...rest]), { industry: "cleaning company" })).toEqual([]);
    });
    it("nor does a word that English shares with the language of the rest", () => {
      expect(silent("cs", [["Portal pro cleny", "Mene telefonu", "Clenove", ["Prihlaseni", "Dokumenty"]], ["Portal pro rodice", "Mene e-mailu", "Rodice", ["Prihlaseni", "Kontakt"]], ["Portal pro zamestnance", "Mene papiru", "Zamestnanci", ["Dokumenty", "Kontakt"]]])).toEqual([]);
    });

    const ENGLISH: readonly [string, string, string, string[]][] = [
      ["Office cleaning", "More enquiries", "Offices", ["Services", "Contact"]], ["Wedding planner", "Bookings", "Couples", ["Prices", "Contact"]], ["Insurance broker", "Quotes", "Drivers", ["Quote form", "Documents"]],
      ["Yoga studio", "Bookings", "Beginners", ["Timetable", "Teachers"]], ["Coffee shop", "Footfall", "Locals", ["Menu", "Opening hours"]], ["Escape room", "Bookings", "Friends", ["Rooms", "Prices"]], ["Food truck", "Orders", "Office workers", ["Menu", "Where to find us"]],
      ["Pet hotel", "Bookings", "Dog owners", ["Rooms", "Gallery"]], ["Driving school", "New pupils", "Teenagers", ["Courses", "Prices"]], ["Tax advice", "Phone calls", "Freelancers", ["Services", "Contact"]], ["Nursery", "Enrolments", "Parents", ["Fees", "Our team"]],
      ["Bed and breakfast", "Direct bookings", "Walkers", ["Rooms", "Photo gallery"]], ["Website for a dental clinic", "More appointments", "Families", ["About us", "Contact form"]], ["Website for a charity", "Donations", "Donors", ["Projects", "Donate"]],
    ];
    it("a brief in plain English is English, and nobody is asked", () => {
      for (const told of [{}, { regions: ["United Kingdom"] }]) {
        for (const [purpose, outcome, audience, features] of ENGLISH) {
          const plan = planned(features, { ...told, purpose, outcome, audience });
          expect([purpose, plan.profile.locales, asksAbout(plan, "locales")]).toEqual([purpose, ["en"], false]);
        }
      }
    });
    it("English words that briefs of every language borrow prove no English", () => {
      const briefs: Readonly<Record<string, readonly string[]>> = {
        de: [
          "Coworking space | Mehr Mitglieder | Freelancer | Meeting rooms, Events, Preise",
          "Tattoo studio | Termine | Junge Leute | Artists, Aftercare, Anfahrt",
          "Fitness studio | Probetraining | Berufstaetige | Personal training, Workouts, Kurse",
          "Escape room | Buchungen | Firmenteams | Rooms, Gutscheine, Highlights",
          "Software startup | Demo Anfragen | Mittelstand | Features, Pricing, Karriere",
        ],
        nl: [
          "Bike shop | Meer verkoop | Fietsers | Bikes, Onderhoud, Merken",
          "Barber shop | Afspraken | Mannen | Haircuts, Prijzen, Team",
          "Wedding planner | Aanvragen | Bruidsparen | Weddings, Werkwijze, Reviews",
          "Food truck | Boekingen | Bedrijven | Menu, Catering, Agenda",
          "Yoga studio | Nieuwe leden | Beginners | Rooster, Docenten, Workshops",
        ],
        fr: [
          "Coffee shop | Plus de clients | Etudiants | Brunch, Carte, Horaires",
          "Escape game | Reservations | Entreprises | Rooms, Tarifs, Team building",
          "Barber shop | Rendez-vous | Hommes | Coupes, Tarifs, Shop",
          "Food truck | Commandes | Bureaux | Burgers, Menus, Planning",
          "Skate shop | Ventes | Jeunes | Boards, Wheels, Marques",
        ],
        pl: [
          "Escape room | Rezerwacje | Firmy | Pokoje, Vouchery, Highlights",
          "Barber shop | Wizyty | Mezczyzni | Haircuts, Cennik, Team",
          "Software house | Leady | Startupy | Case studies, Team, Kariera",
          "Food truck | Zamowienia | Imprezy | Burgers, Menu, Kontakt",
          "Pole dance studio | Zapisy | Kobiety | Classes, Grafik, Cennik",
        ],
        es: [
          "Surf school | Reservas | Turistas | Lessons, Tarifas, Camps",
          "Coffee shop | Mas ventas | Vecinos | Brunch, Carta, Horarios",
        ],
        it: [
          "Wine bar | Prenotazioni | Giovani | Wines, Eventi, Menu",
          "Escape room | Prenotazioni | Aziende | Rooms, Prezzi, Team building",
        ],
        sv: [
          "Coffee shop | Fler kunder | Studenter | Brunch, Meny, Events",
          "Bike shop | Forsaljning | Cyklister | Bikes, Verkstad, Service",
        ],
        da: [
          "Yoga studio | Flere medlemmer | Kvinder | Hold, Priser, Workshops",
        ],
        tr: [
          "Coffee shop | Siparis | Ogrenciler | Menu, Brunch, Iletisim",
        ],
      };
      const wrong = Object.entries(briefs).flatMap(([language, all]) =>
        all.filter((line) => {
          const [purpose = "", outcome = "", audience = "", features = ""] = line.split(" | ");
          const plan = planned(features.split(", "), { purpose, outcome, audience });
          return plan.profile.locales.join() !== language && !asksAbout(plan, "locales");
        }),
      );
      expect(wrong).toEqual([]);
    });
    /** The purposes of the briefs, one in each line as "purpose | goal | audience | wishes", that are not read as English without a question. */
    const doubted = (briefs: string): string[] =>
      briefs.trim().split("\n").flatMap((line) => {
        const [purpose = "", outcome = "", audience = "", features = ""] = line.split("|").map((part) => part.trim());
        const plan = planned(features.split(", "), { purpose, outcome, audience });
        return plan.profile.locales.join() !== "en" || asksAbout(plan, "locales") ? [purpose] : [];
      });
    it("a short brief whose words are everyday English is not doubted", () => {
      expect(doubted(`
        Church | Higher attendance | Newcomers to town | Service times, Sermons, Giving, Youth group
        Allotment society | Fewer emails | Plot holders | Waiting list, Rules, News
        Accountancy firm | Win new clients | Sole traders | Payroll, Bookkeeping, Tax returns
        Swimming school | Fill classes | Toddlers and parents | Levels, Pools, Term dates
        Software company | More demo requests | Finance teams at mid-sized firms | Pricing, Integrations, Documentation, Case studies`)).toEqual([]);
    });
    it("and of other short briefs in English, whatever their trade, at most seven of forty are", () => {
      // Written after the list of English words, and none was added to it for them: add none, or this measures nothing any more.
      const briefs = `
        Blacksmith | Bespoke orders | Interior decorators | Gates, Railings, Forge visits
        Optician | Eye test bookings | Spectacle wearers | Frames, Lenses, Branches
        Osteopath | New patients | Desk workers | Conditions, Fees, Find us
        Goldsmith | Engagement rings | Engaged couples | Rings, Gemstones, Repairs
        Ferry operator | Advance bookings | Islanders | Timetables, Fares, Vehicles
        Vineyard | Cellar door sales | Weekend tourists | Wines, Tours, Stay with us
        Beauty salon | Repeat visits | Local women | Nails, Waxing, Price list
        Kennels | Boarding bookings | Dog owners | Facilities, Rates, Vaccinations
        Tattoo studio | Deposits paid online | Young adults | Artists, Aftercare, Flash designs
        Piano tuner | Regular tunings | Schools and churches | Tuning, Restoration, Rates
        Locksmith | Night calls | Tenants | Locks, Safes, Call out charges
        Pest control | Emergency visits | Restaurants | Rats, Wasps, Contracts
        Greengrocer | Veg box subscribers | Local households | This week, Boxes, Delivery days
        Football academy | Trial places | Ambitious youngsters | Coaches, Trials, Fixtures
        Stately home | Garden visitors | Coach parties | House, Gardens, Tearoom
        Nail bar | Online bookings | Office workers | Colours, Gift cards, Prices
        Credit union | New savers | Low-paid workers | Savings, Loans, Join
        Stationery shop | Gift sales | Students | Pens, Notebooks, Wrapping
        Theatre company | Touring dates | Venue managers | Shows, Reviews, Technical rider
        Carpet fitter | Measuring visits | Landlords | Carpets, Vinyl, Underlay
        Bus museum | Open day visitors | Enthusiasts | Vehicles, Rides, Support us
        Yoga retreat | Longer bookings | Stressed executives | Rooms, Food, Schedule
        Structural engineer | Survey requests | Builders | Calculations, Loft conversions, Fees
        Cookery school | Gift vouchers | Food lovers | Courses, Chefs, Private groups
        Food bank | Donated goods | Local people in need | Referrals, What we need, Drop-off points
        Fencing supplier | Trade orders | Farmers | Posts, Panels, Delivery
        Barrister | Direct instructions | Solicitors | Expertise, Notable cases, Contact
        Lifeboat station | Regular giving | Coastal residents | Rescues, Crew, Shop
        Printing company | Repeat orders | Marketing departments | Leaflets, Business cards, Artwork guidelines
        Security firm | Site contracts | Event promoters | Door staff, Patrols, Accreditation
        Marquee hire | Summer weddings | Brides and planners | Marquees, Extras, Gallery
        Speech therapist | First assessments | Parents of toddlers | Stammering, Approach, Fees
        Cider maker | Pub accounts | Landlords | Ciders, Orchard, Where to buy
        Car valeting | Monthly plans | Company fleets | Packages, Extras, Reviews
        Quilting group | New members | Crafters | Workshops, Patterns, Exhibition
        Heating engineer | Boiler servicing plans | Older homeowners | Boilers, Servicing, Finance
        Charity for homeless veterans | More regular donors | People who care about former soldiers | Our work, Stories, Donate, Annual accounts
        Wholesaler of cleaning products | Online reorders | Hotels and care homes | Catalogue, Order again, Delivery information
        Architects specialising in listed buildings | Larger commissions | Owners of historic houses | Projects, Practice, Journal
        Family solicitors in a market town | Free first calls | People going through a separation | Divorce, Children, Money, Costs`;
      expect(doubted(briefs).slice(7)).toEqual([]);
    });
    it.each(["Netherlands", "Germany", "France", "Poland"])("an audience in %s makes no other language of it without a question", (region) => {
      const endings: [string, string, string, string[]][] = [["Team building", "Leads", "Managers", ["Pricing", "Contact"]], ["Mountain climbing", "Leads", "Climbers", ["Pricing", "Contact"]], ["Service client", "Clients", "Clients", ["Services", "Contact"]]];
      expect(silent("en", [...ENGLISH, ...endings], { regions: [region] })).toEqual([]);
      for (const [purpose, outcome, audience, features] of [...ENGLISH, ...endings]) expect([purpose, asksAbout(planned(features, { regions: [region], purpose, outcome, audience }), "locales")]).toEqual([purpose, true]);
      // An ending that English has as well is no reason to plan the site in Dutch.
      for (const [purpose, outcome, audience, features] of endings.slice(0, 2)) expect(planned(features, { regions: [region], purpose, outcome, audience }).profile.locales).toEqual(["en"]);
    });
  });

  describe("a language that the site lacks", () => {
    const POLISH: Told = { purpose: "Strona firmowa", outcome: "Więcej klientów", audience: "Firmy" };
    /** The wishes that are heard, or those that are not: the plan asks an important question, or the site has the language ("Content in German"). */
    const wishes = (features: readonly string[], told: Told, heard: boolean): string[] =>
      features.filter((feature) => {
        const plan = planned([told === POLISH ? "O nas" : "About us", feature], told);
        return (asksAbout(plan, "locales", "page-languages") || plan.profile.locales.join() !== (told === POLISH ? "pl" : "en")) === heard;
      });
    const cross = (wordings: readonly string[], behind: readonly string[]): string[] => wordings.flatMap((wording) => behind.map((end) => wording.replaceAll("*", end)));

    it("content in it is planned or asked about", () => {
      const wordings = [
        "Content *", "Texts and images *", "All of the content *", "Main content *", "Content fully *", "Content completely *", "All written content *", "Web content *", "All texts and menus *", "Content should all be *", "Homepage content *", "The same content *",
        "Content, *", "Content of every page *", "Content that our clients read about us *", "Content for tourists from abroad *", "Texts about our courses *", "Texts about songs *", "Marketing texts on our site *", "Legal texts *", "Product descriptions *", "Content and SEO *",
        "Texts we write ourselves *", "Our editor provides content *", "Content written by our editors *", "Information for advertisers *", "Safety instructions *", "User manuals *", "Photo captions *", "Press releases *", "Opening times *", "The part for investors *", "It must be readable *", "Guests should be able to read it *", "User interface and labels *", "Safety instructions * for visitors",
        "Information for patients *", "All pages *", "Everything about us *", "Website for our guests who come from abroad every summer *",
      ];
      expect(wishes([...cross(wordings, ["in German", "in Welsh", "in both English and German"]), "German content", "German language texts", "Texts should be German", "Please add German", "We also need German", "User interface Arabic and English"], {}, false)).toEqual([]);
    });
    it("nor is it passed over in Polish", () => {
      const wordings = [
        "Treść *", "Treść w całości *", "Treść wszystkich podstron *", "Treść każdej podstrony *", "Teksty i zdjęcia *", "Główne treści *", "Teksty oraz menu *", "Ta sama treść *", "Treść ma być w całości *", "Treść dla klientów z zagranicy *", "Teksty o naszych kursach *",
        "Zawartość *", "Cała zawartość *", "Podpisy pod zdjęciami *", "Instrukcje obsługi *", "Komunikaty *", "Teksty piszemy *", "Teksty piszemy sami *", "Treści przygotuje redakcja *", "Informacje dla reklamodawców *", "Dokumenty do pobrania *", "Godziny otwarcia *",
        "Teksty reklamowe na naszej stronie *", "Opisy produktów *", "Informacje dla pacjentów *", "Wszystkie podstrony *", "Całość *", "Wszystko oprócz bloga *",
      ];
      expect(wishes([...cross(wordings, ["po niemiecku", "po ukraińsku", "w języku niemieckim"]), "Niemieckie teksty", "Treść: niemiecki", "Potrzebujemy też niemieckiego", "Prosimy dodać niemiecki"], POLISH, false)).toEqual([]);
    });
    it("texts that are written or shown for others are none of the site", () => {
      const made = [
        "Content writing", "Content marketing", "Content creation", "SEO content", "Subtitled content", "Song texts", "Exhibition texts", "Texts for exhibitions", "Texts by local poets", "Text messages", "Advertising texts", "Writing texts for magazines", "Text analysis workshops", "Information evenings",
      ];
      expect(wishes([...made.map((name) => `${name} in German`), "Content about German cuisine", "German pottery"], {}, true)).toEqual([]);
      const polish = ["Teksty reklamowe", "Teksty piosenek", "Teksty wystawy", "Tworzenie treści", "Pisanie tekstów", "Teksty na zamówienie", "Treści marketingowe"];
      expect(wishes([...polish.map((name) => `${name} po niemiecku`), "Kuchnia niemiecka"], POLISH, true)).toEqual([]);
    });

    const PAGES = [
      "Restaurant menu", "Customer reviews", "Catalogue", "Class timetable", "Theatre programme", "Exhibition catalogue", "Job listings", "Property listings", "Forum", "E-learning platform", "Recipes", "Book reviews", "List of courses", "Tour descriptions", "City guide", "Event calendar",
      "Services", "Events", "Portfolio", "Delivery and returns", "Members area", "Loan calculator", "Online booking", "Newsletter", "Careers", "Glossary", "Sermon archive", "Workshops and price list",
      // Names that begin like Polish offers, that are about an offer, or that are shown on the site itself.
      "Film reviews", "Podcast archive", "Webinar library", "Marketing materials", "Ebook catalogue", "Kindergarten menu", "Debate club rules", "Coaching prices", "How to book lessons", "About our courses", "Virtual tour", "Company presentation", "Product presentation", "Video tutorials", "Film about our company", "Online exhibition", "Corporate film", "Slide show",
    ];
    it.each(["* only in German", "*, German only", "* available only in German", "Only in German: *", "* (only German)"])("a page or a function only in it is always asked about: %s", (wording) => {
      expect(wishes(cross([wording], PAGES), {}, false)).toEqual([]);
    });
    const POLISH_PAGES = [
      "Ogłoszenia", "Repertuar", "Platforma szkoleniowa", "Katalog wystawy", "Grafik zajęć", "Plany zajęć", "Opinie klientów", "Opinie o kursach", "Przepisy", "Karta dań", "Kalendarz wydarzeń", "Oferta", "Usługi", "Cennik", "Forum", "Strefa klienta", "Program teatru", "Lista kursów", "Baza szkoleń",
      "Wystawcy", "Kursy walut", "Gazetka promocyjna", "Tworzenie zamówienia", "Tworzenie konta", "Obsługa zwrotów", "Korekta danych", "Spacer wirtualny", "Wirtualne zwiedzanie", "Prezentacja firmy", "Film o firmie", "Filmy instruktażowe", "Pokaz slajdów", "Wystawa online",
      "Opisy wycieczek", "Archiwum kazań", "Słownik pojęć", "Rezerwacja online",
    ];
    it("nor is one passed over in Polish", () => {
      expect(wishes(cross(["* tylko po niemiecku", "* wyłącznie w języku niemieckim", "Tylko po niemiecku: *"], POLISH_PAGES), POLISH, false)).toEqual([]);
    });
    it("a function or a page in it is told of without an \"only\" as well", () => {
      expect(wishes(["Booking form", "Online booking", "Client portal", "Loan calculator", "Customer reviews", "Timetable"].map((name) => `${name} in German`), {}, false)).toEqual([]);
    });
    it("what is sold, taught, held or shown in it is no question", () => {
      const offered = [
        "Books", "Board game evenings", "Magazines", "Films", "Courses", "Yoga classes", "Lessons for children", "Private tuition", "Talks", "Public lectures", "Workshops", "Seminars and workshops", "Panel discussions", "Guided tours", "Guided tours of the old town", "Audio guide", "Mass", "Concerts", "Theatre plays",
        "Exhibitions", "Podcasts", "Therapy sessions", "Phone support", "Storytelling", "Church services", "Sunday services", "Funeral services", "Interpreting services", "Radio programmes", "Quizzes", "Wine tastings", "Legal advice", "Book club", "Online courses", "Weddings",
      ];
      expect(wishes(cross(["* only in German", "* in German", "*, German only"], offered), {}, true)).toEqual([]);
      const polish = ["Książki", "Nowe książki", "Czasopisma", "Filmy", "Kursy", "Lekcje dla dzieci", "Szkolenia", "Publiczne wykłady", "Warsztaty i seminaria", "Wycieczki", "Zwiedzanie z przewodnikiem", "Msze", "Koncerty", "Spektakle", "Wystawy", "Obsługa telefoniczna", "Panele dyskusyjne", "Gry planszowe", "Wsparcie telefoniczne", "Usługi notarialne", "Porady prawne", "Śluby", "Rekolekcje", "Kurs tańca", "Pokazy mody"];
      expect(wishes(cross(["* tylko po niemiecku", "* po niemiecku"], polish), POLISH, true)).toEqual([]);
    });
    it("nor is what is held in it, where no \"only\" speaks of its page", () => {
      expect(wishes(["Events in German", "Tours in German for groups", "Conversation evenings in German and English", "We need German lessons"], {}, true)).toEqual([]);
      expect(wishes(["Wydarzenia po niemiecku", "Zwiedzanie po niemiecku dla grup"], POLISH, true)).toEqual([]);
    });
    it("a language alone behind a page or a function may be the one it is in, and behind anything else it is what is offered", () => {
      const asks = (features: readonly string[], more: Partial<Parameters<typeof planned>[1]> = {}): string[] => features.filter((feature) => asksAbout(planned(["About us", feature], more), "page-languages"));
      const pages = ["Blog (German)", "Contact form (German)", "Blog: German", "Newsletter - German"];
      expect(asks(pages)).toEqual(pages);
      expect(asks(["Wine (German)", "Lessons (German)", "Church services (German)", "Courses: German, Spanish", "Cuisine: Italian, French"])).toEqual([]);
    });
    it("a translator's wishes name the languages of the work", () => {
      expect(wishes(["Contracts in German", "Certified documents in German"], { industry: "translation agency" }, true)).toEqual([]);
    });
    it("between a page and an offer the question takes no side", () => {
      for (const feature of ["Services only in German", "Services in German", "Forum only in German", "Repertuar tylko po niemiecku", "Company presentation in German"]) {
        expect([feature, gap(planned(["About us", feature]), "page-languages")?.question]).toEqual([feature, expect.stringMatching(/may mean the language of .*, and the site does not have German/)]);
      }
    });
  });

  describe("a refusal that is taken back brings back one thing", () => {
    const capabilities = (feature: string): string[] => normalizeFeatures([feature]).flatMap((entry) => entry.capabilities);
    /** What stands for "A, joined to B that is not required": the functions of the clause that A alone does not have. */
    const added = (pairs: readonly [string, string][], joins: readonly string[], ends: readonly string[]): string[] =>
      pairs.flatMap(([wanted, detail]) => {
        const own = capabilities(wanted);
        return joins.flatMap((join) => ends.map((end) => `${wanted}${join}${detail}${end}`)).filter((feature) => capabilities(feature).some((capability) => !own.includes(capability)));
      });
    const MARKS = [" / ", "/", " & ", " + ", ", ", "; ", ": ", " - ", " – ", " | ", " ("];

    it("in English", () => {
      const pairs: [string, string][] = [["Shop", "registration"], ["Online booking", "payment"], ["Blog", "newsletter"], ["FAQ", "blog"], ["Newsletter", "login"], ["Price calculator", "online booking"], ["Photo gallery", "newsletter"], ["Contact form", "online booking"], ["Our team", "blog"], ["Photo gallery of our work", "blog"], ["Online shop for spare parts", "live chat"], ["News", "newsletter"]];
      const words = ["but", "although", "though", "when", "if", "even if", "so", "as", "whose", "and", "or", "while", "unless", "because", "plus", "as well as", "where", "with", "without", "for which", "whether or not"].map((word) => ` ${word} `);
      expect(added(pairs, [...words, ...MARKS], [" not required, optional", " is not needed, nice to have", " not required, but nice to have", " unnecessary, optional"])).toEqual([]);
    });
    it("in Polish", () => {
      const pairs: [string, string][] = [["Sklep", "rejestracja"], ["Rezerwacja online", "zaliczka"], ["Blog", "newsletter"], ["Cennik", "rezerwacja online"], ["Galeria", "logowanie"], ["Zespół", "blog"], ["Galeria realizacji", "newsletter"], ["Blog o ogrodnictwie", "rezerwacja online"]];
      const words = ["ale", "lecz", "a", "choć", "gdy", "jeśli", "jeżeli", "bo", "i", "oraz", "lub", "chyba że", "gdzie", "z", "bez", "dla której", "w którym"].map((word) => ` ${word} `);
      expect(added(pairs, [...words, ...MARKS], [" nie jest wymagana, opcjonalnie", " niepotrzebna, mile widziana", " niepotrzebna, ale mile widziana"])).toEqual([]);
    });
    it("and a function that the refused reading still finds stays wanted", () => {
      for (const join of ["but", "although", "when", "if", "where", "/", "&"]) {
        expect([join, capabilities(`Online booking ${join} payment not required, optional`)]).toEqual([join, ["booking"]]);
        expect([join, capabilities(`Shop ${join} registration not required, optional`)]).toEqual([join, ["e-commerce", "payments"]]);
      }
    });
    it("alone it does come back", () => {
      for (const [thing, capability] of [["Contact form", "contact-form"], ["Online booking", "booking"], ["Blog", "blog"], ["Photo gallery", "gallery"], ["Newsletter", "newsletter"], ["Online shop", "e-commerce"]] as const) {
        for (const end of [" not required, optional", " is not needed, nice to have", " not required, but nice to have", " (not required, nice to have)", ": unnecessary, optional", ": not needed, but welcome", " - not needed, but nice to have"]) expect([`${thing}${end}`, capabilities(`${thing}${end}`)]).toEqual([`${thing}${end}`, expect.arrayContaining([capability])]);
      }
    });
    it("and so it does with any detail that it has", () => {
      const lost = (things: readonly (readonly [string, string])[], ends: readonly string[]): string[] =>
        things.flatMap(([thing, capability]) => ends.map((end) => `${thing}${end}`).filter((feature) => !(capabilities(feature) as string[]).includes(capability)));
      const things = [
        ["Photo gallery of our projects", "gallery"], ["Weekly newsletter", "newsletter"], ["Newsletter for parents", "newsletter"], ["Blog about gardening", "blog"], ["Recipe blog", "blog"], ["News and blog", "blog"], ["Blog where we share news", "blog"], ["Online shop for spare parts", "e-commerce"], ["Online payment by card", "payments"],
        ["Donation button", "payments"], ["WhatsApp chat", "live-chat"], ["Booking calendar", "booking"], ["Booking of tables for groups", "booking"], ["Property search", "search"], ["Login for members", "user-accounts"], ["Map of our branches", "maps"], ["Large interactive map with branches", "maps"], ["Product downloads", "file-downloads"],
      ] as const;
      expect(lost(things, [" not required, but nice to have", " is not necessary, but welcome", ": not needed, but welcome", " not required, nice to have", " (not needed, optional)"])).toEqual([]);
      const polish = [
        ["Galeria realizacji", "gallery"], ["Newsletter dla rodziców", "newsletter"], ["Blog o ogrodnictwie", "blog"], ["Sklep z częściami", "e-commerce"], ["Płatność online kartą", "payments"], ["Rezerwacja online dla grup", "booking"], ["Mapa naszych oddziałów", "maps"], ["Logowanie dla członków", "user-accounts"],
      ] as const;
      expect(lost(polish, [" nie jest wymagana, ale mile widziana", ": niepotrzebna, ale mile widziana", " nie jest potrzebna, mile widziana"])).toEqual([]);
    });
    it("a page comes back in the same way", () => {
      for (const [feature, id] of [["Customer reviews not required, but nice to have", "customer-reviews"], ["Careers: not needed, but welcome", "careers"], ["Event calendar not required, nice to have", "events"], ["Loan calculator not required, but welcome", "loan-calculator"]] as const) {
        expect(planned(["About us", feature]).site.pages.map((entry) => entry.id)).toContain(id);
      }
    });
  });
});

/** What the review of the rules above found: each of these was planned in silence. */
describe("what was planned in silence", () => {
  const important = (plan: ProjectPlan, ...ids: string[]): string => plan.gaps.filter(({ id, severity }) => ids.includes(id) && severity === "important").map(({ question }) => question).join(" ");
  /** The briefs, each as "purpose | goal | audience | wishes", that are planned in another language than `language` without the important question. */
  const silent = (language: string, briefs: readonly string[], regions?: string[]): string[] =>
    briefs.filter((line) => {
      const [purpose = "", outcome = "", audience = "", features = ""] = line.split(" | ");
      const plan = planned(features.split(", "), { purpose, outcome, audience, ...(regions && { regions }) });
      return plan.profile.locales[0] !== language && important(plan, "locales") === "";
    });

  describe("several things that are not required, but nice to have", () => {
    const FUNCTIONS = [["blog", "blog"], ["booking", "booking"], ["photo gallery", "gallery"], ["online shop", "e-commerce"], ["newsletter", "newsletter"], ["ticket sales", "e-commerce"], ["online ordering", "e-commerce"], ["contact form", "contact-form"]] as const;
    const ENDS = [" not required, but nice to have", " not necessary but welcome", " not needed, but nice to have", " not required, nice to have"];

    it("each is planned or quoted by an important question, and no title says that it is not required", () => {
      const failed: string[] = [];
      for (const first of ["Prices", "FAQ", "Testimonials", "Event calendar", "Menu", "Price list", "Blog", "Map"]) {
        for (const [thing, capability] of FUNCTIONS) {
          if (first.toLowerCase() === thing) continue;
          for (const join of [" and ", " or ", " with ", " / "]) {
            const feature = `${first}${join}${thing}${ENDS[(first.length + thing.length + join.length) % ENDS.length] ?? ""}`;
            const plan = planned(["About us", feature]);
            const asked = important(plan, "feature-parts-unplanned");
            if (!(plan.profile.capabilities as string[]).includes(capability) && !(asked.includes(feature) && asked.includes(`"${thing}"`))) failed.push(feature);
            if (plan.site.pages.some(({ versions }) => /not (?:required|necessary|needed)/.test(versions[0]?.title ?? ""))) failed.push(`title: ${feature}`);
          }
        }
      }
      expect(failed).toEqual([]);
    }, 30_000);
    it("in Polish, too", () => {
      const plan = planned(["O nas", "FAQ i blog niepotrzebne, ale mile widziane"], { purpose: "Strona firmowa", outcome: "Więcej klientów", audience: "Firmy" });
      expect(important(plan, "feature-parts-unplanned")).toContain('"blog"');
    });
    it("a list that names nothing else is asked about as a whole", () => {
      expect(important(planned(["About us", "Blog and newsletter not required, but nice to have"]), "feature-parts-unplanned")).toMatch(/also names "Blog", "newsletter"/);
    });
    it("a detail that is not required is no thing of a list", () => {
      expect(important(planned(["Shop where registration not required, optional"]), "feature-parts-unplanned")).toBe("");
    });
  });

  it("English names of pages do not make up for a goal and visitors in another language", () => {
    const told: Readonly<Record<string, readonly string[]>> = {
      pl: ["Klienci | Firmy", "Sprzedaz | Kobiety"], de: ["Mehr Kunden | Mittelstand", "Anmeldungen | Firmen", "Buchungen | Paare", "Verkäufe | Eigentümer", "Umsatz | Frauen", "Termine | Frauen"], nl: ["Omzet | Vrouwen", "Verkopen | Huiseigenaren"],
      da: ["Omsaetning | Kvinder"], tr: ["Satislar | Kadinlar"], hu: ["Tobb eladas | Nok"], cs: ["Trzby | Zeny"], ro: ["Vanzari | Femei"],
    };
    const trades = ["Agency", "SaaS platform", "Hotel", "Real Estate Agency", "Fashion store", "Nail Studio"];
    const wishes = ["Our work, About us, Contact form", "Pricing, Customer stories, Free trial", "Rooms, Meeting Rooms, Opening Hours", "Sale, New arrivals, Newsletter", "Services, Gift Cards, Gallery"];
    for (const [language, texts] of Object.entries(told)) {
      expect(silent(language, trades.flatMap((trade) => texts.flatMap((text) => wishes.map((names) => `${trade} | ${text} | ${names}`))))).toEqual([]);
    }
  }, 60_000);
  it("and a brief in plain English with such pages is still not asked about", () => {
    for (const line of ["Agency | Leads | Brands | Our work, About us, Contact form", "SaaS platform | Signups | Startups | Pricing, Customer stories, Free trial", "Fashion store | Sales | Women | New arrivals, Sale, Newsletter", "Website for our wine bar | Reservations | Locals | Menu, Events, Find us"]) {
      const [purpose = "", outcome = "", audience = "", features = ""] = line.split(" | ");
      expect([line, important(planned(features.split(", "), { purpose, outcome, audience }), "locales")]).toEqual([line, ""]);
    }
  });

  it("a language that is like a larger one is planned or asked about", () => {
    expect(silent("gl", [
      "Forno | Máis vendas | Familias | Reservas, Produtos, Contacto", "Páxina web dun forno | Máis pedidos | Familias do barrio | Os nosos produtos, Sobre nós, Contacto", "Escola de música | Alumnos | Familias | Cursos, Horarios, Contacto", "Tenda de roupa | Vendas | Mulleres | Catálogo, Envíos, Contacto",
      "Clínica dental | Citas | Familias | Servizos, Equipo, Prezos", "Concello | Información | Veciños | Novas, Trámites, Contacto", "Taller mecánico | Citas | Condutores | Servizos, Prezos, Contacto",
    ])).toEqual([]);
    expect(silent("af", ["Gastehuis | Meer besprekings | Toeriste | Kamers, Pryse, Kontak", "Webwerf vir ons bakkery | Meer bestellings | Gesinne | Produkte, Oor ons, Kontak"])).toEqual([]);
    expect(silent("af", ["Webwerf vir 'n gastehuis | Meer besprekings | Toeriste | Kamers, Pryse, Oor ons"], ["South Africa"])).toEqual([]);
    expect(silent("mr", ["बेकरीची वेबसाइट | अधिक ऑर्डर | कुटुंबे | आमच्याबद्दल, संपर्क", "रेस्तरां | ऑर्डर | कुटुंबे | मेनू, संपर्क"])).toEqual([]);
  });
  it("whatever the region of the audience is", () => {
    const spain = ["Spain"];
    expect(silent("ca", ["Casa rural | Reserves directes | Famílies | Habitacions, Preus, Activitats", "Fleca | Comandes | Famílies | Productes, Contacte"], spain)).toEqual([]);
    expect(silent("gl", ["Adega | Vendas | Turistas | Viños, Visitas, Contacto", "Avogados | Clientes | Empresas | Servizos, Equipo, Contacto", "Clínica dental | Citas | Familias | Servizos, Equipo, Prezos"], spain)).toEqual([]);
    expect(silent("eu", ["Jatetxea | Erreserbak | Familiak | Menua, Kontaktua"], spain)).toEqual([]);
    for (const line of ["Clínica dental | Citas | Familias | Servicios, Equipo, Precios", "Casa rural | Reservas | Familias | Habitaciones, Actividades, Contacto", "Despacho de abogados | Consultas | Empresas | Servicios, Equipo, Contacto", "Bodega | Ventas | Turistas | Vinos, Visitas, Contacto"]) {
      const [purpose = "", outcome = "", audience = "", features = ""] = line.split(" | ");
      const plan = planned(features.split(", "), { purpose, outcome, audience, regions: spain });
      expect([line, plan.profile.locales, important(plan, "locales")]).toEqual([line, ["es"], ""]);
    }
  });
  it("a French word with an accent is no loan word, unless English has it", () => {
    for (const regions of [undefined, ["Paris"], ["Belgium"]]) {
      expect(silent("fr", ["Dentiste | Patients | Résidents | Services, Contact, Urgences", "Garage automobile | Clients | Résidents | Services, Contact, Photos", "Conciergerie | Clients | Résidents | Services, Contact", "Accountant | Clients | Indépendants | Services, Contact"], regions)).toEqual([]);
    }
    expect(planned(["Menu", "Opening hours"], { purpose: "Café", outcome: "More bookings", audience: "Locals" }).profile.locales).toEqual(["en"]);
  });

  describe("a language of the site that is said in another way", () => {
    const POLISH: Told = { purpose: "Strona firmowa", outcome: "Więcej klientów", audience: "Firmy" };
    /** The wishes that no important question about languages quotes. */
    const unheard = (features: readonly string[], told: Told = {}): string[] =>
      features.filter((feature) => !important(planned([told === POLISH ? "O nas" : "About us", feature], told), "locales", "page-languages").includes(feature.replace(/\.$/, "")));

    it("before the page, behind a change or a support, or in a list", () => {
      const names = ["page", "language page", "subpage", "landing page", "language option", "menu", "price list", "resources page"].map((name) => `German ${name}`);
      expect(unheard([
        ...names, "We would like a German page", "A German page for our guests", "German-language page", "Customers can switch to German", "Switch between English and German", "Option to change the language to German", "The website should support French", "Site needs to support Arabic",
        "Booking form has to be German", "Menu: English, German", "Menu – also German", "Menu EN + DE",
      ])).toEqual([]);
      expect(unheard(["Możliwość zmiany języka na angielski", "Przełączanie między polskim a angielskim", "Angielska oferta", "Angielski cennik", "Menu polsko-angielskie", "Menu: polski, angielski", "Menu PL i EN"], POLISH)).toEqual([]);
    });
    it("in the short forms that Polish has", () => {
      const wishes = ["Oferta w jęz. angielskim", "Oferta w j. angielskim", "Oferta w jęz. ang.", "Oferta po ang.", "Oferta (ang.)", "Cennik (niem.)", "Oferta (ang./niem.)"];
      expect(unheard(wishes, POLISH)).toEqual([]);
      expect(planned(["O nas", "Oferta w j. angielskim"], POLISH).site.pages.map(({ versions }) => versions[0]?.title)).not.toContain("Oferta w j");
      // What is taught stays what is taught.
      const taught = ["Kurs j. ang.", "Lekcje j. angielskiego", "Nauka jęz. niemieckiego"];
      expect(unheard(taught, POLISH)).toEqual(taught);
    });
    it("of a description, a recording, or what is said to be on the website", () => {
      expect(unheard(["Exhibition descriptions in Chinese", "Sermons in Polish on the website", "Recorded lectures in Spanish", "Video lessons in Spanish", "Free e-book in Spanish"])).toEqual([]);
      expect(unheard(["Opisy wystaw po angielsku", "Wykłady online po angielsku", "Filmy z ćwiczeniami po angielsku", "Kazania po angielsku na stronie"], POLISH)).toEqual([]);
      const offered = ["Online courses in German", "On-site courses in German", "Exhibitions in German", "Courses: German, Spanish"];
      expect(unheard(offered)).toEqual(offered);
    });
    it("in the purpose, the audience or the notes", () => {
      const asked = (told: Told, notes?: string): string => important(buildPlan({ ...brief(["About us"], told), ...(notes !== undefined && { notes }) }), "locales");
      for (const purpose of ["Website for our hotel in English and German", "Bilingual website for our hotel", "Website of a museum in three languages", "Strona hotelu po polsku i angielsku", "Dwujęzyczna strona hotelu", "Website unseres Hotels auf Deutsch und Englisch"]) expect(asked({ purpose })).toContain(purpose);
      expect(asked({ audience: "German tourists who need the site in German" })).toContain("need the site in German");
      for (const note of [
        "Please also add a German page for our guests.", "Half of our guests are German, so the price list should also be in German.", "All texts in English and German.", "We need a Spanish version later.", "The menu page should be available in French too.",
        "We need the site in German next year.", "Website in German before the summer.",
      ]) expect([note, asked({}, `We are open all year. ${note}`)]).toEqual([note, expect.stringContaining(note)]);
      expect(asked(POLISH, "Pracujemy cały rok. Cennik w jęz. ang. mile widziany.")).toContain('"Cennik w jęz. ang. mile widziany."');
    });
    it("and a language that is about something else brings no question", () => {
      const asked = (told: Told, notes = "We are open all year."): string => important(buildPlan({ ...brief(["About us"], told), notes }), "locales");
      for (const purpose of ["Website of a bilingual school", "Website of a German bakery", "Website for an Italian restaurant", "Website for holidays in Italian villas"]) expect([purpose, asked({ purpose, audience: "German tourists" })]).toEqual([purpose, ""]);
      for (const note of ["We teach German and Spanish.", "Our founder writes poems in German.", "The bakery was founded by a German family."]) expect([note, asked({}, note)]).toEqual([note, ""]);
    });
  });
});

/** What wider rules broke beside the wordings that they were made for: each wish here was read rightly before. */
describe("a rule stops at the wordings that it was made for", () => {
  const POLISH: Told = { purpose: "Strona firmowa", outcome: "Więcej klientów", audience: "Firmy" };
  const LANGUAGE_GAPS = ["locales", "page-languages"];
  const important = (plan: ProjectPlan, ...ids: string[]): string => plan.gaps.filter(({ id, severity }) => ids.includes(id) && severity === "important").map(({ question }) => question).join(" ");
  const titles = (plan: ProjectPlan): (string | null)[] => plan.site.pages.map(({ versions }) => versions[0]?.title ?? null);
  /** The plan of "purpose | goal | audience | wishes". */
  const told = (line: string, more: Told = {}): ProjectPlan => {
    const [purpose = "", outcome = "", audience = "", features = ""] = line.split(" | ");
    return planned(features.split(", "), { purpose, outcome, audience, ...more });
  };
  /** The wishes that have no page called by their own words. */
  const renamed = (wishes: readonly string[], more: Told = {}): string[] => wishes.filter((wish) => !titles(planned([more === POLISH ? "O nas" : "About us", wish], more)).includes(wish));

  it("a page about what is not required is called so", () => {
    expect(renamed(["Referral not required", "Free trial, credit card not required", "When a building permit is not required", "Services where a referral is not needed"])).toEqual([]);
    expect(renamed(["Badania, do których skierowanie nie jest potrzebne", "Dzień otwarty, zapisy niewymagane", "Przedpłata niewymagana"], POLISH)).toEqual([]);
    expect(titles(planned(["About us", "Volunteering. Experience not required, but welcome"]))).toContain("Volunteering. Experience not required");
    expect(titles(planned(["About us", "Volunteering (experience not required, but welcome)"]))).toContain("Volunteering (experience not required)");
    // Only a remark that takes the refusal back leaves the thing alone.
    expect(titles(planned(["About us", "Menu (PDF) not required, but nice to have"]))).toContain("Menu");
  });
  it("short forms that are no language stay as they are, and bring no question", () => {
    const wishes = ["Tryb ciemny (wł./wył.)", "Dźwięk w tle (wył./wł.)", "Kontakt do właściciela (wł.)", "Zespół: Anna Nowak (wł.), Jan Kos (dyr.)", "Wina wł. i hiszp.", "Pierogi ros. i niem.", "Kominki (prod. niem.)"];
    expect(renamed(wishes, POLISH)).toEqual([]);
    expect(wishes.filter((wish) => important(planned(["O nas", wish], POLISH), ...LANGUAGE_GAPS) !== "")).toEqual([]);
    // Those that are one are read, and the title keeps them.
    expect(renamed(["Oferta w jęz. angielskim", "Oferta w j. angielskim", "Oferta w jęz. ang.", "Oferta po ang."], POLISH)).toEqual([]);
    expect(titles(planned(["O nas", "Chcemy jęz. ang. na stronie"], POLISH))).toContain("Jęz. ang. na stronie");
  });
  it("a first name before a surname that is also a language is no \"język\"", () => {
    expect(renamed(["Photos by J. English", "Paintings by J. Polish and M. German", "Interview with J. French", "Meet Dr. J. German"])).toEqual([]);
    expect(renamed(["Biuro przy ul. J. Polskiego"], POLISH)).toEqual([]);
  });

  it("a French team has its page, and an English site its loan words", () => {
    for (const line of ["Site internet d'un cabinet dentaire à Lyon | Plus de rendez-vous | Familles du quartier | Notre équipe, Activités, École, Références", "Site internet d'un cabinet dentaire à Lyon | Plus de rendez-vous | Familles du quartier | Équipe", "Cabinet d'avocats | Plus de clients | Entreprises | Domaines d'expertise, Équipe, Honoraires"]) {
      const plan = told(line, { regions: ["France"] });
      expect([line, plan.profile.locales, titles(plan), important(plan, "locales")]).toEqual([line, ["fr"], expect.arrayContaining((line.split(" | ")[3] ?? "").split(", ")), ""]);
    }
    expect(titles(told("Cabinet comptable | Plus de clients | Entreprises | Équipe, Honoraires, Contact", { regions: ["France"] }))).toEqual(expect.arrayContaining(["Équipe", "Honoraires"]));
    expect(planned(["Equipe"], { purpose: "Clínica dentária", outcome: "Mais marcações", audience: "Famílias" }).profile.locales).toEqual(["pt"]);
    expect(renamed(["Lamé dresses", "Attaché programme"])).toEqual([]);
    expect(important(told("Fashion store | Sales | Women | Décolleté tops, Appliqué, Newsletter"), "locales")).toBe("");
  });
  it("the rooms of a Polish hotel have their name", () => {
    for (const [line, regions] of [["Strona internetowa pensjonatu | Więcej rezerwacji | Rodziny z dziećmi | Pokoje, Atrakcje, Restauracja, Cennik, Kontakt"], ["Strona hotelu | Więcej gości | Turyści i firmy | Pokoje, Sala konferencyjna, Kontakt", ["Poland"]], ["Hotel | Rezerwacje | Turyści | Pokoje, Cennik, Restauracja", ["Poland"]]] as [string, string[]?][]) {
      expect([line, titles(told(line, { ...(regions && { regions }) }))]).toEqual([line, expect.arrayContaining(["Pokoje"])]);
    }
    expect(told("Penzion | Více rezervací | Rodiny | Pokoje, Ceník, Kontakt").profile.locales).toEqual(["cs"]);
  });
  it("a plain brief in the language of its country is not asked about", () => {
    const briefs: Readonly<Record<string, readonly string[]>> = {
      Germany: ["Weingut | Mehr Weinverkäufe | Weinliebhaber | Weine, Weinproben, Hofladen", "Kinderarztpraxis | Weniger Anrufe | Eltern | Sprechzeiten, Impfungen, Notdienst"],
      Italy: ["Palestra | Più iscritti | Giovani | Corsi, Abbonamenti, Orari"],
      Sweden: ["Frisörsalong | Fler bokningar | Kvinnor | Behandlingar, Priser, Kontakt"],
    };
    for (const [region, lines] of Object.entries(briefs)) expect(lines.filter((line) => important(told(line, { regions: [region] }), "locales") !== "")).toEqual([]);
  });

  it("the languages that people learn, work or are served in are none of the site", () => {
    const asked = (more: Told, notes?: string): string => important(buildPlan({ ...brief([more.purpose === POLISH.purpose ? "O nas" : more.regions === undefined ? "About us" : "Über uns"], more), ...(notes !== undefined && { notes }) }), "locales");
    for (const audience of ["Adults who need to work in German", "Students who want to study in German", "People who must sit an exam in Spanish", "Firms that need customer service in German", "Adults who need German"]) expect([audience, asked({ audience })]).toEqual([audience, ""]);
    expect(asked({ outcome: "More people who want to speak in German" })).toBe("");
    expect(asked({ ...POLISH, audience: "Cudzoziemcy, którzy potrzebują obsługi po angielsku" })).toBe("");
    expect(asked({ purpose: "Sprachschule", outcome: "Mehr Anmeldungen", audience: "Erwachsene, die auf Englisch arbeiten", regions: ["Germany"] })).toBe("");
    for (const note of ["Students want to pass exams in Spanish.", "We want to speak in German with our guests.", "The cheese must be French."]) expect([note, asked({}, note)]).toEqual([note, ""]);
    // Whoever gives the languages of the site has answered the question.
    expect(asked({ locales: ["en"] }, "Please also add a German page for our guests.")).toBe("");
  });
  it("nor are the languages of a business", () => {
    const quoted = (purposes: readonly string[]): string[] => purposes.filter((purpose) => important(planned(["About us"], { purpose }), "locales").includes("a site in several languages"));
    expect(quoted(["Website for a school with lessons in two languages", "Website with books in many languages", "Website for a choir singing in many languages", "Strona teatru grającego w dwóch językach", "Strona dwujęzycznego przedszkola", "Strona o książkach w wielu językach", "Bilingual school website"])).toEqual([]);
    const several = ["Website of a museum in three languages", "Website for Hotel Royal in two languages", "Bilingual hotel website", "Strona hotelu w dwóch językach", "Strona internetowa dla muzeum miejskiego w trzech językach", "Dwujęzyczna strona hotelu", "Strona dwujęzyczna"];
    expect(quoted(several)).toEqual(several);
  });
  it("nor is where goods come from, or what two nations have together", () => {
    const asked = (wishes: readonly string[], more: Told = {}): string[] => wishes.filter((wish) => important(planned([more === POLISH ? "O nas" : "About us", wish], more), ...LANGUAGE_GAPS) !== "");
    expect(asked(["Przyjaźń polsko-niemiecka", "Wymiana polsko-ukraińska", "Historia stosunków polsko-czeskich", "Historia polsko-czeska", "Pogranicze polsko-czeskie", "Kuchnia polsko-włoska", "Sery muszą być francuskie"], POLISH)).toEqual([]);
    expect(asked(["Cheese must be French", "Massage should be Thai"])).toEqual([]);
    const pages = ["Menu polsko-angielskie", "Oferta polsko-angielska", "Cennik polsko-angielski"];
    expect(asked(pages, POLISH)).toEqual(pages);
    expect(asked(["Price list must be German"])).toEqual(["Price list must be German"]);
  });

  it("a list that is not required but nice to have keeps its page, and the rest is asked about", () => {
    const parts = (features: string[]): [(string | null)[], string] => {
      const plan = planned(features);
      return [titles(plan), important(plan, "feature-parts-unplanned")];
    };
    const [pages, open] = parts(["About us", "FAQ, blog and newsletter are not required, but nice to have"]);
    expect(pages).toContain("FAQ");
    expect(open).toMatch(/also names "blog", "newsletter",/);
    const [events, news] = parts(["Events", "Events and news not required, but nice to have"]);
    expect(events.filter((title) => /event/i.test(title ?? ""))).toEqual(["Events"]);
    expect(news).toMatch(/also names "news",/);
    expect(parts(["About us", "FAQ and blog not required, but nice to have"])[1]).toMatch(/also names "FAQ", "blog",/);
    expect(parts(["About us", "Testimonials, team and blog not required, but nice to have"])[1]).toMatch(/also names "team", "blog",/);
  });
  it("what is welcome in a sentence of its own is planned, and behind another thing it is asked about", () => {
    const reads = (wish: string): [string[], string] => {
      const plan = planned([wish]);
      return [plan.profile.capabilities, important(plan, "feature-parts-unplanned")];
    };
    for (const [wish, capabilities] of [
      ["We want an online shop. Blog not required, but nice to have", ["e-commerce", "blog"]], ["Gallery. Online booking not necessary, but welcome", ["gallery", "booking"]], ["We need a contact form. A blog is not required but would be nice to have", ["contact-form", "blog"]],
    ] as const) expect([wish, ...reads(wish)]).toEqual([wish, expect.arrayContaining([...capabilities]), ""]);
    for (const [wish, thing] of [["Online shop (newsletter not required, but nice to have)", "newsletter"], ["Online shop, a blog is not required but welcome", "blog"], ["Services: blog not required, but nice to have", "blog"]] as const) {
      const [capabilities, question] = reads(wish);
      expect([wish, capabilities.includes(thing), question]).toEqual([wish, false, expect.stringContaining(`also names "${thing}"`)]);
    }
  });

  it("a page keeps its place where something behind it is welcome, and that is asked about", () => {
    for (const [wish, title, thing] of [
      ["Services. Appointments not necessary, but welcome", "Services", "Appointments"], ["Prices. Online booking not required, but nice to have", "Prices", "Online booking"], ["About us. Blog not required, but nice to have", "About us", "Blog"],
      ["Menu. Online ordering not needed, but nice to have", "Menu", "Online ordering"], ["Oferta. Sklep internetowy nie jest wymagany, ale mile widziany", "Oferta", "Sklep internetowy"],
    ] as const) {
      const plan = planned([wish], title === "Oferta" ? { purpose: "Strona firmowa", outcome: "Więcej klientów", audience: "Firmy" } : {});
      expect([wish, titles(plan).includes(title), plan.profile.capabilities, important(plan, "feature-parts-unplanned")]).toEqual([wish, true, [], expect.stringContaining(`also names "${thing}"`)]);
    }
    // What is asked of people is no part of a site: the title says it, and nothing is asked.
    const jobs = planned(["Volunteering. Experience not required, but welcome"]);
    expect([titles(jobs).includes("Volunteering. Experience not required"), important(jobs, "feature-parts-unplanned")]).toEqual([true, ""]);
  });
  it("a plain brief in the language of its country is not doubted, and one without a country only where hardly any word is known", () => {
    const asked = (line: string, regions?: string[]): string => {
      const [purpose = "", outcome = "", audience = "", features = ""] = line.split(" | ");
      return important(planned(features.split(", "), { purpose, outcome, audience, ...(regions && { regions }) }), "locales");
    };
    expect(asked("Orchestra | Season tickets | Concert goers | Season, Musicians, Education, Support us, Press", ["United Kingdom"])).toBe("");
    expect(asked("Bodega | Venta de vinos | Aficionados al vino | Vinos, Visitas, Tienda, Historia", ["Spain"])).toBe("");
    for (const line of [
      "Gasthof Krone | Mehr Reservierungen | Wanderer und Familien | Speisekarte, Tisch reservieren, Zimmer, Hochzeiten, Anfahrt", "Cabinet d'avocats | Nouveaux clients | Entreprises | L'équipe, Domaines, Honoraires, Prendre rendez-vous, Actualités",
      "Bilverkstad | Fler kunder | Bilägare | Tjänster, Priser, Boka tid, Kontakt", "Leipomo | Lisää tilauksia | Perheet | Leivät, Kakut, Tilaa, Aukioloajat",
    ]) expect([line, asked(line)]).toEqual([line, ""]);
  });
  it("what is available in a language beside the site is no language of the site", () => {
    const quoted = (told: Told & { notes?: string }): string => {
      const { notes, ...more } = told;
      return important(buildPlan({ ...brief(["About us"], more), ...(notes !== undefined && { notes }) }), "locales");
    };
    for (const notes of ["Interpreters are available in Urdu and Punjabi.", "Audio guides are available in Chinese.", "Audioprzewodniki są dostępne po angielsku."]) expect([notes, quoted({ notes })]).toEqual([notes, ""]);
    for (const notes of ["Texts on the site are available in Polish too.", "The website should be available in Polish as well.", "The menu needs to be translated into French."]) expect(quoted({ notes })).toContain(notes);
    expect(quoted({ audience: "Immigrants who need a page in Spanish" })).toContain("Immigrants who need a page in Spanish");
  });

  it("every word of a title stands in the wishes, unless it is a usual name of the engine", () => {
    for (const wish of ["Photos by J. English", "Biuro przy ul. J. Polskiego", "Kontakt do właściciela (wł.)", "Menu w j. ang. i niem.", "Blog w jęz. ang.", "Kurs jęz. ang., bez FAQ", "FAQ and blog not required, but nice to have"]) planned(["O nas", wish], POLISH);
    const examples = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
    const files = readdirSync(examples);
    expect(files.length).toBeGreaterThan(0);
    const ofExamples = files.map((file) => {
      const read = loadBriefFile(join(examples, file));
      if (!read.ok) throw new Error(file);
      const { features } = read.brief;
      return { features, invented: inventedTitles(buildPlan(read.brief), features) };
    });
    // The wish lists of every test above, as they were planned there.
    expect([...lists, ...ofExamples].filter(({ invented }) => invented.length > 0)).toEqual([]);
  });
});
