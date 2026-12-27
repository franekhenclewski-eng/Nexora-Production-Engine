/**
 * Features of many industries that one word used to take away: the word of a page, of a card, of an order or of a
 * sign-up decided the reading, and the rest of the feature was in no workflow and no question. Each table has the wording
 * that was read wrongly, in Polish and English, and the counter-examples that must keep their reading.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { classifyProject } from "../src/analysis/classify.js";
import { excludedCapabilities, normalizeFeatures } from "../src/analysis/features.js";
import { featurePartsGap } from "../src/analysis/unplanned.js";
import { mayCollectPersonalData } from "../src/knowledge/capabilities.js";
import { containsTerm } from "../src/knowledge/text.js";
import { buildPlan } from "../src/plan/build.js";
import { verifyPlan } from "../src/plan/verify.js";
import type { Capability, ProjectPlan } from "../src/types.js";

type Reading = "page" | "custom" | "excluded" | Capability[];

function reading(source: string): Reading {
  const [feature] = normalizeFeatures([source]);
  if (!feature) throw new Error(`no feature for "${source}"`);
  if (feature.capabilities.length > 0) return feature.capabilities;
  if (feature.standardPage) return "page";
  return feature.custom ? "custom" : "excluded";
}

function brief(purpose: string, features: string[], industry?: string): ProjectBrief {
  return {
    project: { name: "Test", purpose },
    goals: { primaryOutcome: "More enquiries" },
    audience: { primary: "Local customers" },
    ...(industry === undefined ? {} : { business: { industry } }),
    features,
  };
}

/** The plan of a brief, which a program that builds from it must accept. */
function planOf(purpose: string, features: string[], industry?: string): ProjectPlan {
  const plan = buildPlan(brief(purpose, features, industry), { today: "2026-12-27" });
  const verified = verifyPlan(JSON.parse(JSON.stringify(plan)));
  expect(verified.ok ? [] : verified.problems).toEqual([]);
  return plan;
}

const gapIds = (plan: ProjectPlan): string[] => plan.gaps.map((gap) => gap.id);

describe("a function told with a page word is a function, not that page", () => {
  it.each([
    // Filters, sorting, comparison
    "Product filters",
    "Filtrowanie produktów według parametrów",
    "Baza ofert z filtrami",
    "Event calendar with filters",
    "Filterable events list",
    "Filter doctors by specialty",
    "Grafik zajęć z filtrami",
    "Product catalogue with technical filters",
    "Sort projects by date",
    "Compare products",
    "Product comparison",
    "Porównywarka produktów",
    "Porównanie ofert",
    // Messages
    "Email alerts about new job offers",
    "Price drop alerts for products",
    "Notifications about new events",
    "Powiadomienia o nowych ofertach",
    // Data from and to other systems
    "Import ofert z Asari",
    "Import ofert bez duplikatów",
    "Import produktów z pliku CSV",
    "Eksport ofert na portale",
    "Product export to CSV",
    "Synchronizacja oferty z Allegro",
    "Synchronisation of products with the warehouse",
    "Import produktów",
    "Eksport produktów do Allegro",
    "Produkty z filtrami rozmiaru i koloru",
    "Product filters for size and colour",
    "Moderacja wydarzeń dodanych przez użytkowników",
    "Dodawanie wydarzeń",
    "Import ofert z niemieckiego portalu",
    "Generowanie dokumentów z szablonu",
    // Kept for later
    "Saved products",
    "Zapisane oferty",
    "Wishlist of products",
    "Lista życzeń produktów",
    // A workspace of one person
    "Panel lekarza",
    "Panel trenera",
    "Panel dla trenerów",
    "Kalendarz trenera",
    "Kalendarz dostępności lekarzy",
    "Doctor's panel",
    "Doctors' availability calendar",
    // Questions, documents, prices of one customer
    "Ask a lawyer",
    "Ask the doctor",
    "Zadaj pytanie prawnikowi",
    "Generowanie certyfikatu ukończenia kursu",
    "Generating offers as PDF",
    "Versioned documentation",
    "Dokumentacja wersjonowana",
    "Customer-specific price lists",
    "Price lists per customer",
    "Indywidualne cenniki dla kontrahentów",
    // Added by visitors and firms
    "Sellers list their own products",
    "Sprzedawcy dodają swoje produkty",
    "Customers can review products",
    "Klienci mogą dodawać opinie",
    "Dodawanie opinii o produktach",
    "Dodaj opinię o produkcie",
    "Write a review",
    "Post a job offer",
    // The smallest order
    "Minimum order value per product",
    "Minimalna kwota zamówienia dla produktów",
  ])("custom: %s", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it.each([
    // Goods, trades and services with the same words
    "Oferta filtrów powietrza",
    "Water filters - product catalogue",
    "Filters for water - products",
    "Products with HEPA filters",
    "Oferta okapów z filtrami węglowymi",
    "Filtrowanie wody - oferta usług",
    "Sorting machines - products",
    "Sortowanie odpadów - oferta",
    "Import and export services",
    "Usługi importu i eksportu",
    "Import of products from China",
    "Eksport produktów do Niemiec",
    "Synchronised swimming events",
    "Eksport produktów do Czech",
    "Eksport produktów za granicę",
    "Import produktów z Portugalii",
    "Import produktów z Wietnamu",
    "Export of products to Norway",
    "Export of products worldwide",
    "Produkty z filtrami UV",
    "Product filters for vacuum cleaners",
    "Air filter products",
    "Oferta z filtrami do wody",
    "Wystawianie opinii psychologicznych",
    "Prowadzenie i moderacja wydarzeń",
    "Generowanie dokumentów - usługi",
    "Lead generation services",
    "Usługi generowania leadów",
    // Talks and articles
    "Panel discussion speakers",
    "Panel ekspertów",
    "Panel prawnika - program konferencji",
    "Doctor panel discussion",
    "Questions to ask a lawyer",
    "Ask our team",
    // Ordinary pages
    "Event calendar",
    "Kalendarz wydarzeń",
    "Compare pricing plans",
    "Porównanie pakietów - cennik",
    "Usługi, ceny indywidualne",
    "Indywidualna oferta dla każdego klienta",
    "Cennik i minimalna kwota zamówienia",
    "Terms and minimum order value",
    "Our favourite products",
    "Products saved from landfill",
    "Our partners list",
    "Customer reviews",
    "Opinie klientów",
    "Leave us a review on Google",
    // Told to us, not to the visitor
    "Dodaj opinie klientów",
    "Add a testimonials section",
    "We publish job offers",
    // The plan names the system for these pages already (NX-AUD-092)
    "Price list synced with our ERP",
    "Cennik zsynchronizowany z naszym ERP",
  ])("still a page: %s", (source) => {
    expect(reading(source)).toBe("page");
  });

  it.each(["Application form with email notification", "Formularz zgłoszeniowy z powiadomieniem e-mail"])(
    "a form that sends a notification is still a form: %s",
    (source) => {
      expect(reading(source)).toEqual(["contact-form"]);
    },
  );

  it.each(["No product filters", "Bez importu ofert"])("a refused function is not planned as one: %s", (source) => {
    expect(reading(source)).not.toBe("custom");
  });

  it.each(["Compare products without an account", "Product filters, no login"])("a waived account does not hide the function: %s", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it("the plan asks about the import and plans it", () => {
    const plan = planOf("Strona biura nieruchomości", ["Import ofert z Asari", "O nas", "Formularz kontaktowy"], "nieruchomości");
    expect(plan.gaps.find((gap) => gap.id === "custom-features")?.question).toContain("Import ofert z Asari");
    expect(plan.workflows.some((workflow) => workflow.name.includes("Import ofert z Asari"))).toBe(true);
  });
});

describe("a purpose that is an application or a forum", () => {
  const typeOf = (purpose: string, features: string[] = ["Pricing"]): string =>
    classifyProject(brief(purpose, features), normalizeFeatures(features).flatMap((feature) => feature.capabilities)).type;

  it.each([
    "Web application for monitoring a delivery fleet",
    "A simple web app for managing campaigns",
    "Web-based application for portfolio managers",
    "Aplikacja webowa do obsługi zleceń",
    "Aplikacja webowa dla firm transportowych",
    "Budowa aplikacji internetowej dla spedycji",
    "Community forum for hobby potters",
    "Online forum about bees",
    "Forum dyskusyjne dla ogrodników",
    "Internetowe forum miłośników kolei",
    "Webowa aplikacja do obsługi zleceń serwisu",
    "Zbudować aplikację webową dla kuriera",
    "Stworzyć aplikację internetową do rezerwacji kortów",
    "Responsive web app for beekeepers",
    "Responsywna aplikacja webowa dla pszczelarzy",
    // The words that tell a page or an event, in the work of an application
    "Web application for scheduling meetings",
    "Aplikacja webowa do planowania spotkań",
    "Web app for website monitoring",
    "Web app for conference attendees, replaces a spreadsheet",
    "Community forum for conference interpreters",
  ])("web-application: %s", (purpose) => {
    expect(typeOf(purpose)).toBe("web-application");
  });

  it.each([
    ["Website for our web application", "marketing-site"],
    ["Strona naszej aplikacji webowej", "marketing-site"],
    ["Web application development agency", "marketing-site"],
    ["Web applications for small businesses, company website", "marketing-site"],
    ["Aplikacje webowe dla firm - strona wykonawcy", "marketing-site"],
    ["Web app landing page", "landing-page"],
    ["Community forum event on housing", "marketing-site"],
    ["Company website with a forum of ideas", "marketing-site"],
    ["Our web app needs a public website that wins new customers", "marketing-site"],
    ["Our web app needs a new customer area", "marketing-site"],
    ["Web app builder for restaurants - product website", "marketing-site"],
    ["Web application hosting for small firms", "marketing-site"],
    ["Internet forum archive of an old club", "marketing-site"],
    ["Web app for beekeepers: product website", "marketing-site"],
    ["Aplikacja internetowa - wizytówka kancelarii", "marketing-site"],
    ["Aplikacja webowa dla szkół - strona produktu", "marketing-site"],
    ["Online forum on climate policy, 12 May, conference website", "marketing-site"],
    ["Community forum of the district, monthly meetings in the town hall", "marketing-site"],
    ["Forum internetowe - konferencja branży e-commerce", "marketing-site"],
  ])("%s is a %s", (purpose, type) => {
    expect(typeOf(purpose)).toBe(type);
  });

  it("a shop keeps its type, which says more", () => {
    expect(typeOf("Web application for selling seeds", ["Online shop"])).toBe("e-commerce");
  });

  it.each<[string, Reading]>([
    ["Private messages", ["user-accounts"]],
    ["Prywatne wiadomości między członkami", ["user-accounts"]],
    ["Role-based access", ["user-accounts"]],
    ["Role i uprawnienia", ["user-accounts"]],
    ["Panel pracodawcy", ["user-accounts"]],
    // Counter-examples
    ["Team member profiles", "page"],
    ["Board and staff member profiles", "page"],
    ["Profile członków zespołu", "page"],
    ["Profile członków zarządu", "custom"],
    ["Member profiles of the choir", "custom"],
    ["Orchestra member profiles", "custom"],
    ["Chamber of commerce member profiles", "custom"],
    ["Law firm member profiles", "custom"],
    ["Profile członków stowarzyszenia", "custom"],
    ["Profile członków orkiestry", "custom"],
    ["Profile członków klubu", "custom"],
    ["Prywatne wiadomości na Facebooku", "custom"],
    ["Contact us by private message on Instagram", ["contact-form"]],
    ["Admin panel with user roles", ["cms"]],
    ["Panel pracodawców na targach", "custom"],
  ])("%s", (source, expected) => {
    expect(reading(source)).toEqual(expected);
  });

  it.each(["No private messages", "No user roles", "Bez prywatnych wiadomości"])("%s refuses that use, not the accounts", (source) => {
    const features = normalizeFeatures(["User accounts", source]);
    expect(excludedCapabilities(features)).toEqual([]);
    expect(features[1]?.excluded).toBe(true);
  });

  it.each([
    ["Web application for monitoring a delivery fleet", ["Live vehicle dashboard with charts", "Role-based access", "Audit log"]],
    ["Community forum for hobby potters", ["Member profiles", "Private messages", "Forum threads"]],
    ["Portal z ofertami pracy", ["Panel pracodawcy", "Powiadomienia o nowych ofertach", "Oferty pracy"]],
  ])("%s is planned with a server", (purpose, features) => {
    const plan = planOf(purpose, features);
    expect(plan.classification.type).toBe("web-application");
    expect(plan.stack.runtime).toBe("server");
    expect(plan.stack.data).not.toBeNull();
  });
});

describe("what only signed-in customers see needs accounts", () => {
  it.each([
    "Cennik widoczny po zalogowaniu",
    "Ceny widoczne po zalogowaniu",
    "Oferta dla zalogowanych",
    "Price list for registered customers",
    "Cennik dla zarejestrowanych klientów",
    "Price list for logged-in customers",
    "Prices visible after login",
    "Forum for registered users",
    "Registered customers can see prices",
    "Registered members only",
    "Registered user area",
    "Registered customers area",
    "For our registered customers",
    "Tylko dla zarejestrowanych użytkowników",
    "Zarejestrowani klienci widzą ceny",
    "Ceny widoczne dla zarejestrowanych firm",
    "Prices visible to registered companies",
    "Panel kontrahenta",
    "Strefa hurtownika",
    "Dealer portal",
  ])("user-accounts: %s", (source) => {
    expect(reading(source)).toEqual(["user-accounts"]);
  });

  it.each<[string, Reading]>([
    ["Nie pokazuj cen niezalogowanym", "custom"],
    ["Cennik dostępny bez zalogowania", "page"],
    ["Price list", "page"],
    ["Flight hours logged in 2025", "custom"],
    ["About our 5000 registered nurses", "page"],
    // Says who the client is, how many there are, or whose words they are
    ["Registered member of the national dental council", "custom"],
    ["Our dentists are registered members of the council", "custom"],
    ["Zarejestrowany członek izby lekarskiej", "custom"],
    ["Over 5000 registered users", "custom"],
    ["Zarejestrowani użytkownicy w liczbach", "custom"],
    ["Registered client testimonials", "page"],
    ["Registered client money protection", "custom"],
    ["Accounting for registered companies", "custom"],
    ["Księgowość dla zarejestrowanych firm", "custom"],
  ])("%s keeps its reading", (source, expected) => {
    expect(reading(source)).toEqual(expected);
  });

  it.each([
    ["Website of a dental practice", ["Registered member of the national dental council", "Services", "Contact form"], "dentist"],
    ["Strona chóru", ["Profile członków chóru", "Kalendarz koncertów"], "chór"],
  ])("%s, whose people are only described, stays a static site", (purpose, features, industry) => {
    const plan = planOf(purpose, features, industry);
    expect([plan.classification.type, plan.stack.runtime]).toEqual(["marketing-site", "static"]);
  });

  it("a wholesaler's prices are not planned as a public page", () => {
    const plan = planOf("Strona hurtowni", ["Cennik widoczny po zalogowaniu", "Indywidualne cenniki dla kontrahentów"], "hurtownia");
    expect(plan.classification.type).toBe("web-application");
    expect(plan.stack.runtime).toBe("server");
    expect(plan.dependencies.map((dependency) => dependency.id)).toContain("legal-documents");
  });
});

describe("paying the client in person is no online payment", () => {
  it.each([
    "Płatność kartą w gabinecie",
    "Płatność w salonie",
    "Płatność w naszym salonie",
    "Płatność kartą na miejscu",
    "Płatność kartą przy odbiorze",
    "Płatność kartą lub gotówką w salonie",
    "Płatność kartą lub gotówką na miejscu",
    "Możliwość płatności kartą w kancelarii",
    "Przyjmujemy płatności kartą w warsztacie",
    "Zapłać kartą w recepcji",
    "Akceptujemy karty płatnicze",
    "Przyjmujemy karty i gotówkę",
    "Pay by card at the reception",
    "Payment at the clinic",
    "Card payments accepted at our garage",
    "Payment by card or cash at the front desk",
    "Payment on collection",
    "Pay by card at pickup",
    "We accept cards",
    "We accept credit and debit cards",
    "We also accept cards",
    // At the client's home, at a ticket desk, in a school
    "Płatność kartą u klienta",
    "Płatność kartą w domu klienta",
    "Płatność kartą u montera",
    "Płatność gotówką lub kartą u kierowcy",
    "Płatność kartą w kasie",
    "Płatność kartą w kasie muzeum",
    "Płatność w szkole",
    "Pay by card in the taxi",
    "Pay by card to the driver",
    "Payment at the box office",
    "Card payment at the customer's home",
    "Apple Pay in the salon",
    "Payment at the clinic with Apple Pay",
  ])("page: %s", (source) => {
    expect(reading(source)).toBe("page");
  });

  it.each([
    "Płatność kartą online",
    "Akceptujemy płatności online kartą",
    "Płatność BLIK w salonie",
    "Płatność kartą lub BLIK w salonie",
    "Płatność kartą lub gotówką",
    "Płatność w gabinecie lub online",
    "Płatność w gabinecie, online lub przelewem",
    "Płatność na miejscu lub online",
    "Zapłać online lub w recepcji",
    "Płatności w sklepie",
    "Online payment or pay at the clinic",
    "Card payment at the clinic or online",
    "Payment at the clinic or by Klarna",
    "Payment at the salon or by payment link",
    "Payment at the clinic or by Google Pay",
    "Płatność w gabinecie lub Klarna",
    "Płatność na miejscu lub PayPo",
    "Płatność w gabinecie lub Google Pay",
    "Płatność w salonie lub Apple Pay",
    "Płatność w salonie lub linkiem",
    "Płatność w salonie lub przez link do płatności",
    "Płatność w salonie albo na raty przez internet",
    "Płatność BLIK u klienta",
    "Płatność w kasie lub online",
    "Płatność w gabinecie albo PayPalem",
    "Pay by card in the taxi or in the app",
    "We accept card payments",
  ])("payments: %s", (source) => {
    expect(reading(source)).toEqual(["payments"]);
  });

  it.each<[string, Reading]>([
    ["Płatność w gabinecie i rezerwacja online", ["booking"]],
    ["Rezerwacja online, płatność w salonie", ["booking"]],
    ["Płatności i umawianie wizyt w gabinecie", ["payments", "booking"]],
    ["Płatność w sklepie internetowym", ["e-commerce", "payments"]],
    ["We accept cards in our online shop", ["e-commerce", "payments"]],
    ["Akceptujemy karty Multisport", "custom"],
    ["Przyjmujemy karty pacjentów", "custom"],
    ["We don't accept cards", "custom"],
    // Told to us: the site is to take them
    ["Accept credit cards", "custom"],
    ["Accepting credit cards", "custom"],
    ["Ability to accept credit cards", "custom"],
    ["We accept cards and Klarna", "custom"],
    ["Nie przyjmujemy płatności kartą w gabinecie", "excluded"],
    ["Kalkulator raty, płatność w salonie", "custom"],
  ])("%s", (source, expected) => {
    const features = reading(source);
    expect(Array.isArray(features) ? [...features].sort() : features).toEqual(Array.isArray(expected) ? [...expected].sort() : expected);
  });

  it.each([
    ["Strona hydraulika", ["Płatność kartą u klienta", "Cennik"], "hydraulik"],
    ["Website of a private museum", ["Payment at the box office", "Opening hours"], "museum"],
  ])("%s with cards taken in person is a static site and not blocked", (purpose, features, industry) => {
    const plan = planOf(purpose, features, industry);
    expect([plan.stack.runtime, plan.readiness]).toEqual(["static", "ready-with-assumptions"]);
  });

  it("a payment that may also be made through a provider is planned", () => {
    const plan = planOf("Physiotherapy clinic", ["Online booking", "Payment at the clinic or by Klarna"], "physiotherapy");
    expect(plan.profile.capabilities).toEqual(expect.arrayContaining(["booking", "payments"]));
    expect(plan.stack.runtime).toBe("server");
  });

  it("a dentist who takes cards gets a plan that is not blocked", () => {
    const plan = planOf("Strona gabinetu", ["Rejestracja na wizytę", "Płatność kartą w gabinecie"], "stomatologia");
    expect(plan.readiness).not.toBe("blocked");
    expect(gapIds(plan)).not.toContain("payment-provider");
  });
});

describe("an ordered service is no product of a shop", () => {
  it.each([
    "Zamów sprzątanie online",
    "Zamów mycie okien online",
    "Zamów tłumaczenie przysięgłe online",
    "Zamów przegląd techniczny online",
    "Zamów naprawę telefonu przez stronę",
    "Zamów usługę online",
    "Zamów usługi sprzątania online",
    "Zamówienia usług online",
    "Order a cleaning online",
    "Order carpet cleaning online",
    "Order a translation online",
    "Order translation services online",
    "Order a home inspection on our website",
    "Order a repair online",
    "Order a service online",
    "Zamów koszenie trawnika online",
    "Zamów czyszczenie dywanów online",
    "Zamów pranie i prasowanie online",
    "Zamów wywóz śmieci online",
    "Zamów dezynsekcję online",
    "Zamów montaż online",
    "Zamów cięcie online",
    "Zamów audyt online",
    "Zamów sprzątanie biur i części wspólnych online",
    "Zamów tłumaczenie książki online",
    "Zamówienie koszenia online",
    "Order lawn mowing online",
    "Order a car wash online",
    "Order laundry online",
    "Order a deep clean online",
    "Order proofreading online",
    "Online ordering of cleaning services",
    "Online ordering of services",
  ])("custom: %s", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it.each([
    "Zamów środki do sprzątania online",
    "Zamów sprzątanie lub kup środki czystości online",
    "Zamów części i naprawę online",
    "Zamów książkę o sprzątaniu online",
    "Zamów catering online",
    // Goods in the same order, before or after the service
    "Zamów usługi i produkty online",
    "Zamów usługę lub produkt online",
    "Zamów naprawę lub części online",
    "Zamów przegląd i części online",
    "Zamawianie usług i produktów online",
    "Zamów produkty i usługi online",
    "Order repairs and parts online",
    "Order services or products online",
    "Order products and services online",
    // A book, not the work of a translator
    "Order Bible translations online",
    "Zamów nowe tłumaczenie Biblii online",
    "Zamów angielskie tłumaczenie książki online",
    "Zamów opony z montażem online",
    "Order laundry detergent online",
    "Order window cleaning products online",
    "Order cleaning products online",
    "Order a cleaning kit online",
    "Order repair parts online",
    "Order inspection report templates online",
    "Order a cleaning or buy cleaning products online",
    "Food order service online",
    "Order online",
    // Buying it is a sale
    "Kup usługę online",
    "Buy a service online",
  ])("still a shop: %s", (source) => {
    expect(reading(source)).toEqual(["e-commerce", "payments"]);
  });

  it.each<[string, Reading]>([
    ["Zamów wizytę online", ["booking"]],
    ["Umów wizytę lub zamów sprzątanie online", ["booking"]],
    ["Jak zamówić usługę", "page"],
    ["Website translation", ["multilingual"]],
  ])("%s", (source, expected) => {
    expect(reading(source)).toEqual(expected);
  });

  it.each([
    ["Strona ogrodnika", "Zamów koszenie trawnika online", "ogrodnictwo"],
    ["Website of a car wash", "Order a car wash online", "car wash"],
  ])("%s is not planned as a shop", (purpose, feature, industry) => {
    const plan = planOf(purpose, [feature, "Contact form"], industry);
    expect([plan.classification.type, plan.readiness]).toEqual(["marketing-site", "ready-with-assumptions"]);
  });

  it("a cleaning firm is not blocked on a payment provider and is asked how the order works", () => {
    const plan = planOf("Strona firmy sprzątającej", ["Zamów sprzątanie online", "Cennik"], "sprzątanie");
    expect(plan.classification.type).toBe("marketing-site");
    expect(plan.readiness).not.toBe("blocked");
    expect(plan.gaps.find((gap) => gap.id === "custom-features")?.question).toContain("Zamów sprzątanie online");
  });
});

describe("an age check beside the basket is asked about", () => {
  const asked = (...sources: string[]): string | undefined => featurePartsGap(normalizeFeatures(sources))?.question;

  it.each([
    ["Age check at checkout", "Age check at checkout"],
    ["Online shop with age verification", "age verification"],
    ["Checkout with an age gate", "age gate"],
    ["Potwierdzenie pełnoletności przy kasie i w koszyku", "Potwierdzenie pełnoletności przy kasie"],
    ["Sklep internetowy z weryfikacją wieku", "weryfikacją wieku"],
    ["Sklep z winem i kontrola wieku klienta", "kontrola wieku klienta"],
  ])("%s", (source, part) => {
    expect(asked(source)).toContain(`"${part}"`);
  });

  it.each([
    "Sklep internetowy bez weryfikacji wieku",
    "Online shop, no age check",
    "Blog about age verification",
    "Contact form with the child's age",
    "Booking for all ages",
  ])("not asked: %s", (source) => {
    expect(asked(source)).toBeUndefined();
  });

  it("another feature that asks for it plans it, whatever it is called", () => {
    expect(asked("Age check at checkout", "Age verification")).toBeUndefined();
    expect(asked("Sklep internetowy z weryfikacją wieku", "Potwierdzenie pełnoletności")).toBeUndefined();
  });

  it("on its own it is a bespoke feature", () => {
    expect(reading("Age verification")).toBe("custom");
    expect(reading("Weryfikacja wieku")).toBe("custom");
  });
});

describe("paid notices and content, dues and offerings need a payment provider", () => {
  it.each([
    "Premium subscription",
    "Paid job listings",
    "Płatne ogłoszenia",
    "Płatne wyróżnienie oferty",
    "Ofiara online",
    "Online giving",
    "Datki",
    "Składki członkowskie online",
    "Online membership fees",
    "Tithes and offerings",
    "Online tithe",
    "Opłacanie składek członkowskich",
    "Opłacanie składek online",
    "Paid content for subscribers",
    "Płatne treści dla czytelników",
  ])("payments: %s", (source) => {
    expect(reading(source)).toEqual(["payments"]);
  });

  it.each(["Paid membership with bonus episodes", "Free and paid membership", "Paid content and paid memberships", "Płatne członkostwo z dodatkowymi odcinkami"])(
    "a paid membership needs accounts and payments: %s",
    (source) => {
      expect([...(reading(source) as Capability[])].sort()).toEqual(["payments", "user-accounts"]);
    },
  );

  it.each<[string, Reading]>([
    ["Membership portal", ["user-accounts"]],
    ["Paid membership plans", "page"],
    ["Płatne członkostwo - cennik", "page"],
    ["No paid membership", "excluded"],
    ["Bez płatnego członkostwa", "custom"],
    ["Paid membership application form", ["contact-form"]],
    ["Premium subscription pricing", "page"],
    ["Cennik płatnego dostępu", "page"],
    ["Bezpłatny dostęp do kursów", "custom"],
    ["Bezpłatne ogłoszenia", "custom"],
    ["Paid internships", "custom"],
    ["Ofiary wypadków", "custom"],
    ["Numer konta do datków", "page"],
    ["Kalkulator składek online", "custom"],
    // A building, a place with a gate, the work of an agency, a job that is paid, a duty of an employer
    ["About the tithe barn", "page"],
    ["Tithe barn hire", "custom"],
    ["Płatny dostęp do plaży", "custom"],
    ["Płatny dostęp do kortów", "custom"],
    ["Płatny dostęp do wifi", "custom"],
    ["Paid access to the beach", "custom"],
    ["Paid access road", "custom"],
    ["Paid content services", "page"],
    ["Paid content and social media services", "page"],
    ["Paid content campaigns", "custom"],
    ["Płatne treści w kampaniach reklamowych", "custom"],
    ["Paid job offers in Germany", "page"],
    ["Opłacanie składek ZUS", "custom"],
    ["Membership dues are paid at the club", ["user-accounts"]],
  ])("%s keeps its reading", (source, expected) => {
    expect(reading(source)).toEqual(expected);
  });

  it.each(["No paid listings", "Bez płatnych ogłoszeń"])("%s refuses that use, not the payments of the shop", (source) => {
    expect(excludedCapabilities(normalizeFeatures(["Online shop", source]))).toEqual([]);
  });

  it("a membership paid on the website is one", () => {
    expect([...(reading("Membership is paid on our website") as Capability[])].sort()).toEqual(["payments", "user-accounts"]);
  });

  it.each([
    ["Wedding venue", ["Tithe barn hire", "Gallery", "Contact form"], "wedding venue"],
    ["Strona kąpieliska", ["Płatny dostęp do plaży", "Cennik"], "turystyka"],
    ["Marketing agency", ["Paid content and social media services", "Contact form"], "marketing agency"],
    ["Strona biura rachunkowego", ["Opłacanie składek ZUS", "Formularz kontaktowy"], "biuro rachunkowe"],
  ])("%s takes no payment on the site and is not blocked", (purpose, features, industry) => {
    const plan = planOf(purpose, features, industry);
    expect([plan.stack.runtime, plan.readiness]).toEqual(["static", "ready-with-assumptions"]);
  });

  it("the plan of a podcast with paid membership waits for the provider", () => {
    const plan = planOf("Podcast website", ["Paid membership with bonus episodes", "Episodes"], "media");
    expect(gapIds(plan)).toContain("payment-provider");
    expect(plan.profile.capabilities).toEqual(expect.arrayContaining(["payments", "user-accounts"]));
  });
});

describe("signing up for a training session is a booking", () => {
  it.each([
    "Zapisz się na trening",
    "Zapisz się na treningi personalne",
    "Zapisy na trening próbny",
    "Rejestracja na trening",
    "Sign up for a trial session",
    "Sign up for a training session",
    "Sign up for a trial class",
    "Register for a yoga session",
    "Sign up for yoga",
    "Sign up for pilates online",
    "Sign up for a massage",
    "Zapisz się na jogę",
    "Zapisz się na masaż relaksacyjny",
    "Zapisz się na sesję coachingową",
    "Zapisz się na sesję terapeutyczną",
    "Zapisz się na sesję zdjęciową",
  ])("booking: %s", (source) => {
    expect(reading(source)).toEqual(["booking"]);
  });

  it.each<[string, Capability[]]>([
    ["Sign up for training platform", ["user-accounts"]],
    ["Zapisz się na plan treningowy", ["user-accounts"]],
    ["Rejestracja treningów", ["user-accounts"]],
    ["Free trial sign-up", ["user-accounts"]],
    ["Sign up for a workout plan", ["user-accounts"]],
    ["Sign up for the yoga platform", ["user-accounts"]],
    ["Sign up for yoga newsletter", ["newsletter"]],
    ["Registration for conference sessions", ["contact-form"]],
    ["Registration for a conference with coaching sessions", ["contact-form"]],
    ["Rejestracja na wydarzenie i trening pokazowy", ["contact-form"]],
    ["Registration form for training sessions", ["contact-form"]],
    ["Zapisz się na newsletter treningowy", ["newsletter"]],
  ])("%s is not: %j", (source, expected) => {
    expect(reading(source)).toEqual(expected);
  });

  it("a yoga studio stays a static marketing site", () => {
    const plan = planOf("Strona studia jogi", ["Zapisz się na jogę", "Grafik", "Cennik"], "joga");
    expect([plan.classification.type, plan.stack.runtime]).toEqual(["marketing-site", "static"]);
  });

  it("a fitness club stays a static marketing site", () => {
    const plan = planOf("Strona klubu fitness", ["Grafik zajęć", "Zapisz się na trening", "Cennik karnetów"], "fitness");
    expect(plan.classification.type).toBe("marketing-site");
    expect(plan.stack.runtime).toBe("static");
    expect(plan.profile.capabilities).toEqual(["booking"]);
  });
});

describe("second reading: the words beside the one that decides", () => {
  it.each([
    "Płatność w hotelu lub z góry przez internet",
    "Płatność na miejscu lub przelewem online",
    "Płatność w recepcji lub szybkim przelewem",
    "Płatność w kasie muzeum lub przez stronę",
    "Płatność w klubie albo na stronie internetowej",
    "Płatność w hotelu lub na stronie",
    "Płatność w gabinecie lub zdalnie",
    "Płatność w recepcji hotelu lub online",
    "Płatność w gabinecie, a za teleporady online",
    "Płatność gotówką, kartą lub online",
    "Płatność kartą na miejscu lub z góry online",
    "Zapłata kartą przy odbiorze albo z góry na stronie",
    "Pay at the hotel or in advance online",
    "Pay on arrival or prepay online",
    "Pay at the salon or online by card",
    "Pay in person or online",
    "Pay at the hotel reception or via our website",
    "Payment at the clinic or securely online",
    "Pay at the shop counter or online",
    "Pay in person or through PayPal",
    "Pay in the studio by card or online",
    "Card payment at the salon or upfront online",
  ])("paid at the place, or online: %s", (source) => {
    expect(reading(source)).toEqual(["payments"]);
  });

  it.each([
    "Payment is taken at the salon",
    "Card payments at the vet",
    "Payment at the campsite reception",
    "Payments in the library",
    "Płatność kartą w naszych gabinetach",
    "Płatność kartą możliwa we wszystkich naszych salonach",
    "Płatność w sekretariacie szkoły",
    "Płatność u notariusza",
    "Płatność kartą na basenie",
    "Płatność w przedszkolu",
    "Płatność w kawiarni",
    "Płatność w urzędzie",
    "Płatność w salonie i strona po angielsku",
    "Płatność tylko w salonie, bez płatności online",
    "Pay at the hotel, not online",
    "Możliwość zapłaty kartą u fryzjera w salonie",
  ])("paid at the place alone: %s", (source) => {
    expect(reading(source)).toEqual("page");
  });

  it.each([
    "Płatny dostęp do ścianki wspinaczkowej",
    "Płatny dostęp do parku linowego",
    "Płatny dostęp do bazy noclegowej",
    "Paid access to the climbing wall",
    "Paid access to the campsite showers",
    "Paid access to the golf course",
    "Paid content disclosure",
    "Oznaczenie płatnych treści",
    "Płatne ogłoszenia w gazecie - jak zlecić",
    "Przyjmowanie płatnych ogłoszeń w redakcji",
    "Datki rzeczowe dla schroniska",
    "Zbiórka rzeczowa dla schroniska",
  ])("paid entry to a place, a notice in print and gifts in kind are no online payment: %s", (source) => {
    expect(reading(source)).toEqual("custom");
  });

  it.each([
    "Darowizny pieniężne i rzeczowe online",
    "Płatne ogłoszenia online",
  ])("money and notices online are paid there: %s", (source) => {
    expect(reading(source)).toEqual(["payments"]);
  });

  it.each([
    "Profile członków drużyny",
    "Profile członków drużyny piłkarskiej",
    "Profile członków grupy muzycznej",
    "Profile członków OSP",
    "Profile członków teatru",
    "Member profiles of our dance group",
    "Member profiles of the jazz trio",
    "Member profiles of our rugby squad",
    "Member profiles of the research group",
    "Link to our trade portal",
    "Link to the dealer portal on another domain",
    "Button to our wholesale portal",
    "Przycisk do panelu klienta",
  ])("the members of a team, and a link to a portal, need no accounts: %s", (source) => {
    expect(reading(source)).toEqual("custom");
  });

  it.each([
    "Customer portal",
    "Links to partner portals and a client portal",
    "Link to our customer portal and user login",
    "Panel klienta z linkiem do faktur",
  ])("its own portal needs them: %s", (source) => {
    expect(reading(source)).toEqual(["user-accounts"]);
  });

  it.each([
    "Zapisz się na masaż pleców",
    "Zapisz się do fryzjera online",
    "Zapisz się do lekarza online",
    "Zapisz się na manicure",
    "Zapisz się na strzyżenie",
    "Zapisz się na masaż gorącymi kamieniami",
    "Zapisz się na bezpłatną konsultację",
    "Sign up for a deep tissue massage",
    "Sign up for hot yoga",
    "Sign up for a free consultation",
    "Register for a consultation",
  ])("signing up for an activity is a booking: %s", (source) => {
    expect(reading(source)).toEqual(["booking"]);
  });

  it.each([
    "Sign up for a free account",
    "Sign up for our yoga community",
    "Sign up for the consultation portal",
    "Zapisz się na konsultacje społeczne",
    "Zapisz się do bazy lekarzy",
    "Zapisz się do programu lojalnościowego",
  ])("signing up for an account is none: %s", (source) => {
    expect(reading(source)).toEqual(["user-accounts"]);
  });

  it.each([
    "Oferta mieszkań z możliwością filtrowania",
    "Możliwość dodania opinii",
    "Możliwość wystawienia opinii o produkcie",
    "Możliwość porównania produktów",
    "Integracja oferty z Allegro",
    "Reviews left by customers after purchase",
    "Customers rate the products",
    "Allow customers to review products",
    "Menu with allergen filter",
    "Opinie dodawane przez klientów",
    "Alert o nowych ofertach pracy",
    "Obserwowane oferty",
    "User-submitted events",
    "Aktualna dostępność produktów w sklepach",
  ])("a function, however it is worded: %s", (source) => {
    expect(reading(source)).toEqual("custom");
  });

  it.each([
    "Export products to 30 countries",
    "Export offer",
    "Import produktów prosto od producentów",
    "Import of products directly from growers",
    "Usługa sortowania produktów",
    "Kalendarz lekarzy dyżurnych",
    "Wystawianie opinii i orzeczeń psychologicznych",
    "Wydarzenia i powiadomienia parafialne",
  ])("the trade of the client, told with the word of a function: %s", (source) => {
    expect(reading(source)).toEqual("page");
  });

  it.each([
    "Aplikacja przeglądarkowa do planowania produkcji",
    "Browser-based application for school timetables",
    "Custom web application for a dental lab",
    "I want a web app for my cleaning business staff",
    "We are looking for a web application to manage orders",
    "Chciałbym aplikację webową do zarządzania zleceniami",
    "Development of a web application for warehouse management",
    "Opracowanie aplikacji webowej do obsługi zgłoszeń",
    "Small web app for a family bakery to plan deliveries",
    "Web application for farmers. The site shows weather data and field records",
    "Web app for our dealers, a page per dealer with orders",
    "Web app for tenants, website must work on phones",
    "Web app - a site where neighbours share tools",
    "Community forum for dog owners, monthly meetings announced",
    "Online community forum for gardeners",
  ])("the application itself: %s", (purpose) => {
    expect(classifyProject(brief(purpose, ["Contact form"]), ["contact-form"]).type).toBe("web-application");
  });

  it.each([
    "Aplikacja webowa do faktur - strona internetowa produktu",
    "Aplikacja webowa do faktur, strona marketingowa",
    "Web application prototype presentation page",
    "Web application testers for hire",
    "Web app training for beginners",
    "Web application integrator for hospitals",
    "Web app vendor presenting its products",
    "We are looking for a web app developer",
    "Building web apps for clinics",
    "Bespoke web app studio",
    "Discussion forum evenings at the library",
    "Community forum of the parish council - agendas and minutes",
    "Community forum meetings in the town hall",
  ])("a website about one, or a meeting: %s", (purpose) => {
    expect(classifyProject(brief(purpose, ["Contact form"]), ["contact-form"]).type).toBe("marketing-site");
  });
});

/** The same reading whatever the order of the capabilities. */
const sorted = (value: Reading): Reading => (Array.isArray(value) ? [...value].sort() : value);
const expectReading = (source: string, expected: Reading): void => {
  expect(sorted(reading(source))).toEqual(sorted(expected));
};

describe("what is paid for, and where", () => {
  // A gate and a website both sell access, and no list of places tells them apart. The plan asks, and waits for nobody.
  it.each([
    "Paid access",
    "Paid access for subscribers",
    "Paid access to a private Discord group",
    "Paid access to case studies",
    "Paid access to courses",
    "Paid access to courses and webinars",
    "Paid access to courses, no price list",
    "Paid access to garden design guides",
    "Paid access to gym plans",
    "Paid access to our photo gallery",
    "Paid access to our recipes",
    "Paid access to practice tests",
    "Paid access to the beach and to our online guides",
    "Paid access to the changing rooms",
    "Paid access to the climbing wall",
    "Paid access to the gym's online classes",
    "Paid access to the museum archive",
    "Paid access to the sauna, pay at the reception, not online",
    "Paid access to training plans",
    "Płatny dostęp do bazy danych",
    "Płatny dostęp do biblioteki nagrań",
    "Płatny dostęp do e-gazety",
    "Płatny dostęp do galerii zdjęć ślubnych",
    "Płatny dostęp do kursów",
    "Płatny dostęp do kursów, cennik na osobnej stronie",
    "Płatny dostęp do numerów archiwalnych",
    "Płatny dostęp do opinii ekspertów",
    "Płatny dostęp do plaży",
    "Płatny dostęp do siłowni online",
    "Płatny dostęp do strefy premium",
    "Płatny dostęp do strefy ucznia",
    "Płatny dostęp do tarasu widokowego",
    "Płatny dostęp do zamkniętej strefy",
    "Płatny dostęp do zamkniętych treści",
  ])("paid access is asked about, not taken for an online payment: %s", (source) => {
    const plan = planOf("Website of the company", [source, "Contact form"]);
    expect(plan.profile.capabilities).not.toContain("payments");
    expect(plan.readiness).toBe("ready-with-assumptions");
    expect(plan.gaps.find((gap) => gap.id === "payment-unplanned")?.question).toContain(`"${source}"`);
  });

  it.each<[string, Reading]>([
    ["Płatny dostęp do sauny, oferta dla grup", "page"],
    ["Płatny dostęp do siłowni, oferta karnetów", "page"],
    ["Płatny dostęp do basenu i serwis rowerów", "custom"],
    ["Paid access to the swimming pool, lessons for children", "custom"],
    ["Paid access to the pool and swimming lessons", "custom"],
    ["Płatny dostęp do basenu, kursy pływania", "custom"],
  ])("the gate of a place is none, whatever else the feature names: %s", expectReading);

  it.each<[string, Reading]>([
    ["Płatny dostęp do zamku", "custom"],
    ["Płatny dostęp do zamkniętego parkingu", "custom"],
    ["Paid access to our private fishing lake", "custom"],
    ["Paid access to the garden", "custom"],
  ])("the gate of a place alone: %s", expectReading);

  it.each<[string, Reading]>([
    ["Paid content labelled as premium", ["payments"]],
    ["Paid content behind a paywall, labelled", ["payments"]],
    ["Płatne treści z informacją o autorze", ["payments"]],
    ["Płatne treści bez reklam", ["payments"]],
    ["Paid content for readers, no advertising", ["payments"]],
    ["Paid content for subscribers, marketing newsletter", ["payments", "newsletter"]],
  ])("content that readers pay for, though advertising or a label is named: %s", expectReading);

  it.each<[string, Reading]>([
    ["Płatne ogłoszenia w gazecie i w internecie", ["payments"]],
    ["Płatne ogłoszenia na portalu i w gazecie", ["payments"]],
    ["Paid listings, in print and online", ["payments"]],
    ["Płatne ogłoszenia drobne - jak zamieścić ogłoszenie", ["payments"]],
    ["Płatne ogłoszenia o pracę, jak zamieścić ofertę", ["payments"]],
  ])("notices that are paid online as well as in print: %s", expectReading);

  it.each<[string, Reading]>([
    ["Płatne ogłoszenia na łamach tygodnika", "custom"],
    ["Paid listings in the newspaper", "custom"],
  ])("notices in print alone: %s", expectReading);

  it.each<[string, Reading]>([
    ["Darowizny rzeczowe i finansowe", ["payments"]],
    ["Zbiórka rzeczowa i pieniężna", ["payments"]],
    ["Donations in kind and money", ["payments"]],
    ["Cash and in-kind donations", ["payments"]],
    ["Datki rzeczowe i przelew online", ["payments"]],
  ])("money beside gifts in kind, in either order: %s", expectReading);

  it.each<[string, Reading]>([
    ["Darowizny finansowe i rzeczowe", ["payments"]],
    ["Zbiórka rzeczowa - lista potrzeb", "custom"],
    ["Donations in kind, drop-off hours", "custom"],
  ])("gifts: %s", expectReading);

  it.each<[string, Reading]>([
    ["Płatne ogłoszenia, cennik", ["payments"]],
    ["Paid listings with a price list", ["payments"]],
    ["Paid membership, price list", ["payments", "user-accounts"]],
    ["Paid membership and a price list", ["payments", "user-accounts"]],
    ["Płatne członkostwo, bez cennika", ["payments", "user-accounts"]],
    ["Odpłatne członkostwo", ["payments", "user-accounts"]],
  ])("a price list beside it, or a refused one, takes no payment away: %s", expectReading);

  it.each(["Płatne ogłoszenia - cennik", "Cennik płatnych ogłoszeń", "Price list for paid listings", "Paid listings price list"])(
    "the price list itself is a page: %s",
    (source) => {
      expect(reading(source)).toBe("page");
    },
  );
});

describe("paid at the place, or on the website", () => {
  it.each<[string, Reading]>([
    ["Payment on site and online booking", ["booking"]],
    ["Płatność na miejscu i internetowa rezerwacja", ["booking"]],
    ["Pay in person and online catalogue", "page"],
    ["Płatność na miejscu i internetowy cennik", "page"],
    ["Payment on site and information on our website", "page"],
    ["Payment on site and online or phone booking", ["booking"]],
    ["Płatność na miejscu i internetowa lub telefoniczna rezerwacja", ["booking"]],
    ["Płatność na miejscu, online i telefonicznie umówisz wizytę", ["booking"]],
    ["Payment on site and online or by phone", ["payments"]],
    ["Płatność na miejscu, online lub telefonicznie", ["payments"]],
    ["Payment on site and online in advance", ["payments"]],
    ["Płatność na miejscu i online przy rezerwacji", ["booking", "payments"]],
    ["Płatność na miejscu i online przed wizytą", ["booking", "payments"]],
  ])("online after \"and\" is a way to pay, or describes the next thing: %s", expectReading);

  it.each<[string, Reading]>([
    ["Membership fees paid once a year", "page"],
    ["Membership fees paid monthly at the club", "page"],
    ["Membership is paid yearly by bank transfer", ["user-accounts"]],
    ["Membership is paid at the club and you can apply online", ["user-accounts"]],
    ["Membership fees paid at the club with online registration", ["user-accounts"]],
    ["Membership is paid at the club and information is on our website", ["user-accounts"]],
    ["Membership paid online", ["payments", "user-accounts"]],
    ["Membership is paid at the club or online", ["payments", "user-accounts"]],
    ["Membership is paid with a card online", ["payments", "user-accounts"]],
    ["Membership paid by direct debit through our website", ["payments", "user-accounts"]],
    ["Membership is paid on the website when you register", ["payments", "user-accounts"]],
  ])("a membership that is paid, and where: %s", expectReading);

  it.each([
    "Płatność w gabinecie lub teleporada online",
    "Płatność w gabinecie albo spotkanie online",
    "Płatność w studiu lub lekcje online",
    "Płatność w warsztacie lub śledzenie naprawy online",
    "Płatność w biurze albo zadzwoń lub napisz przez stronę",
    "Pay at the hotel or cancel online",
    "Pay at the clinic or claim from your insurer online",
    "Pay at the counter or message us on the website",
    "Pay at the garage, or track your repair online",
  ])("only at the place, and what else is named is asked about: %s", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it.each([
    // An account number or an invoice that is shown there
    "Płatność w recepcji lub przelewem na konto podane na stronie",
    "Płatność w kasie lub przelewem według danych na stronie",
    "Payment in person or by invoice sent via the website",
    // Several places, or a word that says which
    "Pay by card at our clinics",
    "Pay by card at the dental clinic",
    "Payment by card at the theatre",
    "Pay by card at any of our offices",
  ])("only at the place: %s", (source) => {
    expect(reading(source)).toBe("page");
  });

  it.each<[string, Capability[]]>([
    ["Payments in the nursery portal", ["payments"]],
    ["Payments in the school portal", ["payments"]],
    ["Payment in the van hire app", ["payments"]],
    ["Card payments in the hostel booking engine", ["booking", "payments"]],
    ["Płatności w przedszkolu przez dziennik elektroniczny", ["payments"]],
    ["Płatności w szkole muzycznej przez platformę szkolną", ["payments"]],
    ["Płatności na basenie przez system biletowy", ["payments"]],
    ["Płatności w bibliotece cyfrowej", ["payments"]],
    ["Płatność w gabinecie, gotówką, kartą, online", ["payments"]],
    ["Płatność w gabinecie: gotówka, karta, online", ["payments"]],
    ["Payment at the clinic, by card, cash or online", ["payments"]],
    ["Pay in person, by card or through our website", ["payments"]],
    ["Płatność na miejscu lub za pośrednictwem strony", ["payments"]],
  ])("through a system of the place, or in a list of ways to pay: %s", expectReading);

  it.each([
    "Płatność na miejscu lub wygodnie w naszej aplikacji",
    "Płatność na miejscu lub tradycyjnym przelewem online",
    "Płatność na miejscu lub ratalnie online",
    "Płatność w siłowni lub zlecenie stałe online",
    "Płatność w biurze za szkolenie lub online",
    "Pay at the garage or pay your invoice online",
    "Pay at the desk or securely through our app",
    "Pay at the clinic or instalments online",
    "Pay by card at our online clinic",
    // It may be the lesson or the payment that is online, so the plan asks
    "Płatność w szkole za lekcje stacjonarne lub online",
    "Pay at the studio for lessons in person or online",
  ])("still payments: %s", (source) => {
    expect(reading(source)).toEqual(["payments"]);
  });

  it.each<[string, Reading]>([
    ["Płatność w recepcji przez terminal", "page"],
    ["Pay by card at the salon reception", "page"],
    ["Płatność w gabinecie, gotówką, kartą, nie online", "page"],
    ["Płatność w gabinecie, gotówką, kartą, rezerwacja online", ["booking"]],
  ])("still no payment online: %s", expectReading);
});

describe("whose accounts", () => {
  // The members of a choir log in to nothing, those of a gym do, and no list tells them apart. The plan asks about each.
  it.each([
    "Club member profile with visit history",
    "Katalog profili członków",
    "Member profile of the loyalty programme",
    "Member profiles",
    "Member profiles for our community",
    "Member profiles of our clients with orders",
    "Member profiles of registered users",
    "Member profiles with photos",
    "Member profiles, about us page",
    "Members' profiles",
    "Profil członka klubu fitness z historią wejść",
    "Profil członka programu lojalnościowego",
    "Profil członka siłowni z historią wejść",
    "Profile członków",
    "Profile członków chronione hasłem",
    "Profile członków i forum",
    "Profile członków i strona o nas",
    "Profile członków publiczne",
    "Profile członków tworzone przez użytkowników",
    "Profile członków zarejestrowanych na stronie",
    "Public member profiles",
  ])("profiles of members are asked about, not taken for accounts: %s", (source) => {
    const plan = planOf("Website of the company", [source, "Contact form"]);
    expect([plan.profile.capabilities.includes("user-accounts"), plan.classification.type]).toEqual([false, "marketing-site"]);
    expect(plan.gaps.some((gap) => gap.question.includes(`"${source}"`))).toBe(true);
  });

  it.each([
    // Another part of the feature that names a network, the firm or its CMS
    "Private messages between users, link to our Facebook page",
    "Cennik tylko dla zarejestrowanych",
    "Logged-in customers see their prices",
  ])("user-accounts: %s", (source) => {
    expect(reading(source)).toEqual(["user-accounts"]);
  });

  it("the roles of users beside a blog with a CMS", () => {
    expectReading("User roles for customers and staff, blog with CMS", ["user-accounts", "blog", "cms"]);
  });

  it.each([
    "Cennik dla wszystkich, nie tylko dla zalogowanych",
    "Cennik nie tylko dla zarejestrowanych",
    "Cennik dla wszystkich, nie tylko zalogowanych klientów",
    "Prices for everyone, not only logged in customers",
    "Cennik widoczny dla wszystkich, nie tylko po zalogowaniu",
    "Prices visible to everyone, not only after logging in",
    "Cennik dla wszystkich, nie tylko klientów zalogowanych",
    "Prices for everyone, not only our logged-in customers",
    "Prices visible to everyone, not only after signing in",
    "Prices for everyone, not only signed-in customers",
    "Price list for everyone, not only for registered customers",
    "Price list not only for logged in users",
  ])("what everybody sees needs none: %s", (source) => {
    expect(reading(source)).toBe("page");
  });

  it.each<[string, Reading]>([
    ["Katalog profili członków izby", "page"],
    ["Profile członków koła łowieckiego", "custom"],
    ["Parking tylko dla zarejestrowanych pojazdów", "custom"],
    ["CMS with user roles", ["cms"]],
    ["Ceny dla wszystkich zalogowanych", ["user-accounts"]],
    ["Price list not only for logged in users but also a customer account", ["user-accounts"]],
    ["Not only log in but also order history", ["user-accounts"]],
    ["Nie tylko logowanie, ale też historia zamówień", ["user-accounts"]],
    ["Without a member portal", "excluded"],
  ])("still: %s", expectReading);
});

describe("what a sign-up opens", () => {
  it.each<[string, Reading]>([
    ["Watch the video and sign up for classes", ["booking"]],
    ["Obejrzyj film i zapisz się na zajęcia", ["booking"]],
    ["Sign up, watch videos and book classes", ["booking"]],
    ["Rejestracja, oglądanie filmów i zapisy na lekcje", ["booking"]],
  ])("a sign-up beside something to watch: %s", expectReading);

  it.each([
    "Sign up for public consultations",
    "Zapisz się na konsultacje publiczne",
    "Register for the consultation as a stakeholder",
    "Sign up for free yoga videos",
    "Sign up for massage discounts",
    "Sign up for the consultation database",
    "Register for the massage exam",
    "Sign up and watch our training sessions",
    "Zapisz się do klubu, treningi wideo",
    "Sign up to access recorded training sessions",
    "Zapisz się i zobacz nagrane treningi",
    "Zapisz się i zobacz filmy pokazujące trening",
    "Sign up for membership, coaching sessions on video",
  ])("an account: %s", (source) => {
    expect(reading(source)).toEqual(["user-accounts"]);
  });

  it("a booking beside a contact form", () => {
    expect(reading("Contact form, sign up for a trial session")).toEqual(["contact-form", "booking"]);
  });

  it.each([
    "Zapisz się na masaże",
    "Zapisz się na masaże relaksacyjne",
    "Zapisz się na konsultację w sprawie rozwodu",
    "Sign up for a video consultation",
    "Sign up for a sports massage at our salon",
    "Sign up for online training sessions",
    "Zajęcia jogi - zapisz się online",
    "Zapisz się na trening, nagranie wideo w cenie",
    "Zapisz się na trening i odbierz nagranie",
    "Sign up for live-streamed yoga sessions",
  ])("a booking: %s", (source) => {
    expect(reading(source)).toEqual(["booking"]);
  });
});

describe("a function in another form of its words, or beside something else", () => {
  it.each([
    "Import ofert mieszkań z Otodom",
    "Import ofert miesiąca",
    "Export of offers to individual PDF files",
    "Importowanie ofert z Asari",
    "Importing products from a supplier",
    "Synchronise products with Allegro",
    "Wysyłanie powiadomień o wydarzeniach",
    "Klienci mogą wystawić opinię",
    "Klienci mogą oceniać produkty",
    "Dodanie opinii o produkcie",
    "Oferta z sortowaniem według ceny",
    "Products with sorting",
    "Sortable price list",
    "Katalog produktów z filtrem ceny",
    "Filtruj oferty według ceny",
    "Ulubione oferty",
    // A waived account and "not only" refuse nothing that follows
    "Bez rejestracji klienci mogą dodawać opinie",
    "Bez logowania klienci mogą porównać oferty",
    "Without an account visitors can compare offers",
    "Product list, not just photos but also product filters",
    // Reviews on another site beside those added here
    "Customers can add reviews and we link to our reviews on Google",
    "Klienci mogą dodawać opinie zamiast opinii na Google",
    // Services as another item of the list
    "Usługi, generowanie ofert PDF",
    "Services, certificate generation",
  ])("custom: %s", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it.each([
    "About our product import company",
    "Product export companies",
    "Reviews left by our customers on Google",
    "Opinie wystawiane przez klientów na portalu Google",
    "Opinie zamieszczane przez pacjentów na ZnanyLekarz",
    "Oferty dodawane przez pracowników biura",
    "Opinie dodawane przez nas ręcznie",
    "Możliwość wystawienia opinii technicznej budynku",
    "Możliwość wystawienia opinii rzeczoznawcy",
    "Order cleaning by phone",
    "Zamów sprzątanie telefonicznie, bez zamówień online",
  ])("page: %s", (source) => {
    expect(reading(source)).toBe("page");
  });

  it.each<[string, Reading]>([
    ["Import produktów mięsnych", "page"],
    ["Export of products to India", "page"],
    ["Importowanie produktów z Chin", "page"],
    ["Produkty z filtrem przeciwsłonecznym", "page"],
    ["Nasze ulubione produkty", "page"],
    ["Klienci mogą dodawać opinie na Google", "page"],
    ["Ogłoszenia dodawane przez firmy", "custom"],
    ["Opinie dodawane przez naszych klientów", "custom"],
    ["Możliwość wystawienia oferty w 24 godziny", "custom"],
    ["Order cleaning online or by phone", "custom"],
    ["Bez rejestracji klienci mogą rezerwować wizyty online", ["booking"]],
  ])("still: %s", expectReading);

  it.each([
    "Zamówienie przeprowadzki online",
    "Zamówienie remontu online",
    "Zamów serwis klimatyzacji online",
    "Zamówienie serwisu pralki online",
    "Zamów naprawę online, robocizna i części w cenie",
    "Order a repair online, labour and parts included",
  ])("an ordered service is no shop: %s", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it.each(["Zamów serwis kawowy online", "Zamów serwis do herbaty online", "Zamów naprawę i części online, dostawa gratis"])("goods are one: %s", (source) => {
    expect(reading(source)).toEqual(["e-commerce", "payments"]);
  });
});

describe("two things in one feature: neither takes the other away", () => {
  it.each<[string, Reading]>([
    ["Order cleaning and pay online", ["e-commerce", "payments"]],
    ["Zamów usługę z płatnością online", ["e-commerce", "payments"]],
    ["Order laundry online, newsletter", ["e-commerce", "payments", "newsletter"]],
    ["Zamów sprzątanie online, blog", ["e-commerce", "payments", "blog"]],
    ["Zamów sprzątanie online, formularz kontaktowy", ["e-commerce", "payments", "contact-form"]],
    ["Zamów naprawę online, czat na żywo", ["e-commerce", "payments", "live-chat"]],
    // Nothing else is planned for it, so the plan asks; the form is how it is ordered
    ["Zamów przegląd online, płatność na miejscu", "custom"],
    ["Zamów przegląd online, cennik", "custom"],
    ["Zamów sprzątanie przez formularz kontaktowy na stronie", ["contact-form"]],
  ])("an ordered service beside something else: %s", expectReading);

  it.each<[string, Reading]>([
    ["Kup produkty online, zamów serwis", ["e-commerce", "payments"]],
    ["Buy parts online, order a repair", ["e-commerce", "payments"]],
    ["Zamów sprzątanie online, zamów kwiaty online", ["e-commerce", "payments"]],
    ["Zamów sprzątanie online, zamów teraz", "custom"],
    ["Zamów naprawę online, robocizna i części w cenie", "custom"],
  ])("goods in another clause than the service: %s", expectReading);

  it.each<[string, Capability[]]>([
    ["Order food online and book a table", ["e-commerce", "payments", "booking"]],
    ["Rezerwacja stolika, zamawianie jedzenia online", ["e-commerce", "payments", "booking"]],
    ["Rezerwacja wizyt, sprzedaż kosmetyków online", ["e-commerce", "payments", "booking"]],
    ["Book an appointment, buy products online", ["e-commerce", "payments", "booking"]],
    ["Order food online, contact form", ["e-commerce", "payments", "contact-form"]],
    ["Contact form and order flowers online", ["e-commerce", "payments", "contact-form"]],
    ["Order online, contact form", ["e-commerce", "payments", "contact-form"]],
    ["Zamów kwiaty online, kontakt telefoniczny", ["e-commerce", "payments"]],
    // What is ordered is the booking itself, or nothing that is sold
    ["Book a table or order online", ["booking"]],
    ["Rezerwacja noclegów, zakup online", ["booking"]],
    ["Rezerwacja pokoi, zamów transfer online", ["booking"]],
    ["Zamów wizytę online, kontakt", ["booking", "contact-form"]],
    ["Zamów taksówkę online, kontakt", ["contact-form"]],
  ])("an order beside a booking or a contact: %s", expectReading);

  it.each([
    "Bike hire, no online payment",
    "Wypożyczalnia rowerów, bez płatności online",
    "Śledzenie naprawy bez logowania",
    "Fault reporting without registration",
    "Płatny dostęp do basenu bez rezerwacji",
    "Darowizny rzeczowe, bez wpłat",
    "Darowizny rzeczowe, nie przyjmujemy wpłat",
    // The same with a payment on site
    "Bike hire, pay at the shop",
    "Track your repair, pay at the garage",
    "Zapisy na kolonie, płatność w biurze",
    "Śledzenie naprawy i płatność w warsztacie",
    "Zapisy na kolonie, bez płatności online, płatność w biurze",
  ])("a bespoke function beside a refusal or a payment on site: %s", (source) => {
    expect(reading(source)).toBe("custom");
  });

  it.each<[string, Reading]>([
    ["Order without online payment", "excluded"],
    ["Na razie bez sklepu", "excluded"],
    ["Strona bez tłumaczeń", "excluded"],
    ["Prosta strona, bez sklepu", "excluded"],
    ["There is no blog yet", "excluded"],
    ["We do not want online payments on the site", "excluded"],
    ["Dostawa i płatność przy odbiorze", "page"],
    ["Free delivery, payment on delivery", "page"],
    ["Parking i płatność na miejscu", "page"],
    ["Pay in person: card, cash, Apple Pay", "page"],
    ["Płatność w hotelu lub przy zameldowaniu", "page"],
    ["Payment at the clinic, cards accepted", "page"],
  ])("nothing of its own beside it: %s", expectReading);
});

describe("where the money is paid when two ways are named", () => {
  it.each<[string, Capability[]]>([
    ["Płatność w hotelu lub przy rezerwacji online", ["payments", "booking"]],
    ["Płatność w hotelu albo podczas rezerwacji przez stronę", ["payments", "booking"]],
    ["Płatność w hotelu i przy rezerwacji online", ["payments", "booking"]],
    ["Płatność w hotelu lub z góry przy rezerwacji online", ["payments", "booking"]],
    ["Płatność w klubie lub przy zapisie online", ["payments"]],
    ["Payment at the salon or when booking online", ["payments", "booking"]],
    ["Payment on arrival or during online booking", ["payments", "booking"]],
    ["Pay at the hotel or when you book on our website", ["payments"]],
    ["Płatność w biurze lub w panelu klienta", ["payments"]],
    ["Płatność w biurze lub panelu klienta", ["payments"]],
    ["Płatność w szkole lub w portalu rodzica", ["payments"]],
    ["Płatność w przedszkolu lub w dzienniku elektronicznym", ["payments"]],
    ["Pay at the school or in the parent portal", ["payments"]],
    // The booking is another subject, and by phone nothing is paid
    ["Płatność w hotelu lub rezerwacja online", ["booking"]],
    ["Pay at the hotel or book online", ["booking"]],
    ["Płatność w salonie i rezerwacja w panelu klienta", ["booking"]],
    ["Pay at the hotel or when booking by phone", ["booking"]],
  ])("%s", expectReading);

  it("instalments are no portal", () => {
    expect(reading("Płatność w szkole lub w systemie ratalnym")).toBe("custom");
  });

  it.each<[string, Capability[]]>([
    ["Paid membership with online payment", ["payments", "user-accounts"]],
    ["Paid membership, pay online", ["payments", "user-accounts"]],
    ["Płatne członkostwo z płatnością online", ["payments", "user-accounts"]],
    ["Płatne członkostwo i darowizny", ["payments", "user-accounts"]],
    ["Membership fee, pay online", ["payments"]],
    ["Buy a paid membership online", ["e-commerce", "payments"]],
    ["Paid membership plans, pay online", ["payments"]],
  ])("a paid membership has members, however it is paid: %s", expectReading);
});

describe("the form, the club and the review site that a feature names", () => {
  it.each<[string, Reading]>([
    ["Zapisz się na konsultację przez formularz", ["contact-form"]],
    ["Zapisz się na masaż, formularz", ["contact-form"]],
    ["Sign up for a consultation with our form", ["contact-form"]],
    ["Zapisz się na jogę, formularz kontaktowy", ["booking", "contact-form"]],
    ["Zapisz się na zajęcia przez formularz", ["booking"]],
    ["Zapisz się na konsultację", ["booking"]],
  ])("a sign-up through a form: %s", expectReading);

  it.each<[string, Reading]>([
    ["Profile członków klubu", "custom"],
    ["Member profiles of the club", "custom"],
    ["Board member profiles", "custom"],
  ])("the members of a club: %s", expectReading);

  it.each<[string, Reading]>([
    ["Leave a review here or on Google", "custom"],
    ["Leave a review on Google or on our website", "custom"],
    ["Leave a review on Google or here", "custom"],
    ["Zostaw opinię na stronie lub w Google", "custom"],
    ["Zostaw opinię w Google albo na naszej stronie", "custom"],
    ["Leave a review on Google or Facebook", "page"],
    ["Zostaw opinię na Facebooku lub w Google", "page"],
    ["Leave a review on Google or on our Facebook page", "page"],
    ["Zostaw nam opinię w Google", "page"],
  ])("a review on this site or on another one, in either order: %s", expectReading);
});

describe("a word of a trade that begins like the word of a function", () => {
  const other: Array<[string, Capability]> = [
    ["Drużyna koszykówki", "e-commerce"],
    ["Treningi koszykarskie dla dzieci", "e-commerce"],
    ["Wiklinowe koszyki na zamówienie", "e-commerce"],
    ["Koszyki prezentowe", "e-commerce"],
    ["Golf cart rental", "e-commerce"],
    ["Checkout time 11:00", "e-commerce"],
    ["Late checkout", "e-commerce"],
    ["Wplatane warkoczyki", "payments"],
    ["Zbiórka odpadów wielkogabarytowych", "payments"],
    ["Zbiórka harcerska", "payments"],
    ["Błogi relaks w saunie", "blog"],
    ["Błogosławieństwo pierścionków", "blog"],
    ["Ćwiczenia artykulacji", "blog"],
    ["Artykuły biurowe", "blog"],
    ["Wpisowe na turniej", "blog"],
    ["Wpis na listę zabytków", "blog"],
    ["Dobór soczewek kontaktowych", "contact-form"],
    ["Sporty kontaktowe", "contact-form"],
    ["Contactless delivery", "contact-form"],
    ["Kontorsjonistka i pokazy cyrkowe", "user-accounts"],
    ["Czatownia fotograficzna", "live-chat"],
    ["Psy szukają domu", "search"],
    ["Search and rescue", "search"],
    ["Executive search", "search"],
    ["Statystyki meczów i zawodników", "analytics"],
    ["Analityka medyczna", "analytics"],
    ["Mapa myśli", "maps"],
    ["Lokalizacja wycieków", "maps"],
    ["Dojazd do klienta", "maps"],
    ["Dojazd do domu klienta", "maps"],
    ["Darmowy dojazd do domu", "maps"],
    ["Dojazd do każdego pacjenta", "maps"],
    ["Checkout 11 am", "e-commerce"],
    ["Contact sports", "contact-form"],
    ["Contact sports today", "contact-form"],
    ["Contact sports for kids", "contact-form"],
    ["Contact sports lessons", "contact-form"],
    ["Kontaktowe zoo dla dzieci", "contact-form"],
    ["Job search coaching", "search"],
    ["Koty szukają nowego domu", "search"],
    // Shops and what serves them
    ["Święcenie koszyków", "e-commerce"],
    ["Koszyki z kwiatami na pogrzeb", "e-commerce"],
    ["Koszyk dla kota", "e-commerce"],
    ["Horse and cart funeral", "e-commerce"],
    ["Popcorn cart", "e-commerce"],
    ["Bar cart rental", "e-commerce"],
    ["Shop fitting", "e-commerce"],
    ["Shop fronts", "e-commerce"],
    ["Magazynowanie dla e-commerce", "e-commerce"],
    ["E-commerce logistics", "e-commerce"],
    ["Ecommerce packaging", "e-commerce"],
    ["Fulfilment for ecommerce", "e-commerce"],
    // Payments
    ["Farm payment scheme", "payments"],
    ["Late payment recovery", "payments"],
    ["Payment protection insurance", "payments"],
    ["Card payment terminals", "payments"],
    ["Płatności bezpośrednie dla rolników", "payments"],
    ["Wnioski o płatności obszarowe", "payments"],
    ["Dochodzenie niezapłaconych płatności", "payments"],
    ["Terminale płatnicze", "payments"],
    ["Płatnicy składek", "payments"],
    ["Zaliczka alimentacyjna", "payments"],
    ["Zaliczki na podatek dochodowy", "payments"],
    ["Prepayment electricity meters", "payments"],
    ["Liczniki energii przedpłatowe", "payments"],
    ["Medical billing", "payments"],
    ["Childcare vouchers", "payments"],
    ["Safe deposit boxes", "payments"],
    ["Term deposits", "payments"],
    ["Deposit protection", "payments"],
    ["Deposition of ashes", "payments"],
    ["Wpłatomaty", "payments"],
    ["Organ donation", "payments"],
    ["Donate your hair", "payments"],
    ["Umowa darowizny", "payments"],
    ["Podatek od spadków i darowizn", "payments"],
    ["Darowizna nieruchomości", "payments"],
    ["Darowizny karmy", "payments"],
    ["Zbiórka ubrań", "payments"],
    ["Zbiórka karmy i koców", "payments"],
    ["Zbiórka nakrętek", "payments"],
    ["Zbiórka złomu", "payments"],
    ["Zbiórki gromady", "payments"],
    // A blog
    ["Articles of association", "blog"],
    ["Drafting articles of incorporation", "blog"],
    ["Artykuły pogrzebowe", "blog"],
    ["Artykuły papierniczo-biurowe", "blog"],
    ["Artykuły hydrauliczne", "blog"],
    ["Artykuły fryzjerskie", "blog"],
    ["Artykuły dla zwierząt", "blog"],
    ["Artykuły chemii gospodarczej", "blog"],
    ["Wpisy do ksiąg parafialnych", "blog"],
    ["Zmiana wpisu w CEIDG", "blog"],
    ["Usunięcie wpisu z BIK", "blog"],
    ["Security updates", "blog"],
    // Contact
    ["Skin to skin contact", "contact-form"],
    ["Full contact karate", "contact-form"],
    ["Food contact materials", "contact-form"],
    ["Contact centre outsourcing", "contact-form"],
    ["Contactors and relays", "contact-form"],
    ["Kontakt z naturą", "contact-form"],
    ["Kontakt skóra do skóry", "contact-form"],
    ["Alergie kontaktowe", "contact-form"],
    ["Karate kontaktowe", "contact-form"],
    ["Montaż gniazd kontaktowych", "contact-form"],
    ["Montaż kontaktów i włączników", "contact-form"],
    ["Wymiana gniazdek i kontaktów", "contact-form"],
    ["Kontakty elektryczne", "contact-form"],
    ["Materiały do kontaktu z żywnością", "contact-form"],
    ["Inquiry-based learning", "contact-form"],
    ["Public inquiry archive", "contact-form"],
    ["Enquiry-led learning", "contact-form"],
    ["Druk formularzy", "contact-form"],
    ["Formularze samokopiujące", "contact-form"],
    // Accounts
    ["Konta księgowe", "user-accounts"],
    ["Annual report and accounts", "user-accounts"],
    ["Management accounts", "user-accounts"],
    ["Accounts payable outsourcing", "user-accounts"],
    ["Birth, death and marriage registration", "user-accounts"],
    ["Registration of births and deaths", "user-accounts"],
    ["VAT registration", "user-accounts"],
    ["Register a death", "user-accounts"],
    ["Register office", "user-accounts"],
    ["Parish registers", "user-accounts"],
    ["Rejestracja zgonu", "user-accounts"],
    ["Rejestracja pojazdów z zagranicy", "user-accounts"],
    ["Rejestracja znaków towarowych", "user-accounts"],
    ["Rejestracja czasu pracy", "user-accounts"],
    // Booking
    ["Rezerwacja znaku towarowego", "booking"],
    ["Rezerwacja domeny", "booking"],
    ["Reservation of title clauses", "booking"],
    ["Appointment of trustees", "booking"],
    ["Appointment setting services", "booking"],
    ["Production scheduling", "booking"],
    ["Wizyta duszpasterska", "booking"],
    ["Wizyty studyjne", "booking"],
    // A queue for a place
    ["Nursery waiting list", "newsletter"],
    ["Waiting list for puppies", "newsletter"],
    ["Lista oczekujących do żłobka", "newsletter"],
    ["Zapis na listę oczekujących do przedszkola", "newsletter"],
    ["Zapisy z listy oczekujących na szczenięta", "newsletter"],
    // Languages
    ["Bilingual nursery", "multilingual"],
    ["Bilingual wedding ceremony", "multilingual"],
    ["Multilingual recruitment", "multilingual"],
    ["Przedszkole dwujęzyczne", "multilingual"],
    ["Dwujęzyczny konferansjer", "multilingual"],
    ["Oddziały dwujęzyczne", "multilingual"],
    ["Wielojęzyczna obsługa klienta", "multilingual"],
    ["Wielojęzyczne etykiety", "multilingual"],
    // Chat
    ["Coffee and chat", "live-chat"],
    ["Drop in for a chat", "live-chat"],
    ["Tworzenie chatbotów", "live-chat"],
    // Search
    ["Paid search campaigns", "search"],
    ["Leak search", "search"],
    ["Search and selection", "search"],
    ["Search advertising", "search"],
    ["Dogs searching for a new home", "search"],
    ["Reklama w wyszukiwarce", "search"],
    ["Optymalizacja pod wyszukiwarki", "search"],
    ["Wyszukiwanie wycieków", "search"],
    // Visits counted
    ["Statystyki koszykarzy", "analytics"],
    ["Tabela i statystyki", "analytics"],
    ["Statystyki parafii", "analytics"],
    ["Analityka sportowa", "analytics"],
    ["Player analytics", "analytics"],
    ["Predictive analytics", "analytics"],
    ["Analytical laboratory", "analytics"],
    // Shopping centres and downloads
    ["Galeria handlowa", "gallery"],
    ["Punkt pobierania krwi", "file-downloads"],
    ["Pobieranie próbek gruntu", "file-downloads"],
    ["Pobieranie danych z tachografu", "file-downloads"],
    ["Tachograph download", "file-downloads"],
    ["Data download from tachographs", "file-downloads"],
    // Maps
    ["Antique maps", "maps"],
    ["Map reading for scouts", "maps"],
    ["Aktualizacja map nawigacji", "maps"],
    ["Mapa i kompas", "maps"],
    ["Mapa sytuacyjno-wysokościowa", "maps"],
    ["Mapa ryzyka", "maps"],
    ["Mapy do celów projektowych", "maps"],
    ["Nauka czytania mapy", "maps"],
    ["Stage directions", "maps"],
    ["Lokalizacja mikroczipa", "maps"],
    ["Lokalizacja uszkodzeń kabli", "maps"],
    ["Lokalizacja zatorów w rurach", "maps"],
    ["Montaż lokalizatorów GPS", "maps"],
    ["Makijaż z dojazdem", "maps"],
    ["Dojazd do panny młodej", "maps"],
    ["Dojazd do ucznia", "maps"],
    ["Szybki dojazd do awarii", "maps"],
    ["Dojazd 24h", "maps"],
    ["Budowa dróg dojazdowych", "maps"],
    // Meanings that both sides of the keyword show
    ["Shop front design", "e-commerce"],
    ["E-commerce law", "e-commerce"],
    ["Late payment fees", "payments"],
    ["Donate hair", "payments"],
    ["Zbiórka ubrań i środków czystości", "payments"],
    ["Darowizny karmy i koców", "payments"],
    ["Sprzedaż artykułów kosmetycznych", "blog"],
    ["Rabaty na artykułach szkolnych", "blog"],
    ["Full contact karate club", "contact-form"],
    ["Car registration", "user-accounts"],
    ["Vehicle registration for imported cars", "user-accounts"],
    ["Rejestracja aut", "user-accounts"],
    ["Rejestracja spółek w KRS", "user-accounts"],
    ["Rejestracja spółki na Cyprze", "user-accounts"],
    ["Rejestracja małżeństwa", "user-accounts"],
    ["School waiting list", "newsletter"],
    ["Waiting list for a place in our nursery", "newsletter"],
    ["Lista oczekujących do szkoły", "newsletter"],
    ["Lista oczekujących na kocięta", "newsletter"],
    ["Bilingual staff on site", "multilingual"],
    ["Bilingual classes", "multilingual"],
    ["Dwujęzyczne klasy", "multilingual"],
    ["Dwujęzyczna szkoła", "multilingual"],
    ["Blog dwujęzycznej rodziny", "multilingual"],
    ["Szkoła dwujęzyczna", "multilingual"],
    ["Search and selection of candidates", "search"],
    ["Search marketing agency", "search"],
    ["Tabela i statystyki drużyny", "analytics"],
    ["Statystyki parafialne", "analytics"],
    ["Lokalizacja studzienek", "maps"],
    ["Old maps", "maps"],
    ["Remont dróg dojazdowych", "maps"],
    ["Terminal płatniczy", "payments"],
    ["Pobieranie próbek materiału do badań", "file-downloads"],
    ["Procesory wielojądrowe", "multilingual"],
    ["Donatywa biskupa", "payments"],
    ["Depository of documents", "payments"],
    ["Mind map workshops", "maps"],
    ["Mapy myśli", "maps"],
    // The meaning is as plain where the function has the doubt
    ["Rejestracja działalności gospodarczej", "user-accounts"],
    ["Rejestracja działalności", "user-accounts"],
    ["Wizyty duszpasterskie w naszej parafii", "booking"],
    ["Firmware updates", "blog"],
    ["Fixed-term deposits", "payments"],
    ["Checkout time is 11 am", "e-commerce"],
    ["Checkout time and parking", "e-commerce"],
    ["Checkout hours", "e-commerce"],
    ["Golf carts", "e-commerce"],
    ["Ice cream cart hire", "e-commerce"],
    ["Popcorn cart for weddings", "e-commerce"],
    ["Go cart racing", "e-commerce"],
    ["E-commerce law firm", "e-commerce"],
    ["Google search advertising", "search"],
    ["Nasze dwujęzyczne przedszkole", "multilingual"],
    ["Lokalizacja awarii sieci wodociągowej", "maps"],
    ["Szybki dojazd 24h", "maps"],
    ["Treasure map", "maps"],
    ["Chwila na błogi relaks", "blog"],
    ["Artykuły biurowe online", "blog"],
    ["Artykuły biurowe z dostawą", "blog"],
    ["Nasze artykuły biurowe", "blog"],
    ["Artykuły spożywcze i chemia", "blog"],
    ["Nie potrzebujemy kont, tylko artykuły biurowe", "blog"],
  ];
  it.each(other)("%s is no %s", (source, capability) => {
    const read = reading(source);
    expect(Array.isArray(read) ? read : []).not.toContain(capability);
    // It is a feature of the client all the same: nothing of the brief is taken for a refusal.
    expect(read).not.toBe("excluded");
  });

  it.each<[string, Capability]>([
    ["Sklep z koszykiem", "e-commerce"],
    ["Dodawanie do koszyka", "e-commerce"],
    ["Sklep internetowy: koszyki prezentowe", "e-commerce"],
    ["Cart and checkout", "e-commerce"],
    ["Wpłata na konto fundacji", "payments"],
    ["Zbiórka na remont dachu", "payments"],
    ["Blog z poradami", "blog"],
    ["Wpisy na blogu", "blog"],
    ["Artykuły o zdrowiu", "blog"],
    ["Archiwum wpisów", "blog"],
    ["Formularz kontaktowy", "contact-form"],
    ["Contact lenses and a contact form", "contact-form"],
    ["Konto klienta", "user-accounts"],
    ["Czat na żywo", "live-chat"],
    ["Szukaj w katalogu", "search"],
    ["Search the catalogue", "search"],
    ["Statystyki odwiedzin", "analytics"],
    ["Mapa dojazdu", "maps"],
    ["Google and offline maps", "maps"],
    ["Lokalizacja sklepu", "maps"],
    // The words of a trade beside the function, and other words that begin like them.
    ["Karty prezentowe / koszyk", "e-commerce"],
    ["Abandoned cart tracking", "e-commerce"],
    ["Blogi seniorów", "blog"],
    ["Artykuły szkolnego psychologa", "blog"],
    ["Artykuły gospodarstwa agroturystycznego", "blog"],
    ["Porady i artykuły budowlane", "blog"],
    ["Zajęcia sportowe / kontakt", "contact-form"],
    ["Strona kontaktowa zoo", "contact-form"],
    ["Contact sports department", "contact-form"],
    ["Search coaches by city", "search"],
    ["Search dogs for adoption", "search"],
    ["Search party venues", "search"],
    ["Klienci szukają produktów po nazwie", "search"],
    ["Lokalizacja gier terenowych", "maps"],
    ["Lokalizacja / przewodnik", "maps"],
    ["Dojazd do domu weselnego", "maps"],
    ["Dojazd do domu kultury", "maps"],
    ["Dojazd do Chorzowa", "maps"],
    ["Dojazd do każdego oddziału", "maps"],
    // Shops
    ["Koszyk zakupowy", "e-commerce"],
    ["Koszyk i płatności", "e-commerce"],
    ["Flower shop cart", "e-commerce"],
    ["Shopping cart", "e-commerce"],
    ["Shop", "e-commerce"],
    ["Shop fitted kitchens", "e-commerce"],
    ["Shop front doors online", "e-commerce"],
    ["Moduł e-commerce", "e-commerce"],
    ["E-commerce for lawn mowers", "e-commerce"],
    ["Ecommerce store", "e-commerce"],
    // Payments
    ["Online payment form", "payments"],
    ["Payment protection for buyers", "payments"],
    ["Card payments", "payments"],
    ["Płatności bezpośrednio na stronie", "payments"],
    ["Płatność za konsultację", "payments"],
    ["Bramka płatnicza", "payments"],
    ["Zaliczka przy rezerwacji", "payments"],
    ["Prepayment", "payments"],
    ["Przedpłata za zamówienie", "payments"],
    ["Subscription billing", "payments"],
    ["Gift vouchers", "payments"],
    ["Pay a deposit", "payments"],
    ["Wpłaty i wypłaty online", "payments"],
    ["Donate to the shelter", "payments"],
    ["Organ fund donations", "payments"],
    ["Darowizna na karmę", "payments"],
    ["Testament i darowizny", "payments"],
    ["Zbiórka na karmę", "payments"],
    ["Zbiórka darów i pieniędzy", "payments"],
    ["Zbiórka dla karmelitanek", "payments"],
    ["Zbiórka Kocia Łapa", "payments"],
    // A blog
    ["Articles", "blog"],
    ["Article list", "blog"],
    ["Artykuły kosmetycznego eksperta", "blog"],
    ["Artykuły dla właścicieli zwierząt", "blog"],
    ["Artykuły harcerskie", "blog"],
    ["Wpisy z bikepackingu", "blog"],
    ["Wpisy z podróży", "blog"],
    ["News and updates", "blog"],
    // Contact
    ["Contact materials team", "contact-form"],
    ["Contact the vicar", "contact-form"],
    ["Kontakt z naturopatą", "contact-form"],
    ["Kontakt z urzędem", "contact-form"],
    ["Alergie / kontakt", "contact-form"],
    ["Karate / kontakt", "contact-form"],
    ["Montaż / kontakt", "contact-form"],
    ["Montaż gniazd i kontakt", "contact-form"],
    ["Kontakt / elektryk 24h", "contact-form"],
    ["Public inquiries", "contact-form"],
    ["Inquiry form", "contact-form"],
    ["Enquiry form", "contact-form"],
    ["Druk / formularz zamówienia", "contact-form"],
    // Accounts
    ["Konta klientów", "user-accounts"],
    ["Accounts for wholesalers", "user-accounts"],
    ["User management / accounts", "user-accounts"],
    ["Create an account", "user-accounts"],
    ["Account manager contact details", "user-accounts"],
    ["Member registration", "user-accounts"],
    ["Company registration", "user-accounts"],
    ["Register online", "user-accounts"],
    ["Rejestracja użytkowników", "user-accounts"],
    ["Rejestracja firm", "user-accounts"],
    ["Rejestracja automatyczna", "user-accounts"],
    // Booking
    ["Rezerwacja nazwiskiem", "booking"],
    ["Rezerwacja samochodu", "booking"],
    ["Reservation of rooms", "booking"],
    ["Funeral director appointments", "booking"],
    ["Appointment booking", "booking"],
    ["Online scheduling", "booking"],
    ["Wizyta u weterynarza", "booking"],
    ["Wizyty online", "booking"],
    // A list of people who wait for news
    ["Waiting list", "newsletter"],
    ["Waiting list for the new collection", "newsletter"],
    ["Lista oczekujących na premierę", "newsletter"],
    ["Zapis na listę oczekujących", "newsletter"],
    ["Dopisanie do listy oczekujących", "newsletter"],
    // Languages
    ["Bilingual school website", "multilingual"],
    ["Bilingual wedding website", "multilingual"],
    ["Multilingual support", "multilingual"],
    ["Strona szkoły dwujęzyczna", "multilingual"],
    ["Dwujęzyczna strona przedszkola", "multilingual"],
    ["Dwujęzyczna szkolna strona", "multilingual"],
    ["Strona wielojęzyczna", "multilingual"],
    // Chat
    ["Chat with us", "live-chat"],
    ["Play and chat with other players", "live-chat"],
    ["Chatbot na stronie", "live-chat"],
    // Search
    ["Dogs / search", "search"],
    ["Talent search", "search"],
    ["Search ads by category", "search"],
    ["Gift registry search", "search"],
    ["Search for missing pets", "search"],
    ["Wyszukiwarka części", "search"],
    ["Wyszukiwarka usterek", "search"],
    // Visits counted
    ["Statystyki strony", "analytics"],
    ["Tabele i statystyki odwiedzin", "analytics"],
    ["Analityka danych o ruchu", "analytics"],
    ["Website analytics", "analytics"],
    ["Analytical cookies", "analytics"],
    // Pictures and downloads
    ["Wedding shooting gallery", "gallery"],
    ["Galeria realizacji", "gallery"],
    ["Pobieranie formularzy", "file-downloads"],
    ["Pobieranie próbek głosu lektora", "file-downloads"],
    ["Download brochure", "file-downloads"],
    // Maps
    ["Interactive map", "maps"],
    ["Old town map", "maps"],
    ["Map collection points", "maps"],
    ["Mapa parafii", "maps"],
    ["Mapa ryzyka powodziowego", "maps"],
    ["Mapy Google", "maps"],
    ["Directions and parking", "maps"],
    ["Lokalizacja Zator", "maps"],
    ["Lokalizacja inwestycji", "maps"],
    ["Lokalizator sklepów", "maps"],
    ["Mapa z dojazdem", "maps"],
    ["Dojazd do Zwierzyńca", "maps"],
    ["Dojazd 24 min z centrum", "maps"],
    ["Droga dojazdowa do hotelu", "maps"],
    // Shops
    ["Shop front page with offers", "e-commerce"],
    ["Shop front page and basket", "e-commerce"],
    ["Shop front-end", "e-commerce"],
    ["Shop frontend development", "e-commerce"],
    ["E-commerce accounting integration", "e-commerce"],
    ["E-commerce logistics integration", "e-commerce"],
    ["E-commerce fulfilment integration", "e-commerce"],
    ["E-commerce packaging options", "e-commerce"],
    ["E-commerce packaging shop", "e-commerce"],
    ["Ecommerce packaging store", "e-commerce"],
    // Payments
    ["Pay a late payment online", "payments"],
    ["Late payments online", "payments"],
    ["Late payment by card", "payments"],
    ["Late payment reminders", "payments"],
    ["Pay interim payments online", "payments"],
    ["Bramka i terminal płatniczy", "payments"],
    ["Church organ donations", "payments"],
    ["Pipe organ donations", "payments"],
    ["Donate hair or money", "payments"],
    ["Zbiórka zabawek i funduszy", "payments"],
    ["Zbiórka darów pieniężnych", "payments"],
    ["Zbiórka karmy albo pieniędzy", "payments"],
    ["Zbiórka karmy, koców i pieniędzy", "payments"],
    ["Darowizny karmy i pieniędzy", "payments"],
    ["Darowizny karmy i środków finansowych", "payments"],
    // A blog
    ["Artykuły kosmetycznych ekspertów", "blog"],
    ["Artykuły fryzjerskich mistrzów", "blog"],
    ["Artykuły pogrzebowych doradców", "blog"],
    // Contact
    ["Contact karate club", "contact-form"],
    ["Contact martial arts coach", "contact-form"],
    ["Contact kickboxing club", "contact-form"],
    // Accounts
    ["Konta osobiste klientów", "user-accounts"],
    ["Konta osobiste dla klientów", "user-accounts"],
    ["Konta osobistych trenerów", "user-accounts"],
    ["Konta księgowych i klientów", "user-accounts"],
    ["Church accounts for members", "user-accounts"],
    ["Charity accounts for donors", "user-accounts"],
    ["Rejestracja aut na przegląd", "user-accounts"],
    ["Rejestracja aut online", "user-accounts"],
    ["Rejestracja aut do serwisu", "user-accounts"],
    ["Rejestracja samochodów klientów", "user-accounts"],
    ["Rejestracja pojazdów w panelu klienta", "user-accounts"],
    ["Rejestracja małżeństw na rekolekcje", "user-accounts"],
    ["Rejestracja spółek w portalu", "user-accounts"],
    ["Register a birthday party", "user-accounts"],
    ["Register a deathmatch team", "user-accounts"],
    ["Car registration for the rally", "user-accounts"],
    ["Vehicle registration for the rally", "user-accounts"],
    ["Marriage registration for the retreat", "user-accounts"],
    // A list of people who wait for news
    ["Dance school waiting list", "newsletter"],
    ["Summer school waiting list", "newsletter"],
    ["Waiting list for a place on the course", "newsletter"],
    ["Waiting list for a place in the next workshop", "newsletter"],
    ["Lista oczekujących do szkoleń", "newsletter"],
    ["Lista oczekujących na kocioł", "newsletter"],
    // Languages
    ["Strona dwujęzyczna szkoły", "multilingual"],
    ["Strona dwujęzycznej szkoły", "multilingual"],
    ["Strona internetowa dwujęzyczna szkoły", "multilingual"],
    ["Strona wielojęzyczna szkoły językowej", "multilingual"],
    ["Serwis wielojęzyczny szkoły", "multilingual"],
    ["Witryna dwujęzyczna przedszkola", "multilingual"],
    ["Strona dwujęzyczna / rodziny", "multilingual"],
    ["Menu dwujęzyczne dzieci", "multilingual"],
    ["Szkoła/dwujęzyczna strona", "multilingual"],
    ["Przedszkole/dwujęzyczny serwis", "multilingual"],
    ["Klasy/dwujęzyczne opisy", "multilingual"],
    ["Oddziały/wielojęzyczne podstrony", "multilingual"],
    ["Bilingual school landing page", "multilingual"],
    ["Bilingual school booking website", "multilingual"],
    ["Bilingual school portal", "multilingual"],
    ["Bilingual education blog", "multilingual"],
    ["Multilingual child care website", "multilingual"],
    ["Multilingual customer service portal", "multilingual"],
    ["Multilingual customer service chat", "multilingual"],
    ["Multilingual customer support portal", "multilingual"],
    ["Multilingual staff portal", "multilingual"],
    ["Multilingual recruitment platform", "multilingual"],
    ["Multilingual family app", "multilingual"],
    ["Multilingual school online shop", "multilingual"],
    ["Multilingual educational content", "multilingual"],
    ["Multilingual classified ads", "multilingual"],
    ["Multilingual classic car site", "multilingual"],
    ["Wielojęzyczny szkolny portal", "multilingual"],
    ["Dwujęzyczna edukacyjna platforma", "multilingual"],
    ["Dwujęzyczne klasyczne menu", "multilingual"],
    ["Wielojęzyczna klasyfikacja produktów", "multilingual"],
    // Search
    ["Search and selection of products", "search"],
    ["Search and selection filters", "search"],
    ["Search marketing jobs", "search"],
    ["Search advertising offers", "search"],
    ["Dogs searching by breed", "search"],
    // Visits counted
    ["Tabela i statystyki odwiedzin", "analytics"],
    ["Tabela i statystyki ruchu na stronie", "analytics"],
    ["Terminarz i statystyki odwiedzin", "analytics"],
    ["Statystyki parafialnej strony", "analytics"],
    ["Data analytics on the site", "analytics"],
    ["Website data analytics", "analytics"],
    ["Customer data analytics", "analytics"],
    ["Google Business analytics", "analytics"],
    ["Business analytics of the website", "analytics"],
    ["Personal data/analytics consent", "analytics"],
    ["Video player analytics", "analytics"],
    ["Analityka danych na stronie", "analytics"],
    ["Analityka danych strony", "analytics"],
    ["Analityka danych użytkowników", "analytics"],
    ["Analityka biznesowa strony", "analytics"],
    // Downloads
    ["Pobieranie próbek książek", "file-downloads"],
    ["Pobieranie próbki e-booka", "file-downloads"],
    ["Pobieranie próbek czcionek", "file-downloads"],
    ["Pobieranie próbek materiałów PDF", "file-downloads"],
    // Maps
    ["Interactive historic map", "maps"],
    ["Interactive old map", "maps"],
    ["Lokalizacja Studzienice", "maps"],
    ["Drogi dojazdowe i parking", "maps"],
    ["Drogi dojazdowe z autostrady", "maps"],
    ["Opis dróg dojazdowych", "maps"],
    ["Kupujący szukają domów na sprzedaż", "search"],
    ["Rodzice szukają opiekunki po mieście", "search"],
    ["Pacjenci szukają lekarza rodzinnego", "search"],
    ["Koty / szukaj po wieku", "search"],
    ["Zestawy prezentowe / koszyk", "e-commerce"],
    ["Dodawanie do koszyka prezentów", "e-commerce"],
    ["Dodaj do koszyka kwiaty", "e-commerce"],
    ["Rabaty koszykowe", "e-commerce"],
    ["Search warranty status by serial number", "search"],
    ["Search dog training classes", "search"],
    ["Product search engine optimised for speed", "search"],
    ["Publikacja artykułów budowlanych", "blog"],
    ["Artykuły budowlanych ekspertów", "blog"],
    ["Dojazd do każdego domku", "maps"],
    ["Dojazd do każdego miejsca wydarzenia", "maps"],
    ["Wstęp bezpłatny / dojazd", "maps"],
    ["Contact sports club", "contact-form"],
    ["Contact sports club today", "contact-form"],
    ["Contact sports photographer", "contact-form"],
    ["Contact sports teachers", "contact-form"],
    ["Informacje kontaktowe zoo", "contact-form"],
    ["Checkout 3 steps", "e-commerce"],
    ["Checkout 3D Secure", "e-commerce"],
    ["Checkout 1-click", "e-commerce"],
    ["Checkout 24/7", "e-commerce"],
    ["Guest checkout policy", "e-commerce"],
    ["Zbiórka drużyny na nowy sprzęt", "payments"],
    ["Zbiórka odzieży i pieniędzy", "payments"],
    ["Punkt zbiórki pieniędzy", "payments"],
    ["Mapa myśliwskich obwodów", "maps"],
    ["Statystyki sezonowe odwiedzin", "analytics"],
    ["Statystyki spotkań online", "analytics"],
    ["Galeria zdjęć", "gallery"],
    ["Wpisy na listę oczekujących", "newsletter"],
    // As often the function as the other meaning: the accounts of customers or of a bank, the site's own visits or a consultancy,
    // a chatbot or a register to search in on the site.
    ["Konta osobiste", "user-accounts"],
    ["Konta osobiste i firmowe", "user-accounts"],
    ["Church accounts", "user-accounts"],
    ["Charity accounts", "user-accounts"],
    ["Chatbot development", "live-chat"],
    ["Trademark search", "search"],
    ["Analityka biznesowa", "analytics"],
    ["Analityka danych", "analytics"],
    ["Data analytics", "analytics"],
    ["Business analytics", "analytics"],
    // Another item of the feature stands before the keyword or behind it.
    ["Kosze wiklinowe / koszyk", "e-commerce"],
    ["Zestaw prezentowy / koszyk", "e-commerce"],
    ["Koszyk / świąteczny rabat", "e-commerce"],
    ["Koszyk / Dla psa / Dla kota", "e-commerce"],
    ["Coffee / cart", "e-commerce"],
    ["Cart / rental", "e-commerce"],
    ["Prosecco / cart", "e-commerce"],
    ["Shop / fitting room", "e-commerce"],
    ["E-commerce / accounting", "e-commerce"],
    ["Bramka / terminal płatniczy", "payments"],
    ["Spadki i darowizny", "payments"],
    ["Darowizny i spadki", "payments"],
    ["Umowy / darowizny", "payments"],
    ["Darowizny / nieruchomości", "payments"],
    ["Deposits / accounts", "payments"],
    ["Donate hair, money", "payments"],
    ["Blogi / masaże", "blog"],
    ["Oferta / artykuły budowlane", "blog"],
    ["Light / contact", "contact-form"],
    ["Klub sportowy / kontaktowy formularz", "contact-form"],
    ["Grill / kontaktowy formularz", "contact-form"],
    ["Zoo / kontaktowa strona", "contact-form"],
    ["Order management / accounts", "user-accounts"],
    ["Donor accounts and annual report", "user-accounts"],
    ["Film production / scheduling", "booking"],
    ["Szkoła / dwujęzyczne formularze", "multilingual"],
    ["Formularz dwujęzyczny szkoły", "multilingual"],
    ["Treść dwujęzyczna szkoły", "multilingual"],
    ["Live chat and coffee ordering", "live-chat"],
    ["Galeria / handlowiec", "gallery"],
    ["Map / collection in store", "maps"],
    ["Map / Reading branch", "maps"],
    ["Parking darmowy / dojazd", "maps"],
    ["Dojazd / mechanik Kraków", "maps"],
    ["Lokalizacja / awarie", "maps"],
    ["Naprawa opon / drogi dojazdowe", "maps"],
    ["Mapa zasadniczych punktów", "maps"],
    // The words go on, and the function is meant.
    ["Food cart and checkout", "e-commerce"],
    ["Checkout timer", "e-commerce"],
    ["Faster checkout time", "e-commerce"],
    ["Porzucone koszyki klientów", "e-commerce"],
    ["Shop front with product catalogue", "e-commerce"],
    ["E-commerce logistics dashboard", "e-commerce"],
    ["Online payment terminal", "payments"],
    ["Payment terminals", "payments"],
    ["Terminal płatniczy online", "payments"],
    ["Late payments", "payments"],
    ["Late payment notifications", "payments"],
    ["Wniosek o płatność online", "payments"],
    ["Przypomnienia o niezapłaconych płatnościach", "payments"],
    ["Prepayment meter top-up", "payments"],
    ["Doładowanie licznika przedpłatowego", "payments"],
    ["Medical billing portal", "payments"],
    ["Buy childcare vouchers online", "payments"],
    ["Long-term deposit", "payments"],
    ["Deposit protection at checkout", "payments"],
    ["Organ donations", "payments"],
    ["New organ donation", "payments"],
    ["Zbiórka darów", "payments"],
    ["Zbiórka drużyny", "payments"],
    ["Zbiórka harcerska na obóz", "payments"],
    ["Zbiórka elektroniczna", "payments"],
    ["Zbiórka książek na remont szkoły", "payments"],
    ["Zbiórka karmy i wsparcie finansowe schroniska", "payments"],
    ["Darowizny karmy online", "payments"],
    ["Artykuły budowlane", "blog"],
    ["Artykuły kosmetyczne", "blog"],
    ["Artykuły szkolne", "blog"],
    ["Nowe artykuły fryzjerskie", "blog"],
    ["Porady i artykuły sanitarne", "blog"],
    ["Publikacja artykułów biurowych", "blog"],
    ["Wpisy na liście z miniaturami", "blog"],
    ["Wpisy do księgi gości", "blog"],
    ["Wpis do księgi kondolencyjnej", "blog"],
    ["Software updates", "blog"],
    ["Security updates for customers", "blog"],
    ["Contact sports gym", "contact-form"],
    ["Contact martial arts centre", "contact-form"],
    ["Contact karate dojo", "contact-form"],
    ["Contact glue factory", "contact-form"],
    ["Contact grill restaurant", "contact-form"],
    ["Contact juggling school", "contact-form"],
    ["Contact centre services", "contact-form"],
    ["Numery kontaktowe zoo", "contact-form"],
    ["W formularzu kontaktowym zoo", "contact-form"],
    ["Wymiana kontaktów między uczestnikami", "contact-form"],
    ["Inquiry-based pricing", "contact-form"],
    ["Public inquiry form", "contact-form"],
    ["Wydruk formularzy", "contact-form"],
    ["Management accounts for owners", "user-accounts"],
    ["Statement of account", "user-accounts"],
    ["Konta księgowe dla klientów", "user-accounts"],
    ["Car registration in the customer panel", "user-accounts"],
    ["Register a marriage retreat", "user-accounts"],
    ["Rejestracja urodzin", "user-accounts"],
    ["Rejestracja pobytu gości online", "user-accounts"],
    ["Rejestracja spółek", "user-accounts"],
    ["Rejestracja małżeństw", "user-accounts"],
    ["Rejestracja małżeństw do wspólnoty", "user-accounts"],
    ["Rejestracja pojazdu klienta", "user-accounts"],
    ["Rejestracja znakomitych gości", "user-accounts"],
    ["Appointment setting", "booking"],
    ["Project scheduling", "booking"],
    ["Reservation of titles in the library", "booking"],
    ["Rezerwacja domeny i sali", "booking"],
    ["Art school waiting list", "newsletter"],
    ["Waiting list for puppy classes", "newsletter"],
    ["Waiting list for a place in September workshop", "newsletter"],
    ["Waiting list for nursery plants", "newsletter"],
    ["Lista oczekujących do szkoły tańca", "newsletter"],
    ["Lista oczekujących do szkółki narciarskiej", "newsletter"],
    ["Lista oczekujących na mieszkania w II etapie", "newsletter"],
    ["Bilingual school calendar", "multilingual"],
    ["Multilingual recruitment forms", "multilingual"],
    ["Multilingual staff profiles", "multilingual"],
    ["Multilingual labels", "multilingual"],
    ["Dwujęzyczne szkolenia", "multilingual"],
    ["Wielojęzyczne formularze rekrutacji", "multilingual"],
    ["Log in for a chat", "live-chat"],
    ["Stay and chat with us online", "live-chat"],
    ["Tworzenie chatbotów na stronie", "live-chat"],
    ["Patent search", "search"],
    ["Paid search filters", "search"],
    ["Free and paid search", "search"],
    ["Search dogs", "search"],
    ["Search and rescue cats", "search"],
    ["Product search and selection", "search"],
    ["Search marketing courses", "search"],
    ["Reklama w wyszukiwarce ofert", "search"],
    ["Wyszukiwanie usterek po kodzie", "search"],
    ["Statystyki klubu", "analytics"],
    ["Statystyki bramki płatności", "analytics"],
    ["Statystyki meczów i odwiedzin", "analytics"],
    ["Tabela i statystyki sprzedaży", "analytics"],
    ["Analityka danych sprzedażowych", "analytics"],
    ["Media player analytics", "analytics"],
    ["Sales data analytics", "analytics"],
    ["Pobieranie próbek tekstur", "file-downloads"],
    ["Pobieranie próbek", "file-downloads"],
    ["Pobieranie materiałów biologicznych", "file-downloads"],
    ["Tachograph download centre", "file-downloads"],
    ["Interactive treasure map", "maps"],
    ["Historic maps", "maps"],
    ["Antique shop map", "maps"],
    ["Map collection", "maps"],
    ["Main stage directions", "maps"],
    ["Aktualizacja map na stronie", "maps"],
    ["Mapa sytuacyjna dojazdu", "maps"],
    ["Mapa ryzyka osuwisk", "maps"],
    ["Stare mapy miasta", "maps"],
    ["Lokalizacja awarii na mapie", "maps"],
    ["Lokalizacja gry", "maps"],
    ["Lokalizacja pojazdów GPS", "maps"],
    ["Lokalizator pojazdów", "maps"],
    ["Bezpłatny dojazd", "maps"],
    ["Dojazd uczniów", "maps"],
    ["Dojazd do każdego miejsca w Warszawie", "maps"],
    ["Dojazd gratisowym busem", "maps"],
    // Another item of the list, another word that ends like that of the trade, or words that name the function beside it.
    ["O nas / rejestracja / działalność stowarzyszenia", "user-accounts"],
    ["Rejestracja / działalność fundacji", "user-accounts"],
    ["Rejestracja działalności uczniów w portalu", "user-accounts"],
    ["Hockey accounts", "user-accounts"],
    ["Donkey / account", "user-accounts"],
    ["Turnkey accounts", "user-accounts"],
    ["Semifinal accounts", "user-accounts"],
    ["Deposit / accounts", "user-accounts"],
    ["Rejestracja / zgony", "user-accounts"],
    ["Baptism / register", "user-accounts"],
    ["Register / office opening hours", "user-accounts"],
    ["Oscar registration", "user-accounts"],
    ["Zapisy na wizyty duszpasterskie", "booking"],
    ["Mieszkańcy zapisują się na wizyty duszpasterskie", "booking"],
    ["Wizyty duszpasterskie z zapisami online", "booking"],
    ["Wizyta duszpasterska: wybór terminu", "booking"],
    ["Zapisy szkół na wizyty studyjne", "booking"],
    ["Wizyty studyjne – kalendarz terminów", "booking"],
    ["Harmonogram i zapisy: wizyty duszpasterskie", "booking"],
    ["Cybersecurity updates", "blog"],
    ["Community security updates", "blog"],
    ["Home / security / updates", "blog"],
    ["Our security updates", "blog"],
    ["Kategorie / blogi / relaks", "blog"],
    ["Everybody donation", "payments"],
    ["Buttermilk donation", "payments"],
    ["Unsafe deposit boxes", "payments"],
    ["Translate payment fees", "payments"],
    ["Zbiórka leków dla szpitala, cel 50 000 zł", "payments"],
    ["Zbiórka leków: zebrano 5000 zł z 10 000 zł", "payments"],
    ["Zbiórka karmy – pasek postępu i kwota", "payments"],
    ["Zbiórka karmy, wpłać dowolną kwotę", "payments"],
    ["Zbiórka karmy, zapłać BLIKIEM", "payments"],
    ["Zbiórka karmy, płatność kartą", "payments"],
    ["Zbiórka odzieży – wesprzyj nas", "payments"],
    ["Zbiórka karmy z przyciskiem Wspieram", "payments"],
    ["Zbiórka karmy przez zrzutkę", "payments"],
    ["Zbiórka podręczników i opłat za wycieczki", "payments"],
    ["Zbiórka karmy oraz 1,5% podatku", "payments"],
    ["Zbiórka żywności (Siepomaga)", "payments"],
    ["Zbiórka koców, karmy, leków, zabawek, książek, przyborów szkolnych i pieniędzy", "payments"],
    ["Darowizny karmy – kwota dowolna", "payments"],
    ["Darowizna karmy lub 20 zł", "payments"],
    ["Darowizny karmy i koców, można też wpłacić", "payments"],
    ["Donate your hair, time or money", "payments"],
    ["Donate hair, toys or money", "payments"],
    ["Donate your hair, or £5 a week", "payments"],
    ["Donate your hair to charity or make a gift", "payments"],
    ["Hair donations, cash donations", "payments"],
    ["Rental term / deposit", "payments"],
    ["Autumn term deposit", "payments"],
    ["Rematch analytics", "analytics"],
    ["Blog / e-commerce / logistics", "e-commerce"],
    ["Prawo / e-commerce", "e-commerce"],
    ["Checkout / time slots", "e-commerce"],
    ["Checkout time slots for grocery delivery", "e-commerce"],
    ["Checkout time limit for tickets", "e-commerce"],
    ["Checkout time-out warning", "e-commerce"],
    ["We want a checkout time under 30 seconds", "e-commerce"],
    ["Checkout time 30 seconds", "e-commerce"],
    ["Checkout hours of delivery", "e-commerce"],
    ["Ice cream / cart", "e-commerce"],
    ["Hot dog / cart / delivery", "e-commerce"],
    ["Golf / cart", "e-commerce"],
    ["Pony / cart", "e-commerce"],
    ["Second-hand / cart", "e-commerce"],
    ["Party equipment: view your cart / hire", "e-commerce"],
    ["Add to cart / rental", "e-commerce"],
    ["We want visitors to add tools to a cart / hire", "e-commerce"],
    ["Cart / track my order", "e-commerce"],
    ["Abandoned cart / track orders", "e-commerce"],
    ["Job search / marketing", "search"],
    ["Property search / advertising", "search"],
    ["Venue search / party", "search"],
    ["Hotdogs searching for a new home", "search"],
    ["Blog dwujęzyczny nauczycielki angielskiego", "multilingual"],
    ["Aktualności dwujęzyczne szkoły", "multilingual"],
    ["Kalendarz dwujęzyczny nauczycieli", "multilingual"],
    ["Grafik dwujęzyczny / personel", "multilingual"],
    ["Zapisy dwujęzyczne szkoły", "multilingual"],
    ["Profile wielojęzyczne nauczycieli", "multilingual"],
    ["Website bilingual / families", "multilingual"],
    ["Site is bilingual / staff", "multilingual"],
    ["Puppy waiting list sign-up", "newsletter"],
    ["Sign up for the puppy waiting list", "newsletter"],
    ["Join our nursery waiting list", "newsletter"],
    ["Nursery waiting list with email notifications", "newsletter"],
    ["Notify families on the nursery waiting list", "newsletter"],
    ["Waiting list for puppies with text alerts", "newsletter"],
    ["Lista oczekujących na kocięta – powiadomimy e-mailem", "newsletter"],
    ["Zapisy na listę oczekujących do przedszkola online", "newsletter"],
    ["Zgłoszenie szkody – lokalizacja uszkodzenia", "maps"],
    ["Lokalizacja uszkodzenia chodnika ze zdjęciem", "maps"],
    ["Zgłoszenie awarii oświetlenia: lokalizacja awarii, opis", "maps"],
    ["Mieszkaniec zaznacza lokalizację usterki i dodaje zdjęcie", "maps"],
    ["Zgłoś wyciek: lokalizacja wycieku", "maps"],
    ["Kontakt / dojazd / 24h", "maps"],
    ["Career / directions", "maps"],
    ["Face / body / map", "maps"],
    ["Map / Reading", "maps"],
    ["Zoo / kontaktowe info", "contact-form"],
    ["Zoo / kontaktowe SMS-y", "contact-form"],
    ["Sekcja zoo / kontaktowa zakładka", "contact-form"],
    ["Republic inquiry law firm", "contact-form"],
  ])("%s stays %s", (source, capability) => {
    expect(reading(source)).toContain(capability);
  });

  // A form in which visitors hand something in, whatever the queue is for: the plan still asks about their data.
  it.each([
    ...["Nursery waiting list", "Waiting lists for puppies", "Lista oczekujących do żłobka", "Dopisz się do listy oczekujących do przedszkola"],
    ...["Register a birth", "Register a death online"],
  ])("%s still collects personal data", (source) => {
    expect(mayCollectPersonalData({ source, custom: true })).toBe(true);
  });

  // A refusal names its keyword in any meaning: what it refuses is never planned, as a function or as bespoke work.
  it.each([
    ...["No management accounts", "Without management accounts", "No management accounts or registration", "No annual accounts"],
    ...["No car registration", "No VAT registration", "No parish register", "No software updates", "No data analytics", "No business analytics", "No player analytics"],
    ...["No project scheduling", "No production scheduling", "No puppy waiting list", "No trademark search", "No old maps", "No long-term deposits"],
    ...["No hair donations", "No childcare vouchers", "No contact lenses", "No search and selection"],
    ...["Bez terminala płatniczego", "Bez reklam w wyszukiwarce", "Bez starych map", "Bez dróg dojazdowych", "Bez artykułów biurowych", "Nie chcemy zbiórki/darowizn"],
  ])("%s refuses it", (source) => {
    expect(normalizeFeatures([source])).toEqual([expect.objectContaining({ capabilities: [], excluded: true })]);
  });

  // The hour of a hotel or a cart for hire in a refused list is refused with it, and the function beside it stays ruled out.
  it.each<[string, Capability]>([
    ["No payments or late checkout", "payments"],
    ["No blog or executive search", "blog"],
    ["No newsletter or ice cream cart", "newsletter"],
    ["No accounts or golf cart hire", "user-accounts"],
    ["No blog or mind maps", "blog"],
    ["No newsletter or management accounts", "newsletter"],
    ["Bez bloga i wiklinowych koszyków", "blog"],
    ["Nie potrzebujemy formularza kontaktowego ani zbiórki odpadów", "contact-form"],
    ["Nie potrzebujemy listy oczekujących ani dojazdu do klienta", "newsletter"],
    // A form that is not needed, beside a trade whose word names no function
    ["Formularz kontaktowy nie jest potrzebny", "contact-form"],
    ["Contact form not needed", "contact-form"],
    ["Terminal płatniczy, formularz kontaktowy nie jest potrzebny", "contact-form"],
    ["Zbiórka karmy, formularz kontaktowy niepotrzebny", "contact-form"],
    ["Galeria handlowa, formularz kontaktowy nie jest potrzebny", "contact-form"],
  ])("%s rules out only the %s", (source, capability) => {
    const read = normalizeFeatures([source]);
    expect(read.flatMap(({ capabilities }) => capabilities)).toEqual([]);
    expect(excludedCapabilities(read)).toEqual([capability]);
  });

  it("a refused list keeps what is wanted behind it, and a qualifier at its end is of the whole list", () => {
    expect(reading("Bez rejestracji i szybka rezerwacja online")).toEqual(["booking"]);
    expect(reading("Book without registration or late checkout")).toEqual(["booking"]);
    expect(reading("Contact form where phone is not required")).toEqual(["contact-form"]);
    expect(excludedCapabilities(normalizeFeatures(["No booking or payment fees", "No newsletter or chat pop-ups"]))).toEqual([]);
  });

  it.each(["Electricity / Square", "Publicity / Square", "Super Square"])("%s names the provider", (source) => {
    expect(containsTerm(source, ["square"])).toBe(true);
  });

  it("a refused other meaning leaves the function that the brief asks for", () => {
    const read = normalizeFeatures(["No car registration", "Customer accounts"]);
    expect(read.flatMap(({ capabilities }) => capabilities)).toContain("user-accounts");
    expect(excludedCapabilities(read)).not.toContain("user-accounts");
  });

  // Text of a brief is external input: one long word must not take the square of its length.
  it("reads one very long word in linear time", () => {
    const started = performance.now();
    for (const stem of ["kontaktowa", "dwujezyczna", "artykulowa", "zbiorka karmya", "sport kontaktowa", "wizyta duszpasterska", "zbiorka karmy a", "puppy waiting list a", "lokalizacja kabla a"]) normalizeFeatures([stem + "a".repeat(20_000)]);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
