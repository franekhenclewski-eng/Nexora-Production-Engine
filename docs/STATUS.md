# NEXORA — Project Status

_Last updated: 2026-12-22_

## Roadmap position: `NEXORA-RM-1` Stage I — Foundation & Stabilization, Part I in progress (v0.1.0)

The product roadmap is [`docs/roadmap/MASTER-ROADMAP.md`](roadmap/MASTER-ROADMAP.md) (`NEXORA-RM-1`, adopted
2026-12-20, version 1.1 since 2026-12-21). Under its execution rules (§4), every stage starts with an assessment of
the repository, and a stage counts as complete only with verification evidence against its exit criteria. This file
records the current position, those assessments and that evidence; a Part's detailed tasks are in its Part document.
**Stage 0 is complete** (closed 2026-12-21, evidence below). It was recorded then as "Stage I" (commit ce1d393,
merged in 9a6357e); the user renumbered it on 2026-12-21. **Stage I — Foundation & Stabilization is in progress**
with its Part I ([`docs/roadmap/stage-1/PART-I.md`](roadmap/stage-1/PART-I.md)); Stage II has not started.

### Stage 0 — Initial Foundation: complete (assessed 2026-12-20, closed 2026-12-21)

Stage 0 was assessed and closed against the scope that version 1.0 of the roadmap gave Stage I, listed here.

| Scope item (roadmap 1.0) | Verification evidence | Remaining (not a Stage 0 blocker) |
| --- | --- | --- |
| Architecture and module ownership | [`docs/architecture/OVERVIEW.md`](architecture/OVERVIEW.md) and its ADRs; one shared domain contract (`src/types.ts`); the module-ownership review of 2026-12-21 below: one owner per code module; one duplicated procedure (intake, agent vs Skill) recorded as follow-up 1 | The follow-ups listed under the review |
| Planning engine, classification, dependency detection, adaptive workflows | Five review rounds against a corpus of about 4,000 EN/PL phrases; regression tests for every fix; 16 catalog workflows validated by `validateCatalog`; `npm run verify` green on `main` | The residual misreadings under "Known limitations" below: documented limitations of the keyword classifier; every later fix adds a regression test |
| Claude Code agents and Skills | 5 agents and 3 Skills that reference `NEXORA-OP-1`; `check:policy` keeps the references and the frontmatter in place; `tests/workflows.test.ts` checks every agent and Skill a catalog workflow names against the files in `.claude/`, and that each one is named by at least one workflow (P5, follow-up 2) | Exercising them on a real website project depends on Stage II (a dependency, not a Stage 0 blocker) |
| Graphify findings and repository quality | Ledger at 101 findings (GF-0001–GF-0101): 95 `fixed`, 6 `false-positive` (GF-0056, GF-0058, GF-0060, GF-0093, GF-0098, GF-0100, non-blocking, with test evidence) and 0 open; `check:ledger` re-runs the evidence in CI. All 10 inline findings Graphify posted on PR #2 (its reviews of b88500b, 4b2688a and 5fa82a2) triage as known and resolved (`npm run graphify:triage`: 0 new, 0 known open); its review of PR #2's last head a46cac6 posted no new inline finding. The 11 defects the independent review of PR #1's unreviewed `d06c5ce..6e147ee` found were all fixed in PR #2 and are entries of their own since P26 (GF-0082–GF-0092, origin `agent-review`) | Graphify's summary of the a46cac6 review still counts 8 earlier findings as open, although the ledger resolves every one of them (for example GF-0047, `fixed`); the gate counts such a head review once every carried finding was posted on the PR and is resolved in the ledger (PR #3; its review findings GF-0057–GF-0066 resolved) |
| GitHub integration, CI, security, operating policies | PR #2 merged into `main` on 2026-12-21 as a202181 (its last head a46cac6: Verify and CodeQL success); CI on `main` at a202181: Verify, Analyze (javascript-typescript) ×2, Analyze (actions) and Upload Results all `success` (read with `gh api` on 2026-12-21); `Protect-main` ruleset; guard-rail hook (frozen after PR #2); gated merge `npm run merge-pr` with full merge autonomy (§2.5). PR #2 was the last PR opened by the agent that the user merged by hand | — |
| Limitations that could block later stages | No project scaffolding or starter templates (Stage II); "Nexora documents" holds no Word templates yet (Stage IV); the classifier uses keywords | Carried to the stages named |

#### Module-ownership review (2026-12-21, `NEXORA-RM-1` §2.4)

Checked: the module table of OVERVIEW §2 against every file in `src/` (24), `scripts/` (3), `.claude/agents/` (5),
`.claude/skills/` (3) and `workflows/catalog/` (16).

- **Planning engine:** one module per pipeline step (brief → analysis → stack → dependencies → workflows →
  integrations → plan → report), one shared contract (`src/types.ts`), and each shared predicate defined once
  (OVERVIEW "Shared predicates"), so stack selection, gaps, dependencies and workflow conditions read the same rule.
  No file imports itself through a chain (no file-level cycle), but `src/analysis/` and `src/stack/` depend on
  each other through shared predicates: `src/analysis/gaps.ts` uses `mustUsePlatforms` and
  `migrationSourcePlatforms` from `src/stack/select.ts`, which uses `containsTerm` and `isDynamicProfile` from
  `src/analysis/`. Recorded as a known exception (follow-up 5).
- **Repository tooling** stays outside the engine: `src/quality/` (ledger, triage, evidence) and `src/github/` (the
  gate, which reads the ledger through `src/quality/`) are not imported by the engine; `scripts/check-policy.mjs`
  (policy integrity), `scripts/hooks/guard-git.mjs` (guard rails) and `scripts/merge-pr.mjs` (runs `main`'s gate)
  have one job each.
- **Execution layer:** each agent owns one lifecycle role (intake, architecture, implementation, QA, PR); the PR
  steward follows the `nexora-pr-lifecycle` Skill, which follows `docs/workflows/PR-LIFECYCLE.md`; one catalog
  workflow per lifecycle phase or capability (file stem = id).
- **Fixed here (documentation only):** the OVERVIEW module table left out `src/index.ts` (public API) and
  `scripts/merge-pr.mjs` (the gate's wrapper); both rows are added.
- **Follow-ups** (small, not Stage 0 blockers; each is taken up in its own PR or in a bundle of independent topics,
  NEXORA-OP-1 §2.3). Stage I Part I takes up 1 as
  NX-AUD-066 (P3) and 2 as NX-AUD-034 (P5); 4 is NX-AUD-078 and 5 is NX-AUD-031, both deferred to Stage II (P2
  corrects only 031's OVERVIEW diagram); 3 is taken up in part as NX-AUD-065 (P3: the PR steward's restatement left out
  the ancestor condition). The five, with the plan in [`PART-I.md`](roadmap/stage-1/PART-I.md) §3:
  1. The intake procedure is written twice, in the `nexora-intake-analyst` agent and in the `nexora-intake` Skill,
     with small differences; the agent should follow the Skill, as the PR steward follows `nexora-pr-lifecycle`.
     Taken up in P3 (NX-AUD-066): the agent now follows the Skill without restating its steps. Besides the
     client-data rule the Skill also states, it adds the plan review, the blocking questions routed into its
     hand-back, the read-only Microsoft 365 rule and the hand-back to the main session.
  2. `tests/workflows.test.ts` checks the `agents` and `skills` a catalog workflow names against a hardcoded list
     (`KNOWN_AGENTS`, `KNOWN_SKILLS`), not against `.claude/` (all exist today); derive that list from
     `.claude/agents/` and `.claude/skills/` so a rename or removal fails, before Stage III executes workflows by
     those names. Taken up in P5 (NX-AUD-034): the test now derives both lists from `.claude/`, checks that each
     file's `name:` matches it, and shows that a copy of `.claude/` without the architect fails.
  3. The §2.5 merge conditions are restated in seven documents (CLAUDE.md, PR-LIFECYCLE, GUARD-RAILS,
     GRAPHIFY-LEDGER, this file, the `nexora-pr-lifecycle` Skill and the PR steward); tests keep them consistent,
     but every rule change touches all seven.
  4. `src/analysis/features.ts` (about 2,900 lines of EN/PL keyword rules) has one owner but is large; split it by
     capability family if Stage II adds rules to it. The hook (about 5,600 lines) stays frozen (`NEXORA-OP-1` §2.3).
  5. `src/analysis/` and `src/stack/` import each other (see "Planning engine" above); in Stage II, move
     the shared tables into a `src/knowledge/` leaf module so imports run one way (Part I finding 031).

### Stage I — Foundation & Stabilization: in progress (Part I started 2026-12-21)

Part I (repository audit, architectural assessment and production foundation) holds its tasks in
[`docs/roadmap/stage-1/PART-I.md`](roadmap/stage-1/PART-I.md). Its audit of `main` at 9a6357e (preflight
`npm run verify`: 3961 tests, policy integrity, ledger 56/56 resolved, build; CI green) assessed 64 components (4
production-ready, 37 ready with documented limitations, 10 needing improvement, 12 not implemented, 1 blocked on the
user's templates) and confirmed 80 findings (NX-AUD-001 to NX-AUD-080; none critical, 20 medium, 47 low, 13 info)
by adversarial verification. Those in Part I's scope are taken up in five waves of PRs (P1–P27; independent ones bundled, `NEXORA-OP-1` §2.3):
documentation and tests, the planning engine, the plan contract, CI and governance, and error intelligence; the rest
are user actions, deferred to named later stages or recorded as known limitations (`PART-I.md` §3). The Stage I exit
criteria are in the roadmap (§3).

### Stage II assessment — after Stage I

The first step of Stage II (`NEXORA-RM-1` §4), not yet started. Its inputs: the plan schema (`ProjectPlan` in
`src/types.ts`, runtime schema `ProjectPlanSchema`, produced by `buildPlan`; version policy in
[OVERVIEW](architecture/OVERVIEW.md) §2, "Plan contract"), the workflow catalog (`workflows/catalog/`, 16
workflows) and the agents and Skills (`.claude/agents/`, `.claude/skills/`). Detailed plans are written only once
the assessment is done.

**Dependencies between stages:** each stage's "Depends on" line in the roadmap ([`NEXORA-RM-1` §3](roadmap/MASTER-ROADMAP.md#3-master-roadmap)).

| Area | State |
| --- | --- |
| Operating policy `NEXORA-OP-1` | ✅ Adopted, persisted, referenced from CLAUDE.md, workflow docs, standards, agents, Skills; enforced by `npm run check:policy` |
| Principle `NEXORA-PR-1` (minimal intake, adaptive workflows) | ✅ Adopted and implemented by the planning engine |
| Planning engine (brief → plan) | ✅ Brief schema, EN/PL feature normalization (capabilities, standard pages, custom features; fully negated features are marked `excluded` and reported as such), classification, locales, gap analysis with assumptions, stack selection (honours `constraints.mustUse` platforms and migration source platforms), dependency detection, adaptive workflow planner, client documents, Markdown/JSON report, plan provenance and identity (planning date, engine version, the embedded brief and its digest, project slug), CLI (deadline checked against the planning date, `--today`) |
| Workflow catalog | ✅ 16 lifecycle workflows (intake → maintenance) with adaptation rules; payments without a shop use `payments-integration` |
| Claude Code agents / Skills | ✅ 5 agents, 3 Skills |
| CI | ✅ GitHub Actions `ci.yml` (lint, typecheck, tests, policy integrity, Graphify ledger evidence, build, Graphify ledger transitions, CLI smoke test, prod dependency audit) |
| Microsoft 365 "Nexora documents" | ✅ Folder located (OneDrive root), registered in `integrations/microsoft365/nexora-documents.json`; **empty — templates pending** |

## Next steps (in `NEXORA-RM-1` stage order; detailed plans only when a stage or Part starts, in its Part document)

1. **Stage I Part I:** the PRs of its plan ([`PART-I.md`](roadmap/stage-1/PART-I.md) §3), independent ones bundled, then its
   final engineering report and the check of the Stage I exit criteria.
2. **Stage II:** start with the Stage II assessment (inputs above), then project scaffolding, i.e. a starter
   repository per plan (Astro / Next.js templates) generated from `nexora plan`, together with design-system
   generation.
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
  misreadings, first listed against the pushed head 71731a9 and re-checked on 2026-12-21 at `main` 994a77e by
  planning a one-feature brief per example (the earlier example "Buy tickets online, free brochure included" now
  keeps its sale, so it is replaced):
  - a shop that gives a free brochure as a gift can lose the sale ("Buy tickets online with a free brochure" gets no
    capability);
  - a booking followed by an ordered non-sale item (medical documents, free items, shuttles, floor plans, transcripts) can
    become e-commerce;
  - "taksówkarz" (taxi-driver) wording, driving-school "przejazd" rides, and "Zamów stolik" followed by goods wording
    (assembly, warranty, collection, cash on delivery) can be misread as rides or bookings;
  - in-kind food-bank donations outside the listed items (time, skills, clothes, toys, blankets) count as payments;
  - "Reserve a book" (a library hold) is booking; a required sign-up before a bare booking verb loses user accounts;
    "Discount voucher shop" gets no capability (planned as a custom feature).
- Language detection (`src/analysis/locale.ts`): a brief counts as Polish when its text has Polish diacritics, an
  audience region names Poland, or at least two words of a short list of Polish function and business words appear
  in their listed forms. A Polish brief written without diacritics and using other or inflected words (for example
  "Wizytowka lokalnej piekarni", "Wiecej zamowien tortow", "galeria wypiekow") is planned as English (`en`). The
  inferred language is shown as a `locales` assumption in the plan, and `project.locales` sets it explicitly;
  better detection (inflected forms, n-gram scoring) is deferred to Stage II (NX-AUD-045).
- Stack and dependency recommendations are defaults; versions and providers are confirmed in the architecture workflow.
- Microsoft 365 connector scopes (`Files.Read.All`, `Files.ReadWrite.All`) are account-wide; keeping the work inside
  "Nexora documents" is procedural, not technical. Client data lives in its `Clients/<project>/` subfolders, with
  the access and retention rules of [MICROSOFT-365.md §6](integrations/MICROSOFT-365.md#6-client-data) (NX-AUD-015,
  019).
- Commit metadata is public: some commits by the account owner, PR merge commits included, carry a personal e-mail
  address in their author field. It stays in the history, since removing it would need a history rewrite (NEXORA-OP-1 §3). For future
  commits the account owner can turn on GitHub's "Keep my email addresses private" and "Block command line pushes
  that expose my email" settings. The commits the agent authors use a no-reply address, but the merge
  commits GitHub creates for a gated merge carry the account owner's address until the first setting is on
  (NX-AUD-020).
- NEXORA subagents get only read-only MCP tools plus the PR-activity subscription: Graphify review tools (`nexora-pr-steward`), Context7 (`nexora-architect`) and the Microsoft 365 folder read (`nexora-intake-analyst` only). Every Microsoft 365 write, and every Microsoft 365 step of another agent's workflow, stays in the main session ([OVERVIEW §7](architecture/OVERVIEW.md#7-execution-layer)).
- Guard rails for NEXORA-OP-1 §3, in two layers:
  - **Deny rules** in `.claude/settings.json` block force-push, pushes to `main`, remote branch deletion, hard reset, destructive `git clean`, history rewrites and raw PR merges.
  - **`scripts/hooks/guard-git.mjs`**, a PreToolUse hook, parses each Bash command with a shell-aware parser and follows substitutions, nested shells, `eval`, wrappers, package runners, interpreters, the repository a command targets (`-C`, `cd`) and branch switches earlier in the same line; scripts computed at run time and then executed fail closed. It also denies `gh api` writes that delete or force-update refs, merge into `main` or change rulesets.
  - `check:policy` fails if any deny rule or the hook registration is removed.
  - Limits: these are guard rails, not a sandbox ([threat model and residual limits](quality/GUARD-RAILS.md)): a script written to a file and run later, and aliases in configuration files, are not seen; some honest commands are denied by design (e.g. `eval "$(ssh-agent -s)"`). The policy itself still binds.
  - Server side: the GitHub ruleset **Protect-main** binds everyone on `main`. The admin bypass was narrowed to *pull requests only* by the owner on 2026-12-20, so a direct push, force-push or deletion of `main` is rejected by GitHub for this session's credentials too. An admin can still merge a PR without meeting the rules or edit the ruleset; the policy, the hook and the gated merge (which never merges a `blocked` PR) cover those ([details](quality/GUARD-RAILS.md)).
- NEXORA-OP-1 §2.5 (2026-12-20, on the user's instruction; full merge autonomy since the amendment of 2026-12-20): the agent merges every ready PR it opened into `main` itself, only through the gated `npm run merge-pr -- <n>` ([`src/github/`](../src/github/merge-pr-cli.ts)), permission-core PRs included (the policy, the hook, the gate, CI, `.claude` settings, `package.json` scripts), with no go-ahead from the user. PR #2 (merged into `main` on 2026-12-21 as a202181) was the last PR opened by the agent that the user merged by hand. The gate merges exactly the evaluated head SHA, and only when the PR is open, from this repository, opened by the account the gate runs as (a PR opened by anyone else is left to the user, so third-party code in this public repository does not reach `main` through the agent), judged by `main`'s own gate files (the wrapper runs them from a fresh checkout of `main`, and gate integrity compares the three gate files with `main`'s, so a PR cannot change the gate files that judge it; its CI, `check:policy`, wrapper and `merge-pr` script are not compared: its own `ci.yml` and `check:policy` produce its Verify check, and run from the PR branch its own wrapper and `merge-pr` script would decide which gate runs, so the command runs from a checkout of `main`'s commit, never from the PR branch), with `main`'s server rules in place, every check completed, every Verify run (from the pinned app) green, no failed check, a settled Graphify review made for this PR (Graphify's own app, completed at least 5 minutes ago with its verdict — a score out of 5; "Not reviewed" and the "Review started for this commit" placeholder are not reviews — its inline findings posted, or, for a head review, only findings carried from the PR's earlier reviews, all posted and resolved, with Graphify's reviews numbered 1 to N without a gap; no re-run of it pending) of the head, or of an older commit of the PR when that commit is an ancestor of the head and the ledger is the only path that differs between their trees (GF-0047), every finding posted on the PR, on any commit, resolved in the ledger, with every commit Graphify posted it on in its entry's `heads` (NEXORA-OP-1 §11.4), and GitHub reporting it `clean` (or `unstable` only because of the Graphify app's queued, running or neutral run). When more than the ledger changed after the reviewed commit, the gate waits (exit 3) while Graphify's run on the head is queued or in progress and then refuses (exit 1) until Graphify reviews the head; Graphify does not review a merged PR (PR #1's final head 6e147ee was merged while its Graphify run waited, and Graphify then completed that run as "Not reviewed: the pull request was merged first"), so nothing is triaged "after the merge". A head review that has completed — clean or with findings, made for this PR or for another — is never passed over for an older one. After the merge request the gate reads the PR again and reports merged, not merged (only after GitHub definitely refused it) or unknown — exit 0, 1 or 2 (GF-0051). Removed with the go-ahead: the permission-core ("protected-paths") condition with its path list, lockfile and bin checks and `.claude` permission-key parsing; the go-ahead option and its PR comment (GF-0052, GF-0053); the ledger's independent-review records. The protected paths also kept the agent from merging on its own a PR that changes the CI, `check:policy`, the wrapper or the `merge-pr` script that check it; that went with them. Raw merge commands stay denied, including endpoint spellings that only GitHub's routing or the shell completes; `check:policy` (the copy in the PR's own Verify run) keeps the gate in place. Used for the merge of PR #1 into `main` (merge commit 89e2e3b).
- NEXORA-OP-1 §11 (2026-12-20): GitHub and Graphify compatibility is verified after every push and every error is fixed. Graphify findings are recorded in [`docs/quality/graphify-ledger.json`](quality/graphify-ledger.json) and triaged with `npm run graphify:triage` ([procedure](quality/GRAPHIFY-LEDGER.md)), so a finding that recurs after it was fixed is re-verified by its evidence instead of re-worked. Ledger at 101 findings (GF-0001–GF-0101): 95 are `fixed` and 6 are `false-positive` (GF-0056, GF-0058, GF-0060, GF-0093, GF-0098, GF-0100, non-blocking, with test evidence); 0 open. The independent review of PR #1's `d06c5ce..6e147ee` (11 defects: 5 in the guard, 2 in the gate, 4 elsewhere, all fixed in PR #2) is described in [GRAPHIFY-LEDGER.md](quality/GRAPHIFY-LEDGER.md#a-head-graphify-has-not-reviewed); since P26 each defect has an ordinary entry (GF-0082–GF-0092, origin `agent-review`), which unlocks no merge. The gate refuses a merge while any entry is open; `npm run check:ledger` re-runs every cited test and checks every cited document on each `verify` and in CI, and `check:policy` keeps §11, the ledger, its tests and the evidence check wired in.
- No website has been produced end-to-end yet; execution layer is defined (agents, Skills, workflows) but not automated beyond planning.
