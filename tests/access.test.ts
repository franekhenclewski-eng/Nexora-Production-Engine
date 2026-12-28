/**
 * Who may see the site and whether search engines may list it (Stage II Part III, P8, the plan): which wordings close something,
 * which are only asked about and which are not concerned, and what a whole plan makes of them. A generated project does not follow
 * `access` yet, so nothing here is about one.
 */
import { describe, expect, it } from "vitest";
import { accessOf, leftOutOfSearch } from "../src/analysis/access-wording.js";
import { readAccess } from "../src/analysis/access.js";
import { normalizeFeatures } from "../src/analysis/features.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan, readPlan, renderPlanMarkdown } from "../src/index.js";
import { verifyPlan } from "../src/plan/verify.js";
import type { PageAccess, ProjectPlan } from "../src/types.js";

const brief = (features: string[], more: Partial<Omit<ProjectBrief, "project">> & { project?: Partial<ProjectBrief["project"]> } = {}): ProjectBrief => ({
  goals: { primaryOutcome: "People find what they need" },
  audience: { primary: "Everybody who is concerned" },
  ...more,
  project: { name: "Studio", purpose: "Company website", ...more.project },
  features,
});
/** The plan as a reader of its JSON has it, which the engine reads and verifies. */
const planOf = (...of: Parameters<typeof brief>): ProjectPlan => {
  const plan = JSON.parse(JSON.stringify(buildPlan(brief(...of)))) as ProjectPlan;
  expect(verifyPlan(plan)).toEqual({ ok: true, plan });
  return plan;
};
const reading = (wording: string) => readAccess(brief([wording]), normalizeFeatures([wording]));
const accessOfPages = (plan: ProjectPlan): Record<string, PageAccess> => Object.fromEntries(plan.site.pages.map(({ id, access }) => [id, access]));
const gap = (plan: ProjectPlan, id = "site-access") => plan.gaps.find((one) => one.id === id);
const has = (plan: ProjectPlan, dependency: string): boolean => plan.dependencies.some(({ id }) => id === dependency);

const SITE_GUESTS = [
  ...["Strona na hasło", "Password protected", "Password-protected site", "Cała strona chroniona hasłem", "Only guests with the password can see the site"],
  ...["Dostęp do strony po podaniu hasła", "Strona weselna tylko dla gości", "Private, only for the family", "Tylko dla rodziny"],
  ...["Only people with the link can see it", "Strona widoczna tylko dla osób z linkiem", "Strona ma być prywatna", "Make the website private"],
  ...["Nikt obcy nie może wejść na stronę", "No access without a password", "Strona nie może być publiczna", "The site is private"],
  ...["Password protected wedding website", "Nobody else can see the site", "We do not want the site to be public", "Nie chcemy, żeby strona była publiczna"],
  ...["Site locked with a password", "Hasło dla gości weselnych", "Invitation only website", "Strona tylko z zaproszeniem", "Strona na hasło, bez reklam"],
  ...["No shop, password-protected site"],
];
const SITE_ACCOUNTS = [
  ...["Access only for invited investors", "Tylko dla pracowników", "Only for employees", "Employees only", "Members only", "Intranet dla pracowników"],
  ...["Company intranet", "Dostęp tylko z sieci szpitala", "Only reachable from our network", "Wewnętrzny portal firmy"],
  ...["Widoczna tylko dla mieszkańców wspólnoty", "Serwis dostępny wyłącznie dla członków izby", "Extranet for suppliers"],
  ...["Strona tylko dla członków klubu tenisowego", "Extranet", "Only logged in users can see the site", "Strona dostępna tylko po zalogowaniu"],
  ...["Internal website for staff", "Tylko dla zarejestrowanych użytkowników", "Only for employees, no newsletter", "Tylko dla pracowników, bez bloga"],
];
const PART_GUESTS = [
  ...["Galerie klientów chronione hasłem", "Password-protected client galleries", "Galeria zdjęć dostępna tylko dla rodziców"],
  ...["Photo gallery only for wedding guests", "Dokumenty na hasło dla rodziców", "Hidden wholesale price list", "Ukryta galeria z sesji"],
  ...["Private album for grandparents", "Photos for the family, not public", "Zdjęcia niepubliczne, na kod", "PIN-protected guest book"],
  ...["Zdjęcia z wesela tylko dla gości", "Password protected page for dealers", "Bez hasła nikt nie zobaczy zdjęć z wesela", "Private client galleries"],
  ...["Strefa rodzica na hasło", "Zdjęcia dzieci tylko dla rodziców", "Unlisted page for the press", "Access code for the gallery"],
];
const PART_ACCOUNTS = [
  ...["Cennik hurtowy tylko dla dealerów", "Price list visible only to dealers", "Protokoły tylko dla członków", "Minutes for members only", "Strefa pracownika"],
  ...["Staff area with rotas", "Uchwały widoczne tylko dla członków wspólnoty", "Materials only for registered students"],
  ...["Nagrania tylko dla abonentów i klubowiczów", "Client-only galleries", "Only our volunteers should see the rota"],
  ...["Members only area with minutes and documents", "Strefa klienta tylko dla zalogowanych", "Cennik widoczny po zalogowaniu", "Login required to view prices"],
  ...["Dokumenty tylko dla mieszkańców", "Partner-only documentation", "Technical data sheets for registered dealers only", "Data room for investors"],
  ...["Wyniki badań tylko dla pacjentów", "Exam results only for students"],
];
const DOUBTFUL = [
  ...["Parking tylko dla gości hotelu", "Pool only for hotel guests", "Rabaty tylko dla klubowiczów", "Discounts only for members", "Portal mieszkańca"],
  ...["Zamknięta grupa rodziców", "Confidential case studies", "Dziennik szkolny tylko dla rodziców", "Wdrożenia intranetów", "Intranet solutions"],
  ...["Strefa spa tylko dla gości hotelu", "Lounge area only for members", "Baza wiedzy dla pracowników", "Dostęp po podaniu kodu", "Entry with a code"],
  ...["Hasło na stronie, żeby nikt obcy nie oglądał zdjęć"],
];
const NOT_LISTED = [
  ...["Strona niewidoczna dla wyszukiwarek", "Not to be found by search engines", "Hidden from Google", "Nie ma być widoczna w Google", "Nie indeksować"],
  ...["noindex", "Please keep it out of Google", "Strona ukryta przed wyszukiwarkami", "The site should not appear in search results of Google"],
  ...["Bez indeksowania", "Do not index", "Nie chcemy być w Google", "Block search engines", "Nie pokazywać strony w wyszukiwarkach"],
  ...["Hide the site from search engines", "Keep the website off Google", "Zablokować indeksowanie", "Nie chcemy, żeby strona była w Google"],
];
const NOT_CONCERNED = [
  ...["Private kindergarten", "Polityka prywatności", "Private messages", "Password reset", "Resetowanie hasła", "Password manager for companies"],
  ...["Prywatna klinika", "Prywatne wizyty", "Prywatna praktyka", "Private lessons", "Private dining room", "Private banking", "Informacje dla gości hotelu"],
  ...["Information for parents", "Oferta dla pracowników budowlanych", "Members of our team", "Dla członków i sympatyków", "Tylko dla dorosłych"],
  ...["Courses only for women", "Not only for members", "Nie tylko dla członków", "Bez hasła", "No password needed"],
  ...["Test version behind a password before launch", "Wersja testowa na hasło przed publikacją", "Rabat na hasło Wiosna", "Nasze hasło: jakość"],
  ...["Hidden gems of the region", "Prywatna galeria sztuki", "Limited edition prints", "Reserved parking", "Only local ingredients", "Internal medicine"],
  ...["Medycyna wewnętrzna", "Drzwi wewnętrzne", "Closed on Mondays", "Sekretariat szkoły", "Private events", "Imprezy zamknięte", "Member login"],
  ...["Logowanie i konto kursanta", "Widoczność w Google", "Visible in Google", "Wyszukiwarka", "Site search", "Wyszukiwarka produktów"],
  ...["We are not found on Google", "Nie jesteśmy widoczni w Google", "Bez wyszukiwarki", "No search", "Search engine optimisation", "Nie tylko Google"],
  ...["Search with an index of authors", "Indeks nazwisk", "No intranet", "Online shop, no members area", "Contact form, no intranet"],
  ...["Strona prywatnej kliniki", "Private school website", "Galeria zamknięta w poniedziałki", "Only local produce for our guests"],
  ...["Accessible for disabled visitors", "Strona dostępna dla niepełnosprawnych", "Dostępna dla wszystkich klientów", "Rabat na kod dla klientów"],
  ...["Self check-in with a PIN code", "Wi-Fi password for guests", "Kod dostępu do drzwi", "Not open on public holidays", "Google Analytics"],
  ...["Nie używać Google Analytics", "No Google Maps", "Our current site does not appear in Google", "Obecna strona nie jest widoczna w Google"],
  ...["Link do intranetu", "Link to our trade portal", "Private hospital", "Prywatne przedszkole Tęcza", "Sauna prywatna na wyłączność"],
  ...["Information for members", "For investors", "Internal combustion engines", "Zamknięte osiedle", "Hidden object game", "Security systems with PIN codes"],
  ...["Zamki na kod", "Good position in Google", "Pozycjonowanie w Google", "Free delivery only for orders over 200", "Only cash payments"],
  ...["Reserved seating for families", "Tylko naturalne składniki dla naszych klientów", "Hall for closed company parties", "Bez pozycjonowania w Google"],
];

describe("the wordings", () => {
  it.each(SITE_GUESTS)("%s: the whole site behind one password", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: "guests", indexing: "refused", doubtful: [] });
  });
  it.each(SITE_ACCOUNTS)("%s: the whole site behind accounts", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: "accounts", indexing: "refused", doubtful: [] });
  });
  it.each(PART_GUESTS)("%s: a part behind one password", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, parts: new Map([[wording, "guests"]]), indexing: "allowed" });
  });
  it.each(PART_ACCOUNTS)("%s: a part behind accounts", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, parts: new Map([[wording, "accounts"]]), indexing: "allowed" });
  });
  it.each(DOUBTFUL)("%s: closes nothing and is asked about", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, parts: new Map(), indexing: "allowed", read: [], doubtful: [`"${wording}"`] });
  });
  it.each(NOT_LISTED)("%s: keeps search engines away and closes nothing", (wording) => {
    const { access, features } = reading(wording);
    expect(access).toMatchObject({ site: null, parts: new Map(), indexing: "refused", read: [], doubtful: [] });
    expect(features).toEqual([{ source: wording, capabilities: [], standardPage: true, custom: false }]);
  });
  it.each(NOT_CONCERNED)("%s: is about something else", (wording) => {
    const features = normalizeFeatures([wording]);
    const read = readAccess(brief([wording]), features);
    expect(read.access).toMatchObject({ site: null, parts: new Map(), indexing: "allowed", read: [], doubtful: [], partlyListed: [] });
    expect(read.features).toEqual(features);
  });

  it("takes as long as the text is", () => {
    const time = (length: number): number => {
      const texts = ["only for ", "strona nie ma byc ", "private ", "not public ", "nobody except ", "hidden from google "].map((unit) => unit.repeat(length / unit.length));
      const start = performance.now();
      for (const text of texts) leftOutOfSearch(accessOf(text) === undefined ? text : `${text} `);
      return performance.now() - start;
    };
    time(2_000);
    // Four times the text: about four times the time, where a pattern that goes back would take sixteen times or more.
    expect(time(32_000)).toBeLessThan(12 * Math.max(time(8_000), 20));
  });
});

describe("what else the brief says", () => {
  const read = (features: string[], more: Parameters<typeof brief>[1] = {}) => readAccess(brief(features, more), normalizeFeatures(features)).access;

  it("the purpose and the notes close the whole site only by a plain wish for it", () => {
    expect(read(["News"], { project: { purpose: "Intranet for our 80 employees." } }).site).toBe("accounts");
    expect(read(["News"], { notes: "Please call after four.\nCała strona ma być na hasło." })).toMatchObject({ site: "guests", read: ["line 2 of the notes"] });
    expect(read(["News"], { notes: "Strona nie ma być widoczna w Google." })).toMatchObject({ site: null, indexing: "refused" });
  });
  it.each(["We work with private clinics.", "The current site is password protected.", "Our old site was hidden from Google.", "Parking only for guests.", "Later we want an intranet for the staff."])("%s: notes that close nothing and ask nothing", (notes) => {
    expect(read(["News"], { notes })).toMatchObject({ site: null, indexing: "allowed", read: [], doubtful: [] });
  });
  it("a part, or the client's house, is only asked about there, and a line of the notes is never quoted", () => {
    expect(read(["News"], { notes: "The club is for members only." })).toMatchObject({ site: null, doubtful: ["line 1 of the notes"] });
    expect(read(["News"], { notes: "Zdjęcia dzieci tylko dla rodziców." })).toMatchObject({ site: null, doubtful: ["line 1 of the notes"] });
    const plan = planOf(["News"], { notes: "The photos are for the family only, the code is Example-2026." });
    expect(gap(plan)?.question).toContain("line 1 of the notes");
    expect(JSON.stringify(plan.gaps)).not.toContain("Example-2026");
  });
  it("accounts win over one password for the whole site", () => {
    expect(read(["Strona na hasło", "Members only", "Dokumenty na hasło dla rodziców"])).toMatchObject({ site: "accounts", parts: new Map([["Dokumenty na hasło dla rodziców", "accounts"]]) });
  });
  it("what limits a refusal closes nothing", () => {
    for (const wording of ["Bez kont dla klientów, tylko dla pracowników", "We don't want an app, only for doctors"]) expect(read([wording])).toMatchObject({ site: null, parts: new Map() });
  });
  it("a wish for the start page is asked about, because it lists more than one thing", () => {
    expect(read(["Homepage with news and a gallery only for members"])).toMatchObject({ site: null, parts: new Map(), doubtful: ['"Homepage with news and a gallery only for members"'] });
  });
  it("only a part kept out of the search engines is asked about", () => {
    const plan = planOf(["O nas", "Cennik niewidoczny w Google"]);
    expect([plan.profile.indexing, plan.stack.runtime]).toEqual(["allowed", "static"]);
    expect(gap(plan)?.question).toContain('Are search engines to leave out only what "Cennik niewidoczny w Google" names');
  });
});

describe("a plan with a closed site", () => {
  it("an intranet by its purpose alone", () => {
    const plan = planOf(["News", "Documents to download", "Staff directory"], { project: { purpose: "Intranet for our 80 employees." } });
    expect(plan.profile).toMatchObject({ access: "accounts", indexing: "refused" });
    expect(plan.profile.capabilities).toContain("user-accounts");
    expect(plan.stack.runtime).toBe("server");
    expect(accessOfPages(plan)).toEqual({ home: "accounts", news: "accounts", "news-entry": "accounts", downloads: "accounts", "staff-directory": "accounts", "sign-in": "public", account: "accounts", privacy: "public" });
    expect([has(plan, "auth-provider"), has(plan, "guest-password")]).toEqual([true, false]);
    expect(gap(plan)).toMatchObject({ field: "features", severity: "important" });
    expect(gap(plan)?.question).toBe('Who may see the site ("Intranet for our 80 employees."): does each person sign in with an account of their own, and who opens and closes these accounts?');
    expect(gap(plan, "accounts-unplanned")).toBeUndefined();
    expect(gap(plan, "account-access")).toBeDefined();
  });

  it("an intranet by a feature is no page of its own", () => {
    const plan = planOf(["Intranet dla pracowników", "Aktualności"]);
    expect(plan.profile).toMatchObject({ access: "accounts", indexing: "refused" });
    expect(Object.keys(accessOfPages(plan))).toEqual(["home", "news", "news-entry", "sign-in", "account", "privacy"]);
  });

  it("a wedding with one password, on a site of one page", () => {
    const plan = planOf(["Photo gallery", "Gift list", "Only guests with the password can see the site"], { project: { type: "landing-page" } });
    expect(plan.profile).toMatchObject({ access: "guests", indexing: "refused" });
    expect(plan.profile.capabilities).not.toContain("user-accounts");
    expect(plan.stack.runtime).toBe("server");
    expect(plan.stack.rationale.join(" ")).toContain("A password for guests has to be checked on a server");
    expect(plan.stack.rationale.join(" ")).not.toContain("Payments need server endpoints");
    expect(accessOfPages(plan)).toEqual({ home: "guests", "sign-in": "public" });
    expect(plan.site.pages[1]?.blocks).toEqual([
      { id: "guest-password", kind: "sign-in", topic: "guest-password", titles: [{ locale: "en", title: "Password for guests" }], capability: null, sources: [{ from: "feature", feature: 2 }], form: null, needs: ["guest-password"] },
    ]);
    expect(plan.dependencies.find(({ id }) => id === "guest-password")).toMatchObject({ kind: "credential", cost: "free", requiresUser: true, neededBy: "core-development", policyRef: "NEXORA-OP-1 §6", providerId: null });
    expect(gap(plan)?.question).toBe('Who may see the site ("Only guests with the password can see the site"): is one password for everybody enough, who gives it to them, and may it stay the same for good?');
    expect(gap(plan, "accounts-unplanned")).toBeUndefined();
    expect(JSON.stringify(plan.workflows)).not.toContain("Standard pages: \"Gift list\", \"Only guests");
  });

  it("payments and a password together give both reasons for the server", () => {
    const plan = planOf(["Donations by card", "Password protected"], { project: { type: "marketing-site" } });
    const rationale = plan.stack.rationale.join(" ");
    expect([rationale.includes("Payments need server endpoints"), rationale.includes("A password for guests has to be checked on a server")]).toEqual([true, true]);
  });

  it("without accounts, where the brief rules them out", () => {
    const plan = planOf(["News", "Only for employees", "No user accounts"]);
    expect(plan.profile.access).toBe("guests");
    expect(plan.profile.capabilities).not.toContain("user-accounts");
    expect(has(plan, "guest-password")).toBe(true);
  });

  it("on a host for static files is a conflict", () => {
    const plan = planOf(["About us", "Password protected"], { constraints: { hosting: "GitHub Pages" } });
    expect(gap(plan, "hosting-conflict")?.question).toContain("the password for guests");
  });

  it("a secret link or a network alone is asked about", () => {
    expect(gap(planOf(["Only people with the link can see it"]))?.question).toContain("A secret link alone protects nothing that is confidential: is a password meant as well?");
    expect(gap(planOf(["Dostęp tylko z sieci szpitala"]))?.question).toContain("The network of the office alone protects nothing that is confidential: is a password meant as well?");
  });
});

describe("a plan with a closed part", () => {
  it.each(["marketing-site", "landing-page"] as const)("the clients' galleries never share a page with the public one (%s)", (type) => {
    const plan = planOf(["Photo gallery", "Galerie klientów chronione hasłem", "Contact form"], { project: { type } });
    expect(plan.profile).toMatchObject({ access: "guests", indexing: "allowed" });
    expect(accessOfPages(plan)).toEqual({ home: "public", ...(type === "landing-page" ? {} : { gallery: "public", contact: "public" }), "galerie-klientow-chronione-haslem": "guests", "sign-in": "public", privacy: "public" });
    const galleries = plan.site.pages.flatMap(({ access, blocks }) => blocks.filter(({ kind }) => kind === "gallery").map(({ sources }) => [access, sources]));
    expect(galleries).toEqual([["public", [{ from: "feature", feature: 0 }]], ["guests", [{ from: "feature", feature: 1 }]]]);
    expect(gap(plan)?.assumption).toBe("Only what is quoted is closed (one password); the rest of the site is open to everybody and may be found by search engines.");
  });

  it("a members' area with minutes has a page for them beside the account", () => {
    const plan = planOf(["About us", "Members only area with minutes and documents", "Events"]);
    expect(plan.profile.access).toBe("accounts");
    expect(accessOfPages(plan)).toMatchObject({ home: "public", about: "public", events: "public", account: "accounts", "sign-in": "public" });
    expect(plan.site.pages.filter(({ access }) => access === "accounts").map(({ id }) => id)).toHaveLength(2);
  });

  it("an area without anything named in it has the account page alone", () => {
    const plan = planOf(["About us", "Strefa pracownika"]);
    expect(plan.site.pages.filter(({ access }) => access === "accounts").map(({ id }) => id)).toEqual(["account"]);
  });

  it("a price list for dealers", () => {
    const plan = planOf(["Oferta", "Cennik hurtowy tylko dla dealerów", "Kontakt"]);
    expect(accessOfPages(plan)).toMatchObject({ offer: "public", contact: "public", "cennik-hurtowy-tylko-dla-dealerow": "accounts" });
    expect(gap(plan)?.assumption).toContain("(an account for each person)");
    expect(gap(plan, "accounts-unplanned")).toBeUndefined();
  });

  it("a list and its entries, and a shop with its basket", () => {
    expect(accessOfPages(planOf(["Blog", "News only for members"]))).toMatchObject({ blog: "public", "blog-entry": "public", "news-only-for-members": "accounts", "news-only-for-members-entry": "accounts" });
    expect(accessOfPages(planOf(["About us", "Online shop only for dealers"]))).toMatchObject({ about: "public", cart: "accounts", checkout: "accounts", "sign-in": "public" });
  });

  it.each(["marketing-site", "landing-page"] as const)("a sentence about the gallery closes the one that is there (%s)", (type) => {
    for (const features of [["Photo gallery", "The gallery must not be public"], ["The gallery must not be public", "Photo gallery"], ["Galeria zdjęć", "Galeria ma być na hasło"]]) {
      const plan = planOf(features, { project: { type } });
      expect(plan.site.pages.filter(({ blocks }) => blocks.some(({ kind }) => kind === "gallery")).map(({ id, access }) => [id, access])).toEqual([["gallery", "guests"]]);
    }
  });

  it("the same words once open and once closed are two pages", () => {
    const pages = Object.values(accessOfPages(planOf(["Photos of our work", "Photos of our work, not public"])));
    expect(pages.filter((access) => access === "guests")).toHaveLength(1);
  });

  it("a bespoke function stays one", () => {
    const plan = planOf(["Kalkulator na hasło dla klientów", "O nas"]);
    expect(plan.features[0]).toMatchObject({ custom: true });
    expect(plan.site.pages.find(({ blocks }) => blocks.some(({ kind }) => kind === "custom"))?.access).toBe("guests");
  });

  it("a stricter door inside a closed site, and both ways in on one page", () => {
    const plan = planOf(["Strona na hasło", "Protokoły tylko dla członków"]);
    expect(accessOfPages(plan)).toMatchObject({ home: "guests", "protokoly-tylko-dla-czlonkow": "accounts" });
    expect(plan.site.pages.find(({ id }) => id === "sign-in")?.blocks.map(({ capability }) => capability)).toEqual(["user-accounts", null]);
    expect(gap(plan)?.assumption).toContain('Behind it, "Protokoły tylko dla członków" also needs an account for each person.');
  });

  it("what is doubtful is planned open and asked about, also beside what is closed", () => {
    const plan = planOf(["Parking tylko dla gości hotelu", "Dokumenty na hasło dla rodziców"]);
    expect(accessOfPages(plan)["parking-tylko-dla-gosci-hotelu"]).toBe("public");
    expect(gap(plan)?.question).toBe(
      'Who may see "Dokumenty na hasło dla rodziców": is one password enough, or does each person sign in, and is everything else open to everybody? Is "Parking tylko dla gości hotelu" meant for some people only, and if so, how do they get in?',
    );
    expect(gap(plan)?.assumption).toContain('Nothing is closed for "Parking tylko dla gości hotelu": it is planned as every other page. Nothing confidential is put there until the client has answered.');
  });
});

describe("a site that search engines leave out", () => {
  it.each(["Strona niewidoczna dla wyszukiwarek", "Not to be found by search engines"])("%s", (wording) => {
    const plan = planOf(["About us", wording]);
    expect(plan.profile).toMatchObject({ access: "public", indexing: "refused", capabilities: [] });
    expect(plan.stack.runtime).toBe("static");
    expect(accessOfPages(plan)).toEqual({ home: "public", about: "public" });
    expect(plan.site.pages[0]?.sources).toContainEqual({ from: "feature", feature: 1 });
    expect(gap(plan)).toBeUndefined();
    const seo = plan.workflows.find(({ id }) => id === "seo-accessibility");
    expect(seo?.notes.join(" ")).toContain("leave out the sitemap");
    expect(JSON.stringify(plan.workflows)).not.toContain(wording);
  });
  it("keeps the search of the site itself", () => {
    expect(planOf(["Site search", "Not to be found by search engines"]).profile.capabilities).toEqual(["search"]);
  });
});

describe("a plan that contradicts itself about who may see it", () => {
  const closed = planOf(["Blog", "Password protected"]);
  const problems = (change: (plan: ProjectPlan) => void): string => {
    const plan = structuredClone(closed);
    change(plan);
    const read = readPlan(plan);
    return read.ok ? "" : read.problems.join("\n");
  };
  const page = (plan: ProjectPlan, id: string) => {
    const found = plan.site.pages.find((one) => one.id === id);
    if (found === undefined) throw new Error(`no page "${id}"`);
    return found;
  };

  it("is itself in agreement", () => {
    expect(problems(() => undefined)).toBe("");
  });
  it.each<[string, (plan: ProjectPlan) => void, string]>([
    ["the profile", (plan) => void (plan.profile.access = "accounts"), 'the strictest access is "accounts", but that of the pages is "guests"'],
    ["the runtime", (plan) => void (plan.stack.runtime = "static"), "only a server can keep somebody out"],
    ["a closed way in", (plan) => void (page(plan, "sign-in").access = "guests"), "no public page lets people in"],
    ["a way in without its block", (plan) => page(plan, "sign-in").blocks.forEach((block) => (block.kind = "text")), "no public page lets people in"],
    ["the search engines", (plan) => void (plan.profile.indexing = "allowed"), "the start page is not open to everybody, but search engines may list the site"],
    ["an entry", (plan) => void (page(plan, "blog-entry").access = "public"), 'page "blog-entry" is open to "public", but its list to "guests"'],
  ])("%s", (_, change, problem) => {
    expect(problems(change)).toContain(problem);
  });
  it("a legal text behind the password", () => {
    const plan = planOf(["Contact form", "Password protected"]);
    page(plan, "privacy").access = "guests";
    const read = readPlan(plan);
    expect(read.ok ? "" : read.problems.join("\n")).toContain('page "privacy" is a legal text, which everybody has to be able to read');
  });
  it("is refused by verifyPlan when somebody opens it by hand", () => {
    const plan = structuredClone(closed);
    for (const one of plan.site.pages) one.access = "public";
    plan.profile.access = "public";
    expect(readPlan(plan).ok).toBe(true);
    expect(verifyPlan(plan).ok).toBe(false);
  });
});

describe("the report", () => {
  it("says to whom each page is open, and what search engines do", () => {
    const report = renderPlanMarkdown(planOf(["Photo gallery", "Galerie klientów chronione hasłem"]));
    expect(report).toContain("| Page | Type | Navigation | Open to | Addresses | Built for | Holds |");
    expect(report).toMatch(/\(`galerie-klientow-chronione-haslem`\) \| content \| menu \| guests with the password \|/);
    expect(report).toMatch(/\(`gallery`\) \| content \| menu \| everybody \|/);
    expect(report).toContain("- Search engines: the pages that are not open to everybody are not listed.");
  });
  it("names the wishes that are no page", () => {
    const closed = renderPlanMarkdown(planOf(["News", "Password protected"]));
    expect(closed).toContain("| Password protected | — | decides who may see the pages |");
    expect(closed).toContain("- Search engines: the site is not to be listed (`noindex`, no sitemap).");
    expect(renderPlanMarkdown(planOf(["News", "Members only"]))).toContain("| people with an account |");
    expect(renderPlanMarkdown(planOf(["News", "Not to be found by search engines"]))).toContain("| Not to be found by search engines | — | not listed by search engines |");
  });
  it("of a public site stays as it is", () => {
    const report = renderPlanMarkdown(planOf(["News", "Contact form"]));
    expect(report).toContain("| Page | Type | Navigation | Addresses | Built for | Holds |");
    expect(report).not.toContain("Search engines:");
  });
});
