import type { ProjectBrief } from "../brief/schema.js";
import { hostId, hostRuns, KNOWN_HOSTS, type KnownHost } from "../knowledge/hosting.js";
import { anyTerm, cachedTerm, containsTerm, normalizeText } from "../knowledge/text.js";
import type { SiteRuntime } from "../types.js";

/**
 * The hosting a client gives, read by the table of known hosts (src/knowledge/hosting.ts). A text settles on a host only
 * when every other word of it is known to add nothing (HARMLESS). Any other word ("anything but Netlify", "DNS at
 * Cloudflare", "Vercel?") leaves it open, so a word missing there costs a question, never a wrong host.
 */

/** Companies that sell several kinds of hosting: next to a kind they add nothing ("OVH VPS"), alone they are unknown. */
const COMPANIES =
  /(?<![a-z0-9])(?:ovh(?:cloud)?|home\.pl|nazwa\.pl|az\.pl|lh\.pl|cyber ?folks|hetzner|digitalocean|contabo|hostinger|ionos)(?![a-z0-9])/g;

/** Words and signs (normalized) that add nothing to the host a text names. */
const HARMLESS =
  /(?<![a-z0-9])(?:(?:web )?hosting(?:u|iem)?|hosted|host|server|serwer(?:a|em|ze)?|cloud|managed|account|konto|koncie|plan|free|tier|pro|region|eu|europe|frankfurt|the|a|an|our|nasz(?:ym)?|client['’]s|klienta|own|only|tylko|on|at|in|with|by|na|w|u)(?![a-z0-9])|[\s.:()'"’–—]/g;

/** Between alternatives. A comma or a semicolon separates them as well, but may also add a detail ("AWS, Frankfurt"). */
const CHOICE = /(?<![a-z0-9])(?:or|lub|albo)(?![a-z0-9])/;

interface HostingText {
  /** The known hosts it names: more than one when it offers alternatives or names hosts that do not belong together. */
  hosts: KnownHost[];
  /** The companies it names (COMPANIES). */
  companies: string[];
  /** True when it says nothing else: only then is it certain what the client means. */
  plain: boolean;
}

const termsOf = (host: KnownHost): string[] => [...host.terms, ...(host.ambiguousTerms ?? [])];

/** Matches where any known host is named: most alternatives of a long text name none. */
const ANY_HOST = anyTerm(KNOWN_HOSTS.flatMap(termsOf));

/** `text` without a keyword; a stem ("vercel*") goes with its ending. */
const without = (text: string, term: string): string =>
  text.replace(new RegExp(`${cachedTerm(term).source}${term.endsWith("*") ? "[a-z0-9]*" : ""}`, "g"), " ");

/**
 * The hosts of one alternative, and its other words. One that runs anything only says where a narrower one before it in
 * the table stands ("S3 on AWS", "Docker na VPS"), unless both are companies.
 */
function readAlternative(text: string): { hosts: KnownHost[]; rest: string } {
  if (!ANY_HOST.test(text)) return { hosts: [], rest: text };
  const named: KnownHost[] = [];
  let rest = text;
  for (const host of KNOWN_HOSTS) {
    if (!containsTerm(rest, termsOf(host))) continue;
    named.push(host);
    rest = termsOf(host).reduce(without, rest);
  }
  const narrower = (host: KnownHost): boolean => host.runs !== "any" || host.kind === true;
  return { hosts: named.filter((host, at) => host.runs !== "any" || !named.slice(0, at).some(narrower)), rest };
}

function readHosting(text: string): HostingText {
  const choices = normalizeText(text.replaceAll("/", " or "))
    .split(CHOICE)
    .map((choice) => choice.split(/[,;]/).map(readAlternative));
  const hosts = [...new Set(choices.flat().flatMap((alternative) => alternative.hosts))];
  const rest = choices.flat().map((alternative) => alternative.rest).join(" ");
  const others = hosts.every((host) => host.kind === true) ? rest.replace(COMPANIES, " ") : rest;
  return {
    hosts,
    companies: rest.match(COMPANIES) ?? [],
    plain: choices.every((choice) => choice.some((alternative) => alternative.hosts.length > 0)) && others.replace(HARMLESS, "") === "",
  };
}

/** The one host a text settles on. */
function settledHost(text: string): KnownHost | undefined {
  const { hosts, plain } = readHosting(text);
  return plain && hosts.length === 1 ? hosts[0] : undefined;
}

/** True for a constraints.mustUse entry that is the hosting and nothing else, not by a name that may mean something else ("Cloudflare"). */
export function namesHosting(entry: string): boolean {
  const host = settledHost(entry);
  return host !== undefined && containsTerm(entry, [...host.terms, "hosting*"]);
}

/** True for a constraints.mustUse entry that is the given hosting in other words, and names no company it lacks. */
export function repeatsHosting(entry: string, hosting: string): boolean {
  const { companies } = readHosting(hosting);
  return (
    namesHosting(entry) &&
    settledHost(entry) === settledHost(hosting) &&
    readHosting(entry).companies.every((company) => companies.includes(company))
  );
}

/** The hosting the client gives, and the brief field it stands in. */
export interface ClientHosting {
  text: string;
  field: "constraints.hosting" | "constraints.mustUse";
}

/**
 * constraints.hosting, or the one host constraints.mustUse requires, in the entry that names its company as well ("VPS",
 * "OVH VPS"). Several ("Vercel", "Netlify") settle nothing: the must-use-unplanned gap asks about them. A host in
 * constraints.preferredStack ("Next.js on Vercel") is not read. Read by the stack and the gaps alike.
 */
export function clientHosting(brief: ProjectBrief): ClientHosting | undefined {
  const { hosting, mustUse = [] } = brief.constraints ?? {};
  if (hosting !== undefined) return { text: hosting, field: "constraints.hosting" };
  const entries = mustUse.filter(namesHosting);
  const text = entries.find((entry) => readHosting(entry).companies.length > 0) ?? entries[0];
  if (text === undefined || !entries.every((entry) => repeatsHosting(entry, text))) return undefined;
  return { text, field: "constraints.mustUse" };
}

/** Id of the one known host the client's hosting settles on; null for an unknown one, several, or a text that says more. */
export function clientHostId(hosting: ClientHosting | undefined): string | null {
  const host = hosting && settledHost(hosting.text);
  return host === undefined ? null : hostId(host);
}

export type HostingFit =
  /** "unsettled": the text names known hosts and settles on none. */
  | { fit: "runs" | "unclear" | "unsettled" }
  /** `hosts` are the ones the client names, none of which runs it. */
  | { fit: "cannot-run"; hosts: readonly KnownHost[] };

/**
 * Whether the client's hosting runs a site (hostRuns), read from its text. "cannot-run" only when the text is plain and
 * every host it names certainly does not. Static files run anywhere, also on a host the engine does not know.
 */
export function hostingFit(hosting: ClientHosting, runtime: SiteRuntime, language: string | null): HostingFit {
  const { hosts, plain } = readHosting(hosting.text);
  if (hosts.length === 0) return { fit: runtime === "static" ? "runs" : "unclear" };
  const answers = hosts.map((host) => hostRuns(hostId(host), runtime, language));
  if (plain && answers.every((answer) => answer === "no")) return { fit: "cannot-run", hosts };
  if (!plain || hosts.length > 1) return { fit: "unsettled" };
  return { fit: answers[0] === "yes" ? "runs" : "unclear" };
}
