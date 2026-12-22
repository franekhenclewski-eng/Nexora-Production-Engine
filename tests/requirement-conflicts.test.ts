/**
 * Requirement conflicts (Stage I Part I P11, NX-AUD-003) and the domain/hosting split (NX-AUD-043).
 *
 * A brief whose requirements certainly contradict each other must not come out ready-with-assumptions:
 * each contradiction is a blocking gap with a question and no assumption. A free-text reading that is
 * not certain never blocks: it is an important gap whose assumption says what the plan builds. The fixture
 * tests/fixtures/contradictory-brief.yaml (fictional data) holds one of each kind; no example brief
 * holds any. A seeded property test checks the gap conditions both ways: briefs built without a
 * contradiction never get a conflict gap, and are never blocked by one when they hold limiting wording;
 * one injected contradiction gives exactly its gap.
 */
import { readdirSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { classifyProject } from "../src/analysis/classify.js";
import { collectCapabilities, excludedCapabilities, normalizeFeatures } from "../src/analysis/features.js";
import { analyzeGaps, constraintCapabilities } from "../src/analysis/gaps.js";
import { resolveLocales } from "../src/analysis/locale.js";
import { buildProfile } from "../src/analysis/profile.js";
import { loadBriefFile } from "../src/brief/load.js";
import { validateBrief } from "../src/brief/schema.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { loadDocumentsRegistry } from "../src/integrations/documents.js";
import { buildPlan as buildPlanWith } from "../src/plan/build.js";
import { loadCatalog } from "../src/workflows/catalog.js";
import { PROJECT_TYPES } from "../src/types.js";
import type { Capability, ProjectPlan, ProjectType, RequirementGap } from "../src/types.js";

// The catalog and the registry are loaded once: the property tests plan hundreds of briefs.
const catalog = loadCatalog();
const registry = loadDocumentsRegistry();
const buildPlan = (planBrief: ProjectBrief): ProjectPlan => buildPlanWith(planBrief, { catalog, registry });

const CONFLICT_IDS = ["capability-conflict", "project-type-conflict", "must-use-conflict", "preferred-stack-conflict"];
const EXAMPLES_DIR = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const FIXTURE = fileURLToPath(new URL("./fixtures/contradictory-brief.yaml", import.meta.url));

function brief(features: string[], extra: Partial<ProjectBrief> & { type?: ProjectType } = {}): ProjectBrief {
  const { type, ...rest } = extra;
  return {
    project: { name: "Fabrikam Studio", purpose: "Present a fictional studio", ...(type ? { type } : {}) },
    goals: { primaryOutcome: "More enquiries" },
    audience: { primary: "Local customers" },
    features,
    ...rest,
  };
}

const conflicts = (plan: ProjectPlan): string[] => plan.gaps.filter((gap) => CONFLICT_IDS.includes(gap.id)).map((gap) => gap.id);
/**
 * Conflict gap ids of a brief through the analysis steps of buildPlan alone (validated brief,
 * features, classification, locales, profile with the capabilities of the constraints, gaps): the property
 * tests plan hundreds of briefs and need no workflows or documents.
 */
function conflictsOf(input: ProjectBrief): string[] {
  return conflictGapsOf(input).map((entry) => entry.id);
}
function conflictGapsOf(input: ProjectBrief): RequirementGap[] {
  const validated = validateBrief(input);
  if (!validated.ok) throw new Error(validated.pretty);
  const planBrief = validated.brief;
  const features = normalizeFeatures(planBrief.features);
  const capabilities = collectCapabilities(features);
  const classification = classifyProject(planBrief, capabilities);
  const { locales } = resolveLocales(planBrief, capabilities, features);
  const profile = buildProfile(planBrief, classification, features, locales, constraintCapabilities(planBrief));
  return analyzeGaps(planBrief, profile, classification, features).filter((entry) => CONFLICT_IDS.includes(entry.id));
}
/** Certain contradictions block; uncertain readings are important gaps with an assumption. */
type Tier = "blocking" | "important";
function expectTier(plan: ProjectPlan, id: string, tier: Tier): void {
  const found = gap(plan, id);
  expect(found?.severity).toBe(tier);
  if (tier === "blocking") {
    expect(found?.assumption).toBeUndefined();
    expect(plan.blockingQuestions).toContain(found?.question);
  } else {
    expect(found?.assumption).toMatch(/^The .* can correct /);
    expect(plan.assumptions).toContain(`${id}: ${found?.assumption ?? ""}`);
    expect(plan.blockingQuestions).not.toContain(found?.question);
  }
}
const gap = (plan: ProjectPlan, id: string) => plan.gaps.find((entry) => entry.id === id);

describe("contradictory fixture brief", () => {
  const loaded = loadBriefFile(FIXTURE);
  if (!loaded.ok) throw new Error(loaded.pretty);
  const plan = buildPlan(loaded.brief);

  it("gives every kind of conflict gap, blocking and without an assumption", () => {
    expect(conflicts(plan)).toEqual(CONFLICT_IDS);
    for (const id of CONFLICT_IDS) {
      expect(gap(plan, id)?.severity).toBe("blocking");
      expect(gap(plan, id)?.assumption).toBeUndefined();
      expect(plan.blockingQuestions).toContain(gap(plan, id)?.question);
    }
    expect(plan.readiness).toBe("blocked");
  });

  it("names what contradicts what in each question", () => {
    expect(gap(plan, "capability-conflict")?.question).toBe(
      'The brief both requires and rules out e-commerce (required by "Online shop with checkout"; ruled out by "No online shop"); newsletter (required by "Newsletter sign-up"; ruled out by "No newsletter"): which applies?',
    );
    expect(gap(plan, "project-type-conflict")?.question).toBe(
      'The project type is given as "landing-page", but the brief requires e-commerce and user-accounts, which point to the "e-commerce" type: which type applies?',
    );
    expect(gap(plan, "must-use-conflict")?.question).toBe(
      "constraints.mustUse requires several platforms for one stack layer (CMS or site builder: WordPress, Drupal; commerce platform: WooCommerce, Shopify): which one is used in each layer?",
    );
    expect(gap(plan, "preferred-stack-conflict")?.question).toBe(
      'The preferred stack ("Astro") leaves out Next.js, required by constraints.mustUse: which applies?',
    );
  });

  it("still asks for the domain although the hosting is given", () => {
    expect(gap(plan, "hosting")).toBeUndefined();
    expect(gap(plan, "domain")?.severity).toBe("important");
  });
});

describe("example briefs", () => {
  const files = readdirSync(EXAMPLES_DIR).filter((file) => [".yaml", ".yml", ".json"].includes(extname(file)));

  it.each(files)("%s has no conflict gap", (file) => {
    const loaded = loadBriefFile(`${EXAMPLES_DIR}${file}`);
    if (!loaded.ok) throw new Error(loaded.pretty);
    expect(conflicts(buildPlan(loaded.brief))).toEqual([]);
  });
});

describe("excludedCapabilities", () => {
  it.each<[string, Capability[]]>([
    ["No online shop", ["e-commerce"]],
    ["No e-commerce", ["e-commerce"]],
    ["No shop or payments", ["e-commerce", "payments"]],
    ["Bez sklepu i płatności online", ["e-commerce", "payments"]],
    ["No online payments", ["payments"]],
    ["Nie potrzebujemy logowania ani newslettera", ["newsletter", "user-accounts"]],
    ["Rezerwacje online - niepotrzebne", ["booking"]],
    ["Without live chat", ["live-chat"]],
    // Features that keep a capability rule nothing out: the negation says how, not whether.
    ["Book without registration", []],
    ["Rezerwacja online bez logowania", []],
    ["Online booking, no payments", []],
    // Neither a capability nor a negation.
    ["About us", []],
    ["No site map", []],
    // Only the negated wording counts: a shop word in a clause that is not negated is the store.
    ["No live chat - questions by e-mail or in our store", ["live-chat"]],
    ["No live chat, questions in our shop", ["live-chat"]],
    ["Bez czatu na żywo, zapraszamy do sklepu stacjonarnego", ["live-chat"]],
    ["No online booking - just walk into our store", ["booking"]],
    ["No online payments, pay in store", ["payments"]],
    // A feature that keeps a capability still rules out another one it negates.
    ["Contact form, no newsletter", ["newsletter"]],
    ["Online shop with product catalogue and cart, no newsletter", ["newsletter"]],
    ["Blog but no online shop", ["e-commerce"]],
    // A negated part or qualifier of a capability does not rule the capability out.
    ["No social login", []],
    ["No newsletter pop-ups", []],
    ["No live chat bots", []],
    ["No English version", []],
    ["No contact form spam", []],
    ["No shop discounts", []],
    // Generic words next to the capability wording keep the negation whole.
    ["Bez sklepu internetowego", ["e-commerce"]],
    ["No customer login", ["user-accounts"]],
    ["No newsletter sign-up", ["newsletter"]],
    ["No translations", ["multilingual"]],
    ["No multilingual support", ["multilingual"]],
    ["No login area", ["user-accounts"]],
    ["No file downloads", ["file-downloads"]],
    ["No live chat on the website", ["live-chat"]],
    // Polish genitives after "bez" and "brak".
    ["Bez kont", ["user-accounts"]],
    ["Bez kont klientów", ["user-accounts"]],
    ["Brak kont użytkowników", ["user-accounts"]],
    ["Bez panelu klienta", ["user-accounts"]],
    ["Bez strefy klienta", ["user-accounts"]],
    ["Bez tłumaczeń", ["multilingual"]],
    ["Bez galerii zdjęć", ["gallery"]],
    // "Without login" after the wanted thing says how it works; a clause of its own rules accounts out.
    ["Contact form without login", []],
    ["Live chat without login", []],
    ["Pobieranie cennika bez logowania", []],
    ["Contact form, no user accounts", ["user-accounts"]],
    ["Site without login", ["user-accounts"]],
    // One place, day or audience, and one provider, are not the whole capability.
    ["No contact form on the home page", []],
    ["No newsletter sign-up on the home page", []],
    ["No bookings on Sundays", []],
    ["No login for the public pages", []],
    ["No account needed to download the brochure", []],
    ["No Google Maps", []],
    ["No Stripe", []],
    ["No Shopify", []],
    // Translations ruled out for what the feature builds or describes, not for the site.
    ["Blog bez tłumaczeń", []],
    ["Bez tłumaczeń bloga", []],
    ["Blog without translations", []],
    ["Oferta bez tłumaczeń", []],
    ["Strona bez tłumaczeń", ["multilingual"]],
    ["Website without translations", ["multilingual"]],
    // A noun that names what is not downloaded or which form it is narrows the negation.
    ["Bez pobierania zdjęć", []],
    ["No photo downloads", []],
    ["No support chat", []],
    ["No support forms", []],
    ["No gallery of photos", ["gallery"]],
    // A description of the whole site rules accounts out; one page or part of it does not.
    ["Simple company website without user accounts", ["user-accounts"]],
    ["Prosta strona firmowa bez logowania", ["user-accounts"]],
    ["Landing page without registration", ["user-accounts"]],
    ["Strona produktu bez logowania", []],
    ["Strona główna bez logowania", []],
    ["Public section of the website without login", []],
    ["Browse the site without login", []],
    ["Website content available without login", []],
    ["Dostęp do strony bez logowania", []],
    ["Price calculator without login", []],
    // A time, an emphasis or the whole site after the negation does not narrow it.
    ["No online shop for now", ["e-commerce"]],
    ["Bez sklepu na tym etapie", ["e-commerce"]],
    ["No contact form of any kind", ["contact-form"]],
    ["No customer accounts on this website", ["user-accounts"]],
    ["No live chat on this page", []],
    ["No contact form on the start page", []],
    ["No login for visitors", []],
  ])("%s rules out %j", (feature, expected) => {
    expect(excludedCapabilities(normalizeFeatures([feature]))).toEqual(expected);
  });
});

describe("capability-conflict", () => {
  it.each<[string, string[], Partial<ProjectBrief> & { type?: ProjectType }, Tier]>([
    ["a feature", ["Online shop", "No online shop"], {}, "blocking"],
    ["Polish wording", ["Sklep internetowy", "Bez sklepu internetowego"], {}, "blocking"],
    ["project.type e-commerce", ["Product pages", "Bez sklepu"], { type: "e-commerce" }, "blocking"],
    ["constraints.mustUse", ["Contact form", "No online payments"], { constraints: { mustUse: ["Stripe"] } }, "blocking"],
    ["a later feature", ["No user accounts", "Member login"], {}, "important"],
    ["a feature that keeps another capability", ["Newsletter sign-up", "Contact form, no newsletter"], {}, "blocking"],
    ["a shop feature that rules out the newsletter", ["Newsletter sign-up", "Online shop with product catalogue and cart, no newsletter"], {}, "important"],
    ["a feature with a break word", ["Online shop with checkout", "Blog but no online shop"], {}, "important"],
    ["Polish genitive accounts", ["Bez kont użytkowników", "Konta użytkowników"], {}, "blocking"],
    ["a Polish client zone", ["Client zone with login", "Bez strefy klienta"], {}, "important"],
    ["Polish translations", ["Bez tłumaczeń", "Strona w dwóch językach"], {}, "important"],
    ["a customer login next to a staff login", ["Staff login", "Customer login", "No customer accounts"], {}, "important"],
    // The whole site without accounts, however it is described.
    ["a simple website", ["Simple company website without user accounts", "Customer accounts"], {}, "important"],
    ["a modern website", ["Modern website without login", "Client portal with login"], {}, "important"],
    ["a Polish company website", ["Prosta strona firmowa bez logowania", "Panel klienta z logowaniem"], {}, "important"],
    ["a landing page", ["Landing page without registration", "Customer login"], {}, "important"],
    ["a clinic website", ["Website for our clinic without user accounts", "Patient portal with login"], {}, "important"],
    // A time or an emphasis does not narrow the negation.
    ["for now", ["Online shop", "No online shop for now"], {}, "important"],
    ["na razie", ["Sklep internetowy", "Bez sklepu na razie"], {}, "important"],
    ["na start", ["Sklep internetowy", "Bez sklepu na start"], {}, "important"],
    ["na tym etapie", ["Sklep internetowy", "Bez sklepu na tym etapie"], {}, "important"],
    ["na razie (payments)", ["Płatności online kartą", "Bez płatności online na razie"], {}, "important"],
    ["na początek", ["Zapis na newsletter", "Bez newslettera na początek"], {}, "important"],
    ["for the moment", ["Live chat", "No live chat for the moment"], {}, "important"],
    ["of any kind", ["Contact form", "No contact form of any kind"], {}, "important"],
    ["on this website", ["Customer accounts", "No customer accounts on this website"], {}, "important"],
    ["for patients", ["Patient portal with login", "No accounts for patients"], {}, "important"],
    // Staff wording next to the visitors' accounts in one feature.
    ["customer accounts and an admin panel", ["Customer accounts and admin panel", "No customer accounts"], {}, "important"],
    ["a customer login with an admin panel", ["Customer login with an admin panel", "No customer accounts"], {}, "important"],
    ["customer accounts managed by staff", ["Customer accounts managed by our staff", "No customer accounts"], {}, "important"],
    ["Polish customer accounts and an admin panel", ["Konta klientów i panel administratora", "Bez kont klientów"], {}, "important"],
    ["a login for staff and customers", ["Login for staff and customers", "No customer accounts"], {}, "important"],
    ["a Polish login for staff and customers", ["Logowanie dla zespołu i klientów", "Bez kont klientów"], {}, "important"],
    ["user accounts and an admin panel", ["User accounts and admin panel", "No user accounts"], {}, "important"],
    ["a preferred CMS", ["Contact form", "No CMS"], { constraints: { preferredStack: "Next.js + Sanity" } }, "important"],
    // The same plain statement on both sides, in Polish and English.
    ["customer accounts", ["Customer accounts", "No customer accounts"], {}, "blocking"],
    ["a Polish online booking", ["Rezerwacja online", "Nie potrzebujemy rezerwacji"], {}, "blocking"],
    ["a Polish chat", ["Czat na żywo", "Bez czatu na żywo"], {}, "blocking"],
    ["a Polish newsletter", ["Zapis na newsletter", "Bez newslettera"], {}, "blocking"],
    ["a list of plain negations", ["Online booking", "No online shop, no booking"], {}, "blocking"],
    ["another name of a shop", ["Online store", "No e-commerce"], {}, "blocking"],
    ["a required CMS", ["Contact form", "No CMS"], { constraints: { mustUse: ["WordPress"] } }, "blocking"],
    ["a required booking engine", ["Kontakt", "Bez rezerwacji online"], { constraints: { mustUse: ["Calendly"] } }, "blocking"],
    // One side names something narrower, or something else.
    ["a wider requirement", ["Accounts", "No customer accounts"], {}, "important"],
    ["an accountant's service", ["Accounts", "Payroll", "No user accounts"], {}, "important"],
    ["a bank's accounts", ["Konta", "Kredyty", "Bez kont użytkowników"], {}, "important"],
    ["a requirement not said to be online", ["Shop", "No online shop"], {}, "important"],
    ["a newsletter without a sign-up", ["Newsletter", "No newsletter sign-up"], {}, "important"],
    ["a login next to accounts", ["Customer login", "No user accounts"], {}, "important"],
    ["a shop without online payments", ["Online shop", "No online payments"], {}, "important"],
    ["a shop type without online payments", ["Product pages", "Bez płatności online"], { type: "e-commerce" }, "important"],
    ["a provider used elsewhere", ["Contact form", "No online payments"], { constraints: { mustUse: ["Stripe Terminal at the counter"] } }, "important"],
    ["a required site builder, which nobody called a CMS", ["Contact form", "No CMS"], { constraints: { mustUse: ["Webflow"] } }, "important"],
    ["a partner booking", ["Rezerwacja online dla partnerów", "Bez rezerwacji online"], {}, "important"],
    ["a later phase", ["Online shop in phase two", "No online shop"], {}, "important"],
    // A place or a manner next to the negation.
    ["a place in a list", ["Newsletter sign-up", "Home page, no newsletter"], {}, "important"],
    ["a place before a colon", ["Newsletter sign-up", "Blog: no newsletter"], {}, "important"],
    ["a Polish place", ["Zapis na newsletter", "Strona główna - bez newslettera"], {}, "important"],
    ["a calculator that needs no login", ["Client login", "Price calculator, no login"], {}, "important"],
    ["a form that needs no login", ["Logowanie klientów", "Formularz kontaktowy, bez logowania"], {}, "important"],
    ["a login that is not required", ["Client login", "No login required"], {}, "important"],
    // A refusal in a sentence: the verbs are no part of what is refused, and no certain wording either.
    ["we don't want", ["Online shop", "We don't want an online shop"], {}, "important"],
    ["we do not need", ["Online shop", "We do not need an online shop"], {}, "important"],
    ["do not build", ["Online shop", "Do not build an online shop"], {}, "important"],
    ["won't have", ["Blog", "The website won’t have a blog"], {}, "important"],
    ["we do not want", ["Newsletter", "We do not want a newsletter"], {}, "important"],
    ["accounts we do not want", ["User accounts", "We do not want user accounts"], {}, "important"],
    ["a chat we don't want", ["Live chat", "We don't want live chat"], {}, "important"],
    ["nie chcę", ["Sklep internetowy", "Nie chcę sklepu internetowego"], {}, "important"],
    ["nie będzie", ["Sklep internetowy", "Nie będzie sklepu internetowego"], {}, "important"],
    ["nie chcemy mieć", ["Sklep internetowy", "Nie chcemy mieć sklepu internetowego"], {}, "important"],
    ["nie chcemy", ["Blog", "Nie chcemy bloga"], {}, "blocking"],
    // A brand of card terminals may mean payment at the counter; an online provider does not.
    ["a required SumUp", ["Kontakt", "No online payments"], { constraints: { mustUse: ["SumUp"] } }, "important"],
    ["a required Zettle", ["Menu", "Bez płatności online"], { constraints: { mustUse: ["Zettle"] } }, "important"],
    ["a required Square", ["Menu", "Bez płatności online"], { constraints: { mustUse: ["Square"] } }, "important"],
    // A framework that is itself a CMS.
    ["a preferred WordPress", ["Contact form", "No CMS"], { constraints: { preferredStack: "WordPress" } }, "important"],
  ])("is raised when %s requires what a feature rules out", (_, features, extra, tier) => {
    expectTier(buildPlan(brief(features, extra)), "capability-conflict", tier);
  });

  it("says in the assumption what the plan builds", () => {
    const plan = buildPlan(brief(["Online shop", "Newsletter sign-up", "No online shop for now", "Blog, bez newslettera na razie"]));
    expect(gap(plan, "capability-conflict")).toMatchObject({
      severity: "important",
      question:
        'The brief may both require and rule out e-commerce (required by "Online shop"; ruled out by "No online shop for now"); newsletter (required by "Newsletter sign-up"; ruled out by "Blog, bez newslettera na razie"): which applies?',
      assumption:
        "The plan builds e-commerce, newsletter, as required: the other wording is not read as ruling it out altogether. The client can correct this.",
    });
    expect(plan.profile.capabilities).toEqual(expect.arrayContaining(["e-commerce", "newsletter"]));
    expect(plan.workflows.map((workflow) => workflow.id)).toContain("commerce-integration");
  });

  it("blocks once, for every capability, when one of the contradictions is certain", () => {
    const plan = buildPlan(brief(["Online shop", "No online shop", "Newsletter sign-up", "No newsletter for now"]));
    expect(conflicts(plan)).toEqual(["capability-conflict"]);
    expectTier(plan, "capability-conflict", "blocking");
    expect(gap(plan, "capability-conflict")?.question).toContain('ruled out by "No newsletter for now"');
  });

  it("does not quote a refusal as the requirement", () => {
    const plan = buildPlan(brief(["We don't need an online shop", "No online shop", "Contact form"]));
    expect(conflicts(plan)).toEqual([]);
    expect(plan.profile.capabilities).toEqual(["contact-form"]);
  });

  it("names the source of the requirement", () => {
    expect(gap(buildPlan(brief(["Product pages", "Bez sklepu"], { type: "e-commerce" })), "capability-conflict")?.question).toContain(
      'e-commerce (required by project.type "e-commerce"; ruled out by "Bez sklepu")',
    );
    expect(
      gap(buildPlan(brief(["Contact form", "No online payments"], { constraints: { mustUse: ["Stripe"] } })), "capability-conflict")
        ?.question,
    ).toContain('payments (required by constraints.mustUse; ruled out by "No online payments")');
  });

  it.each<[string, string[]]>([
    ["ruling out a shop next to donations", ["No e-commerce", "Online donations with card payments"]],
    ["guest booking next to accounts", ["Book without registration", "Customer accounts"]],
    ["Polish guest booking next to accounts", ["Rezerwacja online bez logowania", "Panel klienta z logowaniem"]],
    ["ruling out what nothing requires", ["Contact form", "No online shop", "No newsletter"]],
    ["on-site payment next to a booking", ["Online booking", "Bez płatności online - płatność na miejscu"]],
    ["a store named in a clause that is not negated", ["Online shop", "No live chat - questions by e-mail or in our store"]],
    ["a shop named after a negated chat", ["Online shop", "No live chat, questions in our shop"]],
    ["a Polish store named after a negated chat", ["Sklep internetowy", "Bez czatu na żywo, zapraszamy do sklepu stacjonarnego"]],
    ["a walk-in store after a negated booking", ["Online shop", "No online booking - just walk into our store"]],
    ["a negated social login next to accounts", ["Customer accounts", "No social login"]],
    ["negated newsletter pop-ups next to a newsletter", ["Newsletter sign-up", "No newsletter pop-ups"]],
    ["negated chat bots next to a live chat", ["Live chat", "No live chat bots"]],
    ["one language version ruled out next to a multilingual site", ["Multilingual site", "No English version"]],
    ["negated form spam next to a contact form", ["Blog", "Contact form", "No contact form spam"]],
    ["negated shop discounts next to a shop", ["Online shop", "No shop discounts"]],
    ["a form without login next to accounts", ["Online shop", "Customer accounts", "Contact form without login"]],
    ["Polish downloads without login next to a client zone", ["Pobieranie cennika bez logowania", "Strefa klienta z logowaniem"]],
    ["downloads without registration next to a portal", ["Download price list without registration", "Client portal with login"]],
    ["donations without an account next to accounts", ["Donate without an account", "Donor accounts with donation history"]],
    ["a form ruled out on one page", ["Contact form on the contact page", "No contact form on the home page"]],
    ["a Polish gallery ruled out on one page", ["Galeria realizacji", "Bez galerii na stronie głównej"]],
    ["bookings ruled out on one day", ["Online booking", "No bookings on Sundays"]],
    ["login ruled out for some pages", ["Client login", "No login for the public pages"]],
    ["staff accounts next to ruled-out customer accounts", ["No customer accounts", "Staff login to the admin panel"]],
    ["Polish staff accounts next to ruled-out customer accounts", ["Bez kont klientów", "Logowanie dla pracowników"]],
    ["another map provider", ["Mapa dojazdu OpenStreetMap", "Bez Google Maps"]],
    ["another payment provider", ["Online donations", "No Stripe", "Payments via PayU"]],
    ["another shop platform", ["Online shop", "No Shopify"]],
    // One untranslated section of a multilingual site.
    ["an untranslated blog in a brief", ["Wersja angielska strony", "Blog firmowy bez tłumaczeń", "Formularz kontaktowy"]],
    ["an untranslated blog", ["Strona wielojęzyczna", "Blog bez tłumaczeń"]],
    ["a Polish-only blog", ["Strona wielojęzyczna", "Blog tylko po polsku, bez tłumaczeń"]],
    ["untranslated news", ["Strona wielojęzyczna", "Aktualności bez tłumaczeń"]],
    ["untranslated reviews", ["Strona wielojęzyczna", "Opinie klientów bez tłumaczeń"]],
    ["no blog translations", ["Strona wielojęzyczna", "Bez tłumaczeń bloga"]],
    ["no news translations", ["Strona wielojęzyczna", "Bez tłumaczeń aktualności"]],
    ["no gallery translations", ["Strona wielojęzyczna", "Bez tłumaczeń galerii"]],
    ["an untranslated English blog", ["Multilingual site", "Blog without translations"]],
    // Logins of the client's own side next to ruled-out customer accounts.
    ["an editors' login", ["Logowanie dla redakcji", "Bez kont klientów"]],
    ["a team login", ["Logowanie dla zespołu", "Bez kont użytkowników"]],
    ["a content editing panel", ["Panel do edycji treści z logowaniem", "Bez kont klientów"]],
    ["a CMS login", ["Logowanie do panelu CMS", "Bez kont użytkowników"]],
    ["the owner's login", ["Logowanie właściciela", "Bez kont użytkowników"]],
    ["an intranet", ["Intranet z logowaniem dla zespołu", "Bez kont klientów"]],
    ["a partner login", ["Logowanie dla partnerów", "Bez kont klientów"]],
    ["an English team login", ["Team login", "No customer accounts"]],
    ["an English editor login", ["Editor login", "No user registration"]],
    ["a staff login for customer orders", ["Staff login to manage customer orders", "No customer accounts"]],
    ["staff user accounts", ["Staff user accounts", "No customer accounts"]],
    // Photos that may not be downloaded next to another download.
    ["no photo downloads next to a price list", ["Portfolio z galerią zdjęć", "Cennik do pobrania w PDF", "Bez pobierania zdjęć"]],
    ["a gallery without photo downloads", ["Cennik do pobrania w PDF", "Galeria realizacji, bez pobierania zdjęć"]],
    ["no English photo downloads", ["Price list download (PDF)", "No photo downloads"]],
    ["no support chat next to a live chat", ["Live chat", "No support chat"]],
    ["no support forms next to a contact form", ["Contact form", "No support forms"]],
    ["a calculator without login", ["Customer accounts", "Price calculator without login"]],
    ["a public login exemption", ["Client portal with login", "No login for visitors"]],
  ])("is not raised for %s", (_, features) => {
    expect(conflicts(buildPlan(brief(features)))).toEqual([]);
  });

  it("is not raised for a ruled-out provider next to another one in constraints.mustUse", () => {
    expect(conflicts(buildPlan(brief(["Online donations", "No Stripe"], { constraints: { mustUse: ["PayU"] } })))).toEqual([]);
  });
});

describe("project-type-conflict", () => {
  it.each<[ProjectType, string, Tier]>([
    ["landing-page", "Online shop", "blocking"],
    ["marketing-site", "Sklep internetowy", "blocking"],
    ["portfolio", "Client login", "blocking"],
    ["blog-content", "Member accounts", "blocking"],
    ["landing-page", "Magic link login", "important"],
    // A bare login may be the header link to a product that runs elsewhere.
    ["marketing-site", "Login", "important"],
    ["landing-page", "Log in", "important"],
    ["marketing-site", "Logowanie", "important"],
    // A link that belongs to accounts built here.
    ["landing-page", "Customer login with password reset link", "important"],
    ["marketing-site", "Member registration with e-mail confirmation link", "important"],
    ["portfolio", "Client login (link in the main menu)", "important"],
    ["landing-page", "Strefa klienta z logowaniem, link w menu", "important"],
    ["landing-page", "Login with a link to reset the password", "important"],
    // Accounts named outside the link, or a link that is itself the login.
    ["landing-page", "User accounts, link to the terms", "important"],
    ["portfolio", "Client portal with download links and link sharing", "important"],
    ["marketing-site", "User accounts with login link", "important"],
    ["marketing-site", "Link to the terms and customer login", "important"],
    ["marketing-site", "Link to the terms - customer login", "important"],
    ["landing-page", "Customer accounts with a link to order history", "important"],
    ["marketing-site", "Login link sent by email", "important"],
    ["marketing-site", "Link do logowania wysyłany mailem", "important"],
    ["marketing-site", "Login link by e-mail", "important"],
    ["marketing-site", "Email login link", "important"],
    ["marketing-site", "SMS login link", "important"],
    ["marketing-site", "Login link to the app, sent by e-mail", "important"],
    ["marketing-site", "Login link we send to your e-mail", "important"],
    ["marketing-site", "Link do logowania przesyłany na adres e-mail", "important"],
    // Another audience or a narrower thing than a shop or accounts.
    ["marketing-site", "Staff login", "important"],
    ["marketing-site", "Logowanie dla pracowników", "important"],
    ["landing-page", "Online shop for partners", "important"],
  ])("is raised for an explicit %s with %s (%s)", (type, feature, tier) => {
    const plan = buildPlan(brief([feature], { type }));
    expect(conflicts(plan)).toEqual(["project-type-conflict"]);
    expectTier(plan, "project-type-conflict", tier);
  });

  it("blocks when other accounts stand next to a bare login", () => {
    const plan = buildPlan(brief(["Login", "Customer accounts"], { type: "landing-page" }));
    expectTier(plan, "project-type-conflict", "blocking");
  });

  it("says in the assumption that the type stays and the feature is built", () => {
    const plan = buildPlan(brief(["Staff login"], { type: "marketing-site" }));
    expect(gap(plan, "project-type-conflict")?.assumption).toBe(
      "The project stays a marketing-site, as given, and the plan also builds user-accounts, as the features are read. The client can correct either.",
    );
    expect(plan.profile).toMatchObject({ type: "marketing-site", capabilities: ["user-accounts"] });
  });

  it.each<[ProjectType | undefined, string]>([
    ["e-commerce", "Online shop"],
    ["web-application", "Online shop"],
    ["modernization", "Online shop"],
    ["web-application", "Client login"],
    [undefined, "Online shop"],
    ["landing-page", "Contact form"],
    ["portfolio", "Newsletter sign-up"],
    // A link to a login in another system builds no accounts.
    ["landing-page", "Login link to the app"],
    ["marketing-site", "Link do logowania do systemu zamówień"],
    ["marketing-site", "Link to customer login in our CRM"],
    ["marketing-site", "Link logowania do systemu"],
    ["marketing-site", "Odnośnik do panelu klienta"],
    ["portfolio", "Link to the customer portal"],
    ["portfolio", "Contact form, sign-in link"],
    // E-mail named next to the link, or as its target: the link is not sent by e-mail.
    ["marketing-site", "Login link to the client panel, e-mail contact"],
    ["marketing-site", "Contact by e-mail, login link to the app"],
    ["marketing-site", "Login link to the app, offers sent by e-mail"],
    ["marketing-site", "Link do logowania do poczty e-mail"],
    ["marketing-site", "Link to the e-mail login"],
  ])("is not raised for %s with %s", (type, feature) => {
    expect(conflicts(buildPlan(brief([feature], type ? { type } : {})))).toEqual([]);
  });
});

describe("must-use-conflict", () => {
  it.each<[string[], string]>([
    [["WordPress", "Drupal"], "CMS or site builder: WordPress, Drupal"],
    [["Wix", "WordPress"], "CMS or site builder: WordPress, Wix"],
    [["Shopify", "BigCommerce"], "commerce platform: Shopify, BigCommerce"],
    [["Next.js", "Astro"], "site framework: Next.js, Astro"],
    [["Django", "Laravel"], "server framework: Laravel, Django"],
    [["Next.js", "Astro", "Django"], "site framework: Next.js, Astro)"],
    [["WordPress CMS", "Drupal 10"], "CMS or site builder: WordPress, Drupal"],
    [["Astro front end", "Nuxt 3 with Django"], "site framework: Nuxt, Astro"],
    // One plain pair is enough, whatever the other entries say.
    [["WordPress", "Drupal", "Import from Joomla"], "CMS or site builder: WordPress, Drupal, Joomla"],
  ])("blocks for %j", (mustUse, layer) => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse } }));
    expect(conflicts(plan)).toEqual(["must-use-conflict"]);
    expectTier(plan, "must-use-conflict", "blocking");
    expect(gap(plan, "must-use-conflict")?.question).toContain(layer);
  });

  // An entry that says more than a platform name may not require that platform.
  it.each<[string[]]>([
    [["Shopify", "Product import from WooCommerce"]],
    [["WordPress", "Import of content from the current Wix site"]],
    [["Webflow", "Link to our existing WordPress blog"]],
    [["Shopify", "Import produktów z PrestaShop", "PayU"]],
    [["Migration from WordPress to Sanity"]],
    [["Migracja z WordPress na Webflow"]],
    [["Shopify", "Integration with Allegro and Shoper stock"]],
    [["Next.js or Astro"]],
    [["Shopify or WooCommerce"]],
    [["WordPress or Webflow"]],
    [["WordPress, not Wix"]],
  ])("asks without blocking for %j", (mustUse) => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse } }));
    expect(conflicts(plan)).toEqual(["must-use-conflict"]);
    expectTier(plan, "must-use-conflict", "important");
    expect(plan.readiness).toBe("ready-with-assumptions");
  });

  it.each<[string[]]>([
    [["WordPress", "WooCommerce"]],
    [["Astro frontend", "Django backend"]],
    [["Laravel API with a Nuxt front end"]],
    [["Next.js", "Nextjs"]],
    [["Magento", "Adobe Commerce"]],
    [["Shopify", "Sanity", "Next.js"]],
    [["Stripe", "Calendly"]],
  ])("is not raised for %j", (mustUse) => {
    expect(conflicts(buildPlan(brief(["Contact form"], { constraints: { mustUse } })))).toEqual([]);
  });
});

describe("preferred-stack-conflict", () => {
  it.each<[string, string[]]>([
    ["Astro", ["Next.js"]],
    ["Astro + Sanity", ["WordPress"]],
    ["Next.js with Shopify", ["Next.js", "BigCommerce"]],
    ["Next.js with Laravel", ["Django"]],
    ["Astro or Nuxt", ["Next.js"]],
    // The required platform is the one it rules out.
    ["Next.js, not WordPress", ["WordPress"]],
    ["Astro instead of WordPress", ["WordPress"]],
    ["Next.js zamiast WordPressa", ["WordPress"]],
    ["Next.js, never WordPress", ["WordPress"]],
    ["TypeScript, not Next.js", ["Next.js"]],
    // A tool, host or language refused with it does not hide that.
    ["Next.js, no WordPress, no PHP", ["WordPress"]],
    ["Next.js, no WordPress, no Tailwind", ["WordPress"]],
    ["Next.js, no WordPress, no Vercel", ["WordPress"]],
    ["Django, no PHP", ["Laravel"]],
    // Another framework, a library of another framework, and a CMS next to a required one.
    ["Remix", ["Next.js"]],
    ["Vue", ["Next.js"]],
    ["Next.js, Sanity or Strapi", ["Astro"]],
    ["Sanity and Tailwind CSS", ["Next.js", "WordPress"]],
    // A hosted site builder replaces the framework.
    ["Wix", ["Next.js"]],
    ["Webflow", ["Next.js"]],
    ["Squarespace", ["Astro"]],
    ["Next.js", ["Remix"]],
  ])("is raised for preferredStack %s with mustUse %j", (preferredStack, mustUse) => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { preferredStack, mustUse } }));
    expect(conflicts(plan)).toEqual(["preferred-stack-conflict"]);
    expectTier(plan, "preferred-stack-conflict", "blocking");
  });

  it.each<[string, string[], string]>([
    ["Shopify", ["Import products from WooCommerce", "Stripe"], "WooCommerce"],
    ["Webflow", ["Import of the blog posts from WordPress"], "WordPress"],
    ["WordPress", ["Integration with our existing Laravel CRM"], "Laravel"],
    ["Astro", ["Link to our Next.js customer app"], "Next.js"],
  ])("asks without blocking about preferredStack %s with mustUse %j", (preferredStack, mustUse, platform) => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { preferredStack, mustUse } }));
    expect(conflicts(plan)).toEqual(["preferred-stack-conflict"]);
    expectTier(plan, "preferred-stack-conflict", "important");
    expect(gap(plan, "preferred-stack-conflict")?.assumption).toContain(`constraints.mustUse may name ${platform} for something else`);
    expect(plan.readiness).toBe("ready-with-assumptions");
  });

  it("does not call a framework left out when only the CMS is", () => {
    const constraints = { preferredStack: "Sanity and Tailwind CSS", mustUse: ["Next.js", "WordPress"] };
    expect(gap(buildPlan(brief(["Contact form"], { constraints })), "preferred-stack-conflict")?.question).toBe(
      'The preferred stack ("Sanity and Tailwind CSS") leaves out WordPress, required by constraints.mustUse: which applies?',
    );
  });

  // A preferred stack that names no framework of its own is used with the required one.
  it.each<[string, string[], string, string]>([
    ["TypeScript and Tailwind CSS", ["Next.js"], "Next.js", "TypeScript"],
    ["TypeScript i Tailwind CSS", ["Astro"], "Astro", "TypeScript"],
    ["React", ["Next.js"], "Next.js", "TypeScript"],
    ["Vue or React", ["Next.js"], "Next.js", "TypeScript"],
    ["Tailwind CSS, no jQuery", ["Django"], "Django", "Python"],
    ["Our in-house framework", ["Next.js"], "Next.js", "TypeScript"],
    ["Tailwind CSS", ["Next.js", "Django"], "Next.js with Django", "TypeScript"],
    ["TypeScript and Tailwind CSS", ["Remix"], "Remix", "TypeScript"],
    ["React", ["Remix"], "Remix", "TypeScript"],
    ["Tailwind CSS", ["Hugo"], "Hugo", "Go"],
    ["TypeScript", ["Angular"], "Angular", "TypeScript"],
    // The required site builder is no other framework.
    ["Wix", ["Next.js", "Wix"], "Next.js", "TypeScript"],
    ["Wix", ["Django"], "Django", "TypeScript"],
  ])("asks about preferredStack %s with mustUse %j and uses both", (preferredStack, mustUse, framework, language) => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { preferredStack, mustUse } }));
    expect(conflicts(plan)).toEqual(["preferred-stack-conflict"]);
    expectTier(plan, "preferred-stack-conflict", "important");
    expect(gap(plan, "preferred-stack-conflict")?.assumption).toBe(
      `The plan uses ${framework}, required by constraints.mustUse, together with the preferred stack ("${preferredStack}"). The client can correct this.`,
    );
    expect(plan.stack.framework.startsWith(`${framework} + `)).toBe(true);
    expect(plan.stack.language).toContain(language);
    expect(plan.assumptions.some((entry) => entry.includes("preferred stack from the brief"))).toBe(false);
  });

  it.each<[string, string[]]>([
    ["Next.js 15", ["Next.js"]],
    ["nextjs", ["Next.js"]],
    ["Astro", ["WordPress"]],
    ["Astro + WordPress", ["WordPress"]],
    ["SvelteKit", []],
    ["Next.js", ["Shopify", "Stripe"]],
    // A front end and its back end, split across the two fields.
    ["Next.js front end", ["Django backend"]],
    ["Django backend", ["Next.js"]],
    ["React", ["Django"]],
    // Spellings the stack rules read as the required framework.
    ["Next", ["Next.js"]],
    ["next 14", ["Next.js"]],
    ["Next 14 App Router", ["Next.js"]],
    ["NuxtJS", ["Nuxt"]],
    ["Nuxt", ["NuxtJS"]],
    ["Svelte Kit", ["SvelteKit"]],
    // A platform it rules out fills no layer; one fitting alternative is enough.
    ["Next.js, not WordPress", ["Sanity"]],
    ["No WordPress", ["Next.js"]],
    ["Instead of WordPress use Nuxt", ["Nuxt"]],
    ["Zamiast WordPressa Next.js", ["Next.js"]],
    ["Next.js, Nuxt or Astro", ["Nuxt"]],
    ["WordPress or Astro", ["Astro"]],
    ["React with a FastAPI backend", ["Next.js"]],
    ["Next.js, Sanity or Strapi", ["Next.js", "Strapi"]],
    ["Next.js + Webflow", ["Next.js"]],
    ["WordPress or Webflow", ["Webflow"]],
    ["PHP and MySQL", ["WordPress"]],
  ])("is not raised for preferredStack %s with mustUse %j", (preferredStack, mustUse) => {
    expect(conflicts(buildPlan(brief(["Contact form"], { constraints: { preferredStack, mustUse } })))).toEqual([]);
  });
});

describe("a text that is not plain gives the rule-based plan and one question", () => {
  const SITE = ["News", "Contact form"];
  const SHOP = ["Online shop", "Stripe payments"];
  const plan = (preferredStack: string, mustUse: string[] = [], features = SITE): ProjectPlan =>
    buildPlan(brief(features, { constraints: { preferredStack, ...(mustUse.length > 0 ? { mustUse } : {}) } }));
  const unclear = (found: ProjectPlan, text: string): void => {
    expectTier(found, "preferred-stack-unclear", "important");
    expect(gap(found, "preferred-stack-unclear")?.assumption).toContain(`"${text}"`);
    expect(conflicts(found)).toEqual([]);
    expect(found.readiness).toBe("ready-with-assumptions");
  };
  /** What the plan recommends to build and to buy, without the alternatives and the client's own words. */
  const recommended = (found: ProjectPlan): string =>
    [
      /\b(?:no|not|bez|nie|over|to|instead)\b|\(/i.test(found.stack.framework) ? "" : found.stack.framework,
      found.stack.cms ?? "",
      found.stack.data ?? "",
      found.stack.hosting,
      ...found.dependencies.map((dependency) => dependency.reason),
    ].join(" | ");

  it.each([
    ["Currently on Wix", "WordPress", SITE],
    ["Our old site was on Joomla", "WordPress", SITE],
    ["Obecna strona działa na Joomla", "WordPress", SITE],
    ["Nothing proprietary such as Wix", "WordPress", SITE],
    ["We tried Wix and Squarespace, neither worked for us", "WordPress", SITE],
    ["Shopify is too expensive for us", "WooCommerce", SHOP],
    ["Sklep mamy teraz na Shoper", "WooCommerce", SHOP],
    ["Cheaper than Shopify", "WooCommerce", SHOP],
  ])('"%s" does not contradict a required %s', (text, required, features) => {
    const found = plan(text, [required], features);
    unclear(found, text);
    expect(`${found.stack.cms ?? ""} ${found.stack.data ?? ""}`).toContain(required);
  });

  it.each([
    ["Block theme, no paid WordPress plugins", "WordPress", SITE],
    ["Lekki motyw, bez płatnych wtyczek WordPressa", "WordPress", SITE],
    ["No WordPress page builders (Elementor, Divi)", "WordPress", SITE],
    ["No headless WordPress, a classic theme", "WordPress", SITE],
    ["We don't need a WordPress multisite", "WordPress", SITE],
    ["Custom theme, no paid Shopify apps", "Shopify", SHOP],
    ["Tailwind CSS, not the Next.js Pages Router", "Next.js", SITE],
  ])('"%s" refuses a part of the required %s, not the platform', (text, required, features) => {
    unclear(plan(text, [required], features), text);
  });

  it.each([
    // Only a part of the site moves.
    ["Replace the Shopify theme with Next.js", "Shopify", SHOP],
    ["Replace the Shopify front end with Next.js", "Shopify", SHOP],
    ["Move the blog from Shopify to WordPress", "Shopify", SHOP],
    ["From a Shopify theme to Next.js", "Shopify", SHOP],
    ["Replace Shopify with Next.js", "Shopify", SHOP],
    ["Zmiana motywu Shopify na Next.js", "Shopify", SHOP],
    ["Zamiana motywu WordPress na Astro", "WordPress", SITE],
    // A platform for a part of the site.
    ["WordPress only for the blog", "Webflow", SITE],
    ["WordPress tylko na blog", "Webflow", SITE],
    ["Tylko blog na WordPressie", "Webflow", SITE],
    ["Blog on WordPress", "Webflow", SITE],
    // An old site and a new one, and two wishes.
    ["Our site: WordPress. New site: Next.js", "Next.js", SITE],
    ["We like WordPress, but prefer Next.js", "Next.js", SITE],
    ["Strona na WordPressie, nowa w Next.js", "Next.js", SITE],
    // A refusal of the first or of all, and alternatives that fill different parts.
    ["Nie Shoper, WooCommerce lub PrestaShop", "WooCommerce", SHOP],
    ["Not Wix, WordPress or Drupal", "WordPress", SITE],
    ["Shopify or Wix", "Shopify", SHOP],
    ["Shopify or WordPress with WooCommerce", "Shopify", SHOP],
  ])('"%s" with a required %s is asked about and does not block', (text, required, features) => {
    const found = plan(text, [required], features);
    unclear(found, text);
    expect(`${found.stack.framework} ${found.stack.cms ?? ""} ${found.stack.data ?? ""}`).toContain(required);
  });

  it("a preferredStack that explains two required frameworks makes their conflict a question", () => {
    const found = plan("Astro for the site, Next.js for the app", ["Astro", "Next.js"]);
    expect(conflicts(found)).toEqual(["must-use-conflict"]);
    expectTier(found, "must-use-conflict", "important");
    expect(found.readiness).toBe("ready-with-assumptions");
    // A plain preferredStack, or one that names only one of them, explains nothing.
    for (const text of ["Astro", "Something like Astro"]) {
      expectTier(plan(text, ["Astro", "Next.js"]), "must-use-conflict", "blocking");
    }
  });

  it('"No migration away from Shopify" keeps a required Shopify, and refusing its paid apps keeps it recommended', () => {
    const kept = plan("No migration away from Shopify", ["Shopify"], SHOP);
    expect(conflicts(kept)).toEqual([]);
    expect(kept.stack.data).toContain("Shopify");
    const apps = plan("Standard theme, no paid Shopify apps", [], SHOP);
    unclear(apps, "Standard theme, no paid Shopify apps");
    expect(apps.stack.data).toContain("Shopify");
  });

  it.each<[string, string[], string[], RegExp]>([
    ["No Wix, Squarespace or Webflow", [], SITE, /Wix|Squarespace|Webflow/],
    ["Not WordPress, Joomla or Drupal", [], SITE, /WordPress|Joomla|Drupal/],
    ["Next.js, bez WordPress, Wix, Drupal", [], SITE, /WordPress|Wix|Drupal/],
    ["No WooCommerce, PrestaShop or Magento", [], SHOP, /WooCommerce|PrestaShop|Magento/],
    ["No page builders (Wix, Squarespace), we'd like Next.js", [], SITE, /Wix|Squarespace/],
    ["No Wix, Squarespace or Webflow", ["WordPress"], SITE, /Wix|Squarespace|Webflow/],
    ["Bez Wixa, Squarespace ani Webflow", ["WordPress"], SITE, /Wix|Squarespace|Webflow/],
    ["Not WooCommerce, PrestaShop or Magento", ["Shopify"], SHOP, /WooCommerce|PrestaShop|Magento/],
    ["No Astro, Nuxt or Gatsby", ["Next.js"], SITE, /Astro|Nuxt|Gatsby/],
    ["We prefer WordPress over Wix", [], SITE, /Wix/],
    ["We prefer Shopify to WooCommerce", [], SHOP, /WooCommerce/],
    ["Shopify (WooCommerce was too hard to maintain)", [], SHOP, /WooCommerce/],
    ["WordPress, but not with WooCommerce", [], SHOP, /WooCommerce/],
    ["WordPress, ale nie z WooCommerce", [], SHOP, /WooCommerce/],
    ["Shopify, not with WordPress", [], SHOP, /WordPress/],
    ["Next.js, not with WordPress", [], SITE, /WordPress/],
    ["Drupal instead of Nuxt", ["No Nuxt"], SITE, /Nuxt/],
    ["Not Nuxt", ["Integration with Nuxt"], SITE, /Nuxt/],
    ["No Shopify", ["Integration with Shopify"], SHOP, /Shopify/],
    ["Webflow, not Squarespace", ["Integration with Squarespace"], SITE, /Squarespace/],
  ])('"%s" with mustUse %j builds no platform it refuses and does not block', (text, mustUse, features, refused) => {
    const found = plan(text, mustUse, features);
    expect(found.readiness).toBe("ready-with-assumptions");
    expect(recommended(found)).not.toMatch(refused);
    for (const required of mustUse.filter((entry) => !refused.test(entry))) {
      expect(`${found.stack.framework} ${found.stack.cms ?? ""} ${found.stack.data ?? ""}`).toContain(required);
    }
  });

  it.each([
    [["Konta", "Kredyty", "Kontakt"]],
    [["Accounts", "Tax advice", "Payroll", "Contact form"]],
  ])("a bare page name in %j on a marketing site is asked about", (features) => {
    const found = buildPlan(brief(features, { type: "marketing-site" }));
    expectTier(found, "project-type-conflict", "important");
    expect(found.readiness).toBe("ready-with-assumptions");
  });

  const GIT_CMS = "Git-based CMS (Decap CMS / Keystatic) — free";
  const COMMERCE = "Commerce platform: Shopify Storefront API (managed) or Medusa (open-source, self-hosted)";
  const REQUIRED = (name: string): string =>
    `${name} (required by constraints.mustUse; headless or theme decided in the architecture workflow)`;
  const REQUIRED_SHOP = "Commerce platform: Shopify (required by constraints.mustUse)";
  // Framework, language, CMS and commerce platform as the plan had them before preferredStack was read beyond its framework.
  it.each<[string, string[], string[], { cms: string | null; data: string | null }]>([
    ["Our agency knows WordPress best", [], SITE, { cms: GIT_CMS, data: null }],
    ["Something like Webflow", [], SITE, { cms: GIT_CMS, data: null }],
    ["Similar to Wix but faster", [], SITE, { cms: GIT_CMS, data: null }],
    ["Easier to edit than WordPress", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress jest dla nas za trudny", [], SITE, { cms: GIT_CMS, data: null }],
    ["Mieliśmy złe doświadczenia z Joomla", ["WordPress"], SITE, { cms: REQUIRED("WordPress"), data: null }],
    ["Everything except Drupal", ["WordPress"], SITE, { cms: REQUIRED("WordPress"), data: null }],
    ["Cokolwiek poza Wix", [], SITE, { cms: GIT_CMS, data: null }],
    ["We are leaving Squarespace", [], SITE, { cms: GIT_CMS, data: null }],
    ["Odchodzimy od WordPressa", [], SITE, { cms: GIT_CMS, data: null }],
    ["Not WordPress, Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress, Webflow", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress if the budget allows", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress? Webflow?", [], SITE, { cms: GIT_CMS, data: null }],
    ["We'd rather not use Drupal", ["Drupal"], SITE, { cms: REQUIRED("Drupal"), data: null }],
    ["WordPress is not an option", [], SITE, { cms: GIT_CMS, data: null }],
    ["Bez wtyczek WordPressa", ["WordPress"], SITE, { cms: REQUIRED("WordPress"), data: null }],
    ["Imports articles from WordPress", [], SITE, { cms: GIT_CMS, data: null }],
    ["Shopify, WooCommerce", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify over WooCommerce any day", [], SHOP, { cms: null, data: COMMERCE }],
    ["Strona działa teraz na PrestaShop", [], SHOP, { cms: null, data: COMMERCE }],
    ["No Magento extensions", [], SHOP, { cms: null, data: COMMERCE }],
    ["WooCommerce was hard to maintain", [], SHOP, { cms: null, data: COMMERCE }],
    ["Replace the Shopify theme with Next.js", [], SHOP, { cms: null, data: COMMERCE }],
    ["Move our blog from Shopify to WordPress", [], SHOP, { cms: null, data: COMMERCE }],
    ["Przejście z motywu Shopify na Next.js", [], SHOP, { cms: null, data: COMMERCE }],
    ["WordPress only for the blog", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress blog, Next.js site", [], SITE, { cms: GIT_CMS, data: null }],
    ["Our site WordPress, new site Astro", [], SITE, { cms: GIT_CMS, data: null }],
    ["Nie Shoper, WooCommerce lub PrestaShop", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify or Wix", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify or WordPress with WooCommerce", [], SHOP, { cms: null, data: COMMERCE }],
    // Only a part or a use of the platform is refused: a required one stays, the others may be recommended.
    ["Next.js front end, no WordPress theme", ["WordPress as the CMS"], SITE, { cms: REQUIRED("WordPress"), data: null }],
    ["Next.js, no WordPress for the main site", ["Our existing WordPress"], SITE, { cms: REQUIRED("WordPress"), data: null }],
    ["Next.js, not WordPress because it is slow", ["WordPress as the CMS"], SITE, { cms: REQUIRED("WordPress"), data: null }],
    ["Next.js storefront, no Shopify theme", ["Shopify checkout"], SHOP, { cms: null, data: REQUIRED_SHOP }],
    ["Shopify with a Next.js front end, no Shopify theme", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify, no Shopify templates", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify, but not the Shopify blog", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js instead of a Shopify theme", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify, ale bez Shopify na blog", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, no Shopify for our blog", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, no Shopify for the front end", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify, no Shopify for content pages", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, no Shopify for the company blog", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, bez Shopify na firmowym blogu", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, no Shopify for landing pages", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, no Shopify for our IT blog", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify, no Shopify apps", [], SHOP, { cms: null, data: COMMERCE }],
    ["Standard theme, no Shopify app for our shop", [], SHOP, { cms: null, data: COMMERCE }],
    ["Shopify, bez Shopify aplikacji", [], SHOP, { cms: null, data: COMMERCE }],
    // Known limitation: the platform a person would read as refused may still be recommended, but the plan asks.
    ["Not Shopify, it is too expensive", [], SHOP, { cms: null, data: COMMERCE }],
    ["No Shopify for this project, too expensive", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, no Shopify for this project", [], SHOP, { cms: null, data: COMMERCE }],
    ["No Shopify for us, too expensive", [], SHOP, { cms: null, data: COMMERCE }],
    ["No Shopify for our shop please", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, no Shopify or WooCommerce for the shop", [], SHOP, { cms: null, data: COMMERCE }],
    ["Bez Shopify w tym projekcie", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js, nie Shopify na sklep", [], SHOP, { cms: null, data: COMMERCE }],
    ["No Shopify for our online shop", [], SHOP, { cms: null, data: COMMERCE }],
    // The wanted platform after a refused one is neither chosen nor excluded.
    ["Instead of WooCommerce, Shopify for this project", [], SHOP, { cms: null, data: COMMERCE }],
    ["Zamiast WooCommerce, Shopify na nasz sklep", [], SHOP, { cms: null, data: COMMERCE }],
    ["Zamiast WooCommerce Shopify w tym projekcie", [], SHOP, { cms: null, data: COMMERCE }],
    ["Not WooCommerce, Shopify", [], SHOP, { cms: null, data: COMMERCE }],
    ["Not Shopify, Medusa for our shop", [], SHOP, { cms: null, data: COMMERCE }],
    ["Instead of WordPress, Sanity for this project", [], SITE, { cms: GIT_CMS, data: null }],
    ["Not WordPress, Decap for our site", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js, no Shopify for this project", ["Existing Shopify store"], SHOP, { cms: null, data: REQUIRED_SHOP }],
    // "Any ... but" refuses what follows it.
    ["Any CMS but WordPress", [], SITE, { cms: GIT_CMS, data: null }],
    ["Any CMS, but WordPress please", ["Sanity"], SITE, { cms: REQUIRED("Sanity"), data: null }],
    ["Any framework but Angular", ["Next.js"], SITE, { cms: GIT_CMS, data: null }],
    ["Any hosted shop but Shopify", [], SHOP, { cms: null, data: COMMERCE }],
    // A move that does not say what is left.
    ["WordPress site, moving to Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["Strona na WordPressie, przejście na Next.js", ["Strapi"], SITE, { cms: REQUIRED("Strapi"), data: null }],
    ["Moving to Next.js (WordPress site)", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress + WooCommerce, switch to Next.js", [], SHOP, { cms: null, data: COMMERCE }],
    // A slash may mean "or".
    ["WordPress/Astro", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress / Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress / React / Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["Wix/React/Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js/React/Astro", [], SITE, { cms: GIT_CMS, data: null }],
    ["Symfony/Laravel with Sanity", [], SITE, { cms: GIT_CMS, data: null }],
    ["Rails/Django with Sanity", [], SITE, { cms: GIT_CMS, data: null }],
    ["Flask/Django with Sanity", [], SITE, { cms: GIT_CMS, data: null }],
    ["Symfony/Laravel", [], SITE, { cms: GIT_CMS, data: null }],
    ["Laravel/Vue with Sanity", [], SITE, { cms: GIT_CMS, data: null }],
    ["Webflow/React/Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress/Vue/Nuxt", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress/WooCommerce/Next.js", [], SHOP, { cms: null, data: COMMERCE }],
    ["WordPress/PHP/Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js (React) / WordPress", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress (PHP) / Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js / (WordPress)", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress and/or Next.js", [], SITE, { cms: GIT_CMS, data: null }],
    ["WordPress i/lub Astro", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js + Tailwind / WordPress", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js, Tailwind CSS / WordPress", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js and TypeScript / WordPress", [], SITE, { cms: GIT_CMS, data: null }],
    ["Next.js, no WordPress/Wix", [], SITE, { cms: GIT_CMS, data: null }],
    ["Shopify/Wix", [], SHOP, { cms: null, data: COMMERCE }],
    ["Next.js with Sanity/Strapi", [], SITE, { cms: GIT_CMS, data: null }],
  ])('"%s" with mustUse %j gives the plan of the rules and constraints.mustUse, and asks', (text, mustUse, features, expected) => {
    const found = plan(text, mustUse, features);
    unclear(found, text);
    expect(found.stack).toMatchObject({ framework: text, language: "TypeScript", ...expected });
  });
});

describe("i18n routing for a text that is not plain", () => {
  it.each([
    ["Not WordPress, Next.js", "next-intl"],
    ["WordPress/Astro", "Astro i18n"],
    ["Currently on Wix", "Currently on Wix's i18n routing"],
  ])('"%s" keeps the earlier routing line', (preferredStack, routing) => {
    const plan = buildPlan(brief(["Multilingual site"], { constraints: { preferredStack } }));
    expect(gap(plan, "preferred-stack-unclear")).toBeDefined();
    expect(plan.stack.rationale.join()).toContain(`Multilingual: i18n routing with ${routing}`);
  });
});

describe("a text that stays plain next to those", () => {
  it.each<[string, string | null, string | null]>([
    ["Vue/Nuxt", null, "Commerce platform: Shopify Storefront API (managed) or Medusa (open-source, self-hosted)"],
    ["WordPress / WooCommerce", "WordPress (the framework is the CMS)", "Commerce platform: WooCommerce (constraints.preferredStack)"],
    ["Move to Next.js with Shopify", null, "Commerce platform: Shopify (constraints.preferredStack)"],
  ])("must not regress: %s", (preferredStack, cms, data) => {
    const plan = buildPlan(brief(["Online shop"], { constraints: { preferredStack } }));
    expect(gap(plan, "preferred-stack-unclear")).toBeUndefined();
    expect(plan.stack).toMatchObject({ framework: preferredStack, cms, data });
  });

  it.each([
    ["React/Next.js with Sanity", "Sanity"],
    ["Next.js/React with Sanity", "Sanity"],
    ["React/Next.js, Sanity", "Sanity"],
    ["Vue/Nuxt with Storyblok", "Storyblok"],
    ["Vue / Nuxt + Strapi", "Strapi"],
    ["Next.js/TypeScript + Sanity", "Sanity"],
    ["Next.js with Sanity/Vercel", "Sanity"],
    ["Next.js (TypeScript/React) with Sanity", "Sanity"],
    ["React/Next.js + Shopify", "Commerce platform: Shopify"],
  ])("%s: the slash separates no two platforms to choose from", (preferredStack, chosen) => {
    const plan = buildPlan(brief([chosen.includes("Shopify") ? "Online shop" : "Blog"], { constraints: { preferredStack } }));
    expect(gap(plan, "preferred-stack-unclear")).toBeUndefined();
    expect(plan.stack.framework).toBe(preferredStack);
    expect([plan.stack.cms, plan.stack.data]).toContain(`${chosen} (constraints.preferredStack)`);
  });
});

describe("the time the conflict gaps take", () => {
  it("does not grow with the number of conflicting capabilities", { timeout: 120_000 }, () => {
    const refusals = Array.from(
      { length: 40 },
      (_, index) => `No online shop, no contact form, no blog, no booking, no newsletter, no search, no gallery, no map, no live chat ${index}`,
    );
    const required = ["Online shop", "Contact form", "Blog", "Online booking", "Newsletter", "Site search", "Photo gallery", "Map", "Live chat"];
    const time = (features: string[]): number => {
      const start = performance.now();
      expect(conflictsOf(brief(features))).toEqual(features === refusals ? [] : ["capability-conflict"]);
      return performance.now() - start;
    };
    time(refusals);
    const alone = time(refusals);
    // It was about eight times as long when every feature was read again for every conflicting capability.
    expect(time([...required, ...refusals])).toBeLessThan(4 * alone + 200);
  });
});

describe("domain and hosting gaps", () => {
  it("still asks for the domain when the hosting is given", () => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { hosting: "Netlify" } }));
    expect(gap(plan, "hosting")).toBeUndefined();
    expect(gap(plan, "domain")).toMatchObject({
      field: "business.domain",
      severity: "important",
      question: "Do you own a domain for the website, or should one be registered?",
    });
  });

  it("asks for the hosting when only the domain is given", () => {
    const plan = buildPlan(brief(["Contact form"], { business: { domain: "fabrikam.example" } }));
    expect(gap(plan, "domain")).toBeUndefined();
    expect(gap(plan, "hosting")?.assumption).toMatch(/static hosting/);
  });

  it.each(["fabrikam.wixsite.com", "facebook.com"])("still asks for the domain when it is given as the shared host %s", (domain) => {
    expect(gap(buildPlan(brief(["Contact form"], { business: { domain } })), "domain")?.severity).toBe("important");
  });

  it("asks for neither when both are given", () => {
    const plan = buildPlan(brief(["Contact form"], { business: { domain: "fabrikam.example" }, constraints: { hosting: "Netlify" } }));
    expect(gap(plan, "domain")).toBeUndefined();
    expect(gap(plan, "hosting")).toBeUndefined();
  });

  it("assumes the existing domain is reused when existingWebsite is given, also with the hosting given", () => {
    const plan = buildPlan(
      brief(["Contact form"], { business: { existingWebsite: "www.fabrikam.example" }, constraints: { hosting: "Netlify" } }),
    );
    expect(gap(plan, "domain")).toMatchObject({
      severity: "optional",
      question: "Is the current domain (www.fabrikam.example) kept for the new website?",
      assumption: "The existing domain www.fabrikam.example is reused.",
    });
    expect(plan.assumptions).toContain("domain: The existing domain www.fabrikam.example is reused.");
  });

  it.each([
    ["a social profile", "https://www.facebook.com/fabrikamclinic"],
    ["a site builder's free subdomain", "https://fabrikam.wixsite.com/clinic"],
    ["a builder subdomain at its root", "https://fabrikam.webflow.io"],
    ["a page below the root", "https://www.fabrikam.example/clinic"],
    ["an IP address", "http://192.168.0.1"],
    ["a local host", "http://localhost"],
  ])("asks for the domain when existingWebsite is %s", (_, existingWebsite) => {
    const plan = buildPlan(brief(["Contact form"], { business: { existingWebsite } }));
    const domain = gap(plan, "domain");
    expect(domain?.severity).toBe("important");
    expect(domain?.question).toContain("do you own a domain for the new website");
    expect(domain?.question).toContain(new URL(existingWebsite).hostname);
    expect(domain?.assumption).not.toMatch(/reused/);
  });

  it.each(["https://www.fabrikam.example/pl/", "https://www.fabrikam.example/en-GB", "https://www.fabrikam.example/index.html"])(
    "reads the start page %s as the client's own domain",
    (existingWebsite) => {
      expect(gap(buildPlan(brief(["Contact form"], { business: { existingWebsite } })), "domain")).toMatchObject({
        severity: "optional",
        question: "Is the current domain (www.fabrikam.example) kept for the new website?",
      });
    },
  );

  it("does not claim that a page below the start page is on someone else's domain", () => {
    const plan = buildPlan(brief(["Contact form"], { business: { existingWebsite: "https://www.fabrikam.example/clinic" } }));
    expect(gap(plan, "domain")?.question).toContain("may not be on a domain of its own");
    const shared = buildPlan(brief(["Contact form"], { business: { existingWebsite: "https://fabrikam.wixsite.com/pl/" } }));
    expect(gap(shared, "domain")?.severity).toBe("important");
  });

  it("assumes reuse of a described existing site's domain without a URL", () => {
    const plan = buildPlan(
      brief(["Contact form"], { project: { name: "Fabrikam", purpose: "Redesign of our current website" } }),
    );
    expect(plan.classification.hasExistingSite).toBe(true);
    expect(gap(plan, "domain")).toMatchObject({ severity: "important", assumption: "The existing domain is reused." });
  });

  it("validates business.domain", () => {
    const parse = (domain: string) => validateBrief({ ...brief(["Contact form"]), business: { domain } });
    const ok = parse("  Fabrikam.Example ");
    expect(ok.ok && ok.brief.business?.domain).toBe("fabrikam.example");
    for (const good of ["www.fabrikam-studio.example", "fabrikam.co.uk", "3d-fabrikam.example", "fabrikam.xn--p1ai"]) {
      const parsed = parse(good);
      expect(parsed.ok && parsed.brief.business?.domain, good).toBe(good);
    }
    for (const bad of [
      "https://fabrikam.example",
      "fabrikam",
      "fabrikam.example/shop",
      "fabrikam.example:8080",
      "user@fabrikam.example",
      "fab rikam.example",
      "",
      // IP addresses, also in the forms URL rewrites ("1.2" -> 1.0.0.2, "0x7f.1" -> 127.0.0.1).
      "1.2",
      "0x7f.1",
      "192.168.0.1",
      "example.123",
      // Labels must start and end with a letter or digit.
      "-fabrikam-.example",
      "-example-.com",
      "fabrikam.-example",
      // Invisible characters, which the URL parser drops, and a text over the length limit.
      "fabri\u200Bkam.example",
      "\u2060fabrikam.example",
      "fabri\u2060kam.example",
      `${"fabrikam.".repeat(300)}example`,
    ]) {
      expect(parse(bad).ok, bad).toBe(false);
    }
  });
});

/** Mulberry32: a small seeded PRNG, so every run checks the same cases. */
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One feature per capability that maps to that capability alone (e-commerce adds payments). */
const POSITIVE: Readonly<Record<Capability, string>> = {
  "contact-form": "Contact form",
  "e-commerce": "Online shop",
  payments: "Online payments",
  blog: "Blog",
  cms: "CMS for editing pages",
  booking: "Online booking",
  newsletter: "Newsletter sign-up",
  multilingual: "Multilingual site",
  "user-accounts": "User accounts",
  search: "Site search",
  analytics: "Analytics",
  gallery: "Photo gallery",
  maps: "Google Maps",
  "live-chat": "Live chat",
  "file-downloads": "PDF downloads",
};

/**
 * Features that negate only a part or qualifier of a capability ("No newsletter pop-ups"): they rule
 * nothing out, so a consistent brief may hold them next to the capability.
 */
const QUALIFIED: Readonly<Partial<Record<Capability, string>>> = {
  "e-commerce": "No shop discounts",
  "user-accounts": "No social login",
  newsletter: "No newsletter pop-ups",
  "live-chat": "No live chat bots",
  multilingual: "No English version",
  "contact-form": "No contact form spam",
  blog: "No blog comments",
  gallery: "No gallery captions",
  search: "No search ads",
  analytics: "No analytics cookies",
  maps: "No Google Maps tracking",
};

/** Features that rule out one capability each. */
const NEGATIVE: Readonly<Partial<Record<Capability, string>>> = {
  "e-commerce": "No online shop",
  payments: "No online payments",
  booking: "No online booking",
  "user-accounts": "No user accounts",
  newsletter: "No newsletter",
  "live-chat": "Without live chat",
  "contact-form": "No contact form",
};

const PLATFORMS = {
  framework: ["Next.js", "Astro", "Nuxt", "SvelteKit"],
  content: ["WordPress", "Sanity", "Strapi", "Wix"],
  commerce: ["Shopify", "WooCommerce", "Medusa"],
} as const;
type Layer = keyof typeof PLATFORMS;
const CONTENT_TYPES: readonly ProjectType[] = ["marketing-site", "landing-page", "portfolio", "blog-content"];

interface Draft {
  capabilities: Capability[];
  type: ProjectType | undefined;
  excluded: Capability[];
  /** Planned capabilities whose qualifier negation (QUALIFIED) the brief also holds. */
  qualified: Capability[];
  /** Whether a negation joins a feature that keeps another capability ("Contact form, no newsletter"). */
  mixed: boolean;
  platforms: Partial<Record<Layer, string>>;
  preferredStack: string | undefined;
}

function pick<T>(random: () => number, items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error("empty list");
  return item;
}

/** Capabilities the plan builds for a draft, as buildProfile derives them. */
function planned(draft: Draft): Set<Capability> {
  const set = new Set(draft.capabilities);
  if (set.has("e-commerce") || draft.type === "e-commerce") set.add("e-commerce").add("payments");
  if (draft.platforms.content !== undefined) set.add("cms");
  return set;
}

/** A random brief draft without any contradiction. */
function consistentDraft(random: () => number): Draft {
  const all = Object.keys(POSITIVE) as Capability[];
  const capabilities = all.filter(() => random() < 0.3);
  const typed = random() < 0.6;
  const accountsOrShop = capabilities.includes("e-commerce") || capabilities.includes("user-accounts");
  const types = PROJECT_TYPES.filter((type) => !accountsOrShop || !CONTENT_TYPES.includes(type));
  const platforms: Partial<Record<Layer, string>> = {};
  for (const layer of Object.keys(PLATFORMS) as Layer[]) {
    if (random() < 0.4) platforms[layer] = pick(random, PLATFORMS[layer]);
  }
  const draft: Draft = {
    capabilities,
    type: typed ? pick(random, types) : undefined,
    excluded: [],
    qualified: [],
    mixed: random() < 0.5,
    platforms,
    preferredStack: undefined,
  };
  const free = (Object.keys(NEGATIVE) as Capability[]).filter((capability) => !planned(draft).has(capability));
  draft.excluded = free.filter(() => random() < 0.3);
  draft.qualified = capabilities.filter((capability) => QUALIFIED[capability] !== undefined && random() < 0.3);
  const choice = random();
  if (choice < 0.3) draft.preferredStack = platforms.framework ?? pick(random, PLATFORMS.framework);
  else if (choice < 0.4 && platforms.framework !== undefined) draft.preferredStack = `${platforms.framework} 5`;
  return draft;
}

/** Capabilities whose feature may carry another capability's negation: a booking or shop feature waives payments and accounts as a manner. */
const HOSTS: readonly Capability[] = (Object.keys(POSITIVE) as Capability[]).filter(
  (capability) => capability !== "booking" && capability !== "e-commerce",
);

function toBrief(draft: Draft): ProjectBrief {
  // With `mixed`, each negation joins the feature of a distinct planned capability, when one is left.
  const hosts = draft.mixed ? draft.capabilities.filter((capability) => HOSTS.includes(capability)) : [];
  const joined = new Map<Capability, string>();
  const negations: string[] = [];
  for (const capability of draft.excluded) {
    const negative = NEGATIVE[capability] ?? "";
    const host = hosts.find((entry) => entry !== capability && !joined.has(entry));
    if (host === undefined) negations.push(negative);
    else joined.set(host, `${POSITIVE[host]}, ${negative.charAt(0).toLowerCase()}${negative.slice(1)}`);
  }
  const features = [
    ...draft.capabilities.map((capability) => joined.get(capability) ?? POSITIVE[capability]),
    ...negations,
    ...draft.qualified.map((capability) => QUALIFIED[capability] ?? ""),
  ];
  const mustUse = Object.values(draft.platforms);
  return brief(features.length > 0 ? features : ["About us"], {
    ...(draft.type ? { type: draft.type } : {}),
    constraints: {
      ...(mustUse.length > 0 ? { mustUse } : {}),
      ...(draft.preferredStack !== undefined ? { preferredStack: draft.preferredStack } : {}),
    },
  });
}

/** The NEGATIVE features in Polish. */
const NEGATIVE_PL: typeof NEGATIVE = {
  "e-commerce": "Bez sklepu internetowego",
  payments: "Bez płatności online",
  booking: "Bez rezerwacji online",
  "user-accounts": "Bez kont użytkowników",
  newsletter: "Bez newslettera",
  "live-chat": "Bez czatu na żywo",
  "contact-form": "Bez formularza kontaktowego",
};
/** Wording that limits an exclusion or a requirement to a time, a place, an audience, a part or a manner. */
const LIMITS: Readonly<Record<"en" | "pl", ReadonlyArray<(text: string) => string>>> = {
  en: [
    (text) => `${text} for now`,
    (text) => `${text} in the first phase`,
    (text) => `${text} on the home page`,
    (text) => `${text} for partners`,
    (text) => `${text} at the reception desk`,
    (text) => `Staff area: ${text}`,
    (text) => `Campaign page, ${text}`,
    (text) => `${text} (mobile version)`,
  ],
  pl: [
    (text) => `${text} na razie`,
    (text) => `${text} w pierwszym etapie`,
    (text) => `${text} na stronie głównej`,
    (text) => `${text} dla partnerów`,
    (text) => `${text} w recepcji`,
    (text) => `Strefa pracownika: ${text}`,
    (text) => `Strona kampanii, ${text}`,
    (text) => `${text} (wersja mobilna)`,
  ],
};

/**
 * A consistent draft with limiting wording: exclusions of planned capabilities limited to a part of
 * the site, limited requirements next to a plain exclusion, a staff login on a content site, an import
 * from another platform than the required one and a preferred stack that names only tools. It may raise a question, never a blocking one.
 */
function limitedBrief(random: () => number): ProjectBrief {
  const draft = consistentDraft(random);
  if (draft.platforms.framework !== undefined && random() < 0.5) {
    draft.preferredStack = pick(random, ["TypeScript and Tailwind CSS", "Tailwind CSS i TypeScript", "Sass", "Our own components"]);
  }
  const extra: string[] = [];
  for (const capability of Object.keys(NEGATIVE) as Capability[]) {
    if (random() < 0.5) continue;
    const language = pick(random, ["en", "pl"] as const);
    const limit = pick(random, LIMITS[language]);
    if (planned(draft).has(capability)) {
      extra.push(limit((language === "en" ? NEGATIVE : NEGATIVE_PL)[capability] ?? ""));
    } else if (draft.excluded.includes(capability)) {
      extra.push(pick(random, LIMITS.en)(POSITIVE[capability]));
    }
  }
  if (draft.type !== undefined && CONTENT_TYPES.includes(draft.type)) extra.push("Staff login to the admin panel");
  const planBrief = toBrief(draft);
  const source = PLATFORMS.commerce.find((name) => name !== draft.platforms.commerce);
  const imports = random() < 0.3 ? [`Product import from ${source ?? ""}`] : [];
  const mustUse = [...(planBrief.constraints?.mustUse ?? []), ...imports];
  return {
    ...planBrief,
    features: [...planBrief.features, ...extra],
    constraints: { ...planBrief.constraints, ...(mustUse.length > 0 ? { mustUse } : {}) },
  };
}

/** Inject one contradiction into a consistent draft; returns the conflict gap it must give. */
function contradict(random: () => number, draft: Draft): string {
  const kinds = ["capability-conflict", "project-type-conflict", "must-use-conflict", "preferred-stack-conflict"] as const;
  const kind = pick(random, kinds);
  switch (kind) {
    case "capability-conflict": {
      const capability = pick(random, Object.keys(NEGATIVE) as Capability[]);
      // Required by a feature of its own (a shop alone does not say that it takes payments online).
      if (!draft.capabilities.includes(capability)) draft.capabilities.push(capability);
      // Adding a shop to a content type would also contradict the type.
      if (draft.type !== undefined && CONTENT_TYPES.includes(draft.type)) draft.type = undefined;
      draft.excluded = [...draft.excluded.filter((entry) => planned(draft).has(entry) === false), capability];
      return kind;
    }
    case "project-type-conflict": {
      draft.type = pick(random, CONTENT_TYPES);
      draft.capabilities.push(pick(random, ["e-commerce", "user-accounts"] as const));
      draft.excluded = draft.excluded.filter((entry) => !planned(draft).has(entry));
      return kind;
    }
    case "must-use-conflict": {
      const layer = pick(random, Object.keys(PLATFORMS) as Layer[]);
      const [first, second] = [...PLATFORMS[layer]].sort(() => random() - 0.5);
      draft.platforms[layer] = `${first ?? ""}, ${second ?? ""}`;
      draft.preferredStack = undefined;
      return kind;
    }
    case "preferred-stack-conflict": {
      const [required, preferred] = [...PLATFORMS.framework].sort(() => random() - 0.5);
      draft.platforms.framework = required;
      draft.preferredStack = preferred;
      return kind;
    }
  }
}

/** mustUse entries: a layer holding "A, B" is split into two entries. */
function expandMustUse(planBrief: ProjectBrief): ProjectBrief {
  const mustUse = planBrief.constraints?.mustUse?.flatMap((entry) => entry.split(", "));
  return mustUse ? { ...planBrief, constraints: { ...planBrief.constraints, mustUse } } : planBrief;
}

describe("conflict gap conditions (seeded property test)", () => {
  it("builds on features that mean what the generator assumes", () => {
    for (const [capability, feature] of Object.entries(POSITIVE)) {
      const expected = capability === "e-commerce" ? ["e-commerce", "payments"] : [capability];
      expect(normalizeFeatures([feature])[0]?.capabilities, feature).toEqual(expected);
    }
    for (const [capability, feature] of Object.entries(NEGATIVE)) {
      expect(excludedCapabilities(normalizeFeatures([feature])), feature).toEqual([capability]);
    }
    for (const feature of Object.values(QUALIFIED)) {
      expect(normalizeFeatures([feature])[0]?.capabilities, feature).toEqual([]);
      expect(excludedCapabilities(normalizeFeatures([feature])), feature).toEqual([]);
    }
  });

  it("never gives a conflict gap for briefs without a contradiction", { timeout: 120_000 }, () => {
    const random = prng(0x003);
    for (let run = 0; run < 300; run++) {
      const draft = consistentDraft(random);
      const planBrief = toBrief(draft);
      expect(conflictsOf(planBrief), JSON.stringify(planBrief)).toEqual([]);
    }
  });

  it("never blocks a consistent brief that holds limiting wording", { timeout: 120_000 }, () => {
    const random = prng(0x3e1);
    const asked = new Set<string>();
    for (let run = 0; run < 400; run++) {
      const planBrief = limitedBrief(random);
      for (const found of conflictGapsOf(planBrief)) {
        expect(found.severity, `${found.question} ${JSON.stringify(planBrief)}`).toBe("important");
        expect(found.assumption).toBeTruthy();
        asked.add(found.id);
      }
    }
    // The generator does reach the uncertain tier of every kind.
    expect([...asked].sort()).toEqual([...CONFLICT_IDS].sort());
  });

  it("gives exactly the conflict gap of one injected contradiction", { timeout: 120_000 }, () => {
    const random = prng(0x043);
    for (let run = 0; run < 300; run++) {
      const draft = consistentDraft(random);
      const expected = contradict(random, draft);
      const planBrief = expandMustUse(toBrief(draft));
      const found = conflictGapsOf(planBrief);
      expect(found.map((entry) => entry.id), JSON.stringify(planBrief)).toEqual([expected]);
      // Joined to another feature ("Blog, no user accounts"), an exclusion may say how that feature works.
      if (!draft.mixed) expect(found[0]?.severity, JSON.stringify(planBrief)).toBe("blocking");
    }
  });
});
