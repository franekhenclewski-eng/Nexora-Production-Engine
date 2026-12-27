/**
 * Trade phrases with a keyword of the rule tables that is no function of a website: "Articles of association" is no blog.
 * ORDINARY_USES of ./text.ts does the same for a keyword inside any text; this list is only for a feature that says nothing
 * else.
 *
 * The principle: a phrase counts when it is the whole feature. As soon as the client writes one word more, the feature is
 * read as if this list were not here, because nobody can list what else may stand beside a phrase: "Safe deposit box rent
 * online" is a payment, "Rejestracja znaku towarowego i klientów" an account. So a phrase needs no exceptions and gets none.
 * One that may be the function by itself has no entry ("Map and compass" of a hiking app, "Reservation of title" in a
 * library): a function too many stands in the plan, where it is seen and struck out, but one that is lost is seen by nobody.
 */
import { normalizeText } from "./text.js";

const E_COMMERCE = "e ?commerce";
/** "Naprawa terminali płatniczych": what is done with a device that is no part of the site. */
const SERVED = "(?:wynajem|dzierzawa|serwis|naprawa)";
/** Goods that are called "artykuły", beyond those of ORDINARY_USES. */
const GOODS =
  "(?:szkolnych|kosmetycznych|chemicznych|przemyslowych|budowlanych|instalacyjnych|dekoracyjnych|zoologicznych|elektrycznych|hydraulicznych|pogrzebowych|metalowych|dzieciecych|fryzjerskich)";

/** Regular expressions over the whole normalized text of a feature, by the function that its keyword would be read as. */
const TRADE_PHRASES = [
  // E-commerce
  "swieceni[ea] koszyk(?:a|ow)",
  "horse and cart(?: (?:rides?|hire|weddings?|funerals?))?",
  `(?:accounting|bookkeeping|legal advice) for ${E_COMMERCE} (?:business(?:es)?|brands|sellers|companies)`,
  `(?:ksiegowosc|magazynowanie) dla ${E_COMMERCE}`,
  `${E_COMMERCE} law firm`,
  // Payments
  "payment protection insurance",
  "late payment (?:legislation|recovery services?)",
  "card payment terminals? (?:rental|hire|leasing|repairs?)",
  "platnosci (?:obszarowe|bezposrednie dla rolnikow)",
  "(?:dochodzenie|windykacja) (?:zaleglych|niezaplaconych|przeterminowanych) platnosci",
  "zatory platnicze",
  `${SERVED} terminali platniczych`,
  "zaliczk[ai] (?:alimentacyjn[ae]|na podatek dochodowy)",
  "medical billing (?:and coding|outsourcing)",
  "depositions?(?: of ashes)?",
  "mineral deposits?",
  "safe deposit box(?:es)?",
  "deposit return scheme",
  "tenancy deposit protection",
  "wplatomaty?",
  "podatek od spadkow i darowizn",
  "umow[ay] darowizny (?:mieszkania|nieruchomosci|dzialki)",
  "zbiorka (?:zlomu|gruzu|plonow)",
  // Blog
  "(?:drafting )?articles of (?:association|incorporation)",
  `(?:sprzedaz|hurtownia|producent|dystrybutor|dystrybucja) artykulow ${GOODS}`,
  "wpis (?:w|do) (?:krs|ceidg)",
  "zmiana wpisu w (?:krs|ceidg)",
  "usuniecie wpisu z bik",
  "wpis w rejestrze dluznikow",
  // Contact form
  "contactors?(?: and relays)?",
  "skin to skin contact",
  "food contact materials?",
  "(?:full|light|semi) contact (?:karate|kick ?boxing|martial arts?)(?: club)?",
  "contact cent(?:re|er) outsourcing",
  "kontakt skora do skory",
  "materialy do kontaktu z zywnoscia",
  "alergi[ae] kontaktow[ae]",
  "(?:montaz|wymiana) (?:kontaktow i wlacznikow|(?:gniazdek|wlacznikow) i kontaktow)",
  "(?:inquiry|enquiry) (?:based|led) (?:learning|teaching)",
  "(?:druk )?formularz(?:e|y) samokopiujac(?:e|ych)",
  // User accounts
  "accounts (?:payable|receivable) (?:services?|outsourcing)",
  "(?:statutory|year end) accounts(?: preparation)?",
  "(?:payroll|tax|vat|bookkeeping) and management accounts",
  "management accounts and (?:payroll|tax|vat|bookkeeping)",
  "(?:death|vat|trademark|trade mark) registration(?: services?)?",
  "registration of births and deaths",
  "register a (?:birth|stillbirth|death)",
  "cash registers?",
  "(?:parish|baptism) registers?",
  "register office (?:weddings?|ceremon(?:y|ies))",
  "rejestracja (?:zgonu|znaku towarowego|znakow towarowych|spol(?:ki|ek) w krs|dzialalnosci gospodarczej)",
  "rejestracja (?:aut|pojazdow|samochodow) sprowadz[ao]nych",
  // Booking
  "rezerwacja (?:znaku towarowego|nazwy (?:firmy|spolki))",
  "reservation of title clauses?",
  "appointment of (?:an? |the )?(?:directors?|trustees?|administrators?|executors?|guardians?|auditors?|liquidators?)",
  // Live chat
  "(?:coffee|tea|cake) and chat (?:mornings?|afternoons?)",
  "pop in for a chat over (?:a )?(?:coffee|tea|cuppa)",
  // Search
  "paid search (?:campaigns?|advertising|marketing)",
  "(?:animals|dogs|cats|puppies|kittens) searching for (?:a|their) (?:new|forever) homes?",
  "optymalizacja pod wyszukiwark[ei](?: internetowe)?",
  "(?:kocieta|kroliki|szczeniaki) szukaja (?:nowego )?domu",
  // Analytics
  "analytical (?:laborator(?:y|ies)|chemistry|balances?)",
  // Downloads
  "(?:punkt )?pobierani[ea] krwi",
  "pobieranie (?:wymazow|probek (?:gruntu|gleby|wody|krwi))",
  // Maps
  "map reading (?:courses?|skills?)",
  "(?:nauka )?czytani[ea] mapy?",
  "aktualizacja map (?:nawigacji|gps)",
  "map[ay] do celow projektowych",
  "map[ay] sytuacyjno wysokosciow[ae]",
  "lokalizacja oprogramowania",
  "montaz lokalizatorow gps",
  "(?:szybki )?dojazd do (?:panny mlodej|awarii|ucznia)",
  "(?:fryzjer|barber|kosmetyczka|makijaz|masaz|fizjoterapeuta|groomer) z dojazdem",
  "budowa drog dojazdowych",
];

const WHOLE_PHRASE = new RegExp(`^(?:${TRADE_PHRASES.join("|")})[.]?$`);
/** Two items of a list: "Map / reading courses" names a map, but normalizeText turns "/" and "-" into spaces. */
const SEPARATED = /[/_]|\s-|-\s/;

/** True when a feature consists of a trade phrase and nothing else, so that its keyword names no function. */
export const isTradePhrase = (source: string): boolean => !SEPARATED.test(source) && WHOLE_PHRASE.test(normalizeText(source));
