/**
 * The pages, blocks and forms of the site (ADR-0009), from the features, the profile and the dependencies of the plan. No page
 * is guessed: each has its source, and usual pages that the brief does not name are only offered (sitePageGaps).
 */
import { titleIds, withDigest } from "../knowledge/identifiers.js";
import {
  isAboutWholeSite,
  isContactForm,
  isDonation,
  isNameElsewhere,
  isSold,
  isWayThere,
  legalTopics,
  listsDonations,
  namesContact,
  nameKey,
  namesHours,
  namesMedia,
  namesOf,
  namesUsual,
  postsTopic,
  saysOnly,
  startPageWish,
  statesOneLanguage,
  titleOfName,
  topicNamed,
} from "../knowledge/page-wording.js";
import {
  CAPABILITY_NEEDS,
  entryId,
  FORM_FIELDS,
  isTakenWord,
  LEGAL_DEPENDENCY,
  MAX_HEADER_ENTRIES,
  MAX_PAGE_VERSIONS,
  MAX_TITLE_LENGTH,
  pageVersions,
  topicPath,
  topicPlace,
  topicTitle,
  UNTITLED_BLOCKS,
  USUAL_PAGES,
  type TopicId,
} from "../knowledge/pages.js";
import { normalizeText } from "../knowledge/text.js";
import type { BlockKind, Capability, NormalizedFeature, PageType, PlannedBlock, PlannedPage, PlannedSite, ProjectProfile, RequirementGap, SiteSource } from "../types.js";
import { asksForFunction, normalizeFeatures, siteLanguages } from "./features.js";
import { wordingLanguages, type WordingLanguage } from "./locale.js";
import { readWish, refusesOnly, refusesPage } from "./refused-wishes.js";
import { plainWording } from "./unplanned.js";

export interface SiteInput {
  profile: ProjectProfile;
  features: readonly NormalizedFeature[];
  /** The language that each feature is written in (wordingLanguages), and so that of the title made from it. */
  wording: readonly WordingLanguage[];
  /** Ids of the dependencies of the plan. */
  dependencies: ReadonlySet<string>;
  /** The dependency on an outside system by the text of its feature. */
  systems: ReadonlyMap<string, string>;
}

/** What a page or a block is about: a known subject, or the wording of the feature at this position. */
type Subject = { topic: TopicId } | { feature: number };

interface DraftBlock {
  kind: BlockKind;
  subject: Subject | null;
  /** The feature whose words tell it from another block of the page with the same id; null when only one can have it. */
  feature: number | null;
  capability: Capability | null;
  sources: SiteSource[];
  purpose: keyof typeof FORM_FIELDS | null;
  needs: string[];
}
interface DraftPage {
  subject: Subject;
  type: PageType;
  parent: DraftPage | null;
  sources: SiteSource[];
  blocks: DraftBlock[];
}

const sameSource = (a: SiteSource, b: SiteSource): boolean => JSON.stringify(a) === JSON.stringify(b);
const addSources = (to: SiteSource[], sources: readonly SiteSource[]): void => {
  for (const source of sources) if (!to.some((other) => sameSource(other, source))) to.push(source);
};
const sameSubject = (a: Subject | null, b: Subject | null): boolean => JSON.stringify(a) === JSON.stringify(b);

interface Reading {
  /** What it was read from: a feature that is changed is read again. */
  of: Pick<NormalizedFeature, "source" | "excluded" | "standardPage">;
  refused: boolean;
  /** The words that the pages are read from and called by: those of the client, without what they refuse ("Offer, no FAQ"). */
  wanted: string;
  /** The known pages that the feature refuses, alone or beside something wanted. */
  refusedTopics: readonly TopicId[];
  /** What a wish for the start page puts there; undefined for any other wish. */
  start: { parts: readonly StartPart[]; onStart: boolean } | undefined;
}
/** One of the things that a wish for the start page lists ("Homepage: hero, services, contact"). */
interface StartPart {
  said: string;
  /** Those that the feature has as well: only they are planned. */
  capabilities: readonly Capability[];
  /** The known subject, unless a capability brings the part. */
  topic: TopicId | undefined;
  /** A bespoke function of a feature that is marked so. */
  bespoke: boolean;
}
function startOf(wanted: string, feature: NormalizedFeature): Reading["start"] {
  const wish = startPageWish(wanted);
  if (wish === undefined) return undefined;
  const parts = wish.parts.map((said): StartPart => {
    const capabilities = (normalizeFeatures([said])[0]?.capabilities ?? []).filter((capability) => feature.capabilities.includes(capability));
    const topic = capabilities.length > 0 ? undefined : topicNamed(said);
    return { said, capabilities, topic: topic === "home" ? undefined : topic, bespoke: feature.custom && capabilities.length === 0 && asksForFunction(said) };
  });
  // The one thing that a bespoke wish puts there is what is bespoke ("Members' lounge on the home page").
  const [one] = parts;
  if (feature.custom && one !== undefined && parts.length === 1 && one.topic === undefined) one.bespoke = true;
  return { parts, onStart: wish.onStart };
}
/** Read once for each feature: the plan, its check, the workflows and the report ask for it one after another. */
const readings = new WeakMap<NormalizedFeature, Reading>();
function readingOf(feature: NormalizedFeature): Reading {
  const known = readings.get(feature);
  const { source, excluded, standardPage } = feature;
  if (known?.of.source === source && known.of.excluded === excluded && known.of.standardPage === standardPage) return known;
  const said = plainWording(source);
  const wish = readWish(said);
  const refused = excluded === true || (standardPage && !statesLanguage(feature) && refusesPage(wish));
  const wanted = wish.wanted === "" || refused ? said : wish.wanted;
  const reading: Reading = { of: { source, excluded, standardPage }, refused, wanted, refusedTopics: wish.topics, start: refused || statesLanguage(feature) ? undefined : startOf(wanted, feature) };
  readings.set(feature, reading);
  return reading;
}
/** Whether the brief refuses a feature: as a whole, or as an ordinary page, which keeps its mark as a page (195). */
export const isRefused = (feature: NormalizedFeature): boolean => readingOf(feature).refused;
/**
 * The features with the marks of what is left of a bespoke one that begins with a refusal. "No calculator, but a price list" is an
 * ordinary page. "No app, only by phone" names nothing that a site has, so it is refused and asked about, as "No online booking,
 * only by phone" is. "No app; baking workshops" lists a wish of its own beside the refusal, which stays bespoke.
 */
export const settleRefusals = (features: readonly NormalizedFeature[]): NormalizedFeature[] =>
  features.map((feature) => {
    if (!feature.custom) return feature;
    const { source } = feature;
    const said = plainWording(source);
    const wish = readWish(said);
    const refused: NormalizedFeature = { source, capabilities: [], standardPage: false, custom: false, excluded: true };
    if (wish.wanted === "") return refusesOnly(said) ? refused : feature;
    if (!wish.instead || isAboutWholeSite(wish.wanted) || statesOneLanguage(said)) return feature;
    if (!refusesPage(wish)) return { source, capabilities: [], standardPage: true, custom: false };
    return asksForFunction(wish.wanted) || namesMedia(wish.wanted) ? feature : refused;
  });

/** The first letter of a title as a capital one; "eBike rental" and "iPhone repair" keep theirs. */
const capitalized = (title: string): string => title.replace(/^\p{Ll}(?!\p{Lu})/u, (letter) => letter.toUpperCase());
/** "English only" is no page: it says in which language the whole site is (176). */
export const statesLanguage = (feature: NormalizedFeature): boolean => feature.standardPage && siteLanguages([feature]).length > 0;

export function planSite({ profile, features, wording, dependencies, systems }: SiteInput): PlannedSite {
  const { locales } = profile;
  /** What the wishes for the start page list: each part has a wording of its own behind those of the features. */
  const listed = features.flatMap((feature, owner) => (readingOf(feature).start?.parts ?? []).map((part) => ({ ...part, owner })));
  const words = [...features.map((feature) => readingOf(feature).wanted), ...listed.map(({ said }) => said)];
  /** The feature that a wording belongs to. */
  const ownerOf = (at: number): number => listed[at - features.length]?.owner ?? at;
  const ids = titleIds(words, (slug) => isTakenWord(slug, locales));
  /** One feature for all that say the same, so that a wish that the brief repeats is one page: the shortest wording, whatever the order. */
  const firstSaying = ids.map((id) =>
    ids.reduce((best, other, at) => {
      const [now = "", next = ""] = [words[best], words[at]];
      return other === id && (ids[best] !== id || next.length < now.length || (next.length === now.length && next < now)) ? at : best;
    }, 0),
  );
  /** The wishes that name something of their own under a capability: positions, each wording once. */
  const special = (capability: Capability): number[] => [
    ...new Set(features.flatMap((feature, at) => (feature.capabilities.includes(capability) && !isRefused(feature) && readingOf(feature).start === undefined && !saysOnly(capability, words[at] ?? "") ? [firstSaying[at] ?? at] : []))),
  ];
  /**
   * The feature that tells a block from another one of its capability. A wording that says no more than the capability ("Online
   * booking") is no block beside the only one that does ("Table booking"), and such wordings together are one block.
   */
  const apart = (capability: Capability, feature: number | null): number | null => {
    if (feature !== null && !saysOnly(capability, words[feature] ?? "")) return feature;
    const others = special(capability);
    return others.length === 1 ? (others[0] ?? null) : null;
  };
  /** One page site: each part is a block of the start page, but for what needs an address of its own. */
  const single = profile.type === "landing-page";
  const shop = profile.capabilities.includes("e-commerce");
  const site: SiteSource = { from: "site" };

  const pages: DraftPage[] = [];
  const byKey = new Map<string, DraftPage>();
  const page = (subject: Subject, sources: readonly SiteSource[], type?: PageType): DraftPage => {
    const key = JSON.stringify(subject);
    const known = byKey.get(key);
    if (known) {
      addSources(known.sources, sources);
      return known;
    }
    const made: DraftPage = { subject, type: type ?? ("topic" in subject ? topicPlace(subject.topic).type : "content"), parent: null, sources: [...sources], blocks: [] };
    pages.push(made);
    byKey.set(key, made);
    return made;
  };
  const home = page({ topic: "home" }, [site]);
  /**
   * The brief refuses the contact page and asks for no contact itself: the hours, the address and the map that would bring the page
   * stand on the start page. Beside a wish for contact the page stays, because there the client contradicts himself.
   */
  const contactOnStart =
    features.some((feature) => readingOf(feature).refusedTopics.includes("contact")) &&
    !features.some((feature, at) => !isRefused(feature) && (feature.capabilities.includes("contact-form") ? isContactForm(words[at] ?? "") : namesOf("contact", words[at] ?? "").length > 0));
  /** While what a wish puts on the start page is planned. */
  let atStart = false;
  /** The page of a part that needs no address: the start page itself on a site of one page. */
  const place = (subject: Subject, sources: readonly SiteSource[], type?: PageType): DraftPage => {
    const onStart = single || atStart ? !("topic" in subject && topicPlace(subject.topic).type === "legal") : contactOnStart && sameSubject(subject, { topic: "contact" });
    if (!onStart) return page(subject, sources, type);
    addSources(home.sources, sources);
    return home;
  };
  const block = (on: DraftBlock[], kind: BlockKind, capability: Capability | null, sources: readonly SiteSource[], more: Partial<DraftBlock> = {}): void => {
    const made: DraftBlock = {
      kind, subject: null, feature: null, capability, sources: [...sources], purpose: null, ...more,
      needs: [...new Set([...(capability === null ? [] : CAPABILITY_NEEDS[capability]).filter((id) => dependencies.has(id)), ...(more.needs ?? [])])],
    };
    const same = on.find((other) => other.kind === kind && other.capability === capability && other.feature === made.feature && sameSubject(other.subject, made.subject));
    if (!same) return void on.push(made);
    addSources(same.sources, sources);
    for (const need of made.needs) if (!same.needs.includes(need)) same.needs.push(need);
  };
  block(home.blocks, "text", null, [site]);
  const everywhere: DraftBlock[] = [];

  /** A list with a page for each entry. It has an address also on a site of one page: its entries and further pages lie below it. */
  const collection = (topic: TopicId, list: BlockKind, one: BlockKind, capability: Capability, sources: readonly SiteSource[], needs: string[]): void => {
    const above = page({ topic }, sources);
    if (!pages.some(({ parent }) => parent === above)) pages.push({ subject: { topic }, type: "entry", parent: above, sources: [site], blocks: [] });
    block(above.blocks, list, capability, sources, { subject: { topic }, needs });
    for (const entry of pages) if (entry.parent === above) block(entry.blocks, one, capability, sources, { needs });
  };

  /**
   * The place of a payment is that of what is paid for: the shop's checkout, the booking, the donations, or a page of its own for
   * anything else that is sold ("Gift vouchers"). A mere way of paying ("Card payments") belongs to the checkout, and without a
   * shop to all the others.
   */
  const pay = (sources: readonly SiteSource[], needs: string[], feature: number | null, all: readonly Capability[]): void => {
    const said = feature === null ? "" : (words[feature] ?? "");
    const on = (topic: TopicId, where: DraftPage): void => block(where.blocks, "payment", "payments", sources, { subject: { topic }, needs });
    const donations = (): void => on("donations", place({ topic: "donations" }, sources));
    if (all.includes("e-commerce")) {
      on("payment", page({ topic: "checkout" }, sources));
      if (listsDonations(said)) donations();
    } else if (all.includes("booking")) on("payment", place({ topic: "booking" }, sources));
    else if (isDonation(said)) donations();
    else if (feature !== null && !saysOnly("payments", said) && (isSold(said) || !shop)) {
      block(place({ feature }, sources, "function").blocks, "payment", "payments", sources, { subject: { feature }, feature, needs });
    } else if (shop) on("payment", page({ topic: "checkout" }, sources));
    else {
      const paid = special("payments");
      for (const other of paid) pay(sources, needs, other, features[other]?.capabilities ?? []);
      if (profile.capabilities.includes("booking")) on("payment", place({ topic: "booking" }, sources));
      else if (paid.length === 0) on("payment", place({ topic: "payment" }, sources));
    }
  };

  const deliver = (capability: Capability, sources: readonly SiteSource[], feature: number | null, all: readonly Capability[]): void => {
    const said = feature === null ? "" : (words[feature] ?? "");
    const system = systems.get(feature === null ? "" : (features[ownerOf(feature)]?.source ?? ""));
    const needs = system === undefined ? [] : [system];
    const at = (topic: TopicId, kind: BlockKind, on = place({ topic }, sources), more: Partial<DraftBlock> = {}): void =>
      block(on.blocks, kind, capability, sources, { subject: { topic }, needs, ...more });
    /** The contact data beside a form or a map: the hours, and with a map the address or the word itself ("Address and map"). */
    const data = (): void => {
      if (namesHours(said) || (!all.includes("contact-form") && topicNamed(said) === "contact")) block(place({ topic: "contact" }, sources).blocks, "contact", null, sources, { subject: { topic: "contact" } });
    };
    const from: Record<Capability, () => void> = {
      "contact-form": () => {
        if (feature === null || isContactForm(said)) {
          // "Contact" and "Contact form" are one form; "Contact form for dealers" is another one.
          at("contact-form", "form", place({ topic: "contact" }, sources), { feature: feature === null || saysOnly(capability, said) ? null : feature, purpose: "enquiry" });
        } else block(place({ feature }, sources).blocks, "form", capability, sources, { subject: { feature }, feature, needs, purpose: "enquiry" });
        data();
      },
      // The start page is the one place that every site has; a waiting list is not called a newsletter.
      newsletter: () => {
        const subject: Subject = feature === null || normalizeText(said).includes("newsletter") ? { topic: "newsletter" } : { feature };
        addSources(home.sources, sources);
        block(home.blocks, "form", capability, sources, { subject, feature: "topic" in subject ? apart(capability, feature) : feature, needs, purpose: "sign-up" });
      },
      gallery: () => at("gallery", "gallery", undefined, { feature: apart(capability, feature) }),
      "file-downloads": () => at("downloads", "downloads", undefined, { feature: apart(capability, feature) }),
      maps: () => {
        data();
        if (feature === null || isWayThere(said)) {
          // One wish is one page when it names the contact ("Contact with the editors, directions").
          at("map", "map", feature !== null && all.includes("contact-form") && !isContactForm(said) && namesContact(said) ? place({ feature }, sources) : place({ topic: "contact" }, sources));
        } else block(place({ feature }, sources).blocks, "map", capability, sources, { subject: { feature }, feature, needs });
      },
      booking: () => at("booking", "booking", undefined, { feature: apart(capability, feature) }),
      search: () => at("search", "search", page({ topic: "search" }, sources), { feature: apart(capability, feature) }),
      blog: () => collection(postsTopic(said), "entries", "entry", capability, sources, needs),
      "e-commerce": () => {
        collection("shop", "products", "product", capability, sources, needs);
        at("cart", "cart", page({ topic: "cart" }, sources));
        at("checkout", "checkout", page({ topic: "checkout" }, sources), { purpose: "order" });
      },
      payments: () => {
        pay(sources, needs, feature, all);
        // The answer of the provider needs an address that it can lead back to.
        at("payment-result", "result", page({ topic: "payment-result" }, sources));
      },
      "user-accounts": () => {
        at("sign-in", "sign-in", page({ topic: "sign-in" }, sources));
        at("account", "account", page({ topic: "account" }, sources));
      },
      cms: () => block(everywhere, "editing", capability, sources, { needs }),
      multilingual: () => block(everywhere, "languages", capability, sources, { needs }),
      "live-chat": () => block(everywhere, "live-chat", capability, sources, { needs }),
      analytics: () => block(everywhere, "analytics", capability, sources, { needs }),
    };
    from[capability]();
  };

  /**
   * A wish for the start page: each thing that it lists is a block there, or a page where it names pages beside it ("Homepage and
   * contact"). What needs an address of its own, such as a list with its entries or a shop, keeps it. Parts that no rule knows are
   * asked about (startPageGap).
   */
  const compose = (position: number, whole: number, onStart: boolean, sources: readonly SiteSource[]): void => {
    const feature = features[position];
    if (feature === undefined) return;
    const parts = listed.flatMap((part, at) => (part.owner === position ? [{ ...part, at: firstSaying[features.length + at] ?? features.length + at }] : []));
    addSources(home.sources, sources);
    for (const capability of feature.capabilities) {
      const holding = parts.filter(({ capabilities }) => capabilities.includes(capability));
      atStart = onStart && ON_START_PAGE.has(capability);
      for (const { at, capabilities } of holding.length > 0 ? holding : [{ at: whole, capabilities: feature.capabilities }]) deliver(capability, sources, at, capabilities);
    }
    atStart = onStart;
    let bespoke = false;
    for (const { said, at, topic, bespoke: itself } of parts) {
      if (itself) block(place({ feature: at }, sources, "function").blocks, "custom", null, sources, { subject: { feature: at }, feature: at });
      else if (topic !== undefined) {
        block(place({ topic }, sources).blocks, topic === "contact" ? "contact" : "text", null, sources, { subject: { topic }, feature: topic === "contact" || namesOf(topic, said).length > 0 ? null : at });
      }
      bespoke ||= itself;
    }
    atStart = false;
    if (feature.custom && !bespoke) block(home.blocks, "custom", null, sources, { subject: { feature: whole }, feature: whole });
    if (feature.standardPage && !parts.some(({ topic }) => topic !== undefined)) block(home.blocks, "text", null, sources);
  };

  features.forEach((feature, position) => {
    if (isRefused(feature)) return;
    const index = firstSaying[position] ?? position;
    const sources: SiteSource[] = [{ from: "feature", feature: position }];
    if (statesLanguage(feature)) return addSources(home.sources, sources);
    const { start } = readingOf(feature);
    if (start !== undefined) return compose(position, index, start.onStart, sources);
    for (const capability of feature.capabilities) deliver(capability, sources, index, feature.capabilities);
    if (feature.capabilities.length > 0) return;
    const said = words[index] ?? "";
    const legal = legalTopics(said);
    for (const topic of legal) block(page({ topic }, sources).blocks, feature.custom ? "custom" : "text", null, sources, { subject: { topic }, feature: feature.custom ? index : null });
    if (legal.length > 0) return;
    if (isAboutWholeSite(said) || statesOneLanguage(plainWording(feature.source))) return block(everywhere, feature.custom ? "custom" : "text", null, sources, { subject: { feature: index }, feature: index });
    const topic = topicNamed(said);
    const subject: Subject = topic === undefined ? { feature: index } : { topic };
    const system = systems.get(feature.source);
    const kind = feature.custom ? "custom" : topic === "contact" ? "contact" : "text";
    block(place(subject, sources, feature.custom && topic === undefined ? "function" : undefined).blocks, kind, null, sources, {
      subject,
      // All wishes that only name the subject are one block ("O nas" and "About us"), and so are several contact features. Two other
      // texts on it are told apart by the words of the client, and so is a bespoke block, which has a kind of its own.
      feature: kind === "contact" || (kind === "text" && topic !== undefined && namesOf(topic, said).length > 0) ? null : index,
      needs: system === undefined ? [] : [system],
    });
  });
  const featured = new Set(features.flatMap(({ capabilities }) => capabilities));
  for (const capability of profile.capabilities) if (!featured.has(capability)) deliver(capability, [{ from: "capability", capability }], null, []);
  if (locales.length > 1) block(everywhere, "languages", profile.capabilities.includes("multilingual") ? "multilingual" : null, [site]);
  if (dependencies.has(LEGAL_DEPENDENCY)) {
    const legal: SiteSource[] = [{ from: "legal", dependency: LEGAL_DEPENDENCY }];
    const privacy = page({ topic: "privacy" }, legal);
    if (privacy.blocks.length === 0) block(privacy.blocks, "text", null, legal, { subject: { topic: "privacy" } });
  }

  // --- names and addresses --------------------------------------------------------------------------------------------
  const isIn = (feature: number, locale: string): boolean => locale.split("-")[0] === wording[ownerOf(feature)];
  /** The language of each side of a name in two languages ("O nas / About us"). */
  const isSideIn = (side: string, locale: string): boolean => locale.split("-")[0] === wordingLanguages([side], locales)[0];
  const own = (feature: number, locale: string): string | null => {
    const title = capitalized(words[feature] ?? "");
    return isIn(feature, locale) && title !== "" && title.length <= MAX_TITLE_LENGTH ? title : null;
  };
  /**
   * The client's own name of a known subject ("Projects" for "Our work"), when all wishes that are nothing but a name agree on it. Of
   * "Projects" and "Our projects" it is the shorter one, whatever stands first.
   */
  const ownName = (topic: TopicId, locale: string): string | undefined => {
    const said = words.flatMap((wish, at) => {
      const feature = features[ownerOf(at)];
      if (feature === undefined || isRefused(feature)) return [];
      const names = namesOf(topic, wish);
      return names.filter((name) => (names.length > 1 ? isSideIn(name, locale) : isIn(at, locale))).map((name) => titleOfName(topic, name));
    });
    const [name, ...others] = said.filter((title) => !isNameElsewhere(topic, title, locale)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    return name !== undefined && others.every((other) => nameKey(other) === nameKey(name)) ? capitalized(name) : undefined;
  };
  const titleOf = (subject: Subject | null, locale: string): string | null =>
    subject === null ? null : "topic" in subject ? (subject.topic === "home" ? undefined : ownName(subject.topic, locale)) ?? topicTitle(subject.topic, locale) : own(subject.feature, locale);
  const idOf = (subject: Subject): string => ("topic" in subject ? subject.topic : (ids[subject.feature] ?? "page"));
  const pathOf = (subject: Subject, locale: string): string => ("topic" in subject ? topicPath(subject.topic, locale) : idOf(subject));

  const repeats = (values: readonly string[]): ((value: string) => boolean) => {
    const count = new Map<string, number>();
    for (const value of values) count.set(value, (count.get(value) ?? 0) + 1);
    return (value) => (count.get(value) ?? 0) > 1;
  };
  /**
   * The ids with their suffix where something else has the same one, and with a digest of the words where the suffix gives the id
   * of a third one ("Introduction custom"). What stands for no feature keeps its id.
   */
  const distinct = (items: readonly { id: string; feature: number | null; suffix: string }[], taken: ReadonlySet<string>): string[] => {
    const twice = repeats(items.map(({ id }) => id));
    const suffixed = items.map(({ id, feature, suffix }) => (feature !== null && (twice(id) || taken.has(id)) ? `${id}-${suffix}` : id));
    const again = repeats(suffixed);
    return items.map(({ id, feature, suffix }, at) => {
      const now = suffixed[at] ?? id;
      return feature !== null && now !== id && (again(now) || taken.has(now)) ? withDigest(now, `${words[feature] ?? ""} ${suffix}`) : now;
    });
  };
  /**
   * What each block is called: its subject; the words of its feature where several blocks have one subject (two galleries);
   * and with its capability or kind at the end where the words do not tell them apart either. Never by the order.
   */
  const named = (drafts: readonly DraftBlock[], taken: ReadonlySet<string>): { draft: DraftBlock; subject: Subject | null; id: string }[] => {
    const plain = drafts.map(({ subject, kind }) => (subject === null ? (kind === "text" ? "introduction" : kind) : idOf(subject)));
    const shared = repeats(plain);
    const worded = drafts.map((draft, at) => {
      const id = plain[at] ?? draft.kind;
      return draft.feature !== null && shared(id) ? { draft, subject: { feature: draft.feature }, id: idOf({ feature: draft.feature }) } : { draft, subject: draft.subject, id };
    });
    const ids = distinct(worded.map(({ draft, id }) => ({ id, feature: draft.feature, suffix: draft.capability ?? draft.kind })), taken);
    return worded.map((block, at) => ({ ...block, id: ids[at] ?? block.id }));
  };
  const common = named(everywhere, new Set());
  const reserved = new Set(common.map(({ id }) => id));
  const ordered = inNavigationOrder(pages).map((draft) => ({ draft, blocks: named(draft.blocks, reserved) }));
  // A form is called as its block is; the ids of forms are unique in the whole site and not only on a page.
  const formId = (id: string, { kind }: DraftBlock): string => (kind === "checkout" ? "order" : id);
  const shown = ordered.flatMap(({ blocks }) => blocks.flatMap(({ draft, id }) => (draft.purpose === null ? [] : [{ draft, id: formId(id, draft), feature: draft.feature, suffix: draft.purpose }])));
  /** One wish is one form, also where it stands on the start page and on a page of its own. */
  const sameForm = (a: (typeof shown)[number], b: (typeof shown)[number]): boolean => a.id === b.id && a.feature === b.feature && a.suffix === b.suffix;
  const singleForms = shown.filter((form, at) => shown.findIndex((other) => sameForm(other, form)) === at);
  const formIds = distinct(singleForms, new Set());
  const formOf = new Map(shown.map((form) => [form.draft, formIds[singleForms.findIndex((other) => sameForm(other, form))] ?? form.id]));

  const forms: PlannedSite["forms"] = [];
  const finish = (blocks: ReturnType<typeof named>): PlannedBlock[] =>
    blocks.map(({ draft, subject, id }) => {
      const { kind, purpose, capability, sources, needs } = draft;
      const form = formOf.get(draft) ?? null;
      if (form !== null && purpose !== null && !forms.some(({ id: other }) => other === form)) forms.push({ id: form, purpose, fields: FORM_FIELDS[purpose].map((field) => ({ ...field })) });
      return {
        id,
        kind,
        topic: draft.subject !== null && "topic" in draft.subject ? draft.subject.topic : null,
        titles: UNTITLED_BLOCKS.includes(kind) ? [] : locales.map((locale) => ({ locale, title: titleOf(subject, locale) })),
        capability,
        sources,
        form,
        needs,
      };
    });
  const planned = ordered.map(({ draft, blocks }): PlannedPage => {
    const { subject, type, parent, sources } = draft;
    const entry = type === "entry";
    return {
      id: entry ? entryId(idOf(subject)) : idOf(subject),
      type,
      topic: "topic" in subject ? subject.topic : null,
      parent: parent === null ? null : idOf(parent.subject),
      navigation: navigationOf(draft),
      access: "public",
      sources,
      blocks: finish(blocks),
      versions: locales.map((locale) => ({ locale, path: `${pathOf(subject, locale)}${entry ? "/:entry" : ""}`, title: entry ? null : titleOf(subject, locale) })),
    };
  });
  return { pages: planned, everywhere: finish(common), forms };
}

const navigationOf = ({ subject, type }: DraftPage): PlannedPage["navigation"] => (type === "entry" ? "none" : "topic" in subject ? topicPlace(subject.topic).navigation : "primary");

/**
 * The start page, the pages of the menu as the client lists them, those that a control leads to, and those of the footer. The
 * contact page stands last in the menu, but never where the header has no room for it. An entry page follows its list.
 */
function inNavigationOrder(pages: readonly DraftPage[]): DraftPage[] {
  const top = pages.filter(({ parent }) => parent === null);
  const isContact = ({ subject }: DraftPage): boolean => "topic" in subject && subject.topic === "contact";
  const menu = top.filter((page) => navigationOf(page) === "primary" && !isContact(page));
  menu.splice(MAX_HEADER_ENTRIES - 1, 0, ...top.filter(isContact));
  const start = top.filter(({ type }) => type === "home");
  const others = top.filter((page) => navigationOf(page) === "none" && page.type !== "home");
  return [...start, ...menu, ...others, ...top.filter((page) => navigationOf(page) === "footer")].flatMap((page) => [page, ...pages.filter(({ parent }) => parent === page)]);
}

/** The functions that stand on the start page itself where a wish puts them there; the others need an address, or are on every page. */
const ON_START_PAGE: ReadonlySet<Capability> = new Set(["contact-form", "maps", "gallery", "file-downloads"]);

/** Names what the client wants on the start page and no rule knows: the plan has no block for it. */
function startPageGap(features: readonly NormalizedFeature[]): RequirementGap | undefined {
  const open = features.flatMap((feature) => (readingOf(feature).start?.parts ?? []).flatMap(({ said, capabilities, topic, bespoke }) => (capabilities.length > 0 || topic !== undefined || bespoke ? [] : [said])));
  if (open.length === 0) return undefined;
  const names = new Intl.ListFormat("en-GB").format([...new Set(open)].map((part) => `"${part}"`));
  return {
    id: "start-page-parts",
    field: "features",
    severity: "optional",
    question: `What should the start page show for ${names}: which texts, pictures or films, and is any of it something that visitors order, pay, fill in or log in to?`,
    assumption: `The plan has no section of its own on the start page for ${names}. What is wanted there is written into the features, and the plan is made again.`,
  };
}

/** One question that offers the usual pages the brief does not name, and a blocking one for a site that is too large. */
export function sitePageGaps(site: PlannedSite, profile: ProjectProfile, features: readonly NormalizedFeature[]): RequirementGap[] {
  const gaps: RequirementGap[] = [];
  const versions = pageVersions(site);
  if (versions > MAX_PAGE_VERSIONS) {
    const count = site.pages.filter(({ type }) => type !== "entry").length;
    gaps.push({
      id: "site-size",
      field: "features",
      severity: "blocking",
      question: `The site has ${count} pages in ${profile.locales.length} languages, which is ${versions} page versions; NEXORA builds and checks at most ${MAX_PAGE_VERSIONS}. Which pages or languages are left out, or which of the pages are entries of one list?`,
    });
  }
  const start = startPageGap(features);
  if (start !== undefined) gaps.push(start);
  const wanted = features.filter((feature) => !isRefused(feature)).map((feature) => readingOf(feature).wanted);
  const refused = new Set(features.flatMap((feature) => readingOf(feature).refusedTopics));
  const contact = site.pages.find(({ topic }) => topic === "contact");
  const onStart = site.pages.find(({ type }) => type === "home")?.blocks ?? [];
  /** A page "Contact" that holds only a map tells nobody how to reach the client. */
  const has = (topic: TopicId): boolean =>
    (topic === "contact" && contact !== undefined ? contact.blocks.some(({ kind }) => kind !== "map") : site.pages.some((page) => page.topic === topic)) ||
    // The start page itself may hold it ("Homepage: about us, services, contact").
    onStart.some((block) => block.topic === topic || (topic === "contact" && block.topic === "contact-form"));
  const missing = USUAL_PAGES[profile.type]
    .filter((usual) => !usual.some((topic) => has(topic) || refused.has(topic) || wanted.some((wording) => namesUsual(topic, wording))))
    .map(([topic]) => topic);
  if (missing.length > 0) {
    const names = new Intl.ListFormat("en-GB").format(missing.map((topic) => (topic === "contact" && contact !== undefined ? 'contact data beside the map on "Contact"' : `"${topicTitle(topic, "en") ?? topic}"`)));
    const only = site.pages.every(({ type }) => type === "home" || type === "legal");
    gaps.push({
      id: "usual-pages",
      field: "features",
      severity: only ? "important" : "optional",
      question: `${only ? "The brief names no page beside the start page. " : ""}Does the site also need ${names}? Such a site usually has ${missing.length === 1 ? "this" : "these"}, and the plan does not.`,
      assumption: `Only what the section "Pages" lists is built; ${names} ${missing.length === 1 ? "is" : "are"} not planned. What is wanted is written into the features and the plan is made again.`,
    });
  }
  return gaps;
}
