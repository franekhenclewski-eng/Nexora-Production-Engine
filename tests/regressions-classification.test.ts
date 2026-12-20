/**
 * Regression tests for confirmed feature-classification findings (classification#0..#16, plans#1,
 * plans#8). Each case is a feature text that used to map to the wrong capability (or to a custom
 * feature) and the expected result, plus the counter-cases each fix must not regress.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { normalizeFeatures } from "../src/analysis/features.js";
import { buildPlan } from "../src/plan/build.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
import type { Capability, NormalizedFeature, ProjectPlan } from "../src/types.js";

type Kind = "page" | "custom" | "excluded";

function classify(source: string): NormalizedFeature {
  const [feature] = normalizeFeatures([source]);
  if (!feature) throw new Error(`no feature for "${source}"`);
  return feature;
}

function kindOf(feature: NormalizedFeature): Kind | Capability[] {
  if (feature.capabilities.length > 0) return feature.capabilities;
  if (feature.standardPage) return "page";
  return feature.custom ? "custom" : "excluded";
}

const caps = (source: string): Capability[] => classify(source).capabilities;

function brief(features: string[], overrides: Partial<ProjectBrief> = {}): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features,
    ...overrides,
  };
}

const gapIds = (plan: ProjectPlan): string[] => plan.gaps.map((entry) => entry.id);
const depIds = (plan: ProjectPlan): string[] => plan.dependencies.map((dep) => dep.id);
const workflowIds = (plan: ProjectPlan): string[] => plan.workflows.map((entry) => entry.id);

describe("classification#0: negated features do not trigger their capability", () => {
  it.each<[string, Kind | Capability[]]>([
    ["No online payments", "excluded"],
    ["Bez sklepu internetowego", "excluded"],
    ["No e-commerce", "excluded"],
    ["No shopping cart needed", "excluded"],
    ["Nie potrzebujemy rezerwacji online", "excluded"],
    ["No user accounts", "excluded"],
    ["Bez logowania", "excluded"],
    ["Bez newslettera", "excluded"],
    ["Without live chat", "excluded"],
    ["No contact form", "excluded"],
    ["No shop or payments", "excluded"],
    ["Bez sklepu i płatności online", "excluded"],
    ["Nie potrzebujemy logowania ani newslettera", "excluded"],
    ["Online shop not needed", "excluded"],
    ["Sklep internetowy nie jest potrzebny", "excluded"],
    ["Rezerwacje online - niepotrzebne", "excluded"],
    ["Nie sprzedajemy online", "excluded"],
    // What remains after the negation still counts.
    ["No booking system, phone only", "page"],
    ["Bez płatności online - płatność na miejscu", "page"],
    ["Płatność na miejscu", "page"],
    ["Płatność gotówką lub kartą na miejscu", "page"],
    ["Brak sklepu, tylko katalog produktów", "page"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Capability[]]>([
    // A negation only covers its own capability wording.
    ["Rezerwacja online bez logowania", ["booking"]],
    ["Rezerwacja bez przedpłaty", ["booking"]],
    ["Sklep bez rejestracji", ["e-commerce", "payments"]],
    ["Checkout without account", ["e-commerce", "payments"]],
    ["Without newsletter, with blog", ["blog"]],
    ["Blog, newsletter not needed", ["blog"]],
    ["Contact form where phone is not required", ["contact-form"]],
    ["Gallery with no watermarks", ["gallery"]],
    // "No-show" is a noun, not a negation; "not only" is not a negation.
    ["No-show deposits", ["payments"]],
    ["Not only a shop but also a blog", ["blog"]],
    // Online payment named next to on-site payment keeps payments.
    ["Płatność online lub na miejscu", ["payments"]],
    ["Płatność BLIK lub gotówką", ["payments"]],
  ])("%s keeps %j", (source, expected) => {
    expect(caps(source)).toEqual(expected);
  });

  it("an excluded feature adds no payment gap, dependency or workflow, and no custom workflow", () => {
    const plan = buildPlan(brief(["Galeria", "Bez płatności online - płatność na miejscu", "No user accounts"]));
    expect(plan.profile.capabilities).toEqual(["gallery"]);
    expect(gapIds(plan)).not.toContain("payment-provider");
    expect(gapIds(plan)).not.toContain("custom-features");
    expect(depIds(plan)).not.toContain("payment-provider-account");
    expect(depIds(plan)).not.toContain("auth-provider");
    expect(workflowIds(plan)).not.toContain("commerce-integration");
    expect(workflowIds(plan).some((id) => id.startsWith("custom-feature-"))).toBe(false);
  });
});

describe("classification#1: a bank account number is not user accounts", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Numer konta do darowizn", "page"],
    ["Numer konta bankowego", "page"],
    ["Dane do przelewu i numer konta", "page"],
    ["Bank account details for transfers", "page"],
    ["Darowizny przelewem", "page"],
    // Must not regress: user context and online payment keep their capabilities.
    ["Rejestracja konta klienta", ["user-accounts"]],
    ["Logowanie i konto klienta", ["user-accounts"]],
    ["Konto klienta z historią przelewów", ["user-accounts"]],
    ["Darowizny online", ["payments"]],
    ["Numer konta do wpłat i BLIK", ["payments"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a donation bank account keeps a static stack without auth, database or payment provider", () => {
    const plan = buildPlan(brief(["Galeria", "Numer konta do darowizn"]));
    expect(depIds(plan)).not.toContain("auth-provider");
    expect(depIds(plan)).not.toContain("database");
    expect(depIds(plan)).not.toContain("payment-provider-account");
    expect(plan.stack.framework).not.toMatch(/Next\.js/);
  });
});

describe("classification#2 / plans#1: online ordering, tickets, vouchers and subscriptions are sales", () => {
  it.each<[string, Capability[]]>([
    ["Order online", ["e-commerce", "payments"]],
    ["Online ordering", ["e-commerce", "payments"]],
    ["Order online for pickup", ["e-commerce", "payments"]],
    ["Online food ordering with delivery", ["e-commerce", "payments"]],
    ["Zamów online", ["e-commerce", "payments"]],
    ["Zamówienia tortów online", ["e-commerce", "payments"]],
    ["Zamawianie jedzenia z dostawą", ["e-commerce", "payments"]],
    ["Sell tickets", ["e-commerce", "payments"]],
    ["Sprzedaż biletów", ["e-commerce", "payments"]],
    ["Bilety online", ["e-commerce", "payments"]],
    ["Sell books online", ["e-commerce", "payments"]],
    ["Sell gift vouchers online", ["e-commerce", "payments"]],
    ["Sprzedaż voucherów online", ["e-commerce", "payments"]],
    ["Kup karnet online", ["e-commerce", "payments"]],
    ["Gift cards", ["payments"]],
    ["Gift vouchers", ["payments"]],
    ["Karty podarunkowe", ["payments"]],
    ["Bony podarunkowe online", ["payments"]],
    ["Subscription plans billing", ["payments"]],
  ])("%s -> %j", (source, expected) => {
    expect(caps(source)).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Zamów wizytę online", ["booking"]],
    ["Online order tracking", "custom"],
    ["Order tracking for customers", "custom"],
    ["Order consultation online", "custom"],
    ["Kupony rabatowe online", "custom"],
    ["Support tickets", "custom"],
    ["Event tickets", "custom"],
    ["Customer accounts with order history", ["user-accounts"]],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("online food ordering gets the commerce workflow and a blocking payment-provider gap", () => {
    const plan = buildPlan(brief(["Galeria", "Zamawianie jedzenia z dostawą"]));
    expect(workflowIds(plan)).toContain("commerce-integration");
    expect(plan.gaps.find((entry) => entry.id === "payment-provider")?.severity).toBe("blocking");
    expect(workflowIds(plan).some((id) => id.startsWith("custom-feature-"))).toBe(false);
  });
});

describe("classification#3: imperative booking phrases", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Book a table", ["booking"]],
    ["Book online", ["booking"]],
    ["Book now button", ["booking"]],
    ["Zarezerwuj stolik", ["booking"]],
    ["Umów się", ["booking"]],
    ["Umów przegląd samochodu", ["booking"]],
    ["Umow konsultacje", ["booking"]],
    // Must not regress: a book shop, contracts ("umów") and e-books are not booking.
    ["Book shop", "custom"],
    ["Wzory umów do pobrania", ["file-downloads"]],
    ["Generator umów", "custom"],
    ["E-book now available", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#4: class and patient sign-up is booking", () => {
  it.each<[string, Capability[]]>([
    ["Sign up for classes", ["booking"]],
    ["Sign up for a trial class", ["booking"]],
    ["Rejestracja na zajęcia", ["booking"]],
    ["Rejestracja pacjentów online", ["booking"]],
    ["Rejestracja na kurs", ["contact-form"]],
    // Must not regress.
    ["Free trial signup", ["user-accounts"]],
    ["Customer sign-up", ["user-accounts"]],
    ["Online course with registration", ["user-accounts"]],
    ["Volunteer sign-up form", ["contact-form"]],
    ["Newsletter sign-up", ["newsletter"]],
  ])("%s -> %j", (source, expected) => {
    expect(caps(source)).toEqual(expected);
  });
});

describe("classification#5: membership prices and purchases are not user accounts", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Membership plans", "page"],
    ["Membership plans and pricing", "page"],
    ["Gym membership prices", "page"],
    ["Buy membership online", ["e-commerce", "payments"]],
    // Must not regress.
    ["Membership portal", ["user-accounts"]],
    ["Membership application form", ["contact-form"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#6: paid subscriptions are payments, e-mail subscriptions newsletters", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Subskrypcja miesięczna", ["payments"]],
    ["Subskrypcja kawy co miesiąc", ["payments"]],
    ["Monthly subscription box", ["payments"]],
    ["Subscription billing", ["payments"]],
    ["Lunch box subscription", ["payments"]],
    ["Abonament na pieczywo", ["payments"]],
    // Must not regress.
    ["Subskrypcja newslettera", ["newsletter"]],
    ["Email subscription", ["newsletter"]],
    ["Cennik abonamentów", "page"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#7: contact lenses and phone contact are not a contact form", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Contact lenses", "page"],
    ["Contact lens fitting", "page"],
    ["Soczewki kontaktowe", "page"],
    ["Kontakt telefoniczny", "page"],
    ["Contact phone number", "page"],
    // Must not regress.
    ["Kontakt", ["contact-form"]],
    ["Contact form", ["contact-form"]],
    ["Formularz kontaktowy", ["contact-form"]],
    ["Contact details and a message form", ["contact-form"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#8: cabins, chateaux and AI chatbots are not live chat", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Wynajem chaty w górach", "custom"],
    ["Chateau wedding venue", "custom"],
    ["Chata pod lasem - galeria", ["gallery"]],
    ["AI chatbot", "custom"],
    ["Chatbot AI odpowiadający na pytania", "custom"],
    ["AI assistant chat", "custom"],
    // Must not regress.
    ["Live chat", ["live-chat"]],
    ["Chatbot", ["live-chat"]],
    ["Czat z obsługą", ["live-chat"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("an AI chatbot raises the custom-features gap instead of a live-chat provider", () => {
    const plan = buildPlan(brief(["AI chatbot"]));
    expect(depIds(plan)).not.toContain("live-chat-provider");
    expect(gapIds(plan)).toContain("custom-features");
  });
});

describe("classification#9 and #10: sitemap pages and directions", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Site map", "page"],
    ["Mapa strony", "page"],
    ["Sitemap", "page"],
    ["Directions", ["maps"]],
    ["Parking and directions", ["maps"]],
    ["Find us", ["maps"]],
    ["Getting here", ["maps"]],
    ["How to get here", ["maps"]],
    ["Jak dojechać", ["maps"]],
    ["Jak do nas dojechać", ["maps"]],
    ["Gdzie nas znaleźć", ["maps"]],
    // Must not regress.
    ["Mapa dojazdu", ["maps"]],
    ["Google Maps", ["maps"]],
    ["Mapa strony i mapa dojazdu", ["maps"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a sitemap page adds no maps API key", () => {
    expect(depIds(buildPlan(brief(["Galeria", "Mapa strony"])))).not.toContain("maps-api-key");
  });
});

describe("classification#11: common content pages are standard pages", () => {
  it.each([
    "Returns policy",
    "Shipping information",
    "Delivery information",
    "Informacje o dostawie",
    "Warunki dostawy",
    "Reklamacje",
    "Zwroty i reklamacje",
    "Service area",
    "Areas we cover",
    "Obszar działania",
    "Strona wizytówka",
    "Social media links",
    "Linki do social mediów",
    "RODO",
    "Klauzula RODO",
    "Plan lekcji",
    "Documentation",
    "Dokumentacja",
    "Strefy dostawy",
  ])("%s is a standard page", (source) => {
    expect(kindOf(classify(source))).toBe("page");
  });

  it("delivery tracking stays a custom feature (no bare 'dostaw*' stem)", () => {
    expect(kindOf(classify("Śledzenie dostawy"))).toBe("custom");
  });
});

describe("classification#12: quote requests are a contact form", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Wycena", ["contact-form"]],
    ["Bezpłatna wycena", ["contact-form"]],
    ["Wycena naprawy", ["contact-form"]],
    ["Free quote", ["contact-form"]],
    ["Get a quote", ["contact-form"]],
    ["Request a quote", ["contact-form"]],
    ["Zapytanie", ["contact-form"]],
    ["Wynajem sali - zapytanie", ["contact-form"]],
    // Must not regress.
    ["Customer quotes", "custom"],
    ["Testimonials and quotes", "page"],
    ["Kalkulator wyceny remontu", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#13: a bare 'pay' is not payments", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Pay parking near the venue", "custom"],
    ["Equal pay policy", "custom"],
    // Must not regress.
    ["Pay online", ["payments"]],
    ["Pay deposit online", ["payments"]],
    ["Pay by card", ["payments"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#14: a mobile application is custom, not a form", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Mobile application", "custom"],
    ["Web application", "custom"],
    // Must not regress.
    ["Job application form", ["contact-form"]],
    ["Online application form", ["contact-form"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#15: translation services and SEO are not site features", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Translation services", "page"],
    ["Certified translations offer", "page"],
    ["Visible in Google search", "custom"],
    ["SEO and search engine visibility", "custom"],
    ["Pozycjonowanie w wyszukiwarce Google", "custom"],
    // Must not regress.
    ["Translations", ["multilingual"]],
    ["Product search", ["search"]],
    ["Wyszukiwarka", ["search"]],
    ["Search engine for products", ["search"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("classification#16: client/patient portals and Polish download verbs", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Patient portal", ["user-accounts"]],
    ["Patient portal with test results", ["user-accounts"]],
    ["Client portal", ["user-accounts"]],
    ["Portal klienta", ["user-accounts"]],
    ["Strefa pacjenta", ["user-accounts"]],
    ["Customer dashboard", ["user-accounts"]],
    ["Wyniki badań online", ["user-accounts"]],
    ["Pobierz e-booka", ["file-downloads"]],
    // Must not regress: an app download is a custom feature.
    ["Pobierz aplikację", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("plans#8: lawyer and attorney profiles are standard pages", () => {
  const LAWYER_PAGES = [
    "Lawyer profiles",
    "Attorney bios",
    "Nasi prawnicy",
    "Profile adwokatów",
    "Meet our attorneys",
    "Radca prawny",
  ];
  it.each(LAWYER_PAGES)("%s is a standard page", (source) => {
    expect(kindOf(classify(source))).toBe("page");
  });

  it("a law firm's lawyer profiles get no custom workflow or custom-features gap", () => {
    const plan = buildPlan(brief(["Lawyer profiles"]));
    expect(workflowIds(plan).some((id) => id.startsWith("custom-feature-"))).toBe(false);
    expect(gapIds(plan)).not.toContain("custom-features");
  });
});

describe("review round 2 (r2#0): a negation only covers capability wording right after it", () => {
  it.each<[string, Kind | Capability[]]>([
    // The negator belongs to a fee, commission, wait or queue; the capability after a complement
    // preposition ("for", "on", "za", "dzięki", "z") is wanted.
    ["Bez prowizji za płatności online", ["payments"]],
    ["No commission on online donations", ["payments"]],
    ["No fee for online booking", ["booking"]],
    ["No waiting time for online booking", ["booking"]],
    ["Brak kolejek dzięki rezerwacji online", ["booking"]],
    ["No setup fee for user accounts", ["user-accounts"]],
    ["Bez opłat za rejestrację", ["user-accounts"]],
    ["Bez wychodzenia z domu zamów online", ["e-commerce", "payments"]],
    // "No more X" and "nie przegap" (do not miss) are not negations of X.
    ["No more queues with online booking", ["booking"]],
    ["No more phone calls for booking", ["booking"]],
    ["Nie przegap nowości z bloga", ["blog"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    // Must not regress: negations of the capability itself.
    ["Bez płatności online - płatność na miejscu", "page"],
    ["No online payments", "excluded"],
    ["Bez sklepu internetowego", "excluded"],
    ["No e-commerce", "excluded"],
    ["No shopping cart needed", "excluded"],
    ["No booking system, phone only", "page"],
    ["Nie potrzebujemy rezerwacji online", "excluded"],
    ["No user accounts", "excluded"],
    ["Bez logowania", "excluded"],
    ["Bez newslettera", "excluded"],
    ["No payments for now", "excluded"],
    ["Rezerwacja online bez logowania", ["booking"]],
    ["Bez logowania, ale z newsletterem", ["newsletter"]],
    // A list continues the negation only for nouns governed by "bez" (genitive, "rezerwacji"); a
    // nominative "rezerwacja" is a separate, wanted item.
    ["Bez logowania i rezerwacji online", "excluded"],
    ["Bez logowania i rezerwacja online", ["booking"]],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("an NGO with no commission on online donations keeps the payment provider", () => {
    const plan = buildPlan(
      brief(["Bez prowizji za płatności online"], { project: { name: "F", purpose: "Fundacja - darowizny online" } }),
    );
    expect(plan.profile.capabilities).toContain("payments");
    expect(gapIds(plan)).toContain("payment-provider");
    expect(depIds(plan)).toContain("payment-provider-account");
  });
});

describe("review round 2 (r2#1): quotes, callbacks, samples and property listings are not a shop", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Zamów wycenę online", ["contact-form"]],
    ["Zamów bezpłatną wycenę online", ["contact-form"]],
    ["Zamów wycenę przez stronę", ["contact-form"]],
    ["Zamów kontakt z doradcą online", ["contact-form"]],
    ["Oferty sprzedaży mieszkań na stronie", "page"],
    ["Sprzedajemy mieszkania - oferty na stronie", "page"],
    ["Mieszkania na sprzedaż - oferty online", "page"],
    ["Zamów katalog online", "page"],
    ["Order a quote online", "custom"],
    ["Zamów oddzwonienie przez stronę", "custom"],
    ["Order samples online", "custom"],
    ["Zamów próbki online", "custom"],
    ["Ogłoszenia - kupię sprzedam online", "custom"],
    ["Online valuation for selling your home", "custom"],
    ["Sell your car online", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each([
    "Order online",
    "Zamów online",
    "Kup karnet online",
    "Sell gift vouchers online",
    "Order your favourite cakes online",
    "Zamówienia tortów online",
  ])("must not regress: %s is still online selling", (source) => {
    expect(caps(source)).toEqual(["e-commerce", "payments"]);
  });

  it("the ordering verb and the online wording must be in the same clause", () => {
    expect(caps("Where to buy - online retailers")).toEqual([]);
    expect(kindOf(classify("Where to buy - online retailers"))).toBe("page");
  });

  it("a renovation company's quote request plans a contact form, not a shop", () => {
    const plan = buildPlan(brief(["Zamów bezpłatną wycenę online"], { project: { name: "R", purpose: "Firma remontowa" } }));
    expect(plan.profile.type).not.toBe("e-commerce");
    expect(plan.profile.capabilities).toEqual(["contact-form"]);
    expect(gapIds(plan)).not.toContain("payment-provider");
    expect(depIds(plan)).not.toContain("commerce-platform-account");
  });
});

describe("review round 2 (r2#2): excluded features are marked and reported as excluded", () => {
  it("a fully negated feature has excluded: true; other features have no excluded key", () => {
    const [excluded, page, custom, capability] = normalizeFeatures([
      "No user accounts",
      "Bez płatności online - płatność na miejscu",
      "Kalkulator kosztów remontu",
      "Galeria",
    ]);
    expect(excluded).toEqual({ source: "No user accounts", capabilities: [], standardPage: false, custom: false, excluded: true });
    expect(page).not.toHaveProperty("excluded");
    expect(custom).not.toHaveProperty("excluded");
    expect(capability).not.toHaveProperty("excluded");
  });

  it("the Markdown report renders an excluded feature as excluded, not as catalog workflows", () => {
    const md = renderPlanMarkdown(buildPlan(brief(["Galeria", "Bez płatności online - płatność na miejscu", "No user accounts"])));
    expect(md).toContain("| No user accounts | — | excluded (negated in the brief) |");
    expect(md).not.toMatch(/\| No user accounts \|[^\n]*catalog workflows/);
    expect(md).toContain("| Galeria | gallery | catalog workflows |");
    expect(md).toContain("| Bez płatności online - płatność na miejscu | — | standard page (core-development) |");
  });
});

describe("review round 2 (r2#3, r2#4, r2#6, r2#8): narrower context rules", () => {
  it.each<[string, Kind | Capability[]]>([
    // r2#3: social-media links are not a map.
    ["Find us on Facebook", "page"],
    ["Find us on Instagram", "page"],
    ["Find us", ["maps"]],
    ["Where to find us", ["maps"]],
    ["Find us on the map", ["maps"]],
    // r2#4: "book" as a noun is not booking.
    ["Our new book now available", "custom"],
    ["Book your copy today", "custom"],
    ["Buy a book a month", "custom"],
    ["Book a table", ["booking"]],
    ["Book now button", ["booking"]],
    ["No need to call: book online", ["booking"]],
    ["Click to book a table", ["booking"]],
    // r2#6: bank, translation, AI and procurement contexts are narrow.
    ["Konto z fakturami i rachunkami", ["user-accounts"]],
    ["Transfer history in your account", ["user-accounts"]],
    ["Numer konta do darowizn", "page"],
    ["Numer rachunku do wpłat", "page"],
    ["Bank transfer for donations", "page"],
    ["Website translation of all service pages", ["multilingual"]],
    ["Translation services", "page"],
    ["Certified translations offer", "page"],
    ["Chat with a sales assistant", ["live-chat"]],
    ["Czat z asystentem", ["live-chat"]],
    ["AI chatbot", "custom"],
    ["Chat with virtual assistant", "custom"],
    ["Zapytania ofertowe", "page"],
    ["Zapytanie ofertowe", ["contact-form"]],
    ["Wynajem sali - zapytanie", ["contact-form"]],
    ["Medical billing services", "page"],
    ["Subscription billing", ["payments"]],
    // r2#8: product orders and pre-orders are sales; a pickup date does not undo online orders.
    ["Order a cake", ["e-commerce", "payments"]],
    ["Pre-order bread", ["e-commerce", "payments"]],
    ["Catering orders", ["e-commerce", "payments"]],
    ["Zamówienia online z terminem odbioru", ["e-commerce", "payments"]],
    ["Online order tracking", "custom"],
    ["Zamów wizytę online", ["booking"]],
    ["Zamów termin online", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("'Find us on Instagram' adds no Maps API key", () => {
    expect(depIds(buildPlan(brief(["Gallery", "Find us on Instagram"])))).not.toContain("maps-api-key");
  });

  it("an author's 'Book your copy today' adds no booking provider", () => {
    const plan = buildPlan(brief(["Our new book now available", "Book your copy today"]));
    expect(depIds(plan)).not.toContain("booking-provider");
    expect(gapIds(plan)).not.toContain("booking-provider");
  });
});
