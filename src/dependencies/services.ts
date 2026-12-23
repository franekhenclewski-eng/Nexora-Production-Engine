import type { ProjectBrief } from "../brief/schema.js";
import { KNOWN_PLATFORMS } from "../knowledge/platforms.js";
import { BOOKING_PROVIDER_TERMS, PAYMENT_PROVIDER_TERMS, PROVIDER_TERMS, providerTermId, type ProviderCapability } from "../knowledge/providers.js";
import { SERVICES, SUITES, type ServiceCapability } from "../knowledge/services.js";
import { cachedTerm, containsTerm, escapeRegExp, normalizeText } from "../knowledge/text.js";
import type { Capability, NormalizedFeature } from "../types.js";

/**
 * External services the brief names (NX-AUD-092): the plan asks for access to those instead of
 * suggesting others. Payment and booking providers have their own rules (namedProviders in
 * analysis/gaps).
 */

/** Clause boundaries of a feature text; a hyphen inside a word and a dot inside a name are none. */
const CLAUSE_BREAK = /[,;:()\n]|\s[-–—]\s|[.!?](?=\s|$)/;
/** Words (normalized) that refuse what follows them, up to the end of the clause or a contrast. */
const REFUSED_AFTER =
  /(?<![a-z0-9])(?:(?:without|bez) (?!wysyl|integr|send|sync|(?:any |the )?(?:going|data|stor|pass|przekaz|zapis|przesyl))[^ ]+(?= ).*?(?=(?<![a-z0-9])(?:via|using|through|przez|but|only|just|ale|lecz|tylko)(?![a-z0-9])|$)|(?:no|not|never|without|(?:do|does|did|wo|ca)n['’]?t|bez|brak|nie|zamiast|instead of|rather than)(?![a-z0-9]).*?(?=(?<![a-z0-9])(?:but|only|just|ale|lecz|tylko)(?![a-z0-9])|$))/g;
/** The service a client leaves, up to the word that names the next one ("moving from Mailchimp to Brevo") or as above. */
const LEFT_SERVICE = new RegExp(
  [
    ["(?:away|(?:migrat|switch|mov)(?:e|ing)|migration) from", "to|with"],
    ["replac(?:e|es|ing)", "with|by"],
    ["leaving", "for"],
    ["(?:odchodzimy od|rezygnujemy z|migracj[a-z]* z|przenosimy sie z|przechodzimy z)", "na|do|z|ze"],
  ]
    .map(([left, next]) => `(?<![a-z0-9])${left}(?![a-z0-9]).*?(?=(?<![a-z0-9])(?:${next}|but|only|just|ale|lecz|tylko)(?![a-z0-9])|$)`)
    .join("|"),
  "g",
);
/** A refusal after the name ("Mailchimp is no longer used", "Mailchimp nie jest potrzebny"): the clause names nothing. */
const REFUSED_BEFORE =
  /(?<![a-z0-9])(?:(?:is|are) (?:not|no longer)|(?:is|are)n['’]?t|won['’]?t be|not (?:needed|wanted|required|allowed)|nie (?:jest|sa|chcemy|uzywamy|potrzeb[a-z]*))(?![a-z0-9])/;

/** Clauses of a feature without the words a negation or a replacement covers, normalized. */
function wantedClauses(text: string): string[] {
  return text
    .split(CLAUSE_BREAK)
    .map(normalizeText)
    .filter((clause) => !REFUSED_BEFORE.test(clause))
    // "moved" keeps a move from reading as an exchange of data (see NO_MOVE).
    .map((clause) => clause.replace(REFUSED_AFTER, " ").replace(LEFT_SERVICE, "moved ").trim());
}

const wants = (text: string, terms: readonly string[]): boolean =>
  wantedClauses(text).some((clause) => containsTerm(clause, terms));

/**
 * The entries of the brief that name a service for a capability: constraints.mustUse entries, features
 * of that capability ("Newsletter via Mailchimp"), other features that connect a service of it ("Integracja z
 * Mailchimp", "Online shop integrated with Mailchimp") and custom ones that are its bare name ("Mailchimp"
 * next to "Newsletter"), quoted as written.
 */
export function namedServices(
  brief: ProjectBrief,
  features: readonly NormalizedFeature[],
  capability: ServiceCapability,
): string[] {
  // Not the suites: "HubSpot" there does not say what for (see SUITES); the plan asks about it instead.
  const required = (brief.constraints?.mustUse ?? []).filter((entry) => wants(entry, SERVICES[capability]));
  const terms = [...SERVICES[capability], ...SUITES[capability]];
  const wanted = features
    .filter(({ source, custom, capabilities }) =>
      capabilities.includes(capability)
        ? wants(source, terms)
        : wants(source, SERVICES[capability]) && (usesExternalSystem(source) || (custom && isServiceName(source, capability))),
    )
    .map((feature) => feature.source);
  return [...new Set([...required, ...wanted])];
}

const isServiceName = (source: string, capability: ServiceCapability): boolean =>
  SERVICES[capability].some((term) => term.replaceAll("*", "") === normalizeText(source).trim());

/** Business systems a custom feature can only mean as an integration ("Paczkomaty InPost", "Faktury z Fakturowni"). */
const BUSINESS_SYSTEMS = [
  "baselinker*",
  "inpost",
  "paczkomat*",
  "fakturowni*",
  "wfirma",
  "infakt",
  "ifirma",
] as const;
/** A move between systems ("migration to HubSpot") is the subject of a feature, not an exchange of data. */
const NO_MOVE = "(?<!(?<![a-z0-9])(?:migra|przejsci|przenos|switch|mov)[a-z]* )";
/** Where data goes: "Leads sent to HubSpot", not a "Salesforce training quiz" or a "Test wiedzy z HubSpot". */
const CRM_EXCHANGE = new RegExp(
  `(?<![a-z0-9])${NO_MOVE}(?:to|into|do|w) (?:hubspot[a-z]*|salesforce|pipedrive|quickbooks|xero)(?![a-z0-9])`,
);
/** Data that goes to the client's own system: "Orders exported to our ERP", "Zamówienia trafiają do systemu ERP". */
const OWN_SYSTEM = new RegExp(
  `(?<![a-z0-9])(?:${NO_MOVE}(?:(?:to|into) our (?:[^ ]+ )?|do (?:nasz[a-z]+ )?(?:systemu )?)|` +
    "(?:polacz|podlacz)[a-z]* (?:[^ ]+ ){0,2}?(?:z|do) (?:system[a-z]* )?)(?:crm|erp|wms)(?![a-z0-9])",
);

/** Kinds of system outside the website, normalized. "Magazyn energii" is an energy store, not a warehouse. */
const SYSTEM_KIND =
  "(?:crm|erp|wms|pim|pos|api|accounting|warehouse|inventory)(?![a-z0-9])" +
  // "Connected to the booking form" stays on the site.
  "|(?:booking|reservation)s? (?:system|engine|software|platform|service|tool|provider|api)(?![a-z])" +
  "|(?:ksiegow|kadrow|fakturow|finansow|kurier|courier)[a-z]*" +
  "|magazyn(?:em|owym|u|owego)?(?![a-z0-9])(?! (?:energii|ciepla))|system(?:em|u)? rezerwacji";
const INTEGRATION = "(?:integrat(?:ion|ions|e|es|ed|ing)|integracj[a-z]*|zintegrowan[a-z]*|integruj[a-z]*|(?:z)?synchroni[sz][a-z]*|sync(?:ed|s)?|(?<!(?:stay|keep|get) )connect(?:ed|ion)|(?:po|pod)lacz[a-z]*)";

/** "Integrated with our CRM", "Synchronizacja stanów z systemem ERP": the kind follows its preposition closely. */
const INTEGRATED_WITH_KIND = new RegExp(
  `(?<![a-z0-9])${INTEGRATION}(?: [^ ]+){0,3}? (?:with|to|from|z|ze|do) (?:[^ ]+ ){0,2}?(?:${SYSTEM_KIND})`,
);
/** "CRM integration", "Integracja ERP". */
const KIND_INTEGRATION = new RegExp(
  `(?<![a-z0-9])(?:(?:crm|erp|wms|pim|pos|api) ${INTEGRATION}|${INTEGRATION} (?:crm|erp|wms|pim|pos|api)(?![a-z0-9]))`,
);
/** Well-known systems whose name follows or precedes the wording directly: "Integracja Allegro", "Slack integration". */
const KNOWN_SYSTEM =
  "(?:sap|allegro|amazon|ebay|slack|zapier|subiekt[a-z]*|comarch|optima|enova|sage|hubspot|salesforce|pipedrive|quickbooks|xero|airtable|trello|google calendar|facebook|instagram|mailchimp|mailerlite|getresponse|klaviyo|brevo|zendesk|intercom)";
const KNOWN_INTEGRATION = new RegExp(
  `(?<![a-z0-9])(?:${KNOWN_SYSTEM} ${INTEGRATION}|${INTEGRATION} (?:(?:with|to|z|ze|do) )?${KNOWN_SYSTEM})(?![a-z0-9])`,
);
/** Data that comes from such a system ("Podgląd salda z systemu księgowego", "Stock levels from our ERP"). */
const FROM_SYSTEM =
  /(?<![a-z0-9])(?:(?:z|ze) (?:[^ ]+ )?systemu (?:erp|crm|wms|ksiegow|kadrow|fakturow|finansow|magazynow)|from (?:the|our|your|an?) (?:[^ ]+ )?(?:erp|crm|wms|accounting system|warehouse system|inventory system)(?![a-z0-9]))/;

/** Data sent to a kind of system ("Export of orders to ERP", "Orders sent to the warehouse system", "Przesyłanie zamówień do systemu magazynowego"). */
const SENT_TO_SYSTEM = new RegExp(
  "(?<![a-z0-9])(?:e(?:x|ks)port|import|sen[dt]|przesyl|wysyl|przekaz)[a-z]* (?:[^ ]+ ){0,4}?(?:(?:to|into) (?:(?:the|our|your|an?) )?|do (?:nasz[a-z]+ )?)" +
    "(?:(?:crm|erp|wms|pim)(?![a-z0-9])|(?:accounting|warehouse|inventory) system(?![a-z])|systemu (?:erp|crm|wms|ksiegow|kadrow|fakturow|finansow|magazynow))",
);

const SYSTEM_PATTERNS = [INTEGRATED_WITH_KIND, KIND_INTEGRATION, KNOWN_INTEGRATION, FROM_SYSTEM, CRM_EXCHANGE, OWN_SYSTEM, SENT_TO_SYSTEM];

const INTEGRATION_WORD = "(?:[Ii]ntegrat(?:ion|ed|e)|[Ii]ntegracj[aięeą]|[Zz]integrowan\\p{L}*|[Ss]ync(?:ed)?|(?:[Ss]|[Zz]s)ynchroni[sz]\\p{L}*|(?<!(?:[Ss]tay|[Kk]eep|[Gg]et) )[Cc]onnected|[Pp]od?łączon\\p{L}*)";
/** Acronyms of a technique, a law or a place, not of a system. */
const NO_SYSTEM =
  "(?!(?:AI|AR|VR|EU|UE|UI|UX|PDF|SEO|QR|SaaS|PWA|CMS|IT|HR|RSS|FAQ|SMTP|CAPTCHA|SSL|VAT|GDPR|RODO|WCAG|UK|USA)(?![\\p{L}\\p{N}]))";
/** A product name with a capital inside or an acronym ("BaseLinker", "SAP"); not a technique ("AI", "3D"). */
const COINED_NAME = `${NO_SYSTEM}\\p{L}*\\p{Lu}\\p{Ll}*\\p{Lu}[\\p{L}\\p{N}]*`;
/** Capitalised words after "with" that name people, places, times or a part of the site, not a product. */
const NO_PRODUCT = [
  "(?!(?:Local|Nature|Community|Children|Parents|Seniors|Residents|Natur|Społeczn|Lokaln|Mieszka|Rodzic|Senior|Dzie|Ukrai|Pol(?:and|ish|sk|ak)|Europ)\\p{L}*)",
  // Countries and their languages, in both languages; before a second name they start that of a firm ("Swiss Post").
  "(?!(?:German|Niem[ci]|Franc|French|Spain|Spanish|Hiszpan|Ital|Włoch|Włosk|Austri|Czech|Czesk|Slovak|Słowac|Lithuan|Litw|Norw|Sweden|Swedish|Szwe[cd]|Denmark|Danish|Netherland|Dutch|Holand|Belgi|Switzerland|Swiss|Szwajcar|Ireland|Irish|Irland|Brit|Brytyj|England|English|Angli|Angiel|Scot|Szkoc|Portug|Hungar|Węg|Romania|Rumu|America|Ameryk)\\p{L}*(?!\\p{L}| \\p{Lu}))",
  "(?!United (?:Kingdom|States)|Wielk\\p{L}+ Brytani)",
  // Months, days and holidays; "Monday" alone is also a product.
  "(?!(?:January|February|March|April|May|June|July|August|September|October|November|December|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Monday(?= (?:to|and|till|until|through|morning|evening)(?!\\p{L}))|Christmas|Easter|Black Friday|Boż\\p{L}+ Narodz\\p{L}+|Świ[ęą]t\\p{L}*|Wielkan\\p{L}+)(?![\\p{L}.]))",
  // Parts of the site and of the business; "Customer.io" and "Kalendarz Google" are products.
  "(?!(?:(?:About|Contact|Our|Online|Social|Customer|Client|User|Member|Shop|Store|Product|Service|Gallery|Calendar|News|E-?mail|Mail|Website|Site|Payment|Order|Stock|Checkout|Cart|Comment|Review|Search|Form|Page|Database)s?|Mediami)(?![\\p{L}.]))",
  "(?!(?:Account|Inbox|Booking|Reservation|Newsletter|Blog|Map|Chat|Login|Panel)s?(?![\\p{L}.]| (?!(?:Form|Calendar|Page|Section|Module|Panel)(?!\\p{L}))\\p{Lu}))",
  "(?!(?:Sklep|Kalendarz|Galeri|Kontakt|Płatno|Rezerwac|Zamówie|Stron|Koszyk)\\p{L}*(?![\\p{L}.]| \\p{Lu}))",
].join("");
const NAMED_SYSTEM = [
  new RegExp(`(?<!\\p{L})${INTEGRATION_WORD}(?: (?!sensoryczn)\\p{Ll}+){0,3}? (?:with|to|z|ze) (?:(?:our|the|naszym|kalendarzem) )?${NO_SYSTEM}${NO_PRODUCT}\\p{Lu}\\p{L}{2}`, "u"),
  new RegExp(`(?<!\\p{L})${INTEGRATION_WORD} ${COINED_NAME}`, "u"),
  new RegExp(`(?<![\\p{L}\\p{N}])${COINED_NAME} [Ii]ntegration(?!\\p{L})`, "u"),
];

/**
 * True when a custom feature works with a system outside the website, whose owner must give access:
 * integration wording with a product name or a kind of business system, or a known one by name. "AI
 * integration" or a calculator "integrated with the shop" names none.
 */
export function usesExternalSystem(source: string): boolean {
  return wants(source, BUSINESS_SYSTEMS) || exchangesData(source);
}

/** The wording alone: a page that names InPost may only say how parcels are sent. */
function exchangesData(source: string): boolean {
  if (wantedClauses(source).some((clause) => SYSTEM_PATTERNS.some((pattern) => pattern.test(clause)))) {
    return true;
  }
  // Names need the capitals that normalizing drops, so a clause with any refusal is left out as a whole.
  return source
    .split(CLAUSE_BREAK)
    .filter((clause) => [REFUSED_BEFORE, REFUSED_AFTER, LEFT_SERVICE].every((refusal) => normalizeText(clause).search(refusal) === -1))
    .some((clause) => NAMED_SYSTEM.some((pattern) => pattern.test(clause)));
}

/** Services and parts of the site that another dependency, the stack or a planned workflow covers, by capability. */
const COVERED: Readonly<Partial<Record<Capability, readonly string[]>>> = {
  payments: [...PAYMENT_PROVIDER_TERMS, "blik", "apple pay", "google pay", "visa", "mastercard"],
  booking: [
    ...BOOKING_PROVIDER_TERMS,
    "booking system",
    "reservation system",
    "system* rezerwac*",
    "google calendar",
    "kalendarz* google",
    "outlook",
  ],
  maps: ["google maps", "google", "mapbox", "openstreetmap"],
  "user-accounts": ["google", "facebook", "apple", "microsoft", "linkedin"],
  ...Object.fromEntries(
    (Object.keys(SERVICES) as ServiceCapability[]).map((capability) => [capability, [...SERVICES[capability], ...SUITES[capability]]]),
  ),
};
/** Services a provider dependency quotes from the brief (see namedServices and namedProviders in analysis/gaps). */
const PROVIDER_SERVICES: readonly string[] = [
  ...PAYMENT_PROVIDER_TERMS,
  ...BOOKING_PROVIDER_TERMS,
  ...Object.values(SERVICES).flat(),
  ...Object.values(SUITES).flat(),
];
/** Terms of the services that the quoted entries of the brief want. */
export function servicesNamed(named: readonly string[]): string[] {
  const clauses = named.flatMap(wantedClauses);
  return PROVIDER_SERVICES.filter((term) => clauses.some((clause) => containsTerm(clause, [term])));
}

/** A pattern part for whole words of a normalized text. */
const word = (list: string): string => `(?<![a-z0-9])(?:${list})(?![a-z0-9])`;

/** What the client refuses, leaves or has not decided, wherever it stands in an entry: the entry settles nothing. */
const LEAVES_OPEN = new RegExp(
  "\\?|" +
    word(
      [
        "but|except|exclud[a-z]*|avoid|unless|neither|cannot|unable|(?:should|must|could)n['’]?t|apart from|aside from|besides|not only",
        "ale|lecz|oprocz|poza|wyjatkiem|unika[a-z]*|ani|nie tylko|odrzuc[a-z]*|odmow[a-z]*|odpad[a-z]*|wyklucz[a-z]*|zakaz[a-z]*|zabron[a-z]*",
        "problem(?:s|y|ow|ami)?|too [a-z]+|expensive|forbidden|zbyt|za (?:drog|wysok|trudn)[a-z]*|drogie?|elsewhere|gdzie indziej",
        "leaving|dropping|stop using|phas(?:ed|ing) out|(?:declin|refus|reject|bann)ed(?= ?(?:[,.;)]|$))|get rid|replaced|(?:change|new) provider|expir[a-z]*|contract (?:[^ ]+ ){1,3}end[a-z]*",
        "z?rezygnuj[a-z]*|z?rezygnow[a-z]*|odchodz[a-z]*|porzuc[a-z]*|przesta[a-z]*|wycof[a-z]*|koniec|przesiad[a-z]*|wygas[a-z]*|wypowi[a-z]*|konczy[a-z]*",
        "(?:now|zmian)[a-z]* (?:operator|dostawc)[a-z]*",
        "currently|previously|formerly|we (?:now|used to)|for now|for the (?:time being|moment)|temporar(?:y|ily)|start with",
        "obecnie|aktualnie|dotychczas[a-z]*|na razie|tymczasow[a-z]*",
        "(?:looking|searching) for|something else|(?:an)?other (?:provider|tool|service|system|one)s?",
        "alternative[a-z]*|similar|equivalent|compar[a-z]*|compatible",
        "szuka[a-z]*|(?:cos|kogos) innego|whatever|cokolwiek|inn[a-z]*(?: (?:operator|dostawc|narzedzi|system|uslug)[a-z]*|(?= ?(?:[,.;)]|$)))",
        "zamiennik[a-z]*|alternatyw[a-z]*|podobn[a-z]*|zblizon[a-z]*|zgodn[a-z]* z",
        "maybe|perhaps|hate[sd]?|trial|test|we (?:may|might)|possibly|probably|undecided|unsure|not (?:yet )?(?:sure|decided|final)|draft|consider[a-z]*|(?:an|one) option|nice to have",
        "chyba|ewentualnie|prawdopodobnie|raczej|nie wiem|rozwaz[a-z]*|jako opcja|mile widzian[a-z]*",
        "tb[acd]|pending|awaiting|subject to|to be (?:confirmed|decided|determined|agreed|chosen|verified|checked|approved)|to (?:check|confirm|verify)(?= ?(?:[,.;)]|$))",
        "do (?:ustalenia|potwierdzenia|uzgodnienia|decyzji|akceptacji|weryfikacji|sprawdzenia|zatwierdzenia|wymiany|zmiany)",
        "prefer(?:s|ably)?|preferred(?! (?:date|day|time|slot|hour|language|contact))|ideally|suggest[a-z]*|recommended",
        "najlepiej|dobrze by bylo|do wyboru:|preferuj[a-z]*|preferowan[a-z]*|propon[a-z]*|propozycj[a-z]*|rekomendowan[a-z]*",
      ].join("|"),
    ),
);
/** Words that name the role of a provider beside its name ("Stripe payments", "czat Tidio"). */
const ROLE = [
  "online|live|zywo|payments?|platnosc[a-z]*|platnicz[a-z]*|checkout|gateway|bramk[a-z]*|operator[a-z]*|provider|dostawc[a-z]*|newsletter[a-z]*",
  "chat|czat[a-z]*|analytics|analityk[a-z]*|statystyk[a-z]*|tracking|bookings?|rezerwacj[a-z]*|scheduling|calendar|kalendarz[a-z]*",
  "contact|kontaktow[a-z]*|forms?|formularz[a-z]*|systems?|system(?:u|em)|engine|silnik|accounts?|kont(?:o|a|em)|widget|tool|narzedzi[a-z]*",
  "service|integrat[a-z]*|integracj[a-z]*|zintegrowan[a-z]*",
].join("|");
/** What "from" and "z" may stand after: elsewhere they also compare, leave or take data over ("the list from Mailchimp"). */
const FROM_AFTER = `${ROLE}|rezerwacj[a-z]* [a-z]+|umow[a-z]*|korzyst[a-z]*|polaczon[a-z]*|sklep[a-z]*(?: internetow[a-z]*)?`;
/** Other ways to pay or to book, which an "or" may join to a provider: "Stripe or bank transfer", "by phone or via Booksy". */
const OTHER_WAY = "cash|delivery|(?:bank )?transfer|phone|gotowk[a-z]*|przelew(?:em)?|pobrani(?:e|em)|telefon(?:em|icznie)?";
const AFTER_OTHER_WAY = `(?<=(?<![a-z0-9]|(?:or|lub|albo) (?:(?:by|za) )?)(?:${OTHER_WAY}) )`;
/** Words that may stand before the name of a provider the brief settles on. Not "od", which compares ("tańsze od"). */
const LEADS_TO = [
  `via|through|by|with|using|use|to|on|in|into|przez|poprzez|w|we|na|do|pod|(?<=(?<![a-z0-9])(?:${FROM_AFTER}) )(?:from|z|ze)`,
  "the|an?|our|own|nasz[a-z]*|client['’]?s|klienta|existing|istniejac[a-z]*|only|just|tylko",
  "want|need|connect|embed(?:ded)?|have|must be|required|chcemy|uzywamy|mamy|musi byc|wymagan[a-z]*",
  `${AFTER_OTHER_WAY}(?:or|lub|albo)`,
  ROLE,
].join("|");
/** Words beside a name, or behind one that leads to it, that only suggest it or offer it next to something else. */
const SUGGESTS = [
  `(?!${AFTER_OTHER_WAY})(?:(?:and )?or|lub|albo)(?! (?:(?:by|za) )?(?:${OTHER_WAY})(?![a-z0-9]|[ ,]+(?:or|lub|albo) ))`,
  "either|one of|vs|versus|czy|jeden z",
  "e\\.?g|np|for (?:example|instance)|na przyklad|przykladowo|like|jak|type|style",
  "among others|incl|m\\.in",
  "moze(?: byc)?|(?:could|can|might) be|(?:only )?if(?: possible)?|(?:tylko )?(?:jesli|jezeli)(?: (?:to )?mozliwe)?|w miare mozliwosci",
  "optional(?:ly)?|opcjonaln[a-z]*|when|depend(?:s|ing)|zaleznie",
  "initially|at first|until|later|eventually|(?:tylko )?na (?:poczatek|start)|pozniej|docelowo|w przyszlosci|(?:in|w) (?:[a-z]+ ){0,2}(?:phase|etapie|fazie)",
].join("|");
/** Words before a name, or before one that leads to it, that compare with the provider, refuse it or say that it refused. */
const SPEAKS_AGAINST = [
  "than|niz|as|inspired|inspirowan[a-z]*|compet[a-z]*|konkur[a-z]*",
  "stop|unhappy|issues?|(?:bad|poor) experience|clos(?:e|ing)|cancel|delete|remove|disable|zamkn[a-z]*|zamyka[a-z]*|usun[a-z]*|wylacz(?:yc|amy)",
  "(?:declin|refus|reject|bann|block|clos|suspend)ed|(?:zablokowan|zbanowan)[a-z]*",
].join("|");
/** Words before a name that give the provider of today or of the past. "Book now via Calendly" is a button. */
const NOT_FROM_NOW_ON = [
  "(?<!(?:book|buy|pay|donate|kup|zaplac|rezerwuj|umow sie) )(?:now|today|teraz|dzis(?:iaj)?)",
  "so far|earlier|before|last year|dotad|do tej pory|wczesniej|dawniej|kiedys|ostatnio",
  "current|previous|former|past|old(?: list)?|obecn[yae]|aktualn[yae]|poprzedni[a-z]*|star[yae](?: list[ay])?",
].join("|");
/** Words after a name that say something about the provider, not that it is used: "Stripe is expensive", "Stripe rejected us". */
const SAYS_OF = [
  "(?:is|are|was|has|had|would|jest|byl[a-z]*|ma|mial[a-z]*)(?! (?:a must|required|mandatory|needed|our|already|wymagan[a-z]*|obowiazkow[a-z]*|konieczn[a-z]*|potrzebn[a-z]*|nasz[a-z]*|juz|byc)(?![a-z0-9]))",
  "(?!(?:required|hosted|embedded|integrated|connected|linked|synced|powered)(?![a-z0-9]))[a-z]{4,}ed|ended|out|unavailable|clone|takes|costs|charges|limits|pobiera|kosztuje|(?:[a-z]+ )?(?:im|ex)port",
  "(?:(?:nas|nam) )?(?:zablokow|zamkn|zawies|zawiod|niedostepn|niedozwolon)[a-z]*",
].join("|");
/** Where data is taken over or a provider is left: "import from Mailchimp", "moving our newsletter from Mailchimp". */
const TAKES_OVER = "import[a-z]*|histor[a-z]*";
const LEAVES = [
  "mov[a-z]*|migrat[a-z]*|switch[a-z]*|transfer[a-z]*|export[a-z]*|chang[a-z]*",
  "przeni[a-z]*|przenos[a-z]*|migr(?:acj|uj)[a-z]*|przejsci[a-z]*|eksport[a-z]*|wyeksport[a-z]*|zmien[a-z]*|zmian[a-z]*",
].join("|");
const LED_TO = new RegExp(`(?:^|[^a-z0-9 ] ?|(?<![a-z0-9])(?:${LEADS_TO}) )$`);
const SUGGESTED_BEFORE = new RegExp(
  [
    `${word(`${SUGGESTS}|${SPEAKS_AGAINST}`)}[ .,]+(?:(?:${LEADS_TO}) ){0,2}$`,
    `${word(NOT_FROM_NOW_ON)}[ .,]+(?:(?:${LEADS_TO})[ ,]+){0,3}$`,
    `${word(TAKES_OVER)} (?:[^ ,]+ ){0,4}$`,
    `${word(LEAVES)} (?:[^ ,]+ ){0,4}(?:from|z|ze) (?:(?:${LEADS_TO}) ){0,2}$`,
  ].join("|"),
);
const SUGGESTED_AFTER = new RegExp(`^[ .,-]*(?:(?:${ROLE})[ .,]+)?${word(`${SUGGESTS}|etc|itp|itd|and (?:others|the like)`)}|^ (?:(?:${ROLE}) )?${word(SAYS_OF)}`);
/** A refusal later in the clause of a name ("Stripe się nie sprawdził", "Stripe: no"); before it REFUSED_AFTER reads one. */
const REFUSED_LATER = `(?:[^,;:.()]*${word("no|not|nie|never")}|[^a-z0-9]*(?:no|nie)(?= ?(?:[^a-z0-9 ]|$)))`;
/** Ways to pay, whose names look like those of providers in a list of alternatives. */
const PAYMENT_METHOD_NAMES = /(?:apple|google) pay|blik|visa|mastercard/gi;
/** A list of names to choose from, as written: "Stripe, Acme Pay or Foo Pay", not "Cal.com, cancel or reschedule". */
const NAMES_TO_CHOOSE = /[,/]\s*\p{Lu}[\p{L}\p{N}.]*(?: [\p{L}\p{N}.]+)?(?:\s*,\s*[\p{L}\p{N}.]+(?: [\p{L}\p{N}.]+)?)*,?\s+(?:or|lub|albo)\s/u;

/** The clauses of an entry in one text, in which "/" between words stands for "or", but not in an address. */
const readable = (entry: string): string =>
  wantedClauses(entry.replace(/https?:\/\/|www\.|(?<=\.[a-z]{2,4})\/\S*/gi, "").replaceAll("/", " or ")).join(" , ");

/** Whether an entry settles on the service that one of the terms names: the words beside the name decide. */
function settlesOn(entry: string, terms: readonly string[]): boolean {
  const written = normalizeText(entry);
  if (LEAVES_OPEN.test(written) || NAMES_TO_CHOOSE.test(entry.replace(PAYMENT_METHOD_NAMES, "card"))) return false;
  const nameOf = (term: string): string => cachedTerm(term).source + (term.endsWith("*") ? "[a-z0-9]*" : "");
  if (terms.some((term) => new RegExp(nameOf(term) + REFUSED_LATER).test(written))) return false;
  const text = readable(entry);
  const beside = terms.flatMap((term) =>
    [...text.matchAll(new RegExp(nameOf(term), "g"))].map((found) => ({
      name: found[0],
      before: text.slice(0, found.index),
      after: text.slice(found.index + found[0].length),
    })),
  );
  return (
    beside.some(({ name, before }) => LED_TO.test(before) || /^(?:via|przez) /.test(name)) &&
    !beside.some(({ before, after }) => SUGGESTED_BEFORE.test(before) || SUGGESTED_AFTER.test(after))
  );
}

/**
 * Canonical id of the one provider that the quoted entries of the brief settle on for a capability; null for none,
 * several, an unknown one, or one that every entry naming it leaves open. It is a reading of free text by short lists
 * of words, so the integration step confirms the provider before it is used.
 */
export function providerIdOf(named: readonly string[], capability: ProviderCapability): string | null {
  const texts = named.map(readable);
  const terms = PROVIDER_TERMS[capability].filter((term) => texts.some((text) => cachedTerm(term).test(text)));
  const [id, ...others] = new Set(terms.map(providerTermId));
  if (id === undefined || others.length > 0) return null;
  return named.some((entry) => settlesOn(entry, terms)) ? id : null;
}

const COVERED_ALWAYS = [...KNOWN_PLATFORMS.map(({ term }) => term), "cms", "blog", "newsletter"];

/** Pages about the client's products, rules or work: a system there is a subject, not a source of data. */
const ABOUT_PAGES = ["about", "o nas", "o firmie", "case stud*", "faq*", "history", "historia*", "terms", "regulamin*", "documentation", "dokumentacj*"];
/** Pages that list what the client does: "Usługi: integracja z ERP" is a service, "Oferta zsynchronizowana z ERP" exchanges data. */
const OFFER_PAGES = ["services", "offer", "offering*", "uslug*", "ofert*", "projects", "portfolio*", "realizacj*", "specjali*", "eksper*"];
const INTEGRATED = /(?<![a-z])(?:integrated|sync(?:ed|hroni[sz]ed)|zintegrowan[a-z]*|(?:z)?synchronizowan[a-z]*)(?![a-z])/;

/** True for a standard page that shows data of a system outside the website ("Price list synced with our ERP"). */
const pageExchangesData = (page: string, source: string): boolean =>
  exchangesData(source) &&
  !containsTerm(page, ABOUT_PAGES) &&
  (!containsTerm(page, OFFER_PAGES) || INTEGRATED.test(normalizeText(page)));

/**
 * True when a capability-backed feature or a standard page also connects a business system ("Online shop integrated
 * with our ERP", "Price list synced with our ERP"): usesExternalSystem without the names of what the plan covers
 * already ("integrated with Stripe"). `elsewhere` are the services (servicesNamed) that the provider dependencies of
 * the whole plan name: one of them ("Newsletter via Klaviyo") is covered for every feature. The names are cut from
 * the text as written, whose capitals usesExternalSystem reads, with a Polish ending ("Mailchimpem").
 */
export function connectsBusinessSystem({ source, capabilities, standardPage }: NormalizedFeature, elsewhere: readonly string[]): boolean {
  const terms = [...capabilities.flatMap((capability) => COVERED[capability] ?? []), ...elsewhere, ...COVERED_ALWAYS]
    .map((term) => escapeRegExp(term).replaceAll("\\*", "\\p{L}*"))
    .join("|");
  const covered = new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms})\\p{L}{0,3}(?![\\p{L}\\p{N}])(?:\\s+API)?(?:\\s+(?:and|i|oraz|&)(?=\\s))?\\s*`, "giu");
  const rest = source.replace(covered, "");
  return capabilities.length > 0 ? usesExternalSystem(rest) : standardPage && pageExchangesData(source, rest);
}
