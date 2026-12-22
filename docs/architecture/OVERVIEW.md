# NEXORA Architecture Overview

## 1. System shape

NEXORA has two layers:

1. **Deterministic planning engine** (this repository, TypeScript) — turns a minimal brief into a reproducible
   `ProjectPlan`. Rule-based and fully tested; deterministic: the same brief, catalog, registry and planning date
   (`today`) always produce the same plan (`buildPlan`, `src/plan/build.ts`). It is not pure I/O-free code: unless
   the caller passes them, `buildPlan` reads the bundled workflow catalog and the client-document registry from disk
   ([ADR-0001](adr/0001-deterministic-planning-engine.md)).
2. **Execution layer** — Claude Code agents and Skills (`.claude/`) that read the plan and execute the selected
   workflows under the operating policy [`NEXORA-OP-1`](../policy/OPERATING-POLICY.md). The layer is defined but run
   manually today: a Claude Code session starts the agents and Skills, and nothing executes a plan automatically
   ([STATUS](../STATUS.md), "Known limitations"); automated orchestration is Stage III of
   [`NEXORA-RM-1`](../roadmap/MASTER-ROADMAP.md). Who runs when, and what each step hands back:
   [§7 Execution layer](#7-execution-layer).

From a brief file to a plan: the CLI parses the file (`loadBriefFile`) and renders the plan, and `buildPlan`'s own
steps run between them in call order:

```text
brief file (YAML/JSON) ──► loadBriefFile (CLI) ──► buildPlan:
     validateBrief (zod) ──► normalizeFeatures ──► collectCapabilities ──► classifyProject ──► resolveLocales
                                                                                                      │
     buildProfile (classification, features, locales, constraintCapabilities) ◄───────────────────────┘
          │
          ├──► analyzeGaps ─────────────────────────────────────────────────────────────────────────────────┐
          ├──► selectStack ─────────────────────────────────────────────────────────────────────────────────┤
          ├──► planWorkflows (catalog YAML, adaptation modes) ──────────────────────────────────────────────┤
          ├──► detectDependencies (reads the profile, the stack, the features and the planned workflows) ───┤
          ├──► mustUseGap (constraints.mustUse entries that no part of the plan names, added to the gaps) ──┤
          └──► documentsForWorkflows (Microsoft 365 registry) ──────────────────────────────────────────────┤
                                                                                                            ▼
     ProjectPlan (assumptions from the gaps and the stack, readiness from the gaps)
          └──► renderPlanMarkdown / JSON (CLI) ──► execution layer (agents & Skills, run manually today)
```

`buildPlan` normalizes the brief's features once and hands the result to every step that reads them
(`collectCapabilities`, `resolveLocales`, `buildProfile`, `analyzeGaps`, `detectDependencies`, `planWorkflows`).

The arrows are data flow, not imports. The module imports do not run one way: `src/analysis/gaps.ts` imports
`mustUsePlatforms`, `preferredStack` and others from `src/stack/select.ts`, which imports `containsTerm` and
`isDynamicProfile` from `src/analysis/`, so the two directories depend on each other. `src/brief/schema.ts` and
`src/workflows/planner.ts` also take a constant from each other's directory (`KEBAB_CASE_ID`, `MAX_SLUG_LENGTH`), which
joins the four directories in one loop. No file imports itself through a chain at run time; counting the type-only
import of `ProjectBrief`, `src/types.ts`, `src/brief/schema.ts` and `src/workflows/schema.ts` form a cycle. Shared
domain tables and predicates live in the modules that use them (for example, `src/dependencies/detect.ts` imports
five, among them `PERSONAL_DATA_CAPABILITIES` and `bookingContext`, from `src/analysis/gaps.ts`, and six, among them
`requiredPlatforms`, from `src/stack/select.ts`). The analysis↔stack loop is follow-up 5 of the module-ownership
review in [STATUS](../STATUS.md); Part I finding NX-AUD-031 defers the remedy to Stage II, for both loops: move the
shared tables and constants into a `src/knowledge/` leaf module so imports run one way.

## 2. Modules

| Module | Responsibility |
| --- | --- |
| `src/types.ts` | Shared domain contract (the domain types modules exchange; option and helper-result types stay in their own modules; see also Shared predicates below) and the value lists the schemas share (`PROJECT_TYPES`, `CAPABILITIES`, `WORKFLOW_PHASES`, `BUDGET_TIERS`, `CONTENT_READINESS`) |
| `src/brief/` | Brief schema (`schema.ts`: text rules and size limits) and file loading (`load.ts`: UTF-8 decoding, the 1 MiB file cap, empty-file and load-failure messages); the limits are listed in the [README](../../README.md) |
| `src/analysis/` | Feature normalization (EN/PL), classification, locale inference, profile, gap analysis |
| `src/stack/` | Rule-based stack recommendation with rationale and alternatives |
| `src/dependencies/` | Early detection of accounts, access, credentials, decisions and content needed |
| `src/workflows/` | Catalog schema + loader/validator, condition matcher, adaptive planner, lifecycle order (`lifecycle.ts`) |
| `src/integrations/` | Microsoft 365 client-document registry |
| `src/plan/` | Orchestration into a `ProjectPlan` and readiness verdict (`build.ts`); the plan's runtime schema `ProjectPlanSchema` (`schema.ts`) and its reader `readPlan` (`read.ts`, both under Plan contract below); project slug, brief digest and engine version (`identity.ts`) |
| `src/report/` | Markdown rendering |
| `src/cli.ts` | `nexora plan | validate | workflows | documents` |
| `src/index.ts` | Re-exports the planning-engine API (types, `validateBrief`, `loadBriefFile`/`parseBrief`, the brief limit constants, `buildPlan`, `readPlan`, `ProjectPlanSchema`, `projectSlug`, `digestBrief`, `ENGINE_VERSION`, `renderPlanMarkdown`, `loadCatalog`/`validateCatalog`, `planWorkflows`, the documents registry); the CLI calls the same functions directly; no package entry point yet |
| `src/quality/` | Graphify findings ledger (NEXORA-OP-1 §11): schema, key/exact-title matching, triage, evidence check (`npm run graphify:triage`, `npm run check:ledger`); registry tooling (`ledger-registry.ts`: recurrences, transition check `check:ledger -- --since`, `npm run ledger:lookup`, `npm run ledger:metrics`), which the merge gate does not import — repository tooling, not part of the planning engine |
| `src/github/` | Gated merge into `main` (NEXORA-OP-1 §2.5): pure readiness conditions (`merge-readiness.ts`) and the `npm run merge-pr` CLI that calls GitHub through `gh api` — repository tooling, not part of the planning engine |
| `workflows/catalog/` | Reusable workflow definitions (one YAML per workflow) |
| `integrations/microsoft365/` | Registry of the "Nexora documents" OneDrive folder |
| `scripts/check-policy.mjs` | Policy integrity, link and secret checks (CI) |
| `scripts/merge-pr.mjs` | Wrapper of `npm run merge-pr`: runs `main`'s gate (`src/github/merge-pr-cli.ts`) from a fresh checkout of `main` (NEXORA-OP-1 §2.5) |
| `scripts/hooks/guard-git.mjs` | PreToolUse guard for NEXORA-OP-1 §3 — threat model, layers and limitations: [GUARD-RAILS](../quality/GUARD-RAILS.md) |

### Feature contract (`NormalizedFeature`)

Every free-text feature from the brief is normalized (EN + PL keywords; duplicates are dropped when their text is the
same after case and diacritics are normalized and every run of characters other than letters and digits, punctuation
and whitespace included, is collapsed: "Online shop", "Online shop." and "online-shop!" are one feature, "Blog" and
"Blog 2" are two; currency signs, "<", ">" and a "+" or "#" that ends a word count as text) into exactly one of four classes:

| Class | Fields | Delivered by |
| --- | --- | --- |
| Capability-backed | `capabilities` non-empty | Catalog workflows selected by those capabilities; `core-development` builds user accounts, search, galleries and file downloads (each a configure note), `deployment-preparation` sets up analytics, and several languages configure the workflows they concern |
| Standard page | `standardPage: true`, `custom: false` | `core-development` (listed in its "Standard pages" configure note). A page that shows data of an outside system ("Price list synced with our ERP") also gets an access dependency |
| Custom | `custom: true` | A generated `custom-feature-*` workflow plus a `custom-features` gap |
| Excluded | `excluded: true`, no capabilities, `standardPage` and `custom` false | Nothing: all of its capability wording is negated ("No user accounts", "Bez newslettera"), or it has neither capabilities nor a standard page and every clause plainly refuses bespoke wording: a negator, the plain name of a function and at most a time or a courtesy ("No AI configurator", "Bez kalkulatora", "We don't want a price calculator for now"). A list of functions joined by "or", by "and" after a refusal in a sentence, or in Polish by the genitive refuses each of its things ("No blog, newsletter or live chat"). A refusal that says more or names no function ("We don't want the shop to be slow", "We don't want accounts, not counting staff", "No downtime", "Nie zmieniać adresów URL"), or a refusal in a sentence next to something wanted ("Loyalty cards, we don't want an app"), excludes nothing; the report lists it as "excluded (negated in the brief)" |

Capabilities take precedence over standard pages and over bespoke functionality: a feature that names a calculator, a
configurator, AI or a dashboard is custom only when it names no capability. A feature that names a capability together
with a page or a plainly named bespoke function ("Booking with a 3D room configurator", "Contact form, about us and
pricing pages") is delivered by the workflows of its capability; the rest is not planned, and the
`feature-parts-unplanned` gap quotes it. Other bespoke wording next to a capability (AI, a dashboard, a loyalty
programme, a job board) gives no gap: list it as a feature of its own. A system the feature connects ("integrated with
our ERP") is an access dependency. A loyalty programme as the feature itself is custom; its rules or a page about it are
a standard page.

The brief is also read for what the plan leaves out (`src/analysis/unplanned.ts`). These gaps only ask; they add nothing
to the plan: `unlisted-capabilities` (a shop, payments, user accounts or booking named only in the purpose or goal),
`notes-requirements` (notes that name a capability or a language of the site the plan lacks, or refuse a capability it
has) and `must-use-unplanned` (`constraints.mustUse` entries the plan does not settle on: named nowhere, or only as one
of several options).

### Plan contract (`ProjectPlan`)

The plan, as `buildPlan` returns it and `nexora plan --format json` writes it, is the interface to whatever executes it.
Its type is `ProjectPlan` (`src/types.ts`) and its runtime schema is `ProjectPlanSchema` (`src/plan/schema.ts`, exported
from `src/index.ts`); the typecheck fails when the two differ. CI's smoke step parses every example plan of the built CLI
with it. The schema checks the structure of the plan, not the agreement between its parts, which `buildPlan` guarantees
with the bundled catalog (with an injected one that lacks a bundled workflow, a dependency can be needed by a workflow
that is not planned; `readPlan` refuses that plan). A program that acts on a plan therefore reads it with `readPlan`
(`src/plan/read.ts`, exported from `src/index.ts`): it checks the schema, `briefDigest` against the embedded brief and
the agreement below, and lists what is wrong:

- readiness and the blocking questions against the gaps;
- the project (name, purpose, slug) against the brief;
- unique ids, every reference to a planned workflow or a listed client document, and the workflow order;
- each feature in exactly one class, its capabilities in the profile, and one generated workflow per custom feature;
- the project type and the existing site, which the classification and the profile both give.

It compares nothing else. For example, it does not notice an assumption or validation entry removed or edited; a
dependency, a feature with a capability or one of several non-blocking gaps removed; another stack; or a catalog
workflow removed together with every reference to it. A refused plan is not repaired; plan the brief again. Such a
program also builds nothing from a plan whose `readiness` is `blocked`.

Each planned workflow names what its execution needs: the `agents` and `skills` that execute it and the `outputs` it
delivers, next to its steps, validation and dependencies. A catalog workflow has those of its catalog entry; a generated
one (`custom-feature-*`, `standard-pages`) has those of one constant, `GENERATED_WORKFLOW_DEFAULTS`
(`src/workflows/planner.ts`). The Markdown report lists them under each workflow.

The plan records what it was made from and which project it belongs to:

| Field | Content |
| --- | --- |
| `engineVersion` | Version of the engine package (`ENGINE_VERSION`, equal to `package.json`). It is not raised for each rule change, so two commits with the same version can plan differently |
| `planningDate` | The date the deadline was checked against (`today`, `--today`); `null` when the caller gave none |
| `project.slug` | The project's stable id: the brief's optional `project.slug`, otherwise derived from the name ("Piekarnia Złoty Kłos" gives `piekarnia-zloty-klos`; `project` when no letter or digit of the name can be kept; `con-project` for "Con", as OneDrive and Windows reserve `con`, `prn`, `aux`, `nul`, `com0`-`com9` and `lpt0`-`lpt9`, which the brief's own slug may not be). It names `out/projects/<slug>/` and `Clients/<project>/` in Microsoft 365. The engine does not check that it is unique: when two projects would share it, one brief sets `project.slug` |
| `brief` | The validated brief, whole, so nothing of it is lost (audience, deadline, business, notes) |
| `briefDigest` | SHA-256 of the brief's canonical JSON (keys sorted, no whitespace): `digestBrief` of a validated brief gives the same value unless the brief was edited. Compute it on `brief` as read, not after `ProjectPlanSchema` of another engine version, which drops brief fields it does not know (`readPlan` does so) |

The Markdown report shows the slug, the planning date and the engine version, but of the embedded brief only the notes, as an
escaped quotation that says what the notes are read for. What looks like a password or a key in any text of the brief is
replaced by a placeholder there (`src/report/credentials.ts`, plain forms only); the JSON keeps the brief as it was given. As the JSON
plan contains the whole brief and the report quotes parts of it, the plan of a real client is client data in either
format and is never committed ([ADR-0003](adr/0003-client-documents-in-microsoft-365.md)); the only
plans in the repository are the golden plans of `examples/briefs/`, which is for briefs written as examples only.

`schemaVersion` is the version of this contract. It rises only when an existing reader would refuse the plan or
misread it:

| Change to the plan | `schemaVersion` |
| --- | --- |
| A new field, at any level, that existing readers can ignore | Stays the same (additive) |
| Other text, order or number of entries, as from a changed planning rule or catalog | Stays the same; the golden plans show it |
| A field removed, renamed, given another type or meaning, or no longer always present | Rises by 1 |
| A new value of a closed list (project type, capability, phase, readiness, severity, mode, kind, cost, ...) | Rises by 1: the previous schema refuses it |

- **Newer plan, older reader:** the schema drops fields it does not know instead of refusing them, so a plan that only
  gained fields still parses. A plan with another `schemaVersion` is refused.
- **Older plan, newer reader:** a field added within a version is required by the schema when the engine always writes
  it, so an older plan can be refused, with the path of the missing field. Plan the brief again instead of editing the
  plan.
- A change that raises the version updates the type, `buildPlan`, the schema, the golden plans and this section in one
  PR. The engine writes one version only.

### Shared predicates

- `isDynamicProfile` (`src/analysis/profile.ts`) — the project needs a server/serverless runtime (e-commerce or
  web-application type, or the e-commerce, user-accounts or payments capability). Used by stack selection, the
  hosting gap and the `dynamic` workflow condition, so they never disagree.
- `PERSONAL_DATA_CAPABILITIES` (`src/analysis/gaps.ts`) — drives the legal-documents dependency, the DPA client
  document (in the client-documents table and in every planned workflow) and the privacy gap (the gap additionally
  scopes the GDPR/UK GDPR regime to EU/UK, worldwide and unspecified audiences).
- `mustUseCapabilities` (`src/analysis/gaps.ts`) — capabilities required by `constraints.mustUse` alone (a payment
  provider → payments, a booking engine → booking, a CMS or site builder → cms); `buildPlan` adds them to the profile,
  with cms for a CMS or site builder named in `constraints.preferredStack`, also one that is itself the framework
  ("WordPress"; `prefersCms`, read by `constraintCapabilities`), so a required
  or preferred provider or platform is never dropped. `mustUsePlatforms` / `migrationSourcePlatforms`
  (`src/stack/select.ts`) — required platforms set the stack's CMS, commerce platform or framework, and the platform
  a migration leaves is not recommended again; both are recorded in `StackRecommendation.constraintNotes` and listed
  as `stack:` assumptions.
- `preferredStack` / `missingFrameworks` (`src/stack/select.ts`) — how `constraints.preferredStack` is read: the wanted
  alternatives without what it rules out ("Next.js, not WordPress"), and the required frameworks they replace. Only a
  plain text is read so: platform names, tools, separators and neutral words, with refusals and moves of bare names
  (`readStack`). Any other text ("Currently on Wix", "no paid WordPress plugins", "WordPress only for the blog") stays
  the framework's wording, chooses, rules out and contradicts nothing, and gives the `important` gap `preferred-stack-unclear` when
  it names a platform. A refused tool, language or host ("No Vercel") gives that gap too, next to any conflict.
  `frameworksUsedWithPreferred` — the required frameworks a preferred stack without one of its own ("TypeScript and
  Tailwind CSS") is used with. Read by stack selection and the `preferred-stack-conflict` gap, so they never disagree. `excludedPlatforms` adds the commerce
  platform a migration leaves to what is ruled out: neither the stack nor the dependencies recommend one of them.
- `contradictsPlainly` / `requiresPlainly` (`src/analysis/certainty.ts`) — the one certainty test of the two conflict
  gaps that read free text (`capability-conflict`, `project-type-conflict`). They block only when both sides are plain
  statements: a capability's own name with neutral words ("Online shop", "No online shop"), `constraints.mustUse` or
  `project.type`. Any other wording that may contradict (a part, audience, place, time, manner or link, or a word the
  test does not know) gives an `important` gap whose assumption says what the plan builds, so a misread phrase costs a
  question and never blocks the plan.
- `bookingContext` (`src/analysis/gaps.ts`) — rooms, tables or appointments, so the booking gap and dependency name
  the same class of provider (hotel booking engines, table reservation systems or schedulers).
- `lifecycleOrder` / `WORKFLOW_LIFECYCLE_ORDER` (`src/workflows/lifecycle.ts`) — the one workflow lifecycle order: a
  stable topological sort by `dependsOn`, ties broken by phase and then catalog (file-name) order. The planner orders
  the plan with it and `nexora workflows` lists the catalog with it; the constant is its result for the bundled
  catalog (a test keeps them equal) and types the `neededBy` of external dependencies. `buildPlan` orders the
  dependencies by their `neededBy` workflow's position in the plan, so the two orders never disagree.

## 3. Key design decisions

| ADR | Decision |
| --- | --- |
| [0001](adr/0001-deterministic-planning-engine.md) | Deterministic, rule-based TypeScript planning engine; LLM agents execute, not plan-generate |
| [0002](adr/0002-adaptive-workflow-catalog.md) | YAML workflow catalog with condition DSL and reuse/configure/custom adaptation modes |
| [0003](adr/0003-client-documents-in-microsoft-365.md) | Client document templates live in Microsoft 365; repository holds only a registry |
| [0004](adr/0004-toolchain-pinning.md) | Toolchain pinned to TypeScript 6.0.x for typescript-eslint compatibility |

## 4. Readiness model

| Readiness | Condition | Next step |
| --- | --- | --- |
| `ready-to-start` | No gaps | Execute workflows |
| `ready-with-assumptions` | Only non-blocking gaps, each with a documented assumption | Execute workflows; assumptions visible in plan |
| `blocked` | ≥ 1 blocking gap (money, legal, credentials, product direction, requirements that certainly contradict each other) | Ask only the blocking questions (CLI exit code 2) |

## 5. Extension points

- New capability → add to `CAPABILITIES`, keyword dictionary, stack/dependency rules, workflow conditions, tests; raise
  the plan's `schemaVersion` (§2, Plan contract).
- New plan field → `ProjectPlan` (`src/types.ts`), `ProjectPlanSchema` (`src/plan/schema.ts`), `buildPlan`, golden plans.
- New workflow → `workflows/catalog/<id>.yaml`; validated by `validateCatalog` (ids, dependencies, cycles, phase order);
  add its id to `WORKFLOW_LIFECYCLE_ORDER` (`src/workflows/lifecycle.ts`) where `lifecycleOrder` places it (a test
  compares the two). The planner replaces a dependency on a workflow a project does not select by that workflow's
  nearest selected dependencies, so the plan keeps every ordering the catalog implies, and makes the first workflows
  after the development phase (`responsive-implementation` in the bundled catalog) wait for the generated
  `custom-feature-*` and `standard-pages` workflows.
- New client document → registry entry + reference from a workflow's `clientDocuments`.

## 6. Glossary: "stage" and "phase"

The word "stage" has three meanings in this repository; the code keeps its names.

| Term | Meaning | Defined in |
| --- | --- | --- |
| Roadmap stage (Stage 0, Stages I to V) and its Parts | A product milestone of the master roadmap; its detailed tasks are held in Part documents (for example Stage I Part I), and the current stage and Part are in [STATUS](../STATUS.md) | [`NEXORA-RM-1` §3](../roadmap/MASTER-ROADMAP.md#3-master-roadmap) and [§4](../roadmap/MASTER-ROADMAP.md#4-roadmap-execution-rules) |
| Lifecycle phase (`WorkflowPhase`) | A step of a website project's lifecycle in the planning engine (intake, audit, architecture, ... maintenance); every catalog workflow has one. The client-document registry's `stage` field and the "Stage" column of the plan's client-documents table hold such a phase | `WORKFLOW_PHASES` in `src/types.ts`; `src/integrations/documents.ts`; `src/report/markdown.ts` |
| Report stage | Any unit of the agent's work that ends with a report to the user: a lifecycle phase, a fix, review or verification round, a push or PR and its verification, a configuration change, a stop for a critical blocker | [`NEXORA-OP-1` §8a](../policy/OPERATING-POLICY.md#8a-a-report-after-every-stage-recurring-mandatory) |

A Part document may also divide its own work into phases (Part I has Phases A to J); those belong to that Part only.

## 7. Execution layer

The main Claude Code session orchestrates. It is the only part of the layer that talks to the user: it starts each
agent below as a subagent, asks the user the blocking questions (`NEXORA-OP-1` §4), does every Microsoft 365 write
and every Microsoft 365 step of a workflow whose agent has no Microsoft 365 tools (`nexora-client-documents` Skill;
only `nexora-intake-analyst` has Microsoft 365 tools, the read-only `sharepoint_folder_search` and `read_resource`)
and reports every stage (§8a). An agent never starts another agent: it stops and hands back to the main session,
which starts the next one. Each workflow in the plan names its agents and Skills (§2, Plan contract). Like the rest
of the layer this is run manually today (§1); automated orchestration is Stage III of
[`NEXORA-RM-1`](../roadmap/MASTER-ROADMAP.md).

Client-project artefacts (brief, plan, project ADRs, code) stay in the git-ignored working folder
`out/projects/<slug>/` (`<slug>` is the plan's `project.slug`, §2); the brief and the plan are also kept in the
client's subfolder of the Microsoft 365 "Nexora documents" folder
([ADR-0003](adr/0003-client-documents-in-microsoft-365.md)). Where project ADRs and code are kept beyond the working
folder is not decided yet: a separate project repository is Stage II. This repository's ADRs
(`docs/architecture/adr/`) and its workflow catalog (`workflows/catalog/`) record engine decisions only.

Most catalog workflows and every generated workflow of a client project name the `nexora-pr-lifecycle` Skill, and
some catalog workflows name `nexora-pr-steward`. Until a client project has its own repository (Stage II) nothing of
it is published as a pull request: the steward drives only this engine repository's PRs, and for a client project
the main session reports.

| Agent | Runs when | Input | Output, handed back to the main session | Next |
| --- | --- | --- | --- | --- |
| `nexora-intake-analyst` | A new brief, or a changed one | The client's brief; it follows the `nexora-intake` Skill | `out/projects/<slug>/brief.yaml`, `PLAN.md` and `plan.json`, the readiness verdict, the blocking questions, one consolidated request for the dependencies that need the user, the target subfolder `Clients/<project>/`; or, when a required brief field is missing, only the question for it | The main session writes the brief and plan to Microsoft 365 and asks the blocking questions; when the plan is not blocked, `nexora-architect` |
| `nexora-architect` | After intake, before implementation | `plan.json`, the interface of §2, and `PLAN.md`, the same plan to read (stack, workflows and their adaptation modes) | The confirmed stack with versions, the confirmed adaptation modes and recorded deviations, project ADRs in `out/projects/<slug>/adr/`, any engine defect found | `nexora-implementer` |
| `nexora-implementer` | A plan workflow that names it; an engine fix | The plan, the architect's decisions, DEVELOPMENT-STANDARDS | Code and tests in `out/projects/<slug>/` (client project) or on an engine feature branch (engine change) | `nexora-qa-validator` |
| `nexora-qa-validator` | After the implementer's hand-back: before a PR is opened or updated, and before a deployment | The project folder or the branch, and the plan's validation | Each check as passed, failed or could not run, with evidence; root cause and fix for each failure | Failures: `nexora-implementer`. All passed: `nexora-pr-steward` for an engine branch; for a client project the main session reports, and a deployment needs the user's authorization (`NEXORA-OP-1` §4.4) |
| `nexora-pr-steward` | An engine branch is ready to publish, or a PR needs attention | The branch; it follows the `nexora-pr-lifecycle` Skill | The PR with one §7 status, the §8/§8a report, the gated merge (`npm run merge-pr`), the Graphify steps it could not run (delegated to the main session) | The main session reports to the user |

The Skills: `nexora-intake` (followed by `nexora-intake-analyst`, or by the main session directly),
`nexora-client-documents` (the main session; of the agents only `nexora-intake-analyst` can read with it),
`nexora-pr-lifecycle` (followed by `nexora-pr-steward`).
