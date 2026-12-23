import { hostRuns } from "../knowledge/hosting.js";
import type { ProjectPlan } from "../types.js";
import { SCAFFOLDS } from "./scaffold.js";
import type { Scaffold } from "./scaffold.js";
import type { HostingCheck } from "./result.js";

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
  /** `hosting` is null when the refusal comes before the hosting is judged. */
  | { ok: false; code: RefusalCode; message: string; questions: string[]; hosting: HostingCheck | null };

/** Whether the client's hosting runs the site. The plan asks about a doubtful one in its `hosting-conflict` gap. */
function checkHosting({ stack: { hostingId, runtime }, gaps }: ProjectPlan): HostingCheck {
  const needs = runtime === "static" ? "a host for static files" : "a host that runs Node.js";
  const has = (id: string): boolean => gaps.some((gap) => gap.id === id);
  const runs = hostingId === null ? "unknown" : hostRuns(hostingId, runtime, LANGUAGE);
  if (runs === "no") return { status: "incompatible", hostingId, message: `The hosting "${hostingId}" cannot run the site, which needs ${needs}` };
  if (has("hosting")) return { status: "not-chosen", hostingId, message: `No hosting is chosen yet; the site needs ${needs}` };
  // Static files run anywhere, also on a host the engine does not know.
  if (!has("hosting-conflict") && (runs === "yes" || runtime === "static")) {
    return { status: "compatible", hostingId, message: `The hosting${hostingId === null ? "" : ` "${hostingId}"`} runs the site, which needs ${needs}` };
  }
  return { status: "unconfirmed", hostingId, message: `It is not certain that the client's hosting runs the site, which needs ${needs}: confirm it before the deployment` };
}

/**
 * The scaffold for a plan that verifyPlan returned, or why there is none; the first reason counts. It reads ids and closed
 * values only, never a text, and never takes another framework than the plan's.
 */
export function resolveStack(plan: ProjectPlan, scaffolds: readonly Scaffold[] = SCAFFOLDS): StackResolution {
  const { frameworkId, backendId, runtime } = plan.stack;
  const refuse = (code: RefusalCode, message: string, hosting: HostingCheck | null = null): StackResolution => ({
    ok: false, code, message, hosting, questions: code === "plan-blocked" ? plan.blockingQuestions : [],
  });
  if (plan.readiness === "blocked") return refuse("plan-blocked", "The plan is blocked: answer its questions in the brief and plan it again");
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
  const hosting = checkHosting(plan);
  if (hosting.status === "incompatible") {
    return refuse("hosting-incompatible", `${hosting.message}. Change constraints.hosting of the brief, or what needs the server, and plan it again`, hosting);
  }
  return { ok: true, scaffold, hosting };
}
