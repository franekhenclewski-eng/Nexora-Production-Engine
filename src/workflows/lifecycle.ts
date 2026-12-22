import { WORKFLOW_PHASES } from "../types.js";
import type { WorkflowPhase } from "../types.js";

/**
 * The one lifecycle order of the bundled workflow catalog: what {@link lifecycleOrder} yields for
 * `loadCatalog()` (a test keeps the two equal). Dependency detection types and orders `neededBy`
 * with it; the plan itself orders workflows with {@link lifecycleOrder}, and buildPlan orders
 * dependencies by their `neededBy` workflow's position in the plan.
 */
export const WORKFLOW_LIFECYCLE_ORDER = [
  "project-intake",
  "site-audit",
  "architecture-and-stack",
  "design-system",
  "content-production",
  "core-development",
  "cms-integration",
  "commerce-integration",
  "forms-and-integrations",
  "payments-integration",
  "responsive-implementation",
  "seo-accessibility",
  "quality-assurance",
  "performance-optimization",
  "deployment-preparation",
  "maintenance-plan",
] as const;
export type LifecycleWorkflowId = (typeof WORKFLOW_LIFECYCLE_ORDER)[number];

/** What lifecycle ordering needs of a workflow (a catalog definition or a planned workflow). */
export interface OrderableWorkflow {
  id: string;
  phase: WorkflowPhase;
  dependsOn: readonly string[];
}

/**
 * Stable Kahn topological sort: the lifecycle order. Among workflows whose dependencies are all
 * placed, the one with the earliest phase (WORKFLOW_PHASES order) wins, then the earliest position
 * in `sequence` (the catalog's file-name order for a catalog). Dependencies outside `sequence` are
 * ignored. Throws on a dependency cycle (a catalog that passed validateCatalog never has one).
 */
export function lifecycleOrder<T extends OrderableWorkflow>(sequence: readonly T[]): T[] {
  const rank = new Map(sequence.map((wf, index) => [wf.id, index]));
  const remaining = new Set(sequence.map((wf) => wf.id));
  const ordered: T[] = [];

  const compare = (a: T, b: T): number =>
    WORKFLOW_PHASES.indexOf(a.phase) - WORKFLOW_PHASES.indexOf(b.phase) ||
    (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0);

  while (remaining.size > 0) {
    let next: T | undefined;
    for (const wf of sequence) {
      if (!remaining.has(wf.id)) continue;
      if (wf.dependsOn.some((dep) => dep !== wf.id && remaining.has(dep))) continue;
      if (next === undefined || compare(wf, next) < 0) next = wf;
    }
    if (next === undefined) {
      throw new Error(`Workflow dependency cycle among: ${[...remaining].join(", ")}`);
    }
    remaining.delete(next.id);
    ordered.push(next);
  }
  return ordered;
}
