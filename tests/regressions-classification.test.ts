/**
 * Regression tests for confirmed feature-classification findings (classification#0..#16, plans#1,
 * plans#8). Each case is a feature text that used to map to the wrong capability (or to a custom
 * feature) and the expected result, plus the counter-cases each fix must not regress.
 */
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { normalizeFeatures } from "../src/analysis/features.js";
import { languageCodes } from "../src/analysis/languages.js";
import { buildPlan } from "../src/plan/build.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
import type {
  Capability,
  NormalizedFeature,
  ProjectPlan,
} from "../src/types.js";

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

function brief(
  features: string[],
  overrides: Partial<ProjectBrief> = {},
): ProjectBrief {
  return {
    project: { name: "Test", purpose: "Company website" },
    goals: { primaryOutcome: "More customers" },
    audience: { primary: "Local customers" },
    features,
    ...overrides,
  };
}

const gapIds = (plan: ProjectPlan): string[] =>
  plan.gaps.map((entry) => entry.id);
const depIds = (plan: ProjectPlan): string[] =>
  plan.dependencies.map((dep) => dep.id);
const workflowIds = (plan: ProjectPlan): string[] =>
  plan.workflows.map((entry) => entry.id);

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
    const plan = buildPlan(
      brief([
        "Galeria",
        "Bez płatności online - płatność na miejscu",
        "No user accounts",
      ]),
    );
    expect(plan.profile.capabilities).toEqual(["gallery"]);
    expect(gapIds(plan)).not.toContain("payment-provider");
    expect(gapIds(plan)).not.toContain("custom-features");
    expect(depIds(plan)).not.toContain("payment-provider-account");
    expect(depIds(plan)).not.toContain("auth-provider");
    expect(workflowIds(plan)).not.toContain("commerce-integration");
    expect(
      workflowIds(plan).some((id) => id.startsWith("custom-feature-")),
    ).toBe(false);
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

describe("an account on a social network is not a user account of the site", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Social media accounts", "page"],
    ["Our accounts on social media", "page"],
    ["Social accounts", "custom"],
    ["Konto w mediach społecznościowych", "custom"],
    ["Konta w mediach społecznościowych", "custom"],
    ["Konta społecznościowe", "custom"],
    ["Konto na Instagramie", "custom"],
    ["Konta na Facebooku i Instagramie", "custom"],
    ["Konto Instagram", "custom"],
    ["Instagram account", "custom"],
    ["Facebook and Instagram accounts", "custom"],
    ["Our accounts on LinkedIn, YouTube & TikTok", "custom"],
    ["Account on Pinterest", "custom"],
    ["Nasze konta w social mediach", "page"],
    ["Konto firmowe na Facebooku", "custom"],
    ["Footer with Facebook and Instagram accounts", "custom"],
    ["Konta social media", "page"],
    ["Link do konta Instagram", "custom"],
    ["Follow us via our social media accounts", "page"],
    ["Photos via our Instagram account", "custom"],
    ["Photos by our Instagram account", "custom"],
    ["News through our Facebook account", ["blog"]],
    ["Feed using our Instagram account", "custom"],
    ["Contact us via our Facebook account", ["contact-form"]],
    ["Kontakt przez nasze konta w mediach społecznościowych", ["contact-form"]],
    // Accounts of the site beside or through one stay.
    ["Login with Facebook account", ["user-accounts"]],
    ["Rejestracja przez konto Facebook", ["user-accounts"]],
    ["Konto klienta i konto na Facebooku", ["user-accounts"]],
    ["Accounts and social media links", ["user-accounts"]],
    ["Create an account with Facebook", ["user-accounts"]],
    ["Authentication via Facebook account", ["user-accounts"]],
    ["Uwierzytelnianie przez konto Facebook", ["user-accounts"]],
    ["Access to materials with a LinkedIn account", ["user-accounts"]],
    ["Comments with an Instagram account", ["user-accounts"]],
    ["Members vote with their Facebook account", ["user-accounts"]],
    ["Comment with your Facebook account", ["user-accounts"]],
    ["Access through LinkedIn account", ["user-accounts"]],
    ["Comments using Facebook account", ["user-accounts"]],
    ["Users can use their Facebook account", ["user-accounts"]],
    ["Comment by Facebook account", ["user-accounts"]],
    ["Facebook account required to comment", ["user-accounts"]],
    ["Do komentowania wymagane konto na Facebooku", ["user-accounts"]],
    ["Use a LinkedIn account", ["user-accounts"]],
    ["Comments with Facebook account", ["user-accounts"]],
    ["Single sign-on with social accounts", ["user-accounts"]],
    ["Konta i social media", ["user-accounts"]],
    // Accounts that the visitors connect.
    ["Dashboard for multiple Instagram accounts", ["user-accounts"]],
    ["Linking Instagram accounts", ["user-accounts"]],
    ["Artists link Instagram accounts", ["user-accounts"]],
    ["Uczestnicy dodają konta Instagram", ["user-accounts"]],
    ["Users can add social media accounts", ["user-accounts"]],
    ["Members link Instagram accounts", ["user-accounts"]],
    ["Customers link Instagram accounts", ["user-accounts"]],
    ["Clients link social media accounts", ["user-accounts"]],
    ["Add their Instagram accounts", ["user-accounts"]],
    ["Add your Instagram account", ["user-accounts"]],
    ["Użytkownicy dodają konta na Instagramie", ["user-accounts"]],
    ["Klienci dodają konta na Instagramie", ["user-accounts"]],
    ["Dodaj swoje konto na Instagramie", ["user-accounts"]],
    ["Połącz konto na Facebooku", ["user-accounts"]],
    ["Connect social media accounts", ["user-accounts"]],
    ["Manage social media accounts", ["user-accounts"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("plans no server for it", () => {
    expect(buildPlan(brief(["Galeria", "Konto na Instagramie"])).stack.runtime).toBe("static");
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
    expect(
      plan.gaps.find((entry) => entry.id === "payment-provider")?.severity,
    ).toBe("blocking");
    expect(
      workflowIds(plan).some((id) => id.startsWith("custom-feature-")),
    ).toBe(false);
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
    expect(depIds(buildPlan(brief(["Galeria", "Mapa strony"])))).not.toContain(
      "maps-api-key",
    );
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
    expect(
      workflowIds(plan).some((id) => id.startsWith("custom-feature-")),
    ).toBe(false);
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
      brief(["Bez prowizji za płatności online"], {
        project: { name: "F", purpose: "Fundacja - darowizny online" },
      }),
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
    const plan = buildPlan(
      brief(["Zamów bezpłatną wycenę online"], {
        project: { name: "R", purpose: "Firma remontowa" },
      }),
    );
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
    expect(excluded).toEqual({
      source: "No user accounts",
      capabilities: [],
      standardPage: false,
      custom: false,
      excluded: true,
    });
    expect(page).not.toHaveProperty("excluded");
    expect(custom).not.toHaveProperty("excluded");
    expect(capability).not.toHaveProperty("excluded");
  });

  it("the Markdown report renders an excluded feature as excluded, not as catalog workflows", () => {
    const md = renderPlanMarkdown(
      buildPlan(
        brief([
          "Galeria",
          "Bez płatności online - płatność na miejscu",
          "No user accounts",
        ]),
      ),
    );
    expect(md).toContain(
      "| No user accounts | — | excluded (negated in the brief) |",
    );
    expect(md).not.toMatch(/\| No user accounts \|[^\n]*catalog workflows/);
    expect(md).toContain("| Galeria | gallery | catalog workflows |");
    // No page is built from a refusal, so the report does not promise one; what stands beside it is asked about (Stage II Part III, ADR-0009).
    expect(md).toContain(
      "| Bez płatności online - płatność na miejscu | — | excluded (negated in the brief) |",
    );
    expect(md).toMatch(/\| refused-features \|[^\n]*"Bez płatności online - płatność na miejscu"/);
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
    expect(
      depIds(buildPlan(brief(["Gallery", "Find us on Instagram"]))),
    ).not.toContain("maps-api-key");
  });

  it("an author's 'Book your copy today' adds no booking provider", () => {
    const plan = buildPlan(
      brief(["Our new book now available", "Book your copy today"]),
    );
    expect(depIds(plan)).not.toContain("booking-provider");
    expect(gapIds(plan)).not.toContain("booking-provider");
  });
});

describe("review round 3 (v3#0, v3#8): a negation stops before the wording the visitor is told to use", () => {
  it.each<[string, Kind | Capability[]]>([
    // v3#0: the account/login/registration is negated, not the booking, payment or purchase after it.
    ["No account needed to book online", ["booking"]],
    ["No registration needed to book online", ["booking"]],
    ["No login required to book a table", ["booking"]],
    ["No sign-up needed to book now", ["booking"]],
    ["Without registration you can book a table", ["booking"]],
    ["Without an account you can book online", ["booking"]],
    ["No account needed to quickly book online", ["booking"]],
    ["No login needed to pay online", ["payments"]],
    ["Bez logowania kupisz bilety online", ["e-commerce", "payments"]],
    ["Bez rejestracji kupisz bilet online", ["e-commerce", "payments"]],
    ["Bez zakładania konta kupisz online", ["e-commerce", "payments"]],
    ["Bez rejestracji zamów stolik online", ["booking"]],
    // v3#8: more imperative leads for "book".
    ["No account needed, just book online", ["booking"]],
    ["Just book online", ["booking"]],
    ["Quickly book online", ["booking"]],
    ["Pre-book your table", ["booking"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    // Wording joined to the negated words is still negated; so are lists and the negated head itself.
    ["No newsletter sign-up", "excluded"],
    ["No user accounts", "excluded"],
    ["No shop or payments", "excluded"],
    ["No payment by card or BLIK", "excluded"],
    ["Bez sklepu i płatności online", "excluded"],
    ["Bez logowania i rezerwacji online", "excluded"],
    ["No booking system, phone only", "page"],
    ["Nie potrzebujemy sklepu do sprzedaży online", "excluded"],
    ["Our new book now available", "custom"],
    ["Book your copy today", "custom"],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a salon whose only booking feature is 'No account needed to book online' plans a booking provider", () => {
    const plan = buildPlan(
      brief(["No account needed to book online", "Price list", "Gallery"]),
    );
    expect(plan.profile.capabilities).toContain("booking");
    expect(gapIds(plan)).toContain("booking-provider");
  });
});

describe("review round 3 (v3#1, v3#2): a negated fee or commission keeps the capability it is charged on", () => {
  it.each<[string, Kind | Capability[]]>([
    // v3#1: "od" introduces what the commission is taken from.
    ["Bez prowizji od wpłat", ["payments"]],
    ["Brak prowizji od darowizn", ["payments"]],
    ["Bez prowizji od płatności online", ["payments"]],
    ["Bez opłat od płatności kartą", ["payments"]],
    ["Bez prowizji od rezerwacji", ["booking"]],
    ["Brak opłat od rezerwacji", ["booking"]],
    ["No fees from online donations", ["payments"]],
    // v3#2: the fee is the negated head, before or after the capability word.
    ["No booking fees", ["booking"]],
    ["No booking fee", ["booking"]],
    ["No-fee online booking", ["booking"]],
    ["No fee bookings", ["booking"]],
    ["Bez opłat rezerwacyjnych", ["booking"]],
    ["Bez opłaty rezerwacyjnej", ["booking"]],
    ["Booking fee not required", ["booking"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["No booking", "excluded"],
    ["No online booking", "excluded"],
    ["No booking needed to avoid fees", "excluded"],
    ["No payments or fees", "excluded"],
    ["No payments for now", "excluded"],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("an NGO with 'Bez prowizji od wpłat' keeps payments and the payment-provider gap", () => {
    const plan = buildPlan(
      brief(["Bez prowizji od wpłat"], {
        project: { name: "F", purpose: "Strona fundacji" },
      }),
    );
    expect(plan.profile.capabilities).toContain("payments");
    expect(gapIds(plan)).toContain("payment-provider");
  });

  it("a guesthouse with 'No booking fees' keeps booking and the booking-provider gap", () => {
    const plan = buildPlan(
      brief(["No booking fees", "Room gallery", "Contact form"]),
    );
    expect(plan.profile.capabilities).toContain("booking");
    expect(gapIds(plan)).toContain("booking-provider");
  });
});

describe("review round 3 (v3#3, v3#4): what is ordered decides whether ordering is a sale", () => {
  it.each<[string, Kind | Capability[]]>([
    // v3#3: a restaurant table is a reservation; rides and free brochures are not shop products.
    ["Zamów stolik online", ["booking"]],
    ["Zamów stolik", ["booking"]],
    // English "Order a table online" with no restaurant, party or time wording may buy furniture (as on HEAD).
    ["Order a table online", ["e-commerce", "payments"]],
    ["Zamów taksówkę online", "custom"],
    ["Zamów transport online", "custom"],
    ["Order a taxi online", "custom"],
    ["Order a free brochure online", "custom"],
    // v3#4: order tracking/status and a separate "or visit us" item do not undo online ordering.
    ["Online ordering with order tracking", ["e-commerce", "payments"]],
    ["Order online with order tracking", ["e-commerce", "payments"]],
    ["Online orders and order status", ["e-commerce", "payments"]],
    ["Zamówienia online ze śledzeniem przesyłki", ["e-commerce", "payments"]],
    ["Order online or visit us", ["e-commerce", "payments"]],
    ["Zamówienia online lub kontakt telefoniczny", ["e-commerce", "payments"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Zamów stolik kawowy online", ["e-commerce", "payments"]],
    ["Order a coffee table online", ["e-commerce", "payments"]],
    ["Order printed leaflets online", ["e-commerce", "payments"]],
    ["Online order tracking", "custom"],
    ["Order tracking for customers", "custom"],
    ["Track your online order", "custom"],
    ["Śledzenie zamówień online", "custom"],
    ["Customer accounts with order history", ["user-accounts"]],
    ["Order consultation online", "custom"],
    ["Order a consultation or a quote online", "custom"],
    ["Zamów wycenę online", ["contact-form"]],
    ["Zamów kontakt z doradcą online", ["contact-form"]],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a restaurant with 'Zamów stolik online' is not an e-commerce project", () => {
    const plan = buildPlan(
      brief(["Zamów stolik online", "Menu", "Galeria zdjęć"], {
        project: { name: "R", purpose: "Strona restauracji" },
      }),
    );
    expect(plan.profile.type).not.toBe("e-commerce");
    expect(plan.profile.capabilities).toContain("booking");
    expect(gapIds(plan)).not.toContain("payment-provider");
  });

  it("a pizzeria with 'Online ordering with order tracking' plans commerce", () => {
    const plan = buildPlan(
      brief(["Online ordering with order tracking", "Menu"]),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(workflowIds(plan)).toContain("commerce-integration");
  });
});

describe("review round 3 (v3#5, v3#6, v3#7, v3#9): narrower bank, subscription, find-us and voucher rules", () => {
  it.each<[string, Kind | Capability[]]>([
    // v3#5: a food bank is not a bank account.
    ["Donate to the food bank", ["payments"]],
    ["Food bank donations", ["payments"]],
    // A Polish food-bank collection without money wording collects food in kind (r5 iteration 2, as on HEAD).
    ["Bank żywności - zbiórka", "custom"],
    ["Zbiórka dla banku żywności", "custom"],
    // ... while bank-account phrases still mean a transfer page.
    ["Dane bankowe do darowizn", "page"],
    // v3#6: an offer of internet subscriptions or packages, or a YouTube subscription, is not a sale.
    ["Oferta abonamentów internetowych", "page"],
    ["Abonament medyczny - pakiety", "custom"],
    ["Subskrypcja YouTube", "custom"],
    // v3#7: marketplace and review-site listings are links, not a map.
    ["Find us on Etsy", "page"],
    ["Find us on Amazon", "page"],
    ["Find us on Allegro", "page"],
    ["Find us on TripAdvisor", "page"],
    ["Find us on Google", "page"],
    // v3#9: vouchers sold in store, accepted or given as a discount are not an online sale.
    ["Gift cards available in store", "custom"],
    ["Bony podarunkowe do kupienia w salonie", "custom"],
    ["We accept gift vouchers", "custom"],
    ["We accept Multisport vouchers", "custom"],
    ["Discount voucher for newsletter subscribers", ["newsletter"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Numer konta do darowizn", "page"],
    ["Bank account details for transfers", "page"],
    ["Bank transfer for donations", "page"],
    ["Konto bankowe do wpłat", "page"],
    ["Subskrypcja miesięczna", ["payments"]],
    ["Abonament internetowy - zamów online", ["e-commerce", "payments"]],
    ["Pakiety abonamentowe online", ["payments"]],
    ["Cennik abonamentów", "page"],
    ["Find us on Google Maps", ["maps"]],
    ["Find us on the map", ["maps"]],
    ["Find us", ["maps"]],
    ["Find us on Facebook", "page"],
    ["Gift cards", ["payments"]],
    ["Gift cards available online and in store", ["payments"]],
    ["Bony podarunkowe online", ["payments"]],
    ["Sell gift vouchers online", ["e-commerce", "payments"]],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a food-bank charity keeps payments and the payment-provider gap", () => {
    const plan = buildPlan(
      brief(["Donate to the food bank", "News"], {
        project: { name: "F", purpose: "Food bank charity" },
      }),
    );
    expect(plan.profile.capabilities).toContain("payments");
    expect(gapIds(plan)).toContain("payment-provider");
  });

  it("a local ISP's subscription offer page adds no payment provider", () => {
    const plan = buildPlan(
      brief(["Oferta abonamentów internetowych", "Kontakt"], {
        project: { name: "I", purpose: "Lokalny dostawca internetu" },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("payments");
    expect(gapIds(plan)).not.toContain("payment-provider");
  });

  it("'Find us on Etsy' adds no Maps API key", () => {
    expect(
      depIds(buildPlan(brief(["Gallery", "Find us on Etsy"]))),
    ).not.toContain("maps-api-key");
  });
});

describe("review round 4 (r4#0): an ordered table is a reservation only in restaurant context or as the whole object", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Order a table lamp online", ["e-commerce", "payments"]],
    ["Order a table saw online", ["e-commerce", "payments"]],
    ["Order a table runner online", ["e-commerce", "payments"]],
    ["Order a table cloth online", ["e-commerce", "payments"]],
    ["Zamów stolik RTV online", ["e-commerce", "payments"]],
    ["Zamów stolik pod telewizor online", ["e-commerce", "payments"]],
    ["Zamów stolik komputerowy online", ["e-commerce", "payments"]],
    ["Zamów stolik dla dziecka online", ["e-commerce", "payments"]],
    ["Zamów stolik szklany online", ["e-commerce", "payments"]],
    ["Zamów stolik turystyczny online", ["e-commerce", "payments"]],
    ["Zamów stolik okolicznościowy online", ["e-commerce", "payments"]],
    ["Zamów stolik z IKEA online", ["e-commerce", "payments"]],
    ["Zamów stolik i krzesła online", ["e-commerce", "payments"]],
    // Too far between the verb and "online" for a sale, but not a reservation either (as on HEAD).
    ["Order a table for your office online", "custom"],
    ["Order a table tennis set online", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Zamów stolik online", ["booking"]],
    ["Zamów stolik", ["booking"]],
    ["Zamów stolik teraz", ["booking"]],
    ["Zamów stolik na wesele online", ["booking"]],
    ["Zamów stolik dla 4 osób online", ["booking"]],
    ["Zamów stolik na kolację", ["booking"]],
    ["Zamów stolik w restauracji", ["booking"]],
    ["Zamów stolik na sobotę", ["booking"]],
    ["Zamów stolik na 19:00", ["booking"]],
    ["Zamów stolik w ogródku", ["booking"]],
    ["Zamów stolik lub catering", ["booking"]],
    ["Bez rejestracji zamów stolik online", ["booking"]],
    // English "Order a table (online|now)" alone may buy furniture: HEAD's outcome (r5 iteration 2).
    ["Order a table online", ["e-commerce", "payments"]],
    ["Order a table", "custom"],
    ["Order a table now", "custom"],
    ["Order a table for 4 online", ["booking"]],
    ["Order a table for two", ["booking"]],
    ["Order a table for dinner", ["booking"]],
    ["Order a table at our restaurant", ["booking"]],
    ["Order a table for Saturday", ["booking"]],
    ["Zamów stolik kawowy online", ["e-commerce", "payments"]],
    ["Order a coffee table online", ["e-commerce", "payments"]],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a lamp shop with 'Order a table lamp online' plans commerce with a payment-provider gap, not booking", () => {
    const plan = buildPlan(
      brief(["Order a table lamp online", "Product photos", "Contact form"]),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(plan.profile.capabilities).not.toContain("booking");
    expect(gapIds(plan)).toContain("payment-provider");
    expect(gapIds(plan)).not.toContain("booking-provider");
  });

  it("a TV-stand shop with 'Zamów stolik RTV online' is an e-commerce project", () => {
    const plan = buildPlan(
      brief(["Zamów stolik RTV online", "Galeria produktów"], {
        project: { name: "M", purpose: "Sklep z meblami RTV" },
      }),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(plan.profile.capabilities).not.toContain("booking");
  });
});

describe("review round 4 (r4#1, r4#4): waiving an account, registration or deposit keeps the transaction", () => {
  it.each<[string, Kind | Capability[]]>([
    // r4#1: shopping as a verb after a purpose marker.
    ["No account needed to shop online", ["e-commerce", "payments"]],
    ["No account needed to shop", ["e-commerce", "payments"]],
    ["No login to shop", ["e-commerce", "payments"]],
    ["No login to shop online", ["e-commerce", "payments"]],
    ["Without an account you can shop online", ["e-commerce", "payments"]],
    [
      "No registration needed to shop in our store online",
      ["e-commerce", "payments"],
    ],
    ["No account needed to browse the shop", ["e-commerce", "payments"]],
    ["Zrób zakupy bez rejestracji", ["e-commerce", "payments"]],
    // r4#4: bare booking verbs, verb + waived requirement, Polish pay verbs.
    ["No account required to book", ["booking"]],
    ["No registration to book", ["booking"]],
    ["No deposit required to book", ["booking"]],
    ["No payment needed to book", ["booking"]],
    ["No account needed to reserve online", ["booking"]],
    ["Book without registration", ["booking"]],
    ["Book without a deposit", ["booking"]],
    ["Guests can book without creating an account", ["booking"]],
    ["No password needed to reserve a slot", ["booking"]],
    ["Buy without an account", ["e-commerce", "payments"]],
    ["Pay without an account", ["payments"]],
    ["No account needed to purchase tickets", ["e-commerce", "payments"]],
    ["Kup bez rejestracji", ["e-commerce", "payments"]],
    ["Bez rejestracji zapłacisz online kartą", ["payments"]],
    ["Zapłacisz online kartą", ["payments"]],
    ["Opłacisz zamówienie online", ["e-commerce", "payments"]],
    // A bare booking verb is negatable booking wording: "No need to book" plans no booking (was custom).
    ["No need to book", "excluded"],
    ["No need to book in advance", "excluded"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["No need to shop", "excluded"],
    ["No booking needed to visit us", "excluded"],
    ["No shop to manage", "excluded"],
    ["Order without online payment", "excluded"],
    ["No login, shop online", ["e-commerce", "payments"]],
    ["No app needed to book a class", ["booking"]],
    ["Join our book club", "custom"],
    ["We reserve the right to refuse", "custom"],
    ["Nature reserve guided tours", "custom"],
    ["Reserve your copy", "custom"],
    ["Come in to shop in person", "custom"],
    ["Browse the store locator", ["maps"]],
    ["Opłacalne reklamy online", "custom"],
    ["Sklep bez rejestracji", ["e-commerce", "payments"]],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a shop whose sales feature is 'No account needed to shop online' keeps commerce and the payment-provider gap", () => {
    const plan = buildPlan(
      brief([
        "No account needed to shop online",
        "Product photos",
        "Contact form",
      ]),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(gapIds(plan)).toContain("payment-provider");
  });

  it("a brief whose only booking line is 'Book without registration' plans booking", () => {
    const plan = buildPlan(brief(["Book without registration", "Gallery"]));
    expect(plan.profile.capabilities).toContain("booking");
    expect(gapIds(plan)).toContain("booking-provider");
  });
});

describe("review round 4 (r4#5, r4#7): blood donations, rides and vouchers sold at a counter are not online sales", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Donate blood", "custom"],
    ["Donate to the blood bank", "custom"],
    ["Blood donation appointments", ["booking"]],
    // A Polish "darowizna" is money, never blood (r5 iteration 2, as on HEAD).
    ["Krwiodawstwo - darowizny", ["payments"]],
    ["Order a cab online", "custom"],
    ["Order an Uber online", "custom"],
    // "Zamów kurs online" alone buys an online course; it is a ride only next to ride wording (r5 iteration 2).
    ["Zamów kurs online", ["e-commerce", "payments"]],
    ["Taxi - zamów kurs online", "custom"],
    ["Gift vouchers sold at the counter", "custom"],
    ["Gift vouchers available at the front desk", "custom"],
    ["Bony podarunkowe do kupienia na miejscu", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Donate to the food bank", ["payments"]],
    ["Donate money to the blood bank", ["payments"]],
    ["Blood bank donations by BLIK", ["payments"]],
    ["Order a cabinet online", ["e-commerce", "payments"]],
    ["Zamów kursy online", ["e-commerce", "payments"]],
    ["Zamów kurs angielskiego online", ["e-commerce", "payments"]],
    ["Kup kurs online", ["e-commerce", "payments"]],
    ["Vouchers available online and at the front desk", ["payments"]],
    ["Order a taxi online", "custom"],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a blood-donation centre gets no payment-provider gap", () => {
    const plan = buildPlan(
      brief(["Donate to the blood bank", "Opening hours", "Contact form"], {
        project: { name: "B", purpose: "Blood donation centre" },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("payments");
    expect(gapIds(plan)).not.toContain("payment-provider");
  });
});

/** Outcome notation of the review comparators: capabilities joined by "+", else page / custom / excluded. */
function outcome(source: string): string {
  const kind = kindOf(classify(source));
  return Array.isArray(kind) ? kind.join("+") : kind;
}

describe("review round 5 (r5#0): a product listed right after an ordered table is another product, not a reservation", () => {
  it.each<[string, string]>([
    ["Zamów stolik lub sofę online", "e-commerce+payments"],
    ["Zamów stolik oraz lampę online", "e-commerce+payments"],
    ["Zamów stolik i lampę online", "e-commerce+payments"],
    // Too far between the verb and "online" for a sale, but not a reservation either (as on HEAD).
    ["Order a table and a lamp online", "custom"],
    ["Order a table or a desk online", "custom"],
    ["Order a table and a sofa online", "custom"],
    ["Zamów stolik i bukiet kwiatów online", "custom"],
    ["Order a table or a room online", "custom"],
    ["Zamów stolik albo salę online", "e-commerce+payments"],
    ["Order a table or call us", "custom"],
    ["Order a table and pay online", "payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Zamów stolik online", "booking"],
    ["Zamów stolik", "booking"],
    ["Zamów stolik lub catering", "booking"],
    ["Order a table or takeaway", "booking"],
    ["Zamów stolik na 4 lub 6 osób", "booking"],
    ["Order a table for 4 or 6 online", "booking"],
    // No party, time or place wording: as on HEAD (r5 iteration 2).
    ["Order a table online or by phone", "e-commerce+payments"],
    ["Zamów stolik lub salę na imprezę", "booking"],
    ["Order a table for two", "booking"],
    ["Order a table lamp online", "e-commerce+payments"],
    ["Zamów stolik i krzesła online", "e-commerce+payments"],
    ["Zamów stolik kawowy online", "e-commerce+payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a furniture shop with 'Zamów stolik lub sofę online' plans commerce with a payment-provider gap, not booking", () => {
    const plan = buildPlan(
      brief(
        ["Zamów stolik lub sofę online", "Galeria", "Formularz kontaktowy"],
        {
          project: {
            name: "M",
            purpose: "Sklep meblowy - strona internetowa.",
          },
        },
      ),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(plan.profile.capabilities).not.toContain("booking");
    expect(gapIds(plan)).toContain("payment-provider");
  });
});

describe("review round 5 (r5#1): shopping as a verb is e-commerce only with online wording or a waived account", () => {
  it.each<[string, string]>([
    ["Where to shop in town", "custom"],
    ["Best places to shop", "custom"],
    ["Places to shop in Warsaw", "custom"],
    ["Where to shop for organic food", "custom"],
    ["Where to eat, drink and shop", "custom"],
    ["Top 10 places to shop", "custom"],
    ["Things to do and places to shop", "custom"],
    ["Reasons to shop local", "custom"],
    ["Tips on how to shop for a mattress", "custom"],
    ["Gdzie zrobić zakupy w okolicy", "custom"],
    ["Gdzie zrobić zakupy w Krakowie", "custom"],
    ["Where to shop online", "custom"],
    ["How to shop online", "custom"],
    ["Come and shop with us", "custom"],
    ["Come in and shop", "custom"],
    ["Drop by and shop", "custom"],
    ["Stop in and shop", "custom"],
    ["Visit and shop", "custom"],
    ["Come to shop at our farm", "custom"],
    ["We help seniors to shop", "custom"],
    ["Browse our store photos", "custom"],
    ["Browse the store directory", "custom"],
    ["Browse the shop's history", "page"],
    ["Browse the store map", "maps"],
    ["Browse the shop window gallery", "gallery"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["No account needed to shop online", "e-commerce+payments"],
    ["No account needed to shop", "e-commerce+payments"],
    ["No login to shop", "e-commerce+payments"],
    ["No login to shop online", "e-commerce+payments"],
    ["Without an account you can shop online", "e-commerce+payments"],
    [
      "No registration needed to shop in our store online",
      "e-commerce+payments",
    ],
    ["No account needed to browse the shop", "e-commerce+payments"],
    [
      "No need to create an account to shop",
      "e-commerce+payments+user-accounts",
    ],
    ["Zrób zakupy bez rejestracji", "e-commerce+payments"],
    ["Bez konta zrobisz zakupy", "e-commerce+payments"],
    ["Bez rejestracji zrób zakupy", "e-commerce+payments"],
    ["Zrób zakupy online", "e-commerce+payments"],
    ["You can shop online 24/7", "e-commerce+payments"],
    ["Browse the shop", "e-commerce+payments"],
    ["Browse our shop", "e-commerce+payments"],
    ["Browse the shop online", "e-commerce+payments"],
    ["No need to shop", "excluded"],
    ["No shop to manage", "excluded"],
    ["Come in to shop in person", "custom"],
    ["Browse the store locator", "maps"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a tourist guide with 'Where to shop in town' is not an e-commerce project", () => {
    const plan = buildPlan(
      brief(["Where to shop in town", "Events calendar", "Contact form"], {
        project: { name: "G", purpose: "Tourist guide website for our town." },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("e-commerce");
    expect(gapIds(plan)).not.toContain("payment-provider");
  });
});

describe("review round 5 (r5#2): booking through an offline channel is not online booking", () => {
  it.each<[string, string]>([
    ["Call to book", "custom"],
    ["Call us to book", "custom"],
    ["Please call to book", "custom"],
    ["Phone to book", "page"],
    ["Phone us to book", "page"],
    ["Ring us to book", "custom"],
    ["Text us to book", "custom"],
    ["WhatsApp us to book", "custom"],
    ["Email us to book", "custom"],
    ["Send us an email to book", "custom"],
    ["Message us on Facebook to book", "custom"],
    ["Call or email to book", "custom"],
    ["Walk in or call to book", "custom"],
    ["Want to book? Call us", "custom"],
    ["Visit us in store to book", "custom"],
    ["Ask at reception to book", "custom"],
    ["Speak to our staff to book", "page"],
    ["Contact us to book", "contact-form"],
    ["Contact us to reserve", "contact-form"],
    ["Contact our office to reserve", "contact-form"],
    ["Write to us to reserve", "custom"],
    ["Call to reserve", "custom"],
    ["Too late to book", "custom"],
    ["Nothing to book", "custom"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["No account required to book", "booking"],
    ["No registration to book", "booking"],
    ["No deposit required to book", "booking"],
    ["Guests can book without creating an account", "booking"],
    ["No phone call needed to book", "booking"],
    ["Visit our website to book", "booking"],
    ["Call us or book online", "booking"],
    ["Book online or call to book", "booking"],
    ["Please book in advance", "booking"],
    ["No need to book", "excluded"],
    ["Join our book club", "custom"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a hair salon whose clients 'Phone us to book' gets no booking provider", () => {
    const plan = buildPlan(
      brief(["Phone us to book", "Gallery", "Contact form"], {
        project: { name: "S", purpose: "Website for a hair salon." },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("booking");
    expect(gapIds(plan)).not.toContain("booking-provider");
  });
});

describe("review round 5 (r5#3): an online money donation to a blood bank is a payment", () => {
  it.each<[string, string]>([
    ["Support the blood bank with an online donation", "payments"],
    ["Blood bank foundation - donate online", "payments"],
    ["Donate to our blood donation charity online", "payments"],
    ["Donate to the blood bank online by card", "payments"],
    ["Donate online by card to the blood bank", "payments"],
    ["Wesprzyj bank krwi darowizną online", "payments"],
    ["Krwiodawstwo - przekaż darowiznę przez internet", "payments"],
    ["Krwiodawstwo – wpłać darowiznę online", "payments"],
    ["Darowizny online na rzecz centrum krwiodawstwa", "payments"],
    ["Wpłać darowiznę na krwiodawstwo", "payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Donate blood", "custom"],
    ["Donate to the blood bank", "custom"],
    ["Krwiodawstwo - darowizny", "payments"],
    ["Blood donation appointments", "booking"],
    ["Donate blood online", "custom"],
    ["Book your blood donation online", "booking"],
    ["Register online to donate blood", "user-accounts"],
    ["Donate money to the blood bank", "payments"],
    ["Blood bank donations by BLIK", "payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a blood-donation charity taking online donations keeps payments and the payment-provider gap", () => {
    const plan = buildPlan(
      brief(
        [
          "Support the blood bank with an online donation",
          "News",
          "Contact form",
        ],
        {
          project: {
            name: "B",
            purpose: "Website for a blood donation charity.",
          },
        },
      ),
    );
    expect(plan.profile.capabilities).toContain("payments");
    expect(gapIds(plan)).toContain("payment-provider");
  });
});

describe("review round 5 (r5#4): 'Zamów kurs' is a ride only with a ride destination or next to ride wording", () => {
  it.each<[string, string]>([
    ["Zamów kurs z programowania online", "e-commerce+payments"],
    ["Zamów kurs z angielskiego online", "e-commerce+payments"],
    ["Zamów kurs z Excela online", "e-commerce+payments"],
    ["Zamów kurs z certyfikatem online", "e-commerce+payments"],
    ["Zamów kurs do egzaminu online", "e-commerce+payments"],
    ["Zamów kurs do matury online", "e-commerce+payments"],
    ["Zamów kurs na kelnera online", "e-commerce+payments"],
    ["Zamów kurs przez stronę", "e-commerce+payments"],
    ["Zamów kurs przez internet", "e-commerce+payments"],
    ["Zamów kurs online teraz", "e-commerce+payments"],
    ["Zamów kurs online z dojazdem", "e-commerce+payments+maps"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Zamów kurs online", "e-commerce+payments"],
    ["Zamów kurs", "custom"],
    ["Zamów kurs na lotnisko", "custom"],
    ["Zamów kurs na lotnisko online", "custom"],
    ["Zamów kurs przez aplikację", "custom"],
    ["Taxi - zamów kurs online", "custom"],
    ["Zamów kursy online", "e-commerce+payments"],
    ["Zamów kurs angielskiego online", "e-commerce+payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a language school selling 'Zamów kurs z angielskiego online' plans commerce", () => {
    const plan = buildPlan(
      brief(
        ["Zamów kurs z angielskiego online", "Cennik", "Formularz kontaktowy"],
        {
          project: { name: "K", purpose: "Strona szkoły językowej." },
        },
      ),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(gapIds(plan)).toContain("payment-provider");
  });
});

describe("review round 5 (r5#5): a Polish purchase verb after 'bez <noun>' starts a new clause", () => {
  it.each<[string, string]>([
    ["Bez kolejki kupisz bilet online", "e-commerce+payments"],
    ["Bez kolejki kupisz bilet", "custom"],
    ["Bez czekania kupisz bilet online", "e-commerce+payments"],
    ["Bez kolejek kupisz karnet online", "e-commerce+payments"],
    ["Bez zbędnych formalności kupisz bilet online", "e-commerce+payments"],
    ["Bez problemu kupisz bilety online", "e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["No queue to buy tickets", "e-commerce+payments"],
    ["Bez rejestracji kupisz bilet online", "e-commerce+payments"],
    ["Bez rejestracji zapłacisz online kartą", "payments"],
    ["Nie kupisz u nas online", "excluded"],
    ["Nie zamawiaj online", "excluded"],
    ["No e-shop at launch", "excluded"],
    ["No online shop you would have to run", "excluded"],
    ["No need to pay online", "excluded"],
    ["No need to shop around for insurance", "excluded"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a cinema with 'Bez kolejki kupisz bilet online' plans ticket sales, not an excluded feature", () => {
    const plan = buildPlan(
      brief(
        [
          "Bez kolejki kupisz bilet online",
          "Repertuar",
          "Formularz kontaktowy",
        ],
        {
          project: { name: "C", purpose: "Strona kina." },
        },
      ),
    );
    expect(
      plan.features.find(
        (feature) => feature.source === "Bez kolejki kupisz bilet online",
      )?.excluded,
    ).toBeUndefined();
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
  });
});

describe("review round 5 (r5#6): a later list item with its own purchase is a sale even after a ride", () => {
  it.each<[string, string]>([
    ["Order a taxi or buy tickets online", "e-commerce+payments"],
    ["Zamów taksówkę lub kup bilet online", "e-commerce+payments"],
    ["Order a taxi or buy a gift card online", "e-commerce+payments"],
    ["Order a cab or buy a voucher online", "e-commerce+payments"],
    ["Order a taxi or buy tickets", "e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Order a taxi online", "custom"],
    ["Order a cab online", "custom"],
    ["Zamów taksówkę online", "custom"],
    ["Zamów wizytę lub zamów online", "booking"],
    ["Zamów wizytę lub konsultację online", "booking"],
    ["Order online or visit us", "e-commerce+payments"],
    ["Order a cabinet online", "e-commerce+payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("a '*' inside a keyword phrase marks a stem word (AI_CONTEXT 'wirtualn* asystent*')", () => {
  it.each<[string, Kind | Capability[]]>([
    ["Czat z wirtualnym asystentem", "custom"],
    ["Chat z wirtualną asystentką", "custom"],
    ["Wirtualny asystent na czacie", "custom"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Czat z asystentem", ["live-chat"]],
    ["Chat with a sales assistant", ["live-chat"]],
    ["AI chatbot", "custom"],
  ])("must not regress: %s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });
});

describe("review round 5, iteration 2 (i2#0): 'Zamów kurs online' alone buys an online course", () => {
  it.each<[string, string]>([
    ["Zamów kurs online", "e-commerce+payments"],
    ["Zamów kurs online lub stacjonarnie", "e-commerce+payments"],
    ["Zamów kurs online lub w szkole", "e-commerce+payments"],
    ["Zamów kurs online i stacjonarny", "e-commerce+payments"],
    ["Zamów kurs online lub stacjonarny", "e-commerce+payments"],
    ["Zamów kurs online - nauka angielskiego", "e-commerce+payments"],
    ["Szkoła językowa - zamów kurs online", "e-commerce+payments"],
    ["Zamów kurs online | Szkoła językowa", "e-commerce+payments"],
    ["Zamów kurs online i odbierz certyfikat", "e-commerce+payments"],
    ["Zamów kurs online i zapłać kartą", "e-commerce+payments"],
    ["Zamów kurs online, płatność kartą", "e-commerce+payments"],
    ["Zamów kurs online dla kierowców", "e-commerce+payments"],
    ["Szkoła jazdy - zamów kurs online", "e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    // Ride wording in the feature, or a ride destination or channel, still orders a ride.
    ["Taxi - zamów kurs online", "custom"],
    ["Przejazdy - zamów kurs online", "custom"],
    ["Zamów kurs taksówką online", "custom"],
    ["Zamów kurs na lotnisko", "custom"],
    ["Zamów kurs na lotnisko online", "custom"],
    ["Zamów kurs online na lotnisko", "custom"],
    ["Zamów kurs przez aplikację", "custom"],
    ["Zamów kurs", "custom"],
    ["Zamów taksówkę online", "custom"],
    ["Zamów kurs z angielskiego online", "e-commerce+payments"],
    ["Zamów kursy online", "e-commerce+payments"],
    ["Order a taxi or buy tickets online", "e-commerce+payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a language school with 'Zamów kurs online' plans commerce with a payment-provider gap", () => {
    const plan = buildPlan(
      brief(["Zamów kurs online", "Cennik", "Formularz kontaktowy"], {
        project: { name: "K", purpose: "Strona szkoły językowej." },
      }),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(gapIds(plan)).toContain("payment-provider");
  });
});

describe("review round 5, iteration 2 (i2#1): money or card donations next to blood-donation wording stay payments", () => {
  it.each<[string, string]>([
    ["Darowizna kartą na bank krwi", "payments"],
    ["Darowizna kartą na rzecz krwiodawstwa", "payments"],
    ["Krwiodawstwo - darowizna kartą", "payments"],
    ["Krwiodawstwo - wpłaty kartą", "payments"],
    ["Zbiórka pieniędzy na krwiodawstwo", "payments"],
    ["Krwiodawstwo - zbiórka pieniędzy", "payments"],
    ["Zbiórka pieniędzy dla krwiodawców", "payments"],
    ["Krwiodawstwo - zbiórka funduszy", "payments"],
    ["Blood bank - donate with your card", "payments"],
    ["Blood bank - card payments", "payments"],
    // A Polish "darowizna" is money, never blood.
    ["Krwiodawstwo - przekaż darowiznę", "payments"],
    ["Krwiodawstwo - darowizny", "payments"],
    ["Darowizny dla krwiodawców", "payments"],
    ["Wesprzyj krwiodawców darowizną", "payments"],
    // Blood donors as people, or support given with a donation.
    ["Support our blood drive with a donation", "payments"],
    ["Donations to support blood donors", "payments"],
    ["Blood donors association - donations", "payments"],
    ["Support blood donors - donate", "payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Donate blood", "custom"],
    ["Oddaj krew", "custom"],
    ["Zbiórka krwi w szkole", "custom"],
    ["Blood donation appointments", "booking"],
    ["Donate to the blood bank", "custom"],
    ["Donate blood online", "custom"],
    ["Darowizna krwi", "custom"],
    ["Krwiodawstwo - zbiórka", "custom"],
    ["Akcja krwiodawcza - zbiórka", "custom"],
    // Donor and ID cards are not card payments.
    ["Blood donation card", "custom"],
    ["Bring your donor card and donate blood", "custom"],
    ["Bring your ID card and donate blood", "custom"],
    ["Zbiórka krwi - karta dawcy", "custom"],
    ["Donate money to the blood bank", "payments"],
    ["Blood bank donations by BLIK", "payments"],
    ["Support the blood bank with an online donation", "payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a blood-donor association collecting money by card keeps payments and the payment-provider gap", () => {
    const plan = buildPlan(
      brief(["Krwiodawstwo - darowizna kartą", "News", "Contact form"], {
        project: {
          name: "B",
          purpose: "Website for a blood donors association.",
        },
      }),
    );
    expect(plan.profile.capabilities).toContain("payments");
    expect(gapIds(plan)).toContain("payment-provider");
  });
});

describe("review round 5, iteration 2 (i2#2): 'reserve' imperatives through an offline channel are not online booking", () => {
  it.each<[string, string]>([
    ["Call to reserve a table", "custom"],
    ["Call us to reserve a room", "custom"],
    ["Email us to reserve a table", "custom"],
    ["Email us to reserve a room", "custom"],
    ["Please email to reserve a room", "custom"],
    ["Phone us to reserve a table", "page"],
    ["Phone to reserve a table", "page"],
    ["Text us to reserve a spot", "custom"],
    ["Message us to reserve a seat", "custom"],
    ["Write to us to reserve a room", "custom"],
    ["Visit us to reserve a table", "custom"],
    ["Ask at the front desk to reserve a room", "custom"],
    ["Walk in or call to reserve a table", "custom"],
    ["Just call us to reserve a table", "custom"],
    ["Please call to reserve a table", "custom"],
    ["Call to reserve your place", "custom"],
    ["Reserve a table by phone", "page"],
    ["Reserve your table by phone", "page"],
    ["Reserve a table by calling us", "custom"],
    ["Reserve your table by calling us", "custom"],
    ["Reserve now by phone", "page"],
    ["Easily reserve a table by phone", "page"],
    ["Contact us to reserve a room", "contact-form"],
    ["Contact us to reserve a table", "contact-form"],
    ["Contact us to reserve your place", "contact-form"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Reserve online or by phone", "booking"],
    ["Call or reserve online", "booking"],
    ["Call us or reserve a table online", "booking"],
    ["Contact us to reserve your seat online", "contact-form+booking"],
    ["Reserve a room via our app", "booking"],
    ["Reserve a table", "booking"],
    ["Reserve online", "booking"],
    ["No password needed to reserve a slot", "booking"],
    // HEAD's "book a" leniency is unchanged.
    ["Call us to book a table", "booking"],
    ["Email us to book a table", "booking"],
    ["Book a table by phone", "booking"],
    ["Zarezerwuj stolik telefonicznie", "booking"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a restaurant whose guests 'Call us to reserve a table' gets no booking provider", () => {
    const plan = buildPlan(
      brief(["Call us to reserve a table", "Menu", "Gallery"], {
        project: { name: "R", purpose: "Website for a restaurant." },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("booking");
    expect(gapIds(plan)).not.toContain("booking-provider");
  });
});

describe("review round 5, iteration 2 (i2#3): a bare booking verb after guide or question wording is a guide", () => {
  it.each<[string, string]>([
    ["Where to book", "custom"],
    ["Where to reserve", "custom"],
    ["When to book", "custom"],
    ["Things to book in advance", "custom"],
    ["Where to stay and what to book", "custom"],
    ["How to book", "custom"],
    ["How to reserve", "custom"],
    ["Places to book", "custom"],
    ["When you are ready to book", "custom"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Ready to book?", "booking"],
    ["Rooms to book", "booking"],
    ["Easy to book", "booking"],
    ["Free to book", "booking"],
    ["No account required to book", "booking"],
    ["Please book in advance", "booking"],
    // Imperatives keep HEAD's outcome: "How to book a tour" was already booking.
    ["How to book a tour", "booking"],
    ["How to book your visit", "booking"],
    ["How to reserve a table", "booking"],
    ["Find out when to book online", "booking"],
    ["Where to shop", "custom"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a tourist guide with 'Where to book' gets no booking provider", () => {
    const plan = buildPlan(
      brief(["Where to book", "Events calendar", "Contact form"], {
        project: { name: "G", purpose: "Tourist guide website for our town." },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("booking");
    expect(gapIds(plan)).not.toContain("booking-provider");
  });
});

describe("review round 5, iteration 2 (i2#4, i2#5): a later list item with its own purchase is a sale", () => {
  it.each<[string, string]>([
    // i2#4: online takeaway ordering next to a table reservation.
    ["Reserve a table or order takeaway online", "e-commerce+payments+booking"],
    ["Order a table or order takeaway online", "e-commerce+payments+booking"],
    ["Book a table or order takeaway online", "e-commerce+payments+booking"],
    [
      "Zarezerwuj stolik lub zamów jedzenie online",
      "e-commerce+payments+booking",
    ],
    ["Zarezerwuj wizytę lub kup karnet online", "e-commerce+payments+booking"],
    // A next item with its own ordering verb is a separate order, not another product after the table.
    ["Zamów stolik lub zamów jedzenie online", "e-commerce+payments+booking"],
    ["Zamów stolik albo zamów pizzę online", "e-commerce+payments+booking"],
    // i2#5: free brochures cover only their own list item.
    ["Order a free brochure or buy books online", "e-commerce+payments"],
    ["Order a free brochure or buy the book online", "e-commerce+payments"],
    ["Order a free leaflet or buy our products online", "e-commerce+payments"],
    // An ordered quote before a later purchase keeps its quote form.
    [
      "Zamów wycenę lub zamów produkt online",
      "contact-form+e-commerce+payments",
    ],
    ["Order a quote or buy parts online", "contact-form+e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Order a free brochure online", "custom"],
    ["Order a free brochure or a free leaflet online", "custom"],
    ["Book a table or order online", "booking"],
    ["Book a room or order a taxi online", "booking"],
    ["Book a visit or order a consultation online", "booking"],
    ["Book online or order by phone", "booking"],
    ["Zamów wycenę online", "contact-form"],
    ["Request a quote or order online", "contact-form"],
    ["Order printed leaflets online", "e-commerce+payments"],
    ["Zamów stolik lub sofę online", "e-commerce+payments"],
    ["Zamów stolik i zapłać online", "e-commerce+payments"],
    ["Order a table or order food online", "e-commerce+payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a restaurant with 'Reserve a table or order takeaway online' plans both commerce and booking", () => {
    const plan = buildPlan(
      brief(["Reserve a table or order takeaway online", "Menu"], {
        project: { name: "R", purpose: "Website for a restaurant." },
      }),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments", "booking"]),
    );
    expect(gapIds(plan)).toContain("payment-provider");
  });
});

describe("review round 5, iteration 2 (i2#6): food given in kind to a food bank is not a payment", () => {
  it.each<[string, string]>([
    ["Food bank - donate food", "custom"],
    ["Donate food to the food bank", "custom"],
    ["Donate groceries to the food bank", "custom"],
    ["Zbiórka dla banku żywności", "custom"],
    ["Bank żywności - zbiórka", "custom"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Food bank - donate money", "payments"],
    ["Bank żywności – przekaż darowiznę", "payments"],
    ["Bank żywności - zbiórka pieniędzy", "payments"],
    ["Food bank - donate online", "payments"],
    ["Food bank - donate groceries or money", "payments"],
    ["Donate to the food bank", "payments"],
    ["Food bank donations", "payments"],
    ["Dane bankowe do darowizn", "page"],
    // In-kind donations without a food bank keep HEAD's outcome (known limitation).
    ["Animal shelter - donate food", "payments"],
    ["Donate clothes", "payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a food drive for the food bank gets no payment-provider gap", () => {
    const plan = buildPlan(
      brief(["Donate food to the food bank", "News", "Contact form"], {
        project: { name: "F", purpose: "Food bank charity" },
      }),
    );
    expect(plan.profile.capabilities).not.toContain("payments");
    expect(gapIds(plan)).not.toContain("payment-provider");
  });
});

describe("review round 5, iteration 2 (i2#7): English 'Order a table' needs party, time or place wording to be a reservation", () => {
  it.each<[string, string]>([
    ["Order a table online", "e-commerce+payments"],
    ["Order a table", "custom"],
    ["Order a table now", "custom"],
    ["Order a table here", "custom"],
    ["Order a table on our website", "e-commerce+payments"],
    ["Order a table online or by phone", "e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Order a table online for Saturday", "booking"],
    ["Order a table online for 4", "booking"],
    ["Order a table for two", "booking"],
    ["Order a table for tonight", "booking"],
    ["Order a table in our bistro", "booking"],
    ["Order a table for your birthday party", "booking"],
    ["Order a table or takeaway", "booking"],
    ["Zamów stolik", "booking"],
    ["Zamów stolik online", "booking"],
    ["Zamów stolik teraz", "booking"],
    ["Order a table lamp online", "e-commerce+payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#0): free material is vetoed per list item and clause, so a sale next to it stays a sale", () => {
  it.each<[string, string]>([
    ["Free brochure - buy tickets online", "e-commerce+payments"],
    ["Buy tickets online, free brochure on request", "e-commerce+payments"],
    [
      "Download our free brochure or buy tickets online",
      "e-commerce+payments+file-downloads",
    ],
    ["Get a free brochure or buy books online", "e-commerce+payments"],
    ["Buy books online or order a free brochure", "e-commerce+payments"],
    ["Order a free brochure, buy books online", "e-commerce+payments"],
    ["Free brochures available, buy books online", "e-commerce+payments"],
    ["Request a free leaflet and buy products online", "e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Order a free brochure online", "custom"],
    ["Zamów darmową próbkę online", "custom"],
    // What remains names no object of its own: the free brochure is what is ordered.
    ["Free brochure - order online", "custom"],
    ["Bezpłatna broszura - zamów online", "custom"],
    ["Free brochure - order your copy online", "custom"],
    ["Order printed brochures online", "e-commerce+payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a museum selling tickets next to a free brochure keeps its online sale", () => {
    const plan = buildPlan(
      brief(["Free brochure - buy tickets online", "Exhibitions"], {
        project: { name: "M", purpose: "Website for a museum." },
      }),
    );
    expect(plan.profile.capabilities).toEqual(
      expect.arrayContaining(["e-commerce", "payments"]),
    );
    expect(gapIds(plan)).toContain("payment-provider");
  });
});

describe("review round 5, iteration 3 (i3#1): prescriptions, trials, brochures and transfers ordered next to a booking are not a sale", () => {
  it.each<[string, string]>([
    ["Umów wizytę lub zamów receptę online", "booking"],
    ["Zarejestruj się na wizytę lub zamów receptę online", "booking"],
    ["Zarezerwuj wizytę lub zamów e-receptę online", "booking"],
    ["Book a GP appointment or order prescriptions online", "booking"],
    ["Book an appointment or order repeat prescriptions online", "booking"],
    ["Book a demo and order a trial online", "booking"],
    ["Book a test drive or order a brochure online", "booking"],
    ["Book a viewing or order a brochure online", "booking"],
    ["Zarezerwuj pokój lub zamów transfer online", "booking"],
    ["Book a room or order an airport transfer online", "booking"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Book a table or order takeaway online", "e-commerce+payments+booking"],
    ["Book a session or order prints online", "e-commerce+payments+booking"],
    ["Reserve a table or order takeaway online", "e-commerce+payments+booking"],
    ["Zarezerwuj wizytę lub kup karnet online", "e-commerce+payments+booking"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it("a clinic with 'Umów wizytę lub zamów receptę online' gets no payment-provider gap", () => {
    const plan = buildPlan(
      brief(["Umów wizytę lub zamów receptę online", "Lekarze"], {
        project: { name: "C", purpose: "Strona przychodni lekarskiej." },
      }),
    );
    expect(plan.profile.capabilities).toContain("booking");
    expect(plan.profile.capabilities).not.toContain("e-commerce");
    expect(gapIds(plan)).not.toContain("payment-provider");
  });
});

describe("review round 5, iteration 3 (i3#2): 'Zamów stolik' with a later ordered product (not food) buys furniture", () => {
  it.each<[string, string]>([
    ["Zamów stolik lub zamów sofę online", "e-commerce+payments"],
    ["Zamów stolik i kup lampę online", "e-commerce+payments"],
    ["Zamów stolik albo kup regał online", "e-commerce+payments"],
    ["Zamów stolik lub zamów komodę online", "e-commerce+payments"],
    ["Zamów stolik lub zamów fotel online", "e-commerce+payments"],
    ["Zamów stolik albo zamów biurko online", "e-commerce+payments"],
    ["Zamów stolik lub kup sofę przez internet", "e-commerce+payments"],
    ["Zamów stolik i kup wazon online", "e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Zamów stolik lub zamów jedzenie online", "e-commerce+payments+booking"],
    ["Zamów stolik albo zamów pizzę online", "e-commerce+payments+booking"],
    ["Zamów stolik lub zamów tort online", "e-commerce+payments+booking"],
    ["Zamów stolik lub sofę online", "e-commerce+payments"],
    ["Zamów stolik online", "booking"],
    ["Zamów stolik na tarasie online", "booking"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#3): taxi-driver training and licences are courses, not rides", () => {
  it.each<[string, string]>([
    ["Kurs na taksówkarza - zamów kurs online", "e-commerce+payments"],
    ["Kurs dla taksówkarzy - zamów kurs online", "e-commerce+payments"],
    ["Zamów kurs online dla taksówkarzy", "e-commerce+payments"],
    ["Zamów kurs na taksówkarza online", "e-commerce+payments"],
    ["Kurs na taksówkarza - kup kurs online", "e-commerce+payments"],
    ["Szkoła taksówkarzy - kup kurs online", "e-commerce+payments"],
    ["Szkolenie dla kierowców taxi - zamów kurs online", "e-commerce+payments"],
    ["Licencja taxi - zamów kurs online", "e-commerce+payments"],
    ["Kurs przewozu osób Uber - zamów kurs online", "e-commerce+payments"],
    ["Order taxi driver training online", "e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Kurs na kierowcę Ubera - zamów kurs online", "e-commerce+payments"],
    ["Zamów kurs taxi online", "custom"],
    ["Taxi - zamów kurs online", "custom"],
    // A driver's own site orders a ride.
    ["Kierowca taxi - zamów kurs online", "custom"],
    ["Zamów taksówkę online", "custom"],
    ["Zamów kurs na lotnisko", "custom"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#4): blood cancer and blood-bike charities take money donations", () => {
  it.each<[string, string]>([
    ["Blood cancer charity - donate", "payments"],
    ["Blood cancer charity - donations", "payments"],
    ["Blood cancer charity - donate now", "payments"],
    ["Donate to our blood cancer charity", "payments"],
    ["Blood cancer research - donate", "payments"],
    ["Blood bikes - donate", "payments"],
    ["Blood bike charity - donate", "payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Fundacja walki z rakiem krwi - darowizny", "payments"],
    ["Hemophilia society - donate", "payments"],
    ["Donate blood", "custom"],
    ["Blood donation appointments", "booking"],
    ["Zbiórka krwi w szkole", "custom"],
    ["Blood cancer charity - donate blood", "custom"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#5): items, drop-offs and time given to a food bank are not a payment", () => {
  it.each<[string, string]>([
    ["Food bank - donate items", "custom"],
    ["Food bank - donate essentials", "custom"],
    ["Food bank - drop off donations", "custom"],
    ["Donate your time to the food bank", "custom"],
    ["Food bank volunteers - donate your time", "custom"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Food bank - donate food or money", "payments"],
    ["Food bank - donate by card", "payments"],
    ["Donate to the food bank", "payments"],
    ["Food bank - donate online", "payments"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#6): an ordered quote keeps its quote form next to an online payment or purchase", () => {
  it.each<[string, string]>([
    ["Zamów wycenę lub zapłać online", "contact-form+payments"],
    ["Zamów wycenę i zapłać online", "contact-form+payments"],
    ["Order a quote and pay online", "contact-form+payments"],
    ["Kup online lub zamów wycenę", "contact-form+e-commerce+payments"],
    ["Zamów wycenę, kup części online", "contact-form+e-commerce+payments"],
    ["Kup części online. Zamów wycenę montażu", "contact-form+e-commerce+payments"],
    ["Buy parts online. Order a quote", "contact-form+e-commerce+payments"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Request a quote and pay a deposit online", "contact-form+payments"],
    ["Zamów wycenę online", "contact-form"],
    [
      "Zamów wycenę lub zamów produkt online",
      "contact-form+e-commerce+payments",
    ],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#7): 'reserve' next to click-and-collect wording reserves products, not a booking", () => {
  it.each<[string, string]>([
    ["Reserve your order online and collect", "e-commerce+payments"],
    ["Reserve online, collect in store", "custom"],
    ["Reserve online, pick up in store", "custom"],
    ["Reserve online, pick up at the pharmacy", "custom"],
    ["Reserve online, pay in store", "custom"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Reserve products online, collect in store", "e-commerce+payments"],
    [
      "Reserve a table or order for collection online",
      "e-commerce+payments+booking",
    ],
    ["Reserve a table online", "booking"],
    ["Call us to reserve a table", "custom"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#8): English 'Order a table for the garden' names where furniture goes", () => {
  it.each<[string, string]>([
    ["Order a table for the garden", "custom"],
    ["Order a table for the garden online", "custom"],
    ["Order a table for the patio", "custom"],
    ["Order a table for outside", "custom"],
    ["Order a table for the terrace online", "custom"],
    ["Zamów stolik dziś, dostawa jutro", "custom"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Order a table in the garden for 4", "booking"],
    ["Order a table on the terrace", "booking"],
    ["Order a table in our garden", "booking"],
    ["Order a table by the window", "booking"],
    ["Order a table for two", "booking"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("review round 5, iteration 3 (i3#9): question and form wording before a bare booking verb keeps HEAD's outcome", () => {
  it.each<[string, string]>([
    ["Who can book", "custom"],
    ["Use the form to book", "contact-form"],
    ["Use the form to reserve", "contact-form"],
    ["Fill in the form to book", "contact-form"],
    ["Want to book? Fill in the form", "contact-form"],
    ["Want to book? Use our online form", "contact-form"],
  ])("%s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });

  it.each<[string, string]>([
    ["Groups can book", "booking"],
    ["Guests can book online", "booking"],
    ["Fill in the form to book a table", "booking"],
    ["Where to book", "custom"],
  ])("must not regress: %s -> %s", (source, expected) => {
    expect(outcome(source)).toBe(expected);
  });
});

describe("GF-0031 a shop word heads the feature only as a whole word", () => {
  it("GF-0031 'Storefront' and 'Shopping guide' are not a shop head", () => {
    expect(kindOf(classify("Storefront photos of the shop"))).toBe("custom");
    expect(kindOf(classify("Shopping guide to the best store in town"))).toBe("custom");
    expect(kindOf(classify("Shopping guide: the best shops"))).toBe("custom");
  });

  it("GF-0031 must not regress: whole shop words and their plurals and Polish inflections still head the feature", () => {
    for (const source of [
      "Shop",
      "Shops",
      "Stores",
      "Our shop",
      "Sklep",
      "Sklepu",
      "Sklepy partnerskie",
      "Sklepie internetowy",
      "Sklep bez rejestracji",
      "Shopify store",
      "Online storefront for our shop",
    ]) {
      expect(kindOf(classify(source)), source).toEqual(["e-commerce", "payments"]);
    }
    // "Shoppable" sells its items: it still heads the feature.
    expect(kindOf(classify("Shoppable Instagram gallery linking to our shop"))).toEqual([
      "e-commerce",
      "payments",
      "gallery",
    ]);
  });
});

describe("GF-0036 a book noun does not cancel the booking of a place or appointment", () => {
  it("GF-0036 'Book a table and bring a copy of your ID' keeps the table booking", () => {
    for (const source of [
      "Book a table and bring a copy of your ID",
      "Book a table, bring a copy of your ID",
      "Book a table. Bring a copy of your ID",
      "Reserve a room and read our author interview",
    ]) {
      expect(kindOf(classify(source)), source).toEqual(["booking"]);
    }
  });

  it("GF-0036 must not regress: a book noun without a booked place or appointment is still not booking", () => {
    for (const source of [
      "Book your copy today",
      "Reserve your copy",
      "Order the novel and book your signed copy",
      "Signed copies available, book now",
      "Signed copies available and book now",
      "Reserve a signed or unsigned copy",
      "Book your signed or digital copy",
      "Reserve your print or ebook edition",
      "Book a first or second edition copy",
      "Order the paperback and reserve now",
      "Read the first chapter and book now",
      "Reserve now and receive a signed copy",
    ]) {
      expect(kindOf(classify(source)), source).toBe("custom");
    }
    expect(kindOf(classify("Pre-order the novel and reserve today"))).toEqual([
      "e-commerce",
      "payments",
    ]);
  });
});

describe("GF-0038 a booking imperative ending in an article or pronoun takes no plural tail", () => {
  it("GF-0038 'Book as a gift card' and 'Book yours today' are not booking", () => {
    expect(classify("Book as a gift card").capabilities).not.toContain("booking");
    expect(classify("Book yours today").capabilities).not.toContain("booking");
    expect(classify("Reserve yours now").capabilities).not.toContain("booking");
  });

  it("GF-0038 must not regress: 'Book a table', 'Book your table' and 'Sell yours' keep their outcome", () => {
    expect(kindOf(classify("Book a table"))).toEqual(["booking"]);
    expect(kindOf(classify("Book an appointment"))).toEqual(["booking"]);
    expect(kindOf(classify("Book your table"))).toEqual(["booking"]);
    expect(kindOf(classify("Reserve your table"))).toEqual(["booking"]);
    expect(kindOf(classify("Sell your car online"))).toBe("custom");
    expect(kindOf(classify("Sell yours online"))).toBe("custom");
    // A single-word term keeps its plural tail: "our" still covers "ours" (free material).
    expect(kindOf(classify("Free brochure - order ours online"))).toBe("custom");
    expect(kindOf(classify("Free brochures - order ours online today"))).toBe("custom");
  });
});

describe("Part I 002 (P10) a negated bespoke feature is excluded, not custom", () => {
  it.each<[string, Kind | Capability[]]>([
    ["No AI configurator", "excluded"],
    ["Bez kalkulatora", "excluded"],
    ["Without a dashboard", "excluded"],
    ["Nie potrzebujemy konfiguratora", "excluded"],
    ["Brak konfiguratora 3D", "excluded"],
    ["No need for an AI configurator", "excluded"],
    // A Polish transaction verb as the first negated word is what the negation names.
    ["Nie zapłać kaucji", "excluded"],
    // A negated fee with nothing after it is a negation too.
    ["No hidden fees", "excluded"],
    // Every clause negated: the bespoke one and the capability one.
    ["No AI configurator, no newsletter", "excluded"],
    // "needed" at the end of the negation, or before a time or place only, names nothing wanted.
    ["No AI configurator needed", "excluded"],
    ["No AI configurator needed yet", "excluded"],
    ["No configurator needed anymore", "excluded"],
    ["No calculator required here", "excluded"],
    ["No configurator needed currently", "excluded"],
    ["No configurator needed please", "excluded"],
    ["No mobile app needed thanks", "excluded"],
    // A refusal in a sentence negates like its bare negator, whatever stands between them.
    ["We don't want an AI configurator", "excluded"],
    ["We don't want an online shop", "excluded"],
    ["We don’t want a blog", "excluded"],
    ["We do not want an online shop", "excluded"],
    ["For now our new website project currently also still really does not need an online shop", "excluded"],
    ["We don't need a blog", "excluded"],
    ["We don't want to have a company blog", "excluded"],
    ["We don't want user accounts", "excluded"],
    ["The website won't have a newsletter", "excluded"],
    ["Don't add live chat", "excluded"],
    ["We don't want a blog and we don't need an online shop", "excluded"],
    ["Nie chcę bloga", "excluded"],
    ["Nie chcemy mieć sklepu internetowego", "excluded"],
    ["Nie chcemy mieć bloga firmowego", "excluded"],
    // A time, a filler or a polite word leaves the refusal whole.
    ["We don't want a blog for now", "excluded"],
    ["We don't want a blog at this stage", "excluded"],
    ["At this stage we don't want a newsletter", "excluded"],
    ["We really don't want a newsletter", "excluded"],
    ["Please don't add live chat", "excluded"],
    ["No claims form", "excluded"],
    ["No configurator needed before launch", "excluded"],
    ["No configurator needed today", "excluded"],
    ["No configurator required any longer", "excluded"],
    ["No configurator needed this year", "excluded"],
    ["No configurator needed after the launch", "excluded"],
    ["No configurator needed during the pilot", "excluded"],
    ["No configurator needed until spring 2027", "excluded"],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each<[string, Kind | Capability[]]>([
    // Must not regress: the negation covers only the login, the calculator stays custom.
    ["Price calculator, no login required", "custom"],
    ["Kalkulator bez rejestracji", "custom"],
    // A clause that is not negated keeps the feature custom.
    ["Bez kalkulatora, kalkulator wyceny", "custom"],
    ["No paper forms - online product configurator", "custom"],
    ["No more paper - online configurator", "custom"],
    // The negation ends at a complement preposition: what follows is wanted.
    ["No queues with the online configurator", "custom"],
    ["Without a custom 3D product configurator for bikes", "custom"],
    // Each of these is decided by one scope rule alone: a break word without punctuation, a
    // purpose marker, and a scope longer than NEGATION_SCOPE words with no complement.
    ["No calculator but an AI configurator", "custom"],
    ["No paperwork to configure bikes", "custom"],
    ["No custom 3D product configurator bike builder", "custom"],
    // A hyphenated "no-" compound and a marketing qualifier qualify the wanted feature.
    ["No-reply email notifications", "custom"],
    ["No-obligation quote calculator", "custom"],
    ["No-frills AI configurator", "custom"],
    ["No fuss quote calculator", "custom"],
    ["No obligation quote calculator", "custom"],
    ["No commitment price calculator", "custom"],
    ["No stress mortgage calculator", "custom"],
    ["No risk savings calculator", "custom"],
    ["Bez ryzyka kalkulator zwrotów", "custom"],
    ["Bez zobowiązań kalkulator ceny", "custom"],
    // "required" closes the negated phrase: what follows it is wanted.
    ["No tools required kitchen configurator", "custom"],
    // So does a preposition of time that names the feature itself, not a time.
    ["No email required after the quiz", "custom"],
    ["No paperwork required during the configurator", "custom"],
    ["No paperwork needed before the quiz", "custom"],
    ["No tools required by the configurator", "custom"],
    ["No email required after launch quiz", "custom"],
    // A negated fee followed by more wording negates the fee only (as "No booking fees" keeps booking).
    ["No hidden fees price calculator", "custom"],
    ["Bez prowizji kalkulator wyceny", "custom"],
    // "No-show" and "No-code" are compound nouns, not negations.
    ["No-show deposits", ["payments"]],
    ["No-code page builder", "custom"],
    // Not a refusal of the capability: it is what the client wants to keep or make easier.
    ["We don't want to lose bookings", ["booking"]],
    ["Online booking so that patients don't miss an appointment", ["booking"]],
    ["We do not want customers missing bookings", ["booking"]],
    ["You don't need an account to book online", ["booking"]],
    ["Nie chcemy już tracić rezerwacji", ["booking"]],
    ["Rezerwacje online, nie potrzebujemy ich", "excluded"],
    ["No-code booking widget", ["booking"]],
    // A refusal of one kind of a capability: the adjective before it is what is refused.
    ["We don't need a big shop, about 20 products", ["e-commerce", "payments"]],
    ["We don't need a custom booking system, Calendly is fine", ["booking"]],
    ["We don't want a separate booking system but one integrated with our site", ["booking"]],
    ["We do not want a complicated CMS, our staff must be able to edit pages themselves", ["cms"]],
    ["We don't need a fancy booking tool, just a calendar", ["booking"]],
    ["We don't want a generic blog but a knowledge base", ["blog"]],
    // The same with the limit after it.
    ["We don't need a payment gateway other than Stripe", ["payments"]],
    ["We don't need a live chat 24/7, only in office hours", ["live-chat"]],
    ["We don't want a contact form with ten fields", ["contact-form"]],
    ["We don't want a gallery that loads slowly on phones", ["gallery"]],
    // One audience does not need it, another one does.
    ["Tenants don't need an account, landlords do", ["user-accounts"]],
    // "No claims" and "no fault" are terms, not negations.
    ["No claims bonus calculator", "custom"],
    ["No fault accident claim checker", "custom"],
    // Manual work the client does not want asks for its automation.
    ["Nie chcemy ręcznie aktualizować stanów magazynowych", "custom"],
    ["Nie chcemy ręcznie wystawiać faktur", "custom"],
    ["Nie chcemy mieć ręcznego wystawiania faktur", "custom"],
    ["We don't want manual invoicing", "custom"],
    // A negated standard page stays a standard page (only custom features are affected).
    ["Without an FAQ page", "page"],
  ])("%s keeps %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it("a negated bespoke feature adds no custom-features gap and no custom workflow, and the report shows it excluded", () => {
    const plan = buildPlan(
      brief(["Galeria", "No AI configurator", "Bez kalkulatora", "Without a dashboard"]),
    );
    expect(plan.profile.capabilities).toEqual(["gallery"]);
    expect(gapIds(plan)).not.toContain("custom-features");
    expect(
      workflowIds(plan).some((id) => id.startsWith("custom-feature-")),
    ).toBe(false);
    const markdown = renderPlanMarkdown(plan);
    for (const source of ["No AI configurator", "Bez kalkulatora", "Without a dashboard"]) {
      expect(markdown).toMatch(
        new RegExp(`\\| ${source} \\|[^\\n]*excluded \\(negated in the brief\\)`),
      );
    }
  });

  it("a refusal of one kind of a capability keeps its plan", () => {
    const shop = buildPlan(brief(["We don't need a big shop, about 20 products", "About us", "Contact form"]));
    expect(shop.profile.type).toBe("e-commerce");
    expect(workflowIds(shop)).toContain("commerce-integration");
    // Stripe is named, so the payment provider is not asked for.
    const donations = buildPlan(brief(["We don't need a payment gateway other than Stripe", "Donations"]));
    expect(gapIds(donations)).not.toContain("payment-provider");
    expect(donations.readiness).toBe("ready-with-assumptions");
  });

  it("a bespoke feature next to the negation still gets its custom gap and workflow", () => {
    const plan = buildPlan(brief(["Galeria", "Price calculator, no login required"]));
    expect(gapIds(plan)).toContain("custom-features");
    expect(
      workflowIds(plan).some((id) => id.startsWith("custom-feature-")),
    ).toBe(true);
  });
});

describe("Part I 002 (P10) a refusal is read only when it is plain", () => {
  // The expected values are those of the rules without the reading of refusals in sentences.
  it.each<[string, Kind | Capability[]]>([
    // How the wanted capability should behave.
    ["We don't want the booking system to double-book rooms", ["booking"]],
    ["We don't want the online shop to be slow on mobile", ["e-commerce", "payments"]],
    ["We don't want our newsletter to end up in spam", ["newsletter"]],
    ["We don't want the contact form to be spammed", ["contact-form"]],
    ["We don't want the search to be slow", ["search"]],
    ["We don't want the blog to look abandoned", ["blog"]],
    ["We don't want the user accounts to be visible to others", ["user-accounts"]],
    ["We do not want to lose the gallery", ["gallery"]],
    ["We don't want a newsletter that needs daily work", ["newsletter"]],
    // One audience or one kind of it, or what is wanted instead.
    ["We don't want accounts for patients, only for doctors", ["user-accounts"]],
    ["We don't need user accounts for shoppers, only for our staff", ["user-accounts"]],
    ["Nie chcemy kont dla klientów, tylko dla pracowników", "custom"],
    ["Bez kont dla klientów, tylko dla pracowników", "custom"],
    ["Bez tłumaczeń maszynowych", "custom"],
    // As "Brak sklepu, tylko katalog produktów": the shop is refused, and a catalogue is wanted in its place (Stage II Part III, ADR-0009).
    ["We don't want an online shop, just a catalogue", "page"],
    ["We don't want a complicated price calculator", "custom"],
    ["No external forum", "custom"],
    ["No calculator that rounds up", "custom"],
    // Rules for the site and the work.
    ["Nie zmieniać adresów URL", "custom"],
    ["Nie pokazuj cen niezalogowanym", "custom"],
    ["Nie wysyłaj przypomnień w nocy", "custom"],
    ["Nie usuwać starych ogłoszeń", "custom"],
    ["Nie pokazujemy cen klientom detalicznym", "custom"],
    ["Do not change URLs", "custom"],
    ["Bez zmiany adresów URL", "custom"],
    ["Bez utraty pozycji w Google", "custom"],
    ["Without changing the URLs", "custom"],
    ["No downtime during the migration", "custom"],
    // Someone does need the account the text waives for others.
    ["Guests don't need an account to book, members do", ["booking", "user-accounts"]],
    ["Patients don't need an account to book, only to see their results", ["booking", "user-accounts"]],
    ["Guests don't need an account to book unless they are new", ["user-accounts"]],
    // An exception after the refusal, not one more thing refused.
    ["We don't want user accounts, not counting staff", ["user-accounts"]],
    ["We don't want user accounts, no one except our staff logs in", ["user-accounts"]],
    ["We don't need online booking, not for small groups anyway", ["booking"]],
    ["Nie chcemy kont klientów, nie licząc hurtowni", "custom"],
    // What the accounts are for, or a part of another function.
    ["We don't want booking payments", ["payments", "booking"]],
    ["We don't want a blog search", ["blog", "search"]],
    // A quality of the site or the work, and "no cost", which is a price.
    ["No downtime", "custom"],
    ["Bez przestojów", "custom"],
    ["No errors", "custom"],
    ["Without JavaScript", "custom"],
    ["No cost mortgage calculator", "custom"],
    ["Bez kosztów kalkulator wyceny", "custom"],
    // A wanted thing next to the refusal, also a staff login or a second language.
    ["Loyalty cards, we don't want an app", "custom"],
    ["Repair status check - we don't need a mobile app", "custom"],
    ["Photo proofing for clients. We don't need an app", "custom"],
    ["Panel dla pracowników, bez kont klientów", "custom"],
    ["Status naprawy, nie chcemy kont klientów", "custom"],
    ["Chcemy sklep i nie chcemy kont klientów", "custom"],
    ["Potrzebujemy sklepu, bez kont klientów", "custom"],
    ["Nie chcemy kont klientów i chcemy sklep", "custom"],
    ["Bez kont klientów i sklep internetowy", ["e-commerce", "payments"]],
    ["Panel for our team, we don't want customer accounts", ["user-accounts"]],
    ["Staff area - we don't want accounts", ["user-accounts"]],
    ["Blog, staff panel, we don't want customer accounts", ["blog", "user-accounts"]],
    ["Website in English and German, we don't need translations", ["multilingual"]],
    ["Strona po polsku i angielsku, bez tłumaczeń", "custom"],
    // The client may deliver the translations.
    ["We don't need translations", ["multilingual"]],
    // More than ten clauses.
    ["We don't want accounts. ".repeat(11), ["user-accounts"]],
  ])("%s -> %j", (source, expected) => {
    expect(kindOf(classify(source))).toEqual(expected);
  });

  it.each(["We don't need accounts to book", "You don't need an account to book online", "Guests don't need an account to book a table"])(
    "%s waives the account and keeps the booking",
    (source) => {
      expect(kindOf(classify(source))).toEqual(["booking"]);
    },
  );

  it("keeps the workflow and the gap of a wanted feature next to a refusal", () => {
    const plan = buildPlan(brief(["Menu", "Loyalty cards, we don't want an app", "Contact form"]));
    expect(gapIds(plan)).toContain("custom-features");
    expect(workflowIds(plan).some((id) => id.startsWith("custom-feature-loyalty-cards"))).toBe(true);
  });

  it("reads 200 long refusals in about the time of 200 long features", { timeout: 120_000 }, () => {
    const time = (lead: string): number => {
      const features = Array.from({ length: 200 }, (_, index) => `${lead} ${"a blog and ".repeat(178)}a newsletter ${index}`);
      const start = performance.now();
      normalizeFeatures(features);
      return performance.now() - start;
    };
    time("We want");
    // It was more than 20 times as long when every word was looked up from the start of the text.
    expect(time("We don't want")).toBeLessThan(8 * time("We want") + 1000);
  });

  it.each([
    "We don't want a blog",
    "We don't want a blog and a newsletter",
    "Please don't add live chat",
    "We don't need a price calculator for now",
    "Nie chcemy konfiguratora",
    "Nie potrzebujemy kont klientów",
    "Bez kont klientów",
    "Bez tłumaczeń",
    "Nie potrzebujemy tłumaczeń",
    "Without a forum",
  ])("%s is excluded", (source) => {
    expect(kindOf(classify(source))).toBe("excluded");
  });
});

describe("Part I 044 (P10) feature deduplication ignores punctuation", () => {
  const sources = (features: string[]): string[] =>
    normalizeFeatures(features).map((feature) => feature.source);

  it("'Online shop', 'Online shop.' and 'online-shop!' are one feature, keeping the first", () => {
    expect(sources(["Online shop", "Online shop.", "online-shop!"])).toEqual(["Online shop"]);
    expect(sources(["online-shop!", "Online shop"])).toEqual(["online-shop!"]);
    expect(sources(["Kalkulator wyceny", "Kalkulator  wyceny…", "kalkulator: wyceny"])).toEqual([
      "Kalkulator wyceny",
    ]);
  });

  it("'Blog' and 'Blog 2' stay two; letters and digits in any script still count", () => {
    expect(sources(["Blog", "Blog 2"])).toEqual(["Blog", "Blog 2"]);
    expect(sources(["Galeria 3D", "Galeria 3"])).toEqual(["Galeria 3D", "Galeria 3"]);
    expect(sources(["Каталог", "Каталог товаров"])).toEqual(["Каталог", "Каталог товаров"]);
  });

  it("a '+' or '#' that ends a word is part of the name", () => {
    expect(sources(["Course: C++", "Course: C#", "Course: C", "Course - C."])).toEqual(["Course: C++", "Course: C#", "Course: C"]);
    expect(sources(["Sala A", "Sala A+", "+ Sala A", "# Sala A"])).toEqual(["Sala A", "Sala A+"]);
  });

  it("a currency sign, '<' or '>' keeps two features apart", () => {
    for (const pair of [
      ["Price calculator in €", "Price calculator in $"],
      ["Price list (€)", "Price list (£)"],
      ["Discount calculator < 100 items", "Discount calculator > 100 items"],
    ]) {
      expect(sources(pair)).toEqual(pair);
    }
  });

  it("duplicates differing only in punctuation give one custom workflow", () => {
    const plan = buildPlan(
      brief(["Price calculator", "Price calculator.", "price-calculator!"]),
    );
    expect(
      workflowIds(plan).filter((id) => id.startsWith("custom-feature-")),
    ).toHaveLength(1);
  });
});

describe("NX-AUD-100: the names of the home page are standard pages", () => {
  it.each([
    "Home",
    "HOME.",
    "Start page",
    "Main page",
    "Landing page",
    "Strona startowa",
    "Home page",
    "Homepage",
    "Strona główna",
  ])("%s is a standard page", (source) => {
    expect(kindOf(classify(source))).toBe("page");
  });

  it.each([
    "Home delivery calculator",
    "Smart home configurator",
    "Landing page builder",
    "Home visits planner",
    "Home energy audit",
    "Find your new home",
    "Main page animation in WebGL",
    "Landing page A/B tests",
    "Kreator strony startowej",
    "Strona startowa z animacją 3D",
  ])("%s stays custom", (source) => {
    expect(kindOf(classify(source))).toBe("custom");
  });

  it("'Landing page without registration' still describes the whole site", () => {
    expect(kindOf(classify("Landing page without registration"))).toBe("excluded");
  });

  it("no bespoke workflow and no question about them", () => {
    const plan = buildPlan(brief(["Home", "Start page", "Landing page"]));
    expect(workflowIds(plan).filter((id) => id.startsWith("custom-feature-"))).toEqual([]);
    expect(gapIds(plan)).not.toContain("custom-features");
  });
});

describe("NX-AUD-089: plain statements of the site language", () => {
  const POLISH: Partial<ProjectBrief> = { project: { name: "Test", purpose: "Strona dla firmy budowlanej" } };
  const planOf = (features: string[], overrides: Partial<ProjectBrief> = POLISH): ProjectPlan =>
    buildPlan(brief(features, overrides));
  const customIds = (plan: ProjectPlan): string[] =>
    workflowIds(plan).filter((id) => id.startsWith("custom-feature-"));

  it.each<[string, string]>([
    ["Strona tylko w języku angielskim", "en"],
    ["Strona internetowa wyłącznie po angielsku", "en"],
    ["Strona ma być tylko w języku niemieckim", "de"],
    ["Tylko wersja angielska", "en"],
    ["Treści wyłącznie w wersji angielskiej", "en"],
    ["Tylko po ukraińsku", "uk"],
    ["Strona tylko w wersji czeskiej", "cs"],
    ["Prosta strona, tylko język angielski", "en"],
    ["Tylko w języku polskim", "pl"],
    ["English only", "en"],
    ["Site in English only", "en"],
    ["English-only website", "en"],
    ["Only in German", "de"],
    ["The website will be available only in French", "fr"],
    ["Simple website, English only", "en"],
    ["English version only", "en"],
  ])("%s: the only locale is %s", (feature, locale) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual([locale]);
    expect(plan.profile.capabilities).not.toContain("multilingual");
    expect(customIds(plan)).toEqual([]);
  });

  it.each<[string, string[]]>([
    ["Wersja ukraińska", ["pl", "uk"]],
    ["Wersja francuska", ["pl", "fr"]],
    ["Wersja hiszpańska strony", ["pl", "es"]],
    ["Strona w wersji włoskiej", ["pl", "it"]],
    ["Italian version", ["pl", "it"]],
    ["Wersja angielska", ["pl", "en"]],
    ["Wersja niemiecka strony", ["pl", "de"]],
    ["Ukrainian version", ["pl", "uk"]],
    ["Wersja polska i angielska", ["pl", "en"]],
    ["Wersja polska, ukraińska i angielska", ["pl", "uk", "en"]],
    ["Wersja polsko-niemiecka", ["pl", "de"]],
    ["Strona w języku angielskim", ["pl", "en"]],
  ])("%s: the locales are %j", (feature, locales) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual(locales);
    expect(plan.profile.capabilities).toContain("multilingual");
    expect(customIds(plan)).toEqual([]);
  });

  it.each(["Wersja polska", "Polska wersja strony", "Strona w języku polskim", "Strona po polsku"])(
    "%s names a Polish brief's own language, not a second one",
    (feature) => {
      const plan = planOf([feature]);
      expect(plan.profile.locales).toEqual(["pl"]);
      expect(plan.profile.capabilities).not.toContain("multilingual");
      expect(customIds(plan)).toEqual([]);
      expect(planOf([feature, "Wersja angielska"]).profile.locales).toEqual(["pl", "en"]);
      expect(planOf([feature], { project: { name: "Test", purpose: "Company website", locales: ["en"] } }).profile.locales).toEqual([
        "en",
        "pl",
      ]);
    },
  );

  it.each<[string, Kind | Capability[]]>([
    ["Kursy języka angielskiego", "custom"],
    ["Kursy tylko w języku angielskim", "custom"],
    ["Konsultacje tylko po angielsku", "custom"],
    ["Zwiedzanie z przewodnikiem tylko po angielsku", "custom"],
    ["Nie tylko po angielsku", "custom"],
    ["Tylko Polska", "custom"],
    ["Wysyłka tylko Polska", "custom"],
    ["Nowa wersja kalkulatora", "custom"],
    ["Workshops in English only", "custom"],
    ["Guided tours only in German", "custom"],
    ["Not only in English", "custom"],
    ["English courses", "custom"],
    ["English breakfast only on Sundays", "custom"],
    ["Cennik w wersji polskiej", "page"],
    ["Blog only in English", ["blog"]],
    ["Contact form in English only", ["contact-form"]],
  ])("%s says nothing about the site's language", (feature, kind) => {
    expect(kindOf(classify(feature))).toEqual(kind);
    expect(planOf([feature]).profile.locales).toEqual(["pl"]);
  });

  it("explicit locales win, and two different statements decide nothing", () => {
    expect(planOf(["English only"], { project: { name: "Test", purpose: "Strona", locales: ["de"] } }).profile.locales).toEqual(["de"]);
    expect(planOf(["English only", "Tylko po polsku"]).profile.locales).toEqual(["pl"]);
  });

  it("a refused version rules out that version only; a refusal of translations stands", () => {
    expect(kindOf(classify("Bez wersji ukraińskiej"))).toBe("excluded");
    expect(planOf(["Bez wersji ukraińskiej", "Wersja angielska"]).profile.locales).toEqual(["pl", "en"]);
    expect(gapIds(planOf(["Bez wersji ukraińskiej", "Wersja angielska"]))).toEqual(gapIds(planOf(["Bez wersji niemieckiej", "Wersja angielska"])));
    expect(caps("Bez wersji polskiej i ukraińskiej")).toEqual([]);
    expect(kindOf(classify("Tylko po polsku, bez tłumaczeń"))).toBe("page");
    expect(kindOf(classify("English only, no translations"))).toBe("excluded");
    expect(planOf(["English only, no translations"]).profile.locales).toEqual(["en"]);
  });

  it.each<[string, string]>([
    ["Strona tylko po angielsku, bez wersji polskiej", "en"],
    ["Tylko po angielsku (bez polskiej wersji)", "en"],
    ["Na razie tylko po ukraińsku", "uk"],
    ["Na start tylko w języku polskim", "pl"],
    ["English only for now", "en"],
    ["Site in English only at launch", "en"],
  ])("review: %s has the only locale %s", (feature, locale) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual([locale]);
    expect(plan.profile.capabilities).not.toContain("multilingual");
    expect(customIds(plan)).toEqual([]);
  });

  it.each<[string, string[]]>([
    ["Ukraińska wersja strony", ["pl", "uk"]],
    ["Ukraińska wersja", ["pl", "uk"]],
    ["Angielska wersja strony", ["pl", "en"]],
    ["Strona w niemieckiej wersji", ["pl", "de"]],
    ["Polska i angielska wersja strony", ["pl", "en"]],
    ["Strona po polsku i angielsku", ["pl", "en"]],
    ["Strona internetowa po polsku, angielsku i niemiecku", ["pl", "en", "de"]],
    ["Po polsku i po ukraińsku", ["pl", "uk"]],
    ["Website in English and Polish", ["pl", "en"]],
    ["The site is available in English, German and Polish", ["pl", "en", "de"]],
  ])("review: %s has the locales %j", (feature, locales) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual(locales);
    expect(plan.profile.capabilities).toContain("multilingual");
    expect(customIds(plan)).toEqual([]);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Obsługa klienta po polsku i angielsku", "custom"],
    ["Zwiedzanie po polsku i po angielsku", "custom"],
    ["Guided tours in English and German", "custom"],
    ["Support in English and Polish", "custom"],
    ["Rozmowy po angielsku i niemiecku", "custom"],
    ["Nowa wersja kalkulatora na start", "custom"],
    ["Instrukcje montażu do pobrania w wersji polskiej i niemieckiej", ["file-downloads"]],
    ["Bez wersji polskiej", "excluded"],
    ["Bez angielskiej wersji strony", "excluded"],
    ["Bez angielskiej wersji", "excluded"],
    ["Szwedzka wersja domku letniskowego", "custom"],
    ["Klasyczna i włoska wersja menu", "page"],
  ])("review: %s adds no language to the site", (feature, kind) => {
    expect(kindOf(classify(feature))).toEqual(kind);
    expect(planOf([feature]).profile.locales).toEqual(["pl"]);
  });

  it.each<[string, string[]]>([
    ["Strona po angielsku", ["pl", "en"]],
    ["Strona internetowa po niemiecku", ["pl", "de"]],
    ["Po angielsku", ["pl", "en"]],
    ["Website in English", ["pl", "en"]],
    ["Our website is available in English", ["pl", "en"]],
    ["Website in German", ["pl", "de"]],
  ])("%s is read like \"Strona w języku ...\": the locales are %j", (feature, locales) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual(locales);
    expect(plan.profile.capabilities).toEqual(["multilingual"]);
    expect(customIds(plan)).toEqual([]);
    const conflict = planOf([feature, "Bez tłumaczeń"]).gaps.find((gap) => gap.id === "capability-conflict");
    expect(conflict?.question).toContain(`multilingual (required by "${feature}"; ruled out by "Bez tłumaczeń")`);
  });

  it("a statement of the language the brief is written in adds none", () => {
    const english: Partial<ProjectBrief> = { project: { name: "Test", purpose: "Company website" } };
    for (const [feature, overrides, locale] of [
      ["Website in English", english, "en"],
      ["Online shop in English", english, "en"],
      ["Website in Polish", POLISH, "pl"],
      ["Sklep internetowy po polsku", POLISH, "pl"],
    ] as const) {
      const plan = planOf([feature], overrides);
      expect(plan.profile.locales).toEqual([locale]);
      expect(plan.profile.capabilities).not.toContain("multilingual");
      expect(customIds(plan)).toEqual([]);
    }
    expect(planOf(["Website in Polish"], english).profile).toMatchObject({ locales: ["en", "pl"], capabilities: ["multilingual"] });
  });

  it.each<[string, string]>([
    ["Sklep internetowy, English only", "en"],
    ["Online shop, only in English", "en"],
    ["Online shop in English only", "en"],
    ["Sklep internetowy tylko po angielsku", "en"],
    ["Sklep internetowy (tylko po angielsku)", "en"],
    ["Internetowy sklep, tylko po angielsku", "en"],
    ["Nasz sklep online, tylko po niemiecku", "de"],
    ["E-shop, English only", "en"],
  ])("%s keeps the shop and has the only locale %s", (feature, locale) => {
    const plan = planOf([feature]);
    expect(kindOf(classify(feature))).toEqual(kindOf(classify("Sklep internetowy")));
    expect(plan.profile.locales).toEqual([locale]);
    expect(plan.profile.capabilities).toEqual(["e-commerce", "payments"]);
    expect(customIds(plan)).toEqual([]);
  });

  it.each<[string, string[]]>([
    ["Sklep internetowy po angielsku", ["pl", "en"]],
    ["Online shop in English", ["pl", "en"]],
    ["Online shop in English and German", ["pl", "en", "de"]],
  ])("%s: a shop with the locales %j", (feature, locales) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual(locales);
    expect(plan.profile.capabilities).toEqual(["e-commerce", "payments", "multilingual"]);
  });

  it.each<[string, Kind | Capability[]]>([
    ["Kursy po angielsku", "custom"],
    ["Obsługa klienta po angielsku", "custom"],
    ["Workshops in English", "custom"],
    ["Workshops, English only", "custom"],
    ["Support in English", "custom"],
    ["Strona nie po angielsku", "custom"],
    ["Contact form in English", ["contact-form"]],
    ["Contact form, English only", ["contact-form"]],
    ["Blog po angielsku", ["blog"]],
    ["Online shop, no English version", ["e-commerce", "payments"]],
    ["Online shop, workshops in English only", ["e-commerce", "payments"]],
    ["Online shop with books in English only", ["e-commerce", "payments"]],
    ["Sklep internetowy z książkami tylko po angielsku", ["e-commerce", "payments"]],
  ])("%s names the language of something else than the site", (feature, kind) => {
    expect(kindOf(classify(feature))).toEqual(kind);
    expect(planOf([feature]).profile.locales).toEqual(["pl"]);
  });

  it.each<[string, string[]]>([
    ["Strona także po niemiecku", ["pl", "de"]],
    ["Strona dostępna też po ukraińsku", ["pl", "uk"]],
    ["Strona również w języku niemieckim", ["pl", "de"]],
    ["Strona także w języku niemieckim i angielskim", ["pl", "de", "en"]],
    ["Strona po polsku, a także po angielsku", ["pl", "en"]],
    ["Strona po polsku i też po angielsku", ["pl", "en"]],
    ["Także po angielsku", ["pl", "en"]],
    ["Wersje: polska, angielska", ["pl", "en"]],
    ["Wersje: polska, angielska i niemiecka", ["pl", "en", "de"]],
    ["Języki: polski, angielski", ["pl", "en"]],
    ["Języki strony: polski i niemiecki", ["pl", "de"]],
    ["Website also available in German", ["pl", "de"]],
    ["Languages: Polish and English", ["pl", "en"]],
    ["Język strony: polski i angielski", ["pl", "en"]],
    ["Strona musi być też po angielsku", ["pl", "en"]],
  ])("engine-2: %s adds the languages to a Polish brief: %j", (feature, locales) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual(locales);
    expect(plan.profile.capabilities).toEqual(["multilingual"]);
    expect(customIds(plan)).toEqual([]);
  });

  it.each<[string, string[]]>([
    ["Site also in German", ["en", "de"]],
    ["Website available also in German", ["en", "de"]],
    ["Website in German too", ["en", "de"]],
    ["Also in German", ["en", "de"]],
    ["Also available in German", ["en", "de"]],
    ["Website also in Polish", ["en", "pl"]],
    ["Website in Polish and also English", ["en", "pl"]],
    ["Website in English, also in German", ["en", "de"]],
    ["Website in English and in German", ["en", "de"]],
    ["Website in English as well as German", ["en", "de"]],
    ["Website in both English and Spanish", ["en", "es"]],
    ["The website should also be in German", ["en", "de"]],
    ["Languages: Polish and English", ["en", "pl"]],
    ["Languages: English, German and French", ["en", "de", "fr"]],
    ["Site languages: English, German", ["en", "de"]],
  ])("engine-2: %s adds the languages to an English brief: %j", (feature, locales) => {
    const plan = planOf([feature], { project: { name: "Test", purpose: "Company website" } });
    expect(plan.profile.locales).toEqual(locales);
    expect(plan.profile.capabilities).toEqual(["multilingual"]);
    expect(customIds(plan)).toEqual([]);
  });

  it.each(["Sklep internetowy także po angielsku", "Sklep internetowy, także po angielsku", "Online shop, also in English and Polish"])(
    "engine-2: %s keeps the shop and adds the language",
    (feature) => {
      const plan = planOf([feature]);
      expect(plan.profile.locales).toEqual(["pl", "en"]);
      expect(plan.profile.capabilities).toEqual(["e-commerce", "payments", "multilingual"]);
    },
  );

  it.each([
    "Norwegian and English",
    "Norweski i angielski",
    "Rozmowy także po angielsku",
    "Guided tours also in German",
    "Workshops in English and also in German",
    "Languages taught: English and German",
    "Języki obce: angielski, niemiecki",
    "Language courses: English, German",
    "Wersje kalkulatora: polska, angielska",
    "Wersje: podstawowa, rozszerzona",
    "Wersje: polska kuchnia, włoska kuchnia",
    "Strona także nie po angielsku",
    "Website not in German",
  ])("engine-2: %s says nothing about the site's languages", (feature) => {
    expect(kindOf(classify(feature))).toBe("custom");
    expect(planOf([feature]).profile.locales).toEqual(["pl"]);
  });

  it.each<[string, string]>([
    ["Język strony: polski", "pl"],
    ["Język: polski", "pl"],
    ["Język strony: angielski", "en"],
    ["Site language: English", "en"],
    ["Website language: German", "de"],
  ])("review: %s is the one language of the site", (feature, locale) => {
    const plan = planOf([feature]);
    expect(plan.profile.locales).toEqual([locale]);
    expect(plan.profile.capabilities).toEqual([]);
    expect(customIds(plan)).toEqual([]);
  });

  it("review: the site's language under a heading leaves room for a further version", () => {
    expect(planOf(["Język strony: polski", "Wersja angielska"]).profile.locales).toEqual(["pl", "en"]);
    const english = planOf(["Language: English"], { project: { name: "Test", purpose: "Company website" } });
    expect(english.profile.locales).toEqual(["en"]);
    expect(customIds(english)).toEqual([]);
  });

  it.each(["Język: angielski", "Language: German", "Język wykładowy: polski", "Course language: English", "Both English and German lessons"])(
    "review: %s may name what the client offers and stays custom",
    (feature) => {
      expect(kindOf(classify(feature))).toBe("custom");
      expect(planOf([feature]).profile.locales).toEqual(["pl"]);
    },
  );

  it("review: the plan does not list a language statement among the pages to build", () => {
    const plan = planOf(["Strona tylko w języku angielskim", "Cennik"]);
    const notes = plan.workflows.flatMap((workflow) => workflow.notes).join("\n");
    expect(notes).toContain('Standard pages: "Cennik" —');
    expect(notes).not.toContain("angielskim");
    expect(renderPlanMarkdown(plan)).toContain("| Strona tylko w języku angielskim | — | site language (see Locales) |");
    expect(planOf(["English only"]).workflows.find((workflow) => workflow.id === "core-development")?.mode).toBe("reuse");
  });
});

describe("a loyalty programme is bespoke work, a page about it is not", () => {
  it.each([
    "Loyalty programme",
    "Loyalty program",
    "Program lojalnościowy",
    "Our loyalty programme",
    "Customer loyalty programme",
    "Loyalty programme for regular customers",
    "Loyalty programme for our clients",
    "Loyalty programme with points and rewards",
    "Loyalty programme with notifications about new products",
    "Loyalty programme without registration",
    "Loyalty programme: collect points for reviews",
    "Loyalty and rewards programme",
    "Rewards programme",
    "Program lojalnościowy z nagrodami",
    "Program lojalnościowy - punkty i nagrody",
    "Program lojalnościowy z niespodziankami i nagrodami",
    "Nasz program lojalnościowy dla klientów z cennikiem nagród",
  ])("%s is custom", (source) => {
    expect(kindOf(classify(source))).toBe("custom");
    const plan = buildPlan(brief(["About us", source]));
    expect(workflowIds(plan).filter((id) => id.startsWith("custom-feature-"))).toHaveLength(1);
  });

  it.each<[string, Kind | Capability[]]>([
    ["About our loyalty programme", "page"],
    ["Loyalty programme rules", "page"],
    ["Loyalty programme: rules", "page"],
    ["Loyalty programme - terms and conditions", "page"],
    ["Loyalty programme and its rules", "page"],
    ["Loyalty programme page", "page"],
    ["Loyalty programme FAQ", "page"],
    ["Loyalty programme information", "page"],
    ["Benefits of our loyalty programme", "page"],
    ["How our loyalty programme works", "page"],
    ["Regulamin programu lojalnościowego", "page"],
    ["Program lojalnościowy - regulamin", "page"],
    ["Program lojalnościowy: zasady i nagrody", "page"],
    ["Conference programme", "page"],
    ["Programme", "page"],
    ["Program konferencji", "page"],
    ["Loyalty programme sign-up form", ["contact-form"]],
    ["Loyalty programme with customer accounts", ["user-accounts"]],
  ])("%s stays as it is", (source, kind) => {
    expect(kindOf(classify(source))).toEqual(kind);
  });

  it.each(["Zasady programu lojalnościowego", "O programie lojalnościowym", "O naszym programie lojalnościowym", "Informacje o programie lojalnościowym"])(
    "%s is a page",
    (source) => {
      expect(kindOf(classify(source))).toBe("page");
    },
  );

  it.each(["Pay on arrival, no hidden fees", "Cash only, no app", "Płatność na miejscu, bez aplikacji", "Bez kalkulatora, płatność na miejscu"])(
    "%s stays a page, whatever it refuses beside the payment",
    (source) => {
      expect(kindOf(classify(source))).toBe("page");
    },
  );

  it.each([
    "No loyalty programme",
    "Without a loyalty program",
    "We don't want a loyalty programme",
    "Loyalty programme - not needed",
    "Loyalty programme not needed",
    "Bez programu lojalnościowego",
    "Brak programu lojalnościowego",
    "Nie chcemy programu lojalnościowego",
    "Program lojalnościowy niepotrzebny",
    "No loyalty programme or newsletter",
    "Bez programu lojalnościowego ani bloga",
    "Loyalty programme - no",
    "Our loyalty programme is not needed",
    "Loyalty programme not needed for now",
    "Program lojalnościowy - na razie nie",
  ])("%s is excluded", (source) => {
    expect(classify(source)).toMatchObject({ capabilities: [], standardPage: false, custom: false, excluded: true });
  });
});

describe("a feature that is a list of language codes sets the locales", () => {
  it("reads a code list with a long run of spaces in linear time", () => {
    const started = performance.now();
    expect(languageCodes(`PL${" ".repeat(200_000)}x`)).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(1000);
  });

  const planOf = (features: string[], overrides: Partial<ProjectBrief> = {}): ProjectPlan => buildPlan(brief(features, overrides));
  const POLISH: Partial<ProjectBrief> = { project: { name: "Test", purpose: "Strona dla firmy budowlanej" } };

  it.each<[string, string[]]>([
    ["PL/EN", ["pl", "en"]],
    ["PL / EN / DE", ["pl", "en", "de"]],
    ["EN/PL", ["en", "pl"]],
    ["PL, EN", ["pl", "en"]],
    ["PL | EN | UK", ["pl", "en", "uk"]],
    ["PL + EN", ["pl", "en"]],
    ["PL i EN", ["pl", "en"]],
    ["EN, FR and DE", ["en", "fr", "de"]],
    ["(PL/EN)", ["pl", "en"]],
    ["PL  /\tEN ,  and  DE", ["pl", "en", "de"]],
    ["Languages :  EN  ,  PL", ["en", "pl"]],
    ["Wersje językowe: PL, EN", ["pl", "en"]],
    ["Wersje językowe: PL, DE", ["pl", "de"]],
    ["Wersje językowe (PL/EN/CS)", ["pl", "en", "cs"]],
    ["Wersja językowa PL/EN", ["pl", "en"]],
    ["Języki strony: pl, en, uk", ["pl", "en", "uk"]],
    ["Languages: EN, DE", ["en", "de"]],
    ["Site languages: en/de.", ["en", "de"]],
    ["Language versions - EN / DE", ["en", "de"]],
    ["PL/EN/UA", ["pl", "en", "uk"]],
    ["Wersje językowe: PL, EN, CZ", ["pl", "en", "cs"]],
    ["Języki: PL, UA", ["pl", "uk"]],
    ["Trzy wersje językowe: PL, EN, DE", ["pl", "en", "de"]],
    ["Strona wielojęzyczna (PL/EN/DE)", ["pl", "en", "de"]],
    ["Strona w trzech językach: PL, EN, DE", ["pl", "en", "de"]],
    ["Multilingual site: EN, DE, FR", ["en", "de", "fr"]],
    ["Multilingual (EN/DE)", ["en", "de"]],
    ["Three languages: PL, EN, DE", ["pl", "en", "de"]],
  ])("%s: %j", (feature, locales) => {
    for (const overrides of [{}, POLISH]) {
      const plan = planOf(["About us", feature], overrides);
      // A Polish brief keeps Polish first, as it does for a list of names ("Languages: English and German").
      expect(plan.profile.locales).toEqual(overrides === POLISH && !locales.includes("pl") ? ["pl", ...locales] : locales);
      expect(plan.profile.capabilities).toEqual(["multilingual"]);
      expect(workflowIds(plan).filter((id) => id.startsWith("custom-feature-"))).toEqual([]);
    }
  });

  it.each([
    "IT",
    "PL",
    "Language: EN",
    "EN/EN",
    "pl/en",
    "IT / HR",
    "PL/EN/XX",
    "AR/VR",
    "PL/UK",
    "PL/UA",
    "PL, DE, CZ",
    "It, no",
    "Delivery: PL, DE",
    "Delivery to PL / DE",
    "Contracts in PL / EN",
    "Languages taught: EN, DE",
    "Języki obce: EN, DE",
  ])("%s sets none", (feature) => {
    expect(planOf(["About us", feature]).profile.locales).toHaveLength(1);
    expect(caps(feature)).toEqual([]);
  });

  it.each(["Wersje językowe: EN, DE", "Dodatkowe wersje językowe: EN, DE", "Dodatkowe języki: EN, DE", "Języki: EN, DE", "EN/DE"])(
    "%s in a Polish brief adds to Polish",
    (feature) => {
      expect(planOf(["O nas", feature], POLISH).profile.locales).toEqual(["pl", "en", "de"]);
      expect(planOf(["Tylko po angielsku", feature], POLISH).profile.locales).toEqual(["en", "de"]);
    },
  );

  it("codes inside another feature add no locale, also on a multilingual site", () => {
    expect(planOf(["Blog in PL / DE"]).profile.locales).toEqual(["en"]);
    expect(planOf(["Blog in PL / DE", "Multilingual site: English and French"]).profile.locales).toEqual(["en", "fr"]);
  });

  it("explicit locales win, and further statements add to the list", () => {
    const given = { project: { name: "Test", purpose: "Strona", locales: ["de", "en"] } };
    expect(planOf(["PL/EN"], given).profile.locales).toEqual(["de", "en"]);
    expect(planOf(["PL/EN"], { project: { name: "Test", purpose: "Strona", locales: ["en"] } }).profile.locales).toEqual(["en", "pl"]);
    expect(planOf(["PL/EN", "German version"]).profile.locales).toEqual(["pl", "en", "de"]);
    expect(gapIds(planOf(["PL/EN", "Bez tłumaczeń"]))).toContain("capability-conflict");
  });

  it("the plan says which languages it adds to the one locale the brief gives (GF-0117)", () => {
    const locales = (features: string[], given: string[]): string | undefined =>
      planOf(features, { project: { name: "Test", purpose: "Strona", locales: given } }).gaps.find((gap) => gap.id === "locales")?.assumption;
    expect(locales(["Multilingual"], ["pl"])).toContain("project.locales names only the first; en was added");
    expect(locales(["English, French and German versions"], ["PL"])).toContain("en, fr, de was added");
    expect(locales(["Blog"], ["pl", "PL"])).toBeUndefined();
    expect(locales(["Multilingual"], ["pl", "en"])).toBeUndefined();
    expect(locales(["English and Polish versions"], ["pl", "en-GB"])).toBeUndefined();
  });

  it("a language that the features name and project.locales leaves out is asked about", () => {
    const localesGap = (features: string[], given: string[]) =>
      planOf(features, { project: { name: "Test", purpose: "Strona", locales: given } }).gaps.find((gap) => gap.id === "locales");
    for (const [features, given, missing] of [
      [["Multilingual", "German version"], ["pl", "en"], "de"],
      [["Strona także po angielsku"], ["pl", "de"], "en"],
      [["PL/EN/UK"], ["pl", "de"], "en, uk"],
      [["Site in English only"], ["pl", "de"], "en"],
      [["Site in English only"], ["pl"], "en"],
      // The refusal is about something else.
      [["Polish, English and German versions without Google Translate"], ["pl", "en"], "de"],
      [["Wersja polska, angielska i niemiecka bez Google Translate"], ["pl", "en"], "de"],
      [["Not only an English but also a German version"], ["pl", "en"], "de"],
      [["Multilingual website, not only in English but also in German"], ["pl", "en"], "de"],
      [["Wersja niemiecka nie później niż w marcu"], ["pl", "en"], "de"],
      [["Wersja niemiecka zamiast tłumacza Google"], ["pl", "en"], "de"],
      [["Oprócz wersji polskiej i angielskiej także wersja niemiecka"], ["pl", "en"], "de"],
      [["German version instead of the English one"], ["pl", "en"], "de"],
      [["Wersja angielska zamiast rosyjskiej i wersja niemiecka"], ["pl", "en"], "de"],
      [["Ukrainian version instead of Russian and a German version"], ["pl", "uk"], "de"],
      [["Instead of the current version a German version"], ["pl", "en"], "de"],
      [["Zamiast obecnej wersji niemiecka wersja strony"], ["pl", "en"], "de"],
      [["Wielojęzyczna strona zamiast obecnej wizytówki z wersją niemiecką"], ["pl", "en"], "de"],
      [["Zamiast wersji angielskiej wersja niemiecka dla turystów"], ["pl", "en"], "de"],
      [["Potrzebujemy wersji angielskiej, wersji niemieckiej"], ["pl", "en"], "de"],
    ] as const) {
      const gap = localesGap([...features], [...given]);
      expect(gap?.severity, features.join()).toBe("important");
      expect(gap?.assumption, features.join()).toContain(`${missing} is not planned until the client confirms it`);
    }
    for (const [features, given] of [
      [["Multilingual website without German"], ["pl", "en"]],
      [["Multilingual website, but not in German"], ["pl", "en"]],
      [["Multilingual website, German is not needed"], ["pl", "en"]],
      [["Polish and English versions, no German"], ["pl", "en"]],
      [["Wersja polska i angielska, niemiecka niepotrzebna"], ["pl", "en"]],
      [["Wielojęzyczna strona, ale bez niemieckiego"], ["pl", "en"]],
      [["Multilingual website without German and French"], ["pl", "en"]],
      [["Wielojęzyczna strona, ale nie po niemiecku"], ["pl", "en"]],
      [["German version instead of the French version"], ["pl", "de"]],
      [["Instead of a Russian version a Ukrainian version"], ["pl", "uk"]],
      [["Ukrainian version instead of the current Russian version"], ["pl", "uk"]],
      [["Wersja ukraińska zamiast obecnej wersji rosyjskiej"], ["pl", "uk"]],
      [["Wersja ukraińska zamiast wersji rosyjskiej"], ["pl", "uk"]],
      [["Polish and English versions instead of a German version"], ["pl", "en"]],
      [["Multilingual blog about Italian cuisine"], ["pl", "en"]],
      [["Wielojęzyczny blog o kuchni włoskiej"], ["pl", "en"]],
      [["Multilingual website of a Polish company"], ["en", "de"]],
      [["Blog about English gardens, German version"], ["pl", "de"]],
      [["Norwegian version"], ["en", "nb-NO"]],
      [["Norwegian version"], ["en", "nn"]],
      [["PL / EN / UA"], ["pl", "en", "ua"]],
      [["Wersja czeska"], ["pl", "cz"]],
    ] as const) {
      expect(localesGap([...features], [...given]), features.join()).toBeUndefined();
    }
    const both = localesGap(["German version", "Site in English only"], ["pl"])?.assumption;
    expect(both).toContain("de was added because the features ask for further languages; en is not planned");
    expect(both).not.toContain("as project.locales lists them");
  });
});

describe("sweep: a refused list refuses each of its things", () => {
  it.each([
    "No blog, newsletter or live chat",
    "No newsletter or live chat",
    "No blog, a newsletter, or live chat",
    "We don't want a blog, a newsletter and live chat",
    "We don't need a shop, online payments or customer accounts",
    "No AI configurator, calculator or forum",
    "Bez bloga, newslettera i czatu",
    "Bez newslettera ani czatu na żywo",
    "Nie chcemy sklepu, bloga i newslettera",
    "Nie potrzebujemy bloga, galerii, mapy ani newslettera",
    // The genitive of the last thing decides for the list, whatever else it names.
    "Bez bloga, czatu na żywo i newslettera",
    "Bez bloga, newslettera i czatu na żywo",
    "Bez bloga, aktualności i newslettera",
    "Bez aktualności, bloga i newslettera",
    "Nie chcemy bloga, aktualności i newslettera",
    "Bez sklepu, bloga firmowego i panelu klienta",
  ])("%s is excluded", (source) => {
    expect(kindOf(classify(source))).toBe("excluded");
  });

  it.each<[string, Capability[]]>([
    ["Contact form, no blog, newsletter or live chat", ["contact-form"]],
    ["Contact form without newsletter or live chat", ["contact-form"]],
    ["Blog without comments, newsletter or live chat", ["blog"]],
    // What follows may be wanted.
    ["No login, newsletter", ["newsletter"]],
    ["No shop, blog and gallery", ["blog", "gallery"]],
    ["No shop; blog or news", ["blog"]],
    ["Bez bloga, galeria i czat", ["gallery", "live-chat"]],
    ["Bez logowania, newsletter i czat", ["newsletter", "live-chat"]],
    ["Nie chcemy sklepu, galeria i blog", ["blog", "gallery"]],
    ["Formularz kontaktowy, bez reklam, bloga i newslettera", ["contact-form"]],
    ["Galeria, bez cennika, bloga i czatu", ["gallery"]],
    ["Bez bloga, opinii klientów i newslettera", []],
    ["Bez kolejek, płatności i mapy", ["payments", "maps"]],
    // A genitive inside a name says nothing about the list.
    ["Bez reklam, formularz i zapis do newslettera", ["newsletter"]],
    ["Bez logowania, galeria i formularz rezerwacji", ["gallery", "booking"]],
    ["Bez bloga, formularz rezerwacji i płatności", ["booking", "payments"]],
    ["Bez logowania, czat i płatności", ["live-chat", "payments"]],
    ["Bez sklepu, strona z galerią i newsletterem", ["newsletter", "gallery"]],
    ["Newsletter, blog or live chat", ["blog", "newsletter", "live-chat"]],
  ])("%s keeps %j", (source, capabilities) => {
    expect([...caps(source)].sort()).toEqual([...capabilities].sort());
  });
});

describe("sweep: languages and rebuilds", () => {
  const localesOf = (feature: string, language: "pl" | "en"): string[] =>
    buildPlan(
      language === "pl"
        ? brief(["O nas", feature], { project: { name: "Piekarnia", purpose: "Strona wizytówka piekarni" } })
        : brief(["About us", feature]),
    ).profile.locales;

  it.each<[string, "pl" | "en", string[]]>([
    ["Strona dwujęzyczna (PL/DE)", "pl", ["pl", "de"]],
    ["Strona internetowa w dwóch językach: PL, DE", "pl", ["pl", "de"]],
    ["Dwujęzyczna strona: PL, DE", "pl", ["pl", "de"]],
    ["Strona PL/EN", "pl", ["pl", "en"]],
    ["Strona po polsku/angielsku", "pl", ["pl", "en"]],
    ["Bilingual website: EN, DE", "en", ["en", "de"]],
    ["Site in two languages: EN, DE", "en", ["en", "de"]],
    ["Website in English & German", "en", ["en", "de"]],
    ["Languages: English/German", "en", ["en", "de"]],
    // A refused language, and the goods of the shop, are no languages of the site.
    ["Strona po polsku i angielsku, bez wersji niemieckiej", "pl", ["pl", "en"]],
    ["Wersja angielska, bez niemieckiej wersji", "pl", ["pl", "en"]],
    ["English version, no German version", "pl", ["pl", "en"]],
    ["Sklep z włoską kawą, wersja angielska", "pl", ["pl", "en"]],
    ["Online shop with Italian wine, English version", "en", ["en"]],
    // The last language of a list stands before the shop.
    ["Multilingual site: English, German online shop", "en", ["en", "de"]],
    ["Several languages: English, German, Czech online store", "en", ["en", "de", "cs"]],
    ["Wersja polska i angielska całej strony, cennik i oferta", "pl", ["pl", "en"]],
    // Countries, not languages.
    ["Website in UK and DE", "en", ["en"]],
    ["Strona UK/DE", "pl", ["pl"]],
  ])("%s in a brief in %s: the locales are %j", (feature, language, locales) => {
    expect(localesOf(feature, language)).toEqual(locales);
  });

  it.each(["Cennik w wersji polskiej i angielskiej", "Menu restauracji w wersji polskiej i angielskiej", "Regulamin w wersji polskiej i angielskiej"])(
    "%s stays a page of the plan",
    (feature) => {
      expect(kindOf(classify(feature))).toBe("page");
    },
  );

  it.each(["Strona w wersji polskiej i angielskiej", "Wersja polska i angielska"])("%s is still about the site", (feature) => {
    expect(caps(feature)).toEqual(["multilingual"]);
  });

  it.each(["Web store in English", "Internet store in English and German"])("%s is not reduced to its language", (feature) => {
    expect(kindOf(classify(feature))).toBe("custom");
  });

  it.each([
    "Przeprojektowanie obecnej strony",
    "Unowocześnienie obecnej strony",
    "Chcemy przeprojektować stronę hotelu",
  ])("the purpose %j is a modernization", (purpose) => {
    expect(buildPlan(brief(["O nas"], { project: { name: "Hotel", purpose } })).profile).toMatchObject({ type: "modernization", hasExistingSite: true });
  });

  it.each<[string, string]>([
    ["Przebudowa strony, nie planujemy sklepu", "modernization"],
    ["Przebudowa strony - nie planujemy sklepu", "modernization"],
    ["Przebudowa strony, nie są potrzebne zdjęcia", "modernization"],
    ["Przebudowy strony nie planujemy w tym roku", "marketing-site"],
    ["Przebudowa strony - nie planujemy w tym roku", "marketing-site"],
    ["Migracja strony - nie jest potrzebna, robimy nową", "marketing-site"],
    ["Migracja strony: nie jest potrzebna przed startem", "marketing-site"],
    ["Migracja obecnej strony - nie jest potrzebna i nie planujemy jej", "marketing-site"],
    ["Przebudowa strony - nie jest planowana w 2027 roku", "marketing-site"],
    ["Przebudowa strony: nie planujemy tego", "marketing-site"],
    ["Redesign obecnej strony - nie planujemy w pierwszym etapie", "marketing-site"],
  ])("the notes %j give a %s", (notes, type) => {
    expect(buildPlan(brief(["O nas"], { project: { name: "Hotel", purpose: "Strona hotelu" }, notes })).profile.type).toBe(type);
  });
});

describe("sweep: refused lists at the size limits of the brief", () => {
  it.each<[string, string]>([
    ["a list that repeats its refusal", "We don't want a blog, a newsletter, a shop, "],
    ["a refusal after every clause", "przebudowa strony, nie planujemy "],
  ])("%s is planned within two seconds", (_, phrase) => {
    const features = Array.from({ length: 10 }, (_unused, index) => `${index} ${phrase.repeat(50)}`.slice(0, 1900));
    const started = performance.now();
    buildPlan(brief(features));
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("the history of the customer's orders is a page of the shop, its export a function", () => {
  it.each<[string, boolean]>([
    ["Order history export to our ERP", true],
    ["Export of order history to ERP", true],
    ["Eksport historii zamówień do systemu ERP", true],
    ["Historia zamówień zsynchronizowana z ERP", true],
    ["Orders sent to the warehouse system", true],
    ["Przesyłanie zamówień do systemu magazynowego", true],
    ["Order history", false],
    ["Historia zamówień", false],
    ["Company history", false],
    ["Historia firmy eksportującej meble", false],
  ])("%s: custom %s", (source, custom) => {
    expect(classify(source)).toMatchObject({ capabilities: [], standardPage: !custom, custom });
    const plan = buildPlan(brief([source]));
    expect(plan.dependencies.some((dependency) => dependency.id.startsWith("external-system-"))).toBe(custom);
  });
});
