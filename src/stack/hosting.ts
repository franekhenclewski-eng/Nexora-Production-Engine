import type { ProjectBrief } from "../brief/schema.js";
import { HOST_PAIRS, hostId, hostRuns, KNOWN_HOSTS, type KnownHost } from "../knowledge/hosting.js";
import type { KnownPlatform } from "../knowledge/platforms.js";
import { anyTerm, containsTerm, normalizeText } from "../knowledge/text.js";
import type { SiteRuntime } from "../types.js";

/**
 * The hosting a client gives, read by the table of known hosts (src/knowledge/hosting.ts). A text settles on a host only
 * when it names one, or two that HOST_PAIRS allows together, and every other word of it is known to add nothing. Any
 * other word ("anything but Netlify", "DNS at Cloudflare", "Vercel?") leaves it open, so a word missing in the lists
 * here costs a question, never a wrong host.
 */

/** A pattern for whole words of a normalized text. A host found in it is marked "<vercel>" and matches none. */
const words = (list: string): RegExp => new RegExp(`(?<![a-z0-9<-])(?:${list})(?![a-z0-9>-])`, "g");

/** Whose it is: cut last, as "our server" may be another host, which "server" beside this one is not (see besideHost). */
const WHOSE = "a|an|the|our|own|wlasn[a-z]*|nasz[a-z]*|client(?:['’]?s)?|klienta?";
/** The same where nothing is left out: "we have GitHub Pages, we want our own" is about another one. */
const OWNERS = words(`(?:our|own|wlasn[a-z]*|nasz[a-z]*)(?= [a-z<(])|a|an|the|client(?:['’]?s)?|klienta?`);
/** Words that add nothing: the plan, the region, the site. */
const FILLERS = words(
  [
    `(?:with |z )?(?:(?:${WHOSE}) )*(?:custom|(?:${WHOSE})) dom(?:ain|en[a-z]*)`,
    `(?:(?:${WHOSE}) )*(?:accounts?|kont[oa]|koncie)`,
    "only|tylko|existing|istniejac[a-z]*|already|juz|use|uzywamy|korzystamy z|please|prosze|is|jest|stoi",
    "deploy(?:ed|ment)?(?: to)?|wdrozeni[a-z]*",
    "we(?: already)? have|client has|ma|mamy|posiadamy|we want|chcemy",
    "managed|cheap|tani|small|mal(?:y|ego|ym)|plan[a-z]*|pakiet|free|darmow[a-z]*|tier|pro|paid|hobby",
    "starter|basic|standard|premium|business|enterprise|teams?|v?\\d+(?:\\.x)?\\+?",
    "region[a-z]*|eu|europ[a-z]*|frankfurt|ireland|irlandi[a-z]*|central|west|poland|pols(?:ka|ce)|germany|niem(?:cy|czech)",
    "static (?:web ?)?sites?|web ?sites?|site|web|buckets?|stron[ay]?|stronie",
  ].join("|"),
);
/** "on" and the like: harmless before a host or a region. "With", "from" and "z" are not here: they may add or leave one. */
const PLACE = "on|na|w|we|in|at|u";
/** Words for a hosting, and those that name a server or a cloud: they say nothing only beside a host that is one. */
const HOSTING = "(?:web)?hosting(?:u|iem)?|hosted|host";
const SERVER = `${HOSTING}|servers?|serwer(?:a|em|ze|y)?|cloud|chmur[a-z]*`;

/** Matches such words where they are the noun of a host: "Vercel hosting", "our server at AWS", not "Vercel on our server". */
function besideHost(list: string, hosts: readonly KnownHost[]): RegExp {
  const mark = `<(?:${hosts.map(hostId).join("|")})>`;
  const before = `(?:(?:${list})(?: (?:${WHOSE}))*[ (:–—]+(?:(?:${PLACE}|to) )?(?:(?:${WHOSE}) )*)+(?=${mark})`;
  return new RegExp(`(?<![a-z0-9<-])${before}|(?<=${mark})(?: \\(?(?:${list})(?![a-z0-9>-]| klient))+`, "g");
}

const AND = "(?:(?:with|z|ze|and|i|oraz|panel(?:em)?|\\+) ?){0,3}";
/** What every host has. */
const EXTRAS = words(`${AND}(ssl)`);
/** Software and size of a server. They unsettle a host that can block a plan: "S3 with PHP" may run something beside it. */
const SERVER_DETAILS = words(
  `${AND}(php|mysql|mariadb|postgres(?:ql)?|python|node(?:\\.js)?|ubuntu|debian|linux|nginx|apache|cpanel|directadmin|plesk|` +
    "ssd|ram|[gt]b|v?cpu|ec2|lightsail)",
);
/** Docker is a hosting for containers alone or at a company, and software on a server of one's own ("VPS with Docker"). */
const DOCKER = words(`${AND}(docker)(?:em|ze)?`);
/** The languages that software names. */
const LANGUAGES: Readonly<Record<string, string>> = { node: "TypeScript", "node.js": "TypeScript", php: "PHP", python: "Python" };
/** Companies that sell several kinds of hosting: next to a kind they add nothing ("OVH VPS"), alone they are unknown. */
const COMPANIES = words(
  "(?:(?:with|from|by|z|ze|od) )?((?:home|nazwa|az|lh)\\.pl|(?:ovh(?: ?cloud)?|cyber ?folks|hetzner(?:a|ze)?|digital ?ocean|" +
    "contabo|hostingera?|ionos)(?:\\.[a-z]{2,5})?)",
);

interface HostingText {
  /** The one host it settles on. */
  host?: KnownHost;
  /** Whether it names a known host at all. */
  named: boolean;
  /** The companies and the server software it names beside the host. */
  details: string[];
}

/** A text that only says there is no hosting yet, or that any will do: the client gives none. */
const NOT_GIVEN = new RegExp(
  "^(?:(?:hosting|hostingu|host|server|serwera?|none|no|nothing|any|unknown|open|undecided|n a|tb[acd]|not (?:yet )?(?:decided|chosen|sure|known)|" +
    "to be (?:decided|chosen|confirmed|determined|agreed|defined)|no preference|we have|(?:(?:we|i) )?don t (?:have|know)(?: one)?|you decide|please propose|" +
    "brak|dowolny|obojetnie|bez (?:preferencji|znaczenia|hostingu)|nieznan[ye]|prosze o propozycj[a-z]*|" +
    "nie (?:wiem|wiemy|wiadomo|ma|mam|mamy|wybrano|wybrany|ustalono|ustalony)|nieustalony|do (?:ustalenia|wyboru|uzgodnienia|decyzji|potwierdzenia)|" +
    "(?:not )?yet|for now|later|jeszcze|na razie|pozniej|(?:with|by) the client|z klientem)(?: |$))*$",
);

const termsOf = (host: KnownHost): string[] => [...host.terms, ...(host.ambiguousTerms ?? [])];

/** Matches the names of a server of one's own, on which Docker is software. */
const OWN_MACHINE = anyTerm(KNOWN_HOSTS.filter((host) => ["vps", "own-server"].includes(hostId(host))).flatMap(termsOf));

/** Matches where any known host is named: most entries of a long constraints.mustUse name none. */
const ANY_HOST = anyTerm(KNOWN_HOSTS.flatMap(termsOf));

const patterns = new WeakMap<KnownHost, RegExp>();
/** Matches the names of a host, with the ending of a stem ("vercel*"). */
function namesOf(host: KnownHost): RegExp {
  const pattern = patterns.get(host) ?? new RegExp(`${anyTerm(termsOf(host)).source}[a-z0-9]*`, "g");
  patterns.set(host, pattern);
  return pattern;
}

const cut = (text: string, pattern: RegExp): string => text.replace(pattern, " ").replace(/ +/g, " ");

/** Two marks of one host ("Vercel (vercel.com)", "VPS or virtual private server"). */
const REPEATED = /(<[a-z0-9-]+>)[ (,;]*(?:(?:or|lub|albo|and|i|oraz) )?\1/g;

/** `text` with each pair of hosts that HOST_PAIRS allows, in one of the wordings that say so, read as one. */
function joinPairs(text: string): string {
  let joined = text.replace(REPEATED, "$1");
  for (const { narrow, wide, settles } of HOST_PAIRS) {
    for (const other of wide) {
      const together = new RegExp(`<${narrow}>[ (]*(?:(?:${PLACE}) )?<${other}>|<${other}>[ (]*<${narrow}>`, "g");
      joined = joined.replace(together, `<${settles === "narrow" ? narrow : other}>`);
    }
  }
  return joined;
}

/** Whether HOST_PAIRS allows two hosts together. */
const isPair = (one: string, other: string): boolean =>
  HOST_PAIRS.some(({ narrow, wide }) => (narrow === one && wide.includes(other)) || (narrow === other && wide.includes(one)));

/** Reads a hosting text by a table of hosts: which one it settles on, and what it says beside that. */
function readHosting(text: string, hosts: readonly KnownHost[] = KNOWN_HOSTS): HostingText {
  const address = text.replace(/https?:\/\/(?:www\.)?([^\s/,;()]+)[^\s,;()]*|www\.|(?<=\.[a-z]+)\/(?=\s|$)/gi, " $1 ").replace(/\n/g, ", ");
  let rest = normalizeText(address.replaceAll("/", " or "))
    .replace(/^host(?:ing|ed) (?:by|with|via|z|ze) /, "hosting ")
    // It is a server of AWS, not the whole of it: "AWS EC2 S3" names two.
    .replace(/(?:(?:aws|amazon) )?ec2/g, "aws ec2");
  if (hosts === KNOWN_HOSTS && !ANY_HOST.test(rest)) return { named: false, details: [] };
  const details: string[] = [];
  const note = (pattern: RegExp): void => {
    details.push(...[...rest.matchAll(pattern)].map(([, name = ""]) => name));
    rest = cut(rest, pattern);
  };
  if (OWN_MACHINE.test(rest)) note(DOCKER);
  for (const host of hosts) rest = rest.replace(namesOf(host), `<${hostId(host)}>`);
  const named = [...rest.matchAll(/<([a-z0-9-]+)>/g)].map(([, id = ""]) => id);
  note(EXTRAS);
  if (hosts.every((host) => host.kind === true || !named.includes(hostId(host)))) note(COMPANIES);
  rest = cut(rest, FILLERS);
  rest = cut(rest, besideHost(HOSTING, hosts));
  rest = cut(rest, besideHost(SERVER, hosts.filter(({ runs }) => runs === "any")));
  rest = joinPairs(cut(rest, OWNERS));
  const [, id] = /<([a-z0-9-]+)>/.exec(rest) ?? [];
  const host = hosts.find((entry) => hostId(entry) === id);
  if (host?.noOther !== true) note(SERVER_DETAILS);
  const plain =
    new RegExp(`^[ .:()'"’!–—,;]*<${id}>[ .:()'"’!–—,;]*$`).test(cut(rest, words(PLACE))) &&
    // Of three hosts, the pairs read above may have left out one that does not go with the last.
    named.every((other) => other === id || isPair(other, id ?? ""));
  return { ...(plain && host !== undefined && { host }), named: named.length > 0, details };
}

/** True for a constraints.mustUse entry that is the hosting and nothing else, not by a name that may mean something else ("Cloudflare"). */
export function namesHosting(entry: string): boolean {
  const { host } = readHosting(entry);
  return host !== undefined && containsTerm(entry, [...host.terms, "hosting*"]);
}

/** True when a text names the host that another one does, and no company or software that one lacks. */
const repeats = (text: HostingText, other: HostingText): boolean =>
  text.host === other.host && text.details.every((detail) => other.details.includes(detail));

/** True for a constraints.mustUse entry that is the given hosting in other words. */
export const repeatsHosting = (entry: string, hosting: string): boolean =>
  namesHosting(entry) && repeats(readHosting(entry), readHosting(hosting));

/** True for a hosting text that is the platform the site is built in and nothing else ("Wix", "managed WordPress hosting"). */
export function isPlatformHosting(hosting: string, { name, term, hosted }: KnownPlatform): boolean {
  const itself: KnownHost = { name, terms: [`${term}.com`, term], runs: "any", ...(hosted !== true && { kind: true }) };
  return readHosting(hosting, [itself]).host !== undefined;
}

/** The hosting the client gives, and the brief field it stands in. */
export interface ClientHosting {
  text: string;
  field: "constraints.hosting" | "constraints.mustUse";
}

/**
 * constraints.hosting unless it only says there is none yet, or the one host constraints.mustUse requires, in the entry
 * that says most about it ("VPS", "OVH VPS"). Several ("Vercel", "Netlify") settle nothing: the must-use-unplanned gap
 * asks about them. A host in constraints.preferredStack ("Next.js on Vercel") is not read. Read by the stack and the
 * gaps alike.
 */
export function clientHosting(brief: ProjectBrief): ClientHosting | undefined {
  const { hosting, mustUse = [] } = brief.constraints ?? {};
  if (hosting !== undefined && !NOT_GIVEN.test(normalizeText(hosting.replace(/[^\p{L}\p{N}]+/gu, " ")))) {
    return { text: hosting, field: "constraints.hosting" };
  }
  const entries = mustUse.filter(namesHosting).map((text) => ({ text, ...readHosting(text) }));
  const [fullest] = [...entries].sort((a, b) => b.details.length - a.details.length);
  if (fullest === undefined || !entries.every((entry) => repeats(entry, fullest))) return undefined;
  return { text: fullest.text, field: "constraints.mustUse" };
}

/** A word for a hosting that names no known one ("our server", "OVH hosting"). */
const A_HOSTING = words("hosting(?:u|iem)?|servers?|serwer(?:a|em|ze|y)?");

/** The constraints.mustUse entry that names another hosting beside one that cannot run the site, and may run it. */
export function otherHosting(brief: ProjectBrief, runtime: SiteRuntime, language: string | null): string | undefined {
  return brief.constraints?.mustUse?.find((text) => {
    const entry = normalizeText(text);
    const names = readHosting(text).named || [A_HOSTING, COMPANIES].some((pattern) => entry.search(pattern) !== -1);
    return names && hostingFit({ text, field: "constraints.mustUse" }, runtime, language).fit !== "cannot-run";
  });
}

/** Id of the one known host the client's hosting settles on; null for an unknown one, several, or a text that says more. */
export function clientHostId(hosting: ClientHosting | undefined): string | null {
  const host = hosting && readHosting(hosting.text).host;
  return host === undefined ? null : hostId(host);
}

export type HostingFit =
  /** "unsettled": the text names known hosts and settles on none. */
  | { fit: "runs" | "unclear" | "unsettled" }
  /** `host` is the one the client names, which does not run it. */
  | { fit: "cannot-run"; host: KnownHost };

/**
 * Whether the client's hosting runs a site (hostRuns), read from its text. "cannot-run" only when the text settles on a
 * host that certainly does not. Static files are taken to run on a host the engine does not know.
 */
export function hostingFit(hosting: ClientHosting, runtime: SiteRuntime, language: string | null): HostingFit {
  const { host, named, details } = readHosting(hosting.text);
  if (host === undefined) return { fit: named ? "unsettled" : runtime === "static" ? "runs" : "unclear" };
  const answer = hostRuns(hostId(host), runtime, language);
  if (answer === "no") return { fit: "cannot-run", host };
  // What a kind of hosting runs differs between companies, so the text may add it ("shared hosting with Node.js").
  const added = host.kind === true && details.some((detail) => LANGUAGES[detail] === language);
  return { fit: answer === "yes" || added ? "runs" : "unclear" };
}
