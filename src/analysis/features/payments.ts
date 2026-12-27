/**
 * Payment rules: donations of money, blood and goods, vouchers, bank details, paid access and membership, prices that are
 * only shown, and subscriptions.
 */
import { anyTerm, containsTerm, normalizeText } from "../../knowledge/text.js";
import { CAPABILITY_KEYWORDS, DONATION_TERMS, PAID_ACCESS_TERMS } from "./keywords.js";
import { beforeNegators, PRICE_LIST_TERMS } from "./words.js";

/** Blood and plasma donation ("Donate blood", "Bank krwi", "Krwiodawstwo"): a donation, but no payment. */
export const BLOOD_DONATION_CONTEXT = [
  "blood",
  "krew",
  "krwi",
  "krwia",
  "krwiodaw*",
  "plasma",
  "osocz*",
] as const;
/**
 * Giving blood or plasma itself ("Donate blood", "Book your blood donation online", "Register online
 * to donate plasma"): never a payment, even with online wording.
 */
const BLOOD_GIVING =
  /(?<![a-z0-9])(?:(?:donat|darowizn)\S*\s+(?:blood|plasma|krew|krwi|osocz\S*)|(?:blood|plasma)\s+donat\S*|give\s+blood)(?![a-z0-9])/;
/**
 * Blood donors as people ("Support blood donors", "Darowizny dla krwiodawców") and donor cards
 * ("Blood donor card", "Karta krwiodawcy"): no blood-donation context and no card payment.
 */
export const BLOOD_DONOR_PEOPLE =
  /(?<![a-z0-9])(?:blood\s+donors?|krwiodawc(?!z)\S*)(?![a-z0-9])/g;
/**
 * "Blood" that names no blood giving: blood cancers and diseases, blood-bike courier charities
 * ("Blood cancer charity - donate", "Blood bikes - donate", "Fundacja walki z rakiem krwi"): removed
 * before the blood-donation veto, like BLOOD_DONOR_PEOPLE.
 */
export const BLOOD_NON_GIVING =
  /(?<![a-z0-9])(?:blood\s+(?:cancer|disease|disorder|bike|biker)\S*|(?:rak|nowotwor|chorob|bialacz)\S*\s+krwi)(?![a-z0-9])/g;
const DONOR_CARD =
  /(?<![a-z0-9])(?:(?:donor|donation)\s+cards?|kart\S*\s+(?:honorow\S*\s+)?(?:krwio)?dawc\S*)(?![a-z0-9])/g;
/**
 * Supporting a cause with a donation ("Support blood donors - donate", "Wesprzyj krwiodawców
 * darowizną"): money, when the donation is not giving blood itself (see moneyDonation).
 */
const SUPPORT_TERMS = ["support*", "wesprzyj*", "wspier*", "wsparci*"] as const;
/** Online or card payment wording that keeps a money donation next to blood-donation wording. */
const ONLINE_DONATION_TERMS = [
  "online",
  "internet*",
  "by card",
  "credit card*",
  "debit card*",
  "karta platnicz*",
] as const;
/** Money wording that keeps payments next to blood-donation wording ("Donate money to the blood bank"). */
const MONEY_TERMS = [
  // Paying in ("Krwiodawstwo - wpłać darowiznę", "Krwiodawstwo - wpłaty kartą").
  "wplac*",
  "wplat*",
  "money",
  "pieniadz*",
  "pieniez*",
  "pieniedz*",
  "funds",
  "fundusz*",
  // Card payments (donor cards are removed first, see DONOR_CARD); no bare English "card" ("ID card").
  "with your card",
  "with a card",
  "with card",
  "card payment*",
  "card donation*",
  "payment card*",
  "karta",
  "karte",
  "karty",
  "kartami",
  "fundrais*",
  "blik",
  "payu",
  "przelewy24",
  "stripe",
  "paypal",
  "tpay",
  "checkout*",
] as const;

/** Food banks ("Donate to the food bank", "Bank żywności"). */
export const FOOD_BANK_TERMS = [
  "food bank*",
  "foodbank*",
  "bank zywnosci",
  "banku zywnosci",
  "banki zywnosci",
] as const;
/**
 * Goods given in kind to a food bank ("Food bank - donate food", "Bank żywności - zbiórka"): no
 * payment, unless money, card or online wording is named. The English bank name is removed first, so
 * "Donate to the food bank" stays a (money) donation; the Polish one names the food itself.
 */
export const IN_KIND_TERMS = [
  "food",
  "groceries",
  "grocery",
  "tinned",
  "canned",
  "zywnosc*",
  "jedzeni*",
  "produkt*",
  // Other goods, drop-offs and time ("Food bank - donate items", "Donate your time to the food bank").
  "item*",
  "essentials",
  "goods",
  "toiletr*",
  "drop off",
  "collection point*",
  "your time",
  "volunteer*",
  "wolontar*",
  "czas*",
] as const;
/** What an agency writes or places for others ("Paid content and social media services"), beside content that readers pay for. */
export const PAID_CONTENT_TERMS = ["paid content", "platne tresci", "platnych tresci"] as const;
export const AGENCY_TERMS = [
  // A blogger's label for advertising.
  ...["paid content disclosure*", "paid content disclaimer*", "paid content label", "oznaczen* platnych tresci", "oznaczani* platnych tresci"],
  ...["marketing*", "service", "services", "agency", "agencies", "creation", "campaign*", "strategy", "advertis*", "promotion*", "social media"],
  ...["uslug*", "agencj*", "tworzen*", "kampani*", "strategi*", "reklam*", "promocj*"],
] as const;
/** Notices that a newspaper prints ("Płatne ogłoszenia w gazecie - jak zlecić"): they are ordered at its office. */
export const PAID_NOTICE_TERMS = ["platne ogloszen*", "platnych ogloszen*", "paid ad*", "paid listing*", "paid notice*"] as const;
/** The newspaper as the only place named: "w gazecie i w internecie" and "na portalu i w gazecie" are paid online too. */
export const PRINTED =
  /(?<!(?:^| )(?:i|oraz|lub|albo|and|or) (?:also )?)(?<![a-z])(?:w (?:gazecie|redakcji|prasie|tygodniku|biurze ogloszen)|na lamach|in (?:the|our) (?:newspaper|paper)|in print|disclosure)(?![a-z])(?! (?:i|oraz|lub|albo|and|or)(?![a-z]))/;
/** Things given ("Darowizny rzeczowe dla schroniska"), unless money is named beside them ("Darowizny rzeczowe i finansowe"). */
export const GOODS_GIVEN_TERMS = [
  ...["darowizn* rzeczow*", "zbiork* rzeczow*", "rzeczow* zbiork*", "rzeczow* darowizn*"],
  ...["datek rzeczow*", "datki rzeczow*", "datkow rzeczow*", "donation* in kind", "in kind donation*"],
] as const;
export const MONEY_GIVEN_TERMS = [...MONEY_TERMS, ...ONLINE_DONATION_TERMS, "finansow*", "przelew*", "financial", "cash"] as const;

/**
 * Polish "subskrypcja"/"abonament"/"prenumerata" are usually paid subscriptions (payments); with
 * e-mail context ("Subskrypcja newslettera", "Email subscription") a subscription is a newsletter.
 * A subscription price list ("Cennik abonamentów") is a standard page.
 */
export const SUBSCRIPTION_TERMS = ["subskrypc*", "abonament*", "prenumerat*"] as const;
export const MAIL_SUBSCRIPTION_TERMS = [
  ...SUBSCRIPTION_TERMS,
  "subscription*",
  "subscribe*",
] as const;
export const MAIL_CONTEXT = [
  "newsletter*",
  "e mail*",
  "email*",
  "mail*",
  "mailing*",
  "powiadomien*",
  "notification*",
  "wiadomosc*",
] as const;
/** An offer of subscription packages ("Oferta abonamentów", "Abonament medyczny - pakiety") presents them like a price list. */
export const SUBSCRIPTION_OFFER_TERMS = [
  "offer",
  "offers",
  "ofert*",
  "package*",
  "pakiet*",
] as const;
/**
 * "Abonament internetowy" is an internet-access product (an ISP's offer), so its "internet" says
 * what is subscribed to, not that the subscription is bought online.
 */
export const INTERNET_SUBSCRIPTION =
  /(?<![a-z0-9])(?:subskrypc|abonament|prenumerat)\S*\s+internet\S*/g;

/**
 * Vouchers that the website does not sell: sold in store ("Gift cards available in store", "Bony
 * podarunkowe do kupienia w salonie"), accepted as payment ("We accept Multisport vouchers") or
 * given away as a discount ("Discount voucher for newsletter subscribers").
 */
export const OFFLINE_VOUCHER_CONTEXT = [
  "in store",
  "in our store",
  "in the store",
  "in shop",
  "in our shop",
  "in the shop",
  "in salon",
  "in our salon",
  "in the salon",
  "at the salon",
  "at reception",
  "at the reception",
  "at the counter",
  "at our counter",
  "front desk",
  "na miejscu",
  "w salonie",
  "w sklepie",
  "w lokalu",
  "w recepcji",
  "na recepcji",
  "stacjonarn*",
  "accept*",
  "akceptuj*",
  "przyjmujemy",
  "discount voucher*",
  "voucher rabatow*",
  "vouchery rabatow*",
  "bon rabatow*",
  "bony rabatow*",
] as const;

/** Online-payment wording that keeps payments next to bank-transfer or on-site payment wording. */
export const ONLINE_PAYMENT_TERMS = [
  "online",
  "internet*",
  "blik",
  "payu",
  "przelewy24",
  "stripe",
  "paypal",
  "tpay",
  "card*",
  "kart*",
  "checkout*",
] as const;

/**
 * Bank-transfer context: "Numer konta do darowizn" or "Bank account details" show a bank account
 * number on a page; neither the "konto"/"account" (user accounts) nor the donation (payments) needs
 * an online integration.
 */
export const BANK_TERMS = [
  // Bank-account phrases, no bare "bank*": a food bank ("Donate to the food bank", "Bank żywności")
  // takes donations like any charity.
  "bank account*",
  "bank details",
  "banking details",
  "konto bankow*",
  "konta bankow*",
  "kont bankow*",
  "koncie bankow*",
  "dane bankow*",
  "danych bankow*",
  "numer konta",
  "nr konta",
  "przelew",
  "przelewu",
  "przelewem",
  "przelewow",
  "bank transfer*",
  "wire transfer*",
  "numer rachunku",
  "nr rachunku",
  "rachunek bankow*",
  "rachunku bankow*",
  "iban",
  "swift",
] as const;
/**
 * A membership that costs money, so the site also takes payments. Dues that are paid need the website, with nothing but words of
 * paying before it and no other thing behind it ("paid at the club with online registration"); the plan asks about the rest.
 * Polish "członkostwo" counts only here.
 */
export const PAID_MEMBERSHIP = new RegExp(
  "(?<![a-z])(?:paid (?:[a-z]+ ){0,2}membership|(?:od)?platn[a-z]+ (?:[a-z]+ )?czlonkostw[a-z]*|" +
    "membership (?:[a-z]+ ){0,2}paid (?:(?:monthly|yearly|annually|in advance|by|with|via|through|on|in|at|the|our|a|and|or|club|reception|office|cash|card|direct|debit|bank|transfer) )*" +
    "(?:online|website|web site|app)(?=$| (?:\\||and|or|by|with|via|through|when|before|after|every|each|in|monthly|yearly|annually)(?![a-z])))",
);

export const PAID_ACCESS = anyTerm(PAID_ACCESS_TERMS);
const PRICES_ONLY = /^(?:(?:nasz|our|the) )?(?:cennik|ceny|price list|pricing|prices)$/;
/** "Płatne ogłoszenia, cennik": two things wanted. A dash says what the page is ("Płatne członkostwo - cennik"). */
export const PRICES_BESIDE = /[,;]\s*(?:(?:nasz|our|the)\s+)?(?:cennik|ceny|price list|pricing|prices)\s*(?=$|[,;.])/i;
/**
 * True when a prepared text is the price list of what is paid for ("Cennik płatnych ogłoszeń", "Paid membership plans"), so
 * nothing is paid on that page. A price list joined to it ("Paid listings with a price list") leaves the payment wanted.
 */
export function pricesOf(text: string, paid: RegExp, beside: boolean): boolean {
  return beforeNegators(text)
    .split(" | ")
    .some((clause) => {
      if (PRICES_ONLY.test(clause)) return !beside;
      const match = paid.exec(clause);
      if (!match) return false;
      const before = clause.slice(0, match.index);
      const [after = ""] = clause.slice(match.index + match[0].length).split(/ (?:with|and|to|for|z|ze|i|oraz|do|dla) /);
      return containsTerm(after, PRICE_LIST_TERMS) || (containsTerm(before, PRICE_LIST_TERMS) && !/ (?:with|and|z|ze|i|oraz) $/.test(before));
    });
}
export const NON_DONATION_PAYMENT_KEYWORDS = CAPABILITY_KEYWORDS.payments.filter(
  (term) => !(DONATION_TERMS as readonly string[]).includes(term),
);

/**
 * True when donation wording other than giving blood or plasma (BLOOD_GIVING) is present: "Donate
 * to our blood donation charity online", "Wesprzyj bank krwi darowizną online".
 */
function moneyDonation(
  feature: string,
  terms: readonly string[] = DONATION_TERMS,
): boolean {
  return containsTerm(
    normalizeText(feature).replace(new RegExp(BLOOD_GIVING.source, "g"), " "),
    terms,
  );
}

/**
 * True when money is clearly given next to blood-donation wording: money or card wording
 * (MONEY_TERMS, donor cards aside), a Polish "darowizna" (never blood), or online or support
 * wording with a donation that is not giving blood ("Support our blood drive with a donation").
 */
export function donatesMoney(feature: string): boolean {
  return (
    containsTerm(
      normalizeText(feature).replace(DONOR_CARD, " "),
      MONEY_TERMS,
    ) ||
    moneyDonation(feature, ["darowizn*"]) ||
    (containsTerm(feature, [...ONLINE_DONATION_TERMS, ...SUPPORT_TERMS]) &&
      moneyDonation(feature))
  );
}
