/**
 * What a project does not have or does not settle, in a closed list, from ids and closed values of the plan. A bespoke function is
 * only counted, as its name is the client's text. A limitation never changes the status: what is required and open stands in the
 * places of the comparison, too.
 */
import { KNOWN_PLATFORMS, platformId } from "../knowledge/platforms.js";
import { hasInterfaceWords, pagesWithoutLink } from "../plan/completeness.js";
import type { Completeness } from "../plan/completeness.js";
import type { ProjectPlan } from "../types.js";
import type { HostingCheck, Limitation, LimitationId } from "./result.js";

const THIS_PART = "Stage II, Part III";

/** What each limitation means and what becomes of it. */
export const LIMITATIONS: Readonly<Record<LimitationId, Omit<Limitation, "id" | "description" | "about">>> = {
  "texts-missing": { impact: "Visitors read a notice, and not the text", severity: "medium", disposition: "needs-client", planned: null },
  "functions-not-built": { impact: "Visitors cannot use these functions", severity: "high", disposition: "later-part", planned: THIS_PART },
  "functions-bespoke": { impact: "Visitors cannot use these functions; each one is developed for this site alone", severity: "high", disposition: "later-stage", planned: "Stage III" },
  "entries-missing": { impact: "The list is empty and has no page to open", severity: "medium", disposition: "needs-client", planned: null },
  "pages-without-link": { impact: "Visitors do not find these pages", severity: "medium", disposition: "later-part", planned: THIS_PART },
  "pages-closed": { impact: "Nobody can open these pages, not even the people whom they are for", severity: "high", disposition: "later-part", planned: THIS_PART },
  "cms-open": { impact: "Nobody can change the content in a CMS", severity: "medium", disposition: "needs-decision", planned: null },
  "cms-source": { impact: "Nobody can change the content in the CMS", severity: "medium", disposition: "later-part", planned: THIS_PART },
  "cms-unconnected": { impact: "Nobody can change the content in the CMS", severity: "medium", disposition: "later-stage", planned: "Stage III" },
  "cms-builder": { impact: "This project may not be the one that is needed", severity: "medium", disposition: "needs-decision", planned: null },
  "commerce-open": { impact: "Nothing can be bought", severity: "high", disposition: "needs-decision", planned: null },
  "commerce-unconnected": { impact: "Nothing can be bought", severity: "high", disposition: "later-stage", planned: "Stage III" },
  "interface-words": { impact: "Pages in these languages show the English words", severity: "medium", disposition: "needs-client", planned: null },
  "must-use-open": { impact: "The project may lack what the brief requires", severity: "high", disposition: "needs-decision", planned: null },
  "constraint-notes": { impact: "A choice of the plan can differ from the wish", severity: "low", disposition: "needs-decision", planned: null },
  hosting: { impact: "The site cannot be put online as it is before this is settled", severity: "medium", disposition: "needs-decision", planned: null },
};

/** The site builders, which may replace the project; the plan leaves that open. */
const SITE_BUILDERS = KNOWN_PLATFORMS.filter(({ layer }) => layer === "builder").map(({ name }) => platformId(name));

/** The content systems that this Part connects as a source (P20); any other has no adapter yet. */
const SOURCES: readonly string[] = ["sanity"];

/** `completeness` is null as long as nothing is built, as in a dry run: then everything is open that no step can have done yet. */
export function limitationsOf(plan: ProjectPlan, hosting: HostingCheck, completeness: Completeness | null): Limitation[] {
  const { features, gaps, dependencies, site, stack: { cms, cmsId, commerceId, constraintNotes }, profile: { capabilities, locales } } = plan;
  const idsOf = (pages: readonly { id: string }[]): string[] => pages.map(({ id }) => id);
  const known = (...ids: string[]): string[] => ids.filter((id) => (capabilities as readonly string[]).includes(id) || dependencies.some((dependency) => dependency.id === id));

  // A page that is not there at all is no page without content.
  const there = new Set(completeness?.pages.versions.filter(({ state }) => state !== "missing").map(({ page }) => page));
  const untold = completeness === null ? idsOf(site.pages) : [...new Set(completeness.content.missing.map(({ page }) => page))].filter((page) => there.has(page));
  // The languages are there, unless the plan does not know them all.
  const unbuilt = completeness === null
    ? capabilities.filter((capability) => capability !== "multilingual" || locales.length === 1)
    : completeness.capabilities.filter(({ kind, reason }) => kind === "capability" && reason === "not-built").map(({ id }) => id);
  const custom = features.flatMap((feature, index) => (feature.custom ? [`feature-${index}`] : []));
  const filled = new Set(completeness?.pages.versions.filter(({ entries }) => (entries?.found ?? 0) > 0).map(({ page }) => page));
  const withoutEntries = idsOf(site.pages.filter(({ id, type }) => type === "entry" && !filled.has(id)));
  const unlinked = idsOf(pagesWithoutLink(site));
  const restricted = idsOf(site.pages.filter(({ access }) => access !== "public"));
  const wordless = locales.filter((locale) => !hasInterfaceWords(locale));

  const unconnected = { description: `The CMS "${cmsId ?? ""}" is not connected yet`, about: known("cms", "cms-access") };

  /** Null: it does not apply. Without an id "not settled", not "still to be chosen": the brief may require one that the engine does not know. */
  const open: Record<LimitationId, { description: string; about?: string[] } | null> = {
    hosting: ["adapter-needed", "unknown", "not-chosen"].includes(hosting.status) ? { description: hosting.message, about: known("hosting-account") } : null,
    "texts-missing": untold.length > 0
      ? {
        description: completeness === null
          ? "The plan gives the pages no content: a notice will stand in the place of each part"
          : "These pages are there, but without all of their content: where a part has none, a notice stands in its place",
        about: untold,
      }
      : null,
    "functions-not-built": unbuilt.length > 0 ? { description: `Still to be built: features (${unbuilt.join(", ")})`, about: unbuilt } : null,
    "functions-bespoke": custom.length > 0 ? { description: `Still to be built: ${custom.length} custom feature${custom.length === 1 ? "" : "s"}`, about: custom } : null,
    "entries-missing": withoutEntries.length > 0 ? { description: `The page of a single entry of a list (${withoutEntries.join(", ")}) is not there: such pages come with the entries`, about: withoutEntries } : null,
    "pages-without-link": unlinked.length > 0
      ? { description: `No link leads to these pages until the control that opens them is built, and until then one that is for everybody opens by its address only: ${unlinked.join(", ")}`, about: unlinked }
      : null,
    "pages-closed": restricted.length > 0
      ? { description: `These pages are not for everybody, and they are closed to all until their protection is built: ${restricted.join(", ")}`, about: restricted }
      : null,
    "cms-open": cmsId === null && cms !== null ? { description: "The CMS is not settled and not connected yet", about: known("cms", "cms-access") } : null,
    "cms-source": cmsId !== null && SOURCES.includes(cmsId) ? unconnected : null,
    "cms-unconnected": cmsId !== null && !SOURCES.includes(cmsId) && !SITE_BUILDERS.includes(cmsId) ? unconnected : null,
    "cms-builder": cmsId !== null && SITE_BUILDERS.includes(cmsId)
      ? { description: `The CMS "${cmsId}" is not connected yet, and it is still open whether the site is built in it instead of this project`, about: known("cms", "cms-access") }
      : null,
    "commerce-open": commerceId === null && capabilities.includes("e-commerce")
      ? { description: "The shop platform is not settled and not connected yet", about: known("e-commerce", "commerce-platform-account") }
      : null,
    "commerce-unconnected": commerceId !== null ? { description: `The shop platform "${commerceId}" is not connected yet`, about: known("e-commerce", "commerce-platform-account") } : null,
    "interface-words": wordless.length > 0 ? { description: `The engine has no words of the interface, such as "Menu", in these languages: ${wordless.join(", ")}`, about: wordless } : null,
    "must-use-open": gaps.some(({ id }) => id === "must-use-unplanned") ? { description: "The brief requires something that the plan has not settled (constraints.mustUse): see the open questions of the plan" } : null,
    "constraint-notes": constraintNotes.length > 0 ? { description: "The plan has notes on what the brief requires or prefers (stack.constraintNotes): read them before the work goes on" } : null,
  };
  return (Object.keys(open) as LimitationId[]).flatMap((id) => {
    const found = open[id];
    return found === null ? [] : [{ id, description: found.description, ...LIMITATIONS[id], about: found.about ?? [] }];
  });
}
