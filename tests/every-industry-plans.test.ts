/**
 * Plans for clients of every trade: the character of the design, the topics that the client has to confirm, the note on
 * health data, personal data in features that no rule knows, and features that a static site may not serve. Each point
 * stands in English and Polish, next to wordings that must not be read that way. Fictional clients only.
 */
import { describe, expect, it } from "vitest";
import { unreadTopics } from "../src/analysis/gaps.js";
import { validateBrief } from "../src/brief/schema.js";
import { mayCollectPersonalData } from "../src/knowledge/capabilities.js";
import { characterOfIndustry, handlesHealthData, requirementTopics, topicText, type RequirementTopic } from "../src/knowledge/industries.js";
import { buildPlan } from "../src/plan/build.js";
import { verifyPlan } from "../src/plan/verify.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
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
      const line = renderPlanMarkdown(plan).split("\n").find((text) => text.startsWith("**The plan asks nothing about:**"));
      for (const topic of ALL_TOPICS) expect(line, topic).toContain(topicText(topic).replace(/ \(.*$/, ""));
      expect(line, industry).toContain("food; data about health in forms. It takes it that none of these applies.");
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
    ["counseling center", "calm", "profession"],
    ["career counseling", "calm", ""],
    ["orthopaedics", "calm", "profession"],
    ["fizykoterapia", "calm", "profession"],
    ["salon optyczny", "calm", "profession"],
    ["kable optyczne", undefined, ""],
    ["punkt apteczny", "calm", "medicines"],
    ["pharma company", "calm", "medicines"],
    ["Alcoholics Anonymous group", "calm", "profession"],
    ["terapia alkoholików", "calm", "profession"],
    // Vitamins inside other goods, and a shop that sells them.
    ["kosmetyki z witaminami", "warm", ""],
    ["juice with vitamins", undefined, ""],
    ["witaminy", "calm", "medicines"],
    ["sklep internetowy z witaminami", "calm", "medicines"],
    // One bar with two names.
    ["cocktail and dessert bar", "bold", "alcohol,food"],
    ["cocktail and tapas bar", "bold", "alcohol,food"],
    ["dessert bar", "warm", "food"],
    // Only the drink beside the word is without alcohol.
    ["hurtownia piwa i napojów bezalkoholowych", "practical", "alcohol,food"],
    ["wholesaler of non-alcoholic drinks, beer and wine", "practical", "alcohol,food"],
    // The beginning of another word, a name or a town.
    ["hazardous materials transport", "practical", ""],
    ["gry hazardowe", "bold", "gambling"],
    ["Polish supplementary school", "calm", "children"],
    ["liquorice shop", "warm", "food"],
    ["liquor store", "warm", "alcohol"],
    ["klub tenisowy Rzeszów", "bold", ""],
    ["stylizacja rzęs", "warm", ""],
    ["restauracja w Przemyślu", "warm", "food"],
    ["automatyka przemysłowa", "practical", ""],
    ["pensjonat w Kościelisku", "warm", ""],
    ["wspólnota kościelna", "calm", "belief"],
    ["zabezpieczenia antykorozyjne", "practical", ""],
    ["antyki", "editorial", ""],
    ["factoring", "calm", "profession"],
    ["Christian ministries", "calm", "belief"],
    ["tort law firm", "calm", "profession"],
    ["tort weselny", "warm", "food"],
    ["granola bars", "warm", "food"],
    ["blow dry bar", "warm", ""],
    ["fencing club", "bold", ""],
    ["fencing contractor", "practical", ""],
    ["scrapbooking shop", "warm", ""],
    ["klub kulturystyczny", "bold", ""],
    // The same trades in other usual forms.
    ["microbrewery", "warm", "alcohol"],
    ["minibrowar", "warm", "alcohol"],
    ["producent wódek i nalewek", "practical", "alcohol"],
    ["skład win", "warm", "alcohol"],
    ["producent miodu", "practical", "food"],
    ["sklep z mięsem", "warm", "food"],
    ["pracownia ciast", "warm", "food"],
    ["sprzedaż broni myśliwskiej", "practical", "weapons"],
    ["lettings agency", "calm", "profession"],
    ["recruiting agency", "calm", "profession"],
    ["udzielanie pożyczek", "calm", "profession"],
    ["sklep zabawek", "warm", ""],
    ["beautician", "warm", ""],
    ["organizacja ślubów", "warm", ""],
    ["hodowca psów", "warm", ""],
    ["klub jeździecki", "warm", ""],
    ["klub piłki nożnej", "bold", ""],
    ["sklep z rowerami", "bold", ""],
    ["usługi szklarskie", "practical", ""],
    ["usługi ciesielskie", "practical", ""],
    ["montaż klimatyzatorów", "practical", ""],
    ["dog school", "warm", ""],
    ["szkoła dla psów", "warm", ""],
    ["swimming lessons for young children", "warm", "children"],
    ["zajęcia dla młodszych dzieci", "warm", "children"],
    // Adults who learn.
    ["szkoła językowa dla osób dorosłych", "calm", ""],
    ["language school for working adults", "calm", ""],
    ["language school for adults, no courses for children", "calm", ""],
    ["drama school for young adults", "calm", "children"],
    ["primary school, evening courses for adults", "calm", "children"],
    // Refused goods, and words that only follow a "no".
    ["cafe without alcohol", "warm", "food"],
    ["sklep z lekami bez recepty", "calm", "medicines"],
    ["no win no fee solicitors", "calm", "profession"],
    ["no-nonsense wine shop", "warm", "alcohol"],
    ["not-for-profit school", "calm", "children"],
    // Goods behind the customers, and customers behind the customers.
    ["kosmetyki dla kobiet, suplementy diety i zioła", "calm", "medicines"],
    ["prezenty dla mężczyzn: whisky, cygara", "practical", "alcohol,tobacco"],
    ["services for small businesses: accounting, payroll and tax advice", "calm", "profession"],
    ["photography for restaurants, hotels and wine bars", "editorial", ""],
    ["translations for law firms, accountants and clinics", "calm", ""],
    // A supplier in a list of trades.
    ["cleaning, babysitting and elderly care", "practical", "profession,children"],
    ["meble i wino", "practical", "alcohol"],
    ["sprzątanie szkół, biur i przedszkoli", "practical", ""],
    ["sprzęt i wyposażenie szkół", "practical", ""],
    // A place, and what the client has there.
    ["hotel next to the lake with a wine shop", "warm", "alcohol"],
    ["restauracja obok rynku z własnym browarem", "warm", "alcohol,food"],
    ["pensjonat obok kościoła i szkoły", "warm", ""],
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
    ["Online shop with handmade soap bars", ""],
    // For the client itself, whatever stands between it and the site.
    ["Website redesign for a law firm", "profession"],
    ["Website refresh for a primary school", "children"],
    ["Website design for a church", "belief"],
    ["Homepage for a parish", "belief"],
    ["Platforma dla przedszkola", "children"],
    ["Sklep online dla winiarni", "alcohol"],
    ["Strona wizytówkowa dla kancelarii adwokackiej", "profession"],
    ["Responsive website in two languages for a private kindergarten", "children"],
    ["Website with a gallery for a kindergarten", "children"],
    ["Website with booking software for a dental clinic", "profession"],
    ["Website with a gallery for the parish of St Anne", "belief"],
    ["Nowoczesna strona internetowa z galerią dla przedszkola", "children"],
    ["Strona z blogiem dla nowoczesnej kancelarii prawnej", "profession"],
    ["Strona z wydarzeniami i koncertami dla parafii", "belief"],
    ["Strona z kalendarzem imprez dla gminy", "public"],
    // To build the site is no building trade.
    ["Budowa strony internetowej dla kancelarii prawnej", "profession"],
    ["Budowa strony dla gabinetu stomatologicznego", "profession"],
    ["Budowa i wdrożenie strony dla przedszkola", "children"],
    ["Budowa strony szkoły podstawowej", "children"],
    ["Budowa sklepu internetowego z winem", "alcohol"],
    ["Construction of a website for a law firm", "profession"],
    ["Building a new website for a kindergarten", "children"],
    ["Budowa strony firmy sprzątającej szkoły", ""],
    ["Budowa szkół i przedszkoli", ""],
    ["Budowa sklepu spożywczego", ""],
    ["Construction of schools and offices", ""],
    // For the customers of the trade that is named before them.
    ["Interior design for restaurants", ""],
    ["Szkolenia online dla lekarzy", ""],
    ["Blog for lawyers", ""],
    ["Impreza firmowa dla szkół", ""],
    ["Website with software for dental clinics", ""],
    ["Strona z meblami dla przedszkoli", ""],
    ["Strona z meblami dla hoteli i przedszkoli", ""],
    ["Szkolenia dla firm z branży medycznej", ""],
    ["Website redesign for a firm that makes furniture for schools", ""],
    ["Website of an electrician. Services for schools and hospitals.", ""],
    // Goods behind the customers.
    ["Sklep internetowy z kosmetykami dla kobiet, suplementami i ziołami", "medicines"],
    ["Kosze prezentowe dla firm z alkoholem", "alcohol"],
    ["Zestawy prezentowe dla mężczyzn z whisky", "alcohol"],
    ["Gift sets for men with whisky and cigars", "alcohol,tobacco"],
    ["Hotel dla rodzin z winiarnią", "alcohol"],
    ["Restaurant for families with a craft brewery", "alcohol,food"],
    // Goods and the places where they are made, in other usual forms.
    ["Sklep z produktami konopnymi", "medicines"],
    ["Sklep winiarski", "alcohol"],
    ["Gospodarstwo winiarskie z noclegami", "alcohol"],
    ["Turystyka winiarska na Dolnym Śląsku", "alcohol"],
    ["Noclegi w winnicach", "alcohol"],
    ["Online ordering of medicines on prescription", "medicines"],
    ["Dostawa leków do domu", "medicines"],
    // The fears that a therapist treats look like medicines without their diacritics.
    ["Sesje na lęki i stres", ""],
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
    // A supplier hides its customers, not the goods that it sells.
    ["sprzęt myśliwski", "Sklep internetowy z amunicją i nożami myśliwskimi", "weapons"],
    ["kitchen equipment", "Online shop with kitchen equipment, wine and spirits", "alcohol"],
    ["kitchen equipment", "Kitchen equipment and wine store", "alcohol"],
    ["software", "Point of sale software for wine shops and pubs", ""],
    ["furniture", "Furniture store for pubs, bars and restaurants", ""],
    ["uniforms", "Online shop for pubs, bars and hotels", ""],
    ["software", "Software store for pharmacies", ""],
    ["sprzęt", "Sklep dla myśliwych z amunicją", "weapons"],
    // What it says that it does not sell.
    ["grocery store", "Online shop with groceries, we do not sell alcohol or tobacco", "food"],
    ["cukiernia", "Strona cukierni. Nie sprzedajemy alkoholu.", "food"],
    ["cosmetics shop", "Online shop with natural cosmetics, no supplements or medicines", ""],
    ["restauracja", "Restauracja rodzinna, nie podajemy alkoholu", "food"],
    ["shop", "Shop, not only wine but also craft beer", "alcohol"],
    ["shop", "No tobacco, wine and beer from local makers", "alcohol"],
    ["cafe", "Family cafe, no alcohol served", "food"],
    // It sells them, but not to everyone or not every day.
    ["sklep spożywczy", "Sklep spożywczy. Nie sprzedajemy alkoholu osobom nieletnim.", "alcohol,food"],
    ["shop", "Off-licence, we do not sell alcohol to under 18s", "alcohol"],
    ["kiosk", "Kiosk, nie sprzedajemy alkoholu i papierosów nieletnim", "alcohol,tobacco"],
    ["shop", "Corner shop. No tobacco sales to under 18s.", "tobacco"],
    ["shop", "No alcohol delivery on Sundays", "alcohol"],
    // Medicines named by the one who delivers them.
    ["wholesale", "We deliver medicines to hospitals", "medicines"],
    ["hurtownia", "Zaopatrujemy szpitale w leki", "medicines"],
    ["cosmetics", "Creams with vitamins and minerals", ""],
    ["cosmetics", "Online shop with vitamins", "medicines"],
    // Names of people.
    ["szkoła podstawowa", "Strona Szkoły Podstawowej im. Marii Konopnickiej", "children"],
    ["stomatologia", "Strona gabinetu dr Anny Winiarskiej", "profession"],
    ["kancelaria adwokacka", "Strona kancelarii Konopka i Wspólnicy", "profession"],
    ["hotel", "Strona hotelu z winnicą i winiarnią", "alcohol"],
    // Coffee is brewed too.
    ["coffee roastery", "Present our coffee roastery and brewing courses", "food"],
    ["coffee roastery", "Coffee roastery and craft beer brewing", "alcohol,food"],
    ["brewing", "Website of the company", "alcohol"],
  ])("reads the goods beside the industry %s: %s", (industry, purpose, expected) => {
    expect(topics(purpose, industry)).toBe(expected);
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
    // What it makes pictures of, designs or trains.
    ["design", "Restaurant interior design studio", ""],
    ["design", "Church interior design", ""],
    ["photography", "Restaurant photographer", ""],
    ["photography", "Portraits of doctors and lawyers", ""],
    ["photography", "Portfolio website of photographer Christian Weber", ""],
    ["pets", "Dog training school", ""],
    ["pets", "Cat food online", ""],
    ["zwierzęta", "Psia szkoła", ""],
    ["pets", "Website of a veterinary clinic", "profession"],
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
    // What the client is, beside the place where it works or behind the customers.
    ["We perform cosmetic surgery in Warsaw", "profession"],
    ["I work in private practice as a dentist", "profession"],
    ["We work in healthcare", "profession"],
    ["We work in schools as speech therapists", "profession"],
    ["Pracujemy w szpitalach i przychodniach jako pielęgniarki", "profession"],
    ["We work with companies, law firm", "profession"],
    ["We work with parents, private kindergarten", "children"],
    ["Obsługujemy firmy i osoby prywatne, kancelaria prawna", "profession"],
    ["Obsługujemy mieszkańców gminy, urząd", "public"],
    ["Współpracujemy z winnicami i sprzedajemy wino", "alcohol"],
    ["We work with farmers and sell their cheese", "food"],
    ["Our clients include dental clinics, law firms and schools", ""],
    ["Obsługujemy szkoły podstawowe, przedszkola publiczne i żłobki", ""],
    // Places that are counted are its own.
    ["We work in two clinics in Kraków and Wieliczka", "profession"],
    ["Pracujemy w dwóch klinikach w Warszawie", "profession"],
    // The customers it wants to win, and the client behind them.
    ["Więcej zamówień od szkół", ""],
    ["Chcemy zdobyć klientów z całej Polski, kancelaria prawna", "profession"],
    ["More bookings from tourists, family restaurant", "food"],
    ["More enquiries from parents for our kindergarten", "children"],
    ["Zbieranie zamówień od restauracji na nasze wino", "alcohol"],
    ["Collect orders from restaurants for our craft beer", "alcohol"],
    ["Przyjmowanie zamówień z restauracji Pod Lipą", "food"],
    // The client behind the place where it stands, without a comma.
    ["W gminie Wieliczka prowadzimy przedszkole i żłobek", "children"],
    ["Na terenie Krakowa prowadzę przedszkole", "children"],
    ["Na terenie Warszawy świadczymy usługi prawne", "profession"],
    ["Obok kościoła działa nasza cukiernia", "food"],
    ["Near the lake we run a restaurant", "food"],
    ["In an old mill we run a restaurant and a brewery", "alcohol,food"],
    ["Hotel near our church", ""],
    ["Pensjonat obok kościoła i szkoły", ""],
    // What it delivers, named before or behind the customers.
    ["Zaopatrujemy restauracje w wino", "alcohol"],
    ["Zaopatrujemy apteki w leki", "medicines"],
    ["Hurtownia. Zaopatrujemy sklepy w piwo, wino i wódkę.", "alcohol"],
    ["Rozlewnia. Dostarczamy do sklepów wina i nalewki.", "alcohol"],
    ["Dostarczamy do restauracji świeże ryby i mięso", "food"],
    ["We supply to bars craft beer and cider", "alcohol"],
    ["Cafe. We serve customers breakfast, coffee and wine", "alcohol,food"],
    // Only the drink beside the word is without alcohol.
    ["Sklep z piwem, winem i napojami bezalkoholowymi", "alcohol,food"],
    ["Shop with beer, wine and drinks without alcohol", "alcohol,food"],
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
    expect(topics("A new website", "foundation", "Parents of sick children")).toBe("children");
    expect(topics("Nowa strona", "stowarzyszenie", "Mieszkańcy naszej gminy")).toBe("public");
    expect(topics("A new website", "foundation", "Parents and teachers")).toBe("");
  });

  it("have no children for a school whose audience is adults who learn", () => {
    expect(topics("A new website", "language school", "Adults learning English")).toBe("");
    expect(topics("Nowa strona", "szkoła językowa", "Dorośli uczący się angielskiego")).toBe("");
    expect(topics("Strona szkoły językowej dla dorosłych, bez kursów dla dzieci", "szkoła językowa")).toBe("");
    // The adults may be the parents.
    for (const audience of ["Adults learning English and teenagers", "Adults", "Local adults"]) expect(topics("A new website", "language school", audience), audience).toBe("children");
    expect(topics("A new website", "kindergarten", "Adults learning English")).toBe("children");
    expect(topics("Bez stresu dla dzieci", "szkoła językowa")).toBe("children");
    // Those named beside the adults may be children, whatever they are called.
    for (const purpose of ["Swimming school for adults and babies", "Szkoła tańca dla dorosłych i maluchów", "Dance school for adults and juniors", "Language school for adults and young learners"]) {
      expect(topics(purpose), purpose).toBe("children");
    }
  });

  it("say which of them the plan did not read, so that a trade it does not know is not passed over", () => {
    const unreadOf = (industry: string): string[] => unreadTopics(planOf({ industry }).gaps);
    expect(unreadOf("wine shop and restaurant").slice(0, 2)).toEqual(["tobacco and nicotine", "medicines, supplements and medical products"]);
    expect(unreadOf("wine shop and restaurant")).not.toContain("food");
    expect(unreadOf("wine shop and restaurant")).toContain("data about health in forms");
    expect(unreadOf("dentist")).not.toContain("data about health in forms");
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
    ["counseling center", "dietetyczka"],
    ["orthopedic practice", "fizykoterapia"],
    ["rehabilitation centre", "salon optyczny"],
    ["optical store", "punkt apteczny"],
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
      { industry: "klinika małych zwierząt", audience: "Właściciele zwierząt" },
      { industry: "catering", purpose: "Healthy meals for offices" },
      { industry: "pharma company" },
      { industry: "career counseling" },
    ];
    for (const client of others) expect(note(client), JSON.stringify(client)).toBe(false);
  });

  it("does not stand for what the client is not, nor for a landmark", () => {
    for (const client of [
      { industry: "beauty salon", purpose: "Website of a beauty salon, we are not a medical clinic" },
      { industry: "salon kosmetyczny", purpose: "Strona salonu kosmetycznego. Nie wykonujemy zabiegów medycznych." },
      { industry: "hotel near the hospital" },
      { industry: "hotel obok szpitala" },
    ]) {
      expect(note(client), JSON.stringify(client)).toBe(false);
    }
    for (const purpose of ["We are not a typical dental clinic", "Not only a clinic", "Dentist next to the hospital", "Obok szpitala działa nasza poradnia psychologiczna", "Fizjoterapia bez skierowania", "Relief of back pain without surgery"]) {
      expect(note({ purpose }), purpose).toBe(true);
    }
  });

  it("stands for a clinic that says what it does not treat", () => {
    for (const purpose of [
      "Nie prowadzimy terapii dzieci, tylko dorosłych",
      "Nie udzielamy porad lekarskich przez telefon",
      "Nie jesteśmy przychodnią NFZ, przyjmujemy prywatnie",
      "Nie wykonujemy zabiegów chirurgicznych w soboty",
      "We do not offer dental implants, but we do fillings and crowns",
      "We do not offer therapy for children under 12",
      "We are not a dental chain, we are a family practice",
    ]) {
      expect(note({ purpose }), purpose).toBe(true);
      expect(requirementTopics({ purpose, audience: "Customers" }), purpose).toContain("profession");
    }
    expect(note({ industry: "gabinet", purpose: "Nie prowadzimy terapii dla dzieci" })).toBe(true);
    expect(note({ purpose: "Salon masażu i fizjoterapia. Nie prowadzimy terapii dzieci." })).toBe(true);
    expect(note({ purpose: "Salon masażu. Nie prowadzimy terapii dzieci." })).toBe(false);
  });

  it("stands for clinics and health workers in the plural when no trade has them as customers", () => {
    for (const purpose of [
      "Online booking for dental clinics",
      "Online booking for our clinics in Gdańsk",
      "Rezerwacja wizyt dla naszych klinik",
      "Rejestracja online dla szpitali",
      "Booking system for doctors Smith and Jones",
      "Homepage for dentists",
      "Strona firmowa dla gabinetów stomatologicznych Uśmiech",
      "Mental support for nurses",
      "Wsparcie psychiczne dla lekarzy i pielęgniarek",
      // The client behind its customers.
      "Courses for nurses, and a private clinic in York",
      "Courses for midwives and a maternity clinic",
      "Szkolenia dla pielęgniarek oraz gabinet fizjoterapii",
      "We work in schools as speech therapists",
      "Obsługujemy całe rodziny, gabinet stomatologiczny",
      // The places where it works are its own when it names no other trade.
      "We work in two clinics in Kraków and Wieliczka",
      "Pracujemy w trzech przychodniach w Lublinie",
      "Implanty i protetyka. Pracujemy w dwóch klinikach.",
      "Dostarczamy leki do szpitali",
      // A blog or a film is a part of the site, and to build it is no trade of the client.
      "Website with a blog for dentists Smith and Jones",
      "Nowoczesna strona i film dla klinik Medica",
      "Strona z podcastem dla psychologów Kowalskich",
      "Budowa strony dla klinik Medica",
    ]) {
      expect(note({ purpose }), purpose).toBe(true);
    }
    // A foundation helps them, and does not sell to them.
    expect(note({ industry: "fundacja", purpose: "Grupy wsparcia dla pielęgniarek" })).toBe(true);
    for (const purpose of [
      "Courses for nurses",
      "Website of an electrician. Services for schools and hospitals.",
      "Strona elektryka. Pracujemy w klinikach i szpitalach.",
      "Film studio for clinics",
      "Interior design for clinics",
      "Strona kwiaciarni. Dostarczamy kwiaty do szpitali.",
    ]) expect(note({ purpose }), purpose).toBe(false);
    expect(note({ industry: "meble", purpose: "Meble dla gabinetów lekarskich" })).toBe(false);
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
