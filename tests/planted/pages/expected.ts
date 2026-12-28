/**
 * What has to be reported of a site with the defects of plant.ts, each line exactly once: the page with its language and address, and
 * the reason. `check` is the check "pages", which knows only nexora.project.json; `comparison` holds the site to the plan itself, so
 * it alone finds two titles that changed places, and a page that both files of the project lack. `measured` is the check "responsive",
 * which sees in a browser what the styles hide.
 */
type Line = readonly [where: string, reason: string];
export interface ExpectedReport { check: Line[]; comparison: Line[]; measured: Line[]; unplanned: string[] }

/** The same words from both. */
const BOTH: readonly Line[] = [
  ["team@pl /zespol/", "answered with status 404"],
  ["team@en /en/team/", "answered with status 404"],
  ["prices@pl /cennik/", "answered with status 404"],
  ["services@pl /uslugi/", 'the block "services" is missing'],
  ["services@en /en/services/", 'the block "services" is missing'],
  ["contact@pl /kontakt/", 'the form "contact-form" is missing'],
  ["contact@en /en/contact/", 'the form "contact-form" is missing'],
  ["home@pl /", 'the block "newsletter" does not name what it needs'],
  ["home@en /en/", 'the block "newsletter" does not name what it needs'],
  ["faq@en /en/faq/", "answered with status 404"],
  ["history@pl /historia/", "no link leads to it"],
  ["history@en /en/history/", "no link leads to it"],
  ["privacy@pl /polityka-prywatnosci/", "search engines may not list it"],
  ["privacy@en /en/privacy-policy/", "search engines may not list it"],
];
/** What the server makes at each request, without the route that does it, and a closed page that the project takes for a public one. */
const WITH_SERVER: readonly Line[] = [
  ["payment-result@pl /wynik-platnosci/", "answered with status 404"],
  ["payment-result@en /en/payment-result/", "answered with status 404"],
  ["password-protected-client-gallery@pl /password-protected-client-gallery/", "search engines may list it"],
  ["password-protected-client-gallery@en /en/password-protected-client-gallery/", "search engines may list it"],
];
/** The block is there, and says itself that it is not finished; that nobody sees it is found only here. */
const CHECK_ONLY: readonly Line[] = [
  ["portfolio@pl /realizacje/", 'the block "portfolio" is hidden'],
  ["portfolio@en /en/our-work/", 'the block "portfolio" is hidden'],
  ["reviews@pl /opinie/", 'the block "reviews" is empty'],
  ["reviews@en /en/reviews/", 'the block "reviews" is empty'],
];
const MEASURED: readonly Line[] = ["/wydarzenia/", "/en/events/"].flatMap((page) =>
  ["360 px", "768 px", "1024 px", "1440 px", "320 px with text of 200 %"].map((view) => [`${page} at ${view}`, 'the block "events" shows nothing'] as const),
);
const COMPARISON_ONLY: readonly Line[] = [
  ["partners@pl /partnerzy/", "its heading is not the title in the plan"],
  ["partners@en /en/partners/", "its heading is not the title in the plan"],
  ["certificates@pl /certyfikaty/", "its heading is not the title in the plan"],
  ["certificates@en /en/certificates/", "its heading is not the title in the plan"],
  ["contact@pl /kontakt/", 'the heading of the block "contact-form" is not its title in the plan'],
  ["contact@en /en/contact/", 'the heading of the block "contact-form" is not its title in the plan'],
  ["careers@pl /kariera/", "the check did not look for it"],
  ["careers@en /en/careers/", "the check did not look for it"],
];

export function expectedPages(runtime: string): ExpectedReport {
  const both = [...BOTH, ...(runtime === "server" ? WITH_SERVER : [])];
  return { check: [...both, ...CHECK_ONLY], comparison: [...both, ...COMPARISON_ONLY], measured: [...MEASURED], unplanned: ["/cennik-x/"] };
}
