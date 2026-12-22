/**
 * Requirement conflicts (Stage I Part I P11, NX-AUD-003) and the domain/hosting split (NX-AUD-043).
 *
 * A brief whose requirements contradict each other must not come out ready-with-assumptions: each
 * contradiction is a blocking gap with a question and no assumption. The fixture
 * tests/fixtures/contradictory-brief.yaml (fictional data) holds one of each kind; no example brief
 * holds any. A seeded property test checks the gap conditions both ways: briefs built without a
 * contradiction never get a conflict gap, and one injected contradiction gives exactly its gap.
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
import type { Capability, ProjectPlan, ProjectType } from "../src/types.js";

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
  const validated = validateBrief(input);
  if (!validated.ok) throw new Error(validated.pretty);
  const planBrief = validated.brief;
  const features = normalizeFeatures(planBrief.features);
  const capabilities = collectCapabilities(features);
  const classification = classifyProject(planBrief, capabilities);
  const { locales } = resolveLocales(planBrief, capabilities);
  const profile = buildProfile(planBrief, classification, features, locales, constraintCapabilities(planBrief));
  return analyzeGaps(planBrief, profile, classification)
    .filter((gap) => CONFLICT_IDS.includes(gap.id))
    .map((gap) => gap.id);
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
  it.each<[string, string[], Partial<ProjectBrief> & { type?: ProjectType }]>([
    ["a feature", ["Online shop", "No online shop"], {}],
    ["Polish wording", ["Sklep internetowy", "Bez sklepu internetowego"], {}],
    ["project.type e-commerce", ["Product pages", "Bez sklepu"], { type: "e-commerce" }],
    ["constraints.mustUse", ["Contact form", "No online payments"], { constraints: { mustUse: ["Stripe"] } }],
    ["a later feature", ["No user accounts", "Member login"], {}],
    ["a feature that keeps another capability", ["Newsletter sign-up", "Contact form, no newsletter"], {}],
    ["a shop feature that rules out the newsletter", ["Newsletter sign-up", "Online shop with product catalogue and cart, no newsletter"], {}],
    ["a feature with a break word", ["Online shop with checkout", "Blog but no online shop"], {}],
    ["Polish genitive accounts", ["Bez kont użytkowników", "Konta użytkowników"], {}],
    ["a Polish client zone", ["Client zone with login", "Bez strefy klienta"], {}],
    ["Polish translations", ["Bez tłumaczeń", "Strona w dwóch językach"], {}],
    ["a customer login next to a staff login", ["Staff login", "Customer login", "No customer accounts"], {}],
    // The whole site without accounts, however it is described.
    ["a simple website", ["Simple company website without user accounts", "Customer accounts"], {}],
    ["a modern website", ["Modern website without login", "Client portal with login"], {}],
    ["a Polish company website", ["Prosta strona firmowa bez logowania", "Panel klienta z logowaniem"], {}],
    ["a landing page", ["Landing page without registration", "Customer login"], {}],
    ["a clinic website", ["Website for our clinic without user accounts", "Patient portal with login"], {}],
    // A time or an emphasis does not narrow the negation.
    ["for now", ["Online shop", "No online shop for now"], {}],
    ["na razie", ["Sklep internetowy", "Bez sklepu na razie"], {}],
    ["na start", ["Sklep internetowy", "Bez sklepu na start"], {}],
    ["na tym etapie", ["Sklep internetowy", "Bez sklepu na tym etapie"], {}],
    ["na razie (payments)", ["Płatności online kartą", "Bez płatności online na razie"], {}],
    ["na początek", ["Zapis na newsletter", "Bez newslettera na początek"], {}],
    ["for the moment", ["Live chat", "No live chat for the moment"], {}],
    ["of any kind", ["Contact form", "No contact form of any kind"], {}],
    ["on this website", ["Customer accounts", "No customer accounts on this website"], {}],
    ["for patients", ["Patient portal with login", "No accounts for patients"], {}],
    // Staff wording next to the visitors' accounts in one feature.
    ["customer accounts and an admin panel", ["Customer accounts and admin panel", "No customer accounts"], {}],
    ["a customer login with an admin panel", ["Customer login with an admin panel", "No customer accounts"], {}],
    ["customer accounts managed by staff", ["Customer accounts managed by our staff", "No customer accounts"], {}],
    ["Polish customer accounts and an admin panel", ["Konta klientów i panel administratora", "Bez kont klientów"], {}],
    ["a login for staff and customers", ["Login for staff and customers", "No customer accounts"], {}],
    ["a Polish login for staff and customers", ["Logowanie dla zespołu i klientów", "Bez kont klientów"], {}],
    ["user accounts and an admin panel", ["User accounts and admin panel", "No user accounts"], {}],
    ["a preferred CMS", ["Contact form", "No CMS"], { constraints: { preferredStack: "Next.js + Sanity" } }],
  ])("is raised when %s requires what a feature rules out", (_, features, extra) => {
    expect(conflicts(buildPlan(brief(features, extra)))).toContain("capability-conflict");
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
  it.each<[ProjectType, string]>([
    ["landing-page", "Online shop"],
    ["marketing-site", "Sklep internetowy"],
    ["portfolio", "Client login"],
    ["blog-content", "Member accounts"],
    ["landing-page", "Magic link login"],
    // A link that belongs to accounts built here.
    ["landing-page", "Customer login with password reset link"],
    ["marketing-site", "Member registration with e-mail confirmation link"],
    ["portfolio", "Client login (link in the main menu)"],
    ["landing-page", "Strefa klienta z logowaniem, link w menu"],
    ["landing-page", "Login with a link to reset the password"],
  ])("is raised for an explicit %s with %s", (type, feature) => {
    expect(conflicts(buildPlan(brief([feature], { type })))).toEqual(["project-type-conflict"]);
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
  ])("is raised for %j", (mustUse, layer) => {
    const plan = buildPlan(brief(["Contact form"], { constraints: { mustUse } }));
    expect(conflicts(plan)).toEqual(["must-use-conflict"]);
    expect(gap(plan, "must-use-conflict")?.question).toContain(layer);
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
    ["React", ["Next.js"]],
    ["Astro + Sanity", ["WordPress"]],
    ["Next.js with Shopify", ["Next.js", "BigCommerce"]],
    ["Next.js with Laravel", ["Django"]],
    ["Astro or Nuxt", ["Next.js"]],
    // The required platform is the one it rules out.
    ["Next.js, not WordPress", ["WordPress"]],
    ["Astro instead of WordPress", ["WordPress"]],
    ["Next.js zamiast WordPressa", ["WordPress"]],
    ["Next.js, never WordPress", ["WordPress"]],
  ])("is raised for preferredStack %s with mustUse %j", (preferredStack, mustUse) => {
    expect(conflicts(buildPlan(brief(["Contact form"], { constraints: { preferredStack, mustUse } })))).toEqual([
      "preferred-stack-conflict",
    ]);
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
  ])("is not raised for preferredStack %s with mustUse %j", (preferredStack, mustUse) => {
    expect(conflicts(buildPlan(brief(["Contact form"], { constraints: { preferredStack, mustUse } })))).toEqual([]);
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
  payments: "Online donations",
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

/** Inject one contradiction into a consistent draft; returns the conflict gap it must give. */
function contradict(random: () => number, draft: Draft): string {
  const kinds = ["capability-conflict", "project-type-conflict", "must-use-conflict", "preferred-stack-conflict"] as const;
  const kind = pick(random, kinds);
  switch (kind) {
    case "capability-conflict": {
      const capability = pick(random, Object.keys(NEGATIVE) as Capability[]);
      if (!planned(draft).has(capability)) draft.capabilities.push(capability);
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

  it("gives exactly the conflict gap of one injected contradiction", { timeout: 120_000 }, () => {
    const random = prng(0x043);
    for (let run = 0; run < 300; run++) {
      const draft = consistentDraft(random);
      const expected = contradict(random, draft);
      const planBrief = expandMustUse(toBrief(draft));
      expect(conflictsOf(planBrief), JSON.stringify(planBrief)).toEqual([expected]);
    }
  });
});
