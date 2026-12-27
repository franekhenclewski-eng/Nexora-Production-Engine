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
  /**
   * Those it is for need not be customers: a charity helps them ("support for nurses"), and a blog or a film may be a part
   * of the site itself ("Website with a blog for dentists Smith and Jones"). One who has medicines is in health itself.
   */
  noCustomers?: true;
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
  "nurse, nursing*, midwi*, therap*, physio*, psycholog*, psychotherap*, psychiatr*, counsell*, counselor*, counseling*, " +
  "orthodon*, dietitian*, dietician*, nutritionist*, speech therap*, optician*, optometr*, podiatr*, " +
  "chiropract*, osteopat*, chiropraktyk*, care home*, elderly care, senior care, home care, paediatr*, pediatr*, " +
  "dermatolog*, gynaecolog*, gynecolog*, cardiolog*, neurolog*, urolog*, oncolog*, radiolog*, allergolog*, " +
  "endocrinolog*, gastroenterolog*, ophthalmolog*, internist*, aesthetic medicine, klinik*, przychodni*, " +
  "szpital*, stomatolog*, dentyst*, ortodon*, lekar*, medyczn*, medycyn*, zdrowi*, zdrowot*, pielegniar*, " +
  "polozn*, szkol* rodzenia, fizjoterap*, terapi*, terapeut*, psychoterap*, rehabilitac*, rehabilitation*, fizykoterap*, " +
  // No bare "optical" or "dietetyczn*": cables are optical, and food may be dietetic.
  "dietetyk*, dietetyczk*, salon* optyczn*, zaklad* optyczn*, optical store*, optical shop*, orthopaed*, orthoped*, " +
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
    "bartending school*, computer doctor*, pc doctor*, phone doctor*, shoe doctor*, car doctor*, phone clinic*, soap bar*, roof bar*, grab bar*, " +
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
  trade("practical", "wholesal*, hurtowni*, hurtow*, hurt, distributor*, distribution, dystrybu*, importer*, exporter*, eksporter*, manufactur*, producer*, producen*, produkcj* przemyslow*, factory, factories, fabryk*, przemysl, przemyslow*, industrial*, logist*, spedyc*, freight*, haulage, transport*, courier*, kurier*, warehous*, magazynowan*, self storage, przeprowadzk*, moving compan*, removals", { general: true }),
  trade("calm", "hospice*, hospicj*, funeral*, undertaker*, cremat*, cemeter*, pogrzeb*, krematori*, cmentar*, nagrob*, tombstone*, headstone*", { topics: ["profession"] }),
  // Animals.
  trade("calm", "veterinar*, weterynar*, vet, vet clinic*, animal clinic*, animal hospital*", { topics: ["profession"] }),
  trade("warm", "animal shelter*, dog school*, dog training school*, puppy school*, szkol* dla psow, psia szkol*, psiej szkol*, dog food*, cat food*, hodowc*, jezdzieck*, equestrian*, dog*, cats, cattery, pet, pet shop*, pet store*, pet food*, kennel*, grooming, groomer*, schronisk* dla zwierz*, zwierz*, zoologiczn*, dla psow, dla kotow, psi fryzjer*, hodowl*, karm* dla ps*, karm* dla kot*, horse riding, riding school*, jazd* konn*, stadnin*"),
  // Culture and look, where the head word is one of a studio, not of the thing in its pictures.
  trade("editorial", "food photograph*, product photograph*, school photograph*, fotograf* kulinarn*, fotograf* produktow*, photograph*, fotograf*, film produc*, film studio*, video produc*, videograph*, produkcj* film*, wideofilm*, art restorat*, restoration of art, restaurac* dziel*, restaurac* zabyt*, restaurac* mebli, konserwac* zabyt*, konserwac* dziel*"),
  trade("editorial", "luxury, luksus*, fashion*, moda, mody, modow*, lingerie, bielizn*, clothing, clothes, apparel, odziez*, ubran*, boutique*, butik*, jewel*, jubiler*, bizuter*, watchmak*, zegarmistrz*, yacht*, jacht*", { general: true }),
  // Public bodies.
  trade("calm", "municipal*, city council*, town council*, town hall*, city hall*, parish council*, borough council*, county council*, local council*, local government*, local authorit*, government*, public administration, public authorit*, public body, public bodies, public sector, public institution*, public school*, state school*, ministries of, ministry of, urzad*, urzed*, gmin*, starostw*, samorzad*, administracj* publiczn*, administracj* rzadow*, administracj* samorzadow*, instytucj* publiczn*, ministerstw*, soltys*, solectw*, osrod* pomocy spolecznej, powiatow* centrum, straz* miejsk*, straz* pozarn*, fire department*, fire brigade*, police, policj*, district court*, sad rejonowy, sad okregowy, embassy, embassies, ambasad*, consulate*, konsulat*, mops, gops, public universit*", { topics: ["public"] }),
  trade("editorial", "public librar*, city librar*, town librar*, municipal librar*, library, libraries, bibliotek*, city museum*, national museum*, regional museum*, muze* narodow*, muze* miejsk*, muze* regionaln*, muze* panstwow*, dom* kultury, osrod* kultury, centrum kultury", { topics: ["public"] }),
  // Belief and politics.
  trade("calm", "church*, parish*, parafi*, kosciol*, koscieln*, kosciele, diecez*, diocese*, dioces*, zakon, zakonn*, klasztor*, monaster*, convent, convents, synagog*, mosque*, meczet*, buddhis*, buddyj*, buddyz*, hindu temple*, religio*, religij*, faith based, christian*, chrzescij*, catholic*, katolic*, islam*, jewish, evangelical*, ewangelic*, protestan*, duszpaster*, kaplic*, chapel*, pielgrzym*, pilgrim*, rekolekc*, wspolnot* wyznaniow*, zwiaz* wyznaniow*", { topics: ["belief"] }),
  trade("calm", "political*, politician*, parti* polityczn*, polityczn*, election campaign*, electoral, wyborcz*, trade union*, labour union*, labor union*, zwiaz* zawodow*", { topics: ["belief"] }),
  // Children, before health and schools: the reader is a parent.
  trade("warm", "plant nurser*, tree nurser*, garden nurser*, szkolk* drzew*, szkolk* roslin*, szkolk* krzew*, garden cent*, centrum ogrodnicz*"),
  trade("warm", "kindergarten*, preschool*, pre school*, nursery, nurseries, day nurser*, day care, daycare*, childcare*, child care, childmind*, babysit*, nanny, nannies, creche*, montessori*, after school*, playroom*, playgroup*, soft play, kids club*, kid's club*, children's, childrens, kids', for children, for kids, for toddlers, for babies, birthday part*, summer camp*, youth club*, scout*, orphanage*, newborn*, przedszkol*, zlob*, klubik*, opiek* nad dziecmi, opiekun* dziec*, niani*, swietlic*, sal* zabaw, bawialni*, koloni* letni*, polkoloni*, obozy dla dzieci, harcer*, dzieciec*, dla dzieci, dla malych dzieci, dla niemowl*, dla maluch*, dom* dziecka, noworodk*, urodzin* dla dzieci, szkolk* pilkarsk*, szkolk* sportow*", { topics: ["children"] }),
  // Health and other professions; a trade is calm where people come with a worry.
  trade("calm", "pharmac*, pharma, farmaceut*, farmacj*, aptek*, apteczn*, chemist, chemists, vitamin shop*, vitamin store*, vitamins, witaminy, witaminami, herbalist*, herbal medicine*, herbal shop*, zielarsk*, zielarni*, supplement, suplement*, cbd, cannabis, hemp shop*, konopie, konopi, konopia*, konopny*, konopna, konopne*, marihuan*, medicinal, medicines, sports nutrition, odzywk* sportow*, " +
    // No bare "leki" or "lekow": without diacritics these are also the fears that a therapist treats.
    "sprzedaz* lekow, dostaw* lekow, sprzedaj* leki, dostarcz* leki, w leki, lek* na recepte, lek* bez recepty", { topics: ["medicines"], noCustomers: true }),
  trade("calm", "health food*, zdrow* zywnos*", { topics: ["food"] }),
  trade("bold", "health club*"),
  // Advice on money and work, by a word that health uses too.
  trade("calm", "debt counsel*, credit counsel*", { topics: ["profession"] }),
  trade("calm", "career counsel*, careers counsel*"),
  trade("practical", "tree surgeon*, tree surgery"),
  trade("calm", HEALTH_PROFESSIONS, { topics: ["profession"] }),
  trade("calm", "law, law firm*, law office*, law practice*, lawyer*, attorney*, solicitor*, barrister*, bar association*, legal*, notar*, mediator*, mediation*, bailiff*, kancelari*, adwoka*, radc* prawn*, radcow prawn*, prawnik*, prawnicz*, prawnicy, prawo, pomoc* prawn*, uslug* prawn*, obslug* prawn*, porad* prawn*, doradztw* prawn*, komorni*, mediacj*, rzeczni* patentow*, patent attorney*, tort law*, tort claim*, sworn translat*, certified translat*, tlumacz* przysiegl*", { topics: ["profession"] }),
  trade("calm", "accountan*, accounting, bookkeep*, tax advis*, tax advice, tax consult*, tax prepar*, tax return*, tax, auditor*, payroll, ksiegow*, rachunkow*, doradc* podatkow*, doradztw* podatkow*, uslug* podatkow*, podatk*, bieg* rewident*, kadr* i plac*", { topics: ["profession"] }),
  trade("calm", "insurance*, insurer*, ubezpiecz*, bank, banking, bankow*, loan*, kredyt*, pozyczk*, pozyczek, leasing*, mortgage*, financial*, finance, finans*, investment*, investing, inwestycyjn*, stockbroker*, asset management, debt collect*, windykac*, crypto*, kryptowalut*, currency exchange*, kantor*, factoring, faktoring*", { topics: ["profession"] }),
  trade("calm", "real estate*, estate agen*, letting agen*, lettings, realtor*, property, properties, property develop*, property manag*, nieruchomos*, deweloper*, zarzadc* nieruchomosci", { topics: ["profession"] }),
  trade("editorial", "interior*, architekt* wnetrz*, landscape architect*, wnetrz*, architekt* krajobrazu, furniture design*, graphic design*, projektowan* graficzn*, designer*, design studio*"),
  trade("editorial", "architect*, architekt*", { topics: ["profession"] }),
  trade("calm", "detective*, private investigator*, detektyw*, security guard*, security compan*, security service*, ochron* osob*, ochron* mienia, agencj* ochrony, recruitment*, recruiter*, recruiting agenc*, recruiting compan*, employment agenc*, staffing, headhunt*, rekrutac*, agencj* pracy, agencj* zatrudnienia, posrednictw* pracy", { topics: ["profession"] }),
  trade("practical", "surveyor*, geodet*, geodez*, taxi*, taksow*, przewoz* osob, waste*, odpad*, recycling, recykling*", { topics: ["profession"] }),
  // Goods with rules of their own.
  trade("practical", "tobacco*, cigar*, vape*, vaping, nicotine*, shisha*, tyton*, papieros*, e papieros*, cygar*, nikotyn*, trafik*", { topics: ["tobacco"] }),
  trade("practical", "weapon*, firearm*, gun shop*, ammunition, knife shop*, knives, sklep* z nozami, noze kolekcjonersk*, noze mysliwsk*, firework*, bron* paln*, bron* mysliwsk*, bron* sportow*, bron* kolekcj*, sklep* z bronia, amunicj*, sklep* mysliwsk*, fajerwerk*, pirotechni*", { topics: ["weapons"] }),
  trade("bold", "casino*, gambling, betting, bookmaker*, lotter*, kasyn*, bukmacher*, loteri*, hazard, hazardu, hazardow*, hazardzist*", { topics: ["gambling"] }),
  trade("editorial", "sex shop*, sex toy*, erotic*, adult content, adult shop*, erotyk*, erotyczn*", { topics: ["adult"] }),
  trade("calm", "alcoholism, alcoholics, alcohol addiction*, alcohol rehab*, alkoholizm*, alkoholik*, alkoholicy, uzaleznien* od alkoholu, uzaleznien* alkoholow*", { topics: ["profession"] }),
  trade("bold", "night club*, nightclub*, nightlife, klub* nocn*, zyci* nocn*, dyskotek*, disco, cocktail bar*, koktajlbar*, music club*, klub* muzyczn*", { topics: ["alcohol"] }),
  // One bar with two names: the second must not take the word "bar" away from the cocktails.
  trade("bold", "cocktail and * bar*", { topics: ["alcohol", "food"] }),
  trade("warm", "pub, puby, pubu, wine bar*, winebar*, beer garden*, tavern*, tawern*", { topics: ["alcohol", "food"] }),
  trade("warm", "alcohol*, wine, wines, wineries, winery, vineyard*, winemak*, beer, craft beer*, brewer*, brewing, microbrewer*, homebrew*, spirits, liquor, vodka*, whisky*, whiskey*, rum, gin, cider*, liqueur*, distiller*, alkohol*, wino, wina, winem, winami, winach, winu, sklad* win, salon* win, winnica*, winnice, winnicy, winnic, winiarni*, winiarskie, sklep* winiarsk*, turystyk* winiarsk*,winiarstw*, winiarz*, winotek*, enotek*, enoturyst*, piwo, piwa, piwem, piw, piwny, piwne, piwna, piwnych, piwiarni*, browar*, minibrowar*, mikrobrowar*, wodk*, wodek, nalewk*, nalewek, likier*, cydr*, miod* pitn*, gorzeln*, destylarni*, monopolow*", { topics: ["alcohol"] }),
  // Occasions.
  trade("warm", "wedding*, bridal*, slubn*, slub, sluby, slubow, wesel*, florist*, flower*, flowers, kwiaciarn*, kwiat*, florystyk*, florystyczn*"),
  trade("bold", "festival*, festiwal*, conference*, konferenc*, trade fair*, exhibition organi*, targi, targow*, concert*, koncert*"),
  // Beauty, food and stay.
  trade("warm", "beauty*, beautician*, blow dry bar*, drugstore*, drogeri*, perfum*, hair*, barber*, nail salon*, nail studio*, nail bar*, brow bar*, lash*, cosmetic*, cosmetolog*, makeup*, make up, spa, spa salon*, massage*, manicur*, pedicur*, tanning*, wellness*, kosmet*, fryzj*, uroda, urody, paznok*, rzesy, rzes, rzesami, masaz*, solari*, makijaz*"),
  trade("warm", "bakery, bakeries, baker, bakers, baking, pastry, patisser*, confection*, cake*, restaurant*, cafe*, coffee*, tea shop*, tea room*, pizz*, bistro*, eatery, eateries, diner, canteen*, catering*, caterer*, gastro*, food*, sushi, sushi bar*, tea house*, supermarket*, beekeep*, bar przekask*, kebab*, burger*, ice cream*, gelat*, butcher*, cheese*, dairy, dairies, grocer*, greengrocer*, deli, delicatessen*, farm shop*, chocolat*, chocolate bar*, candy bar*, cereal bar*, protein bar*, energy bar*, granola bar*, sweets, sweet shop*, liquorice*, licorice*, seafood*, honey, apiar*, drinks, beverage*, napoj*, meat, meats, miesn*, mieso, miesa, miesem, spice*, vegan*, snack bar*, salad bar*, coffee bar*, espresso bar*, juice bar*, smoothie bar*, milk bar*, dessert bar*, piekar*, cukier*, cukiern*, ciasta, ciast, ciastami, ciastk*, tort, torty, tortow, restaurac*, kawiar*, kawa, kawy, herbaciar*, herbat*, bar mleczn*, bary mleczn*, stolowk*, jadlodaj*, gospoda, karczm*, lody, lodow, lodami, lodziar*, masar*, wedlin*, rzezni*, serowar*, sery, serow, serami, nabial*, mleczar*, spozywcz*, delikates*, warzyw*, owoc*, czekolad*, miod, miody, miodu, miodem, pasiek*, przypraw*, wegan*, zywnos*, diet* pudelkow*", { topics: ["food"] }),
  trade("bold", "bar, bary, baru", { topics: ["alcohol", "food"] }),
  trade("warm", "travel agen*, tour operator*, biur* podrozy, organizator* turystyki", { topics: ["profession"] }),
  trade("warm", "hotel*, hostel*, motel*, guest house*, guesthouse*, bed and breakfast*, b&b, holiday home*, holiday let*, holiday rental*, vacation rental*, accommodation*, campsite*, camping*, glamping*, holiday cottage*, resort*, hospitality, tourism, travel, tour guide*, pensjonat*, agroturyst*, nocleg*, apartamenty na wynajem, wynajem apartament*, domki, domkow, domk* letniskow*, kemping*, schronisk*, hotelars*, turysty*, podroz*, przewodni* turystyczn*, uzdrowisk*"),
  // Sport, dance and entertainment. Yoga is exercise, but nobody comes for noise.
  trade("calm", "yoga, joga, jogi, pilates, meditat*, medytac*, mindfulness"),
  trade("bold", "fitness*, gym, gymnast*, crossfit*, personal train*, sport*, football*, tennis*, golf*, swimming*, climbing*, ski, skiing, sailing, kayak*, bike*, bicycle*, fishing, jiu jitsu, bjj, martial art*, boxing*, karate, judo, dance*, dancing, cycling*, silown*, trener* personaln*, pilkarsk*, tenis*, plywa*, basen*, narty, narciarsk*, zeglar*, kajak*, rower, rowery, wedkar*, wspinaczk*, sztuk* walki, boks*, taniec, tanca, taneczn*, rowerow*, rowerami, fencing club*, fencing school*, szermier*, kulturyst*, pilk* nozn*, pilk* reczn*"),
  trade("bold", "event, eventy, eventow*, imprez*, entertainment*, rozrywk*, dj, escape room*, pokoj* zagadek, paintball*, karting*, laser tag, bowling*, kregieln*, theme park*, amusement park*, park* rozrywki, circus*, cyrk*"),
  // Culture and media.
  trade("editorial", "museum*, muze*, art, arts, artist*, artyst*, artwork*, sztuka, sztuki, painter*, malarstw*, sculpt*, rzezb*, theatre*, theater*, teatr*, opera, opery, oper, ballet*, balet*, philharmon*, filharmon*, orchestr*, orkiestr*, choir*, chor, recording studio*, studio nagran, illustrat*, ilustrat*, copywrit*, music*, muzyk*, muzyczn*, cinema*, kino, kina, film*, gallery, galleries, galeri* sztuki, galeria, galerie, writer*, author, pisarz*, pisark*, publish*, publisher*, wydawnic*, magazine*, magazyn internetow*, magazyn kultur*, magazyn literack*, magazyn lifestyl*, czasopism*, newspaper*, gazet*, press, prasa, media, podcast*, radio*, television*, telewiz*, journalis*, dziennikar*, blog*, culture, cultural*, kultur*, heritage, dziedzictw*, antique*, antyk, antyki, antykow, antykami, antykwari*, auction house*, dom* aukcyjn*, ceramic*, ceramik*, tattoo*, tatuaz*, bookshop*, bookstore*, ksiegarn*, design*", { noCustomers: true }),
  // Technical trades.
  trade("practical", "painter and decorator*, painting and decorating, malarz* pokojow*, stonemason*, kamieniar*, uslug* malarsk*, antykorozyj*, glazier*, szklarz*, szklarsk*, ciesielsk*, klimatyzator*, sawmill*, tartak*, scrap, scrapyard*, zlom*, towing, pomoc* drogow*, motorcycle*, motocykl*, kuchni* na wymiar, household appliance*, agd, rtv, building*, roof*, dekar*, dach*, fenc*, ogrodzen*, joiner*, carpent*, stolar*, ciesl*, woodwork*, window*, okna, okien, door*, drzwi, floor*, podlog*, plumb*, hydrauli*, heating*, ogrzewan*, boiler*, hvac, air condition*, klimatyzac*, wentylac*, electric*, elektry*, electronic*, elektroni*, locksmith*, slusar*, metalwork*, steel*, stalow*, welding*, welder*, spawa*, cnc, engineer*, inzynier*, print shop*, printing*, printer*, drukar*, repair*, napraw*, serwis*, car, cars, garage*, mechanic*, mechanik*, warsztat* samochod*, automotive, motoryzac*, samochod*, autoserwis*, tyre*, tire*, wulkaniz*, opon*, blacharsk*, lakierni*, detailing*, cleaner*, laundr*, dry clean*, pralni*, solar*, photovolt*, fotowolt*, energy, energet*, fuel*, paliw*, petrol station*, chemical*, chemiczn*, plastic*, tworzyw*, agricult*, farm*, roln*, forestry, lesnictw*, rental*, wypozyczaln*"),
  // The home, gifts and handwork.
  trade("warm", "garden*, landscap*, ogrod*, handmade*, handicraft*, craft*, scrapbook*, rekodziel*, rzemiosl*, toy*, zabawk*, zabawek, gift*, prezent*, upomin*, candle*, swiec*, home decor*, dekoracj*, tailor*, dressmak*, shoemak*, krawiec*, krawc*, szewc*, szewsk*, baby product*, baby shop*, board game*, gry planszowe, gier planszowych, knitting*, pottery"),
  // Schools and training.
  trade("calm", "universit*, college*, uczelni*, uniwersyt*, politechnik*, adult education"),
  trade("calm", "school*, szkola, szkoly, szkole, szkol, szkolu, szkoln*, licea, liceum*, technikum*, tutor*, private lesson*, korepetyc*, language school*, pupils", { topics: ["children"], allAges: true }),
  trade("calm", "education*, edukac*, oswiat*, course*, kurs, kursy, kursow*, training*, szkolen*, akademi*, academy, academies, e learning, elearning", { general: true }),
  // Organisations and advice.
  trade("calm", "charit*, foundation*, ngo, non profit*, nonprofit*, non governmental*, association*, fundacj*, stowarzyszen*, organizacj* pozarzadow*, volunt*, wolontar*", { general: true, noCustomers: true }),
  trade("calm", "senior club*, klub* senior*, hr, consult*, doradz*, doradc*, doradzt*, coach*, translat*, tlumacz*, business service*, uslug* dla firm", { general: true }),
];

const SUPPLIERS = TRADES.filter((entry) => entry.supplier);

/** To build the site is no building trade: "Budowa strony internetowej dla kancelarii", "Building a website for a law firm". */
const BUILDING_SITE = new RegExp(
  "(?<![a-z0-9])(?:budow[aey] (?=(?:[a-z]+ ){0,2}(?:strony|witryny|portalu|serwisu|platformy|aplikacji|sklepu (?:internetowego|online))(?![a-z]))|" +
    "(?:construction of|building) (?=(?:an?|the|our) (?:[a-z]+ ){0,2}(?:website|web ?page|web site|online (?:shop|store))(?![a-z])))",
  "g",
);

/**
 * What the client says it does not sell: "we do not sell alcohol or tobacco", "bez suplementów". Only the goods right behind
 * the refusal go: a "no-nonsense wine shop" sells wine. The clause has to end there: one who sells no alcohol "to minors" or
 * "on Sundays" sells it.
 */
const GOODS_WORD = `(?:${TRADES.filter(({ topics = [] }) => topics.length > 0 && topics.every(isGoods)).map(({ pattern }) => pattern.source).join("|")})`;
const REFUSED_GOODS = new RegExp(
  "(?<![a-z0-9])(?:no|not|without|bez|brak|nie) (?:(?:sell|selling|serve|serving|stock|offer|sprzeda[a-z]*|poda[a-z]*|serwu[a-z]*|oferu[a-z]*|prowadz[a-z]*) )?(?:(?:an?|any) )?" +
    `${GOODS_WORD}(?:(?:, ${GOODS_WORD})*,? (?:or|nor|ani|lub) ${GOODS_WORD}| (?:and|i|oraz) ${GOODS_WORD})?(?: served| diety)?(?= *(?:$|[,;:.()|]))`,
  "g",
);
/** What a client of another trade is not: "Beauty salon, not a medical clinic". "Without surgery" is a treatment, so a bare "no" does not count. */
const HEALTH_WORD = `(?:${consuming(HEALTH_PROFESSIONS).source})`;
const NO_HEALTH = new RegExp(
  `(?<![a-z0-9])(?:not an?|not (?:offer|provide|perform)(?: any)?|nie jestesmy|nie (?:oferu|prowadz|wykonu|udziela)[a-z]*(?: (?:zabiegow|porad|uslug))?) ${HEALTH_WORD}(?: ${HEALTH_WORD})*`,
  "g",
);
const NO_HEALTH_CLAUSE = new RegExp(`${NO_HEALTH.source}[^,;.()]*`, "g");
const NOT_FOR_CHILDREN = /(?<![a-z0-9])(?:no|not|without|bez|brak|nie) (?:(?:courses|classes|lessons|groups|kurs|zajec|lekcj|grup)[a-z]* )?(?:for |dla )?(?:children|kids|dzieci)(?![a-z])/g;
/** In a cream or a juice they are an ingredient; a shop "with vitamins" sells them. */
const VITAMINS_INSIDE = /(?<!(?:shop|store|sklep[a-z]*|hurtowni[a-z]*)(?: online| internetow[a-z]*)? )(?:with vitamins|z witaminami)(?![a-z])/g;
/** Behind coffee or tea it is the way they are made; a "brewing company" makes beer. */
const BREWING_COFFEE = /(?<=(?<![a-z])(?:coffee|tea) (?:[a-z]+ ){0,3})brewing(?! compan)/g;

/** Who a business works for, a clause that says nothing about its own trade: "software for law firms". */
const OWN = "(?:our|my|nasz[a-z]*|moj[a-z]*)";
const YOUNG = "(?:(?:the|our|small|young|school|malych|mlodszych|starszych) )?(?:children|kids|babies|toddlers|teenagers|pupils|dzieci|niemowl[a-z]*|maluch[a-z]*|uczniow|przedszkolak[a-z]*)";
const ANIMALS = "(?:dogs|cats|pets|animals|horses|psow|kotow|koni|zwierzat)";
const FOND = "(?:[a-z']+ ){1,3}(?:lovers|enthusiasts|fans|connoisseurs)|(?:milosnik|koneser|fan)[a-z]*";
const KEPT = `(?!(?:profit|${OWN}|${YOUNG}|${ANIMALS}|${FOND})(?![a-z]))`;
/** They end where the client tells what it has: "Gift boxes for companies with wine", but not "dla firm z branży medycznej". */
const CUSTOMERS = new RegExp(`(?<![a-z0-9])(?:for|dla) ${KEPT}(?:(?! (?:with|z|ze) (?!branz|sektor))[^;:.()])*`);
/** One client, not a group: in Polish by the ending ("dla przedszkola", but "dla szkół", "dla hoteli", "dla lekarzy"). */
const ONE_CLIENT = /^(?:for (?:an?|the) |dla (?![a-z]*(?:li|rzy)(?![a-z]))[a-z]*[aeiouyj](?![a-z]))/;
/** Only the noun counts, not the adjective before it: "for young children", "dla naszych dzieci". */
const FOR_YOUNG = /(?<![a-z0-9])(for|dla) (?:the|our|small|young|school|malych|mlodszych|starszych|nasz[a-z]*) (?=(?:children|kids|babies|toddlers|dzieci|niemowl[a-z]*|maluch[a-z]*)(?![a-z]))/g;
/** In a purpose the site itself is often "for" the client: "Website for a law firm", "Strona internetowa dla parafii". */
const SITE = "(?:site|website|websites|page|portal|app|application|shop|store|presence|platform|strona|strony|strone|stronie|www|internetowa|internetowej|internetowy|serwis|serwisu|witryna|witryny|sklep|sklepu|aplikacja|wizytowka|one)";
const SITE_BEFORE = new RegExp(`(?<![a-z0-9])${SITE} $`);
const SITE_ITSELF = new RegExp(`(?<![a-z0-9])${SITE}(?: (?:re)?design)?(?![a-z0-9])`, "g");
/**
 * Where it stands: "in a former church", "obok urzędu gminy". It ends where the client tells what it has or does, often
 * without a comma: "Na terenie Krakowa prowadzimy przedszkole", "Near the lake we run a restaurant".
 */
const PLACE = new RegExp(
  "(?<![a-z0-9])(?:near|next to|close to|opposite|beside|in (?:a|an|the) (?:former|old)|niedaleko|nieopodal|blisko|obok|naprzeciwko|w poblizu|w dawn[a-z]*|w byl[a-z]*|w starym|w starej|w (?:gminie|powiecie)|na terenie|przy) " +
    `(?:(?! (?:with|z|ze|we|prowadz[a-z]*|dzial[a-z]*|[a-z]+[aeiy]my|${OWN}) )[^,;.()])*`,
  "g",
);
/** Customers are named in the plural; a word that is missing here leaves a question too many, never one too few. */
const CUSTOMER =
  "(?:(?:schools|preschools|kindergartens|nurseries|universities|hospitals|clinics|hotels|restaurants|cafes|bars|pubs|shops|stores|offices|churches|parishes|museums|firms|companies|businesses|clients|customers|councils|institutions|" +
  "(?:szkol|klinik)(?:y|i|ach|ami)?|(?:firm|przychodni|restauracj|kawiarni|kancelari|parafi|instytucj|gmin)(?:e|i|y|ach|ami)|(?:przedszkol|biur|muze)(?:a|i|ow|ach|ami)|biur|" +
  "(?:hotel|szpital|sklep|gabinet|urzed|kosciol|klient|zlobk|pub|bar)(?:e|i|y|ow|ach|ami))(?![a-z])" +
  "(?: (?:prawn|notarialn|lekarsk|stomatologiczn|medyczn|publiczn|prywatn|jezykow|podstawow)[a-z]*)?)";
/**
 * Up to two words before the noun, which never reach over a preposition: "in dentistry for schools", "wino do sklepów".
 * Places that are counted are its own: "We work in two clinics".
 */
const QUALIFIER = `(?:(?!(?:for|in|at|to|with|and|or|of|do|dla|w|we|na|z|ze|i|oraz|lub|both|two|three|four|obu|dwoch|trzech|czterech|${OWN})(?![a-z]))[a-z]+ ){0,2}`;
const listOf = (noun: string): string => `${QUALIFIER}${noun}(?:(?:,|,? (?:and|or|i|oraz|lub)) ${QUALIFIER}${noun})*`;
/** Clients it wants to win: "orders from schools". Only they go: "More enquiries from parents for our kindergarten". */
const WANTED = new RegExp(`(?<![a-z0-9])(?:orders|enquiries|inquiries|clients|customers|leads|bookings|zamowien[a-z]*|klientow|zapytan[a-z]*) (?:from|among|wsrod|od) ${listOf(CUSTOMER)}`, "g");
/**
 * Where it works and whom it supplies, told in a sentence of its own: "We work in schools and churches", "Naszymi klientami
 * są szpitale", "a quartet that plays in churches". Only the customers go: what the client is or delivers stays, before
 * them and behind them ("We work in schools as speech therapists", "Zaopatrujemy restauracje w wino").
 */
const AT_CUSTOMERS = new RegExp(
  `(?<![a-z0-9])(?:${[
    "(?<=(?<![a-z])(?:we|i|who|that|which) (?:(?:also|often|mostly|mainly) )?(?:works?|plays?|performs?) (?:[a-z]+ ){0,2})(?:for|in|at|with) ",
    "(?:we|who|that|which) serves? ",
    "(?<=(?<![a-z])(?:suppl(?:y|ies|ying)|deliver(?:s|ing)?) (?:[a-z,]+ ){0,5})to ",
    "works (?:hang|are shown) in ",
    "our (?:clients|customers) (?:are|include) ",
    "(?:obslugujemy|zaopatrujemy|wspolpracujemy z|pracujemy dla) ",
    // "W szkole", in the singular, is its own place.
    "(?:pracujemy|gramy|wystepujemy|grajac[a-z]*|wystepujac[a-z]*) (?:w|we|na) (?=(?:[a-z]+ )?[a-z]+(?:ach|ech)(?![a-z]))",
    "(?<=(?<![a-z])dostarcza(?:my|jac[a-z]*) (?:[a-z,]+ ){0,5})do ",
    "(?:naszymi klientami sa|nasi klienci to|wsrod naszych klientow sa) ",
  ].join("|")})${listOf(CUSTOMER)}`,
  "g",
);
const DRINK = "(?:beers?|wines?|drinks?|spirits?|gins?|rums?|cocktails?|ciders?|prosecco|champagnes?|piw[a-z]*|win(?:o|a|em|ami|ach|u)?|napoj[a-z]*|koktajl[a-z]*|szampan[a-z]*|cydr[a-z]*)(?![a-z])";
/** Drinks without alcohol are food, whatever they imitate: "alcohol-free wine", "root beer". In "piwo i napoje bezalkoholowe" the beer has some. */
const ALCOHOL_FREE = new RegExp(
  `(?<![a-z0-9])(?:(?:alcohol free|non alcoholic|bezalkoholow[a-z]*) ${DRINK}|${DRINK} (?:bezalkoholow[a-z]*|bez alkoholu|without alcohol)|(?:ginger|root) beers?(?![a-z]))`,
  "g",
);
/** Where the first thing named ends: "clinic website with booking software" is no software company. */
const HEAD_END = /[,;.()]| (?:with|and|that|which|z|ze|i|oraz|ktor[a-z]*) /;
const headOf = (text: string): string => text.split(HEAD_END)[0] ?? "";
const LIST = /[,;]| (?:and|i|oraz) /;

/** How a text is read: the short field, a sentence, or a sentence searched for goods, where no supplier hides them. */
type Reading = "industry" | "purpose" | "goods";

/** True when a normalized text names any trade besides the website itself. */
function namesTrade(text: string, trades: readonly Trade[] = TRADES): boolean {
  const rest = text.replace(NO_TRADE, " , ").replace(SITE_ITSELF, " ");
  return trades.some(({ pattern }) => rest.search(pattern) >= 0);
}

/**
 * The text without the customers that "for" or "dla" names. In a purpose they are customers when a trade stands before them
 * ("Interior design for restaurants"), and otherwise the client ("Website redesign for a law firm"). One client is not the
 * customer of what its site is to have ("Website with a gallery for a kindergarten").
 */
function withoutCustomers(text: string, reading: Reading): string {
  const head = headOf(text);
  let headNamesTrade: boolean | undefined;
  let named = false;
  let read = "";
  let rest = text;
  for (let match = CUSTOMERS.exec(rest); match; match = CUSTOMERS.exec(rest)) {
    const [customers] = match;
    const passed = rest.slice(0, match.index);
    const behindHead = text.length - rest.length + match.index > head.length;
    let client = false;
    // Beside a supplier ("goods") they are its customers, also behind the word "shop": "Furniture store for pubs".
    if (reading === "purpose") {
      named ||= namesTrade(passed);
      client = SITE_BEFORE.test(passed) || !(behindHead && ONE_CLIENT.test(customers) ? (headNamesTrade ??= namesTrade(head)) : named);
    }
    const taken = client ? customers.indexOf(" ") + 1 : customers.length;
    read += passed + (client ? customers.slice(0, taken) : ` , ${goodsBehind(customers)} , `);
    rest = rest.slice(match.index + taken);
  }
  return read + rest;
}

/** Goods named in a list behind the customers: "Cosmetics for women, supplements and vitamins". */
const goodsBehind = (customers: string): string =>
  customers
    .split(LIST)
    .slice(1)
    .filter((item) => {
      const topics = tradesIn(item, "goods").flatMap((entry) => entry.topics ?? []);
      return topics.length > 0 && topics.every(isGoods);
    })
    .join(" , ");

/** An item of a list that is the bare name of a supplier: "cleaning" or "cleaning services", but not "cleaning of schools". */
const isBareSupplier = (item: string, { pattern }: Trade): boolean => /^ *(?:(?:services?|company|firm|uslugi|firma) *)?$/.test(item.replace(pattern, " "));

/** The trades a text names, in the order of the table; a supplier hides those of its customers. */
function tradesIn(text: string, reading: Reading): Trade[] {
  const own = normalizeText(text)
    .replace(/’/g, "'")
    .replace(ALCOHOL_FREE, " drinks ")
    .replace(BUILDING_SITE, "")
    .replace(REFUSED_GOODS, " ")
    .replace(NOT_FOR_CHILDREN, " ")
    .replace(VITAMINS_INSIDE, " ")
    .replace(BREWING_COFFEE, " ")
    .replace(PLACE, " ")
    .replace(AT_CUSTOMERS, " ")
    .replace(WANTED, " ")
    .replace(FOR_YOUNG, "$1 ");
  let rest = withoutCustomers(own, reading)
    .replace(NO_TRADE, " , ")
    // Alone in the field it is the trade, in a sentence a pronoun.
    .replace(/^ *it[ ,]*$/, "it services");
  let head = headOf(rest);
  const found: Trade[] = [];
  for (const entry of TRADES) {
    if (entry.supplier === true) {
      if (reading === "goods" || head.search(entry.pattern) < 0) continue;
      const [first = "", ...others] = rest.split(LIST);
      found.push(entry);
      if (reading === "purpose" || !isBareSupplier(first, entry)) return found;
      // "Cleaning, babysitting and elderly care": trades of the same client beside it.
      rest = others.filter((item) => SUPPLIERS.every(({ pattern }) => item.search(pattern) < 0)).join(" , ");
      head = "";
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
  industry === undefined ? undefined : tradesIn(industry, "industry")[0]?.character;

/**
 * A sector and no trade: "sport" is a football academy for children as well as a tennis club, so the field alone settles
 * no topic. A trade ("hotel", "photography", "interior design") does.
 */
const SECTOR = new RegExp(
  "^(?:(?:and|i|oraz|the|industry|sector|branza|sektor|" +
    "sports?|sportowa|recreation|rekreacja|leisure|fitness|wellness|music|muzyka|muzyczna|dance|taniec|entertainment|rozrywka|rozrywkowa|events?|eventy|beauty|uroda|" +
    "culture|kultura|arts?|sztuka|media|blog|blogging|hospitality|hotelarstwo|hotelarska|tourism|turystyka|turystyczna|travel|podroze|" +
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

/** These fields of a brief. */
export const businessTexts = (brief: {
  business?: { industry?: string | undefined } | undefined;
  project: { purpose: string };
  audience: { primary: string };
}): BusinessTexts => ({ industry: brief.business?.industry, purpose: brief.project.purpose, audience: brief.audience.primary });

/** People whom only a parish, a school or an office addresses. */
const AUDIENCE_TOPICS: ReadonlyArray<readonly [readonly string[], RequirementTopic]> = [
  [["parishioner*", "churchgoer*", "worshipper*", "parafian*", "wierni", "wiernych"], "belief"],
  [["pupils", "schoolchildren", "preschooler*", "parents of children", "uczniow*", "przedszkolak*", "parents of * children", "rodzice dzieci", "rodzice * dzieci"], "children"],
  [["residents of the municipalit*", "residents of our municipalit*", "residents of the commune", "mieszkan* gminy", "mieszkan* * gminy", "mieszkan* powiatu", "petenc*"], "public"],
];

/**
 * Read in the texts themselves, because "for adults" is taken out of them as the customers of a trade. Adults "and" others
 * may be there with children, whatever these are called: "for adults and juniors".
 */
const FOR_ADULTS = /(?<![a-z])(?:for (?:(?!young )[a-z]+ )?adults|adult (?:learners|education|courses|classes)|dla (?:osob )?doroslych)(?![a-z])(?! (?:and|or|i|oraz|lub) )/;
/** In the audience only those who learn: "adults" alone may be the parents. */
const ADULTS_LEARN = /(?<![a-z])(?<!young )(?:adults (?:who )?(?:learn|study|want to learn)|adult (?:learner|student)|dorosl[a-z]*(?:,? ktorzy)? (?:uczac|ucza|chca sie uczyc|kursan))/;
/** Children themselves, and the schools that only they attend. */
const CHILDREN = /(?<![a-z])(?:child|kids?(?![a-z])|toddler|teenager|teens|pupil|youth|dzieci|dziecka|mlodziez|uczni|nastolat|przedszkol|primary|elementary|podstawow)/;
/** The purpose of a supplier is read for goods only where it says that something is sold. */
const SELLS = /(?<![a-z])(?:shop|store|sells?|selling|sklep[a-z]*|sprzeda[a-z]*)(?![a-z])/;

/**
 * The topics that the trade makes the client confirm, in the order of the table. The short field `industry` decides; the
 * purpose is a sentence, and is read for the trade only when the industry names none, but always for goods that are sold.
 * Beside a mere sector ("sport") the client that the purpose begins with is read too.
 * The audience is read last, for the few groups that tell the trade.
 */
export function requirementTopics({ industry, purpose, audience }: BusinessTexts): RequirementTopic[] {
  const named = industry === undefined ? [] : tradesIn(industry, "industry");
  const supplies = named.some((entry) => entry.supplier);
  const inPurpose = !supplies ? tradesIn(purpose, "purpose") : SELLS.test(normalizeText(purpose)) ? tradesIn(purpose, "goods") : [];
  const settles = (entry: Trade): boolean => entry.general !== true;
  const topics = new Set(named.flatMap((entry) => entry.topics ?? []));
  for (const topic of inPurpose.flatMap((entry) => entry.topics ?? [])) {
    if (!named.some(settles) || isGoods(topic)) topics.add(topic);
  }
  if (industry !== undefined && SECTOR.test(normalizeText(industry))) {
    const client = normalizeText(purpose).split(CLIENT_END)[0] ?? "";
    for (const topic of tradesIn(client, "purpose").flatMap((entry) => entry.topics ?? [])) topics.add(topic);
  }
  if (![...named, ...inPurpose].some(settles)) {
    for (const [terms, topic] of AUDIENCE_TOPICS) if (containsTerm(audience, terms)) topics.add(topic);
  }
  const [texts = "", people = ""] = [`${industry ?? ""} | ${purpose}`, audience].map((text) => normalizeText(text).replace(NOT_FOR_CHILDREN, " "));
  const schools = [...named, ...inPurpose].filter((entry) => entry.topics?.includes("children"));
  const adults = (FOR_ADULTS.test(texts) || ADULTS_LEARN.test(people)) && !CHILDREN.test(`${texts} | ${people}`);
  if (adults && schools.every((entry) => entry.allAges)) topics.delete("children");
  return TOPIC_ORDER.filter((topic) => topics.has(topic));
}

/**
 * What the brief did not show of the topics and of health data, by name alone ("alcohol"). The table of trades is closed and a
 * brief is free text, so the report names it: a trade that was not recognised must not be passed over in silence.
 */
export function unreadTopics(texts: BusinessTexts): string[] {
  const read = requirementTopics(texts);
  const names = TOPIC_ORDER.filter((topic) => !read.includes(topic)).map((topic) => topicText(topic).replace(/ \(.*$/, ""));
  return [...names, ...(handlesHealthData(texts) ? [] : ["data about health"])];
}

/** Healthcare signals: health data is special-category data under GDPR Art. 9. */
const HEALTH_TERMS = [
  ...split(HEALTH_PROFESSIONS),
  // Wider than the trade: words of a purpose, which is a sentence. No "health*": meals and wood are healthy.
  "hospitalization",
  "hospitalisation",
  "hospice*",
  "hospicj*",
  "patient*",
  "pacjen*",
  "pharmac*",
  "aptek*",
  "farmaceut*",
  "farmacj*",
  "apteczn*",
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
  ...["klinik* malych zwierzat", "klinik* dla malych zwierzat", "przychodni* malych zwierzat", "przychodni* dla malych zwierzat"],
  "leczeni* zwierzat",
] as const;

/** An audience is named by its interests too ("health-conscious families"), so there only patients count. */
const PATIENT_TERMS = ["patients", "pacjen*", "people in therapy", "osoby w terapii"] as const;

/** Health workers and their places, always in the plural: a site "for a dentist" is the dentist's own. */
const HEALTH_CUSTOMER =
  "(?:doctors|nurses|midwives|physicians|surgeons|dentists|(?:psycho|physio)?therapists|psychologists|medics|pharmacists|opticians|clinics|hospitals|" +
  "health ?care (?:staff|workers|professionals|companies)|lekarzy|pielegniarek|poloznych|chirurgow|dentystow|stomatologow|(?:fizjo|psycho)?terapeutow|psychologow|farmaceutow|medykow|optykow|szpitali|klinik|gabinetow)(?![a-z])" +
  "(?: (?:lekarsk|stomatologiczn|medyczn|prywatn)[a-z]*)?";
/** Such customers of another trade, and nothing behind them: "Courses for nurses, and a private clinic in York". */
const HEALTH_CUSTOMERS = new RegExp(`(?<!(?<![a-z0-9])${SITE} )(?<![a-z0-9])(?:for|dla) ${listOf(`(?:${HEALTH_CUSTOMER}|${CUSTOMER})`)}`, "g");
/** A landmark, not the client: "Hotel near the hospital". Only its name goes, because the client may be named behind it. */
const NEAR_HEALTH = new RegExp(`(?<![a-z0-9])(?:near|next to|close to|opposite|niedaleko|blisko|obok|naprzeciwko|w poblizu) (?:the |an? )?${HEALTH_WORD}`, "g");
const PATIENT_STEMS = ["patient*", "pacjen*"] as const;
const CUSTOMER_TRADES = TRADES.filter((entry) => !entry.noCustomers);

/** True when the client works with people's health, so that a form or a booking may hold data about it. */
export function handlesHealthData({ industry = "", purpose, audience }: BusinessTexts): boolean {
  if (containsTerm(audience, PATIENT_TERMS) || containsTerm(`${industry}\n${purpose}`, PATIENT_STEMS)) return true;
  const texts = [industry, purpose].map((text) => normalizeText(text).replace(BUILDING_SITE, "").replace(NEAR_HEALTH, " "));
  const others = texts.map((text) => text.replace(AT_CUSTOMERS, " ").replace(HEALTH_CUSTOMERS, " "));
  // Without another trade, those named are the client or its patients ("Online booking for dental clinics", "We work in two
  // clinics"), and a refusal only limits its treatments, whomever it names ("We do not offer therapy for children").
  const customersOfTrade = others.some((text) => namesTrade(text.replace(NO_HEALTH_CLAUSE, " "), CUSTOMER_TRADES));
  const own = customersOfTrade ? others.map((text) => text.replace(NO_HEALTH, " ")) : texts;
  return containsTerm(removeTerms(own.join(" | "), OTHER_HEALTH_TERMS), HEALTH_TERMS);
}
