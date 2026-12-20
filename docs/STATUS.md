# NEXORA — Project Status

_Last updated: 2026-12-20_

## Current phase: Foundation (v0.1.0)

| Area | State |
| --- | --- |
| Operating policy `NEXORA-OP-1` | ✅ Adopted, persisted, referenced from CLAUDE.md, workflow docs, standards, agents, Skills; enforced by `npm run check:policy` |
| Principle `NEXORA-PR-1` (minimal intake, adaptive workflows) | ✅ Adopted and implemented by the planning engine |
| Planning engine (brief → plan) | ✅ Brief schema, EN/PL feature normalization (capabilities, standard pages, custom features; fully negated features are marked `excluded` and reported as such), classification, locales, gap analysis with assumptions, stack selection (honours `constraints.mustUse` platforms and migration source platforms), dependency detection, adaptive workflow planner, client documents, Markdown/JSON report, CLI (deadline checked against the planning date, `--today`) |
| Workflow catalog | ✅ 16 lifecycle workflows (intake → maintenance) with adaptation rules; payments without a shop use `payments-integration` |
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
- Guard rails for NEXORA-OP-1 §3, in two layers:
  - **Deny rules** in `.claude/settings.json` block force-push, pushes to `main`, remote branch deletion, hard reset, destructive `git clean`, history rewrites and PR merges.
  - **`scripts/hooks/guard-git.mjs`**, a PreToolUse hook, parses each Bash command token by token. It catches what glob rules cannot: `:branch` refspec deletions, combined short flags, `git -C`/`git -c` wrappers, and a push with no refspec while `main` is checked out.
  - `check:policy` fails if any deny rule or the hook registration is removed.
  - Limits: these are guard rails, not a sandbox. Commands run through another interpreter, such as `bash -c` or a script file, are not parsed, and the policy itself still binds. Branch protection on `main` (GitHub ruleset) is the server-side layer.
- NEXORA-OP-1 §11 (2026-12-20): GitHub and Graphify compatibility is verified after every push and every error is fixed. Graphify findings are recorded in [`docs/quality/graphify-ledger.json`](quality/graphify-ledger.json) and triaged with `npm run graphify:triage` ([procedure](quality/GRAPHIFY-LEDGER.md)), so a finding that recurs after it was fixed is re-verified by its evidence instead of re-worked. Ledger at 19 findings: 10 fixed (c0d0c4a), 9 open from the review of b083079.
- No website has been produced end-to-end yet; execution layer is defined (agents, Skills, workflows) but not automated beyond planning.
