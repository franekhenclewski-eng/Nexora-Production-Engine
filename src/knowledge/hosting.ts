import { slugify } from "./identifiers.js";
import type { SiteRuntime } from "./vocabulary.js";

/**
 * What a hosting can run. Only the hosts and kinds of hosting listed here are known; about any other one ("home.pl",
 * which sells several kinds) nothing is concluded: the plan asks when the site needs a server.
 */

export interface KnownHost {
  name: string;
  /** How it is written (see KnownName in names.ts). */
  terms: readonly string[];
  /** Spellings that may also mean another service of the same company (Cloudflare DNS, S3 as a store of files). */
  ambiguousTerms?: readonly string[];
  /** Languages it runs on a server, as stack/select.ts names them; "any" for a machine or container of one's own. */
  runs: "any" | readonly string[];
  /** True when its documentation leaves no way to run another language; otherwise that is asked about. */
  noOther?: true;
  /** True for a kind of hosting, which names no provider the account is opened with. */
  kind?: true;
}

/**
 * GitHub Pages, GitLab Pages, Amazon S3, Vercel, Netlify and Cloudflare were checked against their documentation on
 * 2026-12-23; the other entries are general knowledge, and none of those with a server can make a plan blocked. A usual
 * wording of a host is a spelling of its own ("AWS S3", "własny VPS").
 */
export const KNOWN_HOSTS: readonly KnownHost[] = [
  { name: "GitHub Pages", terms: ["github pages"], runs: [], noOther: true },
  { name: "GitLab Pages", terms: ["gitlab pages"], runs: [], noOther: true },
  { name: "Amazon S3", terms: [], ambiguousTerms: ["aws s3", "amazon s3", "s3"], runs: [], noOther: true },
  {
    name: "Static hosting",
    terms: ["static hosting", "static website hosting", "hosting* statyczn*", "statyczn* hosting*"],
    runs: [],
    noOther: true,
    kind: true,
  },
  // Its other official runtimes are beta, one of them for containers.
  { name: "Vercel", terms: ["vercel*", "vercel.com"], runs: ["TypeScript", "Python"] },
  // Its functions run TypeScript and Go, its servers Node.js: a site that is WordPress or Django itself cannot run there.
  { name: "Netlify", terms: ["netlify", "netlify.com"], runs: ["TypeScript", "Go"], noOther: true },
  { name: "Cloudflare", terms: ["cloudflare pages", "cloudflare workers"], ambiguousTerms: ["cloudflare"], runs: ["TypeScript"] },
  { name: "Node.js hosting", terms: ["node.js hosting", "node hosting", "hosting* node.js"], runs: ["TypeScript"], kind: true },
  // What else such a plan runs differs between providers.
  {
    name: "Shared hosting",
    terms: ["shared hosting", "php hosting", "hosting* php", "hosting* wspoldzielon*", "wspoldzielon* hosting*"],
    runs: ["PHP"],
    kind: true,
  },
  {
    name: "VPS",
    terms: ["vps", "vps ie", "own vps", "wlasn* vps", "vps server", "serwer* vps", "virtual private server"],
    runs: "any",
    kind: true,
  },
  {
    name: "Own server",
    terms: ["own server", "dedicated server", "wlasn* serwer*", "serwer* wlasn*", "serwer* dedykowan*", "dedykowan* serwer*"],
    runs: "any",
    kind: true,
  },
  { name: "Container hosting", terms: ["container hosting"], ambiguousTerms: ["kubernetes"], runs: "any", kind: true },
  { name: "AWS", terms: [], ambiguousTerms: ["aws", "aws ec2", "aws cloud", "amazon web services"], runs: "any" },
  { name: "Azure", terms: [], ambiguousTerms: ["azure", "microsoft azure", "azure cloud"], runs: "any" },
];

/** Canonical id of a host ("github-pages"), as StackRecommendation.hostingId has it. */
export const hostId = (host: KnownHost): string => slugify(host.name);

/** The host with a canonical id; undefined for an id this engine does not know. */
const hostWithId = (id: string | null): KnownHost | undefined => KNOWN_HOSTS.find((host) => hostId(host) === id);

/** True when the id is that of a provider, not of a kind of hosting. */
export function isHostingProvider(id: string | null): boolean {
  const host = hostWithId(id);
  return host !== undefined && host.kind !== true;
}

/**
 * Whether a host runs a site: static files on every known one, a server in `language` (null: any language will do)
 * where the table says so. "unknown" for a host this engine does not know, and where its documentation leaves it open.
 */
export function hostRuns(hostingId: string, runtime: SiteRuntime, language: string | null): "yes" | "no" | "unknown" {
  const host = hostWithId(hostingId);
  if (host === undefined) return "unknown";
  if (runtime === "static" || host.runs === "any") return "yes";
  if (language === null ? host.runs.length > 0 : host.runs.includes(language)) return "yes";
  return host.noOther === true ? "no" : "unknown";
}

/** Hosts (by id) that run server code only on a platform of their own: what an adapter of the framework builds, no plain Node.js server. */
export const OWN_PLATFORM_HOSTS: ReadonlySet<string> = new Set(["vercel", "netlify", "cloudflare"]);
