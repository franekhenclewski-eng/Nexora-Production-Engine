import { hostRuns, OWN_PLATFORM_HOSTS } from "../knowledge/hosting.js";
import { platformId, SITE_HOSTS } from "../knowledge/platforms.js";
import type { ProjectPlan } from "../types.js";
import type { HostingCheck } from "./result.js";
import type { Scaffold } from "./scaffold.js";

/** What every scaffold runs on a server, as the table of known hosts names it. */
const LANGUAGE = "TypeScript";

export type RefusalCode =
  | "plan-blocked"
  | "framework-unrecognized"
  | "backend-unsupported"
  | "framework-unsupported"
  | "runtime-unsupported"
  | "hosting-incompatible";

export type StackResolution =
  | { ok: true; scaffold: Scaffold; hosting: HostingCheck }
  /** `questions` are those of the plan that belong to the refusal. `hosting` is null when it comes before the hosting is judged. */
  | { ok: false; code: RefusalCode; message: string; questions: string[]; hosting: HostingCheck | null };

/** Whether the client's hosting runs the project as it is built. The plan asks about a doubtful one in its `hosting-conflict` gap. */
function checkHosting({ stack: { cmsId, hostingId, runtime }, gaps }: ProjectPlan, scaffold: Scaffold): HostingCheck {
  const needs = runtime === "static" ? "a host for static files" : "a host that runs Node.js";
  const has = (id: string): boolean => gaps.some((gap) => gap.id === id);
  const runs = hostingId === null ? "unknown" : hostRuns(hostingId, runtime, LANGUAGE);
  // Also where the plan only asks: what it asks is whether another hosting is meant, or no server is needed.
  if (runs === "no") return { status: "incompatible", hostingId, message: `The hosting "${hostingId}" cannot run the site, which needs ${needs}` };
  if (has("hosting")) return { status: "not-chosen", hostingId, message: `No hosting is chosen yet; the site needs ${needs}` };
  if (hostingId !== null && runs === "yes") {
    if (runtime === "server" && OWN_PLATFORM_HOSTS.has(hostingId) && !scaffold.runsAsBuiltOn.includes(hostingId)) {
      return { status: "adapter-needed", hostingId, message: `The hosting "${hostingId}" can run the site, but not the Node.js server that the project builds: exchange the adapter of ${scaffold.name} before the deployment` };
    }
    return { status: "compatible", hostingId, message: `The hosting "${hostingId}" runs the site, which needs ${needs}` };
  }
  // "Wix" as the CMS and the hosting: the plan does not ask, as the site may be built there. Which hosting the brief names is not in the ids.
  const mayHostOnlyItsOwn = has("hosting-conflict") || (cmsId !== null && SITE_HOSTS.some(({ name }) => platformId(name).startsWith(cmsId)));
  // It may be a host of any kind, several, or no hosting at all: nothing is concluded from it.
  if (hostingId === null && runtime === "static" && !mayHostOnlyItsOwn) {
    return { status: "unknown", hostingId, message: `The brief settles on no hosting that the engine knows; the site needs ${needs}` };
  }
  return { status: "unconfirmed", hostingId, message: `It is not certain that the client's hosting runs the site, which needs ${needs}: confirm it before the deployment` };
}

/**
 * The scaffold for a plan that verifyPlan returned, or why there is none; the first reason counts. It reads ids and closed
 * values only, never a text, and never takes another framework than the plan's.
 */
export function resolveStack(plan: ProjectPlan, scaffolds: readonly Scaffold[]): StackResolution {
  const { frameworkId, backendId, runtime } = plan.stack;
  const refuse = (code: RefusalCode, message: string, questions: string[] = [], hosting: HostingCheck | null = null): StackResolution => ({
    ok: false, code, message, questions, hosting,
  });
  if (plan.readiness === "blocked") return refuse("plan-blocked", "The plan is blocked: answer its questions in the brief and plan it again", plan.blockingQuestions);
  if (frameworkId === null) {
    return refuse("framework-unrecognized", "The plan has no framework the engine knows: name one in constraints.preferredStack or constraints.mustUse of the brief and plan it again");
  }
  if (backendId !== null) return refuse("backend-unsupported", `No scaffold has a separate back end; the plan has "${backendId}"`);
  const scaffold = scaffolds.find(({ id }) => id === frameworkId);
  if (scaffold === undefined) {
    const supported = scaffolds.map(({ id }) => id).join(", ") || "none yet";
    return refuse("framework-unsupported", `The engine has no scaffold for the framework "${frameworkId}"; it has: ${supported}`);
  }
  if (!scaffold.runtimes.includes(runtime)) {
    return refuse("runtime-unsupported", `The ${scaffold.name} scaffold has no "${runtime}" variant, which the plan needs`);
  }
  const hosting = checkHosting(plan, scaffold);
  if (hosting.status === "incompatible") {
    const questions = plan.gaps.filter(({ id }) => id === "hosting-conflict").map(({ question }) => question);
    return refuse("hosting-incompatible", `${hosting.message}. Change the hosting in the brief, or what needs the server, and plan it again`, questions, hosting);
  }
  return { ok: true, scaffold, hosting };
}
