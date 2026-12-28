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
  isNameOf,
  isSold,
  isWayThere,
  legalTopics,
  listsDonations,
  namesContact,
  namesHours,
  namesUsual,
  onlyRefuses,
  postsTopic,
  refusedTopics,
  saysOnly,
  topicNamed,
  withoutEndMark,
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
import { siteLanguages } from "./features.js";
import type { WordingLanguage } from "./locale.js";
import { leadingPage, pageLanguagesGap, pageLocales, pageOfVersion, sourcesOf, subjectWording } from "./page-languages.js";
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

/** Whether the brief refuses a feature: as a whole, or as an ordinary page, which keeps its mark as a page (195). */
export const isRefused = (feature: NormalizedFeature): boolean => feature.excluded === true || (feature.standardPage && onlyRefuses(plainWording(feature.source)));
/** "English only" is no page: it says in which language the whole site is (176). */
export const statesLanguage = (feature: NormalizedFeature): boolean => feature.standardPage && siteLanguages([feature]).length > 0;

export function planSite({ profile, features, wording, dependencies, systems }: SiteInput): PlannedSite {
  const { locales } = profile;
  const words = features.map(subjectWording);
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
    ...new Set(features.flatMap((feature, at) => (feature.capabilities.includes(capability) && !isRefused(feature) && !saysOnly(capability, words[at] ?? "") ? [firstSaying[at] ?? at] : []))),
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
  /** The page of a part that needs no address: the start page itself on a site of one page. */
  const place = (subject: Subject, sources: readonly SiteSource[], type?: PageType): DraftPage => {
    if (!single || ("topic" in subject && topicPlace(subject.topic).type === "legal")) return page(subject, sources, type);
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
    const system = systems.get(feature === null ? "" : (features[feature]?.source ?? ""));
    const needs = system === undefined ? [] : [system];
    const at = (topic: TopicId, kind: BlockKind, on = place({ topic }, sources), more: Partial<DraftBlock> = {}): void =>
      block(on.blocks, kind, capability, sources, { subject: { topic }, needs, ...more });
    const hours = (): void => {
      if (namesHours(said)) block(place({ topic: "contact" }, sources).blocks, "contact", null, sources, { subject: { topic: "contact" } });
    };
    const from: Record<Capability, () => void> = {
      "contact-form": () => {
        if (feature === null || isContactForm(said)) {
          // "Contact" and "Contact form" are one form; "Contact form for dealers" is another one.
          at("contact-form", "form", place({ topic: "contact" }, sources), { feature: feature === null || saysOnly(capability, said) ? null : feature, purpose: "enquiry" });
        } else block(place({ feature }, sources).blocks, "form", capability, sources, { subject: { feature }, feature, needs, purpose: "enquiry" });
        hours();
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
        hours();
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

  features.forEach((feature, position) => {
    if (isRefused(feature)) return;
    const index = firstSaying[position] ?? position;
    const sources: SiteSource[] = [{ from: "feature", feature: position }];
    if (statesLanguage(feature)) return addSources(home.sources, sources);
    for (const capability of feature.capabilities) deliver(capability, sources, index, feature.capabilities);
    if (feature.capabilities.length > 0 && pageOfVersion(feature) === undefined) return;
    const said = words[index] ?? "";
    const legal = legalTopics(said);
    for (const topic of legal) block(page({ topic }, sources).blocks, feature.custom ? "custom" : "text", null, sources, { subject: { topic }, feature: index });
    if (legal.length > 0) return;
    if (isAboutWholeSite(said)) return block(everywhere, feature.custom ? "custom" : "text", null, sources, { subject: { feature: index }, feature: index });
    const topic = topicNamed(said);
    if (topic === "home") {
      // The start page is there already: the feature is one more reason for it, and a bespoke one a block of its own.
      block(home.blocks, feature.custom ? "custom" : "text", null, sources, feature.custom ? { subject: { feature: index }, feature: index } : {});
      return addSources(home.sources, sources);
    }
    const subject: Subject = topic === undefined ? { feature: index } : { topic };
    const system = systems.get(feature.source);
    const kind = feature.custom ? "custom" : topic === "contact" ? "contact" : "text";
    block(place(subject, sources, feature.custom && topic === undefined ? "function" : undefined).blocks, kind, null, sources, {
      subject,
      // Several contact features are one block; two texts on one subject are told apart by the words of the client.
      feature: kind === "contact" ? null : index,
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
  const isIn = (feature: number, locale: string): boolean => locale.split("-")[0] === wording[feature];
  const own = (feature: number, locale: string): string | null => {
    const title = words[feature] ?? "";
    return isIn(feature, locale) && title !== "" && title.length <= MAX_TITLE_LENGTH ? title : null;
  };
  /** The client's own name of a known subject ("Projects" for "Our work"), when all wishes that are nothing but a name agree on it. */
  const ownName = (topic: TopicId, locale: string): string | undefined => {
    const said = words.filter((word, at) => isNameOf(topic, word) && isIn(at, locale) && features[at] !== undefined && !isRefused(features[at]) && !isNameElsewhere(topic, word, locale));
    const [name = "", ...others] = said.map(withoutEndMark);
    return name !== "" && others.every((other) => normalizeText(other) === normalizeText(name)) ? name.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()) : undefined;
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
  const formIds = distinct(shown, new Set());
  const formOf = new Map(shown.map(({ draft, id }, at) => [draft, formIds[at] ?? id]));

  const forms: PlannedSite["forms"] = [];
  const finish = (blocks: ReturnType<typeof named>, spoken: readonly string[]): PlannedBlock[] =>
    blocks.map(({ draft, subject, id }) => {
      const { kind, purpose, capability, sources, needs } = draft;
      const form = formOf.get(draft) ?? null;
      if (form !== null && purpose !== null) forms.push({ id: form, purpose, fields: FORM_FIELDS[purpose].map((field) => ({ ...field })) });
      return {
        id,
        kind,
        topic: draft.subject !== null && "topic" in draft.subject ? draft.subject.topic : null,
        titles: UNTITLED_BLOCKS.includes(kind) ? [] : spoken.map((locale) => ({ locale, title: titleOf(subject, locale) })),
        capability,
        sources,
        form,
        needs,
      };
    });
  const planned = ordered.map(({ draft, blocks }): PlannedPage => {
    const { subject, type, parent, sources } = draft;
    const entry = type === "entry";
    const leading = leadingPage(draft, "topic" in subject ? subject.topic : null, parent, byKey.get(JSON.stringify({ topic: "shop" })));
    const spoken = pageLocales(leading.type, sourcesOf(leading), features, locales);
    return {
      id: entry ? entryId(idOf(subject)) : idOf(subject),
      type,
      topic: "topic" in subject ? subject.topic : null,
      parent: parent === null ? null : idOf(parent.subject),
      navigation: navigationOf(draft),
      access: "public",
      sources,
      blocks: finish(blocks, spoken),
      versions: spoken.map((locale) => ({ locale, path: `${pathOf(subject, locale)}${entry ? "/:entry" : ""}`, title: entry ? null : titleOf(subject, locale) })),
    };
  });
  return { pages: planned, everywhere: finish(common, locales), forms };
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

/** The questions about the pages: those the brief does not name, those without every language, and a blocking one for a site that is too large. */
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
  const languages = pageLanguagesGap(site.pages, features, profile.locales);
  if (languages !== undefined) gaps.push(languages);
  const wanted = features.filter((feature) => !isRefused(feature)).map(subjectWording);
  const refused = new Set(features.filter(isRefused).flatMap(({ source }) => refusedTopics(plainWording(source))));
  const contact = site.pages.find(({ topic }) => topic === "contact");
  /** A page "Contact" that holds only a map tells nobody how to reach the client. */
  const has = (topic: TopicId): boolean =>
    topic === "contact" && contact !== undefined ? contact.blocks.some(({ kind }) => kind === "contact" || kind === "form") : site.pages.some((page) => page.topic === topic);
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
