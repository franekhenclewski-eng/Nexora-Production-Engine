import { slugify } from "./identifiers.js";
import type { SiteRuntime } from "./vocabulary.js";

/**
 * What a hosting can run. Only the hosts and kinds of hosting listed here are known; about any other one ("home.pl",
 * which sells several kinds) nothing is concluded: the plan asks when the site needs a server.
 */

export interface KnownHost {
  name: string;
  /** Keywords (normalized notation, see containsTerm). */
  terms: readonly string[];
  /** Keywords that may also mean another service of the same company or a tool (Cloudflare DNS, a Docker setup). */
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
 * 2026-12-23; the other entries are general knowledge, and none of those with a server can make a plan blocked. The
 * first match takes its words, so a narrower name stands before a wider one ("AWS S3" before "AWS").
 */
export const KNOWN_HOSTS: readonly KnownHost[] = [
  { name: "GitHub Pages", terms: ["github pages", "gh pages", "pages.github.com", "github.io"], runs: [], noOther: true },
  { name: "GitLab Pages", terms: ["gitlab pages", "gitlab.io"], runs: [], noOther: true },
  { name: "Amazon S3", terms: [], ambiguousTerms: ["aws s3", "amazon s3", "s3"], runs: [], noOther: true },
  {
    name: "Static hosting",
    terms: ["static hosting", "static file hosting", "static web hosting", "static website hosting", "hosting* statyczn*", "statyczn* hosting*", "hosting* plikow statyczn*"],
    runs: [],
    noOther: true,
    kind: true,
  },
  // Its other official runtimes are beta, one of them for containers.
  { name: "Vercel", terms: ["vercel.com", "vercel.app", "vercel*"], runs: ["TypeScript", "Python"] },
  // Its functions run TypeScript and Go, its servers Node.js: a site that is WordPress or Django itself cannot run there.
  { name: "Netlify", terms: ["netlify.com", "netlify.app", "netlify"], runs: ["TypeScript", "Go"], noOther: true },
  { name: "Cloudflare", terms: ["cloudflare pages", "cloudflare workers"], ambiguousTerms: ["cloudflare.com", "cloudflare"], runs: ["TypeScript"] },
  { name: "Node.js hosting", terms: ["node.js hosting", "node hosting", "hosting* node.js", "hosting* node"], runs: ["TypeScript"], kind: true },
  // What else such a plan runs differs between providers.
  { name: "Shared hosting", terms: ["shared php hosting", "shared hosting", "php hosting", "hosting* php", "hosting* wspoldzielon*", "wspoldzielon* hosting*"], runs: ["PHP"], kind: true },
  { name: "VPS", terms: ["vps ie", "vps*", "virtual private server"], runs: "any", kind: true },
  { name: "Own server", terms: ["own server", "dedicated server", "wlasn* serwer*", "serwer* wlasn*", "serwer* dedykowan*", "dedykowan* serwer*"], runs: "any", kind: true },
  { name: "Container hosting", terms: ["container hosting"], ambiguousTerms: ["docker", "kubernetes", "container*", "kontener*"], runs: "any", kind: true },
  { name: "AWS", terms: [], ambiguousTerms: ["aws.amazon.com", "amazon aws", "aws", "amazon web services"], runs: "any" },
  { name: "Azure", terms: [], ambiguousTerms: ["microsoft azure", "azure"], runs: "any" },
];

/** Canonical id of a host ("github-pages"), as StackRecommendation.hostingId has it. */
export const hostId = (host: KnownHost): string => slugify(host.name);

/**
 * The pairs of hosts (by id) that one text may name and still settle on one of them, because one is a product of the
 * other or a kind of hosting at a company, or on a machine, that offers it. Of static hosting at AWS nothing more is
 * known than its kind; at Netlify the host itself says more. Every other pair is asked about ("VPS with Cloudflare").
 */
export const HOST_PAIRS: readonly { narrow: string; wide: readonly string[]; settles: "narrow" | "wide" }[] = [
  { narrow: "amazon-s3", wide: ["aws"], settles: "narrow" },
  { narrow: "static-hosting", wide: ["aws", "azure"], settles: "narrow" },
  {
    narrow: "static-hosting",
    wide: ["amazon-s3", "github-pages", "gitlab-pages", "vercel", "netlify", "cloudflare"],
    settles: "wide",
  },
  { narrow: "vps", wide: ["aws", "azure", "own-server"], settles: "narrow" },
  { narrow: "container-hosting", wide: ["aws", "azure"], settles: "narrow" },
  { narrow: "container-hosting", wide: ["vps", "own-server"], settles: "wide" },
];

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
