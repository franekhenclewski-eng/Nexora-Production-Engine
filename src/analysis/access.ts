/**
 * Who may see the site: what the features, the purpose and the notes of the brief say about it, as one reading for the profile,
 * the pages, the dependencies and the question to the client (ADR-0009, `access`). The words are in access-wording.ts.
 */
import type { ProjectBrief } from "../brief/schema.js";
import { startPageWish } from "../knowledge/page-wording.js";
import { containsTerm } from "../knowledge/text.js";
import { CAPABILITIES } from "../types.js";
import type { Capability, NormalizedFeature, RequirementGap, SiteIndexing } from "../types.js";
import { accessOf, leftOutOfSearch, namesOwnSearch, namesSite, namesWebThing, refusesIndexing, thingBehindDoor, trustsIn, type AccessWish, type Door } from "./access-wording.js";
import { asksForFunction, excludedCapabilities } from "./features.js";
import { wishOf } from "./page-languages.js";
import { LATER_TERMS, list, OTHER_SITE_TERMS, quote, sentences } from "./prose.js";

export interface SiteAccess {
  /** The door before the whole site. */
  site: Door | null;
  /** The doors before single features, by their text. */
  parts: ReadonlyMap<string, Door>;
  /** The features that close the whole site, by their text. */
  closing: ReadonlySet<string>;
  indexing: SiteIndexing;
  /** The wordings that close something, and those that may mean it, as the question names them: quoted, but a line of the notes only by its number. */
  read: readonly string[];
  doubtful: readonly string[];
  /** The wordings that keep search engines away from a part of the site only. */
  partlyListed: readonly string[];
  /** What a wording trusts in that keeps nobody out. */
  trusts: readonly ("link" | "network")[];
}
/** A site that the brief does not close. */
export const OPEN_SITE: SiteAccess = { site: null, parts: new Map(), closing: new Set(), indexing: "allowed", read: [], doubtful: [], partlyListed: [], trusts: [] };

export const stricter = (one: Door | null, other: Door | null): Door | null => (one === "accounts" || other === "accounts" ? "accounts" : (one ?? other));
/** The strictest door of the site; null when everybody may see everything. */
export const strictestDoor = ({ site, parts }: SiteAccess): Door | null => [...parts.values()].reduce<Door | null>(stricter, site);
export const needsAccounts = (access: SiteAccess): boolean => strictestDoor(access) === "accounts";
export const asksGuests = ({ site, parts }: SiteAccess): boolean => site === "guests" || [...parts.values()].includes("guests");

/** The door that a feature speaks of. A wish for the start page lists what is on it, so a door in it is no more than a question. */
function doorOf(feature: NormalizedFeature): AccessWish | undefined {
  const wish = accessOf(feature.source);
  return wish?.sure === true && startPageWish(wishOf(feature).wanted) !== undefined ? { ...wish, sure: false } : wish;
}

/** Whether a feature plainly speaks of a door, so that it closes something. */
export const surelyClosed = (feature: NormalizedFeature): boolean => doorOf(feature)?.sure === true;

/** "Not to be found by search engines" is no page: it says something about the whole site. */
export const statesIndexing = (feature: NormalizedFeature): boolean => feature.standardPage && refusesIndexing(feature.source) && accessOf(feature.source)?.sure !== true;
/** Whether a wording that closes the whole site also names something on it ("Intranet with documents and rotas"). */
export const namesMoreThanSite = ({ source, capabilities }: NormalizedFeature): boolean => namesWebThing(thingBehindDoor(source, capabilities));
/** "Members only" is no page either. */
export const closesSiteOnly = (feature: NormalizedFeature): boolean => {
  if (!feature.standardPage) return false;
  const wish = doorOf(feature);
  return wish?.sure === true && wish.scope === "site" && !namesMoreThanSite(feature);
};
/** Whether a part behind accounts holds something that neither the account nor its other capabilities bring ("Members only area with minutes"). */
export const namesMoreThanAccount = ({ source, capabilities }: NormalizedFeature): boolean => thingBehindDoor(source, capabilities) !== "";

/** A feature as the pages, the workflows and the dependencies take it, once it is known that it has this door. */
function behindDoor(feature: NormalizedFeature, door: Door, scope: AccessWish["scope"]): NormalizedFeature {
  const { source } = feature;
  const thing = thingBehindDoor(source, []);
  // A bespoke function keeps its workflow; buildPlan gives the profile the accounts for it. In doubt a part is one ("Quiz for members only").
  if (feature.custom && (asksForFunction(thing) || (scope === "part" && thing !== "" && !namesWebThing(thing)))) return feature;
  if (door === "accounts") {
    const capabilities = CAPABILITIES.filter((capability) => capability === "user-accounts" || feature.capabilities.includes(capability));
    return { source, capabilities, standardPage: false, custom: false };
  }
  return { source, capabilities: feature.capabilities, standardPage: feature.capabilities.length === 0, custom: false };
}
/** "Not in search engines" asks for no search on the site. */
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
  return [...purpose, ...notes].filter(({ sentence }) => !containsTerm(sentence, OTHER_SITE_TERMS) && !containsTerm(sentence, LATER_TERMS));
}

/**
 * Reads who may see the site and gives the features that this changes. In the purpose and the notes only a plain wish for the whole
 * site counts; one that may mean a part of it, or the client's house, is asked about.
 */
export function readAccess(brief: ProjectBrief, features: readonly NormalizedFeature[]): { access: SiteAccess; features: NormalizedFeature[] } {
  const read = new Set<string>();
  const doubtful = new Set<string>();
  const partlyListed = new Set<string>();
  const trusts = new Set<"link" | "network">();
  let indexing: SiteIndexing = "allowed";

  const doors = features.map((feature) => {
    const wish = doorOf(feature);
    if (wish === undefined || wish.sure) return wish;
    // What is refused needs no door, and an account is asked about by itself.
    if (feature.excluded !== true && !feature.capabilities.includes("user-accounts")) doubtful.add(quote(feature.source));
    return undefined;
  });
  const ruledOut = excludedCapabilities(features.filter((_, at) => doors[at]?.byRefusal !== true)).includes("user-accounts");
  /** One password needs no account, so it stands for the accounts that the brief rules out. */
  const possible = (door: Door, capabilities: readonly Capability[] = []): Door => {
    if (capabilities.includes("user-accounts")) return "accounts";
    return ruledOut ? "guests" : door;
  };

  let site: Door | null = null;
  const closing = new Set<string>();
  const own = new Map<string, Door>();
  for (const [at, { source, capabilities }] of features.entries()) {
    const wish = doors[at];
    if (wish === undefined) continue;
    const door = possible(wish.door, capabilities);
    read.add(quote(source));
    for (const trust of trustsIn(source)) trusts.add(trust);
    if (wish.scope === "site") {
      site = stricter(site, door);
      closing.add(source);
    } else own.set(source, door);
  }
  for (const { sentence, name } of proseOf(brief)) {
    const wish = accessOf(sentence);
    if (wish?.sure === true) {
      if (wish.scope === "site" && namesSite(sentence)) {
        site = stricter(site, possible(wish.door));
        read.add(name);
        for (const trust of trustsIn(sentence)) trusts.add(trust);
      } else doubtful.add(name);
    }
    const hidden = leftOutOfSearch(sentence);
    if (hidden === "site") indexing = "refused";
    else if (hidden === "part" && wish?.sure !== true) partlyListed.add(name);
  }

  const changed = features.map((feature, at) => {
    const { source } = feature;
    const wish = doors[at];
    const hidden = leftOutOfSearch(source);
    if (hidden === "site") indexing = "refused";
    else if (hidden === "part" && wish === undefined) partlyListed.add(quote(source));
    const door = wish && possible(wish.door, feature.capabilities);
    const behind = wish === undefined || door === undefined ? feature : behindDoor(feature, door, wish.scope);
    return hidden === undefined ? behind : withoutSearch(behind);
  });
  if (site !== null) indexing = "refused";
  /** A part never opens wider than the site around it. */
  const parts = new Map([...own].map(([source, door]) => [source, stricter(door, site === "accounts" ? site : null) ?? door]));
  // A part that is only kept out of the search engines is settled when the whole site is.
  const open = indexing === "refused" ? [] : [...partlyListed];
  return { access: { site, parts, closing, indexing, read: [...read], doubtful: [...doubtful], partlyListed: open, trusts: [...trusts] }, features: changed };
}

const TRUSTED = { link: "A secret link", network: "The network of the office" } as const;

/** The question who may see what, and what the plan takes until the client has answered. */
export function siteAccessGap({ site, parts, read, doubtful, partlyListed, trusts }: SiteAccess): RequirementGap | undefined {
  if (read.length + doubtful.length + partlyListed.length === 0) return undefined;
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
  for (const trust of trusts) questions.push(`${TRUSTED[trust]} alone protects nothing that is confidential: is a password meant as well?`);
  if (doubtful.length > 0) {
    questions.push(`Is ${list(doubtful)} meant for some people only, and if so, how do they get in?`);
    assumptions.push(
      site === null
        ? `Nothing is closed for ${list(doubtful)}: it is planned as every other page. Nothing confidential is put there until the client has answered.`
        : `${list(doubtful)} has no door of its own behind that of the site.`,
    );
  }
  if (partlyListed.length > 0) {
    questions.push(`Are search engines to leave out only what ${list(partlyListed)} names, or the whole site?`);
    assumptions.push(`Search engines may list the whole site, also what ${list(partlyListed)} names, until the client has answered.`);
  }
  return { id: "site-access", field: "features", severity: "important", question: questions.join(" "), assumption: assumptions.join(" ") };
}
