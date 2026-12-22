# NEXORA — Stage I, Part I: Repository Audit, Architectural Assessment & Production Foundation

| Field | Value |
| --- | --- |
| Document | `NEXORA-RM-1` Stage I Part I (Part document under the roadmap's §4 Parts rule) |
| Stage | [Stage I — Foundation & Stabilization](../MASTER-ROADMAP.md#stage-i--foundation--stabilization) |
| Assigned | 2026-12-21, on the user's explicit instruction |
| Baseline | `main` at 9a6357e (`npm run verify`: 3961 tests, policy integrity, ledger 56/56 resolved, build; CI green) |
| Status | In progress. The current position and its evidence are kept in [`docs/STATUS.md`](../../STATUS.md). |
| Governed by | [`NEXORA-OP-1`](../../policy/OPERATING-POLICY.md); where this document and the policy conflict, the policy wins |

This document holds the detailed tasks of Part I: the audit's readiness matrix and findings register, the
implementation plan, the error-intelligence design and what remains unverified. The master roadmap stays at the level
of stages; `docs/STATUS.md` keeps the current position and its evidence.

## Objective

Establish the actual state of the repository and a verified, stable foundation for Stage II, without implementing the
website production engine early:

1. Verify the existing implementation.
2. Assess architectural coherence and technical quality.
3. Identify unresolved defects and architectural limitations.
4. Verify integration between existing modules.
5. Stabilize the current foundation.
6. Establish clear interfaces and responsibilities for future components.
7. Identify the minimum architectural requirements for Stage II.
8. Update documentation and the master roadmap to reflect reality.

**Out of scope:** website generation, scaffolding automation and deployment (Stages II and IV). A problem that cannot
be resolved safely within Part I is recorded as an explicit dependency for a later stage.

## Decisions

| Date | Decision | Source |
| --- | --- | --- |
| 2026-12-22 | Topics that do not depend on each other may share a PR, permanently (`NEXORA-OP-1` §2.3, amended): for the rest of Part I, P4–P7 with the engine input and output fixes and the CI and governance changes (P8, P9, P15, P23, P19–P21); the plan-rule fixes (P10–P13, whose golden plans are regenerated once). Dependent or risky items keep their own PR: P14, P16–P18, P22, P24–P27. Each Pn keeps its own Progress row and its "Applied in Pn" marks; a bundled PR's report names every Pn it carries | The user's instruction, to cut the serial Graphify review and merge waits |
| 2026-12-21 | The closed initial foundation stage is **Stage 0**; the current work is Stage I Part I. Git history is not rewritten: commit ce1d393 ("Close NEXORA-RM-1 Stage I", merged in 9a6357e from `claude/stage-i-closure`) recorded Stage 0 under its old name | The user's instruction |
| 2026-12-21 | The assignment's "Do not merge into main without explicit authorization" is read as subordinate to `NEXORA-OP-1` §2.5: the agent keeps merging its own ready PRs through the gated `npm run merge-pr` | The user's choice between the two readings (merge through the gate) |
| 2026-12-21 | A finding re-posted after it was resolved is recorded as a recurrence (`pending`); triage must classify it, and the transition check refuses an unclassified one. A recurrence classified as a regression reopens its entry (status open, state reopened, with a history item). Nothing changes state automatically | The user accepted the proposed default |
| 2026-12-21 | The gate's existing reopen (GF-0045, since PR #2) stays. `graphify:triage --update` reopens a finding dismissed as false-positive without `user-decision:` evidence when a review Graphify gates as blocking reports it; P25 records it as a transition (state reopened, with a history item) | The agent's decision, which the user delegates (such engineering choices are the agent's): it predates the recurrence decision, fails closed, and lives in a gate file |
| 2026-12-21 | NX-AUD-006 is fixed in the guard hook (P22), under the freeze carve-out for destructive local git operations (`NEXORA-OP-1` §2.3). Accepting a form the hook cannot deny stays the user's decision | The agent's decision, which the user delegates (such engineering choices are the agent's); the risk acceptance is reserved to the user (`NEXORA-OP-1` §4) |
| 2026-12-21 | The merge gate requires every posted (Graphify key, commit) pair to be in its ledger entry's `heads`: a separate gate PR after P24, with a §11.4 amendment | The user accepted the proposed default |
| 2026-12-20 | One concrete topic per PR, with no size limit; each new topic says in its report whether it gets its own PR | The user's decision (`NEXORA-OP-1` §2.3, §8a) |

## Phases

| Phase | Content | State |
| --- | --- | --- |
| A | Preflight: repository, branch, CI and integration baseline | Done (baseline above) |
| B | Repository audit | Done: 96 candidate findings, 94 confirmed and 2 refuted by adversarial verification; 80 IDs after merging 14 duplicates (§2) |
| C | Architecture, module and data-contract assessment | Done (§1, §2.3, §2.4) |
| D | Error intelligence and finding management | Assessed (§2.6, §4); implementation in P23–P27 |
| E | Future website production architecture | Assessed; Stage II dependencies in the roadmap and §3 "Deferred" |
| F | Prioritization | Done (§3) |
| G | Stabilization | In progress: the PRs of §3, independent topics bundled |
| H | Verification | Per PR (`npm run verify`, CI, Graphify review and ledger triage, `NEXORA-OP-1` §11) and once at the end |
| I | Documentation | Starts with P1 (this document and the roadmap renumbering); P2–P4 follow |
| J | Final engineering report | After the last Part I PR |

## Progress

| PR | Topic | State |
| --- | --- | --- |
| #3 | Gate: count a head review whose findings are all carried over and resolved (outside the audit's scope; started before Part I) | Merged on 2026-12-21 (994a77e) |
| P1 | Roadmap renumbering (Stage 0 + Parts), measurable exit criteria and stage dependencies, this document | Merged on 2026-12-21 as PR #5 (2663788) |
| P2 | docs: accuracy corrections | Merged on 2026-12-21 as PR #6 (cfc0595) |
| P3 | agents/skills: instruction corrections | Merged on 2026-12-22 as PR #7 (179986f) |
| P4 | docs: M365 client-data and privacy | Merged on 2026-12-22 as PR #7 (179986f) |
| P5 | test: catalog agent/skill references from .claude | Merged on 2026-12-22 as PR #7 (179986f) |
| P6 | test: golden example plans and new examples | Merged on 2026-12-22 as PR #7 (179986f) |
| P7 | test: STATUS ledger per-status counts | Merged on 2026-12-22 as PR #7 (179986f) |
| P8 | brief: input hardening | Merged on 2026-12-22 as PR #7 (179986f) |
| P9 | report: Markdown inline escaping | Merged on 2026-12-22 as PR #7 (179986f) |
| P10 | features: negated bespoke features and punctuation dedupe | In progress |
| P11 | gaps: requirement conflicts and domain/hosting split | In progress |
| P12 | stack: override consistency | In progress |
| P13 | planner: dependency closure and single lifecycle order | In progress |
| P15 | triage-cli: error context and BOM | Merged on 2026-12-22 as PR #7 (179986f) |
| P16 | plan: ProjectPlanSchema and version policy | In progress |
| P17 | plan: workflow execution inputs | In progress |
| P18 | plan: provenance and identity | In progress |
| P19 | check-policy: require Verify steps and pin scripts | Merged on 2026-12-22 as PR #7 (179986f) |
| P20 | ci: checkout persist-credentials false and dev-inclusive audit | Merged on 2026-12-22 as PR #7 (179986f) |
| P21 | ci: dependabot configuration | Merged on 2026-12-22 as PR #7 (179986f) |
| P22 | guard: destructive local git operations | Merged on 2026-12-22 as PR #10 (6819406) |
| P23 | ledger: unambiguous test evidence | Merged on 2026-12-22 as PR #7 (179986f) |
| P24 | ledger: schema Phase A | Merged on 2026-12-22 as PR #8 (1a0fc71) |
| P25 | ledger: registry tooling | Merged on 2026-12-22 as PR #9 (ce11366) |
| P26 | ledger: back-fill | Merged on 2026-12-22 as PR #12 (12c5473) |
| P27 | gate: posted commits in heads | In progress |
| P14 | As planned in §3 | Planned |

Each Part I PR updates its row here and marks in §2 the findings it applies. The readiness matrix (§1) stays the
baseline snapshot; the final engineering report re-assesses every component against it.

## Completion criteria

Part I is complete only with implementation and verification evidence, not because the planned tasks were attempted:

1. The repository state, the GitHub integration (or its exact limitations) and the CI status are verified.
2. Graphify findings are evaluated against the current implementation, and the architecture is assessed systematically.
3. Major correctness and security issues within scope are addressed; responsibilities and data contracts are clear.
4. The error-intelligence architecture is assessed and the necessary improvements are implemented. Findings have
   persistent identities, traceable statuses and auditable histories. Repeated findings are reconciled against
   earlier investigations, and genuine regressions are told apart from duplicates and resolved findings.
5. Fixes are backed by verification evidence and regression tests; the planning functionality keeps working.
6. The future website production architecture, the remaining limitations and the Stage II dependencies are documented.
7. The master roadmap and the documentation match the repository, and component readiness is assessed honestly.
8. Stage II can begin with a clear, technically justified implementation direction.

---

## 1. Readiness matrix (baseline at 9a6357e, before any Part I fixes)

RWDL = READY WITH DOCUMENTED LIMITATIONS. "Remaining" lists NX-AUD IDs.

| Component | Initial status | Evidence | Remaining |
|---|---|---|---|
| Brief schema and validation (src/brief/schema.ts) | RWDL | Strict zod schema. Unknown keys and `__proto__` are rejected, and errors carry precise paths. | 017, 018, 072 |
| Brief loading (src/brief/load.ts) | RWDL | Never throws. Strips a BOM. Rejects YAML alias bombs, duplicate keys and multi-document files. | 041 |
| Feature normalization (features.ts) | RWDL | 3000-run fuzz: 0 exceptions, 0 nondeterminism. Negated capabilities are marked excluded. | 002, 044, 078; phase wording ("later") is not modelled |
| Classification (classify.ts) | RWDL | All 6 examples classify as expected. | 003 |
| Locale (locale.ts) | RWDL | Canonicalizes, deduplicates, detects Polish when diacritics are present. | 045 |
| Project profile (profile.ts) | PRODUCTION-READY | Pure. One shared dynamic predicate. The fuzz found no invariant violation. | — |
| Gap analysis and assumptions (gaps.ts) | RWDL | Every non-blocking gap carries an assumption. Order is stable. Deadline handling uses `--today`. | 043, 027 |
| Requirement conflict detection | NOT IMPLEMENTED | A contradictory probe brief written for the audit (not in the repository) comes out as ready-with-assumptions. | 003 |
| Stack selection (select.ts) | NEEDS IMPROVEMENT | Base rules are coherent, but overrides leave the stack inconsistent (e.g. Django with TypeScript). | 001, 030 |
| Dependency detection (detect.ts) | RWDL (first assessed PRODUCTION-READY; downgraded on verification) | Deterministic. `neededBy` is always a planned workflow (6 examples plus fuzz). Its order differs from the workflow order. | 026, 039 |
| Workflow catalog (16 YAML files) | RWDL | Each file's stem is its id. dependsOn and clientDocuments are consistent. | 028, 029, 032 |
| Catalog loader and validator | RWDL | zod strict schema. Kebab-case ids, no duplicates, no later-phase dependencies, no cycles. Tested. | 034 |
| Adaptive planner (planner.ts) | RWDL | Selection, modes, generated workflows and a stable Kahn sort are all tested. | 022, 025 |
| Plan orchestration and readiness (build.ts) | RWDL | Output is byte-identical across TZ and locale. Readiness maps to exit codes 0/2. | 023, 024 |
| Markdown report | RWDL | Pure. Block markers, `<` and pipes are escaped. | 016 |
| ProjectPlan JSON contract | NEEDS IMPROVEMENT | No runtime schema and no versioning policy. No provenance. Agent inputs are dropped. | 021, 022, 023, 024, 030, 035 |
| Planning-to-execution interface | NOT IMPLEMENTED | The plan carries no agents, skills, outputs or authorization markers. | 022, 028, 029 |
| CLI (src/cli.ts) | PRODUCTION-READY | Every argument error exits 1, a blocked plan exits 2, and the CLI refuses to overwrite the input brief. | cosmetic only (041 heading) |
| Type and schema consistency | RWDL | ProjectBrief is `z.infer` of the schema. AssertAssignable checks the catalog and registry types. | 021, 027 |
| Example briefs | RWDL | 6 briefs: 5 exit 0, 1 is blocked as intended. | 056 |
| Module structure | RWDL | No file-level import cycles. One directory-level cycle: analysis ↔ stack. | 026, 031, 078 |
| Error propagation | RWDL | Brief loading returns a result object, config errors throw, and the CLI catches everything. | 042 |
| Configuration | RWDL | buildPlan accepts a catalog and registry, but the CLI does not expose them. | 033 |
| Test architecture | RWDL | Probe coverage over src/: 96.34% statements, 92.13% branches. | 057, 034 |
| Build and packaging | RWDL | dist CLI and dist API work. No `exports` entry. | 040 |
| Tech stack | RWDL | All latest except TypeScript 6.0.3 and @types/node 22. All licences are free. | 007, 080 |
| .claude/agents (5) | RWDL | All reference NEXORA-OP-1 and pass check:policy. None has run on a real project. | 013, 014, 038, 065, 066, 067, 068 |
| .claude/skills (3) | RWDL | Each cites CLI commands and exit codes that match cli.ts. | 066; relies on an external docx Skill |
| M365 registry and loader | RWDL | zod strict, fails closed. The live folder matches the registry (checked read-only). | 015, 019, 036 |
| Client document templates (10) | BLOCKED | 10 of 10 are pending-template and the folder is empty. They are legal content the user must supply (`NEXORA-OP-1` §4.4). | 037 |
| `documents` and `workflows` CLI commands | PRODUCTION-READY | Exit 0, `--json` available, errors go to stderr with exit 1. | — |
| Privacy (no client data in the repo) | RWDL | No .docx or .pdf files and no projects/ folder. The OneDrive ids are public, which §6 allows. | 015, 020 |
| package.json scripts | RWDL | Exact versions, lockfile v3, 0 audit findings. | 004 |
| tsconfig, eslint, vitest | RWDL | Strict, with noUncheckedIndexedAccess. | 058, 057 |
| CI Verify (ci.yml) | NEEDS IMPROVEMENT | Token is `contents: read`, no `pull_request_target`, required app 15368. But the steps can be removed and the check stays green. | 004, 009, 010, 012 |
| CodeQL (default setup) | RWDL | Configured, runs weekly. Not a required check. Alerts UNVERIFIED. | User action: check the alerts (§3) |
| Deny rules and guard hook (frozen) | RWDL | 42 probe commands; all force-push, merge and ref-delete forms are denied. The hook fails closed. | 006 |
| check-policy.mjs | RWDL | Broad integrity checks, including reading the YAML twice. | 004, 009, 012 |
| check:ledger and triage | RWDL (first assessed PRODUCTION-READY; downgraded for the error-intelligence findings) | Needs passing named tests. zod-parsed. Atomic writes with a lock. | 042, 048, 054 |
| Gated merge (merge-pr) | RWDL | No shell anywhere, all API answers zod-validated, hash-verified checkout of main, re-evaluated before merge. | PR #3 pending; documented admin bypass; 004 |
| PR-LIFECYCLE.md | PRODUCTION-READY | Its commands match package.json and §2.5. | — |
| Repository security settings | NEEDS IMPROVEMENT | Repo is public. Secret scanning, push protection and Dependabot security updates are off. Actions settings UNVERIFIED. | 005, 011 |
| Agent tool permissions | RWDL | Deny rules and the hook also apply to subagents. | 013 |
| Governance code structure | NEEDS IMPROVEMENT | 9,809 lines of governance code against 6,931 lines of engine. Hot spots: cc~105 in the hook, evaluateMergeReadiness at 305 lines. | 079, 058 |
| Ledger schema | RWDL | strictObject, contiguous ids, evidence rules per status. 51 of 56 entries have category "unknown". | 046, 049, 050 |
| Ledger matching and triage | RWDL | Matches on key or exact title in the same file. Possible matches are advisory. | 052 |
| Evidence re-verification | RWDL | Re-run in CI. Accepts a test cited by an ambiguous or one-letter name, and has no fails-before check. | 048, 054 |
| Gate `graphify-triaged` condition | RWDL | Blocks on unknown or open keys. A recurrence is not forced back into triage. | 046, 053 |
| STATUS ledger-count test | NEEDS IMPROVEMENT | Asserts only the total and the open count. | 051 |
| Registry for non-Graphify findings | NOT IMPLEMENTED | Ids must be GF-only, and only bot comments are ingested. | 049 |
| Finding state model and transitions | NOT IMPLEMENTED | 4 statuses. No history. Hand edits are accepted. | 047 |
| Duplicate classes | NEEDS IMPROVEMENT | Only exact duplicates are detected. There is no `duplicate` status (residual of a refuted finding, §5). | P24 (`state: duplicate`, §4) |
| Root-cause categorization | NOT IMPLEMENTED | `category` is free text ("banana" is accepted). | 050 |
| Historical lookup | NOT IMPLEMENTED | Triage needs the review JSON of the head. | 052 |
| Metrics | NOT IMPLEMENTED | — | 052 |
| Graphify reconciliation | NEEDS IMPROVEMENT | One-way only. Graphify still shows 8 stale open findings. | 055 |
| Stage II–IV area: Scaffolding | NOT IMPLEMENTED | Exists only as a prose catalog step. Stack values are free text. | Stage II |
| Stage II–IV area: Agent execution | NOT IMPLEMENTED | No orchestration. | 022, Stage III |
| Stage II–IV area: Project isolation | NOT IMPLEMENTED | Only the `out/projects/<slug>` convention; `<slug>` is undefined. | 008, 014, 035 |
| Stage II–IV area: Quality infrastructure | NOT IMPLEMENTED | No playwright, axe or lighthouse packages. | 029, 062 |
| Stage II–IV area: Deployment | NOT IMPLEMENTED | Planning level only. | 028 |
| Stage II–IV area: Client delivery | RWDL | Registry plus per-phase plan listing. Handover is not implemented. | 036, 037 |
| Master roadmap (NEXORA-RM-1) | NEEDS IMPROVEMENT | Has the five stages, but no Stage 0, no Parts, and outcomes that cannot be measured. | 060, 061, 062 |
| Documentation accuracy | NEEDS IMPROVEMENT | STATUS gives the wrong stage, and several documents make claims the code does not support. | 059, 063–077 |

---

## 2. Confirmed findings (risk register), in the assignment's priority order

**Scope values:** P = part-i-fix, L = later-stage, D = doc-only. File and line references are at the baseline
9a6357e.

### 2.1 Correctness defects (none critical)
| ID | Title | Sev | Scope | Files | Solution | Tests |
|---|---|---|---|---|---|---|
| 001 | The stack becomes self-contradictory after a preferredStack or mustUse override (Django with TypeScript, Astro rationale still first, `/next/i` regex picks next-intl, `overridden` stays false) | medium | P | src/stack/select.ts:169,216,242,291-295,393-400,421-433 | Map framework to language. Mark replaced rationale as superseded. Match i18n by whole term. Re-check cms and hosting for preferredStack. Set `overridden`/`frameworkSource` for mustUse. Applied in P12 (select.ts maps a known framework to its language, matched by whole term like the i18n library; the replaced framework's rule lines, and the hosting, Git/headless CMS, Drizzle and Auth.js lines it obsoletes, move to the end marked "Superseded"; a server framework replaces the rule-based hosting, a CMS framework or a server framework replaces the rule-based CMS, never a mustUse CMS; a mustUse framework sets `overridden` and the new optional `frameworkSource`, labelled in the Markdown report and without the preferred-stack assumption; every framework named counts, the first as the site framework and a server framework named with it as the back end that sets the hosting and the data layer; mustUse of a site and a server framework combines them ("Astro with Django"), also when one of them comes from preferredStack; a preferredStack that names no framework of its own ("TypeScript and Tailwind CSS", "React" next to Next.js) is used with the one mustUse requires plainly ("Next.js + TypeScript and Tailwind CSS"), and one that names only the language of a required CMS is built as that CMS ("WordPress + PHP and MySQL"). preferredStack is read by one rule, "plain or as before" (readStack): a text is plain only when every word of it is on the STACK_WORDS list (platforms, tools, parts of a site, separators, neutral words), every refusal, move and current platform in it has one of the listed forms, and the platforms serve the whole site. The forms are a negation with bare names ("Next.js, not WordPress", "No Wix, Squarespace or Webflow"), a refusal to leave ("We don't want to leave Shopify"), a move of a whole platform to one that takes its place ("Migrate from WooCommerce to Shopify", "Zamiast WordPressa Next.js"), a current platform next to a wanted one ("Next.js (currently WordPress)"), no decision ("No preference between Shopify and Medusa"). A plain text decides the stack: a platform or framework it refuses or leaves is not built and not recommended in any layer, alternative or account dependency ("No React" also rules out Next.js and Remix); of alternatives for one layer ("WordPress or Astro", "Next.js, Sanity or Strapi") one is built, the one mustUse requires, else the first; a commerce platform, CMS or site builder it names fills its layer unless mustUse does. Any other text ("Currently on Wix", "We prefer WordPress over Wix", "Not Wix, WordPress or Drupal", "Shopify, WooCommerce", a move or use of a part as in "Replace the Shopify theme with Next.js" or "WordPress only for the blog", an old and a new site as in "Our site: WordPress. New site: Next.js", alternatives of different layers as in "Shopify or Wix", a slash between two platforms that each fill a layer as in "WordPress/Astro" (a UI library goes with its framework: "React/Next.js with Sanity" is plain), a move that does not say what is left as in "WordPress site, moving to Next.js", "Any CMS but WordPress") stands in the framework cell as the client wrote it, as before this Part, chooses nothing else and never blocks; when it names a platform, the important gap `preferred-stack-unclear` quotes it and asks which platforms are wanted, and a platform it may refuse by its bare name ("No Shopify for this project", also before a use that is not on the list, "no Shopify for checkout"; not one of whose listed parts it refuses, "no Shopify theme" or "no Shopify for the blog", nor one it names elsewhere too, "Shopify, no Shopify for content pages") is not recommended unless mustUse names it; that gap also asks about a plain current platform, an open choice, or, next to a certain conflict if there is one, a refused tool, language or host that the plan may still name ("No Vercel", "No Tailwind"; PHP, Python or Ruby only when a framework named in the text or in mustUse brings it, "Bez PHP" with Laravel); Eleventy, React, Vue, Angular and Svelte are known front ends, and a hosted site builder (Wix, Webflow, Squarespace) counts as a site framework; Remix, Hugo, Jekyll and Angular are applied from mustUse too; a commerce platform the brief names gives the platform account its cost, instead of the budget tier; the plan's assumption quotes preferredStack as written and names the framework planned from it when it differs; the auth provider dependency, the Medusa hosting and the rule-based CMS line follow the final stack, with or without a server framework; a static non-TypeScript generator on a dynamic profile gets a separate back end instead of an ORM of its own; a preferredStack of only "Next" (with a version or "App Router") is Next.js; the unit-test runner follows each language, and buildPlan words the catalog's TypeScript scaffold step and the `eslint + tsc` / `vitest` validation for the stack's languages; tests/stack-overrides.test.ts covers the three named cases, the rendered plan and counter-cases, and a table of texts that are not plain in tests/requirement-conflicts.test.ts pins the earlier result; goldens unchanged. Known limitations: a text that is not plain is only asked about, also when a person would understand it ("skip WordPress", "WordPress to Next.js migration"), and its framework cell shows the client's words; in "Next.js or Nuxt with Laravel" the back end belongs to the second alternative only, so it is not planned; "No WordPress and Next.js" is read as ruling out both (the plan notes it); "WordPress, Next.js" is read as using both; a plain refusal or move drops a platform that mustUse does not name plainly, and asks ("Move from WordPress to Next.js" with "Keep our WordPress blog"); a kept platform with a Polish ending ("Nie chcemy odchodzić od WordPressa") stands in the framework cell with it; preferredStack "WooCommerce" alone keeps a TypeScript stack without WordPress hosting; a preferredStack that names only tools ("Tailwind CSS") and no required framework stands in the framework cell instead of Astro; mustUse React, Vue or Svelte sets no framework, as next to a required Next.js it would read as a second one). | mustUse Django gives no TypeScript and no Astro line first. "WordPress next to our CRM" gives no next-intl. "Nuxt" gives Nuxt i18n. |
| 002 | Negated bespoke features ("No AI configurator") become custom workflows and gaps | medium | P | src/analysis/features.ts:2042,2853-2857 | Treat a feature with no capability or page whose text is within a negation scope as excluded. Reuse negatedSpanEnd and stripLeadingNegations. Applied in P10 (a refusal excludes only when it is plain, otherwise the feature is read as before this Part. A leading negator ("No", "Without", "Bez", "Brak") excludes bespoke wording when the plain name of a site function or a list of them follows, with known modifiers at most ("No AI configurator", "Bez kalkulatora ceny", "Without a forum"); what names no function ("No downtime", "No errors", "Without JavaScript") or puts a price first ("No cost mortgage calculator") stays custom. A refusal in a sentence ("We don't want a blog", "Nie chcemy kont klientów", plainRefusal) and a genitive the keywords do not know ("Bez tłumaczeń") exclude what they name when it is a list of at most ten plain names of a capability or function, with an article or a neutral word. After it only the TRAILING_WORDS may stand (a time or a courtesy: "for now", "at this stage", "before launch", "please"), and the feature holds nothing else than further plain refusals, at most ten clauses, and before a genitive words for the whole site ("Strona firmowa bez kont"). "We don't need accounts to book" waives the account and keeps the booking, when it stands alone. So "Loyalty cards, we don't want an app", "Panel for our team, we don't want customer accounts", "Guests don't need an account to book, members do", "We don't want user accounts, not counting staff", "We don't want the shop to be slow", "We don't want accounts for patients, only for doctors", "We don't want a complicated price calculator" and "No external forum" keep the earlier reading, and "Nie" before a verb ("Nie zmieniać adresów URL") is a rule for the site and stays custom, as "Do not change URLs" does; only a transaction verb is refused ("Nie zapłać kaucji"). "No-code" joins "No-show" as a compound noun, and hyphenated "no-" compounds, "No claims bonus calculator" and "No tools required kitchen configurator" stay custom; tests in tests/regressions-classification.test.ts cover every case named here plus the plan's gaps, workflows and report row. Known limitations: a longer refusal of something the vocabulary does not know ("No pop-ups", "No cost calculator", "No calculator needed before the fair") stays a custom feature, and a refusal of a capability with a qualifier ("We don't want a complicated newsletter") or before another verb ("We don't want to sell online") plans the capability; so does a refusal in a sentence next to a wanted thing ("Blog, we don't want a newsletter" plans the newsletter; as a feature of its own the refusal counts), an English one of translations, which the client may deliver ("We don't need translations"; the Polish "Nie potrzebujemy tłumaczeń" and "Bez tłumaczeń" count as refusals), and a Polish one that goes on with "i" instead of "ani", which may join what is wanted; "We don't have a blog" states what is, so it plans the blog). | "No AI configurator", "Bez kalkulatora" and "Without a dashboard" are excluded. "Price calculator, no login required" stays custom. "No-show deposits" keeps payments. |
| 003 | Contradictory requirements are not detected (plan still ready-with-assumptions) | medium | P | src/analysis/gaps.ts:719-990; classify.ts:182-184; select.ts:435-440 | Add deterministic conflict gaps for: a capability both matched and excluded; explicit type versus profile; several mustUse platforms in one layer; preferredStack versus mustUse. Hosting compatibility is later. Applied in P11 (four gaps, whose severity follows how certain the reading is: a certain contradiction is a blocking gap without assumption, any other wording that may contradict is one important gap with the same question and an assumption that says what the plan builds. `capability-conflict`: a planned capability that a feature rules out as a whole (`excludedCapabilities`; not one part, place, day, audience, provider or section of it, and not customer accounts next to a staff login). `project-type-conflict`: an explicit marketing, landing, portfolio or blog type with a shop or user accounts (not accounts named only as the target of a link to a login elsewhere; "User accounts, link to the terms" and a login link itself sent by e-mail or SMS still count, e-mail named for anything else, "Login link to the app, e-mail contact", does not). In both a bare "Login" or "Accounts" ("Konta" on a bank's site) is only asked about. These two read free text, so src/analysis/certainty.ts lets them block only when both sides are plain statements: the capability's own name with neutral words, ruled out as a whole feature or a clause of a list of plain statements, and required by a feature of its own, constraints.mustUse or project.type; an unknown word makes the reading uncertain. `must-use-conflict`: two required platforms in one layer (CMS and site builder share one; a site framework and its server back end are two); only asked about when a preferredStack that is not plain names all of them ("Astro for the site, Next.js for the app"). `preferred-stack-conflict`: preferredStack names another platform for a required layer or rules the required one out, also a hosted site builder next to a required site framework; important when it names no framework, and the stack then uses the required one with it. These two block only on platforms that a mustUse entry names plainly, with neutral words at most (plainMustUsePlatforms); an entry that says more ("Product import from WooCommerce", "Next.js or Astro", "WordPress, not Wix") is asked about. The second also blocks only when preferredStack is plain (row 001); any other preferredStack gives the one important gap `preferred-stack-unclear` instead. tests/requirement-conflicts.test.ts: the fixture tests/fixtures/contradictory-brief.yaml is blocked by all four, no example brief gives any, cases in both tiers in Polish and English, and seeded property tests, one of them that a consistent brief with limiting wording is never blocked. Known limitations: a real contradiction in words the certainty test does not know ("Strefa klienta" next to "Bez strefy klienta") or under two names ("Member login" next to "No user accounts") is asked about, not blocked, and so are two platforms required in a sentence ("The site must run on WordPress" next to "Drupal") and a preferred framework NEXORA does not know next to a required one; the platform the stack takes from such mustUse entries follows the order of the known platforms, so it may be the import source ("Import produktów z PrestaShop" next to "Shopify"); a plain clause after another feature ("Contact form, no newsletter") blocks although it may describe that feature alone (accounts and payments excepted); some wordings give no gap: a noun or adjective beside the ruled-out name that may narrow it, also when the requirement uses the same words ("Blog firmowy" next to "Bez bloga firmowego", "Pobieranie plików" next to "Bez pobierania plików", "Panel CMS" next to "Bez panelu CMS"), a provider both ruled out and required ("No Stripe" with mustUse Stripe), "Contact form, no translations" next to a multilingual site, "Strona naszej kliniki bez logowania", "No live chat at the moment", and "Pet owner accounts" next to "No customer accounts"). | A contradictory fixture brief, added with the fix, gives the conflict gaps. No example brief triggers them. Fuzz invariant on the gap conditions. |

### 2.2 Security and operational
| ID | Title | Sev | Scope | Files | Solution | Tests |
|---|---|---|---|---|---|---|
| 004 | The required Verify check stays green with the lint, typecheck, test and build steps and scripts removed (probe-confirmed) | medium | P | .github/workflows/ci.yml:58-71; scripts/check-policy.mjs ~353-356, ~600-640, ~780-830; package.json:19-31 | check-policy requires the named run steps (lint, typecheck, test, check:ledger, build) with no `if` or `continue-on-error`, and pins the script bodies and the `verify` composition. | Mutation tests in merge-pr-wrapper.test.ts: removing each step, adding `if:`, `--passWithNoTests`, an echo script, or dropping `npm test` from verify all fail. Applied in P19 (check-policy's parsed reading of ci.yml requires `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` as steps with only a name and that exact run, with lint, typecheck, test, check:ledger and build as one block right after the second policy check, in that order and with no other step before or between them; it pins the lint, typecheck, test, check:policy, check:ledger, build and verify script bodies and refuses their pre/post scripts; and it refuses a root `.npmrc`, pins vitest.config.ts, eslint.config.js, tsconfig.json and tsconfig.build.json to their exact text and refuses other vitest/vite/ESLint config files; it pins the package.json `name`, so package self-reference (`exports`) cannot put a file of the repository in place of a tool that a pinned config imports; mutation tests in merge-pr-wrapper.test.ts cover each step removed, `if:`, `continue-on-error`, `working-directory`, `\|\| true`, steps reordered, a step before or inside the block (`npm pkg set`, a `$GITHUB_ENV` script-shell write, `rm -rf tests`), an echo script, `--passWithNoTests`, verify without `npm test`, pre/post scripts, a `.npmrc` with `script-shell=/bin/true`, weakened or extra config files, a package named after a tool, and the real repository passing; known limitations in GUARD-RAILS.md). |
| 005 | Public repo with secret scanning, push protection and validity checks disabled | medium | P (user action) | GitHub security_and_analysis; check-policy.mjs:984-1003 | The user enables secret scanning and push protection (free); Dependabot security updates optional (§4.3). Record in STATUS. Optionally warn from a policy check. | Only if a warning is added: a unit test with a fake API answer. |
| 006 | The guard allows destructive local git operations equivalent to denied ones (`checkout -f`, `checkout -- .`, `restore .`, `stash drop/clear`, `branch -M/--force`, `reflog expire`, `gc --prune=now`, `switch -f`). These are not listed as known limitations. | medium | P | scripts/hooks/guard-git.mjs (fastDecision); docs/quality/GUARD-RAILS.md:499-537, ~792-795 | Fix in the hook, which the freeze carve-out allows for destructive local operations the ruleset cannot stop, without over-denying single-file restores. Fix in the hook (P22; the agent's decision, see Decisions). A form the hook does not deny is a risk only the user accepts: `user-accepted` with `user-decision:` evidence only after the user's decision. Applied in P22: the hook denies every listed form in a git command it really parses (shell text, and the command string of a call known by its name to run commands, such as those of subprocess and child_process), not in words it only guesses to be one (other interpreter code, argument lists, script arguments, text it cannot parse). Deny, allow and worker-path cases in tests/guard-rails.test.ts; the destructive forms known to stay allowed are recorded, with the reasons and what protects against them, in GUARD-RAILS.md under "Known limitations that remain at the freeze", not as accepted. | guard-rails.test.ts: a deny case for each form, plus allow cases (`restore --staged file`, `stash push/pop`, `branch new`). |
| 007 | Node 22 reaches end of life on 2027-04-30 and CI tests one Node version | medium | L (time-bound) | .nvmrc, package.json engines, @types/node, ci.yml:27-30, ADR-0004 | At the start of Stage II: CI matrix of 22 and 24/26, then move .nvmrc and engines; @types/node follows the minimum runtime. Record in ADR-0004. Check that check-policy allows a matrix. | Matrix green; verify on the new version. |
| 008 | Guard rails, ruleset and merge gate cover this repository only; client workspaces would run without them | medium | L | .claude/settings.json; OPERATING-POLICY.md:7; merge-pr-cli.ts | Stage II requirement: scaffolded projects carry the deny rules and hook, a ruleset template and a verify/merge procedure. Record in an ADR. | A scaffold test that the generated project contains the deny rules and hook. |
| 009 | actions/checkout leaves the token in .git/config, and check-policy forbids `persist-credentials: false` | low | P | ci.yml:22-25; check-policy.mjs ~362-374 | Allow `persist-credentials: false` only, in both YAML readings. Set it in ci.yml. Applied in P20 (check-policy allows actions/checkout's `persist-credentials` only as a plain `false` in both readings, and requires it there (GF-0077); ci.yml sets it on every checkout; tests: false accepted alone or with trailing blanks; left out, true, an expression, a number, a quoted "false" and `False` refused; token, ssh-key and setup-node's persist-credentials still refused; every checkout in the repository's workflows sets it). | false accepted; true or an expression refused; other inputs still refused. |
| 010 | npm audit skips devDependencies (tsx runs the gate) | low | P | ci.yml:91-92 | Add a dev-inclusive audit, as a separate non-required job if it proves flaky. Applied in P20 (new non-required ci.yml job `dev-audit` runs `npm audit --include=dev --audit-level=high` over the lockfile without an install; check-policy, as parsed, requires that step with only a name, as the last step of a job other than verify that sets only name, runs-on, timeout-minutes, permissions (at most contents: read) and steps, after nothing but checkout and setup-node steps held to the verify job's rules (version tag, allowed inputs only, persist-credentials only false); tests refuse its removal, `--omit=dev`, a lower level, if/continue-on-error on the step or job, a job-level env, moving it into verify, an earlier step that writes $GITHUB_ENV, an .npmrc or the lockfile, another action before it, a step after it, a checkout with ref or repository, persist-credentials true or at a commit, and write permissions on the job, and accept another job id and name and read-only permissions). | Optional policy assertion. |
| 011 | No dependabot.yml (npm, github-actions) and security updates off | low | P | .github/ | Add a weekly dependabot.yml. Document that dependabot[bot] PRs are left to the user by the gate's pr-author condition. Security updates are a user setting. Applied in P21 (.github/dependabot.yml: weekly npm and github-actions updates at /, open-PR limits 5 and 3, major updates of @types/node ignored because it follows the minimum runtime (007); PR-LIFECYCLE §8 documents that dependabot[bot] PRs are refused by the gate's author condition and left to the user, and that security updates are a user setting; tests/dependabot.test.ts parses and checks the file and the doc text; check-policy unchanged). | Optional check-policy assertion. |
| 012 | Actions are pinned by mutable tag and check-policy forbids SHA pins | low | L | ci.yml:22,27; check-policy.mjs:368-376 | Keep tags (documented trade-off), or allow a SHA with a `# vN` comment verified against the tag. | If changed: SHA with matching comment accepted, bare SHA refused. |
| 013 | Agent tool grants exceed their roles (architect has WebFetch with Bash/Write; intake has Write/Bash) | low | L | .claude/agents/*.md frontmatter | Remove Bash or web tools from the architect. Narrow the intake-analyst. Add a permission matrix to OVERVIEW. | Optional: agents with web tools have no Bash. |
| 014 | Agents point client-project ADRs and workflows at the public engine repo | low | D | nexora-architect.md:14-16; nexora-implementer.md:9; architecture-and-stack.yaml; check-policy.mjs:252-255 | Reword: engine ADRs and catalog are for engine decisions only; project artefacts go to out/projects/<slug>/. Applied in P3 (architect, implementer, the architecture-and-stack catalog step and output, OVERVIEW §7, DEVELOPMENT-STANDARDS §3; check-policy unchanged). | Optional policy-text test. |
| 015 | Client data is planned inside the templates folder (`Clients/<project>/`), which the integration doc does not cover | low | D | nexora-client-documents SKILL.md:24; nexora-intake SKILL.md:19; intake-analyst.md:15; MICROSOFT-365.md; ADR-0003 | Document the location, access model and retention. Consider a separate client folder. Applied in P4 (MICROSOFT-365.md §6: location, contents, writes, access and retention; the Skills link to it; a separate client folder is left to the user). | Policy-text test that MICROSOFT-365.md documents the location. |
| 016 | Inline Markdown links and images from the brief render live in the plan | low | P | src/report/markdown.ts:35-53 | Escape `[ ] ( ) ! \` * _` in inline() and cell(). Applied in P9 (inline() and plain table cells backslash-escape `\ [ ] ( ) ! \` * _ ~` in brief-derived text, `~` for GFM strikethrough, encode entity-shaped `&`, and escape the `:` of `://` and the dot of `www.`, so an address shows as typed instead of as a broken GitHub autolink; the cells and headers the engine composes on purpose keep their Markdown; tests/markdown-escaping.test.ts covers the injection brief, boundaries, a preferred framework and unchanged normal text, and three report assertions now expect inline()-escaped bullets). | The injection brief produces no unescaped `](`; normal text is unchanged. |
| 017 | Feature and string fields with no letter or digit, zero-width characters, bidi controls or NUL are accepted | low | P | src/brief/schema.ts:87; planner.ts:183-195 | Require a `\p{L}` or `\p{N}`. Reject C0 controls (except tab and newline) and bidi characters. Applied in P8 (schema.ts: every brief string rejects C0 controls except tab and newline, DEL, C1 controls, zero-width characters (U+200B, U+200C and U+2060 anywhere, U+FEFF inside the text: only a leading or trailing BOM is trimmed; U+200D outside emoji sequences) and every bidi control (U+061C included), naming the code point; free-text fields also need a letter or digit; tests/brief-input.test.ts covers each character with its path, every free-text field, and Polish diacritics, emoji and ZWJ emoji passing; the GF-0009 regression test now injects the CR into a built plan). | Each bad input is rejected with its path; PL diacritics and emoji still pass. |
| 018 | No size limits on brief input (5000 features give a 5 MB plan) | low | P | schema.ts:54-110; load.ts:50 | Caps (e.g. 200 features, 2000 characters each, 20000 for notes) and a file-size check. Applied in P8 (exported `MAX_LIST_ITEMS` 200 for every list, `MAX_STRING_LENGTH` 2000 code points per string, `MAX_NOTES_LENGTH` 20000, `MAX_BRIEF_FILE_BYTES` 1 MiB enforced by a bounded read before parsing, with pipes and devices refused; a website address is measured with its scheme since P18, so one written without it has 8 characters less and the value the plan embeds is valid again; documented in README; tests/brief-input.test.ts checks each limit at the limit and one over, with its path). | Over the limit rejected with its path; at the limit passes. |
| 019 | Connector scopes are account-wide (Files.ReadWrite.All) | info | D | nexora-documents.json:18; MICROSOFT-365.md:31 | Record as a known limitation: confinement is procedural. Rename or annotate `requiredScopes`. Applied in P4 (MICROSOFT-365.md §2 and STATUS record the known limitation; the registry's `$comment` annotates `requiredScopes`). | — |
| 020 | Personal Gmail in 5 commit authors (the OneDrive-id part is already documented in MICROSOFT-365.md §2, the paragraph on identifiers) | info | D | git history | The user enables GitHub email privacy for future commits. No history rewrite. Applied in P4 (STATUS records it, with the two GitHub settings for the user). | — |

### 2.3 Architectural inconsistencies
| ID | Title | Sev | Scope | Files | Solution | Tests |
|---|---|---|---|---|---|---|
| 021 | ProjectPlan has no runtime schema and no version-bump policy; CI checks only `schemaVersion===1` | medium | P | src/types.ts:270-286; build.ts:78; ci.yml:86; OVERVIEW | Add ProjectPlanSchema (zod) with a two-way AssertAssignable, export it from index.ts, use it in the CI smoke step, and document the schemaVersion policy (additive keeps 1). Optionally emit a JSON Schema. Applied in P16 (`ProjectPlanSchema` in `src/plan/schema.ts`, exported from `src/index.ts`, with the two-way AssertAssignable; it drops unknown fields instead of refusing them, so a plan that only gained fields still parses; the CI smoke step parses every example plan of the built CLI with it and compares the result with the original, so an undeclared field fails; the `schemaVersion` policy is in OVERVIEW §2, "Plan contract"; no JSON Schema is emitted, as nothing reads one; golden plans unchanged; `tests/plan-schema.test.ts`: every example plan and the plans of 200 seeded generated briefs parse unchanged, each missing top-level field, a missing workflow field, a bad readiness, another version and a gap with the wrong assumption are refused by path, exact type equality). | Every example and fuzz plan parses. A missing field or bad readiness is rejected. Type-level equality check. |
| 022 | Planned workflows drop agents, skills, outputs and description; generated workflows have no executor; NEXORA-PR-1 §3:44 overstates this | medium | P | planner.ts:76-93,117-181; types.ts:217-234; markdown.ts | Copy agents, skills and outputs into PlannedWorkflow. Generated workflows get defaults from one constant. Render them in the report. Correct NEXORA-PR-1 §3. Applied in P17 (`PlannedWorkflow` and `ProjectPlanSchema` gain `agents`, `skills` and `outputs`, always present, `schemaVersion` stays 1; `src/workflows/planner.ts` copies them from the catalog and gives generated workflows the ones of `GENERATED_WORKFLOW_DEFAULTS`: `nexora-implementer` and `nexora-qa-validator`, `nexora-pr-lifecycle`, and outputs for a custom feature or for the standard pages; `src/report/markdown.ts` lists them under each workflow; NEXORA-PR-1 §3 and OVERVIEW §2 and §7 say what the plan names and that the agents are started by hand; `description` stays in the catalog, found by the workflow's id, as this solution copies only the three; the golden plans gain only the three fields; `tests/workflows.test.ts`: values equal the catalog's for all 16 workflows, generated workflows carry the defaults, which exist in `.claude/`, the lists are copies; `tests/plan.test.ts`: the report lists them for every workflow of a plan; `tests/plan-schema.test.ts`: a plan without one of them is refused by path). | Catalog-derived values match the catalog. Generated workflows carry the defaults. The report lists them. |
| 023 | The plan does not record its planning date or provenance, although gaps depend on `--today` | medium | P | build.ts:56-93; cli.ts:114 | Add `planningDate` (null when absent) and `engineVersion`. Show the date in the Markdown header. Applied in P18 (`src/plan/build.ts` writes both, `src/types.ts` and `ProjectPlanSchema` declare them, `schemaVersion` stays 1; the version is the constant `ENGINE_VERSION` of `src/plan/identity.ts`, so planning reads no extra file; the report's header shows the project slug, the date, or that none was given, and the version; `tests/plan-provenance.test.ts`: the date round-trips and is shown, null without `today`, the same brief and date give the same plan, the constant equals `package.json`; `tests/plan-schema.test.ts`: an impossible date is refused). | The date round-trips; null without `today`; determinism unchanged. |
| 024 | Brief context (audience, deadline, business, existingWebsite, notes) is not in the plan, and nothing links plan to brief | medium | P (first scoped L; embedded now, as it is additive) | build.ts:79; types.ts | Embed the validated brief (`plan.brief`) plus a `briefDigest` (sha256 of canonical JSON). Do not copy fields ad hoc. Applied in P18 (`plan.brief` is the whole validated brief and `briefDigest` its digest, by `digestBrief` in `src/plan/identity.ts`; the plan schema checks the brief's structure and drops unknown fields, so a later brief field stays additive; the Markdown report does not render the embedded brief; OVERVIEW §2, MICROSOFT-365 §6, ADR-0003, DEVELOPMENT-STANDARDS §4 and the README say that the JSON plan contains the whole brief, and OVERVIEW and the README that a client's plan is never committed; `tests/plan-provenance.test.ts`: `plan.brief` equals the validated brief for every example and for a brief with every field set, the digest is reproduced from the plan's JSON, key order and YAML or JSON do not change it, an edited brief is detected, and planning `plan.brief` again gives the same plan; `tests/plan-schema.test.ts`). | `plan.brief` deep-equals `validateBrief(...)`; digest round-trip; edited brief detected. |
| 025 | Dropping an unselected dependency loses transitive edges, and generated workflows are missing from later workflows' dependsOn (same-phase catalogs can be misordered) | low | P | planner.ts:89,145 | Replace an unselected dependency with its selected transitive dependencies. Add custom-feature ids to the dependsOn of later workflows. Applied in P13 (`planWorkflows` replaces an unselected dependency in place by its nearest selected dependencies, leaving out one another entry already implies, and adds the generated `custom-feature-*`/`standard-pages` ids to the first workflows after the development phase, `responsive-implementation` in the bundled catalog; tests in `workflows.test.ts`: same-phase A→B→C without B, chains of unselected workflows, closure equal to the catalog's for three no-CMS profiles and a CMS one, generated ids on responsive-implementation and, without core-development, on the later entry points; 7 golden plans gain `content-production` and one a custom-feature id in responsive-implementation's dependsOn). | Same-phase A→B→C without B keeps A before C (C depends on A). responsive-implementation includes custom-feature-*. Closure matches the catalog for a no-CMS profile. |
| 026 | Workflow order is defined three times; dependency order differs from workflow order; responsive-implementation is missing from the constant | low | P | detect.ts:20-38,73-78; cli.ts:150-169; planner.ts:206-232; OVERVIEW:98 | Sort dependencies by neededBy's position in the plan, or derive the order from the catalog. Update OVERVIEW §5. Applied in P13 (one order in `src/workflows/lifecycle.ts`: `lifecycleOrder`, used by the planner and `nexora workflows`, and `WORKFLOW_LIFECYCLE_ORDER`, now with responsive-implementation, which `detect.ts` reuses; `buildPlan` orders dependencies by their neededBy workflow's position in the plan; OVERVIEW §2 and §5 updated; tests: the constant equals the catalog's lifecycle order, every plan's neededBy positions never decrease, and an eshop plus CMS brief's neededBy order is a subsequence of its workflow order; the pl-foundation-donations golden moves payment-provider-account after form-email-delivery, as in its workflow order). | Constant ids exist in the catalog in lifecycle order. Dependency neededBy order is a subsequence of workflow order (eshop plus CMS brief). |
| 027 | Budget and content enums are defined in 3-4 places; normalizeFeatures runs 5 extra times; one-way AssertAssignable | low | P | types.ts:142-143,156-157; brief/schema.ts:90,103-104; workflows/schema.ts:5-6; gaps.ts:204,326,636,949; locale.ts:121; documents.ts:18 | Shared BUDGET_TIERS and CONTENT_READINESS arrays. Pass the normalized features into gaps and locale. One KEBAB_CASE_ID. Leave the gate-file duplicates alone. | Brief enum equals condition enum; golden plans unchanged. |
| 028 | Workflow steps have no machine-readable authorization marker (production deploy, client communication, legal) | medium | L | workflows/schema.ts:36-55; deployment-preparation.yaml; project-intake, content-production and maintenance-plan YAML | Step objects with `requiresAuthorization: '§4.x'` (or per-workflow gates), shown in the plan. | Schema test; flagged steps carry gates; the orchestrator refuses an unauthorized step. |
| 029 | Validation and outputs are prose with no command, threshold or evidence mapping; Lighthouse entries overlap; standards omit Lighthouse a11y ≥ 95 | medium | L (doc part D now) | catalog `validation:`; build.ts:141-143; DEVELOPMENT-STANDARDS.md:24-32 | Now: add a11y ≥ 95 to the standards. Stage III: typed validation entries (kind, id, threshold, evidence), a check registry and one source for thresholds and viewports. Doc part applied in P2. | Registry ids resolve; thresholds equal the standards. |
| 030 | Stack and hosting values are prose with no machine ids for scaffolding | low | L | types.ts:97-115; select.ts:23-29,190-200 | Stage II: frameworkId, cmsId, hostingClass (null for free text plus a gap). | Every example maps to a known id. |
| 031 | Directory-level cycle analysis↔stack; shared domain tables sit in consumer modules (STATUS follow-up 5) | low | L (doc part D) | gaps.ts:4; select.ts:1-2; detect.ts:1-3; OVERVIEW:12-21 | Now: correct the OVERVIEW diagram and cite follow-up 5. Stage II: move the tables into a src/knowledge/ leaf module. Doc part applied in P2. | Import-boundary test; golden plans unchanged. |
| 032 | QA runs before code-changing performance work; no e2e or visual check afterwards | low | L | types.ts:166-179; performance-optimization, quality-assurance and deployment-preparation YAML | Reorder phases, or add e2e and visual validation to performance-optimization. | Every code-changing workflow before deploy is followed by e2e and visual checks. |
| 033 | No configuration layer (the CLI cannot pass a catalog or registry) | info | L | cli.ts:91-95; build.ts:24-35; catalog.ts:14 | Stage II: `--catalog` and `--registry` flags and a project config schema. | CLI temporary-catalog test; a bad path gives exit 1. |

### 2.4 Integration
| ID | Title | Sev | Scope | Files | Solution | Tests |
|---|---|---|---|---|---|---|
| 034 | Catalog agent and skill names are checked against hard-coded lists, not .claude/ (probe: deleting the architect still passes) | low | P | tests/workflows.test.ts:31-39,153-163; catalog.ts; check-policy.mjs | Derive the lists from `.claude/agents/*.md` and `.claude/skills/*/SKILL.md`. Optionally pass known names to validateCatalog. Applied in P5 (tests/workflows.test.ts derives the lists from `.claude/`, checks each front-matter `name:`, that every agent and Skill is used, and that a copy of `.claude/` without the architect fails; validateCatalog is unchanged). | A missing agent fails; derived-list test. |
| 035 | No stable project id; `<slug>` and `Clients/<project>/` are never defined | low | P | types.ts:272; intake SKILL.md:13-17; intake-analyst.md:10,13; ADR-0003:17; STANDARDS:47 | `project.slug` from slugify(name), or an optional validated brief field. Reference it in the Skills and docs. Applied in P18 (both: the brief's optional `project.slug`, kebab-case, at most 40 characters and no name OneDrive and Windows reserve (`con`, `aux`), in `src/brief/schema.ts`; without it `projectSlug` in `src/plan/identity.ts` derives it from the name, `project` when nothing of the name can be kept and `-project` added to a reserved name ("Con" gives `con-project`), with the capitals NFKD gives ("№") and the letters ð, ħ and ı kept; `nexora validate` and the report show it; the `nexora-intake` and `nexora-client-documents` Skills, OVERVIEW §2 and §7, MICROSOFT-365 §6, DEVELOPMENT-STANDARDS §4 and the README define `<slug>` and `<project>` by it; the engine does not check uniqueness, the intake Skill sets `project.slug` when two projects would share one; `tests/plan-provenance.test.ts`, `tests/cli.test.ts`, `tests/workflows.test.ts`). | "Piekarnia Złoty Kłos" gives piekarnia-zloty-klos; an explicit slug is validated. |
| 036 | Registry templates have no itemId or uri, so `available` cannot be proved | low | L | documents.ts:20-27 | Optional itemId/uri, required when status is available. | available without itemId is rejected. |
| 037 | All 10 client templates are missing (the live folder is empty) | info | L (user) | nexora-documents.json:20-101 | The user supplies the templates (§4.4), then syncs them through the Skill and a PR. | 036's test afterwards. |
| 038 | Agent tools do not fit their assigned workflows (implementer has no Context7; site-audit crawl has no web tool; wrong skill) | low | L | nexora-implementer.md:4; intake-analyst.md:4; site-audit.yaml | Grant read-only documentation and web tools. Add a site-audit Skill. | Optional catalog/Skill cross-reference test. |
| 039 | repository-access is modelled as free and not needing the user | low | L | detect.ts:95-103 | Stage II: a project-repository decision with requiresUser (owner, visibility, client ownership). | The plan surfaces the decision. |
| 040 | No package `exports`; dist ships the github/ and quality/ tooling | info | L | package.json; tsconfig.build.json; OVERVIEW:38 | Add an exports map and exclude the tooling only when an external consumer exists. | npm pack import smoke test. |

### 2.5 Reliability and error handling
| ID | Title | Sev | Scope | Files | Solution | Tests |
|---|---|---|---|---|---|---|
| 041 | Brief encoding is not validated: Latin-1 becomes U+FFFD; UTF-16 and empty files get misleading errors; "Invalid brief:" heading on I/O errors | low | P | src/brief/load.ts:23,36-43,50 | Read as a Buffer. Reject UTF-16/32 BOMs. Decode with a fatal TextDecoder. Empty-file message. "Cannot load brief" heading for I/O errors. Applied in P8 (load.ts reads a Buffer, rejects UTF-16/32 BOMs and NUL bytes, decodes with a fatal UTF-8 TextDecoder, reports empty and comment-only briefs as empty, and `loadBriefFile` returns `reason: "load" | "invalid"` so the CLI heads load failures "Cannot load brief"; tests/brief-input.test.ts covers Latin-1, UTF-16/32, empty, comment-only, missing-file and directory cases, a UTF-8 BOM and the CLI headings). | Latin-1, UTF-16, empty and comment-only files give the right messages; a UTF-8 BOM still loads. |
| 042 | Triage CLI errors omit the file path and do not handle a BOM | low | P | src/quality/graphify-triage-cli.ts:237,262,274,280 (not a gate file) | A readJson(path, what) helper with BOM stripping, error message with the path and `{cause}`. Applied in P15 (readJson/parseJsonBytes drop one leading UTF-8 BOM; read, JSON and schema errors of the ledger and review name what the file is and its resolved path, with the original error as `cause`, in triage, --update and --check-evidence; ledger semantics and the write path unchanged; input that is not UTF-8 is refused before anything is written; tests: 7 "Part I 042" cases in tests/graphify-ledger.test.ts — corrupt ledger in every mode, corrupt and missing review, missing ledger, non-UTF-8 input, schema-invalid ledger and review, BOM-prefixed review and ledger, BOM-only and double-BOM files). | A corrupt ledger or review names its path; decide BOM behaviour. |
| 043 | When hosting is given, the domain question disappears | low | P | src/analysis/gaps.ts:972-989 | Split into a domain gap (unless known) and a hosting gap. Applied in P11 (`domain-hosting` split into `domain` (important; optional with the reuse assumption when business.existingWebsite is on the client's own domain, its address being the root, a language root or an index page, not an IP address, a social profile, a site builder's subdomain or another page, whose question says that it may not be on a domain of its own; none when the new optional business.domain, a validated domain name, gives it and is not under a shared host such as wixsite.com) and `hosting` (only without constraints.hosting); all nine golden plans regenerated for the split; tests: hosting given still has the domain gap, existingWebsite gives the reuse assumption, business.domain validation). | Hosting given still has the domain gap; existingWebsite gives the reuse assumption. |
| 044 | Feature deduplication ignores punctuation, giving duplicate custom workflows | low | P | features.ts:9-18,2845 | Dedupe key with non-alphanumerics collapsed. Applied in P10 (dedupeKey collapses every run of characters other than Unicode letters and digits after normalizeText, except currency signs, "<", ">" and a "+" or "#" that ends a word, which keep two features apart; tests in tests/regressions-classification.test.ts cover the cases named here, Polish and Cyrillic text, first-occurrence order and a single custom workflow). | "Online shop", "Online shop." and "online-shop!" give one feature; "Blog" and "Blog 2" stay two. |
| 045 | Polish briefs without diacritics are detected as English | low | L (doc note now) | locale.ts:9-55,76-86 | Later: inflected forms and n-gram scoring. Now: document it. Doc part applied in P2 (STATUS "Known limitations"). | Diacritic-free PL gives pl; EN with "strona" stays en. |

### 2.6 Error-intelligence and historical findings
| ID | Title | Sev | Scope | Files | Solution | Tests |
|---|---|---|---|---|---|---|
| 046 | A resolved finding that Graphify re-posts is not recorded as a recurrence (only a dismissed one Graphify reports as blocking is reopened, GF-0045); the gate never checks that the posted commit is in `heads` | medium | P (registry side, P25); gate side P27 (decided 2026-12-21) | graphify-ledger.ts:446,525-548; merge-readiness.ts:744-748 | Append-only `recurrences[]` with an outcome. The triage update appends `pending` for a keyed re-post on a new head, in non-gate ledger-registry.ts after recordReview (no change to the gate file). Triage lists recurrences still to classify. The transition check refuses unclassified pending ones. The gate's existing automatic reopen (GF-0045) stays (the agent's decision, see Decisions); recordReview keeps an existing `state` and `duplicateOf` valid on that reopen (P24), and P25's registry step appends a history item for each entry it reopens, and sets `state: reopened` on one that had no state, so the transition check accepts it. Schema fields added in P24. Applied in P25, registry side only (recordRegistry in src/quality/ledger-registry.ts, called by `graphify:triage --update` after each recordReview, appends the pending recurrence and the reopen's state and history item; the triage report lists pending recurrences; checkTransitions refuses one on a resolved entry, and a regression without a reopen; tests in ledger-registry.test.ts and ledger-transitions.test.ts). Applied in P27, gate side (the `graphify-triaged` condition in src/github/merge-readiness.ts refuses while a (key, commit) pair of Graphify's inline comments is missing from its entry's `heads`, naming the key, the commit and the triage command; `NEXORA-OP-1` §11.4 amended; the triage lists further keys of one comment as not parsed; tests in merge-readiness.test.ts, which also replay the findings posted on PRs #1 to #3 from tests/fixtures/graphify-posted-findings.json). | Append once (idempotent); a keyless review_status finding adds none; triage lists it; regression outcome needs evidence. |
| 047 | No state history or transition validation; hand edits such as fixed→open or shrinking heads are accepted | low | P | graphify-ledger.ts:49-107 | Optional append-only `history[]`. checkTransitions(base, head) in a non-gate module. `check:ledger --since <merge-base>` in CI. Schema fields added in P24. Applied in P25 (checkTransitions in src/quality/ledger-registry.ts refuses removed entries, heads, keys, external ids, history items and recurrences, and every change of status or state §4 does not allow; `npm run check:ledger -- --since <commit>` runs it against the merge base, and ci.yml runs that with origin/main after the build; tests in ledger-transitions.test.ts cover each transition, the ordinary fix PR without new fields, the repository's ledger and a git repository whose main has moved on). | New tests/ledger-transitions.test.ts: 7 cases (the transitions of §4). |
| 048 | An ambiguous `test:` evidence passes when one of several matching tests passes (10 of 150 ambiguous; a one-letter needle is accepted) | low | P | src/quality/graphify-evidence.ts:57,72-95 | Return every assertion with its status. Require all matches to pass. Optional minimum needle length of 12 characters. Applied in P23 (graphify-evidence.ts returns every matching test with its status and fails unless all matches passed, reports a cited name that matches nothing, and enforces a 12-character minimum, which no ledger evidence breaks; tests in graphify-ledger.test.ts cover passed+skipped/failed/todo, all-passed, single skipped, no match and the length boundary, and a real Vitest run through `--check-evidence` shows a skipped match reaches the check; `check:ledger` still passes on every entry). | One passed plus one skipped is reported; no match is reported; the repo ledger still passes. |
| 049 | Findings from sources other than Graphify have no identity (R-guard-0..4, R-gate-0, R-other-2 and R-other-3 exist as test labels, R-other-2/3 also in GF entry text; R-other-0 is named only in the text of a GF entry) | low | P | graphify-ledger.ts:51,269; check-policy.mjs:341-345 | Keep the GF- ids. Add optional `origin` and unique `externalIds`. Back-fill an entry for each of the 11 independent-review defects (9 carry an R-* label) in Phase B. Schema fields added in P24. Applied in P26 (GF-0082–GF-0092, one per defect, origin `agent-review`, its label in `externalIds`; the fix commits dc0dfff and 285123d also name R-gate-1 and R-other-1, so all 11 have a label; the review itself is not in the repository, so its titles and severities are stated as not recorded; tests in ledger-registry.test.ts). | origin defaults to graphify; duplicate externalId refused; agent-review entry parses. |
| 050 | Severity and category are free text (severity mixes risk, nit, bug and medium; 51 entries "unknown") | low | P | graphify-ledger.ts:60-61 | Optional `severityLevel` enum, `rootCauseCategory` (the assignment's 14 (functional, architectural, integration, data contract, type or schema, dependency, security, performance, reliability, configuration, documentation, test infrastructure, tooling or CI, policy violation) plus permission-guard-bypass), `rootCauseGroup`, `relatedTo`. Schema fields added in P24. Applied in P26 (`rootCauseCategory` for all 89 fixed entries, none for the 3 refuted ones, which have no defect; `severityLevel` for the 81 entries with a reported severity, none for the 11 of 049; `rootCauseGroup` and `relatedTo` where the entries' texts support them; the rules are in GRAPHIFY-LEDGER.md "Classification"; tests in ledger-registry.test.ts). | Unknown enum refused; self or missing relatedTo refused. |
| 051 | The STATUS ledger test asserts only the total and the open count | low | P | tests/graphify-ledger.test.ts:1362-1371; STATUS:20,119 | Assert "<n> `<status>`" for every non-zero status. Applied in P7 (both STATUS ledger statements give every status's real count, the open count always and any other absent status as 0 or not at all, and name the entries that are neither fixed nor open; a self-check covers both phrasings, a stale count and an unnamed entry). | The extended test. |
| 052 | No pre-investigation lookup, no correlation across files or wording, no metrics | info | P (feature) | graphify-ledger.ts:381-409; triage-cli.ts:218-293 | Read-only `ledger:lookup` and `ledger:metrics` in a new non-gate module. They never affect triage. Applied in P25 (lookupFindings and ledgerMetrics in src/quality/ledger-registry.ts, run by ledger-registry-cli.ts: lookup by id, external id, key, fingerprint, title, similar title, words, symbol or file, in every file; metrics by status, state, origin, severity, root cause, recurrence and time to resolution; tests in ledger-registry.test.ts). | New tests/ledger-registry.test.ts: 7 cases. |
| 053 | A schema extension must roll out in two phases, because main's strict schema judges the PR's ledger | low | D | graphify-ledger.ts:49-50,109-114; merge-pr-cli.ts:337-344; check-policy.mjs:341 | Document it in GRAPHIFY-LEDGER.md: Phase A adds `.optional()` fields only (no `.default()`, version stays 1); Phase B fills the data. Applied in P24 (GRAPHIFY-LEDGER.md "Extending the schema" documents the rule and graphify-ledger.ts adds the optional fields of §4 with their cross-entry checks; tests in graphify-ledger.test.ts cover that the repo ledger parses to the same data, each field accepted and refused, the state, duplicate, relation and external id rules, `--update` keeping the fields, and the GF-0045 reopen keeping `state` and `duplicateOf` valid). | Repo ledger parses unchanged; parse/stringify adds no keys. |
| 054 | No fails-before evidence that a test reproduced the defect | low | L (data field in P24) | graphify-ledger.ts:85-87; graphify-evidence.ts:48-69 | Optional `verification` data now; a `--fails-before` worktree run later. Schema fields added in P24. | Later: a test that passes at failsBefore is reported. |
| 055 | Reconciliation with Graphify is one-way (8 stale open findings in Graphify's summary) | info | L | STATUS:20; GRAPHIFY-LEDGER.md:67-69 | Later: `graphify:triage --reply`, posting only after approval. | Reply contains the GF id, status and evidence. |

### 2.7 Missing regression tests
| ID | Title | Sev | Scope | Files | Solution | Tests |
|---|---|---|---|---|---|---|
| 056 | Few examples (1 PL, no JSON, no blog/donations; the only booking example, clinic-modernization, is EN) and no golden example plans | low | P | examples/briefs; tests/plan.test.ts:55; integration.test.ts:20-80 | Add 3-4 briefs (PL restaurant booking, PL foundation donations, EN blog/CMS as JSON). Golden JSON plans with a fixed `--today`. Applied in P6 (CI's CLI smoke loop now also runs `.yml` and `.json` briefs through `dist/cli.js`; three fictional briefs: `pl-restaurant-booking.yaml`, `pl-foundation-donations.yaml` with PayU, `en-blog-cms.json`; `tests/golden-plans.test.ts` compares the CLI JSON plan of all 9 examples, YAML and JSON, at `--today 2026-12-01` with `tests/golden/<stem>.plan.json`; regeneration only with `UPDATE_GOLDEN=1`, refused in CI; the example lists in `plan.test.ts` and `integration.test.ts` include `.json`). | Golden comparison per example; the JSON brief loads. |
| 057 | Coverage is not measured in the repo; runCitedTests is untested in-process and casts the reporter output | low | L | package.json; vitest.config.ts; graphify-evidence.ts:72-103 | Add @vitest/coverage-v8 with thresholds (95 statements / 90 branches). Fixture test. zod for the reporter JSON. | Fixture with one passed and one skipped test; malformed report gives a clear error. |
| 058 | 7.4k lines of security-critical .mjs are not type-checked; lint is not type-aware | low | L | tsconfig.json:22; check-policy.mjs; merge-pr.mjs; guard-git.mjs | `@ts-check` plus JSDoc and a non-strict `typecheck:scripts`. Hook excluded (frozen). Repro needs `--ignoreConfig`. | The typecheck step itself. |

### 2.8 Documentation
| ID | Title | Sev | Scope | Files | Solution |
|---|---|---|---|---|---|
| 059 | STATUS says "Stage I complete / Stage II not started"; the user's numbering makes that Stage 0 and current work Stage I Part I | medium | D | docs/STATUS.md:5,10-11,13,15,19,45,60,62,68,86-88 | Applied in P1: Stage 0, the Parts rule and this document (roadmap version 1.1). |
| 060 | The roadmap has no Stage 0 and no Part concept, and forbids Part documents | medium | D | MASTER-ROADMAP.md:6,41-56,141,143-144,167; README:45; CLAUDE.md:18 | Applied in P1: Stage 0, the Parts rule and this document (roadmap version 1.1). |
| 061 | Roadmap stage outcomes cannot be measured; dependencies are delegated to STATUS | medium | D | MASTER-ROADMAP.md:56,73,93-94,111-112,128,139,143-144 | 2-4 measurable exit criteria and a "Depends on" line per stage. Applied in P1. |
| 062 | Stage II implicitly needs a minimal QA harness and dev secret handling placed in Stages III and IV (`:140` allows pulling them forward, but this is unstated) | low | D | MASTER-ROADMAP.md:68,71,86-89,105,140 | State the dependency; put the minimal harness and dev secrets in Stage II. Applied in P1. |
| 063 | README:6 and OVERVIEW:9-10,21 say agents execute the plan, but execution is manual (STATUS:120) | low | D | README.md; OVERVIEW.md; NEXORA-PR-1:44 | State that the execution layer is defined but manual. Applied in P2 (README, OVERVIEW §1; NEXORA-PR-1 §3 is left to 022, P17). |
| 064 | OVERVIEW feature contract omits the `excluded` class | low | D | OVERVIEW.md:47-58 | Add the row. Applied in P2. |
| 065 | The pr-steward's Graphify rule omits the ancestor condition | low | D | nexora-pr-steward.md:31-33 | Point to the Skill step and §2.5/§11, and extend merge-gate-policy-text.test.ts. Applied in P3 (the steward points to Skill steps 7 and 8 and states the ancestor condition as CLAUDE.md and the Skill do; the restatements in GRAPHIFY-LEDGER.md, PR-LIFECYCLE.md and the Skill's step 10 state it too; a test checks every sentence of eight documents that restates the rule in one of three wordings, the policy in its two exact wordings, since §2.5's exception sentence and the §7 row abbreviate the rule and the policy changes only on the user's instruction). |
| 066 | Intake steps are duplicated in agent and Skill; the agent's M365 write step lacks a hand-back (STATUS follow-up 1) | low | D | nexora-intake-analyst.md:4,13-15; nexora-intake SKILL.md | The agent follows the Skill, plus a hand-back line. Policy-text test. Applied in P3 (the Skill says where a subagent run stops; STATUS follow-up 1 marked as taken up). |
| 067 | The architect describes mode overrides and project workflows the engine does not support | low | D | nexora-architect.md:3,14-15 | Reword: confirm the modes and record deviations. Applied in P3 (description and body; the agent states that the engine has no per-project mode override). |
| 068 | Agent hand-offs have no stated orchestrator or contract | low | D | implementer.md:13; intake-analyst.md:21; OVERVIEW | Add an "Execution layer" section: main session orchestrates, plus a hand-off table. Applied in P3 (OVERVIEW §7, a pointer from §1 and from every agent, each agent's hand-back line). |
| 069 | A STATUS residual misreading ("free brochure") no longer reproduces; the list is anchored to 71731a9 | low | D | STATUS.md:101-102 | Re-verify the list at main, then drop or replace the example. Applied in P2: re-checked at 994a77e; the free-brochure example no longer reproduces and is replaced by one that does, the other items still reproduce ("Discount voucher shop" is reworded: it gets no capability, not only no payments). |
| 070 | The standards claim CLI args are zod-validated; they are not | low | D | DEVELOPMENT-STANDARDS.md:10 | Reword. Applied in P2. |
| 071 | The PR template omits check:ledger | low | D | .github/pull_request_template.md:13-17 | Add the row, or a single verify row. Applied in P2. |
| 072 | `business.competitors` and `assets.images` are accepted but never used | low | D | brief/schema.ts:71,104 | Document them as informational; they are carried via 024. Applied in P2 (schema comments). |
| 073 | "Pure" engine claims (buildPlan reads files by default) | info | D | OVERVIEW:8; ADR-0001:11; STANDARDS:12 | Use build.ts:49's wording. Applied in P2 (OVERVIEW, ADR-0001, STANDARDS). |
| 074 | CLAUDE.md:31 and OP-1 §2.5 say PR #2 "is" (not "was") the last PR opened by the agent that the user merges by hand (wording locked by test:63) | info | L (known limitation) | CLAUDE.md; OPERATING-POLICY.md:108-109 | Recommend leaving it as a quote of the decision. |
| 075 | README docs table omits the quality docs and tooling commands | info | D | README.md:34-46 | Add rows. Applied in P2. |
| 076 | "Stage" has three meanings | info | D | types.ts:243; documents.ts:24; markdown.ts:156; §8a; roadmap | Short glossary. Applied in P2 (OVERVIEW §6). |
| 077 | types.ts header overstates the shared contract | info | D | src/types.ts:4-5 | Reword. Applied in P2. |

### 2.9 Maintainability
| ID | Title | Sev | Scope | Files | Solution |
|---|---|---|---|---|---|
| 078 | Rule accretion in features.ts (2,873 lines), analyzeGaps and detectDependencies | medium | L | features.ts; gaps.ts:719; detect.ts:83 | Move term lists to per-locale data and split into rule tables, only after golden plans exist (056). |
| 079 | Governance code outweighs the engine, with very complex functions | medium | L | guard-git.mjs; merge-readiness.ts:508; check-policy.mjs | After PR #3: one function per CONDITION_ID in its own gate PR. Hook frozen, so record as a limitation. |
| 080 | TypeScript 7 is blocked by typescript-eslint's peer range `<6.1.0`; `tseslint.config()` is deprecated | info | L | package.json; eslint.config.js:4; ADR-0004 | Keep 6.0.3. Upgrade trigger: typescript-eslint supports 7.x. Optional defineConfig nit. |

---

## 3. Part I implementation plan (lowest risk first; independent topics may share a PR, `NEXORA-OP-1` §2.3)

**Constraints for every PR:**
- No PR touched merge-readiness.ts or merge-pr-cli.ts while PR #3 was open (it merged on 2026-12-21 as 994a77e).
- graphify-ledger.ts is a gate file, so P24 follows the two-phase rule (053); it lands after PR #3, which is now merged.
- PRs that change check-policy, ci.yml, package.json scripts or the hook are permission core. The agent may merge them through `npm run merge-pr` (CLAUDE.md).
- Each PR goes through the full-diff review, Graphify review and ledger triage (`NEXORA-OP-1` §11).

**Wave 1: documentation and tests only**
- **P1 `docs: roadmap renumbering (Stage 0 + Parts)`**: 059, 060, 061, 062. Also creates `docs/roadmap/stage-1/PART-I.md` holding this plan.
- **P2 `docs: accuracy corrections`**: 063, 064, 069, 070, 071, 072, 073, 075, 076, 077. Also the doc-only parts of 029 (Lighthouse a11y in the standards), 031 (OVERVIEW diagram) and 045 (locale note).
- **P3 `agents/skills: instruction corrections`**: 014, 065, 066, 067, 068, with policy-text tests.
- **P4 `docs: M365 client-data and privacy`**: 015, 019, 020.
- **P5 `test: catalog agent/skill references from .claude`**: 034.
- **P6 `test: golden example plans and new examples`**: 056. This is the safety net for Waves 2-3; later PRs update the golden files deliberately.
- **P7 `test: STATUS ledger per-status counts`**: 051.

**Wave 2: small engine and tooling fixes**
- **P8 `brief: input hardening`**: 017, 018, 041.
- **P9 `report: Markdown inline escaping`**: 016.
- **P10 `features: negated bespoke features and punctuation dedupe`**: 002, 044.
- **P11 `gaps: requirement conflicts and domain/hosting split`**: 003, 043.
- **P12 `stack: override consistency`**: 001.
- **P13 `planner: dependency closure and single lifecycle order`**: 025, 026.
- **P14 `refactor: shared enums and single normalization pass`**: 027. Behaviour-neutral; golden plans must stay unchanged.
- **P15 `triage-cli: error context and BOM`**: 042.

**Wave 3: the plan contract (additive; schemaVersion stays 1)**
- **P16 `plan: ProjectPlanSchema and version policy`**: 021.
- **P17 `plan: workflow execution inputs`**: 022.
- **P18 `plan: provenance and identity`**: 023, 024, 035.

**Wave 4: CI and governance (permission core)**
- **P19 `check-policy: require Verify steps and pin scripts`**: 004.
- **P20 `ci: checkout persist-credentials false and dev-inclusive audit`**: 009, 010.
- **P21 `ci: dependabot configuration`**: 011.
- **P22 `guard: destructive local git operations`**: 006. Allowed under the freeze carve-out; needs non-regression tests against over-denial. The destructive forms known to stay allowed are recorded in GUARD-RAILS.md ("Known limitations that remain at the freeze") and stay open until the user decides on them (user actions below); only then is one recorded as accepted, there and in the ledger.

**Wave 5: error intelligence**
- **P23 `ledger: unambiguous test evidence`**: 048. graphify-evidence.ts is not in GATE_FILES.
- **P24 `ledger: schema Phase A`**: gate file, after PR #3 merges. Every optional field of §4's schema extension (for 046, 047, 049, 050 and the `verification` data of 054), all `.optional()`. The `duplicate` status is not added to the status enum: a duplicate is an entry with `state: duplicate` and `duplicateOf` whose status follows its canonical entry (§4 transitions), so every existing value still parses; a resolved duplicate's resolution says why it is the same defect as its canonical entry; that resolution has no minimum length, and evidence the duplicate does give may be of any kind; its evidence may be left to that entry, except `user-decision:` evidence, which it needs itself where its status and `blocking` require one. recordReview's reopen (GF-0045) follows §4's transitions for entries that have these fields: an existing `state` becomes `reopened`, a duplicate reopened on its own is detached, and the duplicates of a reopened entry follow its status. Also documents 053, and updates the evidence comment in graphify-ledger.ts to P23's rule (every matching test passed; at least 12 characters).
- **P25 `ledger: registry tooling`**: 052 (lookup and metrics), 047 (checkTransitions and `check:ledger --since`), 046 (recurrence recording, called by `graphify:triage --update` after recordReview, and, for each entry recordReview reopens, a history item, plus `state: reopened` when it had no state). Lives in non-gate src/quality/ledger-registry.ts; no gate file changes.
- **P26 `ledger: back-fill`**: 049 (R-* entries) and 050 (categories and relations for every entry).
- **P27 `gate: posted commits in heads`**: 046 gate side, as the user decided on 2026-12-21: the gate requires every
  posted (Graphify key, commit) pair to be in its entry's `heads`. A gate PR after P24, with a `NEXORA-OP-1` §11.4
  amendment.

**User actions (NEXORA-OP-1 §4), outside any PR:**
- 005: enable secret scanning and push protection; Dependabot security updates optional (`NEXORA-OP-1` §4.3).
- 037: supply the templates.
- 046 gate side: decided by the user on 2026-12-21 (see "Decisions" above); implemented in P27.
- Check the CodeQL and secret-scanning alerts in the repository's Security tab (the agent's token gets 403).
- 006 residue: decide whether to accept the destructive forms P22 leaves allowed. GUARD-RAILS.md lists the known ones under "Known limitations that remain at the freeze"; the list is not exhaustive (`NEXORA-OP-1` §4: only the user accepts a risk).

**Deferred to later stages, with reasons:**

| Item | Stage or classification | Reason |
|---|---|---|
| 007 Node 22 EOL | Stage II | At Stage II's start; hard deadline 2027-04-30. Needs a CI matrix and check-policy changes. |
| 008 guard rails for client projects; 039 project repository; 040 package exports; 033 configuration layer | Stage II | No scaffolder or client repository exists yet. |
| 028 authorization markers; 038 agent tool fit | Stage III | The orchestrator that enforces them, and the agents' tools, are set when Stage III executes workflows through the agents. |
| 029 typed validation; 032 QA/performance order | Stage III | They need the quality harness that Stage III executes. |
| 030 stack ids | Stage II | Nothing consumes the stack yet. |
| 012 SHA pinning | Stage V | Low value now; part of the final security verification, with a decision on the documented trade-offs. |
| 013 agent least privilege | Stage III | The agents' tools are set when Stage III executes workflows through them. |
| 036 template locator; 037 templates | Stage IV | Waits on the user's templates. |
| 045 locale scoring | Stage II | Already surfaced to the client as an assumption; content production in Stage II uses the locales. |
| 054 fails-before; 055 Graphify reply-back | Stage III | Part of automatic failure analysis; needs worktree tooling and approval for external posting. |
| 057 coverage; 058 type-checking scripts | Stage III | Part of the quality infrastructure; strong coverage already, and the hook is frozen. |
| 078 features/gaps refactor; 079 gate split (with the per-verdict key count PR #3 adds) | Stage II | Refactors need the golden plans (P6) and PR #3 merged first; Stage II adds rules to features.ts. |
| 074 PR #2 "is" wording | Known limitation | Kept as the quote of the user's 2026-12-20 decision; tests/merge-gate-policy-text.test.ts locks it. |
| 080 TypeScript 7 | Known limitation | Blocked upstream; upgrade trigger: typescript-eslint supports TypeScript 7. |
| 031 code part (knowledge module) | Stage II | Behaviour-neutral refactor, not needed for Part I. |

---

## 4. Error-intelligence design summary

**Detection-source inventory.** Only Graphify findings (inline comments and review_status) are recorded and can be correlated, by key or exact title within the same file. None of these are recorded: human or bot PR reviews, CI Verify, vitest, ESLint, tsc, check:policy, CodeQL, Dependabot, npm audit (production deps, high and above only), agent and independent reviews (the R-* labels; recorded since P26), runtime exceptions and user reports. check:ledger re-verifies existing entries in every CI run. That is the strength of the current design.

**Lifecycle gaps.** Collection is manual. Deduplication works only on exact key or title. Analysis and classification are free text. There is no prioritization. Recurrences are lost. Information is lost between Analysis and Recording for every source except Graphify.

**State mapping.** The existing `status` stays. A new optional `state` refines it:

| Spec state | Representation |
|---|---|
| NEW | open / new (absent `state` means new; until P25, the GF-0045 reopen also leaves an entry without one) |
| UNDER INVESTIGATION | open / investigating |
| CONFIRMED | open / confirmed |
| KNOWN OPEN | open / known-open. It blocks the gate. Deferred defects go to the risk register instead. |
| FIXED, PENDING VERIFICATION | Derived: status fixed and CI has not passed yet. Not stored. |
| VERIFIED FIXED | Derived: status fixed and check:ledger passes on the head. Not stored. |
| REOPENED / REGRESSION | open / reopened, with a history item and recurrence outcome `regression` |
| DUPLICATE | status of its canonical entry / duplicate, plus `duplicateOf` (no new status value). No chains or cycles. Its status changes with the canonical entry's (§4 transitions). |
| NOT ACTIONABLE | false-positive / not-actionable |
| ACCEPTED RISK | user-accepted |
| STALE | fixed / stale |

**Allowed transitions:**
- new → investigating, confirmed, known-open, fixed, duplicate, false-positive or user-accepted
- investigating, confirmed, known-open or reopened → investigating, confirmed, known-open, fixed, duplicate, false-positive or user-accepted
- resolved → open/reopened, only with a history item (the GF-0045 reopen by `graphify:triage --update` gets one from P25's registry step)
- resolved, status unchanged, only with a history item: fixed → stale, false-positive → not-actionable, any resolved entry → duplicate (with `duplicateOf`); also back, stale → fixed and not-actionable → false-positive
- duplicate → duplicate of another canonical entry, with a history item (needed when its canonical entry becomes a duplicate itself: no chains)
- duplicate: its status changes with its canonical entry's in the same commit, with a history item; it stays a duplicate
- duplicate → reopened (state), when the link is refuted or the GF-0045 reopen applies to the duplicate but not to its canonical entry, with a history item; it then has its own status and evidence
- An entry is never removed. checkTransitions(base, head) enforces these rules in CI (`--since <merge-base>`). An entry the base does not have counts as new. The gate merges no open entry, so a PR usually shows only the net change: when a resolved entry was reopened and resolved again in the same PR, its new `history` items must form a chain of allowed transitions from the base's status or state to the head's (e.g. false-positive → open → fixed).

**Schema extension.** All fields are `.optional()`, never `.default()`, and the version stays 1:
- origin
- externalIds[] (unique across entries)
- state
- duplicateOf
- relatedTo[]
- rootCauseGroup
- rootCauseCategory (the assignment's 14 (functional, architectural, integration, data contract, type or schema, dependency, security, performance, reliability, configuration, documentation, test infrastructure, tooling or CI, policy violation) plus permission-guard-bypass)
- severityLevel
- recurrences[] (append-only)
- history[] (append-only)
- resolvedAt
- verification {failsBefore?, fixedIn?}

A fingerprint (sha256 of normalized path, symbol and title, first 16 hex characters) is computed by the lookup tool and not stored. It only proposes candidates and never auto-merges.

**Rollout.**
- Phase A (P24): schema only (plus recordReview's reopen, which must keep the new fields valid), in the gate file, merged before any data uses the new fields. Never mixed into PR #3.
- Phase B (P25/P26): ledger-registry.ts (lookup, metrics, transitions), recurrence recording, `check:ledger --since`, documentation and back-fill.
- Each phase gets its own Graphify review and triage.

**Part I versus later.**
- Part I: 046 (recording side), 047, 048, 049, 050, 051, 052, 053 (procedure), 054 (the `verification` data field only).
- Part I, decided 2026-12-21: gate enforcement of heads per posted commit (P27, `NEXORA-OP-1` §11.4 amendment); a
  recurrence classified as a regression reopens its entry through triage, never automatically (the existing GF-0045
  reopen stays, the agent's decision recorded under Decisions).
- Later: the fails-before run (054) and Graphify reply-back (055) in Stage III; importers for CodeQL, Dependabot and npm audit.
- Test files: tests/graphify-ledger.test.ts, new tests/ledger-transitions.test.ts, new tests/ledger-registry.test.ts. Together they cover the assignment's error-intelligence test list.

**Questions for the user, answered on 2026-12-21** (see "Decisions" above):
1. Should a recurrence classified as a regression reopen its entry automatically?
2. Should the gate require every posted (key, commit) pair to be in the entry's `heads`?

---

## 5. Refuted and unverified

**Refuted (dropped)**
- **"A duplicate cannot be recorded; hand-merge impossible".** The documented merge happens before `--update`, through graphifyKeys and aliases, so no new id or key collision arises. The cited GF-0022 is explicitly not a duplicate of GF-0012. Residual: there is no `duplicate` status for duplicates discovered late. It is folded into the P24 design and not reported as a separate finding.
- **"STATUS cites a non-existent §2.4".** §2 is a numbered list, and item 4 is the relevant principle.

**Unverified in this audit**
- GitHub code-scanning and secret-scanning alerts (the API answered 403 to the agent's token; secret scanning is disabled).
- Actions settings: default token permissions, allowed actions, fork-PR approval.
- Whether the example brief business names are fictional.
- Figures not re-measured on verification: timing (3.2 s / 4.7 s), coverage percentages, the 10-of-150 ambiguous needles, the TS 7 byte-identical build, function cyclomatic numbers, and the live M365 folder check (not repeated on verification).
- PR #3 (outside the audit's scope).
