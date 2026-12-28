/**
 * What a plan makes of wordings that may mean two things: an application or a website about one, a refusal or a wish beside
 * it, a feature that needs a server or personal data, and the gaps that name what was read as a mere page or without a
 * payment or a login. Fictional clients only.
 */
import { describe, expect, it } from "vitest";
import { classifyProject } from "../src/analysis/classify.js";
import { validateBrief, type ProjectBrief } from "../src/brief/schema.js";
import { mayCollectPersonalData } from "../src/knowledge/capabilities.js";
import { withoutRefusals } from "../src/knowledge/text.js";
import { buildPlan } from "../src/plan/build.js";
import { verifyPlan } from "../src/plan/verify.js";
import type { ProjectPlan, RequirementGap } from "../src/types.js";

function briefOf(features: string[], purpose = "Website of a local firm", more: object = {}): ProjectBrief {
  const result = validateBrief({
    project: { name: "Fictional Client", purpose },
    goals: { primaryOutcome: "More enquiries" },
    audience: { primary: "Local customers", regions: ["Poland"] },
    features,
    ...more,
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.brief;
}
const planOf = (features: string[], purpose?: string, more?: object): ProjectPlan => buildPlan(briefOf(features, purpose, more));
const gapOf = (plan: ProjectPlan, id: string): RequirementGap | undefined => plan.gaps.find((gap) => gap.id === id);

describe("an application, or a website about one", () => {
  const typeOf = (purpose: string): string => classifyProject(briefOf(["Pricing"], purpose), []).type;

  it.each([
    // One that exists already.
    "Nasza aplikacja webowa potrzebuje strony internetowej",
    "Nasza aplikacja webowa wymaga strony promocyjnej",
    "Naszą aplikację webową chcemy promować",
    "Nasza aplikacja webowa Kadry24 - strona z opisem i cennikiem",
    "Nasza aplikacja internetowa. Chcemy ją pokazać klientom na stronie.",
    "Nasze forum internetowe potrzebuje strony informacyjnej",
    // A later clause names the website, whatever is on it.
    "Our web app Kadry24: website with features and pricing",
    "Our new web app - website showing features, pricing and FAQ",
    "Our web app helps farmers. Website with screenshots and pricing.",
    "Our web app Kadry24 - website that presents it",
    "Our web app Kadry24. Website that explains how it works.",
    "Our web app helps farmers. A site to promote it.",
    "Our web app Kadry24 - website where companies can request a demo",
    "Web app Kadry24 - website of the company",
    "Web app Kadry24 - website in Polish and English",
    "Our web app helps farmers, website with contact form",
    // Counter-examples that were read so before.
    "Our web app needs a public website",
    "Web app training for beginners",
    "Web application presentation for investors",
    "Community forum of the city council",
    "Forum dyskusyjne wędkarzy, coroczne spotkania na zamku",
    "We want to build a website for our web application",
    "Modern website for a law firm",
    "Potrzebna strona internetowa dla firmy",
  ])("%s is a website", (purpose) => {
    expect(typeOf(purpose)).toBe("marketing-site");
  });

  it.each([
    // A page of each thing, or a function, inside the application.
    "Aplikacja webowa dla teatru. Strona sprzedaży biletów z planem sali.",
    "Aplikacja webowa. Strona aplikacji ma być prosta.",
    "Web app for tour operators. Info page for each trip with live seats.",
    "Web app for tour operators, sales page for each trip",
    "Web application for hotels, info page per room",
    "Web app for restaurants. Presentation page for each dish, edited by the owner.",
    "Web app for sellers. Sales page editor.",
    // What it is for.
    "Web app training planner",
    "Web app training log for runners",
    "Web application training records for a fire brigade",
    "Web app course booking",
    "Web application vendor management",
    "Web app reseller panel",
    "Web app presentation editor",
    // A forum on the web, whoever holds it.
    "Online forum of the student council",
    "Discussion forum of our housing council members",
    "Online forum for the board. Agendas and votes.",
    "Community forum for a housing association, meeting agendas, votes and polls",
    "Forum dyskusyjne spółdzielni, agenda zebrań i głosowania",
    "Forum dyskusyjne dla wędkarzy, bez regularnych spotkań na żywo",
    "Forum dyskusyjne dla wędkarzy, regularne spotkania na żywo",
    // The website stands elsewhere, or is not wanted.
    "Web application for fleet monitoring. Our website stays on WordPress.",
    "Web application for booking courts. The company website already exists.",
    "Web application for fleet monitoring, the company website stays as it is",
    "Aplikacja webowa do obsługi zleceń, strona firmowa nie jest potrzebna",
    "Aplikacja webowa do obsługi zleceń. Strona firmowa już istnieje.",
    // Usual openings.
    "We want to build a web application for beekeepers",
    "I need to build a web app for my shop",
    "We are building a web application for schools",
    "Modern web application for fleets",
    "Nowoczesna aplikacja webowa dla flot",
    "Potrzebna aplikacja webowa do obsługi zleceń",
  ])("%s is an application", (purpose) => {
    expect(typeOf(purpose)).toBe("web-application");
  });
});

describe("a refusal takes only what it stands before", () => {
  it.each([
    ["Bez wychodzenia z domu wyślij dokumenty", "z domu wyslij dokumenty"],
    ["Bez opłat powiadomienia SMS", "powiadomienia sms"],
    ["No ads forum", "forum"],
    ["No login photo upload", "photo upload"],
    ["Alerts when a road is closed", "alerts when a road is closed"],
    ["Powiadomienia o produktach niedostępnych", "powiadomienia o produktach niedostepnych"],
    ["Nie tylko forum", "nie tylko forum"],
    ["No push notifications", ""],
    ["Bez powiadomień", ""],
    ["Quote calculator without comments or uploads", "quote calculator"],
    ["Cost calculator. We do not need a dashboard.", "cost calculator | we do"],
    ["Comments are closed", ""],
    ["Komentarze wyłączone", ""],
  ])("%s leaves %j", (text, left) => {
    expect(withoutRefusals(text)).toBe(left);
  });
});

describe("personal data in a feature that no rule knows, however it is worded", () => {
  const collects = (source: string): boolean => mayCollectPersonalData({ source, custom: true });

  it.each([
    ...["Zgłoś drogę zamkniętą", "Request parts that are not available", "Send a message when shop is closed"],
    ...["Bez wychodzenia z domu wyślij dokumenty", "Bez czekania zapisz dziecko na zajęcia", "Without leaving home send us your documents"],
    ...["Nie masz czasu wyślij zdjęcie", "Not sure what you need send us a photo"],
    ...["Signing contracts online", "E-signing of agreements", "Electronic signing", "Applying for a job", "Applying to volunteer"],
    ...["Requesting quotes", "Requesting repairs", "Zapisy w księgarni na spotkanie autorskie"],
    ...["Click here to order", "Call us to order", "Scan QR code to order", "Button to order", "Choose a cake to order"],
    ...["Możliwość wysłania CV", "Zarejestruj swojego psa", "Przesłanie dokumentów"],
  ])("%s may collect it", (source) => {
    expect(collects(source)).toBe(true);
  });

  it.each([
    ...["Kitchens to order", "Curtains and blinds to order", "Zapisy w księgach", "Book signing dates", "Applying for a grant: how we help"],
    ...["Nasze przesłanie", "Rejestrowanie znaków towarowych", "No uploads", "No petition", "Zapisy zamknięte", "Land surveys and maps"],
  ])("%s says nothing of it", (source) => {
    expect(collects(source)).toBe(false);
  });
});

describe("a feature that a static site may not serve, however it is worded", () => {
  const asks = (feature: string): boolean => {
    const plan = planOf(["Our team", feature], undefined, { project: { name: "Test", purpose: "Website of a local firm", type: "marketing-site" } });
    expect(plan.features.at(-1), feature).toMatchObject({ custom: true });
    return gapOf(plan, "server-need") !== undefined;
  };

  it.each([
    ...["Alerts when a road is closed", "Notification when a product is not available", "Powiadomienia o produktach niedostępnych"],
    ...["Bez opłat powiadomienia SMS", "Bez reklam forum dla rodziców", "No ads forum", "Not moderated forum", "No delay real-time departures"],
    ...["Komentarze do przepisów", "Comments by the readers", "Comments by our members", "Legal comments from users", "Match comments by fans"],
    ...["Komentarze do ustawy od mieszkańców", "Komentarze gospodarcze czytelników"],
    ...["SMS alert system for residents", "Price alert service", "Job alert service", "Economic forum for members to post", "Forum gospodarcze online dla członków"],
    ...["Możliwość dodania ogłoszenia", "Możliwość wgrania plików", "Przesłanie plików", "Realtime departures board", "Add an event", "Dodaj nowe ogłoszenie"],
  ])("%s is asked about", (feature) => {
    expect(asks(feature)).toBe(true);
  });

  it.each([
    ...["Kalkulator kosztów, bez powiadomień", "Quote calculator, no file uploads", "Cost calculator. We do not need a dashboard."],
    ...["Kalkulator kosztów, nie potrzebujemy panelu administratora", "Match comments by the coach", "Komentarze do ustawy", "Alert systems installation"],
  ])("%s is not", (feature) => {
    expect(asks(feature)).toBe(false);
  });
});

describe("what is read as a mere page, or without a payment or a login, is named", () => {
  it("names every page that says more than a usual page name, once", () => {
    const plan = planOf(["O nas", "FAQ", "Contact", "Galeria", "Opening hours", "O nas, cennik i kontakt", "Opinie klientów", "English only", "Bez newslettera", "Menu with wines", "Oferta: strzyżenie, koloryzacja"]);
    const gap = gapOf(plan, "content-pages");
    expect(gap?.severity).toBe("optional");
    for (const text of [gap?.question, gap?.assumption]) expect(text?.match(/"[^"]*"/g)).toEqual(['"Menu with wines"', '"Oferta: strzyżenie, koloryzacja"']);
    expect(gap?.assumption).toContain("without a function for visitors, a payment or a login");
    expect(plan.assumptions.filter((assumption) => assumption.startsWith("content-pages: "))).toHaveLength(1);
    expect(verifyPlan(plan)).toMatchObject({ ok: true });
  });

  it.each([["O nas", "FAQ", "Contact", "Galeria"], ["Regulamin i polityka prywatności", "Nasz zespół", "Price list"]])("says nothing beside usual pages alone: %s", (...features) => {
    const ids = planOf(features).gaps.map(({ id }) => id);
    for (const id of ["content-pages", "payment-unplanned", "accounts-unplanned"]) expect(ids).not.toContain(id);
  });

  it.each([
    ...["Paid job offers in Germany", "Płatny parking", "Opłaty za odbiór śmieci", "Paid consultations with a dietitian"],
  ])("asks whether %s is paid on the website", (feature) => {
    const plan = planOf([feature, "O nas"]);
    expect(plan.profile.capabilities).not.toContain("payments");
    const gap = gapOf(plan, "payment-unplanned");
    expect(gap).toMatchObject({ severity: "important", field: "features" });
    expect(gap?.question).toContain(`The plan has no payments, but "${feature}" may mean that something is paid`);
    expect(gap?.assumption).toContain("at the place or by bank transfer");
    // Said once: not among the pages as well.
    expect(gapOf(plan, "content-pages")).toBeUndefined();
    expect(verifyPlan(plan)).toMatchObject({ ok: true });
  });

  it.each([
    ...["Płatność na miejscu gotówką lub kartą", "Rezerwacja online, płatność na miejscu", "Online booking, pay at the salon", "Numer konta do wpłat", "Donate blood"],
    ...["Free entry, no fees", "Wstęp wolny, bez opłat", "Payroll services", "Bezpłatne konsultacje"],
  ])("does not ask it about %s", (feature) => {
    expect(gapOf(planOf([feature]), "payment-unplanned")).toBeUndefined();
  });

  it("does not ask what a feature refuses or another gap asks", () => {
    expect(gapOf(planOf(["Paid internships", "No online payments"]), "payment-unplanned")).toBeUndefined();
    const plan = planOf(["Paid internships"], "Website of a school that sells its courses online");
    expect(gapOf(plan, "unlisted-capabilities")?.question).toContain("payments");
    expect(gapOf(plan, "payment-unplanned")).toBeUndefined();
  });

  it("tells the payments of other features from a page and a booking that speak of money", () => {
    const plan = planOf(["Online payments for courses", "Paid job offers in Germany", "Paid consultations, online booking"]);
    expect(plan.profile.capabilities).toContain("payments");
    expect(gapOf(plan, "content-pages")?.assumption).toContain('The payments of the plan are for its other features, not for "Paid job offers in Germany".');
    expect(gapOf(plan, "payment-unplanned")?.question).toBe(
      'The plan has payments for other features only, but "Paid consultations, online booking" may mean that something is paid: is it to be paid on the website?',
    );
  });

  it("asks whether visitors log in where a feature speaks of it and the plan has no accounts", () => {
    const plan = planOf(["Over 500 registered users"]);
    expect(plan.profile.capabilities).not.toContain("user-accounts");
    expect(gapOf(plan, "accounts-unplanned")?.question).toBe(
      'The plan has no user accounts, but "Over 500 registered users" may mean that visitors log in: do they need an account on the website for it?',
    );
    for (const features of [["Our accounts on Instagram"], ["Konta bankowe dla firm"], ["User accounts"], ["Kalkulator ceny bez logowania"]]) {
      expect(gapOf(planOf(features), "accounts-unplanned"), features[0]).toBeUndefined();
    }
  });
});

describe("an application whose purpose also names a website, or a community forum, which may be a meeting", () => {
  /** The question about the type, as severe as the reading is uncertain, and the type the plan goes on with. */
  const typeQuestion = (purpose: string): [string, string | undefined] => {
    const plan = planOf(["Pricing"], purpose);
    return [plan.classification.type, gapOf(plan, "project-type")?.severity];
  };

  it.each([
    ...["Our web app is ready and needs a website", "Our web app helps farmers. We need a website for it.", "Our web app Farmio. The website must show pricing."],
    ...["Our web app Farmio. We want a website with pricing and contact.", "Our web app Farmio - website is needed", "Our discussion forum for parents has no website yet, we need one"],
  ])("%s is asked about as a website", (purpose) => {
    expect(typeQuestion(purpose)).toEqual(["marketing-site", "important"]);
  });

  it.each([
    ...["Aplikacja webowa Rolnik24 - strona z opisem funkcji", "Aplikacja webowa Rolnik24 potrzebuje strony internetowej", "Aplikacja webowa Rolnik24. Potrzebujemy strony z cennikiem i kontaktem."],
    ...["Web app Farmio needs a new website", "Web app needs a public website", "Web application for booking courts. The company website already exists."],
    ...["Community forum, every Tuesday at the library", "Community forum at the town hall", "Community forum for seniors, free coffee and talks", "Community forum for hobby potters"],
  ])("%s is asked about as an application", (purpose) => {
    expect(typeQuestion(purpose)).toEqual(["web-application", "important"]);
  });

  it.each([
    ...["Web application for monitoring a delivery fleet", "Aplikacja webowa do obsługi zleceń", "Web app for our dealers, a page per dealer with orders"],
    ...["Online community forum for gardeners", "Discussion forum for parents", "Forum dyskusyjne dla ogrodników"],
  ])("%s is plainly one", (purpose) => {
    expect(typeQuestion(purpose)).toEqual(["web-application", "optional"]);
  });
});

describe("a function beside a capability that does not bring it", () => {
  const ids = (...features: string[]): string[] => planOf(["O nas", ...features]).gaps.filter(({ question }) => features.some((feature) => question.includes(`"${feature}"`))).map(({ id }) => id);

  it.each([
    ...["Comments under news posts", "Aktualności z komentarzami", "Nie tylko artykuły, ale też forum", "News with SMS alerts"],
    ...["Photo gallery with voting", "Gallery where guests upload photos", "Map where walkers add their routes", "Mapa z powiadomieniami o korkach"],
    ...["Downloads and uploads for students", "Saved searches", "Contact form and a forum", "Newsletter i forum"],
  ])("%s may need a server", (feature) => {
    expect(ids(feature)).toContain("server-need");
  });

  it.each([
    ...["Photo gallery", "Blog", "Aktualności", "Map with directions", "Price list to download", "Blog without comments", "Galeria zdjęć, bez głosowania"],
    // The form, the newsletter, the booking and the panel for editing do this themselves.
    ...["Application form with email notification", "Newsletter and job alerts", "Rezerwacja i powiadomienia SMS o wizycie", "Panel administracyjny do edycji menu"],
  ])("%s does not", (feature) => {
    expect(ids(feature)).not.toContain("server-need");
  });

  it.each([
    ...["Galeria obrazów na sprzedaż", "Galeria ze sprzedażą zdjęć", "Galeria zdjęć z możliwością zakupu", "Photo gallery where clients can buy prints", "Gallery prints for sale"],
    ...["Sell my photos as downloads", "Pliki do pobrania po opłaceniu", "Opłać wizytę przez stronę"],
  ])("%s may be paid on the website", (feature) => {
    expect(ids(feature)).toContain("payment-unplanned");
  });

  it.each([
    ...["Flats for sale", "Mieszkania na sprzedaż", "Kalkulator opłacalności fotowoltaiki", "Formularz kontaktowy do działu sprzedaży", "Blog about selling houses", "Photo gallery"],
  ])("%s says nothing of a payment", (feature) => {
    expect(ids(feature)).not.toContain("payment-unplanned");
  });

  it.each(["Password protected galleries for clients", "Galeria chroniona hasłem", "Photo gallery with a password for parents"])("%s has a door of its own", (feature) => {
    // Who may see it is one question (site-access); that it is open to every visitor would be wrong beside it.
    expect(ids(feature)).toContain("site-access");
    expect(ids(feature)).not.toContain("accounts-unplanned");
  });
});

describe("a refusal beside something that is wanted", () => {
  it.each([
    ["Paid consultations, online booking", "No online shop"],
    ["Paid downloads of knitting patterns", "No online shop"],
    ["Paid newsletter", "Bez sklepu"],
    ["Płatne konsultacje z prawnikiem", "Bez sklepu internetowego"],
  ])("%s is asked about beside %s", (feature, refusal) => {
    expect(gapOf(planOf([feature, refusal]), "payment-unplanned")?.question).toContain(`"${feature}"`);
  });

  it.each(["No online payments", "Bez płatności online", "No online shop or payments"])("%s answers the question", (refusal) => {
    expect(gapOf(planOf(["Paid consultations, online booking", refusal]), "payment-unplanned")).toBeUndefined();
  });

  it.each([
    ...["Zapłać rachunek bez logowania", "Bez konta zapłać za parking", "Without an account pay for parking", "Płatny dostęp do sauny, bez rezerwacji"],
  ])("%s asks for a payment", (feature) => {
    expect(gapOf(planOf([feature]), "payment-unplanned")?.question).toContain(`"${feature}"`);
  });

  it.each([
    ...["Order without online payment", "Zamówienie bez płatności online", "No hassle appointment booking", "No obligation quote request", "Print your ticket without login"],
    ...["Report a fault without registration", "Sprawdź status zlecenia bez logowania", "Bez rejestracji zapisz dziecko na obóz", "No login photo upload", "Vote without an account"],
  ])("%s is named by a question of the plan", (feature) => {
    const plan = planOf(["O nas", feature]);
    expect(plan.gaps.some(({ question }) => question.includes(`"${feature}"`))).toBe(true);
    expect(gapOf(plan, "payment-unplanned")).toBeUndefined();
  });

  it("says that nothing is built for a feature read as refused", () => {
    const plan = planOf(["Order without online payment", "No online shop"]);
    expect(gapOf(plan, "refused-features")).toMatchObject({ severity: "optional", field: "features" });
    expect(gapOf(plan, "refused-features")?.assumption).toMatch(/^Read as refused, with nothing built for them: "Order without online payment"\./);
    expect(verifyPlan(plan)).toMatchObject({ ok: true });
  });

  it.each([
    ...["No online shop", "Bez sklepu internetowego", "No user accounts", "Bez płatności online", "Bez kont klientów", "Nie potrzebujemy bloga", "We don't need a blog", "We do not want an online shop", "No comments"],
    ...["English only, no German version"],
  ])("%s alone is a plain refusal", (feature) => {
    expect(gapOf(planOf([feature]), "refused-features")).toBeUndefined();
    expect(gapOf(planOf([feature]), "payment-unplanned")).toBeUndefined();
  });

  it.each(["Darowizny rzeczowe, bez wpłat", "We do not want online payments on the site."])("%s refuses the payment", (feature) => {
    expect(gapOf(planOf([feature]), "payment-unplanned")).toBeUndefined();
  });
});

describe("what a costly capability was read from", () => {
  it.each([
    ["payment-provider", "Donations", 'Online payments are planned for "Donations"; if nothing is paid on the website, the client says so instead.'],
    ["booking-provider", "Online booking", 'Online booking is planned for "Online booking"; if nobody books on the website, the client says so instead.'],
    ["product-catalog", "Online shop", 'An online store is planned for "Online shop"; if nothing is sold on the website, the client says so instead.'],
    ["account-access", "Customer accounts", 'User accounts are planned for "Customer accounts"; if nobody logs in on the website itself, the client says so instead.'],
    // Read as accounts although everybody sees it: the question shows the client what the plan made of it.
    ["account-access", "Oferta widoczna dla zalogowanych i niezalogowanych", 'planned for "Oferta widoczna dla zalogowanych i niezalogowanych"'],
  ])("the question %s names it, so a wrong reading is seen: %s", (id, feature, sentence) => {
    const question = gapOf(planOf(["Contact form", feature]), id)?.question;
    expect(question).toContain(sentence);
    expect(question).not.toContain("Contact form");
  });

  it.each(["Accounts are created by our staff", "Sign in with Google", "Wholesale zone, accounts approved by us", "Admin login so we can edit the menu"])(
    "%s: nobody is let in by an assumption",
    (feature) => {
      const gap = gapOf(planOf([feature]), "account-access");
      expect(gap?.assumption).toBe("Accounts are opened the way the brief says. Where it does not say who may open one, nobody can register alone until the client confirms it: until then the client adds or approves each account.");
    },
  );

  it.each([[["Online shop", "Retailers log in to see trade prices"]], [["Sklep internetowy", "Panel administratora z logowaniem", "Bez kont klientów"]]])(
    "%j: a shop lets nobody in by an assumption either",
    (features) => {
      const assumption = gapOf(planOf(features), "account-access")?.assumption;
      expect(assumption).toContain("nobody can register alone until the client confirms it");
      expect(assumption).not.toContain("register themselves");
    },
  );

  it("who gets an account is asked only when there are accounts", () => {
    expect(gapOf(planOf(["Contact form"]), "account-access")).toBeUndefined();
  });
});

describe("a function beside what a feature was read as", () => {
  it.each([
    ["Galeria i porównywarka ofert", "porównywarka ofert"],
    ["Blog, customers can add reviews", "customers can add reviews"],
    ["Blog, klienci mogą dodawać opinie", "klienci mogą dodawać opinie"],
    ["Newsletter i powiadomienia o nowych ofertach", "powiadomienia o nowych ofertach"],
    ["Galeria, import ofert z Asari", "import ofert"],
    ["Class booking with member profiles", "member profiles"],
    ["Newsletter i profile członków", "profile członków"],
  ])("%s asks about it", (feature, part) => {
    expect(gapOf(planOf([feature]), "feature-parts-unplanned")?.question).toContain(part);
  });

  it.each(["Contact form and team member profiles", "Blog i profile członków zarządu"])("%s: a page about the team is no function", (feature) => {
    expect(gapOf(planOf([feature]), "feature-parts-unplanned")).toBeUndefined();
  });

  it.each(["Blog, news from the shop", "Online shop with orders by customers", "Sklep internetowy i zamówienia", "Contact form and map"])("%s asks nothing more", (feature) => {
    expect(gapOf(planOf([feature]), "feature-parts-unplanned")?.question ?? "").not.toMatch(/order|zamów|news|map/i);
  });

  it.each([
    [["Galeria i porównywarka ofert", "Porównywarka ofert"], undefined],
    [["Blog, customers can add reviews", "Customers can add reviews"], undefined],
    // A page is not planned by a function that has its name in it.
    [["Photo gallery and offer", "Offer comparison tool"], "offer"],
    [["Photo gallery and reviews", "Customers can add reviews"], "reviews"],
  ])("%j: a function of its own is planned, a page of that name is not", (features, part) => {
    const question = gapOf(planOf(features), "feature-parts-unplanned")?.question;
    if (part === undefined) expect(question).toBeUndefined();
    else expect(question).toContain(part);
  });
});
