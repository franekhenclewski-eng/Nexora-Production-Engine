/**
 * Who may see the site: what the features, the purpose and the notes of the brief say about it, as one reading for the profile,
 * the pages, the dependencies and the question to the client (ADR-0009, `access`). The words are in access-wording.ts.
 */
import type { ProjectBrief } from "../brief/schema.js";
import { startPageWish } from "../knowledge/page-wording.js";
import { namesServerFeature } from "../knowledge/server-features.js";
import { containsTerm, withoutRefusals } from "../knowledge/text.js";
import { CAPABILITIES } from "../types.js";
import type { Capability, NormalizedFeature, RequirementGap, SiteIndexing } from "../types.js";
import { accessOf, asksToBeListed, chatOf, isAboutSearchOnly, leavesOutPlainly, leftOutOfSearch, namesAccount, namesHeldThing, namesOwnSearch, namesSite, namesWebThing, namesWhatIsClosed, saysOnly, PASSWORD_WORDS, thingBehindDoor, trustsIn, type AccessWish, type Door } from "./access-wording.js";
import { asksForFunction, excludedCapabilities } from "./features.js";
import { wishOf } from "./page-languages.js";
import { withoutPasswordValue } from "./password-value.js";
import { LATER_TERMS, list, OTHER_SITE_TERMS, quote, sentences } from "./prose.js";

/**
 * What a doubtful wording is, so that the assumption says what is true of it: a `page` as every other, a wish with an `account`
 * planned for it, a `function` with a page of its own and an account beside it, a sentence that is `said` about the site, or a door
 * for the time before the launch (`now`).
 */
export type Doubt = "page" | "account" | "function" | "said" | "now";
export interface SiteAccess {
  /** The door before the whole site. */
  site: Door | null;
  /** The doors before single features, by their text. */
  parts: ReadonlyMap<string, Door>;
  /** The functions that keep the account that their wording asks for ("Forum for residents, posting after login"). */
  accountsFor: readonly string[];
  /** The features that close the whole site, by their text. */
  closing: ReadonlySet<string>;
  indexing: SiteIndexing;
  /** The wordings that close something, and those that may mean it, as the question names them: quoted, but a line of the notes only by its number. */
  read: readonly string[];
  doubtful: readonly string[];
  doubts: ReadonlyMap<string, Doubt>;
  /** The wordings that close the whole site but for something that they leave open. */
  excepting: readonly string[];
  /** The wordings that keep search engines away from a part of the site only. */
  partlyListed: readonly string[];
  /** The wordings that keep search engines away from the whole site in words that may mean the opposite. */
  unlisted: readonly string[];
  /** The wordings that may only say how search engines treat the site today: it stays listed. */
  maybeListed: readonly string[];
  /** The closed parts whose title lacks what is taken for the password. */
  shortened: readonly string[];
  /** The closed parts that name a chat which stays on every page. */
  openChats: readonly string[];
  /** What a wording trusts in that keeps nobody out. */
  trusts: readonly ("link" | "network")[];
}
/** A site that the brief does not close. */
export const OPEN_SITE: SiteAccess = { site: null, parts: new Map(), accountsFor: [], closing: new Set(), indexing: "allowed", read: [], doubtful: [], doubts: new Map(), excepting: [], partlyListed: [], unlisted: [], maybeListed: [], shortened: [], openChats: [], trusts: [] };

export const stricter = (one: Door | null, other: Door | null): Door | null => (one === "accounts" || other === "accounts" ? "accounts" : (one ?? other));
/** The strictest door of the site; null when everybody may see everything. */
export const strictestDoor = ({ site, parts }: SiteAccess): Door | null => [...parts.values()].reduce<Door | null>(stricter, site);
export const needsAccounts = (access: SiteAccess): boolean => access.accountsFor.length > 0 || strictestDoor(access) === "accounts";
export const asksGuests = ({ site, parts }: SiteAccess): boolean => site === "guests" || [...parts.values()].includes("guests");

/** The door that a feature speaks of. A wish for the start page lists what is on it, so a door in it is no more than a question. */
function doorOf(feature: NormalizedFeature): AccessWish | undefined {
  const wish = accessOf(feature.source);
  return wish?.sure === true && startPageWish(wishOf(feature).wanted) !== undefined ? { ...wish, sure: false } : wish;
}

/** Whether a feature plainly speaks of a door, so that it closes something. */
export const surelyClosed = (feature: NormalizedFeature): boolean => doorOf(feature)?.sure === true;

const closesPart = (feature: NormalizedFeature): boolean => surelyClosed(feature) && doorOf(feature)?.scope === "part";
/** Whether a chat stands on the closed page of its wish, and not on every page: only where the wish limits the chat itself. */
export const closesChat = (feature: NormalizedFeature): boolean => feature.capabilities.includes("live-chat") && closesPart(feature) && chatOf(feature.source) === "closed";
/** A wording of the feature without the password that it gives away. A plain word is taken for one only on a page that a password closes. */
export const withoutPassword = (feature: NormalizedFeature, wording: string): string => {
  const door = doorOf(feature);
  return withoutPasswordValue(wording, door?.sure === true && door.door === "guests" ? PASSWORD_WORDS : undefined);
};

/** "Not to be found by search engines" is no page, and neither is "The site is hidden in Google": each says something about the whole site. */
export const statesIndexing = (feature: NormalizedFeature): boolean => feature.standardPage && isAboutSearchOnly(feature.source) && accessOf(feature.source)?.sure !== true;
/** Whether a wording that closes the whole site leaves something of it open ("Everything except the home page is for members only"). */
export const leavesSomethingOpen = ({ source }: NormalizedFeature): boolean => accessOf(source)?.excepting === true;
/** Whether a wording that closes the whole site also names something on it ("Intranet with documents and rotas"), and not something that it leaves open. */
export const namesMoreThanSite = (feature: NormalizedFeature): boolean => namesWebThing(thingBehindDoor(feature.source, feature.capabilities)) && !leavesSomethingOpen(feature);
/** "Members only" is no page either. */
export const closesSiteOnly = (feature: NormalizedFeature): boolean => {
  if (!feature.standardPage) return false;
  const wish = doorOf(feature);
  return wish?.sure === true && wish.scope === "site" && !namesMoreThanSite(feature);
};
/** Whether a part behind accounts holds something that neither the account nor its other capabilities bring ("Members only area with minutes"). */
export const namesMoreThanAccount = ({ source, capabilities }: NormalizedFeature): boolean => thingBehindDoor(source, capabilities) !== "";

/** A place where people order is a function also where "portal" and "orders" are the words of the door ("Order portal protected by a password"). */
const ORDERING_TERMS = ["order portal*", "ordering portal*", "ordering system*", "portal* zamowien*", "system* zamowien*", "panel* zamowien*"];
/** A link leads to one that stands elsewhere ("Link to the login of the ordering system"). */
const isOrdering = (source: string): boolean => containsTerm(source, ORDERING_TERMS) && !containsTerm(source, ["link*", "odnosnik*"]);
const namesFunction = (source: string, thing: string): boolean => asksForFunction(thing) || namesServerFeature(thing) || isOrdering(source);
/** A bespoke function keeps its workflow; buildPlan gives the profile the accounts for it. In doubt a part is one ("Quiz for members only"), and behind an `added` door always. */
function staysBespoke({ source, custom }: NormalizedFeature, { scope, added }: AccessWish): boolean {
  const thing = thingBehindDoor(source, []);
  return custom && (asksForFunction(thing) || (scope === "part" && (added === true || (thing !== "" && !namesWebThing(thing)))));
}
/** A feature as the pages, the workflows and the dependencies take it, once it is known that it has this door. */
function behindDoor(wanted: NormalizedFeature, door: Door, wish: AccessWish): NormalizedFeature {
  // One password brings no account ("Members only, no accounts").
  const feature = door === "guests" ? { ...wanted, capabilities: wanted.capabilities.filter((capability) => capability !== "user-accounts") } : wanted;
  const { source } = feature;
  if (staysBespoke(feature, wish)) return feature;
  // The words "for members only" alone gave it the account, which has a page of its own: the vote or the forum is still to be built.
  const byDoorOnly = wanted.capabilities.every((capability) => capability === "user-accounts") && !wanted.standardPage;
  if (byDoorOnly && namesFunction(source, thingBehindDoor(source, []))) return { source, capabilities: [], standardPage: false, custom: true };
  if (door === "accounts") {
    const capabilities = CAPABILITIES.filter((capability) => capability === "user-accounts" || feature.capabilities.includes(capability));
    return { source, capabilities, standardPage: false, custom: false };
  }
  return { source, capabilities: feature.capabilities, standardPage: feature.capabilities.length === 0, custom: false };
}
/** "No newsletter, voting for members only": the vote is a function to build, whether or not anything is closed for it. */
export const namesFunctionForSome = (source: string): boolean => saysOnly(source) && !namesAccount(source) && namesServerFeature(withoutRefusals(source));
/** "Quiz for everybody, prizes for members only" and "Forum, posting after login" close nothing, and their words give them an account: the quiz and the forum are still to be built. */
function keepsFunction(feature: NormalizedFeature): NormalizedFeature {
  const { source, capabilities, custom, standardPage, excluded } = feature;
  if (excluded === true || custom || standardPage || !capabilities.every((capability) => capability === "user-accounts")) return feature;
  // An account that sends alerts or keeps searches is an account; a forum, a vote, an order portal or what stands before the login ("Quiz, results after login") is more than that.
  const [first = ""] = source.split(/[,;:(]/);
  const isMore = namesServerFeature(withoutRefusals(source), false) || isOrdering(source) || (!namesAccount(first) && asksForFunction(thingBehindDoor(first, []))) || namesFunctionForSome(source);
  if (!isMore) return feature;
  return { source, capabilities: [], standardPage: false, custom: true };
}
/** "Not in search engines" and "Do not hide us from them" ask for no search on the site. */
function withoutSearch(feature: NormalizedFeature): NormalizedFeature {
  const { source, custom } = feature;
  const capabilities = feature.capabilities.filter((capability) => capability !== "search" || namesOwnSearch(source));
  if (custom && asksForFunction(thingBehindDoor(source, []))) return feature;
  return { source, capabilities, standardPage: capabilities.length === 0, custom: false };
}

/** What the purpose and the notes say, sentence by sentence, each with the name that the question gives it. */
function proseOf(brief: ProjectBrief): { sentence: string; name: string }[] {
  const purpose = sentences(brief.project.purpose).map((sentence) => ({ sentence, name: quote(sentence) }));
  // The notes may hold something private, so only the line is named (GF-0113).
  const notes = (brief.notes ?? "").split("\n").flatMap((line, at) => sentences(line).map((sentence) => ({ sentence, name: `line ${at + 1} of the notes` })));
  return [...purpose, ...notes].filter(({ sentence }) => (!containsTerm(sentence, OTHER_SITE_TERMS) || trustsIn(sentence).includes("link")) && !containsTerm(sentence, LATER_TERMS));
}

/**
 * Reads who may see the site and gives the features that this changes. In the purpose and the notes only a plain wish for the whole
 * site counts; one that may mean a part of it, or the client's house, is asked about, and so is an unsure one that names the site or a thing on it. The
 * audience and the goal say for whom the site is made, so even a plain wish there is only asked about.
 */
export function readAccess(brief: ProjectBrief, features: readonly NormalizedFeature[]): { access: SiteAccess; features: NormalizedFeature[] } {
  const read = new Set<string>();
  const doubts = new Map<string, Doubt>();
  const excepting = new Set<string>();
  const unlisted = new Set<string>();
  const partlyListed = new Set<string>();
  const maybeListed = new Set<string>();
  const trusts = new Set<"link" | "network">();
  let indexing: SiteIndexing = "allowed";

  const doors = features.map((feature) => {
    const wish = doorOf(feature);
    if (wish === undefined || wish.sure) return wish;
    const { source, capabilities, excluded } = feature;
    const account = capabilities.includes("user-accounts");
    // What is refused needs no door, unless it says for whom the rest is. An account is asked about by itself, but not what else it is to close.
    if (excluded === true ? saysOnly(source) : !account || namesWhatIsClosed(source) || capabilities.includes("live-chat")) doubts.set(quote(source), wish.forNow ? "now" : excluded === true || (capabilities.includes("live-chat") && !account) ? "said" : account ? "account" : "page");
    return undefined;
  });
  const ruledOut = doors.some((wish) => wish?.noAccount) || excludedCapabilities(features.filter((_, at) => doors[at]?.byRefusal !== true)).includes("user-accounts");
  /** One password needs no account, so it stands for the accounts that the brief rules out, unless a wish names an account as well. */
  const possible = ({ door, noAccount }: AccessWish, source = "", capabilities: readonly Capability[] = []): Door => {
    if (noAccount) return "guests";
    if (capabilities.includes("user-accounts") && (!ruledOut || namesAccount(source))) return "accounts";
    return ruledOut ? "guests" : door;
  };

  let site: Door | null = null;
  const closing = new Set<string>();
  const own = new Map<string, Door>();
  for (const [at, { source, capabilities }] of features.entries()) {
    const wish = doors[at];
    if (wish === undefined) continue;
    const door = possible(wish, source, capabilities);
    read.add(quote(source));
    if (wish.excepting) excepting.add(quote(source));
    for (const trust of trustsIn(source)) trusts.add(trust);
    if (wish.scope === "site") {
      site = stricter(site, door);
      closing.add(source);
    } else own.set(source, door);
  }
  const hasAccount = features.some(({ capabilities }) => capabilities.includes("user-accounts"));
  for (const { sentence, name } of proseOf(brief)) {
    const wish = accessOf(sentence);
    if (wish?.sure === true && wish.scope === "site" && namesSite(sentence)) {
      site = stricter(site, possible(wish));
      read.add(name);
      if (wish.excepting) excepting.add(name);
      for (const trust of trustsIn(sentence)) trusts.add(trust);
    } else if (wish !== undefined && (wish.sure || wish.ofHouse || ((namesSite(sentence) || namesHeldThing(sentence)) && (!hasAccount || namesWhatIsClosed(sentence))))) doubts.set(name, wish.forNow ? "now" : "said");
    const hidden = leftOutOfSearch(sentence);
    if (hidden === "site") {
      indexing = "refused";
      if (!leavesOutPlainly(sentence)) unlisted.add(name);
    } else if (hidden === "part" && wish?.sure !== true) partlyListed.add(name);
    else if (hidden === "maybe") maybeListed.add(name);
  }

  const accountsFor: string[] = [];
  const changed = features.map((feature, at) => {
    const { source } = feature;
    const wish = doors[at];
    const hidden = leftOutOfSearch(source);
    if (hidden === "site") {
      indexing = "refused";
      if (!leavesOutPlainly(source)) unlisted.add(quote(source));
    } else if (hidden === "part" && wish === undefined) partlyListed.add(quote(source));
    else if (hidden === "maybe") maybeListed.add(quote(source));
    const door = wish && possible(wish, source, feature.capabilities);
    // Who enters the house of the client is a text, and no function to build.
    const house = accessOf(source);
    const plain = feature.custom && house?.ofHouse && house.scope === "site" ? { source, capabilities: [], standardPage: true, custom: false } : keepsFunction(feature);
    const behind = wish === undefined || door === undefined ? plain : behindDoor(feature, door, wish);
    // A page behind an account has the account among its capabilities; a function has only its mark, so the account is kept here.
    if (behind.custom && (wish === undefined ? feature.capabilities.includes("user-accounts") : door === "accounts" && !staysBespoke(feature, wish))) accountsFor.push(source);
    // The function has a page now, and only the account is behind the sign-in.
    if (wish === undefined && behind !== feature && behind.custom) doubts.set(quote(source), "function");
    return hidden === undefined && !asksToBeListed(source) ? behind : withoutSearch(behind);
  });
  if (site !== null) indexing = "refused";
  else for (const text of [brief.audience.primary, brief.goals.primaryOutcome]) if (accessOf(text)?.sure === true || (saysOnly(text) && accessOf(text) !== undefined)) doubts.set(quote(text), "said");
  /** A part never opens wider than the site around it. */
  const parts = new Map([...own].map(([source, door]) => [source, stricter(door, site === "accounts" ? site : null) ?? door]));
  // A part that is only kept out of the search engines is settled when the whole site is.
  const [open, maybe] = indexing === "refused" ? [[], []] : [[...partlyListed], [...maybeListed]];
  const access: SiteAccess = {
    ...{ site, parts, accountsFor, closing, indexing, read: [...read], doubtful: [...doubts.keys()], doubts, excepting: [...excepting], partlyListed: open, maybeListed: maybe },
    ...{ unlisted: site === null ? [...unlisted] : [], shortened: features.flatMap((feature) => (doorOf(feature)?.sure && withoutPassword(feature, feature.source) !== feature.source ? [quote(feature.source)] : [])), openChats: site === null ? features.flatMap((feature) => (own.has(feature.source) && feature.capabilities.includes("live-chat") && !closesChat(feature) ? [quote(feature.source)] : [])) : [], trusts: [...trusts] },
  };
  return { access, features: changed };
}

const TRUSTED = { link: "A secret link", network: "The network of the office" } as const;

/** What is true of a doubtful wording until the client has answered. */
const OPEN_UNTIL_ANSWERED: Readonly<Record<Doubt, (wordings: string) => string>> = {
  page: (wordings) => `Nothing is closed for ${wordings}: it is planned as every other page.`,
  account: (wordings) => `An account is planned for ${wordings}, but it closes only its own page: everything else is open to everybody.`,
  function: (wordings) => `An account is planned for ${wordings}, but the page of the function itself is open to everybody.`,
  said: (wordings) => `Nothing is closed for ${wordings}: everybody can see the site.`,
  now: (wordings) => `The published site is open to everybody for ${wordings}: a door before the launch belongs to the test version.`,
};

/** The question who may see what, and what the plan takes until the client has answered. */
export function siteAccessGap({ site, parts, read, doubtful, doubts, excepting, partlyListed, unlisted, maybeListed, shortened, openChats, trusts }: SiteAccess): RequirementGap | undefined {
  if (read.length + doubtful.length + partlyListed.length + unlisted.length + maybeListed.length === 0) return undefined;
  const questions: string[] = [];
  const assumptions: string[] = [];
  const closed = "search engines do not list it, and only the sign-in and the legal pages are open. It needs a server.";
  if (site === "guests") {
    questions.push(`Who may see the site (${list(read)}): is one password for everybody enough, who gives it to them, and may it stay the same for good?`);
    assumptions.push(`The whole site is closed: one password that the client gives to the guests opens it, ${closed}`);
    const signedIn = [...parts].flatMap(([source, door]) => (door === "accounts" ? [quote(source)] : []));
    if (signedIn.length > 0) assumptions.push(`Behind it, ${list(signedIn)} also needs an account for each person.`);
  } else if (site === "accounts") {
    questions.push(`Who may see the site (${list(read)}): does each person sign in with an account of their own, and who opens and closes these accounts?`);
    assumptions.push(`The whole site is closed: only people with an account that the client opened see it, ${closed}`);
  } else if (read.length > 0) {
    const doors = new Set(parts.values());
    const how = [...(doors.has("guests") ? ["one password"] : []), ...(doors.has("accounts") ? ["an account for each person"] : [])].join(", or ");
    questions.push(`Who may see ${list(read)}: is one password enough, or does each person sign in, and is everything else open to everybody?`);
    assumptions.push(`Only what is quoted is closed (${how}); the rest of the site is open to everybody and may be found by search engines.`);
  }
  if (shortened.length > 0) {
    questions.push(`Does ${list(shortened)} give away the password itself, or is that word a part of the name?`);
    assumptions.push(`It is taken for the password, so the name of the page for ${list(shortened)} was shortened: no title and no address shows it.`);
  }
  if (openChats.length > 0) {
    questions.push(`Is the chat of ${list(openChats)} for the same people only, or for everybody?`);
    assumptions.push(`The chat of ${list(openChats)} stands on every page and is open to everybody until the client has answered.`);
  }
  if (excepting.length > 0) {
    questions.push(`Which pages does ${list(excepting)} leave open to everybody?`);
    assumptions.push(`What ${list(excepting)} leaves open is closed as well until the client has named these pages.`);
  }
  for (const trust of trusts) questions.push(`${TRUSTED[trust]} alone protects nothing that is confidential: is a password meant as well?`);
  if (doubtful.length > 0) {
    const of = (doubt: Doubt): string[] => doubtful.filter((name) => doubts.get(name) === doubt);
    const lasting = doubtful.filter((name) => doubts.get(name) !== "now");
    if (lasting.length > 0) questions.push(`Is ${list(lasting)} meant for some people only, and if so, how do they get in?`);
    if (of("now").length > 0) questions.push(`Is ${list(of("now"))} meant only for the time before the launch?`);
    if (site !== null) assumptions.push(`${list(doubtful)} has no door of its own behind that of the site.`);
    else {
      for (const doubt of ["page", "account", "function", "said", "now"] as const) if (of(doubt).length > 0) assumptions.push(OPEN_UNTIL_ANSWERED[doubt](list(of(doubt))));
      assumptions.push("Nothing confidential is put there until the client has answered.");
    }
  }
  if (partlyListed.length > 0) {
    questions.push(`Are search engines to leave out only what ${list(partlyListed)} names, or the whole site?`);
    assumptions.push(`Search engines may list the whole site, also what ${list(partlyListed)} names, until the client has answered.`);
  }
  if (unlisted.length > 0) {
    questions.push(`Are search engines really to leave out the whole site, as ${list(unlisted)} is read?`);
    assumptions.push(`Search engines leave out the whole site for ${list(unlisted)} until the client has answered.`);
  }
  if (maybeListed.length > 0) {
    questions.push(`Does ${list(maybeListed)} say how it is today, or are search engines to leave out the site or a part of it?`);
    assumptions.push(`Search engines may list the site for ${list(maybeListed)} until the client has answered.`);
  }
  return { id: "site-access", field: "features", severity: "important", question: questions.join(" "), assumption: assumptions.join(" ") };
}
