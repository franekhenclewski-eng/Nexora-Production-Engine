# NEXORA — Project Status

_Last updated: 2026-12-20_

## Roadmap position: `NEXORA-RM-1` Stage I — Foundation & Stabilization (in progress, v0.1.0)

The product roadmap is [`docs/roadmap/MASTER-ROADMAP.md`](roadmap/MASTER-ROADMAP.md) (`NEXORA-RM-1`, adopted
2026-12-20). Under its execution rules (§4), every stage starts with an assessment of the repository, and a stage
counts as complete only with verification evidence. This file records that assessment.

### Stage I assessment (2026-12-20)

| Stage I scope item | Evidence now | Open |
| --- | --- | --- |
| Architecture and module ownership | [`docs/architecture/OVERVIEW.md`](architecture/OVERVIEW.md) and its ADRs; one shared domain contract (`src/types.ts`) | No module-ownership review against the roadmap yet |
| Planning engine, classification, dependency detection, adaptive workflows | Five review rounds against a corpus of about 4,000 EN/PL phrases; regression tests for every fix; 16 catalog workflows | The residual misreadings listed under "Known limitations" below |
| Claude Code agents and Skills | 5 agents and 3 Skills that reference `NEXORA-OP-1`; `check:policy` keeps the references in place | Not yet exercised on a real website project (that needs Stage II) |
| Graphify findings and repository quality | Ledger at 56 findings (GF-0001–GF-0056): 55 `fixed`, 1 `false-positive` (GF-0056, non-blocking, with test evidence) and 0 open, with evidence that `check:ledger` re-runs in CI | Graphify never reviewed PR #1's last changes (`d06c5ce..6e147ee`), because it skips merged PRs; an independent review of them in the follow-up PR found 11 defects, all fixed there |
| GitHub integration, CI, security, operating policies | Green CI (Verify and CodeQL) on `main`; `Protect-main` ruleset; guard-rail hook; gated merge `npm run merge-pr` | PR #2: the §11 rule for a head with no Graphify review, the gate running from a fresh checkout of `main`, fixes to the hook's known false positives, and full merge autonomy (§2.5). PR #2 is the last PR opened by the agent that the user merges by hand |
| Limitations that could block later stages | No project scaffolding or starter templates (Stage II); "Nexora documents" holds no Word templates yet (Stage IV); the classifier uses keywords | — |

**Stage I is not complete.** It closes when PR #2, which fixes every defect the independent review of
`d06c5ce..6e147ee` found and gives the agent full merge autonomy, is merged with CI green. PR #2 is the last PR
opened by the agent that the user merges by hand: from then on the agent merges every ready PR it opened through
`npm run merge-pr` (NEXORA-OP-1 §2.5); a PR opened by another account is still left to the user.

**Dependencies between stages:**

- Stage II builds on Stage I's plan schema and workflow catalog.
- Stage III's QA automation (Playwright, axe, Lighthouse) needs the websites that Stage II produces.
- Stage IV needs the Word templates uploaded to "Nexora documents". Hosting, domain and VPS choices that cost money
  need the user's authorization (`NEXORA-OP-1` §4.1).

| Area | State |
| --- | --- |
| Operating policy `NEXORA-OP-1` | ✅ Adopted, persisted, referenced from CLAUDE.md, workflow docs, standards, agents, Skills; enforced by `npm run check:policy` |
| Principle `NEXORA-PR-1` (minimal intake, adaptive workflows) | ✅ Adopted and implemented by the planning engine |
| Planning engine (brief → plan) | ✅ Brief schema, EN/PL feature normalization (capabilities, standard pages, custom features; fully negated features are marked `excluded` and reported as such), classification, locales, gap analysis with assumptions, stack selection (honours `constraints.mustUse` platforms and migration source platforms), dependency detection, adaptive workflow planner, client documents, Markdown/JSON report, CLI (deadline checked against the planning date, `--today`) |
| Workflow catalog | ✅ 16 lifecycle workflows (intake → maintenance) with adaptation rules; payments without a shop use `payments-integration` |
| Claude Code agents / Skills | ✅ 5 agents, 3 Skills |
| CI | ✅ GitHub Actions `ci.yml` (lint, typecheck, tests, policy integrity, Graphify ledger evidence, build, CLI smoke test, prod dependency audit) |
| Microsoft 365 "Nexora documents" | ✅ Folder located (OneDrive root), registered in `integrations/microsoft365/nexora-documents.json`; **empty — templates pending** |

## Next steps (in `NEXORA-RM-1` stage order; detailed plans only when a stage starts)

1. **Stage I:** the user merges PR #2 by hand (the §11 rule, guard and gate fixes, the fixes of every defect the
   independent review of `d06c5ce..6e147ee` found, full merge autonomy) — the last PR opened by the agent that the
   user merges by hand; then check module ownership against the roadmap and close Stage I with evidence.
2. **Stage II:** project scaffolding, i.e. a starter repository per plan (Astro / Next.js templates) generated from
   `nexora plan`, together with design-system generation.
3. **Stage III:** execution automation, i.e. per-workflow runbooks that agents execute (audit, design system, QA with
   Playwright, axe and Lighthouse).
4. **Stage IV:** upload the Word templates to "Nexora documents" and sync the registry statuses
   (`nexora-client-documents` Skill); add deployment and handover workflows.
5. **Stage V:** a feedback loop that records what was learned on delivered projects into catalog rules and
   regression briefs.

## Known limitations

- Feature normalization is keyword-based (EN/PL); ambiguous phrases may be misread — every fix adds a regression test.
  Five review rounds on this branch (a probe corpus of about 4,000 EN/PL phrases) fixed several hundred misreadings and
  stopped when further rounds no longer converged: each new narrow rule shifted other rare phrasings. Known residual
  misreadings, versus the pushed head 71731a9:
  - a shop that gives a free brochure as a gift can lose the sale ("Buy tickets online, free brochure included");
  - a booking followed by an ordered non-sale item (medical documents, free items, shuttles, floor plans, transcripts) can
    become e-commerce;
  - "taksówkarz" (taxi-driver) wording, driving-school "przejazd" rides, and "Zamów stolik" followed by goods wording
    (assembly, warranty, collection, cash on delivery) can be misread as rides or bookings;
  - in-kind food-bank donations outside the listed items (time, skills, clothes, toys, blankets) count as payments;
  - "Reserve a book" (a library hold) is booking; a required sign-up before a bare booking verb loses user accounts;
    "Discount voucher shop" loses payments.
- Stack and dependency recommendations are defaults; versions and providers are confirmed in the architecture workflow.
- NEXORA subagents get only read-only MCP tools (Graphify review, Context7, Microsoft 365 folder read) plus the PR-activity subscription; Microsoft 365 writes stay in the main session.
- Guard rails for NEXORA-OP-1 §3, in two layers:
  - **Deny rules** in `.claude/settings.json` block force-push, pushes to `main`, remote branch deletion, hard reset, destructive `git clean`, history rewrites and raw PR merges.
  - **`scripts/hooks/guard-git.mjs`**, a PreToolUse hook, parses each Bash command with a shell-aware parser and follows substitutions, nested shells, `eval`, wrappers, package runners, interpreters, the repository a command targets (`-C`, `cd`) and branch switches earlier in the same line; scripts computed at run time and then executed fail closed. It also denies `gh api` writes that delete or force-update refs, merge into `main` or change rulesets.
  - `check:policy` fails if any deny rule or the hook registration is removed.
  - Limits: these are guard rails, not a sandbox ([threat model and residual limits](quality/GUARD-RAILS.md)): a script written to a file and run later, and aliases in configuration files, are not seen; some honest commands are denied by design (e.g. `eval "$(ssh-agent -s)"`). The policy itself still binds.
  - Server side: the GitHub ruleset **Protect-main** binds everyone on `main`. The admin bypass was narrowed to *pull requests only* by the owner on 2026-12-20, so a direct push, force-push or deletion of `main` is rejected by GitHub for this session's credentials too. An admin can still merge a PR without meeting the rules or edit the ruleset; the policy, the hook and the gated merge (which never merges a `blocked` PR) cover those ([details](quality/GUARD-RAILS.md)).
- NEXORA-OP-1 §2.5 (2026-12-20, on the user's instruction; full merge autonomy since the amendment of 2026-12-20): the agent merges every ready PR it opened into `main` itself, only through the gated `npm run merge-pr -- <n>` ([`src/github/`](../src/github/merge-pr-cli.ts)), permission-core PRs included (the policy, the hook, the gate, CI, `.claude` settings, `package.json` scripts), with no go-ahead from the user. PR #2 is the last PR opened by the agent that the user merges by hand. The gate merges exactly the evaluated head SHA, and only when the PR is open, from this repository, opened by the account the gate runs as (a PR opened by anyone else is left to the user, so third-party code in this public repository does not reach `main` through the agent), judged by `main`'s own gate files (the wrapper runs them from a fresh checkout of `main`, and gate integrity compares the three gate files with `main`'s, so a PR cannot change the gate files that judge it; its CI, `check:policy`, wrapper and `merge-pr` script are not compared: its own `ci.yml` and `check:policy` produce its Verify check, and run from the PR branch its own wrapper and `merge-pr` script would decide which gate runs, so the command runs from a checkout of `main`'s commit, never from the PR branch), with `main`'s server rules in place, every check completed, every Verify run (from the pinned app) green, no failed check, a settled Graphify review made for this PR (Graphify's own app, completed at least 5 minutes ago with its verdict — a score out of 5; "Not reviewed" and the "Review started for this commit" placeholder are not reviews — its inline findings posted) of the head, or of an older commit of the PR when that commit is an ancestor of the head and the ledger is the only path that differs between their trees (GF-0047), every finding posted on the PR, on any commit, resolved in the ledger, and GitHub reporting it `clean` (or `unstable` only because of the Graphify app's queued, running or neutral run). When more than the ledger changed after the reviewed commit, the gate waits (exit 3) while Graphify's run on the head is queued or in progress and then refuses (exit 1) until Graphify reviews the head; Graphify does not review a merged PR (PR #1's final head 6e147ee was merged while its Graphify run waited, and Graphify then completed that run as "Not reviewed: the pull request was merged first"), so nothing is triaged "after the merge". A head review that has completed — clean or with findings, made for this PR or for another — is never passed over for an older one. After the merge request the gate reads the PR again and reports merged, not merged (only after GitHub definitely refused it) or unknown — exit 0, 1 or 2 (GF-0051). Removed with the go-ahead: the permission-core ("protected-paths") condition with its path list, lockfile and bin checks and `.claude` permission-key parsing; the go-ahead option and its PR comment (GF-0052, GF-0053); the ledger's independent-review records. The protected paths also kept the agent from merging on its own a PR that changes the CI, `check:policy`, the wrapper or the `merge-pr` script that check it; that went with them. Raw merge commands stay denied, including endpoint spellings that only GitHub's routing or the shell completes; `check:policy` (the copy in the PR's own Verify run) keeps the gate in place. Used for the merge of PR #1 into `main` (merge commit 89e2e3b).
- NEXORA-OP-1 §11 (2026-12-20): GitHub and Graphify compatibility is verified after every push and every error is fixed. Graphify findings are recorded in [`docs/quality/graphify-ledger.json`](quality/graphify-ledger.json) and triaged with `npm run graphify:triage` ([procedure](quality/GRAPHIFY-LEDGER.md)), so a finding that recurs after it was fixed is re-verified by its evidence instead of re-worked. Ledger at 56 findings (GF-0001–GF-0056): 55 are `fixed` and 1 is `false-positive` (GF-0056, non-blocking, with test evidence); 0 open. The independent review of PR #1's `d06c5ce..6e147ee` (11 defects: 5 in the guard, 2 in the gate, 4 elsewhere, all fixed in PR #2) is described in [GRAPHIFY-LEDGER.md](quality/GRAPHIFY-LEDGER.md#a-head-graphify-has-not-reviewed); the ledger holds no independent-review records. The gate refuses a merge while any entry is open; `npm run check:ledger` re-runs every cited test and checks every cited document on each `verify` and in CI, and `check:policy` keeps §11, the ledger, its tests and the evidence check wired in.
- No website has been produced end-to-end yet; execution layer is defined (agents, Skills, workflows) but not automated beyond planning.
