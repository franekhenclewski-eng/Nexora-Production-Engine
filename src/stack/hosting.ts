import type { ProjectBrief } from "../brief/schema.js";
import { hostId, KNOWN_HOSTS, type KnownHost } from "../knowledge/hosting.js";
import { nameReader, wordSet } from "../knowledge/names.js";
import { SITE_HOSTS } from "../knowledge/platforms.js";
import { normalizeText } from "../knowledge/text.js";

/** The hosting a client gives, read by the table of known hosts (src/knowledge/hosting.ts) and two short lists of words. */

/**
 * Words that add nothing to the name of a host. Not "our", "we want" and "with": beside "hosting" they may name another
 * one ("GitHub Pages, we want our hosting").
 */
export const HOSTING_WORDS = wordSet(
  "hosting hosted account konto on na w via by only tylko must use free darmowy pro hobby plan eu europe frankfurt region",
);
/** Server software and companies that sell several kinds of hosting: they add nothing beside a kind that runs a server. */
export const SERVER_WORDS = wordSet(
  "with php mysql mariadb postgresql python node.js docker linux ubuntu " +
    "ovh ovhcloud home.pl nazwa.pl az.pl lh.pl hetzner digitalocean contabo hostinger ionos",
);

const runsServer = ({ kind, runs }: KnownHost): boolean => kind === true && runs.length > 0;
const reader = (termsOf: (host: KnownHost) => readonly string[]): ((text: string) => string | null) =>
  nameReader(
    KNOWN_HOSTS.map((host) => ({
      id: hostId(host),
      terms: termsOf(host),
      ...(runsServer(host) && { beside: SERVER_WORDS }),
    })),
    HOSTING_WORDS,
  );

/** Id of the host a hosting text settles on; null for an unknown one, several, or a text that says more. */
export const readHost = reader(({ terms, ambiguousTerms = [] }) => [...terms, ...ambiguousTerms]);
/** The same for an entry that need not be about the hosting: only by a name that means nothing else. */
const readHostOnly = reader(({ terms }) => terms);

const siteHostTerm = nameReader(SITE_HOSTS.map(({ term }) => ({ id: term, terms: [term] })), HOSTING_WORDS);
/** The platform that only hosts what is built in it, when a text names it and nothing else ("Wix", "hosting Wix"). */
export function siteHostOf(text: string): (typeof SITE_HOSTS)[number] | undefined {
  const named = siteHostTerm(text);
  return SITE_HOSTS.find(({ term }) => term === named);
}

/** The whole texts (normalized) that give no hosting yet. */
export const NO_HOSTING: ReadonlySet<string> = new Set([
  ..."none|no|n a|tbd|unknown|any|undecided|not decided|not decided yet|not sure|to be decided|to be determined".split("|"),
  ..."no hosting|no hosting yet|no preference|brak|brak hostingu|nie wiem|jeszcze nie wiem|nie mamy".split("|"),
  ..."nie mamy hostingu|do ustalenia|dowolny|bez preferencji".split("|"),
]);

/** The hosting the client gives, the brief field it stands in and the id of the known host it settles on. */
export interface ClientHosting {
  text: string;
  field: "constraints.hosting" | "constraints.mustUse";
  hostId: string | null;
}

/**
 * constraints.hosting unless it only says that there is none yet, else the one entry of constraints.mustUse that is a
 * hosting and nothing else. A host in constraints.preferredStack ("Next.js on Vercel") is not read. Read by the stack and
 * the gaps alike.
 */
export function clientHosting(brief: ProjectBrief): ClientHosting | undefined {
  const { hosting, mustUse = [] } = brief.constraints ?? {};
  if (hosting !== undefined && !NO_HOSTING.has(normalizeText(hosting).replace(/\.$/, ""))) {
    return { text: hosting, field: "constraints.hosting", hostId: readHost(hosting) };
  }
  const [only, ...others] = mustUse
    .map((text) => ({ text, field: "constraints.mustUse" as const, hostId: readHostOnly(text) }))
    .filter((entry) => entry.hostId !== null);
  return others.length === 0 ? only : undefined;
}
