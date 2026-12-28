/**
 * What the brief says and the plan leaves out is asked about (Stage I Part II, NX-AUD-082, 083, 084, 090 and
 * 091), and an ordinary brief gives none of these questions. All names are fictional.
 */
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadBriefFile } from "../src/brief/load.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { loadDocumentsRegistry } from "../src/integrations/documents.js";
import { buildPlan as buildPlanWith } from "../src/plan/build.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
import type { ProjectPlan, RequirementGap } from "../src/types.js";
import { loadCatalog } from "../src/workflows/catalog.js";
import { worked } from "./worked.js";

const catalog = loadCatalog();
const registry = loadDocumentsRegistry();
const buildPlan = (brief: ProjectBrief, today?: string): ProjectPlan => buildPlanWith(brief, { catalog, registry, today });

interface Parts extends Partial<Omit<ProjectBrief, "project" | "goals">> {
  purpose?: string;
  goal?: string;
}
const brief = ({ purpose = "Present the studio", goal = "More enquiries", ...rest }: Parts = {}): ProjectBrief => ({
  project: { name: "Fabrikam Studio", purpose },
  goals: { primaryOutcome: goal },
  audience: { primary: "Local customers" },
  features: ["Contact form"],
  ...rest,
});
const gap = (plan: ProjectPlan, id: string): RequirementGap | undefined => plan.gaps.find((entry) => entry.id === id);
const NEW_GAPS = ["unlisted-capabilities", "feature-parts-unplanned", "notes-requirements", "must-use-unplanned"];
const EXAMPLES = fileURLToPath(new URL("../examples/briefs/", import.meta.url));

it.each(readdirSync(EXAMPLES))("example brief %s gives none of the gaps", (file) => {
  const loaded = loadBriefFile(`${EXAMPLES}${file}`);
  if (!loaded.ok) throw new Error(`${file} does not load`);
  const plan = buildPlan(loaded.brief);
  expect(plan.gaps.map((entry) => entry.id).filter((id) => NEW_GAPS.includes(id))).toEqual([]);
});

describe("a capability named only in the purpose or goal (NX-AUD-082)", () => {
  const ask = (parts: Parts): RequirementGap | undefined => gap(buildPlan(brief(parts)), "unlisted-capabilities");
  const PAGES = ["Home page", "About us", "Product pages"];

  it.each<[string, Parts, string[]]>([
    ["a shop in the purpose and goal", { purpose: "Sell handmade furniture online to customers across Europe", goal: "Online orders paid by card" }, ["e-commerce", "payments"]],
    ["an online shop", { purpose: "Online shop selling candles." }, ["e-commerce"]],
    ["sklep internetowy", { purpose: "Sklep internetowy ze świecami.", goal: "Więcej klientów" }, ["e-commerce"]],
    ["internetowy sklep", { purpose: "Internetowy sklep z herbatą" }, ["e-commerce"]],
    ["hurtownia z internetowym sklepem", { purpose: "Hurtownia z internetowym sklepem" }, ["e-commerce"]],
    ["a member portal", { purpose: "Member portal where members log in" }, ["user-accounts"]],
    ["booking in the goal", { goal: "Customers book appointments online and pay by card" }, ["booking", "payments"]],
    ["rezerwacje w celu", { goal: "Klienci rezerwują wizyty online" }, ["booking"]],
    ["a shop for our company", { purpose: "Online shop for our company" }, ["e-commerce"]],
    ["a shop of a trade that sounds like a supplier's", { purpose: "Online shop of a design studio" }, ["e-commerce"]],
    ["a shop the client creates", { purpose: "We create an online store for our candles" }, ["e-commerce"]],
    ["producent ze sklepem", { purpose: "Strona producenta mebli ze sklepem internetowym" }, ["e-commerce"]],
    ["agencja z rezerwacją", { purpose: "Agencja turystyczna z rezerwacją wycieczek online" }, ["booking"]],
    ["biuro rachunkowe z rezerwacją", { purpose: "Biuro rachunkowe z rezerwacją konsultacji online" }, ["booking"]],
    ["an accounting firm with a login", { purpose: "Accounting firm website where clients log in to see documents" }, ["user-accounts"]],
    ["a booking system", { purpose: "A system for booking appointments online" }, ["booking"]],
    ["bookings for consultations", { purpose: "Let clients make online bookings for consultations" }, ["booking"]],
    ["sprzedaż przez internet", { purpose: "Sprzedaż ręcznie robionej biżuterii przez internet" }, ["e-commerce"]],
    ["selling on the internet", { purpose: "Sell garden furniture on the internet" }, ["e-commerce"]],
    ["visits booked online", { purpose: "Let patients book visits online" }, ["booking"]],
    ["logowanie klientów", { purpose: "Strona, na której klienci mogą się zalogować" }, ["user-accounts"]],
    ["more bookings on the website", { goal: "More table reservations through the website" }, ["booking"]],
    ["e-commerce as such", { purpose: "Website for e-commerce" }, ["e-commerce"]],
    ["platforma dla e-commerce", { purpose: "Platforma dla e-commerce" }, ["e-commerce"]],
    ["an e-commerce site for shops", { purpose: "E-commerce website for stores in Europe" }, ["e-commerce"]],
    ["a manufacturer's shop", { purpose: "Online shop of a furniture manufacturer" }, ["e-commerce"]],
    ["fotograf ze sklepem", { purpose: "Fotograf ze sklepem internetowym" }, ["e-commerce"]],
    ["fotograf z rezerwacją po myślniku", { purpose: "Strona fotografa - rezerwacja sesji online" }, ["booking"]],
    ["a shop that sells terminals", { purpose: "Online shop selling payment terminals" }, ["e-commerce"]],
    ["sklep z terminalami", { purpose: "Sklep internetowy z terminalami płatniczymi" }, ["e-commerce"]],
    ["a call that is not needed any more", { purpose: "Patients do not have to call and can book appointments online" }, ["booking"]],
    ["telefon, który nie jest potrzebny", { purpose: "Klienci nie muszą dzwonić i mogą rezerwować wizyty online" }, ["booking"]],
    ["customers who live elsewhere", { goal: "Customers who do not live nearby can buy our cheese online" }, ["e-commerce"]],
  ])("%s gives one important gap that quotes it", (_name, parts, capabilities) => {
    const plan = buildPlan(brief({ ...parts, features: PAGES }));
    const found = gap(plan, "unlisted-capabilities");
    expect(found?.severity).toBe("important");
    for (const capability of capabilities) expect(found?.question).toContain(capability);
    expect(found?.question).toContain((parts.purpose ?? parts.goal ?? "").replace(/\.$/, ""));
    expect(found?.assumption).toBeDefined();
    expect(plan.profile.capabilities).toEqual([]);
  });

  it.each<[string, Parts]>([
    ["law firm", { purpose: "Present the law firm and its services", goal: "More enquiries from companies" }],
    ["kancelaria", { purpose: "Zaprezentować ofertę kancelarii prawnej", goal: "Więcej zapytań od firm" }],
    ["a shop design agency", { purpose: "Present our online shop design agency" }],
    ["a shop-building agency", { purpose: "Web design agency for online shops" }],
    ["shop builders", { purpose: "We build e-commerce stores for brands" }],
    ["e-commerce site builders", { purpose: "We build e-commerce sites for brands" }],
    ["agencja sklepów", { purpose: "Agencja tworząca sklepy internetowe" }],
    ["biuro rachunkowe", { purpose: "Biuro rachunkowe prowadzące konta firm" }],
    ["booking software", { purpose: "Present our booking software" }],
    ["payment software", { purpose: "Software for payment processing companies" }],
    ["a booking agency", { purpose: "Booking agency for musicians" }],
    ["bookings by phone", { goal: "More bookings by phone" }],
    ["rezerwacje przez telefon", { goal: "Rezerwacje wizyt przez telefon" }],
    ["visits booked by calling", { goal: "Clients call to book a visit" }],
    ["wizyty przez telefon", { goal: "Klienci dzwonią i umawiają wizyty" }],
    ["a renewed membership", { goal: "Members renew their membership" }],
    ["the client's own shop", { purpose: "Website for our bike shop" }],
    ["more bookings", { goal: "More bookings" }],
    ["więcej rezerwacji", { goal: "Więcej rezerwacji" }],
    ["a shop in a town", { purpose: "Attract customers to our furniture shop in Leeds" }],
    ["sklep w mieście", { purpose: "Strona naszego sklepu rowerowego w Krakowie" }],
    ["sklep stacjonarny", { purpose: "Sklep stacjonarny z rowerami - wizytówka" }],
    ["sales", { goal: "Increase sales" }],
    ["a refused shop", { purpose: "Online shop selling candles.", features: ["Contact form", "No online shop"] }],
    ["a planned shop", { purpose: "Online shop selling candles.", features: ["Online shop", "Contact form"] }],
    ["a payment lawyer", { purpose: "Law firm specialising in payment disputes" }],
    ["kancelaria od płatności", { purpose: "Kancelaria zajmująca się sporami o płatności" }],
    ["a payment app", { purpose: "Landing page for our payment app" }],
    ["a supplier of shops", { purpose: "Fulfilment services for online stores" }],
    ["a consultant of shops", { purpose: "We help online shops grow" }],
    ["doradca sklepów", { purpose: "Pomagamy sklepom internetowym zwiększać sprzedaż" }],
    ["a software house", { purpose: "Software house building online stores" }],
    ["agencja projektująca sklepy", { purpose: "Agencja reklamowa projektująca sklepy internetowe" }],
    ["a consultation", { goal: "Clients sign up for a consultation" }],
    ["a nature reserve", { purpose: "Strona o rezerwacie przyrody" }],
    ["a new book", { purpose: "Promote our new book of lessons and present the author online" }],
    ["a course on selling", { purpose: "Educational site on how to sell online" }],
    ["szkolenia ze sprzedaży", { purpose: "Szkolenia ze sprzedaży online dla firm" }],
    ["a timetable", { purpose: "Schedule of classes on the website" }],
    ["a negated sale", { purpose: "Company website, we do not sell furniture online" }],
    ["a negated purpose", { purpose: "Company website without an online shop" }],
    ["a seller of terminals", { purpose: "Website for a company that sells payment terminals." }],
    ["producent terminali", { purpose: "Strona producenta kas fiskalnych i terminali płatniczych." }],
    ["a manufacturer for shops", { purpose: "Packaging manufacturer for online stores." }],
    ["a photographer for shops", { purpose: "Photographer for online shops and brands." }],
    ["a warehouse for shops", { purpose: "Fulfilment warehouse for online stores." }],
    ["księgowość dla sklepów", { purpose: "Księgowość dla e-commerce." }],
    ["kurier dla sklepów", { purpose: "Firma kurierska dla e-commerce." }],
    ["biuro rachunkowe dla sklepów", { purpose: "Biuro rachunkowe obsługujące e-commerce." }],
    ["a refused sale in its own sentence", { purpose: "Website for our farm. We do not want to sell online." }],
    ["sklep, który nie jest planowany", { purpose: "Strona pracowni, sklep internetowy nie jest planowany." }],
    ["sklep, który nie będzie potrzebny", { purpose: "Strona pracowni, sklep internetowy nie będzie potrzebny." }],
    ["płatności, które nie są potrzebne", { purpose: "Strona szkoły, płatności online nie są na razie planowane." }],
    ["sklep odrzucony na końcu", { purpose: "Strona firmy, sklepu internetowego nie planujemy" }],
    ["accounts some clients do not want", { purpose: "Website for clients who don't want to create an account" }],
  ])("%s gives none", (_name, parts) => {
    expect(ask(parts)).toBeUndefined();
  });
});

describe("a feature that names a capability and something else (NX-AUD-083)", () => {
  const ask = (...features: string[]): RequirementGap | undefined => gap(buildPlan(brief({ features })), "feature-parts-unplanned");

  it.each<[string, string[]]>([
    ["Booking with a 3D room configurator", ["3D room configurator"]],
    ["Home, about us, pricing and gallery", ["about us", "pricing"]],
    ["Online shop with a 3D furniture configurator", ["3D furniture configurator"]],
    ["Sklep internetowy z konfiguratorem mebli", ["konfiguratorem mebli"]],
    ["O nas i formularz kontaktowy", ["O nas"]],
    ["Contact form and mortgage calculator", ["mortgage calculator"]],
    ["Contact form with an AI price calculator", ["AI price calculator"]],
    ["Newsletter and a mortgage calculator", ["mortgage calculator"]],
    ["Blog and a 3D furniture configurator", ["3D furniture configurator"]],
    ["Contact form, about us and pricing pages", ["about us", "pricing pages"]],
    ["Cennik, usługi i rezerwacja online", ["Cennik", "usługi"]],
    ["Galeria zdjęć + wirtualny spacer", ["wirtualny spacer"]],
    ["Contact form plus cost estimator", ["cost estimator"]],
    ["Contact form, practice areas", ["practice areas"]],
    ["Blog, obszary praktyki", ["obszary praktyki"]],
  ])("%s gives a gap that names the rest", (feature, parts) => {
    const plan = buildPlan(brief({ features: [feature] }));
    const found = gap(plan, "feature-parts-unplanned");
    expect(found?.severity).toBe("important");
    expect(found?.question).toContain(`"${feature}"`);
    for (const part of parts) {
      expect(found?.question).toContain(`"${part}"`);
      expect(found?.assumption).toContain(`"${part}"`);
    }
    expect(plan.features[0]).toMatchObject({ custom: false, standardPage: false });
  });

  it.each([
    "Online shop with card payments",
    "Online booking system",
    "System rezerwacji online",
    "Live chat tool",
    "Booking platform",
    "Google Analytics integration",
    "Newsletter integration",
    "Darowizny online (karta, BLIK, przelew)",
    "Płatności online: karta, BLIK, przelew",
    "Online shop with product catalogue and cart",
    "Online store with product pages",
    "Services page with photo gallery",
    "Contact form",
    "Online shop, no configurator",
    "Sklep internetowy, bez konfiguratora",
    "Online booking for doctors and trainers",
    "Contact form for clients and partners",
    "Galeria realizacji i usług",
    "Wyszukiwarka produktów i usług",
    "Rezerwacja usług i wydarzeń",
    "Newsletter with offers, events and reviews",
    "Online shop with calculators and office supplies",
    "Sklep z kalkulatorami",
    "Blog about calculators",
    "Rezerwacja symulatora lotu",
    "Virtual tour booking",
    "Online shop with 3D printers",
    "Online shop with board games",
    "Contact form and map",
    "Contact form, address and opening hours",
    "Services and events booking",
    "Customer accounts with order history and returns",
    "Search products, services and events",
    "Rezerwacja wizyt: lekarze, usługi, terminy",
    "Search by practice areas",
    "Booking for practice areas and lawyers",
  ])("%s gives none", (feature) => {
    expect(ask(feature)).toBeUndefined();
  });

  // Bespoke functions and usual pages that no workflow of the capability builds, in several trades and in both languages.
  it.each<[string, string[]]>([
    ["Online shop with an AI assistant", ["AI assistant"]],
    ["Customer accounts with a dashboard", ["dashboard"]],
    ["Blog and loyalty programme", ["loyalty programme"]],
    ["Newsletter and job board", ["job board"]],
    ["Blog, regulamin", ["regulamin"]],
    ["Newsletter, terms and conditions", ["terms and conditions"]],
    ["Blog, godziny otwarcia", ["godziny otwarcia"]],
    ["Blog, weather widget", ["weather widget"]],
    // Assistants and chatbots.
    ["Room booking with an AI concierge", ["AI concierge"]],
    ["Gallery, virtual assistant", ["virtual assistant"]],
    ["Online shop with an AI chatbot", ["AI chatbot"]],
    ["Sklep internetowy z asystentem AI", ["asystentem AI"]],
    ["Rezerwacja wizyt z wirtualnym asystentem", ["wirtualnym asystentem"]],
    ["Rejestracja pacjentów z asystentem opartym na AI", ["asystentem opartym na AI"]],
    ["Blog i chatbot AI", ["chatbot AI"]],
    ["Sklep z winem, doradca AI", ["doradca AI"]],
    // Dashboards and panels.
    ["Online booking and a sales dashboard for the owner", ["sales dashboard for the owner"]],
    ["Contact form, supplier panel", ["supplier panel"]],
    ["Konta klientów z panelem", ["panelem"]],
    ["Newsletter i panel partnera", ["panel partnera"]],
    ["Sklep z panelem klienta", ["panelem klienta"]],
    ["Event registration, vendor portal", ["vendor portal"]],
    ["Rezerwacja sali, portal dla rodziców", ["portal dla rodziców"]],
    ["Newsletter i dashboard właściciela", ["dashboard właściciela"]],
    ["Rezerwacja sal z dashboardem", ["dashboardem"]],
    // Loyalty.
    ["Table booking with loyalty points", ["loyalty points"]],
    ["Online shop, rewards programme and newsletter", ["rewards programme"]],
    ["Online shop loyalty programme", ["loyalty programme"]],
    ["Sklep internetowy z programem lojalnościowym", ["programem lojalnościowym"]],
    ["Rezerwacja wizyt i karta stałego klienta", ["karta stałego klienta"]],
    ["Blog, a także program lojalnościowy dla gości hotelu", ["program lojalnościowy dla gości hotelu"]],
    ["Blog o winie i program lojalnościowy", ["program lojalnościowy"]],
    ["Loyalty programme with customer accounts", ["Loyalty programme"]],
    ["Sklep, klub lojalnościowy dla stałych gości", ["klub lojalnościowy dla stałych gości"]],
    // Jobs.
    ["Blog with a careers portal", ["careers portal"]],
    ["Newsletter i portal z ofertami pracy", ["portal z ofertami pracy"]],
    ["Blog, giełda pracy", ["giełda pracy"]],
    ["Galeria i oferty pracy", ["oferty pracy"]],
    // Widgets, and what else is a thing of its own in a list.
    ["Photo gallery with a currency widget", ["currency widget"]],
    ["Blog z widgetem pogodowym", ["widgetem pogodowym"]],
    ["Online shop and mobile app", ["mobile app"]],
    ["Blog i forum", ["forum"]],
    // Legal texts.
    ["Photo gallery, privacy policy", ["privacy policy"]],
    ["Online shop with terms and conditions", ["terms and conditions"]],
    ["Booking for guests, terms of service", ["terms of service"]],
    ["Sklep internetowy, regulamin sklepu i polityka prywatności", ["regulamin sklepu"]],
    ["Rezerwacja noclegów z regulaminem", ["regulaminem"]],
    ["Regulamin / polityka prywatności / blog", ["Regulamin", "polityka prywatności"]],
    // Opening hours, contact details, delivery and returns.
    ["Photo gallery with opening hours", ["opening hours"]],
    ["Rezerwacja stolika, godziny otwarcia", ["godziny otwarcia"]],
    ["Galeria z godzinami otwarcia", ["godzinami otwarcia"]],
    ["Blog, contact details", ["contact details"]],
    ["Newsletter i dane kontaktowe", ["dane kontaktowe"]],
    ["Blog, delivery and returns", ["delivery and returns"]],
    ["Galeria, dostawa i zwroty", ["dostawa i zwroty"]],
    ["Blog, address and phone number", ["address and phone number"]],
    ["Galeria, adres i telefon", ["adres i telefon"]],
    ["Blog, sposoby dostawy", ["sposoby dostawy"]],
    // Everyday names of the same things.
    ["Online shop with an artificial intelligence assistant", ["artificial intelligence assistant"]],
    ["Online shop with an assistant powered by AI", ["assistant powered by AI"]],
    ["Booking with an AI receptionist", ["AI receptionist"]],
    ["Sklep internetowy z czatem AI", ["czatem AI"]],
    ["User accounts with a control panel", ["control panel"]],
    ["Konta klientów z panelem zarządzania", ["panelem zarządzania"]],
    ["Online shop with a B2B portal", ["B2B portal"]],
    ["Newsletter, panel kursanta", ["panel kursanta"]],
    ["Sklep internetowy z programem punktowym", ["programem punktowym"]],
    ["Online shop with a loyalty system", ["loyalty system"]],
    ["Blog and job listings", ["job listings"]],
    ["Newsletter, aktualne wakaty", ["aktualne wakaty"]],
    ["Blog z ofertami pracy", ["ofertami pracy"]],
    ["Blog, T&C", ["T&C"]],
    ["Blog, terms and conditions of sale", ["terms and conditions of sale"]],
    ["Online shop terms and conditions", ["Online shop terms and conditions"]],
    ["Sklep internetowy, regulamin świadczenia usług drogą elektroniczną", ["regulamin świadczenia usług drogą elektroniczną"]],
    ["Blog, dokumenty prawne", ["dokumenty prawne"]],
    ["Blog, business hours", ["business hours"]],
    ["Blog, godziny pracy", ["godziny pracy"]],
    // A word before or behind the name does not hide it.
    ["Newsletter, marketing dashboard", ["marketing dashboard"]],
    ["Online shop with a reporting dashboard", ["reporting dashboard"]],
    ["Blog with a nursing job board", ["nursing job board"]],
    ["Blog with a parking widget", ["parking widget"]],
    ["Booking and our existing loyalty programme", ["our existing loyalty programme"]],
    ["Online shop, AI chatbot support", ["AI chatbot support"]],
    ["Online shop with a loyalty programme app", ["loyalty programme app"]],
    ["Blog, job board page", ["job board page"]],
    // Panels of others than those who run the shop, in the plural too.
    ["Online shop with seller dashboards", ["seller dashboards"]],
    ["Online shop, dashboards for sellers", ["dashboards for sellers"]],
    ["Sklep internetowy, panele sprzedawców", ["panele sprzedawców"]],
    ["Online shop with a supplier panel to manage stock", ["supplier panel to manage stock"]],
    ["Supplier portal and customer accounts", ["Supplier portal"]],
    // What the thing itself comes with does not hide it.
    ["Blog, forum with moderation", ["forum"]],
    ["Newsletter, business directory with a map", ["business directory"]],
    ["Sklep internetowy, aplikacja mobilna z powiadomieniami", ["aplikacja mobilna", "powiadomieniami"]],
    // The whole wish is quoted.
    ["Online shop, terms & conditions", ["terms & conditions"]],
    ["Blog, terms &conditions", ["terms &conditions"]],
    ["Blog, delivery & returns", ["delivery & returns"]],
    ["Blog, polityka prywatności i plików cookies", ["polityka prywatności i plików cookies"]],
    ["Blog, privacy and cookie policy", ["privacy and cookie policy"]],
    ["Online shop with loyalty and rewards programme", ["loyalty and rewards programme"]],
    ["Parent accounts with a dashboard of grades and attendance", ["dashboard of grades and attendance"]],
    ["Customer accounts with a dashboard showing orders, invoices and points", ["dashboard showing orders, invoices and points"]],
    ["Blog and a job board for nurses and doctors", ["job board for nurses and doctors"]],
    ["Blog, a job board for nurses and newsletter", ["job board for nurses"]],
    ["Online shop and mobile app for iOS and Android", ["mobile app for iOS and Android"]],
    ["Galeria, portal dla rodziców i nauczycieli", ["portal dla rodziców i nauczycieli"]],
    ["Galeria, godziny otwarcia w święta i ferie", ["godziny otwarcia w święta i ferie"]],
    ["Galeria i widget z opiniami Google", ["widget z opiniami Google"]],
    // A chatbot with AI is no live chat, however the AI is named.
    ["Sklep internetowy z chatbotem opartym na AI", ["chatbotem opartym na AI"]],
    ["Sklep, chatbot z AI", ["chatbot z AI"]],
    ["Sklep, chatbot ze sztuczną inteligencją", ["chatbot ze sztuczną inteligencją"]],
    ["Sklep, chatbot GPT", ["chatbot GPT"]],
    ["Blog, czat z AI", ["czat z AI"]],
    ["Online shop with a chatbot powered by AI", ["chatbot powered by AI"]],
    ["Online shop with a chatbot using AI", ["chatbot using AI"]],
    ["Online shop, chatbot with AI", ["chatbot with AI"]],
    ["Blog and a chatbot based on ChatGPT", ["chatbot based on ChatGPT"]],
    // The English "we" is no Polish preposition.
    ["Online shop, we need an AI assistant", ["AI assistant"]],
    ["Blog, and we want a job board", ["job board"]],
    ["Online shop, we need a mobile app", ["mobile app"]],
    ["Online shop. We'd also like a forum.", ["forum"]],
    ["Blog; we really want pricing", ["pricing"]],
    // What is wanted after a refusal is no further refused thing, and the English "we" opens no complement.
    ["Online shop. We don't want a blog, we need a mobile app and a loyalty programme", ["mobile app", "loyalty programme"]],
    ["Online shop. We don't need a blog, we need a mobile app", ["mobile app"]],
    ["Online shop. We don't need a blog. We need a loyalty programme", ["loyalty programme"]],
    ["Online shop. We have 200 products, we need a mobile app and a price list", ["mobile app", "price list"]],
    ["Online shop, we sell candles, mobile app, forum", ["mobile app", "forum"]],
    ["Sklep internetowy. Nie potrzebujemy bloga. Chcemy program lojalnościowy", ["program lojalnościowy"]],
    ["Blog, we would like to have terms and conditions", ["terms and conditions"]],
    ["Blog, potrzebujemy też regulaminu, chcemy cennik", ["cennik"]],
    ["Newsletter, chcielibyśmy mieć tablicę ogłoszeń, chcemy także regulamin", ["regulamin"]],
    ["Online shop. We want a loyalty programme.", ["loyalty programme"]],
    ["Newsletter; we would like a loyalty programme", ["loyalty programme"]],
    ["Newsletter; we'd like a loyalty programme", ["loyalty programme"]],
    ["Booking, we also want a sales dashboard", ["sales dashboard"]],
    // Whom a thing of its own is for, in more than one word.
    ["Online shop, mobile app for our customers", ["mobile app for our customers"]],
    ["Sklep internetowy, aplikacja mobilna dla stałych klientów", ["aplikacja mobilna dla stałych klientów"]],
    ["Sklep internetowy i aplikacja mobilna na iOS i Androida", ["aplikacja mobilna na iOS i Androida"]],
    ["Blog, forum for our members", ["forum for our members"]],
    ["Blog, intranet for the staff", ["intranet for the staff"]],
    ["Blog, marketplace for local makers", ["marketplace for local makers"]],
    ["Blog, business directory of local companies", ["business directory of local companies"]],
    ["Newsletter, tablica ogłoszeń dla mieszkańców gminy", ["tablica ogłoszeń dla mieszkańców gminy"]],
    // The panel or portal of a group, with the group behind it.
    ["Online shop, portal for suppliers", ["portal for suppliers"]],
    ["Online shop, panel for our suppliers", ["panel for our suppliers"]],
    ["Blog, portal for parents and teachers", ["portal for parents and teachers"]],
    ["Newsletter, portal for volunteers", ["portal for volunteers"]],
    // Beside analytics, the dashboard of somebody else is not the one of the service.
    ["Google Analytics, supplier dashboard", ["supplier dashboard"]],
    ["Google Analytics, volunteer portal", ["volunteer portal"]],
    ["Google Analytics, panel dla dostawców", ["panel dla dostawców"]],
    // A search in the list ends nothing.
    ["Blog, search, mobile app", ["mobile app"]],
    ["Search, terms and conditions", ["terms and conditions"]],
    ["Search and job openings", ["job openings"]],
    ["Blog, search, delivery and returns", ["delivery and returns"]],
    ["Blog, search, pricing", ["pricing"]],
    // Only the thing before the refusal is refused, and only a system is connected.
    ["Online shop, job board, mobile app not needed", ["job board"]],
    ["Blog with a job board and forum not needed", ["job board"]],
    ["Blog, job board where login not needed", ["job board"]],
    ["Blog, forum: no, regulamin", ["regulamin"]],
    ["Blog and job board and forum not needed", ["job board"]],
    ["Online shop, loyalty programme and mobile app not needed", ["loyalty programme"]],
    ["Online shop, job board and newsletter not needed", ["job board"]],
    ["Contact form, pricing and login is not required", ["pricing"]],
    ["Contact form, about us & blog not needed", ["about us"]],
    ["Formularz kontaktowy, cennik i galeria niepotrzebna", ["cennik"]],
    ["Rezerwacja wizyt, lekarze i blog niepotrzebny", ["lekarze"]],
    ["Sklep internetowy, regulamin i newsletter niepotrzebny", ["regulamin"]],
    ["Blog, regulamin i forum: nie", ["regulamin"]],
    ["Online shop with an integrated loyalty programme", ["integrated loyalty programme"]],
    ["Blog integrated with an AI assistant", ["AI assistant"]],
    // "A" system or a new one is still to be made, and "w połączeniu z" is "together with".
    ["Online shop integrated with a loyalty programme", ["loyalty programme"]],
    ["Online shop connected to a loyalty programme", ["loyalty programme"]],
    ["Online shop linked with our new loyalty scheme", ["our new loyalty scheme"]],
    ["Booking integrated with a dashboard for trainers", ["dashboard for trainers"]],
    ["Sklep zintegrowany z nowym programem lojalnościowym", ["nowym programem lojalnościowym"]],
    ["Sklep w połączeniu z programem lojalnościowym", ["programem lojalnościowym"]],
    // Behind no topic, chatbots in the plural are a wish.
    ["Online shop with chatbots powered by AI", ["chatbots powered by AI"]],
    ["Sklep, chatboty z AI", ["chatboty z AI"]],
    ["Online shop, staff directory", ["staff directory"]],
    ["Online shop, directory of product designers", ["directory of product designers"]],
  ])("%s asks about the part that no workflow builds", (feature, parts) => {
    const plan = buildPlan(brief({ features: [feature] }));
    const found = gap(plan, "feature-parts-unplanned");
    expect(found?.question).toContain(`"${feature}" also names ${parts.map((part) => `"${part}"`).join(", ")}, which no planned workflow builds`);
    // It only asks: the plan is the one of the capability.
    expect(plan.features[0]).toMatchObject({ custom: false, standardPage: false });
    expect(plan.workflows.filter(({ id }) => id.startsWith("custom-feature"))).toEqual([]);
  });

  it.each([
    // What the capability is about, or a part of it.
    "Blog about AI assistants, chatbots and dashboards",
    "Blog about our loyalty programme",
    "Blog o programach lojalnościowych i asystentach AI",
    "Blog: AI assistants, dashboards, job boards",
    "Newsletter for loyalty programme members",
    "Newsletter with loyalty programme news",
    "Blog on law, privacy policy, terms and conditions",
    "Photo gallery of solar panels and dashboards",
    "Blog z poradami, jak wybrać asystenta AI",
    "Blog with an editor dashboard",
    "Booking with a calendar widget",
    "Panel: rezerwacje, kalendarz",
    "Intranet z logowaniem dla zespołu",
    "Newsletter z informacjami o programie lojalnościowym",
    "Newsletter with offers, delivery and returns",
    "Blog with tips on choosing an AI assistant",
    "Booking a virtual assistant",
    "Analytics dashboard for the owner",
    "Google Analytics with a dashboard",
    "Panel klienta",
    "Online shop with an admin panel",
    "Blog z panelem administracyjnym",
    "Live chat widget",
    "Booking with the Booksy widget",
    "Rezerwacja z widgetem Calendly",
    "Online shop with an InPost widget",
    "Online shop, solar panels and batteries",
    "Sklep z panelami podłogowymi",
    "Rejestracja na konferencję, panel dyskusyjny",
    "Online shop with dashboard cameras",
    "Online shop, notebooks, planners",
    "Online booking system, web app",
    // What belongs to a shop, a payment, a form, a map, a booking or an account.
    "Online shop, delivery and returns",
    "Sklep internetowy, dostawa i zwroty",
    "Online payments, refunds",
    "Contact form, opening hours",
    "Formularz kontaktowy, adres i godziny otwarcia",
    "Mapa dojazdu, dane kontaktowe, godziny przyjęć",
    "Contact form with privacy policy and consent",
    "Formularz kontaktowy, klauzula RODO",
    "Newsletter, GDPR",
    "Newsletter with terms and conditions",
    "Online booking with working hours",
    "Booking with contact details",
    "Customer accounts with delivery addresses",
    "Search by price, opening hours",
    // A panel or portal that is the login, and the panel with which the site is run.
    "Employee portal with login",
    "Partner portal with user accounts",
    "Portal dla rodziców i uczniów z logowaniem",
    "Panel rodzica (logowanie, oceny, wiadomości)",
    "Online shop with a dashboard to manage orders",
    "Online shop, order dashboard",
    "Online shop with a control panel",
    "Sklep internetowy z panelem właściciela",
    "Sklep internetowy z dashboardem zamówień",
    "Blog with a simple dashboard for publishing posts",
    "CMS with a simple dashboard",
    "Rezerwacja online, panel właściciela do zarządzania terminami",
    // What is edited in a content system, translated or downloaded.
    "CMS so staff can edit opening hours and contact details",
    "We edit news, opening hours and contact details in a CMS",
    "CMS, żeby zmieniać cennik, godziny otwarcia i regulamin",
    "Content management for news, vacancies and terms and conditions",
    "Translations of the offer, terms and conditions and privacy policy",
    "Polish and English version of the menu, opening hours and contact details",
    "Regulamin i cennik do pobrania w PDF",
    "Terms and conditions and forms to download",
    "Wyszukiwarka punktów, dane kontaktowe i godziny otwarcia",
    // Whom the capability is for, what it is about, and a trade.
    "Newsletter dla uczestników programu lojalnościowego",
    "Newsletter o nowościach w programie lojalnościowym",
    "Sklep dla posiadaczy karty stałego klienta",
    "Formularz kontaktowy w sprawie programu lojalnościowego",
    "Formularz zapisu do klubu stałego klienta",
    "Newsletter for our loyalty card holders",
    "Blog wirtualnej asystentki",
    "Wirtualna asystentka: rezerwacja konsultacji, blog",
    "Contact form to hire a virtual assistant",
    "Virtual assistant services booking",
    "Rezerwacja demo naszego asystenta AI",
    "Demo booking for our AI assistant and dashboard",
    "Galeria aplikacji mobilnych, dashboardów i stron",
    "Blog with case studies of loyalty programmes and job boards",
    // The plan drafts the privacy policy of a site that takes personal data.
    "Contact form, privacy policy",
    "Sklep internetowy, polityka prywatności",
    // The customer's own details, and a condition.
    "Konta klientów, dane kontaktowe, historia zamówień",
    "Customer accounts: orders, returns, contact details",
    "Rezerwacja online, podanie terminu, dane kontaktowe i płatność",
    "Rezerwacja, zapoznanie się z regulaminem, płatność",
    "Rezerwacja kortów zgodnie z regulaminem klubu",
    // Refused.
    "Online shop, no loyalty programme",
    "Blog without a loyalty programme, a job board or a dashboard",
    "Sklep internetowy bez programu lojalnościowego",
    "Online shop, mobile app not needed",
    "Online shop, mobile app not needed yet",
    "Online shop, loyalty programme not needed",
    "Online shop, forum not needed, blog",
    "Blog, opening hours not needed",
    "Online shop, terms and conditions not needed",
    "Sklep, aplikacja mobilna nie",
    "Sklep, aplikacja mobilna niepotrzebna",
    "Online shop, mobile app: no",
    "Online shop, calculator: no",
    "Online shop, mobile app (not needed)",
    // A system that is there already.
    "Online shop integrated with the supplier portal",
    "Rezerwacja wizyt, integracja z portalem pacjenta",
    "Sklep internetowy zintegrowany z panelem dostawcy",
    "Sklep zintegrowany z programem lojalnościowym Payback",
    "Sklep, synchronizacja stanów z panelem dostawcy",
    "Online shop connected to our loyalty system",
    "Booking integrated with our loyalty programme in Salesforce",
    "Online shop integrated with an existing loyalty programme",
    "Sklep, połączenie z programem lojalnościowym",
    // Topics of a blog, also with what the chatbots work with.
    "Blog about technology, chatbots powered by AI, robots",
    "Newsletter about marketing, chatbots using ChatGPT",
    "Blog o technologii, boty oparte na AI",
    "Blog o technologii, chatboty z AI, roboty",
    "Blog o technologii, chatboty AI",
    // The shop's own catalogue.
    "Online shop, product directory",
    "Online shop, directory of our products",
    // Goods and talks.
    "Online shop with car dashboard accessories",
    "Online shop with dashboard accessories and car mats",
    "Online shop with solar panels for residents",
    "Event registration, discussion panel for parents",
  ])("%s is asked nothing more", (feature) => {
    expect(ask(feature)).toBeUndefined();
  });

  it.each(["•", "-", "*", "–", "1.", "●", "○", "■", "✓", "✅", "☑\uFE0F", "→", "➤", "\uF0B7"])("a list with the mark %s is read like one with commas, and quoted without the mark", (mark) => {
    const feature = ["Blog", "loyalty programme", "regulamin", "pricing", "mobile app"].join(`\n${mark} `);
    expect(ask(feature)?.question).toContain('also names "loyalty programme", "regulamin", "pricing", "mobile app", which');
  });

  it.each([
    ["Online shop with an AI assistant", "Asystent AI"],
    ["Sklep z programem lojalnościowym", "Program lojalnościowy z nagrodami"],
    ["Newsletter and job board", "Job board"],
    ["Customer accounts with a dashboard", "Sales dashboard"],
    ["Blog, weather widget", "Weather widget"],
    ["Online shop and mobile app", "Mobile app"],
    ["Blog, regulamin", "Regulamin sklepu"],
    ["Newsletter, terms and conditions", "Terms and conditions"],
    ["Blog, polityka prywatności", "Regulamin i polityka prywatności"],
    ["Blog, godziny otwarcia", "Godziny otwarcia"],
    ["Blog, opening hours", "Contact form, address and opening hours"],
    ["Blog, contact details", "Contact form"],
    ["Newsletter i dane kontaktowe", "Mapa dojazdu"],
    ["Blog, delivery and returns", "Online shop"],
    ["Blog, polityka prywatności", "Formularz kontaktowy"],
    ["Sklep internetowy z panelem klienta", "Konta klientów"],
    ["Sklep internetowy, osobny panel dla klientów", "Konta klientów"],
    ["Online shop, a simple dashboard for our customers", "Customer accounts"],
    ["Online shop, dashboard for customers showing orders and invoices", "Customer accounts"],
    ["Blog and job listings", "Job board"],
    ["Gallery, job openings", "Careers page"],
    ["Galeria, oferty pracy", "Kariera"],
  ])("%s: %s says or plans the part", (feature, other) => {
    expect(ask(feature)).toBeDefined();
    expect(ask(feature, other)).toBeUndefined();
  });

  it("another text or function of the same kind does not plan the part", () => {
    expect(ask("Blog, regulamin", "Polityka prywatności")?.question).toContain('"regulamin"');
    expect(ask("Blog, weather widget", "Currency widget")?.question).toContain('"weather widget"');
    expect(ask("Sklep internetowy z panelem dostawcy", "Konta klientów")?.question).toContain('"panelem dostawcy"');
    expect(ask("Gallery, job openings", "About us")?.question).toContain('"job openings"');
  });

  it.each([
    ["Online shop, dashboard for customers and suppliers", "Customer accounts", "dashboard for customers and suppliers"],
    ["Online shop, loyalty programme in customer panel", "Customer accounts", "loyalty programme in customer panel"],
    ["Online shop, dashboard for customers and staff", "Customer accounts", "dashboard for customers and staff"],
    ["Blog, portal for clients and suppliers", "Customer accounts", "portal for clients and suppliers"],
    ["Sklep internetowy, panel dla klientów i hurtowników", "Konta klientów", "panel dla klientów i hurtowników"],
    ["Sklep internetowy, portal dla klientów i partnerów", "Rejestracja i logowanie", "portal dla klientów i partnerów"],
    ["Newsletter, sales dashboard for clients", "Client accounts", "sales dashboard for clients"],
    ["Newsletter, energy usage dashboard for clients", "Client accounts", "energy usage dashboard for clients"],
  ])("%s: %s holds no more than the panel of a customer", (feature, other, part) => {
    expect(ask(feature, other)?.question).toContain(`also names "${part}", which`);
  });

  it("a system that the feature connects is told as an access dependency", () => {
    const plan = buildPlan(brief({ features: ["Booking integrated with our ERP system"] }));
    expect(gap(plan, "feature-parts-unplanned")).toBeUndefined();
    expect(plan.dependencies.map(({ id }) => id)).toContain("external-system-booking-integrated-with-our-erp-system");
  });

  // A documented limit (OVERVIEW.md, STATUS.md): a rule that changes it changes the documents too.
  it.each([
    ...["Booking dashboard for the staff", "Blog, gift wrapping", "Blog with contact details", "Newsletter with opening hours", "Blog about wine, privacy policy"],
    ...["Newsletter - loyalty programme", "Blog with a forum", "Contact form with terms and conditions", "Blog without comments and a job board"],
    ...["Table booking, contact details", "PDF downloads, terms and conditions", "Polish and English versions, terms and conditions", "CMS for our staff, opening hours"],
    ...["Rezerwacja wizyt, wirtualna asystentka", "Rezerwacja wizyt, panel recepcji", "Newsletter with vacancies", "Blog, news widget", "Google Analytics, sales dashboard"],
  ])(
    "known limitation: %s gives none",
    (feature) => {
      expect(ask(feature)).toBeUndefined();
      expect(buildPlan(brief({ features: [feature] })).features[0]).toMatchObject({ custom: false, standardPage: false });
    },
  );
  // The other way round: a question that is not needed, because the words are the same as those of a wish.
  it.each([
    "Booking of consultations with a virtual assistant",
    "Portfolio gallery with dashboard, app and website designs",
    "Sklep, kalkulator i aplikacja mobilna niepotrzebne",
  ])("known limitation: %s is asked about", (feature) => {
    expect(ask(feature)).toBeDefined();
  });
  it.each(["AI assistant", "Dashboard", "ERP integration", "Job board"])("%s as a feature of its own is planned", (feature) => {
    expect(buildPlan(brief({ features: ["Online shop", feature] })).features[1]).toMatchObject({ custom: true, capabilities: [] });
  });

  it("a part that another feature asks for is planned", () => {
    expect(ask("Contact form and mortgage calculator", "Mortgage calculator")).toBeUndefined();
    expect(ask("Pricing and gallery", "Pricing page")).toBeUndefined();
    expect(ask("Pricing and gallery", "About us")?.question).toContain('"Pricing"');
  });
});

describe("the deadline assumptions (NX-AUD-084)", () => {
  it("promise no timeline, which the plan does not contain", () => {
    const open = gap(buildPlan(brief()), "deadline");
    const passed = gap(buildPlan(brief({ constraints: { deadline: "2026-11-01" } }), "2026-12-01"), "deadline-feasibility");
    for (const found of [open, passed]) {
      expect(found?.assumption).toContain("workflow order of the plan");
      expect(found?.assumption).not.toMatch(/timeline|estimated per/i);
    }
  });
});

describe("constraints.mustUse entries reflected nowhere (NX-AUD-090)", () => {
  const plan = (mustUse: string[], features = ["Contact form"]): ProjectPlan => buildPlan(brief({ features, constraints: { mustUse } }));

  it.each<[string[], string[]]>([
    [["HubSpot", "No cookies", "WCAG 2.2 AAA"], ["Contact form"]],
    [["HubSpot CRM", "Google Tag Manager", "Google Analytics", "Storybook"], ["Contact form"]],
    [["HubSpot CRM", "Google Analytics"], ["Online payments"]],
    // With a newsletter the mailing dependency names it (NX-AUD-092), so only a site without one is asked about.
    [["Mailchimp"], ["Contact form"]],
    [["Google Calendar"], ["Contact form"]],
    [["WordPress with Elementor"], ["Contact form"]],
    [["React"], ["Contact form"]],
    // The plan only offers these, as one of several.
    [["Resend"], ["Contact form"]],
    [["Supabase", "Auth.js"], ["Member login area"]],
    // One host is the hosting of the plan (tests/stack-ids.test.ts); of two, or of a name that may mean DNS, none is.
    [["Vercel", "Netlify"], ["Contact form"]],
    [["Cloudflare"], ["Contact form"]],
    [["Decap CMS"], ["Blog"]],
    [["Sanity"], ["Online shop", "Blog"]],
    [["Payload"], ["Online shop", "Blog"]],
    [["Mapbox"], ["Location map"]],
    [["No cookies", "Storybook", "Material Design", "SOC 2 compliance"], ["Contact form", "Newsletter"]],
    // A question that repeats the feature does not settle on the tool named in it.
    [["Keycloak"], ["Partner login via Keycloak SSO"]],
    [["Zoom"], ["Booking of lessons held on Zoom"]],
    [["Google Pay"], ["Płatności online kartą i Google Pay za zajęcia"]],
    [["Airtable"], ["Contact form, paid consultation as listed in Airtable"]],
    [["Trello"], ["Gallery where guests upload photos to Trello"]],
    [["Trello"], ["File downloads, password from Trello"]],
    [["Trello"], ["Contact form", "No contact form in Trello"]],
    [["Trello"], ["Contact form and mortgage calculator with Trello"]],
    [["Keycloak"], ["User accounts via Keycloak", "No user accounts"]],
    // The question about the page says itself that no login is planned.
    [["Login"], ["Gallery", "Trade price list for wholesalers"]],
  ])("%j gives one gap that quotes each", (mustUse, features) => {
    const result = plan(mustUse, features);
    const found = result.gaps.filter((entry) => entry.id === "must-use-unplanned");
    expect(found).toHaveLength(1);
    expect(found[0]?.severity).toBe("important");
    for (const entry of mustUse) expect(found[0]?.question).toContain(`"${entry}"`);
    const { brief: _brief, ...rest } = result;
    for (const entry of mustUse) expect(JSON.stringify(rest)).toContain(entry);
    expect(renderPlanMarkdown(result)).toContain(mustUse[0]);
    expect(result.stack.constraintNotes.join()).not.toContain("does not settle on it");
    const rank = { blocking: 0, important: 1, optional: 2 };
    const ranks = result.gaps.map((entry) => rank[entry.severity]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it("a shop that names its stock system does not settle on it, but the payment provider stays settled", () => {
    const gap = plan(["Sage", "Stripe"], ["Online shop with Sage stock levels"]).gaps.find(({ id }) => id === "must-use-unplanned");
    expect(gap?.question).toMatch(/^"Sage": required/);
  });

  it.each<[string, string[]]>([
    ["Stripe", ["Contact form"]],
    ["PayU", ["Online shop"]],
    ["Mailchimp", ["Newsletter"]],
    ["Przelewy24", ["Płatności online"]],
    ["Sanity", ["Blog"]],
    ["Sanity CMS", ["Blog"]],
    ["Payload", ["Blog"]],
    ["WordPress", ["Contact form"]],
    ["Headless WordPress", ["Contact form"]],
    ["Django", ["Contact form"]],
    ["Next.js 15", ["Contact form"]],
    ["nextjs", ["Blog"]],
    ["Wix", ["Contact form"]],
    ["Shopify", ["Online shop"]],
    ["Tailwind CSS", ["Contact form"]],
    ["TypeScript", ["Contact form"]],
    ["Calendly", ["Contact form"]],
    ["Google Calendar", ["Online booking"]],
    ["Acme Pay", ["Online payments"]],
    ["React", ["Online shop"]],
    ["Node.js", ["Online shop"]],
    ["WCAG 2.1 AA", ["Contact form", "Newsletter"]],
    ["WCAG 2.1", ["Contact form", "Newsletter"]],
    ["WCAG 2.0 AA", ["Contact form", "Newsletter"]],
    ["Zgodność z WCAG 2.1 AA", ["Contact form"]],
    ["Dostępność WCAG 2.1", ["Contact form"]],
    ["WCAG 2.1 AA accessibility", ["Contact form"]],
    ["Mobile-first design", ["Contact form"]],
    ["Strona responsywna", ["Contact form"]],
    ["Cookie consent banner", ["Contact form"]],
    ["WCAG 2.1 level AA compliance", ["Contact form"]],
    ["Responsive design", ["Contact form", "Newsletter"]],
    ["RWD", ["Contact form", "Newsletter"]],
    ["GDPR compliance", ["Contact form", "Newsletter"]],
    ["Zgodność z RODO", ["Contact form", "Newsletter"]],
    ["Cookie banner", ["Contact form", "Newsletter"]],
    ["PostgreSQL", ["Member login area"]],
    ["Drizzle ORM", ["Member login area"]],
    ["Stripe / PayU", ["Online shop"]],
    ["Sitemap", ["Contact form"]],
    ["HubSpot", ["Integration with HubSpot / Salesforce"]],
  ])("%s is planned and gives none", (entry, features) => {
    expect(gap(plan([entry], features), "must-use-unplanned")).toBeUndefined();
  });

  it.each(["Netlify", "Netlify / Vercel"])("a host that constraints.hosting sets (%s) gives none", (hosting) => {
    const result = buildPlan(brief({ constraints: { mustUse: ["Netlify"], hosting } }));
    expect(gap(result, "must-use-unplanned")).toBeUndefined();
  });
});

describe("requirements in the notes (NX-AUD-091)", () => {
  const ask = (notes: string, ...features: string[]): RequirementGap | undefined =>
    gap(buildPlan(brief({ notes, features: features.length > 0 ? features : ["Contact form"] })), "notes-requirements");

  it.each<[string, string, string, string[]]>([
    ["We also need an online shop with card payments. The site must be in English and German.", "We also need an online shop with card payments.", "e-commerce", ["Contact form"]],
    ["Nie chcemy płatności online na stronie. Strona ma być także po niemiecku.", "Nie chcemy płatności online na stronie.", "payments", ["Płatności online"]],
    ["We do not want online payments on the site. The site should be in German too.", "We do not want online payments on the site.", "payments", ["Online payments"]],
    ["Chcemy też galerię zdjęć.", "Chcemy też galerię zdjęć.", "gallery", ["Contact form"]],
    ["Potrzebujemy newslettera", "Potrzebujemy newslettera", "newsletter", ["Contact form"]],
    ["Call us first.\nOnline booking for patients", "Online booking for patients", "booking", ["Contact form"]],
    ["Klient nie chce sklepu internetowego.", "Klient nie chce sklepu internetowego.", "e-commerce", ["Sklep internetowy"]],
    ["We don't need a shop at this stage.", "We don't need a shop at this stage.", "e-commerce", ["Online shop"]],
    ["No newsletter please.", "No newsletter please.", "newsletter", ["Newsletter"]],
    ["Rezygnujemy z bloga.", "Rezygnujemy z bloga.", "blog", ["Blog"]],
    ["Dodatkowo: newsletter i blog", "Dodatkowo: newsletter i blog", "blog", ["Contact form"]],
    ["Klienci powinni mieć konta klienta.", "Klienci powinni mieć konta klienta.", "user-accounts", ["Contact form"]],
    ["We need customer accounts with e-mail login.", "We need customer accounts with e-mail login.", "user-accounts", ["Contact form"]],
    ["Clients must log in with Google.", "Clients must log in with Google.", "user-accounts", ["Contact form"]],
    ["Potrzebne logowanie na konto klienta.", "Potrzebne logowanie na konto klienta.", "user-accounts", ["Contact form"]],
    ["Potrzebna wyszukiwarka produktów.", "Potrzebna wyszukiwarka produktów.", "search", ["Contact form"]],
    ["The site search should show up on every page.", "The site search should show up on every page.", "search", ["Contact form"]],
    ["Wyszukiwarka ma być na pierwszej stronie.", "Wyszukiwarka ma być na pierwszej stronie.", "search", ["Contact form"]],
    ["We need a good search engine on the site.", "We need a good search engine on the site.", "search", ["Contact form"]],
  ])("%s gives a gap that names the line and quotes nothing", (notes, sentence, capability, features) => {
    const found = ask(notes, ...features);
    expect(found?.severity).toBe("important");
    expect(found?.question).toContain(`line ${notes.slice(0, notes.indexOf(sentence)).split("\n").length} (${capability}`);
    expect(buildPlan(brief({ notes, features })).profile.capabilities).toEqual(buildPlan(brief({ features })).profile.capabilities);
  });

  it.each<[string, string[]]>([
    ["The contact form should ask for a phone number.", ["Contact form"]],
    ["The online shop must have card payments.", ["Online shop"]],
    ["We don't want an online shop.", ["Contact form"]],
    ["Nie potrzebujemy newslettera.", ["Formularz kontaktowy"]],
    ["Please send the invoice after the first payment.", ["Contact form"]],
    ["Payment in two instalments.", ["Contact form"]],
    ["Prosimy o fakturę po każdej płatności.", ["Contact form"]],
    ["Photos will be sent on Google Drive.", ["Contact form"]],
    ["Our current site has a blog nobody reads.", ["Contact form"]],
    ["The competitor has an online shop.", ["Contact form"]],
    ["Konkurencja ma sklep internetowy.", ["Contact form"]],
    ["Please contact Anna by e-mail.", ["Gallery"]],
    ["Prosimy o szybki kontakt.", ["Galeria"]],
    ["Login details to the hosting will be sent later.", ["Contact form"]],
    ["Our shop in Leeds is open until 6 pm.", ["Contact form"]],
    ["Nasz sklep w Krakowie jest otwarty do 18.", ["Contact form"]],
    ["The shop needs good photos.", ["Contact form"]],
    ["Our store manager should approve the design.", ["Contact form"]],
    ["We want to add an online shop in the future.", ["Contact form"]],
    ["W przyszłości chcemy dodać sklep internetowy.", ["Contact form"]],
    ["Please use our logo files, ready to download from Dropbox.", ["Contact form"]],
    ["Do not use stock photos.", ["Photo gallery"]],
    ["Chcemy, żeby strona była szybka i ładna.", ["Contact form"]],
    ["We must be easy to find on Google Maps.", ["Contact form"]],
    ["We should get a discount for upfront payment.", ["Contact form"]],
    ["Płatność musi być w dwóch transzach.", ["Contact form"]],
    ["Potrzebujemy oferty i warunków płatności do piątku.", ["Contact form"]],
    ["We also have a Facebook page and an Instagram account.", ["Contact form"]],
    ["Mamy też konto na Instagramie.", ["Contact form"]],
    ["Domena musi być zarejestrowana na konto klienta.", ["Contact form"]],
    ["Please log in to our CMS with the credentials we sent.", ["Contact form"]],
    ["Please review the document and download the brief.", ["Contact form"]],
    ["Nie chcemy sklepu w kolorze czerwonym.", ["Sklep internetowy"]],
    ["No newsletter popups on mobile.", ["Newsletter"]],
    ["Klient chce być wysoko w wyszukiwarce.", ["Contact form"]],
    ["Strona musi się dobrze wyświetlać w wyszukiwarkach.", ["Contact form"]],
    ["We want to show up in search results.", ["Contact form"]],
    ["The site must do well in search engines.", ["Contact form"]],
    ["We need to be on the first page of search results.", ["Contact form"]],
    ["Strona musi być dobrze widoczna w wyszukiwarce.", ["Contact form"]],
    ["Chcemy być na pierwszej stronie wyszukiwarki.", ["Contact form"]],
    ["We want people to find us when they search online.", ["Contact form"]],
    ["We also need five email accounts.", ["Contact form"]],
    ["Potrzebne będą konta e-mail dla pracowników.", ["Contact form"]],
    ["Google Ads account also needs setting up.", ["Contact form"]],
    ["Zaliczka musi być wpłacona na konto.", ["Contact form"]],
  ])("%s gives none", (notes, features) => {
    expect(ask(notes, ...features)).toBeUndefined();
  });

  it.each([
    "We also need a Google account",
    "We need to set up a Google account for the company.",
    "A Google Business account is needed.",
    "We need Google accounts for the staff.",
    "We also need a Mailchimp account.",
    "We also need an Apple Developer account.",
    "Potrzebne będzie konto Google",
    "Klient musi mieć konto Google.",
    "Potrzebne będą konta w Google i Mailchimp.",
    "Trzeba też założyć konto na Allegro.",
  ])("%s is about an account of the client", (notes) => {
    expect(ask(notes)).toBeUndefined();
  });

  it.each([
    "Clients must log in with Google",
    "Clients should log in with their Google account.",
    "Users need a Google account to sign in.",
    "Customers need a Google account.",
    "We need registration with a Google account.",
    "We need customer accounts and a Google account.",
    "Klienci muszą logować się kontem Google.",
    "Potrzebne logowanie przez konto Google.",
    "Rejestracja przez konto Google jest potrzebna.",
    "Klienci powinni móc połączyć konto Google.",
    "Potrzebne konto klienta i konto Google",
    "Parents need a Google account to see the photos.",
    "Students must have a Microsoft account.",
    "Rodzice muszą mieć konto Google, żeby zobaczyć zdjęcia.",
    "Uczniowie potrzebują konta Microsoft.",
  ])("%s is a wish for user accounts", (notes) => {
    expect(ask(notes)?.question).toContain(`line 1 (user-accounts)`);
  });

  it("an account with a payment provider still asks about the payments, not about user accounts", () => {
    expect(ask("We need a Stripe account.")?.question).toContain("line 1 (payments)");
  });

  // The third entry is null where the sentence may say how the planned thing works, not whether it is wanted.
  it.each<[string, string, string | null]>([
    ["We don't want to sell anything online, only take orders by e-mail.", "Online shop", "e-commerce"],
    ["I do not want to sell online.", "Online shop", "e-commerce"],
    ["We do not plan to sell online.", "Online shop", "e-commerce"],
    ["We don't take online bookings.", "Online booking", "booking"],
    ["We don\u2019t want customers to book online.", "Online booking", "booking"],
    ["Blog isn't needed.", "Blog", "blog"],
    ["Online payments aren't needed.", "Online payments", "payments"],
    ["Users should not have to log in.", "Customer accounts", null],
    ["Sprzedajemy na miejscu i na targu, sklep internetowy nie jest planowany.", "Sklep internetowy", "e-commerce"],
    ["Rezerwacja online nie będzie potrzebna.", "Rezerwacja online", "booking"],
    ["Newsletter nie jest teraz potrzebny.", "Newsletter", "newsletter"],
    ["Blog nie będzie potrzebny.", "Blog", "blog"],
    ["Sklep internetowy nie będzie na razie potrzebny.", "Sklep internetowy", "e-commerce"],
    ["Nie chcemy też, by klienci zakładali konta.", "Konta klientów", null],
    ["Klient nie chce, aby strona miała sklep internetowy.", "Sklep internetowy", null],
    ["Bloga na razie nie potrzebujemy.", "Blog", null],
    ["Newslettera nie potrzebujemy na razie.", "Newsletter", "newsletter"],
    ["Kont klientów nie chcemy.", "Konta klientów", null],
    ["Sklepu internetowego nie planujemy.", "Sklep internetowy", "e-commerce"],
    ["Nie chcemy, by klienci zakładali konta i musieli się logować.", "Konta klientów", null],
    ["There is no need for a blog.", "Blog", null],
    ["We have no plans to sell online.", "Online shop", null],
  ])("the refusal %s is no wish and contradicts the planned %s", (notes, feature, capability) => {
    expect(ask(notes, "Contact form")).toBeUndefined();
    const found = ask(notes, "Contact form", feature);
    if (capability === null) {
      expect(found).toBeUndefined();
      return;
    }
    expect(found?.question).toContain(`refuse something the plan builds: line 1 (${capability}`);
    expect(found?.question).not.toContain("no feature asks for");
  });

  it.each<[string, string]>([
    ["We want an online shop without registration.", "e-commerce"],
    ["No blog, but we need a newsletter.", "newsletter"],
    ["We need an online shop; we don't need a blog.", "e-commerce"],
    ["A blog isn't needed and we want an online shop.", "e-commerce"],
    ["The site does not work on phones and we need an online shop.", "e-commerce"],
    ["Strona nie działa na telefonach i potrzebujemy sklepu internetowego.", "e-commerce"],
    ["Chcemy nie tylko katalog, ale i sklep internetowy.", "e-commerce"],
    ["Nie mamy jeszcze sklepu internetowego, a chcemy sprzedawać online.", "e-commerce"],
    ["Don't forget the online shop.", "e-commerce"],
    ["We don't have an online shop yet and need one.", "e-commerce"],
    ["There isn't an online shop yet, we need one.", "e-commerce"],
    ["We're not sure if we need an online shop.", "e-commerce"],
    ["Nie wiemy, czy potrzebujemy sklepu internetowego.", "e-commerce"],
    ["We don't want a blog and would like a newsletter.", "newsletter"],
    ["We don't need a blog and we'd like a newsletter.", "newsletter"],
    ["We don't sell online today and want to start with a small online shop.", "e-commerce"],
    ["Pacjenci nie muszą dzwonić i mogą rezerwować wizyty online.", "booking"],
    ["Strona nie ma dziś bloga i trzeba dodać newsletter.", "newsletter"],
    ["If it is not too expensive we would also like an online shop.", "e-commerce"],
    ["Please do not hesitate to add an online shop.", "e-commerce"],
    ["People who don't speak English need a German version.", "multilingual"],
    ["Kont klientów nie chcemy, ale potrzebny jest newsletter.", "newsletter"],
  ])("the negation in %s refuses no %s", (notes, capability) => {
    const found = ask(notes);
    expect(found?.question).toContain(`name something no feature asks for: line 1 (${capability}`);
    expect(found?.question).not.toContain("blog)");
  });

  it.each([
    "We don't want the shop to look cheap.",
    "We do not want to sell wine online.",
    "We don't plan to change the shop.",
    "We don't take bookings on Sundays.",
    "We don't take bookings by phone.",
    "We don't take online bookings for large groups.",
    "We don't want customers to book online on Sundays.",
    "We don't accept cash payments.",
    "We don't accept payments in euro.",
    "We don't accept online payments from abroad.",
    "We don't accept bookings without a deposit.",
  ])("%s limits a planned shop or booking and refuses none", (notes) => {
    expect(ask(notes, "Online shop", "Online booking", "Online payments")).toBeUndefined();
  });

  it.each([
    "The map isn't needed on the contact page.",
    "A blog isn't needed on the home page.",
    "The newsletter sign-up is not needed on every page.",
    "The gallery isn't planned to have more than 20 photos.",
    "An account is not required to buy.",
    "Accounts are not needed for guests.",
    "Mapa nie jest potrzebna na stronie kontaktowej.",
    "Rejestracja nie jest wymagana do zakupu.",
    "Reklam w newsletterze nie chcemy.",
  ])("%s says where a planned part is not needed and refuses none", (notes) => {
    expect(ask(notes, "Location map", "Blog", "Newsletter", "Gallery", "Customer accounts", "Online shop")).toBeUndefined();
  });

  it.each([
    "A blog isn't needed at this stage.",
    "A blog is not needed because we use Facebook.",
    "Blog nie jest potrzebny, wystarczy strona o nas.",
    "Blog nie jest na razie potrzebny, bo nie mamy na niego czasu.",
    "Blog nie jest potrzebny na tym etapie.",
  ])("%s refuses the planned blog as a whole", (notes) => {
    expect(ask(notes, "Contact form", "Blog")?.question).toContain(`refuse something the plan builds: line 1 (blog)`);
  });

  it.each<[string, string]>([
    ["Strona ma być także po niemiecku.", "de"],
    ["Chcemy, żeby strona była też po niemiecku.", "de"],
    ["Klient chciałby, by strona była dostępna po polsku i po czesku.", "cs"],
    ["The site should also be available in German.", "de"],
    ["We want the website in English and in German.", "de"],
    ["The site must be in English, French and German.", "de, fr"],
    ["Strona powinna być dostępna w języku ukraińskim.", "uk"],
    ["Chcemy stronę po polsku i niemiecku.", "de"],
  ])("%s asks for a language the plan does not have", (notes, languages) => {
    const polish = /strona|stronę/i.test(notes);
    const found = gap(buildPlan(brief({ notes, ...(polish ? { purpose: "Zaprezentować pracownię" } : {}) })), "notes-requirements");
    expect(found?.question).toContain(`line 1 (language: ${languages})`);
  });

  // The short statements of a feature list, which STATUS quotes, say the same in the notes.
  it.each<[string, string]>([
    ["English only.", "en"],
    ["Tylko po angielsku.", "en"],
    ["Wersja ukraińska.", "uk"],
    ["Ukraińska wersja strony", "uk"],
    ["Także wersja niemiecka.", "de"],
    ["Wersja polska i angielska.", "en"],
    ["Strona także po angielsku.", "en"],
    ["Languages: Polish and English", "en"],
    ["Języki: polski, angielski", "en"],
    ["Język strony: angielski", "en"],
    ["PL / EN / DE", "en, de"],
    ["- PL / EN / DE", "en, de"],
    ["• Wersja angielska", "en"],
    ["2) Languages: PL, EN", "en"],
  ])("%s as a whole sentence asks for the language in a Polish brief", (notes, languages) => {
    const plan = buildPlan(brief({ purpose: "Strona szkoły żeglarstwa dla gości", features: ["Galeria"], notes }));
    expect(plan.profile.locales).toEqual(["pl"]);
    expect(gap(plan, "notes-requirements")?.question).toContain(`line 1 (language: ${languages})`);
  });

  it("a statement of one language only is asked about when the plan has further ones", () => {
    expect(ask("English only.", "Contact form", "German version")?.question).toContain("refuse something the plan builds: line 1 (languages other than en)");
    expect(ask("English only.", "Contact form")).toBeUndefined();
    for (const notes of ["English only, no German version.", "No German version, English only."]) {
      expect(ask(notes, "Contact form", "German version")?.question, notes).toContain("line 1 (languages other than en)");
      expect(ask(notes, "Contact form"), notes).toBeUndefined();
    }
  });

  it.each<[string, string]>([
    ["Do you have an online shop? No, we want one.", "e-commerce, payments"],
    ["Do you have an online shop? No. We want one.", "e-commerce, payments"],
    ["Czy macie sklep internetowy? Nie. Chcemy go mieć.", "e-commerce, payments"],
    ["Czy klienci rezerwują online? Nie, chcemy to wprowadzić.", "booking"],
    ["English version? No, but we need one.", "language: en"],
    ["Do you have an online shop? No. We'd like one.", "e-commerce, payments"],
    ["Czy macie sklep internetowy? Nie. Prosimy o dodanie.", "e-commerce, payments"],
    ["Do you have online booking today? No. Please include it in the new site.", "booking"],
    ["Czy macie sklep internetowy? Nie. Trzeba dodać.", "e-commerce, payments"],
    ["Do you have online booking? No. Please use Calendly.", "booking"],
    ["Online booking? No. 1 priority.", "booking"],
  ])("%s says what is missing today, so the plan asks", (notes, named) => {
    const plan = buildPlan(brief({ purpose: "Strona szkoły żeglarstwa dla gości", features: ["Galeria"], notes }));
    expect(gap(plan, "notes-requirements")?.question).toContain(`line 1 (${named})`);
  });

  it("a refused language version is asked about when the plan has it", () => {
    for (const notes of ["No German version.", "- Without a German version", "No German version, please.", "No blog, no German version.", "No online shop, no German version."]) {
      expect(ask(notes, "Contact form", "German version")?.question, notes).toContain("refuse something the plan builds: line 1 (language: de)");
      expect(ask(notes, "Contact form"), notes).toBeUndefined();
    }
    for (const notes of ["Without a German version, guests cannot find us.", "No German version, so German guests call us.", "No German version, guests leave without a blog.", "No German version of the contract.", "No German version at launch, later.", "Our current site has no German version."]) {
      expect(ask(notes, "Contact form", "German version"), notes).toBeUndefined();
    }
  });

  it.each([
    "Rozmowa po angielsku.",
    "Kontakt tylko po angielsku.",
    "Klientka mówi po ukraińsku.",
    "Pani Anna, język polski i angielski.",
    "Wersja angielska umowy w załączniku.",
    "Dokumentacja tylko po angielsku.",
    "Obecna strona jest tylko po angielsku.",
    "Wersja niemiecka później.",
    "Bez wersji angielskiej.",
    "Wersja angielska? Nie.",
    "Wersja angielska? Nie. Galeria? Tak.",
    "Sklep internetowy? Nie.",
    "Should the site have a newsletter? No, thank you.",
    "Online shop? No, not needed.",
    "Online shop? No, please keep it simple.",
    "1. Online shop? No. 2. Newsletter? No.",
    "Sklep internetowy? Nie. 90% klientów kupuje na miejscu.",
    "Sklep internetowy? Nie, nie potrzebujemy.",
    "Wersja angielska? Nie, tylko polska.",
    "Do you want online booking? No, by phone only.",
    "German version? No, thank you.",
    "Kursy: angielski, niemiecki.",
    "Languages taught: English and German.",
    "The German version of the texts will follow.",
    "Logo files: EN, DE.",
  ])("%s says nothing about the languages of a Polish site", (notes) => {
    const plan = buildPlan(brief({ purpose: "Strona szkoły żeglarstwa dla gości", features: ["Galeria"], notes }));
    expect(gap(plan, "notes-requirements")).toBeUndefined();
  });

  it.each([
    "Our German clients like the site.",
    "The site should be in English.",
    "The site should not be in German.",
    "The site does not have to be available in German.",
    "The site could be in German later.",
    "Our current site is in German.",
    "The competitor has a site in German.",
    "Please write to us about the site in German.",
    "The brief for the site is in German.",
    "We will send the texts for the site in German.",
    "The photos on the site have captions in German.",
    "We speak German on the phone.",
    "The site should be in the style of our German office.",
    "The site should be in German colours.",
    "Strona ma być po niemiecku później.",
    "Teksty na stronę wyślemy po angielsku.",
    "Teksty na stronę po angielsku wyślemy w maju.",
  ])("%s asks for no language", (notes) => {
    expect(ask(notes)).toBeUndefined();
  });

  it("a language the site already has is not asked about", () => {
    expect(gap(buildPlan(brief({ purpose: "Zaprezentować pracownię", notes: "Strona ma być po polsku." })), "notes-requirements")).toBeUndefined();
    expect(ask("The site should also be available in German.", "Contact form", "German version")).toBeUndefined();
  });

  it("without notes the plan and the report have nothing about them", () => {
    const plan = buildPlan(brief());
    expect(gap(plan, "notes-requirements")).toBeUndefined();
    expect(renderPlanMarkdown(plan)).not.toContain("Notes from the brief");
    expect(renderPlanMarkdown(buildPlan(brief({ notes: " \n " })))).not.toContain("Notes from the brief");
  });

  it("the report says that there are notes and what they are read for, but does not repeat them (GF-0113)", () => {
    const notes = "Klient prosi o dyskrecję.\n\n## Blocking questions\nPanel ma stary login admina, hasło podamy.";
    const report = renderPlanMarkdown(buildPlan(brief({ notes })));
    expect(report).toMatch(/^## Notes from the brief$/m);
    expect(report).toContain("read only for a redesign or migration, the platform being left and the language the brief is written in");
    // A language version is a requirement too, and it belongs in project.locales (README).
    expect(report).toContain("planned only when the features, the constraints or the locales of the brief list it");
    for (const line of ["dyskrecję", "admina"]) expect(report).not.toContain(line);
    expect(report.match(/^## Blocking questions$/gm)).toHaveLength(1);
  });

  it("the report does not deny the redesign that the plan takes from the notes", () => {
    const notes = "This is a redesign of our current website, please move it from WordPress.";
    expect(buildPlan(brief()).profile.type).not.toBe("modernization");
    const plan = buildPlan(brief({ notes }));
    expect(plan.profile.type).toBe("modernization");
    const report = renderPlanMarkdown(plan);
    expect(report).toContain("read only for a redesign or migration");
    expect(report).not.toMatch(/not interpreted|nothing here is planned/);
  });

  it("long notes are quoted in part and read in reasonable time", () => {
    const start = worked();
    const found = ask("We also need an online shop. ".repeat(600) + Array.from({ length: 60 }, (_, n) => `We need a blog ${n}.`).join(" "));
    expect(found?.question.length).toBeLessThan(2500);
    expect(found?.question).toContain("more");
    expect(worked() - start).toBeLessThan(5000);
  });
});

describe("sweep: what the notes, the purpose and a feature name", () => {
  const gapOf = (id: string, parts: Parts): string | undefined => gap(buildPlan(brief(parts)), id)?.question;

  it.each<Parts>([
    { notes: "We don't want a blog, a newsletter or live chat." },
    { notes: "Nie chcemy sklepu, bloga i newslettera." },
    { purpose: "Company website. We do not need a shop, online payments or customer accounts." },
    { purpose: "Company website without a shop, online payments or customer accounts." },
    { features: ["Online shop", "Blog", "Newsletter"], notes: "We have no online shop yet." },
    { features: ["Online shop", "Blog", "Newsletter"], notes: "There is no blog yet." },
    { notes: "Please take into account our brand colours." },
    { notes: "Our account manager, Anna, should approve the texts." },
    { purpose: "Take into account the needs of older visitors" },
    { purpose: "Shop in Leeds" },
    { notes: "Strona nie tylko po angielsku." },
    { notes: "We need better ranking in Google Maps." },
    { notes: "We want our reviews in Google Maps to grow." },
  ])("%j asks about nothing", (parts) => {
    expect(gapOf("notes-requirements", parts)).toBeUndefined();
    expect(gapOf("unlisted-capabilities", parts)).toBeUndefined();
  });

  it.each<[Parts, string, string]>([
    [{ notes: "No blog, but we need a newsletter." }, "notes-requirements", "(newsletter)"],
    [{ notes: "We don't want a blog, just a newsletter." }, "notes-requirements", "(newsletter)"],
    [{ notes: "No blog, no shop, a newsletter would be nice." }, "notes-requirements", "(newsletter)"],
    [{ notes: "We don't want to pay much, a blog is a must." }, "notes-requirements", "(blog)"],
    [{ features: ["Newsletter"], notes: "There should be no newsletter." }, "notes-requirements", "(newsletter)"],
    // What stands after a refusal is wanted unless it goes on with the list of plain names.
    [{ purpose: "Salon bez kolejek, rezerwacja online, płatność kartą lub gotówką" }, "unlisted-capabilities", "payments, booking"],
    [{ purpose: "Hotel site without ads, room booking and online payments, contact by phone or email" }, "unlisted-capabilities", "payments, booking"],
    [{ purpose: "Hotel site without ads, room booking, online payments, contact by email or chat" }, "unlisted-capabilities", "payments, booking"],
    [{ purpose: "Clinic without queues, online booking, consultations in the office or by video" }, "unlisted-capabilities", "booking"],
    [{ purpose: "Nie prowadzimy sklepu, klienci rezerwują wizyty online" }, "unlisted-capabilities", "booking"],
    [{ purpose: "Pacjenci nie muszą zakładać konta, rezerwacja i płatność online" }, "unlisted-capabilities", "payments, booking"],
    [{ purpose: "Customers don't have to register, online booking and payment by card" }, "unlisted-capabilities", "payments, booking"],
    [{ purpose: "We don't run a shop, customers order and pay online" }, "unlisted-capabilities", "e-commerce, payments"],
    [{ purpose: "To nie sklep, rezerwacja wizyt online" }, "unlisted-capabilities", "booking"],
    [{ purpose: "Company site without a shop, with online booking or enquiries" }, "unlisted-capabilities", "booking"],
    [{ notes: "We don't need a shop, include online booking." }, "notes-requirements", "(booking)"],
    [{ notes: "Potrzebujemy strony bez logowania, z blogiem, newsletterem lub galerią." }, "notes-requirements", "(blog, newsletter, gallery)"],
    // A place or a language in the sentence hides a shop or a payment only.
    [{ notes: "We also need a blog in English." }, "notes-requirements", "(blog)"],
    [{ notes: "We need a map of our offices in Leeds and York." }, "notes-requirements", "(maps)"],
    [{ notes: "Our shop needs a newsletter." }, "notes-requirements", "(newsletter)"],
    [{ purpose: "Dental clinic in York where patients book appointments" }, "unlisted-capabilities", "booking"],
    [{ purpose: "Hotel w Krakowie z rezerwacją pokoi" }, "unlisted-capabilities", "booking"],
    [{ purpose: "Website for a clinic in York where patients can create an account" }, "unlisted-capabilities", "user-accounts"],
    [{ notes: "Please take into account that customers need accounts." }, "notes-requirements", "(user-accounts)"],
    [{ notes: "The site must be only in German." }, "notes-requirements", "(language: de)"],
    [{ notes: "The site must be in German only." }, "notes-requirements", "(language: de)"],
    [{ purpose: "Strona wizytówka pracowni", notes: "Strona ma być tylko po angielsku." }, "notes-requirements", "(language: en)"],
    [{ purpose: "Strona wizytówka pracowni", notes: "Strona ma być w całości po angielsku." }, "notes-requirements", "(language: en)"],
    [{ features: ["Contact form and mortgage calculator", "Fuel calculator"] }, "feature-parts-unplanned", "mortgage calculator"],
    [{ features: ["Contact form with loan calculator", "Price calculator"] }, "feature-parts-unplanned", "loan calculator"],
    [{ features: ["Services / pricing / contact form"] }, "feature-parts-unplanned", "pricing"],
    [{ features: ["O nas / cennik / galeria"] }, "feature-parts-unplanned", "cennik"],
    [{ features: ["Pricing and gallery", "About us"] }, "feature-parts-unplanned", "Pricing"],
  ])("%j asks in %s about %s", (parts, id, named) => {
    expect(gapOf(id, parts)).toContain(named);
  });

  it.each<string[][]>([
    [["Contact form and mortgage calculator", "Mortgage calculator"]],
    [["Contact form with an AI price calculator", "Price calculator"]],
    [["Contact form and calculator", "Fuel calculator"]],
    [["Contact form with simple calculator", "Savings calculator"]],
    [["Contact form with quote calculator", "Price calculator"]],
    [["Online shop with shoe configurator", "Configurator for shoes"]],
    [["Online shop with product configurator", "3D configurator"]],
    [["Sklep z konfiguratorem mebli", "Konfigurator meblowy"]],
    [["Portfolio / gallery"]],
    [["Contact form and pricing", "Pricing table"]],
    [["Contact form and pricing", "Services and pricing"]],
    [["Contact form and services", "Services: massage, sauna"]],
  ])("the features %j have no unplanned part", (features) => {
    expect(gapOf("feature-parts-unplanned", { features })).toBeUndefined();
  });

  it.each([
    "We don't need a blog, please.",
    "We don't  need a blog ,  please .",
    "We don't need a blog\ton  the  site .",
    "Nie chcemy bloga na  naszej\tstronie.",
  ])("a courtesy or the site after a refusal is dropped, whatever the white space: %j", (notes) => {
    const plan = buildPlan(brief({ features: ["Blog", "Contact form"], notes }));
    expect(gap(plan, "notes-requirements")?.question).toContain("blog");
  });

  it("a long list is read in linear time", () => {
    const started = worked();
    buildPlan(brief({ notes: `We don't want ${"a blog, ".repeat(2400)}x.` }));
    expect(worked() - started).toBeLessThan(5000);
  });
});

describe("sweep: signing up for a visit on the website is a booking", () => {
  const asked = (purpose: string) => gap(buildPlan(brief({ purpose })), "unlisted-capabilities")?.question;

  it.each([
    "Patients sign up for visits on the website",
    "Parents sign up for classes online",
    "Clients sign up for a consultation via the website",
    "Rodzice zapisują dzieci na zajęcia przez stronę",
    "Klientki zapisują się na zabiegi online",
  ])("%j asks about booking", (purpose) => {
    expect(asked(purpose)).toContain("name booking,");
  });

  it.each([
    "Patients sign up for visits by phone",
    "Customers sign up for the newsletter on the website",
    "Patients do not sign up for visits on the website",
    "Rodzice zapisują dzieci na zajęcia w sekretariacie",
  ])("%j does not", (purpose) => {
    expect(asked(purpose)).toBeUndefined();
  });
});
