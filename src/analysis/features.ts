/**
 * Reads the free-text features of a brief (EN + PL): normalizeFeatures sorts each one, excludedCapabilities names what they
 * refuse. This file is the public door of the rules: other modules import from here and not from features/. A module of
 * features/ imports only modules that stand before it in this order: words, keywords, booking, payments, payment-on-site,
 * selling, pages, capabilities, negation, refusals. tests/import-boundaries.test.ts holds both rules.
 */
import { isTradePhrase } from "../knowledge/other-uses.js";
import { containsTerm, NEGATORS, normalizeText, remembered, removeTerms } from "../knowledge/text.js";
import { refusedTopics, startPageWish, topicNamed } from "../knowledge/page-wording.js";
import type { Capability, NormalizedFeature } from "../types.js";
import { matchCapabilities } from "./features/capabilities.js";
import { CAPABILITY_KEYWORDS, CAPABILITY_PARTS } from "./features/keywords.js";
import {
  capabilityWords,
  CLAUSE_BREAK,
  GENITIVE_ACCOUNT_TERMS,
  GENITIVE_TRANSLATION_TERMS,
  isFalseNegation,
  negatesWholeCapability,
  spanCapabilities,
} from "./features/negation.js";
import {
  CUSTOM_FUNCTIONALITY_TERMS,
  DELIVERY_TERMS,
  HOME_PAGE_NAMES,
  isStandardPage,
  LOYALTY_PROGRAMME,
  namesFunction,
  namesPageFunction,
} from "./features/pages.js";
import { BEGINS_A_WAY, OR_WALLET, WAYS_TO_PAY } from "./features/payment-on-site.js";
import { PRICES_BESIDE } from "./features/payments.js";
import { prepareFeature, REFUSED_LOYALTY, TRAILING_WORDS } from "./features/refusals.js";
import type { PreparedFeature } from "./features/refusals.js";
import { namesObject } from "./features/selling.js";
import { canonicalOrder, COLLECT_TERMS } from "./features/words.js";
import { isTranslatorsWork, LANGUAGE_SHOP, languageCodes, limitedSubject, LISTED_LANGUAGE, MULTILINGUAL_PEOPLE, namedInSeveralLanguages, offersTranslation, ONE_LANGUAGE, REFUSED_VERSION, siteLanguage, splitLanguages, splitLanguagesInside, versionCode } from "./languages.js";
import type { SiteLanguage } from "./languages.js";

/** Whether a wording asks for a bespoke function ("Loan calculator", "Members can post offers"). */
export const asksForFunction = (wording: string): boolean => namesFunction(normalizeText(wording));

export { CAPABILITY_KEYWORDS } from "./features/keywords.js";
export { namesPageFunction, STANDARD_PAGE_TERMS } from "./features/pages.js";
export { MARKETPLACE_TERMS, SOCIAL_NETWORKS } from "./features/capabilities.js";
export { refusedGenitive, restated, welcomeThings, withoutHowMuch, withoutNotRequired } from "./features/refusals.js";

/** The language a prepared feature text plainly states for the whole site (see siteLanguage in languages.ts). */
const statedLanguage = (prepared: PreparedFeature): SiteLanguage | undefined =>
  siteLanguage(prepared.text.split(" | "));

/** The normalized text of a feature, its clauses joined by " | ". */
export const clausesOf = (source: string): string => prepareFeature(source).text;

/** The clauses of a multilingual feature that may name languages of the site: none that is refused, nor the shop's goods. */
export function languageClauses(source: string): string[] {
  return prepareFeature(source)
    .text.split(" | ")
    .filter((clause, index, clauses) => {
      if (REFUSED_VERSION.test(clause)) return false;
      // "Multilingual site: English, German online shop": the last language of the list, not where the goods come from.
      if (LANGUAGE_SHOP.test(clause) && LISTED_LANGUAGE.test(clauses[index - 1] ?? "")) return true;
      const capabilities = matchCapabilities(clause);
      return !capabilities.includes("e-commerce") || capabilities.includes("multilingual") || siteLanguage([clause]) !== undefined;
    });
}

/** What siteLanguages read in a feature: a dozen rules ask it about each of them. */
const statedBy = new WeakMap<Pick<NormalizedFeature, "source">, { source: string; stated: SiteLanguage[] }>();
/** The languages the features plainly state for the whole site ("English only", "Wersja polska"), in brief order. */
export function siteLanguages(features: readonly Pick<NormalizedFeature, "source">[]): SiteLanguage[] {
  return features.flatMap((feature) => {
    const known = statedBy.get(feature);
    if (known !== undefined && known.source === feature.source) return known.stated;
    const language = statedLanguage(prepareFeature(feature.source));
    const stated = language === undefined ? [] : [language];
    statedBy.set(feature, { source: feature.source, stated });
    return stated;
  });
}

/**
 * Deduplication key of a feature: its normalized text with every run of characters other than
 * Unicode letters, their marks and digits collapsed to one space, so "Online shop", "Online shop." and
 * "online-shop!" are one feature while "Blog" and "Blog 2" stay two. A "+" or "#" that ends a word is
 * part of its name ("C++", "C#", "Hall A+"), and currency signs, "<" and ">" stay ("Price list (€)" and
 * "Price list (£)" are two features).
 */
function dedupeKey(feature: string): string {
  return normalizeText(feature)
    .replace(/[^\p{L}\p{M}\p{N}\p{Sc}<>+#]+|(?<![\p{L}\p{M}\p{N}+#])[+#]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Whether a wording is the name of a known page. A start page that lists what is on it may name a function of its own ("Homepage with a members' lounge"). */
const namesKnownPage = (wording: string): boolean => topicNamed(wording) !== undefined && (startPageWish(wording)?.list ?? "") === "";
/** Whether a normalized wording names a bespoke function, or a known page that no rule of the functions calls an ordinary one ("Delivery"). */
const namesOwnThing = (text: string): boolean =>
  normalizeFeatures([text]).some((feature) => feature.custom || (feature.standardPage && !isStandardPage(text) && namesKnownPage(text)));

/** A thing named beside a payment on site that says no more than how, how not or when to pay. */
const HOW_PAID = new RegExp(
  `^(?:(?:${[...NEGATORS].join("|")}|przy|podczas|przed|when|during|before|after) |${BEGINS_A_WAY}|${OR_WALLET}$)|${WAYS_TO_PAY.source}`,
);
/**
 * True when a feature that is paid for on site also names a bespoke function ("Bike hire, pay at the shop", "Śledzenie naprawy i
 * płatność w warsztacie"), so it is no page about paying. One word ("Parking i płatność na miejscu") and the delivery belong
 * to that page.
 */
const namesBesidePayment = (beside: readonly string[]): boolean =>
  beside.some((item) => {
    const named = item.trim();
    return (
      named.includes(" ") &&
      !HOW_PAID.test(named) &&
      !containsTerm(named, [...DELIVERY_TERMS, ...COLLECT_TERMS]) &&
      namesOwnThing(named)
    );
  });

/**
 * True when the words before the first refusal name something of their own ("Bike hire, no online payment", "Śledzenie naprawy
 * bez logowania"): it is wanted all the same. Before a refusal inside a sentence ("There is no blog yet") stands only its
 * subject. The site itself, a time ("Na razie bez sklepu") and an order without an object are nothing of their own either.
 */
function namedBeforeRefusal(source: string): boolean {
  const words = source.split(CLAUSE_BREAK).map(normalizeText).filter(Boolean).join(" | ").split(" ");
  const at = words.findIndex((word, index) => NEGATORS.has(word) && !isFalseNegation(word, words[index + 1] ?? ""));
  if (at < 1 || (words[at - 1] !== "|" && words[at] !== "without" && words[at] !== "bez")) return false;
  const before = words.slice(0, at).join(" ").replace(/ \|$/, "");
  if (!namesObject(before) || TRAILING_WORDS.test(before) || /(?<![a-z])(?:(?:web)?sites?|landing|witryn[a-z]*|stron[a-z]*)(?![a-z])/.test(before)) return false;
  return namesOwnThing(before);
}

/**
 * Normalize the brief's free-text features. A feature may map to several capabilities; a feature
 * without capabilities is either a standard content page (`standardPage: true`, built by
 * core-development) or kept with `custom: true` so a bespoke workflow can be generated for it. A feature that is a trade
 * phrase and nothing else ("Articles of association", see isTradePhrase) has none.
 * A plain statement of the site's one language ("English only", "Wersja polska") builds nothing of its own, only
 * the shop it may name ("Online shop, English only"): without one it is marked as a standard page, so nothing
 * bespoke is planned, but the plan does not list it among the pages to build; resolveLocales reads the language
 * (see siteLanguages).
 * A feature whose capability wording is all negated ("No user accounts", "Bez newslettera") is
 * marked `excluded: true`: no capabilities and neither a standard page nor custom (unless what
 * remains is one). So is a feature without capabilities or a standard page whose every clause is
 * negated ("No AI configurator", "Bez kalkulatora", "Without a dashboard"; see negatesWholeClause).
 * What a translator offers is a page about it, and not a site in those languages. `translator`: the client is one (see
 * isTranslator), so that also "Translations" and "Languages: English, German" are about the work.
 * Duplicates (same text after normalization: case, diacritics, whitespace and punctuation, see
 * dedupeKey) are dropped, keeping the first occurrence.
 */
export function normalizeFeatures(features: string[], reader: Reader = {}): NormalizedFeature[] {
  return readFeatures(features, saysTradePhrase, reader);
}
/** Who reads the features: `translator` is a client who translates for others. */
interface Reader {
  translator?: boolean;
}
/** A trade phrase stays one with the languages of its page behind it ("Articles of association, only in English"). */
const saysTradePhrase = (source: string): boolean => isTradePhrase(splitLanguages(source)?.wording ?? source);

/**
 * What a multilingual wish names beside its languages, each thing read as a wish of its own: the capability alone builds no price
 * list, form or timetable. Without any for all other wishes.
 */
export const thingsInLanguages = ({ source, capabilities }: Pick<NormalizedFeature, "source" | "capabilities">): NormalizedFeature[] =>
  capabilities.includes("multilingual") ? normalizeFeatures(namedInSeveralLanguages(source, (thing) => ![undefined, "home"].includes(topicNamed(thing) ?? refusedTopics(`bez ${thing}`)[0]))).filter(({ excluded }) => excluded !== true) : [];

/** Whether a wish is still an ordinary page without the words about its languages: "Delivery without contact, only in English" is none. */
function isPageWithoutLanguages(source: string): boolean {
  const split = splitLanguagesInside(source);
  return split === undefined || normalizeFeatures([`${split.wording}${split.behind}`]).some(({ standardPage }) => standardPage);
}

/** The capabilities that a piece of prose names. A piece was cut out of a sentence, so it is never a trade phrase and nothing else. */
export const capabilitiesOfProse = (text: string): Capability[] =>
  readFeatures([text], () => false).flatMap(({ capabilities }) => capabilities);

function readFeatures(features: readonly string[], namesNoFunction: (source: string) => boolean, { translator = false }: Reader = {}): NormalizedFeature[] {
  const seen = new Set<string>();
  const result: NormalizedFeature[] = [];
  for (const raw of features) {
    const source = raw.trim();
    const key = dedupeKey(source);
    if (seen.has(key)) continue;
    seen.add(key);
    const prepared = prepareFeature(source);
    const language = statedLanguage(prepared);
    const translates =
      !prepared.negated &&
      (offersTranslation(prepared.text) || (translator && isTranslatorsWork(prepared.text)) || (prepared.text !== "" && prepared.text.replace(MULTILINGUAL_PEOPLE, "") === ""));
    // "Kariera tylko w polskiej wersji językowej" takes a language from one page and gives the site none.
    const limited = limitedSubject(prepared.text);
    const ofOnePage = limited !== undefined && topicNamed(limited) !== undefined;
    const matched: Capability[] =
      languageCodes(source) !== undefined || versionCode(source) !== undefined
        ? ["multilingual"]
        : namesNoFunction(source)
          ? []
          : matchCapabilities(prepared.text, PRICES_BESIDE.test(source)).filter((capability) => (!language && !translates && !ofOnePage) || capability !== "multilingual");
    const formless = matched.includes("contact-form") && refusesForm(prepared.said);
    const ofWish = formless ? matched.filter((capability) => capability !== "contact-form") : matched;
    const capabilities = canonicalOrder([...ofWish, ...thingsInLanguages({ source, capabilities: ofWish }).flatMap((thing) => thing.capabilities)]);
    const refusedOnly = !prepared.onSitePayment && (prepared.negatedOnly || REFUSED_LOYALTY.test(prepared.text));
    const besidePayment = capabilities.length === 0 && prepared.onSitePayment && namesBesidePayment(prepared.besidePayment);
    const standardPage =
      capabilities.length === 0 &&
      !refusedOnly &&
      !besidePayment &&
      ((formless && !namesFunction(prepared.text)) ||
        (prepared.onSitePayment && !namesFunction(prepared.text)) ||
        isStandardPage(prepared.text) ||
        // Names of pages are known in more languages than those of functions ("Über uns").
        (!prepared.negated && !namesFunction(prepared.text) && namesKnownPage(source)) ||
        (!prepared.negated &&
          (language !== undefined || HOME_PAGE_NAMES.has(prepared.text))) ||
        (limited !== undefined && namesKnownPage(limited) && (!prepared.negated || isPageWithoutLanguages(source))) ||
        (translates && !namesFunction(prepared.text)));
    const custom =
      capabilities.length === 0 &&
      !standardPage &&
      !refusedOnly &&
      !REFUSED_VERSION.test(prepared.text) &&
      (!prepared.negated ||
        besidePayment ||
        LOYALTY_PROGRAMME.test(prepared.text) ||
        containsTerm(prepared.text, CUSTOM_FUNCTIONALITY_TERMS) ||
        namesPageFunction(prepared.text) ||
        (prepared.text !== "" && namedBeforeRefusal(source)));
    const excluded = capabilities.length === 0 && !standardPage && !custom;
    result.push(
      excluded
        ? { source, capabilities, standardPage, custom, excluded }
        : { source, capabilities, standardPage, custom },
    );
  }
  return result;
}

const FORM = "(?:(?:contact|online|enquiry|inquiry) )*(?:forms?|formularz[a-z]*(?: (?:kontaktow[a-z]*|online))?)";
/** The refused form itself, and not one of its kind: "No booking form" and "No long forms" leave the contact form. */
const ONLY_FORM = new RegExp(`^(?:(?:an?|the|any|zadn[a-z]*) )*${FORM}(?: (?:please|prosze|thanks|yet|for now|na razie|needed|required|necessary|here|at all|w ogole|on the contact page|na stronie (?:kontaktu|kontaktowej|kontakt)))*$`);
/** Behind "and" it is refused only without a word that says otherwise: "No newsletter and contact form" wants the form. */
const FORM_LISTED = /^(?:forms?|formularz(?:a|y|ow)(?: kontaktow[a-z]*)?)$/;
const REFUSES = /^(|.*? )(?:(?:do not|don['’]?t|nie) (?:want|need|have|include|chce|chcemy|potrzebuj[a-z]*|ma|bedzie)|no need (?:for|of)|no|not|without|bez|brak) (.+)$/;
const FORM_UNNEEDED = new RegExp(`^(?:the )?${FORM} (?:(?:is|are|jest|sa) )?(?:not (?:needed|wanted|required|necessary)|unnecessary|niepotrzebn[a-z]*|zbedn[a-z]*|nie (?:jest )?potrzebn[a-z]*)$`);
/** A clause that takes back a "not needed" or keeps it to some visitors: "but nice to have", "For members, ...". */
const FORM_KEPT = /(?<![a-z])(?:nice to have|optional|welcome|opcjonaln[a-z]*|mile widzian[a-z]*|przyda(?:lby)? sie)(?![a-z])|^(?:only )?for [a-z]+$|^(?:tylko )?dla [a-z]+$/;
/** Words that ask for a form themselves; "contact" does so only where no form is refused. */
const ASKS_FORM = /(?<![a-z])(?:forms?|formularz[a-z]*|quotes?|zapytani[a-z]* ofertow[a-z]*)(?![a-z])/;
/**
 * True when a feature refuses the contact form and asks for no other one ("Contact but no form", "Kontakt bez mapy i formularza"):
 * the word "contact" alone brings a form, but here it names a page with the contact data. `said`: the restated feature.
 */
function refusesForm(said: string): boolean {
  let refused = false;
  const wanted = said.split(CLAUSE_BREAK).map((raw) => {
    const clause = normalizeText(raw);
    if (FORM_UNNEEDED.test(clause)) {
      refused = true;
      return "";
    }
    const [, before = "", things = ""] = REFUSES.exec(clause) ?? [undefined, clause];
    const [first = "", ...others] = things.split(/ (or|nor|and|lub|ani|i|oraz) (?:(?:no|bez) )?/);
    refused ||= ONLY_FORM.test(first) || others.some((thing, at) => at % 2 === 1 && (/^(?:and|i|oraz)$/.test(others[at - 1] ?? "") ? FORM_LISTED : ONLY_FORM).test(thing));
    return before;
  });
  return refused && !wanted.some((clause) => ASKS_FORM.test(clause) || FORM_KEPT.test(clause));
}

/** All capabilities across features, deduplicated, in CAPABILITIES order. */
export function collectCapabilities(
  features: NormalizedFeature[],
): Capability[] {
  return canonicalOrder(features.flatMap((feature) => feature.capabilities));
}

/** Multilingual wording that names more than one language ("No translations"),not one version ("No English version"). */
const WHOLE_MULTILINGUAL_TERMS = [
  ...CAPABILITY_KEYWORDS.multilingual.filter((term) => !ONE_LANGUAGE.test(term)),
  ...GENITIVE_TRANSLATION_TERMS,
];
/**
 * The whole site as the subject of "without" ("Simple company website without user accounts",
 * "Prosta strona firmowa bez logowania"). Polish "strona" is also a single page, so it counts only
 * on its own, with an adjective other than "główna"/"startowa" or with "dla"/"www", not with a noun
 * ("Strona produktu bez logowania").
 */
const WHOLE_SITE =
  /(?<![a-z0-9])(?:websites?|sites?|landing|witryn[a-z]*|stron[ay](?= (?:www|bez|dla|wizytowka|(?!glown|startow)[a-z]+(?:ow|n|sk|ck)[ay])(?![a-z0-9])))(?![a-z0-9])/;
/**
 * A part of the site, or access to it, as the subject ("Public section of the website without login",
 * "Browse the site without login", "Dostęp do strony bez logowania"): other parts may need a login.
 */
const SITE_PART =
  /(?<![a-z0-9])(?:sections?|parts?|areas?|zones?|subpages?|content|brows[a-z]*|visit[a-z]*|view[a-z]*|read[a-z]*|using|access[a-z]*|available|open|the (?:web)?site|sekcj[a-z]*|czesc[a-z]*|podstron[a-z]*|zakladk[a-z]*|tresc[a-z]*|dostep[a-z]*|przeglad[a-z]*|korzystan[a-z]*)(?![a-z0-9])/;

/** True when a feature that builds nothing is about the whole site: "without" says what the site lacks. */
function describesWholeSite(feature: NormalizedFeature): boolean {
  const text = normalizeText(feature.source);
  return (
    feature.excluded === true && WHOLE_SITE.test(text) && !SITE_PART.test(text)
  );
}

/** Capabilities a negation in a booking or shop feature waives as a manner ("Online booking, no payments"). */
export const MANNER_CAPABILITIES: ReadonlySet<Capability> = new Set([
  "payments",
  "user-accounts",
]);

/**
 * Capabilities the brief explicitly rules out: those a negation in any feature names ("No user
 * accounts", "Bez sklepu i płatności online", "Contact form, no newsletter"), taken from the negated
 * wording alone, so "No live chat - ask in our store" rules out the chat, not the shop. A bare shop
 * word counts as the shop ("No shop or payments" rules out e-commerce and payments), as it does for
 * the negation itself. Payments count only when named: "No e-commerce" rules out the shop, not a
 * donation form. Not ruled out:
 * - a part or qualifier of a capability (negatesWholeCapability): "No newsletter pop-ups", "No social
 *   login"; one place, day or audience ("No bookings on Sundays"); one provider ("No Stripe"); nor
 *   one language version ("No English version") for multilingual; nor one use of accounts or payments
 *   (CAPABILITY_PARTS: "No private messages", "No paid listings");
 * - a capability the same feature keeps, and a waived requirement or payment of a booking or shop
 *   feature ("Book without registration", "Rezerwacja online bez logowania", "Online booking, no
 *   payments"), and accounts any feature does without ("Contact form without login"; a separate
 *   clause, "Contact form, no user accounts", still rules them out, and so does a description of the
 *   whole site, "Simple website without user accounts"): the negation says how, not whether;
 * - translations of what the feature builds or describes ("Blog without translations", "Bez tłumaczeń
 *   bloga"): the rest of the site may still be multilingual.
 * In CAPABILITIES order, without duplicates.
 */
export function excludedCapabilities(
  features: readonly NormalizedFeature[],
): Capability[] {
  const coveredWords = remembered(capabilityWords);
  const capabilitiesOf = remembered(spanCapabilities);
  return canonicalOrder(
    features.flatMap((feature) => {
      const kept = new Set(feature.capabilities);
      const transaction = kept.has("booking") || kept.has("e-commerce");
      const { negatedSpans, said } = prepareFeature(feature.source);
      const form: Capability[] = kept.has("contact-form") || !refusesForm(said) ? [] : ["contact-form"];
      const wholeSite = negatedSpans.some(({ manner }) => manner) && describesWholeSite(feature);
      const refused = negatedSpans.filter((span) => negatesWholeCapability(span, coveredWords))
        .flatMap(({ words, manner }) => {
          const span = words.join(" ");
          const named = new Set(capabilitiesOf(span));
          if (containsTerm(span, GENITIVE_TRANSLATION_TERMS))
            named.add("multilingual");
          if (!containsTerm(span, WHOLE_MULTILINGUAL_TERMS))
            named.delete("multilingual");
          if (containsTerm(span, GENITIVE_ACCOUNT_TERMS))
            named.add("user-accounts");
          for (const [capability, parts] of CAPABILITY_PARTS) {
            if (containsTerm(span, parts) && !capabilitiesOf(removeTerms(span, parts)).has(capability))
              named.delete(capability);
          }
          const howOnly = manner && !wholeSite;
          if (howOnly) named.delete("user-accounts");
          if (howOnly || !feature.excluded) named.delete("multilingual");
          return [...named];
        })
        .filter(
          (capability) =>
            !kept.has(capability) &&
            !(transaction && MANNER_CAPABILITIES.has(capability)),
        );
      return [...form, ...refused];
    }),
  );
}
