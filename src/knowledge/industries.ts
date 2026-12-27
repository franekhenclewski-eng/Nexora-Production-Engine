import { anyTerm, containsTerm, normalizeText, removeTerms } from "./text.js";
import type { DesignCharacter } from "./vocabulary.js";

/**
 * What the trade of a client means for a website: the character of its design, the topics that the client has to confirm
 * before anything is published, and whether forms may receive health data. A closed table in English and Polish; a trade
 * that is not in it changes nothing. It names topics only: no entry says what a law requires.
 */

const TOPICS = {
  alcohol: "alcohol (permits, sale and delivery at a distance, age check, advertising)",
  tobacco: "tobacco and nicotine (whether they may be shown or sold online, age check, advertising)",
  medicines: "medicines, supplements and medical products (who may sell them online, prescriptions, claims, required notices)",
  weapons: "weapons and other dangerous goods (permits, buyer checks, delivery)",
  gambling: "gambling (licence, age check, advertising)",
  adult: "content or goods for adults (age check, what may be shown)",
  profession: "a regulated profession or licensed activity (what may be advertised and how, licence or register details, confidentiality of enquiries)",
  public: "a public body (accessibility of the website and its statement, public information that has to be published, e.g. BIP in Poland)",
  children: "children and pupils (consent for their pictures and names, their data in forms)",
  belief: "belief, politics or union membership (forms, pictures and donations that reveal them)",
  food: "food (ingredients and allergens, origin, health claims)",
} as const;

/** A group of duties that a trade may have; the text names what to confirm. */
export type RequirementTopic = keyof typeof TOPICS;
export const topicText = (topic: RequirementTopic): string => TOPICS[topic];
const TOPIC_ORDER = Object.keys(TOPICS) as RequirementTopic[];

/** What is sold counts wherever it is named: a hotel may also have a wine shop. */
const GOODS: ReadonlySet<RequirementTopic> = new Set(["alcohol", "tobacco", "medicines", "weapons", "gambling", "adult"]);
export const isGoods = (topic: RequirementTopic): boolean => GOODS.has(topic);

interface TradeOptions {
  topics?: readonly RequirementTopic[];
  /** Says how a business works, not in what trade ("wholesale", "foundation"): the purpose is read as well. */
  general?: true;
  /** Teaches grown-ups as well: said to be for adults, it has no topic "children". */
  allAges?: true;
  /** Works for other trades: a trade named beside it is that of its customers ("law firm software", "hotel furniture"). */
  supplier?: true;
}

interface Trade extends TradeOptions {
  character: DesignCharacter;
  /** Matches any term with the rest of its last word, to take it out of the text. */
  pattern: RegExp;
}

const split = (terms: string): string[] => terms.split(",").map((term) => term.trim());
/** The longest term first: an alternation takes the first that fits ("sushi" would leave the "bar" of "sushi bar"). */
const consuming = (terms: string): RegExp =>
  new RegExp(`(?:${anyTerm(split(terms).sort((a, b) => b.length - a.length)).source})[a-z0-9]*`, "g");
const trade = (character: DesignCharacter, terms: string, options: TradeOptions = {}): Trade => ({
  character,
  pattern: consuming(terms),
  ...options,
});

/** Who treats or cares for people. One list for the trade and for the note on health data, so that neither forgets a profession. */
const HEALTH_PROFESSIONS =
  "health, healthcare, health care, health cent*, health servic*, medical*, medicine, clinic*, hospital, " +
  "blood donation*, krwiodawst*, dental*, dentist*, doctor, doctors, doctor's, physician*, surgeon*, surgery, " +
  "nurse, nursing*, midwi*, therap*, physio*, psycholog*, psychotherap*, psychiatr*, counsell*, counselor*, " +
  "orthodon*, dietitian*, dietician*, nutritionist*, speech therap*, optician*, optometr*, podiatr*, " +
  "chiropract*, osteopat*, chiropraktyk*, care home*, elderly care, senior care, home care, paediatr*, pediatr*, " +
  "dermatolog*, gynaecolog*, gynecolog*, cardiolog*, neurolog*, urolog*, oncolog*, radiolog*, allergolog*, " +
  "endocrinolog*, gastroenterolog*, ophthalmolog*, internist*, aesthetic medicine, klinik*, przychodni*, " +
  "szpital*, stomatolog*, dentyst*, ortodon*, lekar*, medyczn*, medycyn*, zdrowi*, zdrowot*, pielegniar*, " +
  "polozn*, szkol* rodzenia, fizjoterap*, terapi*, terapeut*, psychoterap*, rehabilitac*, dietetyk*, " +
  "poradni* dietetyczn*, gabinet* dietetyczn*, logoped*, optyk*, okulist*, podolog*, dom* opieki, dom* seniora, " +
  "opiek* nad osobami starsz*, opiek* senior*, sanatori*, kardiolog*, ginekolog*, ortoped*, chirurg*, onkolog*, " +
  "alergolog*, endokrynolog*, gastrolog*, laryngolog*, reumatolog*, laboratori* diagnostyczn*, " +
  "leczen* uzaleznien";

/** Phrases with the word of a trade in another meaning. */
const NO_TRADE = consuming(
  "marketing site*, marketing website*, marketing web site*, marketing page*, legal notice*, legal page*, legal document*, legal text*, legal requirement*, " +
    "alcohol free, non alcoholic, bez alkoholu, wine glass*, wine rack*, wine fridge*, wine label*, kielisz* do win*, szklo do win*, etykiet* na win*, " +
    "power bank*, data bank*, photo bank*, box office*, home office*, state of the art, art of, in the event, old school, new school, church street, church road, " +
    "social media link*, social media profile*, media kit*, prawo do, foundation cream*, magazyn* energii, bar code*, food for thought, " +
    "bar stool*, bar exam*, beer mat*, wine cabinet*, szaf* na wino, szaf* do wina, lodowk* na wino, cotton gin*, church hall*, former school*, tax free, " +
    "bartending school*, computer doctor*, pc doctor*, phone doctor*, shoe doctor*, car doctor*, phone clinic*, " +
    "full of vitamins, rich in vitamins, source of vitamins, bogat* w witaminy",
);

/**
 * The trades in the order they are read. The words of one are taken out of the text before the next is read, so a phrase
 * stands above the word it contains ("driving school" above "school"), and the first trade found gives the character.
 */
const TRADES: readonly Trade[] = [
  trade("practical", "medical equipment, medical device*, medical suppl*, dental equipment, dental suppl*, sprzet* medyczn*, sprzet* rehabilitacyjn*, sprzet* stomatologiczn*, wyrob* medyczn*, material* stomatologiczn*", { topics: ["medicines"] }),
  trade("calm", "medical school*, law school*, school of law, business school*, szkol* medyczn*, szkol* wyzsz*, wyzsz* szkol*, doctoral school*, szkol* doktorsk*, health and safety, bhp"),
  trade("calm", "coding school*, programming school*, coding course*, szkol* programowania, kurs* programowania, nauk* programowania"),
  trade("practical", "driving school*, driving instructor*, driving lesson*, szkol* jazdy, nauk* jazdy, prawo jazdy, osrod* szkolenia kierowcow", { topics: ["profession"] }),
  trade("bold", "video game*, computer game*, gaming, game studio*, gier komputerowych, gry komputerowe, gry wideo, esport*, e sport*"),
  trade("warm", "food bank*, bank* zywnosci", { topics: ["food"], general: true }),
  trade("warm", "cooking school*, cooking class*, cooking course*, szkol* gotowania, kurs* gotowania, warsztat* kulinarn*", { topics: ["food"] }),
  trade("practical", "shopping cent*, shopping mall*, galeri* handlow*, centr* handlow*, park* handlow*", { general: true }),
  // "Win" alone is also an English verb.
  trade("practical", "hurtowni* win, hurtow* sprzedaz* win, sprzedaz* win, import* win, producen* win, dystrybu* win, degustac* win", { topics: ["alcohol"] }),
  trade("practical", "hurtowni* lekow, dystrybu* lekow, producen* lekow, import* lekow", { topics: ["medicines"] }),
  // Suppliers of other trades.
  trade("practical", "software, oprogramowan*, saas, it services, it company, it compan*, it support, it consult*, it outsourcing, uslug* it, firm* it, branz* it, informatyk*, informatyczn*, web develop*, app develop*, aplikacj* mobiln*, tworzenie stron, hosting*, ai, data analytics, robotic*, cybersecurity, cyber security, cyberbezpieczenstw*, data center*, legal tech, legaltech, medtech, edtech, fintech, proptech, artificial intelligence, sztuczn* inteligencj*, telecom*, telekomunikac*", { supplier: true }),
  trade("editorial", "marketing*, advertising*, agencj* reklamow*, reklam*, branding, seo, public relations, pr agenc*, agencj* pr, web design*, seo agenc*, agencj* seo, agencj* interaktywn*, digital agenc*, creative agenc*, agencj* kreatywn*", { supplier: true }),
  trade("practical", "equipment, supplies, furniture, machine*, wyposazen*, sprzet*, mebl*, maszyn*, narzedz*, tools, tool shop*, uniform*, odziez* robocz*, workwear, packaging, opakowan*", { supplier: true }),
  trade("practical", "construction*, builder*, building compan*, building contractor*, renovat*, renowac*, remont*, budow*, cleaning*, sprzatan*, sprzatajac*", { supplier: true }),
  // How a business sells or makes, whatever it is.
  trade("practical", "wholesal*, hurtowni*, hurtow*, hurt, distributor*, distribution, dystrybu*, importer*, exporter*, eksporter*, manufactur*, producer*, producen*, produkcj* przemyslow*, factor*, fabryk*, przemysl*, industrial*, logist*, spedyc*, freight*, haulage, transport*, courier*, kurier*, warehous*, magazynowan*, self storage, przeprowadzk*, moving compan*, removals", { general: true }),
  trade("calm", "hospice*, hospicj*, funeral*, undertaker*, cremat*, cemeter*, pogrzeb*, krematori*, cmentar*, nagrob*, tombstone*, headstone*", { topics: ["profession"] }),
  // Animals.
  trade("calm", "veterinar*, weterynar*, vet, vet clinic*, animal clinic*, animal hospital*", { topics: ["profession"] }),
  trade("warm", "animal shelter*, dog*, cats, cattery, pet, pet shop*, pet store*, pet food*, kennel*, grooming, groomer*, schronisk* dla zwierz*, zwierz*, zoologiczn*, dla psow, dla kotow, psi fryzjer*, hodowl*, karm* dla ps*, karm* dla kot*, horse riding, riding school*, jazd* konn*, stadnin*"),
  // Culture and look, where the head word is one of a studio, not of the thing in its pictures.
  trade("editorial", "food photograph*, product photograph*, school photograph*, fotograf* kulinarn*, fotograf* produktow*, photograph*, fotograf*, film produc*, film studio*, video produc*, videograph*, produkcj* film*, wideofilm*, art restorat*, restoration of art, restaurac* dziel*, restaurac* zabyt*, restaurac* mebli, konserwac* zabyt*, konserwac* dziel*"),
  trade("editorial", "luxury, luksus*, fashion*, moda, mody, modow*, lingerie, bielizn*, clothing, clothes, apparel, odziez*, ubran*, boutique*, butik*, jewel*, jubiler*, bizuter*, watchmak*, zegarmistrz*, yacht*, jacht*", { general: true }),
  // Public bodies.
  trade("calm", "municipal*, city council*, town council*, town hall*, city hall*, parish council*, borough council*, county council*, local council*, local government*, local authorit*, government*, public administration, public authorit*, public body, public bodies, public sector, public institution*, public school*, state school*, ministries, ministry of, urzad*, urzed*, gmin*, starostw*, samorzad*, administracj* publiczn*, administracj* rzadow*, administracj* samorzadow*, instytucj* publiczn*, ministerstw*, soltys*, solectw*, osrod* pomocy spolecznej, powiatow* centrum, straz* miejsk*, straz* pozarn*, fire department*, fire brigade*, police, policj*, district court*, sad rejonowy, sad okregowy, embassy, embassies, ambasad*, consulate*, konsulat*, mops, gops, public universit*", { topics: ["public"] }),
  trade("editorial", "public librar*, city librar*, town librar*, municipal librar*, library, libraries, bibliotek*, city museum*, national museum*, regional museum*, muze* narodow*, muze* miejsk*, muze* regionaln*, muze* panstwow*, dom* kultury, osrod* kultury, centrum kultury", { topics: ["public"] }),
  // Belief and politics.
  trade("calm", "church*, parish*, parafi*, kosciol*, kosciel*, diecez*, diocese*, dioces*, zakon, zakonn*, klasztor*, monaster*, convent, convents, synagog*, mosque*, meczet*, buddhis*, buddyj*, buddyz*, hindu temple*, religio*, religij*, faith based, christian*, chrzescij*, catholic*, katolic*, islam*, jewish, evangelical*, ewangelic*, protestan*, duszpaster*, kaplic*, chapel*, pielgrzym*, pilgrim*, rekolekc*, wspolnot* wyznaniow*, zwiaz* wyznaniow*", { topics: ["belief"] }),
  trade("calm", "political*, politician*, parti* polityczn*, polityczn*, election campaign*, electoral, wyborcz*, trade union*, labour union*, labor union*, zwiaz* zawodow*", { topics: ["belief"] }),
  // Children, before health and schools: the reader is a parent.
  trade("warm", "plant nurser*, tree nurser*, garden nurser*, szkolk* drzew*, szkolk* roslin*, szkolk* krzew*, garden cent*, centrum ogrodnicz*"),
  trade("warm", "kindergarten*, preschool*, pre school*, nursery, nurseries, day nurser*, day care, daycare*, childcare*, child care, childmind*, babysit*, nanny, nannies, creche*, montessori*, after school*, playroom*, playgroup*, soft play, kids club*, kid's club*, children's, childrens, kids', for children, for kids, for toddlers, for babies, birthday part*, summer camp*, youth club*, scout*, orphanage*, newborn*, przedszkol*, zlob*, klubik*, opiek* nad dziecmi, opiekun* dziec*, niani*, swietlic*, sal* zabaw, bawialni*, koloni* letni*, polkoloni*, obozy dla dzieci, harcer*, dzieciec*, dla dzieci, dla malych dzieci, dla niemowl*, dla maluch*, dom* dziecka, noworodk*, urodzin* dla dzieci, szkolk* pilkarsk*, szkolk* sportow*", { topics: ["children"] }),
  // Health and other professions; a trade is calm where people come with a worry.
  trade("calm", "pharmac*, farmaceut*, aptek*, chemist, chemists, vitamin shop*, vitamin store*, vitamins, witaminy, witaminami, herbalist*, herbal medicine*, herbal shop*, zielarsk*, zielarni*, supplement*, suplement*, cbd, cannabis, hemp shop*, konop*, marihuan*, medicinal, sports nutrition, odzywk* sportow*, sprzedaz* lekow, lek* na recepte, lek* bez recepty", { topics: ["medicines"] }),
  trade("calm", "health food*, zdrow* zywnos*", { topics: ["food"] }),
  trade("bold", "health club*"),
  // Advice on money and work, by a word that health uses too.
  trade("calm", "debt counsel*, credit counsel*", { topics: ["profession"] }),
  trade("calm", "career counsel*, careers counsel*"),
  trade("practical", "tree surgeon*, tree surgery"),
  trade("calm", HEALTH_PROFESSIONS, { topics: ["profession"] }),
  trade("calm", "law, law firm*, law office*, law practice*, lawyer*, attorney*, solicitor*, barrister*, bar association*, legal*, notar*, mediator*, mediation*, bailiff*, kancelari*, adwoka*, radc* prawn*, radcow prawn*, prawnik*, prawnicz*, prawnicy, prawo, pomoc* prawn*, uslug* prawn*, obslug* prawn*, porad* prawn*, doradztw* prawn*, komorni*, mediacj*, rzeczni* patentow*, patent attorney*, sworn translat*, certified translat*, tlumacz* przysiegl*", { topics: ["profession"] }),
  trade("calm", "accountan*, accounting, bookkeep*, tax advis*, tax advice, tax consult*, tax prepar*, tax return*, tax, auditor*, payroll, ksiegow*, rachunkow*, doradc* podatkow*, doradztw* podatkow*, uslug* podatkow*, podatk*, bieg* rewident*, kadr* i plac*", { topics: ["profession"] }),
  trade("calm", "insurance*, insurer*, ubezpiecz*, bank, banking, bankow*, loan*, kredyt*, pozyczk*, leasing*, mortgage*, financial*, finance, finans*, investment*, investing, inwestycyjn*, stockbroker*, asset management, debt collect*, windykac*, crypto*, kryptowalut*, currency exchange*, kantor*, factoring, faktoring*", { topics: ["profession"] }),
  trade("calm", "real estate*, estate agen*, letting agen*, realtor*, property, properties, property develop*, property manag*, nieruchomos*, deweloper*, zarzadc* nieruchomosci", { topics: ["profession"] }),
  trade("editorial", "interior*, architekt* wnetrz*, landscape architect*, wnetrz*, architekt* krajobrazu, furniture design*, graphic design*, projektowan* graficzn*, designer*, design studio*"),
  trade("editorial", "architect*, architekt*", { topics: ["profession"] }),
  trade("calm", "detective*, private investigator*, detektyw*, security guard*, security compan*, security service*, ochron* osob*, ochron* mienia, agencj* ochrony, recruitment*, recruiter*, employment agenc*, staffing, headhunt*, rekrutac*, agencj* pracy, agencj* zatrudnienia, posrednictw* pracy", { topics: ["profession"] }),
  trade("practical", "surveyor*, geodet*, geodez*, taxi*, taksow*, przewoz* osob, waste*, odpad*, recycling, recykling*", { topics: ["profession"] }),
  // Goods with rules of their own.
  trade("practical", "tobacco*, cigar*, vape*, vaping, nicotine*, shisha*, tyton*, papieros*, e papieros*, cygar*, nikotyn*, trafik*", { topics: ["tobacco"] }),
  trade("practical", "weapon*, firearm*, gun shop*, ammunition, knife shop*, knives, sklep* z nozami, noze kolekcjonersk*, noze mysliwsk*, firework*, bron paln*, broni paln*, sklep* z bronia, bron mysliwsk*, amunicj*, sklep* mysliwsk*, fajerwerk*, pirotechni*", { topics: ["weapons"] }),
  trade("bold", "casino*, gambling, betting, bookmaker*, lotter*, kasyn*, bukmacher*, loteri*, hazard*", { topics: ["gambling"] }),
  trade("editorial", "sex shop*, sex toy*, erotic*, adult content, adult shop*, erotyk*, erotyczn*", { topics: ["adult"] }),
  trade("calm", "alcoholism, alcohol addiction*, alcohol rehab*, alkoholizm*, uzaleznien* od alkoholu, uzaleznien* alkoholow*", { topics: ["profession"] }),
  trade("bold", "night club*, nightclub*, nightlife, klub* nocn*, zyci* nocn*, dyskotek*, disco, cocktail bar*, koktajlbar*, music club*, klub* muzyczn*", { topics: ["alcohol"] }),
  trade("warm", "pub, puby, pubu, wine bar*, winebar*, beer garden*, tavern*, tawern*", { topics: ["alcohol", "food"] }),
  trade("warm", "alcohol*, wine, wines, wineries, winery, vineyard*, winemak*, beer, craft beer*, brewer*, brewing, spirits, liquor*, vodka*, whisky*, whiskey*, rum, gin, cider*, liqueur*, distiller*, alkohol*, wino, wina, winem, winami, winach, winu, winnic*, winiar*, winotek*, enotek*, enoturyst*, piwo, piwa, piwem, piw, browar*, wodk*, nalewk*, likier*, cydr*, miod* pitn*, gorzeln*, destylarni*, monopolow*", { topics: ["alcohol"] }),
  // Occasions.
  trade("warm", "wedding*, bridal*, slubn*, slub, sluby, wesel*, florist*, flower*, flowers, kwiaciarn*, kwiat*, florystyk*, florystyczn*"),
  trade("bold", "festival*, festiwal*, conference*, konferenc*, trade fair*, exhibition organi*, targi, targow*, concert*, koncert*"),
  // Beauty, food and stay.
  trade("warm", "beauty*, drugstore*, drogeri*, perfum*, hair*, barber*, nail salon*, nail studio*, nail bar*, brow bar*, lash*, cosmetic*, cosmetolog*, makeup*, make up, spa, spa salon*, massage*, manicur*, pedicur*, tanning*, wellness*, kosmet*, fryzj*, uroda, urody, paznok*, rzes*, masaz*, solari*, makijaz*"),
  trade("warm", "bakery, bakeries, baker, bakers, baking, pastry, patisser*, confection*, cake*, restaurant*, cafe*, coffee*, tea shop*, tea room*, pizz*, bistro*, eatery, eateries, diner, canteen*, catering*, caterer*, gastro*, food*, sushi, sushi bar*, tea house*, supermarket*, beekeep*, bar przekask*, kebab*, burger*, ice cream*, gelat*, butcher*, cheese*, dairy, dairies, grocer*, greengrocer*, deli, delicatessen*, farm shop*, chocolat*, chocolate bar*, candy bar*, cereal bar*, protein bar*, honey, apiar*, drinks, beverage*, napoj*, meat, meats, miesn*, mieso, miesa, spice*, vegan*, snack bar*, salad bar*, coffee bar*, espresso bar*, juice bar*, smoothie bar*, milk bar*, dessert bar*, piekar*, cukier*, cukiern*, ciasta, tort, torty, tortow, restaurac*, kawiar*, kawa, kawy, herbaciar*, herbat*, bar mleczn*, bary mleczn*, stolowk*, jadlodaj*, gospoda, karczm*, lody, lodziar*, masar*, wedlin*, rzezni*, serowar*, sery, nabial*, mleczar*, spozywcz*, delikates*, warzyw*, owoc*, czekolad*, miod, miody, pasiek*, przypraw*, wegan*, zywnos*, diet* pudelkow*", { topics: ["food"] }),
  trade("bold", "bar, bary, baru", { topics: ["alcohol", "food"] }),
  trade("warm", "travel agen*, tour operator*, biur* podrozy, organizator* turystyki", { topics: ["profession"] }),
  trade("warm", "hotel*, hostel*, motel*, guest house*, guesthouse*, bed and breakfast*, b&b, holiday home*, holiday let*, holiday rental*, vacation rental*, accommodation*, campsite*, camping*, glamping*, holiday cottage*, resort*, hospitality, tourism, travel, tour guide*, pensjonat*, agroturyst*, nocleg*, apartamenty na wynajem, wynajem apartament*, domki, domkow, domk* letniskow*, kemping*, schronisk*, hotelars*, turysty*, podroz*, przewodni* turystyczn*, uzdrowisk*"),
  // Sport, dance and entertainment. Yoga is exercise, but nobody comes for noise.
  trade("calm", "yoga, joga, jogi, pilates, meditat*, medytac*, mindfulness"),
  trade("bold", "fitness*, gym, gymnast*, crossfit*, personal train*, sport*, football*, tennis*, golf*, swimming*, climbing*, ski, skiing, sailing, kayak*, bike*, bicycle*, fishing, jiu jitsu, bjj, martial art*, boxing*, karate, judo, dance*, dancing, cycling*, silown*, trener* personaln*, pilkarsk*, tenis*, plywa*, basen*, narty, narciarsk*, zeglar*, kajak*, rower, rowery, wedkar*, wspinaczk*, sztuk* walki, boks*, taniec, tanca, taneczn*, rowerow*"),
  trade("bold", "event, eventy, eventow*, imprez*, entertainment*, rozrywk*, dj, escape room*, pokoj* zagadek, paintball*, karting*, laser tag, bowling*, kregieln*, theme park*, amusement park*, park* rozrywki, circus*, cyrk*"),
  // Culture and media.
  trade("editorial", "museum*, muze*, art, arts, artist*, artyst*, artwork*, sztuka, sztuki, painter*, malarstw*, sculpt*, rzezb*, theatre*, theater*, teatr*, opera, opery, oper, ballet*, balet*, philharmon*, filharmon*, orchestr*, orkiestr*, choir*, chor, recording studio*, studio nagran, illustrat*, ilustrat*, copywrit*, music*, muzyk*, muzyczn*, cinema*, kino, kina, film*, gallery, galleries, galeri* sztuki, galeria, galerie, writer*, author, pisarz*, pisark*, publish*, publisher*, wydawnic*, magazine*, magazyn internetow*, magazyn kultur*, magazyn literack*, magazyn lifestyl*, czasopism*, newspaper*, gazet*, press, prasa, media, podcast*, radio*, television*, telewiz*, journalis*, dziennikar*, blog*, culture, cultural*, kultur*, heritage, dziedzictw*, antique*, antyk*, auction house*, dom* aukcyjn*, ceramic*, ceramik*, tattoo*, tatuaz*, bookshop*, bookstore*, ksiegarn*, design*"),
  // Technical trades.
  trade("practical", "painter and decorator*, painting and decorating, malarz* pokojow*, stonemason*, kamieniar*, glazier*, szklarz*, sawmill*, tartak*, scrap*, zlom*, towing, pomoc* drogow*, motorcycle*, motocykl*, kuchni* na wymiar, household appliance*, agd, rtv, building*, roof*, dekar*, dach*, fenc*, ogrodzen*, joiner*, carpent*, stolar*, ciesl*, woodwork*, window*, okna, okien, door*, drzwi, floor*, podlog*, plumb*, hydrauli*, heating*, ogrzewan*, boiler*, hvac, air condition*, klimatyzac*, wentylac*, electric*, elektry*, electronic*, elektroni*, locksmith*, slusar*, metalwork*, steel*, stalow*, welding*, welder*, spawa*, cnc, engineer*, inzynier*, print shop*, printing*, printer*, drukar*, repair*, napraw*, serwis*, car, cars, garage*, mechanic*, mechanik*, warsztat* samochod*, automotive, motoryzac*, samochod*, autoserwis*, tyre*, tire*, wulkaniz*, opon*, blacharsk*, lakierni*, detailing*, cleaner*, laundr*, dry clean*, pralni*, solar*, photovolt*, fotowolt*, energy, energet*, fuel*, paliw*, petrol station*, chemical*, chemiczn*, plastic*, tworzyw*, agricult*, farm*, roln*, forestry, lesnictw*, rental*, wypozyczaln*"),
  // The home, gifts and handwork.
  trade("warm", "garden*, landscap*, ogrod*, handmade*, handicraft*, craft*, rekodziel*, rzemiosl*, toy*, zabawk*, gift*, prezent*, upomin*, candle*, swiec*, home decor*, dekoracj*, tailor*, dressmak*, shoemak*, krawiec*, krawc*, szewc*, szewsk*, baby product*, baby shop*, board game*, gry planszowe, gier planszowych, knitting*, pottery"),
  // Schools and training.
  trade("calm", "universit*, college*, uczelni*, uniwersyt*, politechnik*, adult education"),
  trade("calm", "school*, szkola, szkoly, szkole, szkol, szkolu, szkoln*, licea, liceum*, technikum*, tutor*, private lesson*, korepetyc*, language school*, pupils", { topics: ["children"], allAges: true }),
  trade("calm", "education*, edukac*, oswiat*, course*, kurs, kursy, kursow*, training*, szkolen*, akademi*, academy, academies, e learning, elearning", { general: true }),
  // Organisations and advice.
  trade("calm", "senior club*, klub* senior*, hr, charit*, foundation*, ngo, non profit*, nonprofit*, non governmental*, food bank*, bank* zywnosci, association*, fundacj*, stowarzyszen*, organizacj* pozarzadow*, volunt*, wolontar*, consult*, doradz*, doradc*, doradzt*, coach*, translat*, tlumacz*, business service*, uslug* dla firm", { general: true }),
];

/** Who a business works for, a clause that says nothing about its own trade: "software for law firms". */
const OWN = "(?:our|my|nasz[a-z]*|moj[a-z]*)";
const YOUNG = "(?:(?:the|our|small|young|school|malych|mlodszych|starszych) )?(?:children|kids|babies|toddlers|teenagers|pupils|dzieci|niemowl[a-z]*|maluch[a-z]*|uczniow|przedszkolak[a-z]*)";
const ANIMALS = "(?:dogs|cats|pets|animals|horses|psow|kotow|koni|zwierzat)";
const FOND = "(?:[a-z']+ ){1,3}(?:lovers|enthusiasts|fans|connoisseurs)|(?:milosnik|koneser|fan)[a-z]*";
const KEPT = `(?!(?:${OWN}|${YOUNG}|${ANIMALS}|${FOND})(?![a-z]))`;
const CUSTOMERS = new RegExp(`(?<![a-z0-9])(?:for|dla) ${KEPT}[^;.()]*`, "g");
/** In a purpose the site itself is often "for" the client: "Website for a law firm", "Strona internetowa dla parafii". */
const SITE = "(?:site|website|websites|page|portal|app|application|shop|store|presence|platform|strona|strony|strone|stronie|www|internetowa|internetowej|internetowy|serwis|serwisu|witryna|witryny|sklep|sklepu|aplikacja|wizytowka|one)";
const CUSTOMERS_IN_PURPOSE = new RegExp(`(?<!(?<![a-z0-9])${SITE} )${CUSTOMERS.source}`, "g");
/** Clients it wants to win: "orders from schools". */
const WANTED = /(?<![a-z0-9])(?:orders|enquiries|inquiries|clients|customers|leads|bookings|zamowien[a-z]*|klientow|zapytan[a-z]*) (?:from|among|wsrod|od|z|ze) [^;.()]*/g;
/** Where it stands: "in a former church", "obok urzędu gminy". */
const PLACE = /(?<![a-z0-9])(?:near|next to|close to|opposite|beside|in (?:a|an|the) (?:former|old)|niedaleko|nieopodal|blisko|obok|naprzeciwko|w poblizu|w dawn[a-z]*|w byl[a-z]*|w starym|w starej|w (?:gminie|powiecie)|na terenie|przy) [^,;.()]*/g;
const SERVED = "(?:schools|preschools|kindergartens|nurseries|hospitals|clinics|hotels|restaurants|pubs|shops|stores|offices|churches|parishes|firms|companies|businesses|clients|customers|councils|institutions)";
/**
 * Where it works and whom it supplies, told in a sentence of its own: "We work in schools and churches", "Naszymi klientami
 * są szpitale", "a quartet that plays in churches". "We work in a school" and "We work with children" are its own trade,
 * and what it delivers stays ("We deliver wine to hotels").
 */
const AT_CUSTOMERS = new RegExp(
  `(?<![a-z0-9])(?:${[
    `(?:we|i|who|that|which) (?:(?:also|often|mostly|mainly) )?works? (?:for|in|at|with) (?!an? |the )${KEPT}`,
    `(?:we|i|who|that|which) (?:(?:also|often|mostly|mainly) )?(?:play|perform)s? (?:[a-z]+ ){0,2}(?:in|at) `,
    `(?:we|who|that|which) serves? (?:[a-z]+ ){0,2}${SERVED}(?![a-z])`,
    `(?<=(?<![a-z])(?:suppl(?:y|ies|ying)|deliver(?:s|ing)?) (?:[a-z,]+ ){0,5})to (?!an? |the |you)${KEPT}`,
    "works (?:hang|are shown) in ",
    "our (?:clients|customers) (?:are|include) ",
    `(?:obslugujemy|zaopatrujemy|wspolpracujemy z|pracujemy dla) ${KEPT}`,
    "pracujemy (?:w|we|na) (?:[a-z]+ )?[a-z]+(?:ach|ech)(?![a-z])",
    "(?:gramy|wystepujemy|grajac[a-z]*|wystepujac[a-z]*) (?:w|we|na) ",
    `(?<=(?<![a-z])dostarcza(?:my|jac[a-z]*) (?:[a-z,]+ ){0,5})do ${KEPT}`,
    "(?:naszymi klientami sa|nasi klienci to|wsrod naszych klientow sa) ",
  ].join("|")})[^;:.()]*`,
  "g",
);
const DRINK = "(?:beers?|wines?|drinks?|spirits?|gins?|rums?|cocktails?|ciders?|prosecco|champagnes?|piw[a-z]*|win(?:o|a|em|ami|ach|u)?|napoj[a-z]*|koktajl[a-z]*|szampan[a-z]*|cydr[a-z]*)(?![a-z])";
const DRINKS = `${DRINK}(?:(?:,| and| or| i| oraz| lub) ${DRINK})*`;
/** Drinks without alcohol are food, whatever they imitate: "alcohol-free wine", "piwo bezalkoholowe", "root beer". */
const ALCOHOL_FREE = new RegExp(
  `(?<![a-z0-9])(?:(?:alcohol free|non alcoholic|bezalkoholow[a-z]*) ${DRINKS}|${DRINKS} (?:bezalkoholow[a-z]*|bez alkoholu|without alcohol)|(?:ginger|root) beers?(?![a-z]))`,
  "g",
);
/** Where the first thing named ends: "clinic website with booking software" is no software company. */
const HEAD_END = /[,;.()]| (?:with|and|that|which|z|ze|i|oraz|ktor[a-z]*) /;

/** The trades a text names, in the order of the table; a supplier hides those of its customers. */
function tradesIn(text: string, customers: RegExp): Trade[] {
  let rest = normalizeText(text)
    .replace(/’/g, "'")
    .replace(ALCOHOL_FREE, " drinks ")
    .replace(PLACE, " ")
    .replace(AT_CUSTOMERS, " ")
    .replace(WANTED, " ")
    .replace(customers, " ")
    .replace(NO_TRADE, " , ")
    // Alone in the field it is the trade, in a sentence a pronoun.
    .replace(/^ *it *$/, "it services");
  let head = rest.split(HEAD_END)[0] ?? "";
  const found: Trade[] = [];
  for (const entry of TRADES) {
    if (entry.supplier === true) {
      if (head.search(entry.pattern) >= 0) return [...found, entry];
      continue;
    }
    if (rest.search(entry.pattern) < 0) continue;
    found.push(entry);
    rest = rest.replace(entry.pattern, " , ");
    head = head.replace(entry.pattern, " , ");
  }
  return found;
}

/** The character of a design that suits the trade of `business.industry`; undefined when the table has no such trade. */
export const characterOfIndustry = (industry: string | undefined): DesignCharacter | undefined =>
  industry === undefined ? undefined : tradesIn(industry, CUSTOMERS)[0]?.character;

/**
 * A sector and no trade: "sport" is a football academy for children as well as a tennis club, so the field alone settles
 * no topic. A trade ("hotel", "photographer") does.
 */
const SECTOR = new RegExp(
  "^(?:(?:and|i|oraz|the|industry|sector|branza|sektor|" +
    "sports?|sportowa|recreation|rekreacja|leisure|fitness|wellness|music|muzyka|muzyczna|dance|taniec|entertainment|rozrywka|rozrywkowa|events?|eventy|beauty|uroda|" +
    "culture|kultura|arts?|sztuka|media|blog|blogging|design|photography|fotografia|hospitality|hotelarstwo|hotelarska|tourism|turystyka|turystyczna|travel|podroze|" +
    "pets?|animals|zwierzeta|agriculture|farming|rolnictwo|rolnicza)(?:[ ,|&]+|$))+$",
);
/** Where the client itself ends in a purpose: "Wedding photos in churches", "Hotel z kaplicą". */
const CLIENT_END = /[;.()]| (?:with|z|ze|and|i|oraz|in|w|we|at|na) /;

/** The fields of a brief that say what the client does and for whom. */
export interface BusinessTexts {
  industry?: string | undefined;
  purpose: string;
  audience: string;
}

/** People whom only a parish, a school or an office addresses. */
const AUDIENCE_TOPICS: ReadonlyArray<readonly [readonly string[], RequirementTopic]> = [
  [["parishioner*", "churchgoer*", "worshipper*", "parafian*", "wierni", "wiernych"], "belief"],
  [["pupils", "schoolchildren", "preschooler*", "parents of children", "uczniow*", "przedszkolak*", "rodzice dzieci"], "children"],
  [["residents of the municipalit*", "residents of the commune", "mieszkan* gminy", "mieszkan* powiatu", "petenc*"], "public"],
];

/** Read in the texts themselves, because "for adults" is taken out of them as the customers of a trade. */
const FOR_ADULTS = /(?<![a-z])(?:for adults|adult (?:learners|education|courses|classes)|dla doroslych)(?![a-z])/;
const CHILDREN = /(?<![a-z])(?:child|kids?(?![a-z])|toddler|teenager|teens|pupil|youth|dzieci|dziecka|mlodziez|uczni|nastolat|przedszkol)/;

/**
 * The topics that the trade makes the client confirm, in the order of the table. The short field `industry` decides; the
 * purpose is a sentence, and is read for the trade only when the industry names none, but always for goods that are sold.
 * Beside a mere sector ("sport") the client that the purpose begins with is read too.
 * The audience is read last, for the few groups that tell the trade.
 */
export function requirementTopics({ industry, purpose, audience }: BusinessTexts): RequirementTopic[] {
  const named = industry === undefined ? [] : tradesIn(industry, CUSTOMERS);
  const inPurpose = named.some((entry) => entry.supplier) ? [] : tradesIn(purpose, CUSTOMERS_IN_PURPOSE);
  const settles = (entry: Trade): boolean => entry.general !== true;
  const topics = new Set(named.flatMap((entry) => entry.topics ?? []));
  for (const topic of inPurpose.flatMap((entry) => entry.topics ?? [])) {
    if (!named.some(settles) || isGoods(topic)) topics.add(topic);
  }
  if (industry !== undefined && SECTOR.test(normalizeText(industry))) {
    const client = normalizeText(purpose).split(CLIENT_END)[0] ?? "";
    for (const topic of tradesIn(client, CUSTOMERS_IN_PURPOSE).flatMap((entry) => entry.topics ?? [])) topics.add(topic);
  }
  if (![...named, ...inPurpose].some(settles)) {
    for (const [terms, topic] of AUDIENCE_TOPICS) if (containsTerm(audience, terms)) topics.add(topic);
  }
  const texts = normalizeText(`${industry ?? ""} | ${purpose}`);
  const schools = [...named, ...inPurpose].filter((entry) => entry.topics?.includes("children"));
  if (schools.every((entry) => entry.allAges) && FOR_ADULTS.test(texts) && !CHILDREN.test(texts)) topics.delete("children");
  return TOPIC_ORDER.filter((topic) => topics.has(topic));
}

/** Healthcare signals: health data is special-category data under GDPR Art. 9. */
const HEALTH_TERMS = [
  ...split(HEALTH_PROFESSIONS),
  // Wider than the trade: words of a purpose, which is a sentence.
  "health*",
  "hospitalization",
  "hospitalisation",
  "hospice*",
  "hospicj*",
  "patient*",
  "pacjen*",
  "pharmac*",
  "aptek*",
  "farmaceut*",
  "prescription*",
  // No bare "recepty": it also means a recipe for something.
  "na recepte",
  "e recept*",
  "leczeni*",
] as const;

/** Health that is not a customer's own: a vet treats animals, safety at work is a training, and a health club is a gym. */
const OTHER_HEALTH_TERMS = [
  "health and safety",
  "animal pharmac*",
  "aptek* weterynar*",
  "veterinar* surg*",
  "veterinar* nurs*",
  "veterinar* medicine",
  "veterinar* physio*",
  "vet surg*",
  "animal physio*",
  "chirurg* weterynar*",
  "fizjoterap* zwierzat",
  "fizjoterap* psow",
  "tree surg*",
  "computer doctor*",
  "pc doctor*",
  "phone doctor*",
  "shoe doctor*",
  "car doctor*",
  "phone clinic*",
  "debt counsel*",
  "credit counsel*",
  "career counsel*",
  "careers counsel*",
  "health club*",
  "health food*",
  "home care product*",
  "veterinar* clinic*",
  "veterinar* hospital",
  "vet clinic*",
  "animal clinic*",
  "animal health*",
  "animal hospital",
  "klinik* weterynar*",
  "przychodni* weterynar*",
  "lekar* weterynar*",
  "medycyn* weterynar*",
  "klinik* dla zwierzat",
  "przychodni* dla zwierzat",
  "leczeni* zwierzat",
] as const;

/** An audience is named by its interests too ("health-conscious families"), so there only patients count. */
const PATIENT_TERMS = ["patients", "pacjen*", "people in therapy", "osoby w terapii"] as const;

/**
 * Health workers as the customers of another trade ("Accounting firm for doctors and nurses"), always in the plural: a site
 * "for a dentist" is the dentist's own, and so may be one "for doctors in Leeds" (see SITE).
 */
const HEALTH_CUSTOMERS = new RegExp(
  `(?<!(?<![a-z0-9])${SITE} )(?<![a-z0-9])(?:for|dla) (?:[a-z]+ ){0,2}(?:doctors|nurses|midwives|physicians|surgeons|dentists|(?:psycho|physio)?therapists|psychologists|medics|pharmacists|opticians|clinics|hospitals|` +
    "health ?care (?:staff|workers|professionals|companies)|lekarzy|pielegniarek|poloznych|chirurgow|dentystow|stomatologow|(?:fizjo|psycho)?terapeutow|psychologow|farmaceutow|medykow|optykow|szpitali|klinik|gabinetow)(?![a-z])[^;.()]*",
  "g",
);
const PATIENT_STEMS = ["patient*", "pacjen*"] as const;

/** True when the client works with people's health, so that a form or a booking may hold data about it. */
export function handlesHealthData({ industry = "", purpose, audience }: BusinessTexts): boolean {
  if (containsTerm(audience, PATIENT_TERMS) || containsTerm(`${industry}\n${purpose}`, PATIENT_STEMS)) return true;
  const own = [industry, purpose].map((text) => normalizeText(text).replace(AT_CUSTOMERS, " ").replace(HEALTH_CUSTOMERS, " "));
  return containsTerm(removeTerms(own.join(" | "), OTHER_HEALTH_TERMS), HEALTH_TERMS);
}
