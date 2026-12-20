# ADR-0001: Deterministic, rule-based planning engine

- Status: Accepted (2026-12-20)

## Context
NEXORA must turn a minimal brief into requirements, assumptions, stack, dependencies and a workflow plan, then
execute autonomously. Plans must be reproducible, reviewable and testable, and must not invent facts,
credentials or capabilities (NEXORA-OP-1 §4.5).

## Decision
Implement planning as a pure, deterministic TypeScript engine (zod-validated inputs, rule modules, tests).
LLM agents (Claude Code agents/Skills) consume the plan and perform the creative and implementation work; when
a rule is wrong they fix the rule and add a regression test rather than hand-editing plans.

## Consequences
+ Same brief → same plan; every rule is unit-tested; CI can validate example briefs.
+ Plans are diffable artifacts in PRs.
− Rules need curation as new project kinds appear (handled by the catalog evolution rules in NEXORA-PR-1 §5).
