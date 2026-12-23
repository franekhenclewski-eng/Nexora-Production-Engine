import { slugify } from "./identifiers.js";
import { containsTerm } from "./text.js";

/**
 * Stack layer a known platform belongs to: a CMS, a hosted site builder (which would replace the
 * framework and hosting), a commerce platform or a site framework.
 */
export type PlatformLayer = "cms" | "builder" | "commerce" | "framework";

export interface KnownPlatform {
  /** Keyword (normalized notation, see containsTerm). */
  term: string;
  name: string;
  layer: PlatformLayer;
  /** Of a platform that is no framework, when known (FRAMEWORK_PROFILES in stack/select.ts has that of the others). */
  language?: string;
  /** True for one that hosts what is built in it itself. */
  hosted?: true;
  /**
   * The language of the server it runs on; null when it needs none, as it is a service or only files. Left out when the
   * engine does not say, and for a `hosted` one, which runs on its own.
   */
  server?: string | null;
}

/** Platforms recognised in constraints.mustUse and, for migrations, as the current platform. */
export const KNOWN_PLATFORMS: readonly KnownPlatform[] = [
  { term: "woocommerce", name: "WooCommerce", layer: "commerce", server: "PHP" },
  { term: "shopify", name: "Shopify", layer: "commerce", hosted: true },
  { term: "prestashop", name: "PrestaShop", layer: "commerce", server: "PHP" },
  { term: "magento", name: "Magento", layer: "commerce" },
  { term: "adobe commerce", name: "Magento", layer: "commerce" },
  { term: "bigcommerce", name: "BigCommerce", layer: "commerce", hosted: true },
  { term: "shoper", name: "Shoper", layer: "commerce", hosted: true },
  { term: "idosell", name: "IdoSell", layer: "commerce", hosted: true },
  { term: "medusa", name: "Medusa", layer: "commerce", language: "TypeScript" },
  { term: "saleor", name: "Saleor", layer: "commerce" },
  { term: "wordpress", name: "WordPress", layer: "cms" },
  { term: "drupal", name: "Drupal", layer: "cms" },
  { term: "joomla", name: "Joomla", layer: "cms" },
  { term: "sanity", name: "Sanity", layer: "cms", language: "TypeScript", server: null },
  { term: "contentful", name: "Contentful", layer: "cms", server: null },
  { term: "strapi", name: "Strapi", layer: "cms", language: "TypeScript" },
  { term: "payload", name: "Payload CMS", layer: "cms", language: "TypeScript" },
  { term: "storyblok", name: "Storyblok", layer: "cms", server: null },
  { term: "decap", name: "Decap CMS", layer: "cms", language: "TypeScript", server: null },
  { term: "keystatic", name: "Keystatic", layer: "cms", language: "TypeScript", server: null },
  { term: "wix", name: "Wix", layer: "builder", hosted: true },
  { term: "squarespace", name: "Squarespace", layer: "builder", hosted: true },
  { term: "webflow", name: "Webflow", layer: "builder", hosted: true },
  // Not a bare "next": "Courier with next-day delivery" does not require Next.js.
  { term: "next.js", name: "Next.js", layer: "framework" },
  { term: "nextjs", name: "Next.js", layer: "framework" },
  { term: "next js", name: "Next.js", layer: "framework" },
  { term: "nuxt", name: "Nuxt", layer: "framework" },
  { term: "nuxtjs", name: "Nuxt", layer: "framework" },
  { term: "astro", name: "Astro", layer: "framework" },
  { term: "sveltekit", name: "SvelteKit", layer: "framework" },
  { term: "svelte kit", name: "SvelteKit", layer: "framework" },
  { term: "gatsby", name: "Gatsby", layer: "framework" },
  { term: "eleventy", name: "Eleventy", layer: "framework" },
  { term: "11ty", name: "Eleventy", layer: "framework" },
  // The UI libraries React, Vue and Svelte are not listed: next to the framework built on them
  // ("Next.js", "React") they are no second platform of its layer.
  { term: "remix", name: "Remix", layer: "framework" },
  { term: "hugo", name: "Hugo", layer: "framework" },
  { term: "jekyll", name: "Jekyll", layer: "framework" },
  { term: "angular", name: "Angular", layer: "framework" },
  { term: "laravel", name: "Laravel", layer: "framework" },
  { term: "django", name: "Django", layer: "framework" },
];

/** The hosted platforms, and others that only host what is built in them: no hosting for any other site. */
export const SITE_HOSTS: readonly Pick<KnownPlatform, "term" | "name">[] = [
  ...KNOWN_PLATFORMS.filter(({ hosted }) => hosted),
  ...["WordPress.com", "Weebly", "Jimdo", "Webnode", "WebWave", "Framer", "Blogger"].map((name) => ({ term: name.toLowerCase(), name })),
];

/** Canonical id of a platform or framework, from the name the engine knows it by: "Next.js" gives "next-js". */
export const platformId = (name: string): string => slugify(name);

/** Known platforms named in the texts, in KNOWN_PLATFORMS order, without duplicates. */
export function platformsIn(texts: readonly string[]): KnownPlatform[] {
  const found = new Map<string, KnownPlatform>();
  for (const platform of KNOWN_PLATFORMS) {
    if (!found.has(platform.name) && texts.some((text) => containsTerm(text, [platform.term]))) {
      found.set(platform.name, platform);
    }
  }
  return [...found.values()];
}
