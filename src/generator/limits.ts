import { pageVersions } from "../knowledge/pages.js";
import type { ProjectPlan } from "../types.js";

/** The time that the install of a project has. */
export const INSTALL_LIMIT_MS = 10 * 60_000;

/** The time that the checks of a project have: some of them open each page at each width, and the components in each language. */
export const harnessLimit = ({ site, profile: { locales } }: ProjectPlan): number => 10 * 60_000 + 1500 * pageVersions(site) + 10_000 * locales.length;

/** The minutes that the project's own CI gives its install and its checks: the time that the engine gives them. */
export const ciMinutes = (plan: ProjectPlan): number => Math.ceil((INSTALL_LIMIT_MS + harnessLimit(plan)) / 60_000);
