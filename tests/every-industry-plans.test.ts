/**
 * Plans for clients of every trade: the character of the design, the topics that the client has to confirm, the note on
 * health data, personal data in features that no rule knows, and features that a static site may not serve. Each point
 * stands in English and Polish, next to wordings that must not be read that way. Fictional clients only.
 */
import { describe, expect, it } from "vitest";
import { validateBrief } from "../src/brief/schema.js";
import { mayCollectPersonalData } from "../src/knowledge/capabilities.js";
import { characterOfIndustry, handlesHealthData, requirementTopics, topicText, type RequirementTopic } from "../src/knowledge/industries.js";
import { buildPlan } from "../src/plan/build.js";
import { verifyPlan } from "../src/plan/verify.js";
import type { DesignCharacter, ProjectPlan } from "../src/types.js";

interface Client {
  industry?: string;
  purpose?: string;
  audience?: string;
  features?: string[];
  more?: object;
}

function planOf({ industry, purpose = "Website of the company", audience = "Customers", features = ["Contact form"], more = {} }: Client): ProjectPlan {
  const result = validateBrief({
    project: { name: "Fictional Client", purpose, type: "marketing-site" },
    ...(industry === undefined ? {} : { business: { industry } }),
    goals: { primaryOutcome: "More enquiries" },
    audience: { primary: audience, regions: ["Poland"] },
    features,
    ...more,
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return buildPlan(result.brief);
}
const gapOf = (plan: ProjectPlan, id: string) => plan.gaps.find((gap) => gap.id === id);
const ALL_TOPICS: readonly RequirementTopic[] = ["alcohol", "tobacco", "medicines", "weapons", "gambling", "adult", "profession", "public", "children", "belief", "food"];
const topicsOf = (plan: ProjectPlan): RequirementTopic[] => ALL_TOPICS.filter((topic) => gapOf(plan, "industry-requirements")?.question.includes(topicText(topic)));

type Row = readonly [english: string, polish: string, character: DesignCharacter, topics?: string];
/** Each trade in both languages; the second wording is inflected or longer where people write it so. */
const TRADES: readonly Row[] = [
  ["restaurant", "restauracja", "warm", "food"],
  ["coffee roastery", "palarnia kawy", "warm", "food"],
  ["bakery", "piekarnia rzemieślnicza", "warm", "food"],
  ["patisserie", "cukiernia", "warm", "food"],
  ["catering", "usługi cateringowe", "warm", "food"],
  ["butcher", "sklep mięsny", "warm", "food"],
  ["sushi bar", "bar mleczny", "warm", "food"],
  ["organic farm shop", "sklep z warzywami", "warm", "food"],
  ["winery", "winnica", "warm", "alcohol"],
  ["craft brewery", "browar rzemieślniczy", "warm", "alcohol"],
  ["wine shop", "sklep z winami", "warm", "alcohol"],
  ["wine wholesaler", "hurtownia win", "practical", "alcohol"],
  ["night club", "klub nocny", "bold", "alcohol"],
  ["vape shop", "sklep z e-papierosami", "practical", "tobacco"],
  ["gun shop", "sklep myśliwski", "practical", "weapons"],
  ["fireworks", "fajerwerki", "practical", "weapons"],
  ["casino", "zakłady bukmacherskie", "bold", "gambling"],
  ["pharmacy", "apteka", "calm", "medicines"],
  ["dietary supplements", "suplementy diety", "calm", "medicines"],
  ["medical equipment", "sprzęt medyczny", "practical", "medicines"],
  ["hotel", "hotelarstwo", "warm"],
  ["guest house", "agroturystyka", "warm"],
  ["campsite", "kemping", "warm"],
  ["travel agency", "biuro podróży", "warm", "profession"],
  ["kindergarten", "przedszkole", "warm", "children"],
  ["nursery", "żłobek", "warm", "children"],
  ["babysitting", "opieka nad dziećmi", "warm", "children"],
  ["primary school", "szkoła podstawowa", "calm", "children"],
  ["language school", "szkoła językowa", "calm", "children"],
  ["tutoring", "korepetycje", "calm", "children"],
  ["dance school", "szkoła tańca", "bold", "children"],
  ["training company", "firma szkoleniowa: szkolenia", "calm"],
  ["driving school", "szkoła jazdy", "practical", "profession"],
  ["beauty salon", "salon kosmetyczny", "warm"],
  ["hairdresser", "salon fryzjerski", "warm"],
  ["nail bar", "stylizacja paznokci", "warm"],
  ["massage", "masaż relaksacyjny", "warm"],
  ["florist", "kwiaciarnia", "warm"],
  ["wedding venue", "sala weselna", "warm"],
  ["dog grooming", "psi fryzjer", "warm"],
  ["garden centre", "centrum ogrodnicze", "warm"],
  ["handmade crafts", "rękodzieło", "warm"],
  ["toys", "zabawki drewniane", "warm"],
  ["fitness", "siłownia", "bold"],
  ["sports club", "klub sportowy", "bold"],
  ["events", "organizacja imprez", "bold"],
  ["music festival", "festiwal muzyczny", "bold"],
  ["escape room", "pokój zagadek", "bold"],
  ["yoga studio", "studio jogi", "calm"],
  ["photographer", "fotograf ślubny", "editorial"],
  ["art gallery", "galeria sztuki", "editorial"],
  ["theatre", "teatr", "editorial"],
  ["museum", "muzeum techniki", "editorial"],
  ["publishing house", "wydawnictwo", "editorial"],
  ["fashion", "moda damska", "editorial"],
  ["jewellery", "jubiler", "editorial"],
  ["interior design", "architektura wnętrz", "editorial"],
  ["architecture studio", "pracownia architektoniczna", "editorial", "profession"],
  ["public library", "biblioteka publiczna", "editorial", "public"],
  ["municipality", "urząd gminy", "calm", "public"],
  ["public administration", "administracja publiczna", "calm", "public"],
  ["parish", "parafia", "calm", "belief"],
  ["political party", "partia polityczna", "calm", "belief"],
  ["trade union", "związek zawodowy", "calm", "belief"],
  ["law firm", "kancelaria prawna", "calm", "profession"],
  ["notary", "kancelaria notarialna", "calm", "profession"],
  ["accounting", "biuro rachunkowe", "calm", "profession"],
  ["tax adviser", "doradztwo podatkowe", "calm", "profession"],
  ["insurance broker", "ubezpieczenia", "calm", "profession"],
  ["estate agent", "biuro nieruchomości", "calm", "profession"],
  ["recruitment agency", "agencja pracy", "calm", "profession"],
  ["sworn translator", "tłumacz przysięgły", "calm", "profession"],
  ["funeral home", "zakład pogrzebowy", "calm", "profession"],
  ["veterinary clinic", "gabinet weterynaryjny", "calm", "profession"],
  ["foundation", "organizacja pozarządowa", "calm"],
  ["translation agency", "biuro tłumaczeń", "calm"],
  ["software", "oprogramowanie", "practical"],
  ["IT", "usługi informatyczne", "practical"],
  ["wholesaler", "hurtownia budowlana", "practical"],
  ["logistics", "spedycja", "practical"],
  ["plumber", "hydraulik", "practical"],
  ["electrician", "elektryk", "practical"],
  ["joinery", "stolarnia", "practical"],
  ["roofing", "usługi dekarskie", "practical"],
  ["car repair", "warsztat samochodowy", "practical"],
  ["cleaning services", "sprzątanie biur", "practical"],
  ["printing house", "drukarnia", "practical"],
  ["solar panels", "fotowoltaika", "practical"],
  ["furniture maker", "producent mebli", "practical"],
];
const WORDINGS = TRADES.flatMap(([english, polish, character, topics = ""]) => [english, polish].map((industry) => [industry, character, topics] as const));

describe("a plan for every trade", () => {
  it("covers at least sixty, each of them once", () => {
    expect(TRADES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(WORDINGS.map(([industry]) => industry)).size).toBe(WORDINGS.length);
  });

  it.each(WORDINGS)("%s: %s, topics [%s]", (industry, character, topics) => {
    const plan = planOf({ industry });
    expect([plan.design.character, topicsOf(plan).join(",")]).toEqual([character, topics]);
    expect(gapOf(plan, "industry-requirements")).toEqual(topics === "" ? undefined : expect.objectContaining({ severity: "important", field: "business.industry" }));
    expect(plan.readiness).toBe("ready-with-assumptions");
    expect(verifyPlan(JSON.parse(JSON.stringify(plan)))).toEqual({ ok: true, plan });
  });

  it("keeps the plan of a trade that the table does not know", () => {
    for (const industry of ["usługi", "handel detaliczny", "retail", "zakończenia przędzy", "spiritual retreats", "teambuilding", "import and export"]) {
      const plan = planOf({ industry });
      expect(plan.design.character, industry).toBe("calm");
      expect(gapOf(plan, "industry-requirements"), industry).toBeUndefined();
      expect(gapOf(plan, "design-character")?.assumption, industry).toContain("for the kind of site (marketing-site)");
    }
  });
});

describe("words that mislead in business.industry", () => {
  it.each<[string, DesignCharacter | undefined, string]>([
    // A supplier: the trade beside it is that of its customers.
    ["software for law firms", "practical", ""],
    ["law firm software", "practical", ""],
    ["oprogramowanie dla kancelarii prawnych", "practical", ""],
    ["IT for schools", "practical", ""],
    ["marketing dla restauracji", "editorial", ""],
    ["restaurant marketing", "editorial", ""],
    ["kindergarten furniture", "practical", ""],
    ["meble dla przedszkoli", "practical", ""],
    ["hotel furniture", "practical", ""],
    ["wyposażenie hoteli", "practical", ""],
    ["sprzątanie szkół", "practical", ""],
    ["renowacja kościołów", "practical", ""],
    ["szkolenia dla prawników", "calm", ""],
    // Those for whom a trade works say what it is only when they are children or animals.
    ["zajęcia dla dzieci", "warm", "children"],
    ["activities for children", "warm", "children"],
    ["hotel dla psów", "warm", ""],
    ["shop for wine lovers", "warm", "alcohol"],
    ["sklep dla miłośników wina", "warm", "alcohol"],
    // One word, two trades.
    ["plant nursery", "warm", ""],
    ["szkółka drzew", "warm", ""],
    ["bar association", "calm", "profession"],
    ["bar", "bold", "alcohol,food"],
    ["barber", "warm", ""],
    ["food bank", "warm", "food"],
    ["bank", "calm", "profession"],
    ["parish council", "calm", "public"],
    ["law school", "calm", ""],
    ["cooking school", "warm", "food"],
    ["driving instructor", "practical", "profession"],
    ["restauracja zabytków", "editorial", ""],
    ["food photography", "editorial", ""],
    ["galeria handlowa", "practical", ""],
    ["szkolenia BHP", "calm", ""],
    ["prawo jazdy", "practical", "profession"],
    ["ogrodzenia", "practical", ""],
    ["wine glasses", undefined, ""],
    ["kieliszki do wina", undefined, ""],
    ["napoje bezalkoholowe", "warm", "food"],
    ["leczenie alkoholizmu", "calm", "profession"],
    // Grown-ups only, unless children are named too.
    ["szkoła językowa dla dorosłych", "calm", ""],
    ["language school for adults", "calm", ""],
    ["dance school for adults", "bold", ""],
    ["language school for adults and children", "calm", "children"],
    ["szkoła językowa dla dorosłych i dzieci", "calm", "children"],
    ["przedszkole, kursy dla dorosłych", "warm", "children"],
    ["bartending school", undefined, ""],
    ["health club", "bold", ""],
    ["tree surgeon", "practical", ""],
    ["chocolate bars", "warm", "food"],
    ["bar stools", undefined, ""],
    // A bar without alcohol, a drink without it, and one that has some.
    ["milk bar", "warm", "food"],
    ["espresso bar", "warm", "food"],
    ["smoothie bar", "warm", "food"],
    ["non-alcoholic beer", "warm", "food"],
    ["ginger beer", "warm", "food"],
    ["sklep monopolowy", "warm", "alcohol"],
    // Goods for health.
    ["firma farmaceutyczna", "calm", "medicines"],
    ["hurtownia leków", "practical", "medicines"],
    ["vitamin shop", "calm", "medicines"],
    ["sklep zielarski", "calm", "medicines"],
    // A word of health in another trade.
    ["debt counselling", "calm", "profession"],
    ["career counselling", "calm", ""],
    ["marriage counselling", "calm", "profession"],
    ["firma sprzątająca szkoły", "practical", ""],
  ])("%s", (industry, character, topics) => {
    expect([characterOfIndustry(industry), requirementTopics({ industry, purpose: "Website", audience: "Customers" }).join(",")]).toEqual([character, topics]);
  });
});

describe("the requirements of a trade", () => {
  const topics = (purpose: string, industry?: string, audience = "Customers"): string => requirementTopics({ industry, purpose, audience }).join(",");

  it.each([
    ["Sklep internetowy z winem i mocnymi alkoholami", "alcohol"],
    ["Online store with wine and craft beer", "alcohol"],
    ["Portal urzędu gminy, zgodny z ustawą o dostępności cyfrowej.", "public"],
    ["Website for a law firm", "profession"],
    ["Strona internetowa dla parafii", "belief"],
    ["Marketing website for a clinic", "profession"],
    ["Clinic website with booking software", "profession"],
    ["Strona naszego przedszkola", "children"],
    // Another client, a place or an ordinary word.
    ["Website for a software company that serves law firms", ""],
    ["Landing page for law firm software", ""],
    ["New website to win orders from schools", ""],
    ["Website to win more customers", ""],
    ["Hotel w gminie Lipowa", ""],
    ["Restauracja obok urzędu gminy", "food"],
    ["Restaurant in a former church", "food"],
    ["Strona hotelu dla rodzin z dziećmi", ""],
    ["Company website with legal pages and a privacy policy", ""],
    ["Strona firmy: polityka prywatności, zakończone projekty", ""],
    ["Page about important people, finished before the conference", ""],
    ["Website of a bar stool maker", ""],
    ["Website of a chocolate bar brand", "food"],
    ["Bar exam preparation course", ""],
    ["Website of a beer mat printer", ""],
    ["Strona producenta szaf na wino", ""],
    ["Website that presents our church hall for hire", ""],
    ["Website of a tax free shop", ""],
    ["Website of a wine bar", "alcohol,food"],
  ])("read without an industry: %s", (purpose, expected) => {
    expect(topics(purpose)).toBe(expected);
  });

  it("follow the industry first, and the purpose for the goods that are sold", () => {
    expect(topics("Website of a hotel in an historic town, with a chapel", "hotel")).toBe("");
    expect(topics("Strona hotelu z kaplicą", "hotel")).toBe("");
    expect(topics("Hotel and wine shop", "hotel")).toBe("alcohol");
    expect(topics("Website of a wine app", "software")).toBe("");
    // These say how the client works, not in what trade.
    expect(topics("Hurtownia piwa i wódki", "hurtownia")).toBe("alcohol");
    expect(topics("Kindergarten run by a foundation", "foundation")).toBe("children");
  });

  it.each([
    // The industry names only a sector: the purpose says what the client is.
    ["sport", "Website of a football academy for children", "children"],
    ["sport", "Strona szkółki piłkarskiej dla dzieci", "children"],
    ["hospitality", "Website of a restaurant", "food"],
    ["hospitality", "Website of a restaurant with a wine cellar", "alcohol,food"],
    ["tourism", "Website of a travel agency", "profession"],
    ["turystyka", "Strona biura podróży", "profession"],
    ["kultura", "Strona gminnego ośrodka kultury", "public"],
    ["agriculture", "Farm that sells cheese and honey", "food"],
    ["uroda", "Strona kliniki medycyny estetycznej", "profession"],
    // Where it works, or whom it has as customers.
    ["hospitality", "Strona hotelu z kaplicą", ""],
    ["sport", "Website of a tennis club next to a school", ""],
    ["music", "Website of a jazz band that plays in churches", ""],
    ["photography", "Wedding photos in churches", ""],
    ["design", "Interior design for restaurants", ""],
  ])("of a sector: %s, %s", (industry, purpose, expected) => {
    expect(topics(purpose, industry)).toBe(expected);
  });

  it.each([
    ["Website of an electrician. We work in schools and churches.", ""],
    ["Strona elektryka. Pracujemy w szkołach, kościołach i urzędach.", ""],
    ["Strona firmy sprzątającej. Obsługujemy szkoły, przedszkola i szpitale.", ""],
    ["We supply linen to hotels and restaurants.", ""],
    ["We deliver wine and beer to restaurants.", "alcohol"],
    ["Website of a string quartet that plays in churches", ""],
    ["Website of a school. We work with children and parents.", "children"],
    ["We serve craft beer and burgers.", "alcohol,food"],
    // Without alcohol.
    ["Online shop with alcohol-free wine", "food"],
    ["Sklep z piwem bezalkoholowym", "food"],
    ["Shop with alcohol-free beer and craft beer", "alcohol,food"],
  ])("tell the client from its customers and its goods: %s", (purpose, expected) => {
    expect(topics(purpose)).toBe(expected);
  });

  it("are read from the audience only when nothing else names the trade", () => {
    expect(topics("Nowa strona", undefined, "Parafianie i goście")).toBe("belief");
    expect(topics("A new website", undefined, "Residents of the municipality")).toBe("public");
    expect(topics("Nowa strona", undefined, "Uczniowie i rodzice")).toBe("children");
    expect(topics("A new website", "software", "Pupils and teachers")).toBe("");
    expect(topics("A new website", undefined, "Lawyers and doctors")).toBe("");
  });

  it("are one question that names topics and states no law", () => {
    const plan = planOf({ industry: "wine shop and restaurant" });
    expect(plan.gaps.filter(({ id }) => id === "industry-requirements")).toHaveLength(1);
    const { question, assumption } = gapOf(plan, "industry-requirements") ?? {};
    expect(question).toMatch(/^Which rules .*alcohol \(.*; food \(/);
    expect(assumption).toContain("the website puts none of these goods on sale and publishes no picture of a child, no legal text and no claim of compliance");
    expect(gapOf(planOf({ industry: "piekarnia" }), "industry-requirements")?.assumption).toContain("the website publishes no picture of a child");
    for (const topic of ALL_TOPICS) expect(topicText(topic)).not.toMatch(/\b(?:must|shall|required by|forbidden|prohibited|illegal)\b/);
  });
});

describe("the note on health data", () => {
  const note = (client: Client): boolean => gapOf(planOf(client), "privacy-compliance")?.assumption?.includes("GDPR Art. 9") ?? false;

  it.each([
    ["dentist", "dentysta"],
    ["orthodontist", "ortodonta"],
    ["psychologist", "psycholog"],
    ["psychotherapy", "psychoterapia"],
    ["psychiatrist", "psychiatra"],
    ["counselling", "poradnia psychologiczna"],
    ["dietitian", "dietetyk"],
    ["speech therapist", "logopeda"],
    ["pharmacy", "apteka"],
    ["physiotherapy", "fizjoterapia"],
    ["rehabilitation clinic", "rehabilitacja"],
    ["nursing home", "dom opieki"],
    ["hospice", "hospicjum"],
    ["gynaecologist", "ginekolog"],
    ["doctor", "gabinet lekarski"],
    ["midwife", "położna"],
    ["cardiologist", "kardiolog"],
    ["osteopath", "osteopata"],
    ["podiatrist", "podolog"],
    ["surgeon", "chirurg"],
    ["neurologist", "neurolog"],
    ["urologist", "urolog"],
    ["optician", "okulista"],
    ["nurse", "pielęgniarka"],
    ["chiropractor", "endokrynolog"],
    ["physio", "poradnia dietetyczna"],
  ])("stands for a %s and a %s", (english, polish) => {
    for (const industry of [english, polish]) expect(note({ industry }), industry).toBe(true);
  });

  it("is read from the purpose and from patients in the audience", () => {
    expect(note({ purpose: "Online ordering of medicines on prescription" })).toBe(true);
    expect(note({ purpose: "Rezerwacja leków na receptę" })).toBe(true);
    expect(note({ industry: "usługi", audience: "Pacjenci i ich rodziny" })).toBe(true);
    expect(note({ industry: "services", audience: "Patients and their families" })).toBe(true);
  });

  it("does not stand for a recipe, an animal, a hotel, safety at work or an interest", () => {
    const others: Client[] = [
      { industry: "piekarnia", purpose: "Tradycyjne receptury i przepisy" },
      { industry: "bakery", audience: "Health-conscious families" },
      { industry: "piekarnia", audience: "Osoby dbające o zdrowie" },
      { industry: "hospitality" },
      { industry: "health and safety training" },
      { industry: "klinika weterynaryjna", audience: "Właściciele zwierząt" },
      { industry: "veterinary clinic", audience: "Pet owners" },
      { industry: "wine shop", features: ["Contact form", "Health and safety"] },
      { industry: "catering dietetyczny" },
      { industry: "health club" },
      { industry: "tree surgeon" },
      { industry: "veterinary surgeon", audience: "Pet owners" },
      { industry: "chirurg weterynaryjny", audience: "Właściciele zwierząt" },
    ];
    for (const client of others) expect(note(client), JSON.stringify(client)).toBe(false);
  });

  it("does not stand for one who only has doctors or hospitals as customers", () => {
    const others: Client[] = [
      { industry: "accounting", purpose: "Accounting firm for doctors and nurses" },
      { industry: "workwear", purpose: "Online shop with uniforms for nurses and doctors" },
      { industry: "software", purpose: "Software for psychotherapists" },
      { industry: "photography", purpose: "Portraits for doctors and lawyers" },
      { industry: "szkolenia", purpose: "Szkolenia dla fizjoterapeutów i pielęgniarek" },
      { purpose: "Strona biura tłumaczeń. Naszymi klientami są kancelarie prawne i szpitale." },
      { industry: "debt counselling" },
      { industry: "career counselling" },
      { industry: "shoe repair", purpose: "Website of the shoe doctor" },
    ];
    for (const client of others) expect(note(client), JSON.stringify(client)).toBe(false);
    for (const purpose of ["Physiotherapy for nurses and athletes", "Fizjoterapia dla lekarzy i sportowców", "Online booking for a dental clinic", "Dentist. We work with children."]) {
      expect(note({ purpose }), purpose).toBe(true);
    }
    expect(note({ industry: "farmaceutyka" })).toBe(true);
  });

  it("is a reading of the texts alone", () => {
    expect(handlesHealthData({ purpose: "Strona gabinetu stomatologicznego", audience: "Klienci" })).toBe(true);
    expect(handlesHealthData({ industry: "biuro rachunkowe", purpose: "Strona biura", audience: "Firmy" })).toBe(false);
  });
});

describe("personal data in a feature that no rule knows", () => {
  const custom = (source: string): boolean => mayCollectPersonalData({ source, custom: true });

  it.each([
    ["Submit your property", "Zgłoś nieruchomość do sprzedaży"],
    ["Arrange a viewing: request a time", "Umów prezentację"],
    ["Online condolence book", "Kondolencje online"],
    ["Order flowers", "Zamów bukiet z dostawą"],
    ["Apply with a CV", "Aplikowanie z CV"],
    ["Leave your CV", "Zostaw CV"],
    ["Job form with CV", "Baza CV kandydatów"],
    ["Petition signing", "Podpisywanie petycji"],
    ["Enrol a child online", "Zapisy dzieci online"],
    ["Upload documents", "Przesyłanie dokumentów"],
    ["Sign up as a volunteer", "Zgłoszenia wolontariuszy"],
    ["Registration for the summer camp", "Rejestracja na obóz"],
    ["Order a mass", "Zamawianie intencji mszalnych"],
    ["Guestbook", "Księga gości"],
    ["Customer survey", "Ankieta dla klientów"],
    ["Waiting list", "Wniosek o przyjęcie dziecka"],
    ["How to order", "Umów kominiarza"],
    ["Apply for a grant online", "Zapisy do żłobka"],
  ])("%s / %s may collect it", (english, polish) => {
    expect([custom(english), custom(polish)]).toEqual([true, true]);
  });

  it.each([
    ["Interactive map of the estate", "Interaktywna mapa osiedla"],
    ["Order of service", "Porządek nabożeństw"],
    ["Sort order of the listings", "Sortowanie ofert"],
    ["Made to order", "Meble na zamówienie"],
    ["Prices on request", "Wzory umów"],
    ["Price calculator", "Kalkulator ceny"],
    ["Border crossings", "Zapisane oferty"],
    ["Opening hours", "Wysyłka w 24 godziny"],
    ["Seasonal fireworks animation", "Zamówienia publiczne"],
    ["Webcam", "Zapisy posiedzeń rady"],
    ["CV", "CV artystki"],
    ["Book signing dates", "Umów o pracę wzory"],
    ["Applying for a grant: how we help", "Zapisy w księgach"],
    ["Order pick-up hours", "Zapisy archiwalne"],
    ["Kitchens to order", "Zapisy umowy"],
    ["Request for proposals archive", "Dodawanie ogłoszeń bez rejestracji"],
    ["No uploads", "Umów o dzieło wzory"],
  ])("%s / %s says nothing of it", (english, polish) => {
    expect([custom(english), custom(polish)]).toEqual([false, false]);
  });

  it("counts only for a custom feature", () => {
    expect(mayCollectPersonalData({ source: "Order flowers", custom: false })).toBe(false);
  });

  it.each(["Zgłoś nieruchomość do sprzedaży", "Umów prezentację", "Online condolence book", "Petition signing"])("%s asks for the privacy documents", (feature) => {
    const plan = planOf({ features: ["Our team", feature] });
    expect(plan.features.at(-1)?.custom).toBe(true);
    expect(gapOf(plan, "privacy-compliance")?.assumption).toMatch(new RegExp(`^"${feature}" may collect personal data; GDPR/RODO \\(or UK GDPR\\) then applies: NEXORA prepares a privacy policy draft`));
    expect(plan.dependencies.find(({ id }) => id === "legal-documents")?.reason).toContain(`"${feature}" may collect personal data, and in that case: the client must approve a privacy policy`);
  });

  it("lists the agreement that the dependency tells the client to sign", () => {
    const listed = (features: string[]): boolean[] => {
      const plan = planOf({ industry: "florist", features });
      return [
        plan.dependencies.some(({ id }) => id === "legal-documents"),
        plan.clientDocuments.some(({ id }) => id === "data-processing-agreement"),
        plan.workflows.some(({ clientDocuments }) => clientDocuments.includes("data-processing-agreement")),
      ];
    };
    expect(listed(["Zamów bukiet z dostawą", "Cennik"])).toEqual([true, true, true]);
    expect(listed(["Order flowers with delivery", "Price list"])).toEqual([true, true, true]);
    expect(listed(["CV", "Gallery"])).toEqual([false, false, false]);
  });

  it("does not change the plan of a site that asks for nothing, nor the words of one that certainly does", () => {
    const quiet = planOf({ features: ["Our team", "3D configurator of kitchens"] });
    expect(quiet.features.at(-1)?.custom).toBe(true);
    expect(gapOf(quiet, "privacy-compliance")).toBeUndefined();
    expect(quiet.dependencies.map(({ id }) => id)).not.toContain("legal-documents");
    const certain = planOf({ features: ["Contact form", "Online condolence book"] });
    expect(gapOf(certain, "privacy-compliance")?.assumption).toMatch(/^GDPR\/RODO \(or UK GDPR\) applies: /);
    expect(certain.dependencies.find(({ id }) => id === "legal-documents")?.reason).toMatch(/^Personal data is processed \(contact-form\): the client/);
  });
});

describe("a feature that a static site may not serve", () => {
  const asked = (client: Client): string | undefined => gapOf(planOf(client), "server-need")?.assumption;

  it.each([
    "Live vehicle dashboard with charts",
    "Kokpit z danymi floty na żywo",
    "Members upload their recordings",
    "Wgrywanie nagrań przez członków",
    "Residents post their announcements",
    "Dodawanie ogłoszeń przez mieszkańców",
    "Alerts about new vacancies",
    "Powiadomienia o nowych ogłoszeniach",
    "REST API for partners",
    "API dla partnerów",
    "Public API",
    "Users can post comments",
    "Dodawanie komentarzy",
    "Komentarze klientów z dodawaniem komentarzy",
  ])("%s", (feature) => {
    const plan = planOf({ features: ["Our team", feature] });
    expect(plan.features.at(-1), feature).toMatchObject({ custom: true });
    expect(plan.stack.runtime).toBe("static");
    expect(gapOf(plan, "server-need")).toMatchObject({ severity: "important", field: "features" });
    expect(asked({ features: ["Our team", feature] })).toContain(`The static site is a provisional choice: "${feature}" may need a server`);
  });

  it.each([
    "Bez powiadomień push",
    "No push notifications",
    "No uploads",
    "Comments disabled",
    "Comments turned off",
    "Forum closed, read-only archive",
    "Lista ofert pracy z filtrowaniem, bez powiadomień",
    "Fire alert service",
    "Alert systems installation",
    "Car dashboard repair",
    "Dashboard cameras",
    "Naprawa kokpitów samochodowych",
    "Voting locations",
    "Wyniki głosowania",
    "Forum Romanum tour",
    "Real-time PCR tests",
    "Komentarz do Ewangelii na niedzielę",
    "Match comments by the coach",
    "Komentarze do ustawy",
    "Posting workers abroad",
    "API development services",
    "Programowanie API",
    "Role-based training",
  ])("is not asked about when it is refused, or a service or text of the client: %s", (feature) => {
    expect(asked({ features: ["Our team", feature] })).toBeUndefined();
  });

  it.each(["Nie tylko forum", "Closed forum for members", "Dashboard for our drivers", "Alerts by SMS", "No limit on uploads", "Dodawanie ogłoszeń bez rejestracji"])("is still asked about: %s", (feature) => {
    expect(asked({ features: ["Our team", feature] })).toBeDefined();
  });

  it("is not asked about without such wording, nor when the plan has a server", () => {
    for (const feature of ["Order flowers", "3D configurator of kitchens", "Kalkulator ceny", "Kondolencje online", "Wyszukiwarka części", "API documentation", "Dokumentacja API", "Dokumentacja REST API", "Komentarze klientów", "Komentarz eksperta", "Customer comments"]) {
      expect(asked({ features: ["Our team", feature] }), feature).toBeUndefined();
    }
    const dashboard = "Live vehicle dashboard with charts";
    expect(asked({ features: [dashboard], more: { project: { name: "Fleet", purpose: "Fleet monitoring", type: "web-application" } } })).toBeUndefined();
    expect(asked({ features: [dashboard], more: { constraints: { mustUse: ["Django"] } } })).toBeUndefined();
  });
});
