import type { ProjectBrief } from "../brief/schema.js";
import { hostId, hostRuns, KNOWN_HOSTS, type KnownHost } from "../knowledge/hosting.js";
import { containsTerm, NEGATORS, normalizeText, removeTerms } from "../knowledge/text.js";
import type { SiteRuntime } from "../types.js";

/** The hosting a client gives, read by the table of known hosts (src/knowledge/hosting.ts). */

/** Companies that sell several kinds of hosting: next to a kind they add nothing ("OVH VPS"), alone they are unknown. */
const COMPANIES = /(?<![a-z0-9])(?:ovh(?:cloud)?|home\.pl|nazwa\.pl|hetzner)(?![a-z0-9])/g;

/** Words (normalized) that add nothing to the hosts a text names. */
const PLAIN_WORDS =
  /(?<![a-z0-9])(?:(?:web )?hosting(?:u|iem)?|host|server|serwer(?:ze)?|account|konto|plan|free|tier|pro|the|a|an|our|nasz|client['’]s(?: own)?|klienta|own|on|at|in|na|w|or|lub|albo)(?![a-z0-9])|[^a-z0-9]/g;

/** Other services of a hosting company, for which a client may name it ("DNS at Cloudflare"). */
const OTHER_SERVICES = ["dns", "cdn", "domain*", "domen*", "proxy", "backup*"];

interface HostingText {
  /** Known hosts the text names, in KNOWN_HOSTS order. */
  hosts: KnownHost[];
  /** True when it says nothing else: only then is it certain what the client means. */
  plain: boolean;
  /** True when the hosts it names may not be the hosting: it refuses something, or names an unknown host or another service as well. */
  doubtful: boolean;
}

const termsOf = (host: KnownHost): string[] => [...host.terms, ...(host.ambiguousTerms ?? [])];

function readHosting(text: string): HostingText {
  const hosts: KnownHost[] = [];
  let rest = normalizeText(text);
  for (const host of KNOWN_HOSTS) {
    if (!containsTerm(rest, termsOf(host))) continue;
    hosts.push(host);
    rest = removeTerms(rest, termsOf(host));
  }
  const withoutCompanies = rest.replace(COMPANIES, " ");
  const doubtful =
    rest.split(/[^a-z0-9]+/).some((word) => NEGATORS.has(word)) ||
    (withoutCompanies !== rest && hosts.some((host) => host.kind !== true)) ||
    (containsTerm(rest, OTHER_SERVICES) && hosts.some((host) => !containsTerm(text, host.terms)));
  return { hosts, doubtful, plain: hosts.length > 0 && !doubtful && withoutCompanies.replace(PLAIN_WORDS, "") === "" };
}

/** True for a constraints.mustUse entry that is the hosting and nothing else, not by a name that may mean something else ("Cloudflare"). */
export function namesHosting(entry: string): boolean {
  const { hosts, plain } = readHosting(entry);
  const [host, ...others] = hosts;
  return plain && host !== undefined && others.length === 0 && containsTerm(entry, [...host.terms, "hosting"]);
}

/** The hosting the client gives, and the brief field it stands in. */
export interface ClientHosting {
  text: string;
  field: "constraints.hosting" | "constraints.mustUse";
}

/**
 * constraints.hosting, or the one host constraints.mustUse requires. Several ("Vercel", "Netlify") settle nothing:
 * the must-use-unplanned gap asks about them. Read by the stack and the gaps alike.
 */
export function clientHosting(brief: ProjectBrief): ClientHosting | undefined {
  const { hosting, mustUse = [] } = brief.constraints ?? {};
  if (hosting !== undefined) return { text: hosting, field: "constraints.hosting" };
  const [entry, ...others] = mustUse.filter(namesHosting);
  return entry === undefined || others.length > 0 ? undefined : { text: entry, field: "constraints.mustUse" };
}

/** Id of the one known host the client's hosting names; null for an unknown one, several, or a doubtful text. */
export function clientHostId(hosting: ClientHosting | undefined): string | null {
  if (hosting === undefined) return null;
  const { hosts, doubtful } = readHosting(hosting.text);
  const [host, ...others] = hosts;
  return host === undefined || others.length > 0 || doubtful ? null : hostId(host);
}

export type HostingFit =
  | { fit: "runs" | "unclear" }
  /** `hosts` are the ones the client names, none of which runs it. */
  | { fit: "cannot-run"; hosts: readonly KnownHost[] };

/**
 * Whether the client's hosting runs a site (hostRuns), read from its text. Static files run anywhere, also on a host the
 * engine does not know. "cannot-run" only when the text is plain and every host it names certainly does not; one that
 * does settles it unless the text says more and names another that does not ("Vercel now, later GitHub Pages").
 */
export function hostingFit(hosting: ClientHosting, runtime: SiteRuntime, language: string | null): HostingFit {
  if (runtime === "static") return { fit: "runs" };
  const { hosts, plain, doubtful } = readHosting(hosting.text);
  if (doubtful) return { fit: "unclear" };
  const answers = hosts.map((host) => hostRuns(hostId(host), runtime, language));
  if (answers.includes("yes") && (plain || !answers.includes("no"))) return { fit: "runs" };
  return plain && answers.every((answer) => answer === "no") ? { fit: "cannot-run", hosts } : { fit: "unclear" };
}
