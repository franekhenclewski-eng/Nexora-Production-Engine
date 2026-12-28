# NEXORA — Project Status

_Last updated: 2026-12-28_

## Roadmap position: `NEXORA-RM-1` Stage II — Website Production Engine, Part III in progress (v0.4.0)

The product roadmap is [`docs/roadmap/MASTER-ROADMAP.md`](roadmap/MASTER-ROADMAP.md) (`NEXORA-RM-1`, adopted
2026-12-20, version 1.8 since 2026-12-27). Under its execution rules (§4), every stage starts with an assessment of
the repository, and a stage counts as complete only with verification evidence against its exit criteria. This file
records the current position, those assessments and that evidence; a Part's detailed tasks are in its Part document.
**Stage 0 is complete** (closed 2026-12-21, evidence below). It was recorded then as "Stage I" (commit ce1d393,
merged in 9a6357e); the user renumbered it on 2026-12-21. **Stage I — Foundation & Stabilization is complete**
(closed 2026-12-23) with the verdict READY WITH DOCUMENTED LIMITATIONS; its two Part documents are linked in its record
below. **Stage II — Website Production Engine is in progress:** its Part I
([`docs/roadmap/stage-2/PART-I.md`](roadmap/stage-2/PART-I.md)) is complete, with the verdict READY WITH DOCUMENTED LIMITATIONS; its Part II
([`docs/roadmap/stage-2/PART-II.md`](roadmap/stage-2/PART-II.md)) is complete, with the verdict READY WITH DOCUMENTED LIMITATIONS; its Part III
([`docs/roadmap/stage-2/PART-III.md`](roadmap/stage-2/PART-III.md)) is in progress: it is assessed, the feature
rules are split for it, a plan lists the pages of its site, and a project has them and is compared with its plan. Its content and its functions are still to come.

### Stage 0 — Initial Foundation: complete (assessed 2026-12-20, closed 2026-12-21)

Stage 0 was assessed and closed against the scope that version 1.0 of the roadmap gave Stage I, listed here.

| Scope item (roadmap 1.0) | Verification evidence | Remaining (not a Stage 0 blocker) |
| --- | --- | --- |
| Architecture and module ownership | [`docs/architecture/OVERVIEW.md`](architecture/OVERVIEW.md) and its ADRs; one shared domain contract (`src/types.ts`); the module-ownership review of 2026-12-21 below: one owner per code module; one duplicated procedure (intake, agent vs Skill) recorded as follow-up 1 | The follow-ups listed under the review |
| Planning engine, classification, dependency detection, adaptive workflows | Five review rounds against a corpus of about 4,000 EN/PL phrases; regression tests for every fix; 16 catalog workflows validated by `validateCatalog`; `npm run verify` green on `main` | The residual misreadings under "Known limitations" below: documented limitations of the keyword classifier; every later fix adds a regression test |
| Claude Code agents and Skills | 5 agents and 3 Skills that reference `NEXORA-OP-1`; `check:policy` keeps the references and the frontmatter in place; `tests/workflows.test.ts` checks every agent and Skill a catalog workflow names against the files in `.claude/`, and that each one is named by at least one workflow (P5, follow-up 2) | Exercising them on a real website project depends on Stage II (a dependency, not a Stage 0 blocker) |
| Graphify findings and repository quality | Ledger at 246 findings (GF-0001–GF-0246): 178 `fixed`, 68 `false-positive` (GF-0056, GF-0058, GF-0060, GF-0093, GF-0098, GF-0100, GF-0106, GF-0107, GF-0114, GF-0115, GF-0118, GF-0119, GF-0131, GF-0134, GF-0136, GF-0137, GF-0140, GF-0141, GF-0142, GF-0144, GF-0147, GF-0149, GF-0150, GF-0151, GF-0152, GF-0155, GF-0156, GF-0159, GF-0161, GF-0162, GF-0164, GF-0167, GF-0168, GF-0170, GF-0172, GF-0174, GF-0175, GF-0178, GF-0179, GF-0180, GF-0181, GF-0183, GF-0185, GF-0186, GF-0187, GF-0189, GF-0190, GF-0191, GF-0192, GF-0193, GF-0194, GF-0195, GF-0196, GF-0207, GF-0211, GF-0212, GF-0213, GF-0219, GF-0221, GF-0222, GF-0224, GF-0225, GF-0226, GF-0228, GF-0230, GF-0231, GF-0232, GF-0239, non-blocking, with test or document evidence) and 0 open; `check:ledger` re-runs the evidence in CI. All 10 inline findings Graphify posted on PR #2 (its reviews of b88500b, 4b2688a and 5fa82a2) triage as known and resolved (`npm run graphify:triage`: 0 new, 0 known open); its review of PR #2's last head a46cac6 posted no new inline finding. The 11 defects the independent review of PR #1's unreviewed `d06c5ce..6e147ee` found were all fixed in PR #2 and are entries of their own since P26 (GF-0082–GF-0092, origin `agent-review`) | Graphify's summary of the a46cac6 review still counts 8 earlier findings as open, although the ledger resolves every one of them (for example GF-0047, `fixed`); the gate counts such a head review once every carried finding was posted on the PR and is resolved in the ledger (PR #3; its review findings GF-0057–GF-0066 resolved) |
| GitHub integration, CI, security, operating policies | PR #2 merged into `main` on 2026-12-21 as a202181 (its last head a46cac6: Verify and CodeQL success); CI on `main` at a202181: Verify, Analyze (javascript-typescript) ×2, Analyze (actions) and Upload Results all `success` (read with `gh api` on 2026-12-21); `Protect-main` ruleset; guard-rail hook (frozen after PR #2); gated merge `npm run merge-pr` with full merge autonomy (§2.5). PR #2 was the last PR opened by the agent that the user merged by hand | — |
| Limitations that could block later stages | Project scaffolding came with Stage II Part I; "Nexora documents" holds no Word templates yet (Stage IV); the classifier uses keywords | Carried to the stages named |

#### Module-ownership review (2026-12-21, `NEXORA-RM-1` §2.4)

Checked: the module table of OVERVIEW §2 against every file in `src/` (24), `scripts/` (3), `.claude/agents/` (5),
`.claude/skills/` (3) and `workflows/catalog/` (16).

- **Planning engine:** one module per pipeline step (brief → analysis → stack → dependencies → workflows →
  integrations → plan → report), one shared contract (`src/types.ts`), and each shared predicate defined once
  (OVERVIEW "Shared predicates"), so stack selection, gaps, dependencies and workflow conditions read the same rule.
  At the review no file imported itself through a chain (since P18 there is such a cycle through a type-only import, and
  a second directory loop, [OVERVIEW §1](architecture/OVERVIEW.md#1-system-shape)), but `src/analysis/` and
  `src/stack/` depend on each other through shared predicates: `src/analysis/gaps.ts` uses `mustUsePlatforms` and
  `migrationSourcePlatforms` from `src/stack/select.ts`, which uses `containsTerm` and `isDynamicProfile` from
  `src/analysis/`. Recorded then as a known exception (follow-up 5); both loops are gone since Stage II Part I (031).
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
  NX-AUD-066 (P3) and 2 as NX-AUD-034 (P5); 4 is NX-AUD-078 and 5 is NX-AUD-031, both deferred to Stage II and
  done there (P2 corrects only 031's OVERVIEW diagram); 3 is taken up in part as NX-AUD-065 (P3: the PR steward's
  restatement left out the ancestor condition), and the rest of 3 is a known limitation (remainders in §3). The five,
  with the plan in [`PART-I.md`](roadmap/stage-1/PART-I.md) §3:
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
  4. `src/analysis/features.ts` (about 3,400 lines of EN/PL keyword rules on 2026-12-22) has one owner but is
     large; split it by capability family if Stage II adds rules to it. The hook (about 5,800 lines) stays frozen
     (`NEXORA-OP-1` §2.3).
     Done in Stage II Part III (NX-AUD-078), when the file had 4,157 lines: the rules stand in ten modules in
     `src/analysis/features/`, `features.ts` is their public door, and `tests/import-boundaries.test.ts` holds their order.
  5. `src/analysis/` and `src/stack/` import each other (see "Planning engine" above); in Stage II, move
     the shared tables into a `src/knowledge/` leaf module so imports run one way (Part I finding 031). Done in Stage II
     Part I (P3); `tests/import-boundaries.test.ts` keeps it so.

### Stage I — Foundation & Stabilization: complete (Part I complete, Part II complete; closed 2026-12-23)

**Part I** (repository audit, architectural assessment and production foundation) audited `main` at 9a6357e: 64
components and 80 confirmed findings (NX-AUD-001 to NX-AUD-080; none critical, 20 medium, 47 low, 13 info). Its 27
packages (P1–P27) applied 55 of them; 005 is a user action, and 24 are deferred to a named stage or recorded as known
limitations. Of the 64 components 8 are now production-ready (4 before), 46 ready with documented limitations (37), 4
need improvement (10), 5 are not implemented (12; what remains is work of Stages II to IV) and 1 is blocked on the
user's templates. These are the counts at the close of Part I; the matrix of Part II, which joins the components, is the
current one and rates the brief schema and its loading as ready with documented limitations. The evidence, the readiness table and the requirements for Stage II are in the
[final engineering report](roadmap/stage-1/PART-I.md#6-final-engineering-report).

**Part II** (integration, end-to-end verification and readiness for Stage II) verified the parts together: 20 boundaries,
33 planning scenarios in Polish and English, the plan contract and the repository's controls. It confirmed 35 more findings
(NX-AUD-081 to NX-AUD-115; none critical, 5 high) and fixed 33, among them every high one; 085 and 096 belong to the
page generation and scaffolding of Stage II. Its readiness matrix, limitations and verdict are in its
[final engineering report](roadmap/stage-1/PART-II.md#6-final-engineering-report).

**Check of the Stage I exit criteria** ([`NEXORA-RM-1` §3](roadmap/MASTER-ROADMAP.md#stage-i--foundation--stabilization-complete)):

| Exit criterion | Evidence | State |
| --- | --- | --- |
| 1. `npm run verify` and CI on `main` pass, and the Graphify findings ledger has no open entry. | `main` at 0fbe13d (PR #22, the last package): `npm run verify` passes with 8,438 tests, every CI check succeeded, and the ledger has no open entry (128 entries); read on 2026-12-22 | Met |
| 2. Every audit finding of Part I is fixed with a regression test or a documentation change, or recorded as a known limitation, as a dependency of a named later stage or as a user action under `NEXORA-OP-1` §4; none is left unclassified. | `PART-I.md` §2 and §3; `tests/roadmap.test.ts` | Met |
| 3. A component-level production-readiness matrix covers every component, and each component not production-ready names its remaining findings or the stage that resolves it. | [`PART-I.md` §6.3](roadmap/stage-1/PART-I.md#63-component-readiness-now). Each such row names a finding, a stage, a user action or a known limitation. [`PART-II.md` §6.2](roadmap/stage-1/PART-II.md#62-production-readiness-matrix) brings it up to date after the integration audit | Met, counting a known limitation or a user action as a remaining finding |
| 4. The planning engine's output is pinned by golden example plans and a versioned plan contract that Stage II can consume, and findings have persistent identities, lifecycle states and recurrence records. | `tests/golden-plans.test.ts`, `tests/plan-schema.test.ts`, `tests/ledger-transitions.test.ts`. That Stage II can consume the contract is the verdict of [`PART-II.md` §5.1](roadmap/stage-1/PART-II.md#51-qualification-of-the-plan-contract), ready with documented limitations; `verifyPlan` is the entry point. When Stage I closed, reopens, recurrences and duplicates were shown on test data only; what has occurred since is under Known limitations | Met |

**What Stage I leaves to Stage II**, each before the work that needs it: a newer Node version by 2027-04-30 (007, done in Stage II Part I),
ids for the stack and the providers before scaffolding (030, 096, done in Stage II Part I), a list of pages before page generation (085, done in
Stage II Part III), the
isolation of projects and client data in its first Part (008, 039, done in Stage II Part I), the shared constants in a module
of their own (031, done in Stage II Part I), and the split of the feature rules before new ones (078, done in Stage II
Part III). The full register is in
[`PART-II.md` §5.2](roadmap/stage-1/PART-II.md#52-stage-ii-dependency-register).

### User actions outstanding

None of them blocks Stage II. Only the user can do them (`NEXORA-OP-1` §4); the agent does not change these settings.

- **Secret scanning and push protection** (NX-AUD-005): both are off on this public repository, as are validity checks
  and Dependabot security updates (read through the API on 2026-12-22). Stage IV needs the first two. The Dependabot
  alerts answered on 2026-12-22 with no alert in any state; the on/off setting itself is not readable by the agent.
- **Word templates** (NX-AUD-037): all ten in "Nexora documents" are missing; Stage IV needs them.
- **Destructive local git forms the hook still allows** (rest of NX-AUD-006): decide whether to accept them
  ([list](quality/GUARD-RAILS.md#frozen-after-pr-2-user-decision-2026-12-20)).
- **Security tab and Actions settings:** check the CodeQL alerts, the default token permissions, the allowed actions and
  the approval of fork PRs. The agent gets 403 for them, so their state is not verified.
- **E-mail privacy** (NX-AUD-020, optional): the two GitHub settings under "Known limitations".
- **Allow auto-merge** (optional): the setting is on; turning it off closes NX-AUD-087 on GitHub's side too.

### Stage II — Website Production Engine: in progress (Part I complete, Part II complete, Part III in progress)

**Part I** (production architecture and project scaffolding) built the generator: `npm run nexora -- generate` turns an approved
plan into a project of its own with Astro, Next.js or SvelteKit, installs and checks it, and refuses what it cannot build. The
projects were a start without content: the design system and the components came with Part II, and the pages and the features
come with Part III. The matrix of the example plans, the limitations and the verdict are in the
[final engineering report](roadmap/stage-2/PART-I.md#3-final-engineering-report).

**Part II** (design system and components) gave every generated project its look. The plan holds the design of the site, and each
project takes its colours, fonts, larger text sizes and corners from a file made for it, and the rest of its values from one that all
projects share. It came with 17 components, the same in each framework, held by one contract test and shown in a catalogue; its frame, start
pages and 404 pages are built from them. The check `design` holds the pages and the components to the design system in every project.
At its end trial briefs of many trades and formats were planned: 17 defects were corrected, and 13 points have their place in
the roadmap ([§1.6](roadmap/stage-2/PART-II.md#16-industries-and-formats-assessed-at-the-end-of-the-part)). A plan now also
names much of what it may have misread, and asks about it. The decisions are in
[ADR-0008](architecture/adr/0008-design-system-of-a-project.md); the matrix of the example plans, the limitations and the verdict are in
the [final engineering report](roadmap/stage-2/PART-II.md#3-final-engineering-report).

**Part III** (pages and website implementation) is in progress. It is assessed, and the assessment was compared with the repository
after the closing corrections of Part II (on `main` since d7013cc, #43): nothing in the plan of the work changed. The feature rules are split into ten modules (NX-AUD-078), and the 13
drafts of new example briefs stand in `tests/draft-briefs.ts`. Since engine 0.3.0 a plan lists the pages of its site with their addresses,
blocks and forms, the report shows them, and a plan whose pages do not agree with its features is refused.
Since engine 0.4.0 a plan also says who may see each page (everybody, guests with one password, people with an account) and whether
search engines may list the site (P8): an intranet, a wedding for guests, galleries of clients or a price list for
dealers get a server, the dependency and the question that belong to them. In a generated project such a page has `noindex`, as every page of a site that is not to be
listed, and the check `pages` holds the site to it; a site can be closed as a whole, start page included, in the three frameworks. Until P23a and P23b
build their protection such pages are closed: the server answers with the status 403 to everybody, the result of the run says so in a warning and in a limitation of high severity, and its status is never `generated`.
A project now has these pages in the three frameworks (P6a and P6b), except for the page of a single entry of a list, such as a product or an article, which comes with the entries: the generator writes them as data, one route builds them in advance and, with a server, a
second one makes the pages that belong to one request. Each page has its title, the header and footer, the choice of the language and a section for
each of its blocks; an unknown address gets a page in the words of its language. The interface speaks Polish, English and German, and English for every other language.
No block has content or a function yet, except for the choice of the language: a marked notice stands in the place of each. So no link leads to
the pages that a control or a payment will open (search, basket, checkout, result of a payment, sign-in, account); those for everybody open by their address, the account is closed, and the result of a run names them all.
Each run now compares the built site with its plan (P7). The new check `pages` of a project asks for every page in every language and looks for its blocks,
forms and connections; the engine holds what it found to the plan itself. A page, a route or a block that is missing gives no project. What is there and still open gives
`generated-with-warnings`, and the result (version 3) names it: the state of each page, function, connection, file, text and language, and each limitation with its effect,
its severity and what becomes of it. The status `generated` is for a site with nothing open, and no plan reaches it before the content comes (P11).
The header (P10) can hold a logo, languages and an action beside the entries, and marks the entry above the page. The pages fill the entries and the
languages; the logo comes with the client's files (P14) and the action with the way to the main outcome (P17). A page below another one shows the way up to the
start page above its heading; no plan has such a page yet but that of a single entry.
The components for the first pages are built (P4): pictures with a
required text or the statement that they are decoration, a box for a missing picture, a compact grid and one with a side column,
rows for prices and hours, badges, questions with their answers and large numbers. The second set is built, too (P15): tables, groups of
choices, a field for files, breadcrumbs and pagination; the components are now 25. But for the breadcrumbs, these
stand in the catalogue only, because no block has content yet. The
[document](roadmap/stage-2/PART-III.md) of the Part has the decisions, the sequence of pull requests, the completion criteria and the
28 defects that the assessment found (NX-AUD-167 to NX-AUD-194): nine are fixed (167 to 172, 186, 188 and 193), and each of the other 19, like the six that reviews of the first steps added (195 to 199, 201), has its pull request in
the sequence. One more (200) was found and fixed in P6a. The first five decisions are in
[ADR-0009](architecture/adr/0009-pages-of-a-generated-project.md): the plan lists the pages, and a check compares them
with the built site. For exit criterion 2 the document proposes a new wording about functions that wait for the client or that the
engine cannot build; it is not applied. The roadmap adds contributions of visitors to the scope of this Part, and names in the scopes of
three later Parts what this Part hands to them.

**Check of the Stage II exit criteria** ([`NEXORA-RM-1` §3](roadmap/MASTER-ROADMAP.md#stage-ii--website-production-engine)):

| Exit criterion | Evidence | State |
| --- | --- | --- |
| 1. For every example brief in `examples/briefs/` whose plan is not blocked, NEXORA generates a project repository from that plan that installs, builds and passes its own tests with no manual edits; a blocked brief yields no project. | Shown for the scaffolds with their design system and components: [`PART-II.md` §3.6](roadmap/stage-2/PART-II.md#36-matrix-of-the-example-plans), from the CI run on `main` at 8ef4631. The projects of that run have no pages of their plans; since P6b they have them, without content and functions | Met, except for projects with all their pages and features: open until Part IV |
| 2. Each generated project implements every page and capability its plan lists, checked against the plan by a test, not by hand. | Every page of the plan is in the project (P6b), except for the pages of single entries, which come with the entries. Every run compares the built site with the plan (P7), and defects planted in a clone of each variant show that a missing page, block, form, connection or language is found, and with a server a missing route. But of the capabilities only the choice of the language works. The result of each run says for each page and capability what is still open | Not met yet: open until Part III |
| 3. The minimal quality harness and the development secret handling run in every generated project. | [`PART-I.md` §3.4 and §3.5](roadmap/stage-2/PART-I.md#35-quality-harness), and [`PART-II.md` §3.5](roadmap/stage-2/PART-II.md#35-quality-harness) for the check `design`. The generator makes no project without a passed result of every check | Met |

### Stage II assessment (2026-12-23)

The first step of Stage II (`NEXORA-RM-1` §4), on `main` at 36d54b5. Details and evidence:
[`PART-I.md` §1](roadmap/stage-2/PART-I.md#1-assessment).

1. **Planning engine:** ready. All eleven example briefs give their golden plans, also on Node 24 and 26 and with a Turkish locale.
2. **Plan contract:** ready with documented limitations; a generator reads a plan with `verifyPlan`, while `readPlan` is for
   showing one. Missing for a generator: ids for the framework, back end, CMS, shop platform, hosting and providers, the runtime
   (static or server), a gap for a host that cannot run the framework, and a safe way to read a plan from a file. All of these
   were added on the same day (P4 and P6).
3. **Stack coverage:** three frameworks. Astro (6 example plans), Next.js (4, one of them blocked) and SvelteKit (1).
4. **Interfaces of the generator:** a verified plan in; an isolated project and a result a program can read out. It decides
   nothing about the requirements ([ADR-0005](architecture/adr/0005-project-generator.md)).
5. **Project isolation:** projects are created outside this checkout, each with its own repository and guard rails
   ([ADR-0006](architecture/adr/0006-project-isolation.md)).
6. **Starter templates:** plain files with a lockfile for each set of packages; a trial project of every framework installed,
   built and passed its checks.
7. **Development secrets:** an ignored `.env`, an example file without values, and no secret of the engine in a project's
   environment, except a proxy password during the install.
8. **Minimal quality harness:** the same for all frameworks ([ADR-0007](architecture/adr/0007-minimal-quality-harness.md)).
9. **Dependencies of Stage I:** none is blocked. Nine of the fifteen requirements are implemented in Part I, one is ready, one
   is ready with documented limitations, and four wait for a later Part of this stage
   ([dispositions](roadmap/stage-2/PART-I.md#13-dispositions-of-what-stage-i-handed-over), with the
   [register of Stage I](roadmap/stage-1/PART-II.md#52-stage-ii-dependency-register)).
10. **Risks:** [`PART-I.md` §1.6](roadmap/stage-2/PART-I.md#16-risks). The division of Stage II into four Parts stands.

**Dependencies between stages:** each stage's "Depends on" line in the roadmap ([`NEXORA-RM-1` §3](roadmap/MASTER-ROADMAP.md#3-master-roadmap)).

| Area | State |
| --- | --- |
| Operating policy `NEXORA-OP-1` | ✅ Adopted, persisted, referenced from CLAUDE.md, workflow docs, standards, agents, Skills; enforced by `npm run check:policy` |
| Principle `NEXORA-PR-1` (minimal intake, adaptive workflows, every industry and format) | ✅ Adopted; implemented by the planning engine, except for what [`PART-II.md` §2](roadmap/stage-2/PART-II.md#2-findings-register) hands to later Parts for some industries and formats (149 to 161) |
| Planning engine (brief → plan) | ✅ Brief schema, EN/PL feature normalization (capabilities, standard pages, custom features; fully negated features are marked `excluded` and reported as such), classification, locales, gap analysis with assumptions, conflict gaps for contradictory requirements, stack selection (honours `constraints.mustUse` platforms and migration source platforms), dependency detection, adaptive workflow planner, the list of pages with their addresses, blocks and forms, client documents, Markdown/JSON report, plan provenance and identity (planning date, engine version, the embedded brief and its digest, project slug), runtime plan schema `ProjectPlanSchema` and the plan readers `readPlan` and `verifyPlan`, CLI (deadline checked against the planning date, `--today`) |
| Workflow catalog | ✅ 16 lifecycle workflows (intake → maintenance) with adaptation rules; payments without a shop use `payments-integration` |
| Claude Code agents / Skills | ✅ 5 agents, 3 Skills |
| CI | ✅ GitHub Actions `ci.yml` (lint, typecheck, tests, policy integrity, build, Graphify ledger transitions, CLI smoke test with a dry run of the generator, prod dependency audit) on Node 24, and beside it `ledger-evidence` (the tests, documents and commits the Graphify ledger cites); both are required checks. Three more jobs are not required but stop a merge when they fail: `node-compatibility` (policy check, tests, build and golden plans in a Turkish locale on Node 22 and 26), `generated-projects` (a project of every example brief, one part per framework and runtime) and `dev-audit` (all dependencies, dev included) |
| Microsoft 365 "Nexora documents" | ✅ Folder located (OneDrive root), registered in `integrations/microsoft365/nexora-documents.json`; **empty — templates pending** |

## Next steps (in `NEXORA-RM-1` stage order; detailed plans only when a stage or Part starts, in its Part document)

1. **Stage II**: the pages with their content and integrations, for the formats and industries that the roadmap names (Part III, in
   the order of its [pull requests](roadmap/stage-2/PART-III.md#pull-request-sequence)), then the qualification of the generated projects (Part IV). What each takes over is in
   [`PART-I.md` §3.7](roadmap/stage-2/PART-I.md#37-findings-and-limitations) and
   [`PART-II.md` §3.7](roadmap/stage-2/PART-II.md#37-findings-and-limitations).
2. **Stages III to V:** their Parts are in the roadmap ([`NEXORA-RM-1` §3](roadmap/MASTER-ROADMAP.md#3-master-roadmap)).
   Stage IV also needs the Word templates in "Nexora documents" and their registry statuses synced
   (`nexora-client-documents` Skill).

## Known limitations

- Feature normalization is keyword-based (EN/PL); ambiguous phrases may be misread — every fix adds a regression test.
  Five review rounds on this branch (a probe corpus of about 4,000 EN/PL phrases) fixed several hundred misreadings and
  stopped when further rounds no longer converged: each new narrow rule shifted other rare phrasings. Known residual
  misreadings, re-checked on 2026-12-22 after the fixes of Stage I Part II by normalizing each quoted
  phrase, and by planning the `preferredStack` and hosting examples below; each still gives the stated result:
  - a shop that gives a free brochure as a gift can lose the sale ("Buy tickets online with a free brochure" gets no
    capability);
  - a booking followed by "order … online" for something not sold also becomes e-commerce ("Book an appointment and order
    transcripts online", "Book a viewing and order floor plans online"); "Book a visit and order a copy of medical
    documentation" loses the booking;
  - "Zamów taksówkarza online" (a taxi driver) is e-commerce; a driving-school ride ("Zamów przejazd z instruktorem
    online") is a standard page; "Zamów stolik" (a small table) with goods wording in a second clause stays a table
    booking ("Zamów stolik, gwarancja 5 lat", "Zamów stolik online, montaż gratis", "Zamów stolik, odbiór osobisty",
    "Zamów stolik, płatność przy odbiorze");
  - in-kind donations outside the listed items ("Donate your time", "Donate clothes"; also skills, toys, blankets) count
    as payments;
  - "Reserve a book" (a library hold) is booking; "Sign up to book" loses user accounts; "Discount voucher shop" gets no
    capability (planned as a custom feature);
  - a time is not read: "Online shop later" plans the shop now (`stage-1/PART-I.md` §3, remainders);
  - an AI assistant, a dashboard, a loyalty programme, a job board, a widget, a legal text, opening hours, contact details,
    or delivery and returns named in the same feature as a capability ("Online shop with an AI assistant", "Blog, terms and
    conditions") are not planned, but since 2026-12-27 the gap `feature-parts-unplanned` asks about them (NX-AUD-083). It reads
    closed lists of names and where a name stands, so it still asks nothing about other bespoke wording ("Blog, gift
    wrapping"), a name that the lists do not have ("panel recepcji"), a dashboard named in one phrase with the capability
    ("Booking dashboard for the staff"), or a name in one of the places that [OVERVIEW](architecture/OVERVIEW.md) lists
    ("Feature contract"), and it asks about a few parts that nobody wants, listed there too. As a feature of its own each is
    planned.
- Refusals and contradictions exclude or block only in plain wording; details and examples are in `stage-1/PART-I.md` §2, rows
  001 to 003. A refusal the vocabulary does not know ("No pop-ups") stays a custom feature. A contradiction in other
  words is asked about, not blocked, and a few give no gap. A `preferredStack` that is not plain ("skip WordPress")
  chooses and rules out nothing: the plan shows the client's words as the framework and asks, and a platform the text
  refuses may still be recommended.
- The ids of the hosting and of a provider are read from the client's words with short closed lists. An unusual wording
  gives no id (`null`) and at most a question. A few provider names are ordinary words ("autopay"), so the integration step
  confirms the provider with the client. A hosting that cannot run the planned site blocks the plan only when the client's
  own words make the need for a server certain; what is not checked is listed in
  [OVERVIEW](architecture/OVERVIEW.md) ("Shared predicates", `clientHosting`).
- The engine does not check that `project.slug` is unique, and `engineVersion` does not change with each rule change, so
  it does not identify the commit that made a plan ([OVERVIEW](architecture/OVERVIEW.md) §2, "Plan contract").
- Recurrences, reopened findings and duplicates are recorded and checked by tested code. One real recurrence has occurred:
  Graphify posted GF-0195 again on PR #37 (2026-12-27), and the dismissal still stands. No finding has been reopened and none
  is linked as a duplicate, so these two are shown on test data only (Stage III). Findings of sources other than Graphify can
  only be entered by hand; CodeQL alerts fixed within a PR have no entry.
- Language detection (`src/analysis/locale.ts`, with the words in `src/knowledge/language-signs.ts`): the script, the letters,
  frequent words and typical endings of the whole brief tell its language, those of the purpose most; the names of places,
  people and companies count only where nothing else shows one. It is a list of signs and no statistics, so a short brief can
  be misread, most easily between languages with the same words (Croatian and Serbian, Danish and Norwegian, Czech and Slovak).
  Where the words are the same, the regions of the audience decide, then the names, then a fixed order of how likely a brief is
  in a language; a language outside that order (Catalan, Belarusian, Kazakh) needs a word of its own. Where a second
  language has nearly as much for it, where the wishes are in another language than the rest, where one word is all there is or no
  word is known, or where the audience lives where another language is spoken, the question `locales` is important and says why. In
  a Polish or English brief a second language needs a word of its own for that. An English name of a trade as the purpose
  ("Office cleaning") proves no English: where the other texts do not show that they are in it, the question is important as well.
  English names of pages ("About us") do not show it where the goal and the visitors are told in words that are not English.
  Galician and Afrikaans have words of their own here; a Galician brief whose every word is Spanish or Portuguese too ("Casa rural",
  "Reservas", "Cuartos") cannot be told from them and is planned in the larger language. No question names Galician there: without a region
  the question `locales` is important because of Spanish and Portuguese, and with the region Spain it is not important at all.
  In a region where one language is spoken a plain brief in it is not doubted, however few of its words are known; in Spain it is, because
  of Catalan, Galician and Basque, unless it has a word that only Spanish has. Without a region most words of a brief have to be
  unknown for that doubt, and fewer for a language that hardly any brief is in.
  Everyday English words (`src/knowledge/english-words.ts`) keep plain English briefs out of that doubt, and a test limits the
  share that is asked all the same: seven of forty short briefs that were written after the list. Between languages that share many
  words (Spanish and Portuguese; Polish, Czech and Slovak; Croatian and Serbian) the question is important unless the brief has a
  word of the one alone or two that the other lacks, and so it is where most words of the brief are unknown. The region alone no longer
  makes a site Polish. English takes words from everywhere, so in a brief with a word that only English has, one of a third language
  proves nothing, and in a wish of an English site a short one ("Au pair matching") leaves the title in English.
  A site in several languages that names none takes those of the regions, behind the language of the brief:
  one for a bilingual site, and none where the regions have more than two. That is a guess, so the question names it as an
  important one. Codes that are a state of the USA as well ("DE", "IL") count only beside another country.
  `project.locales` sets the languages explicitly (one locale
  sets the primary language; what the features add to it is shown as the same assumption; a language version
  that they name in a usual form, such as "German version", beside two or more given locales is asked about).
  Functions such as a form or a shop are recognized almost only by Polish and English words, and names of pages also by German
  ones, so a wish in another language is mostly planned as a bespoke part under the client's own words, and the important
  question `wishes-language` says so. A wish for a language of the site is read in Polish and English, and as a list of codes also
  behind a heading in other languages ("Sprachen: DE, EN"). Where another wish seems to name a language that the site does not have
  ("Englische Version", "Tłumaczenia na angielski i niemiecki" of a hotel), nothing is planned and the question `locales` quotes it. It does the same with
  a site or its texts beside languages ("Website: Polish, English", "Texts and images in German", "Please add German"), save texts that are made for others
  ("Content writing in German"), and with "AR version", which may be
  augmented reality. So it is with "German page", "Angielski cennik", "Switch to German" and "The website should support French", and with a
  sentence of the purpose or the notes that wants a language ("Please also add a German page", "Bilingual website for our hotel"), from
  which nothing is planned. One that only says that something is available counts where it names the site or its texts, so
  "Interpreters are available in Urdu" brings no question, and neither does "Menus are available in Welsh"; "Labels in the museum are translated into Welsh" still does. The goal and the audience are quoted only where they name the site or its texts ("tourists who need the site in
  German") or need a page in a language, and nothing of these where `project.locales` gives the languages. So "Adults who need German", a Polish site "dwujęzycznej
  szkoły" and, in other languages than Polish and English, a note that does not name the site ("Preisliste auch auf Englisch") bring no
  question. A language without an "in" counts only behind a page, a form or a function ("Menu polsko-angielskie", "Booking form has to be
  German"), not behind goods or nations ("Cheese must be French", "Historia polsko-czeska"). Polish short forms ("w jęz. ang.", "(niem.)")
  are read as languages and stay in the title as they are; "wł." alone is read as none, as it is mostly "włączone" or "właściciel".
  Something that is "not required, but nice to have" is planned where it is the whole wish, or one thing in a sentence of its own behind a
  function ("Gallery. Blog not required, but nice to have"). Behind a page ("Services. Online booking not required, but nice to have") the
  page is planned, and the question `feature-parts-unplanned` quotes the thing. In a list, in brackets or
  behind a colon the first known page is planned at most, and the same question quotes the rest. Without a "but"
  behind another thing ("Online shop. Newsletter not required, nice to have") it is left out of the plan and no question says so. "Second language: Spanish" is planned, and quoted as well, because it may be a subject of a school;
  it does so too for what a translator lists as the languages of the work. The start page and the legal pages have no title in other languages than these three; it is
  shown as open. That a page exists only in some languages is read only from its own wish in Polish or English, not from the
  notes. A wish that limits something else to a language ("Online booking, English only"), or refuses one ("Blog nie po
  angielsku", "Bez tłumaczeń bloga"), changes nothing in the plan, and the question `page-languages` quotes it, on a site in one
  language too where the wish names another one ("Client portal only in German"). Only what is itself sold, taught, held or shown in a
  language ("Talks only in German") brings no question, and what may be either ("Forum only in German") a neutral one. Without an
  "only" the same question tells of a page or function in a language that the site lacks ("Company presentation in German",
  "Blog (German)"), but not of a translator's. A feature that says
  nothing but the language of the site or shop sets the locales ("English only", "No Polish, only English", "Wersja ukraińska", "Strona także po
  angielsku", "Język strony: polski", "Languages: Polish and English", "Online shop, English only"). The same words
  beside another feature ("Contact form, English only") or in the purpose do not, and in the notes they give a
  question. A list of language codes sets them too ("PL / EN / DE", "Wersje językowe: PL, EN, UA"); a Polish brief
  whose list leaves Polish out keeps Polish first. A list of language names without a heading ("Norwegian and
  English") stays a custom feature, about which `locales` asks; codes written as "PL-EN" are not read, and "Przepisy w wersji włoskiej" is read as
  an Italian version of the site (NX-AUD-089).
- A rebuild of an existing site is recognized from the purpose or the notes when they name the work and the one site
  ("Przebudowa strony hotelu", "Hotel website redesign"); other wording ("Zmiana wyglądu strony", "Nowa odsłona strony")
  needs `business.existingWebsite` or the type. A rebuild that the notes postpone ("w przyszłości") counts as wanted now
  (NX-AUD-088).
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
- NEXORA-OP-1 §11 (2026-12-20): GitHub and Graphify compatibility is verified after every push and every error is fixed. Graphify findings are recorded in [`docs/quality/graphify-ledger.json`](quality/graphify-ledger.json) and triaged with `npm run graphify:triage` ([procedure](quality/GRAPHIFY-LEDGER.md)), so a finding that recurs after it was fixed is re-verified by its evidence instead of re-worked. Ledger at 246 findings (GF-0001–GF-0246): 178 are `fixed` and 68 are `false-positive` (GF-0056, GF-0058, GF-0060, GF-0093, GF-0098, GF-0100, GF-0106, GF-0107, GF-0114, GF-0115, GF-0118, GF-0119, GF-0131, GF-0134, GF-0136, GF-0137, GF-0140, GF-0141, GF-0142, GF-0144, GF-0147, GF-0149, GF-0150, GF-0151, GF-0152, GF-0155, GF-0156, GF-0159, GF-0161, GF-0162, GF-0164, GF-0167, GF-0168, GF-0170, GF-0172, GF-0174, GF-0175, GF-0178, GF-0179, GF-0180, GF-0181, GF-0183, GF-0185, GF-0186, GF-0187, GF-0189, GF-0190, GF-0191, GF-0192, GF-0193, GF-0194, GF-0195, GF-0196, GF-0207, GF-0211, GF-0212, GF-0213, GF-0219, GF-0221, GF-0222, GF-0224, GF-0225, GF-0226, GF-0228, GF-0230, GF-0231, GF-0232, GF-0239, non-blocking, with test or document evidence); 0 open. The independent review of PR #1's `d06c5ce..6e147ee` (11 defects: 5 in the guard, 2 in the gate, 4 elsewhere, all fixed in PR #2) is described in [GRAPHIFY-LEDGER.md](quality/GRAPHIFY-LEDGER.md#a-head-graphify-has-not-reviewed); since P26 each defect has an ordinary entry (GF-0082–GF-0092, origin `agent-review`), which unlocks no merge. The gate refuses a merge while any entry is open; `npm run check:ledger` re-runs every cited test and checks every cited document on each `verify` and in CI, and `check:policy` keeps §11, the ledger, its tests and the evidence check wired in.
- No website has been produced end-to-end yet; execution layer is defined (agents, Skills, workflows) but not automated beyond planning and the start of a project (`nexora generate`).
