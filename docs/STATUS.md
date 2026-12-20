# NEXORA — Project Status

_Last updated: 2026-12-20_

## Current phase: Foundation (v0.1.0)

| Area | State |
| --- | --- |
| Operating policy `NEXORA-OP-1` | ✅ Adopted, persisted, referenced from CLAUDE.md, workflow docs, standards, agents, Skills; enforced by `npm run check:policy` |
| Principle `NEXORA-PR-1` (minimal intake, adaptive workflows) | ✅ Adopted and implemented by the planning engine |
| Planning engine (brief → plan) | ✅ Brief schema, EN/PL feature normalization (capabilities, standard pages, custom features), classification, locales, gap analysis with assumptions, stack selection, dependency detection, adaptive workflow planner, client documents, Markdown/JSON report, CLI |
| Workflow catalog | ✅ 15 lifecycle workflows (intake → maintenance) with adaptation rules |
| Claude Code agents / Skills | ✅ 5 agents, 3 Skills |
| CI | ✅ GitHub Actions `ci.yml` (lint, typecheck, tests, policy integrity, build, CLI smoke test, prod dependency audit) |
| Microsoft 365 "Nexora documents" | ✅ Folder located (OneDrive root), registered in `integrations/microsoft365/nexora-documents.json`; **empty — templates pending** |

## Next steps

1. Upload Word templates to "Nexora documents"; sync registry statuses (`nexora-client-documents` Skill).
2. Project scaffolding: generate a starter repository per plan (Astro / Next.js templates) from `nexora plan`.
3. Execution automation: per-workflow runbooks that agents execute (audit, design system, QA with Playwright/axe/Lighthouse).
4. Feedback loop: record delivered-project learnings into catalog rules and regression briefs.

## Known limitations

- Feature normalization is keyword-based (EN/PL); ambiguous phrases may be misread — every fix adds a regression test.
- Stack and dependency recommendations are defaults; versions and providers are confirmed in the architecture workflow.
- NEXORA subagents get only read-only MCP tools (Graphify review, Context7, Microsoft 365 folder read) plus the PR-activity subscription; Microsoft 365 writes stay in the main session.
- `.claude/settings.json` deny rules block force-push, pushes to `main`, remote branch deletion, history rewrites and PR merges (NEXORA-OP-1 §3). Prefix rules are a guard rail, not a complete sandbox: the policy itself still binds.
- No website has been produced end-to-end yet; execution layer is defined (agents, Skills, workflows) but not automated beyond planning.
