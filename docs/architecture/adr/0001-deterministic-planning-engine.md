# ADR-0001: Deterministic, rule-based planning engine

- Status: Accepted (2026-12-20)

## Context
NEXORA must turn a minimal brief into requirements, assumptions, stack, dependencies and a workflow plan, then
execute autonomously. Plans must be reproducible, reviewable and testable, and must not invent facts,
credentials or capabilities (NEXORA-OP-1 §4.5).

## Decision
Implement planning as a deterministic TypeScript engine (zod-validated inputs, rule modules, tests): the same
brief, catalog, registry and planning date always produce the same plan. The rule modules do no I/O and never read
the clock; `buildPlan` reads the bundled workflow catalog and client-document registry from disk only when the
caller does not pass them.
LLM agents (Claude Code agents/Skills) consume the plan and perform the creative and implementation work; when
a rule is wrong they fix the rule and add a regression test rather than hand-editing plans.

## Consequences
+ Same brief → same plan; every rule is unit-tested; CI can validate example briefs. The only time-dependent rule,
  the deadline-feasibility check, compares against a planning date passed in explicitly (the CLI passes today's
  date or `--today`); without one the deadline is not checked, so the engine never reads the clock. The plan
  records the date (`planningDate`), the engine version and the brief it was made from.
+ Example briefs are re-planned in CI (CLI smoke test); client plans stay out of Git (ADR-0003).
− Rules need curation as new project kinds appear (handled by the catalog evolution rules in NEXORA-PR-1 §5).
