# NEXORA — Master Product Roadmap

| Field      | Value                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| Roadmap ID | `NEXORA-RM-1` (cite as `NEXORA-RM-1 §<section>` or by stage, e.g. `NEXORA-RM-1 Stage II`)               |
| Version    | 1.8 — Part III of Stage II assessed and started (2026-12-27; history in §7)                             |
| Project    | Nexora Production Engine                                                                                |
| Target     | Production-ready autonomous website production system                                                   |
| Adopted    | 2026-12-20, on the user's explicit instruction                                                          |
| Status     | Central product development roadmap. The current stage, Part and assessment are kept in [`docs/STATUS.md`](../STATUS.md). |

This roadmap sets product direction. It does not override the operating policy
[`NEXORA-OP-1`](../policy/OPERATING-POLICY.md) (autonomy, Git, GitHub, PR, CI/CD, safety) or the principle
[`NEXORA-PR-1`](../principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md). Where they conflict, the policy wins.

---

## 1. Product Objective

NEXORA is an autonomous website production engine designed to transform a concise client brief into a professionally
designed, implemented, tested and deployable website.

The system should minimize human involvement while maintaining high engineering quality, predictable execution,
project-specific adaptability and operational safety.

The primary objective is not to create another website generator, but a reusable production system capable of
handling website projects of every industry and format and delivering them with consistent quality
([`NEXORA-PR-1`](../principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md) §1).

## 2. Development Principles

1. Prioritize practical production capabilities over unnecessary architectural complexity.
2. Preserve the existing deterministic planning engine and adaptive workflow architecture.
3. Reuse existing agents, Skills, workflows and modules whenever possible.
4. Avoid parallel systems, duplicated responsibilities and unnecessary abstractions.
5. Automate repeatable operations while preserving human control over critical decisions.
6. Prefer free and open-source solutions. Paid services and resources require explicit authorization.
7. Maintain production-ready implementation standards, regression tests and documented architectural decisions.
8. Adapt the roadmap to actual repository progress rather than implementing predetermined tasks regardless of
   necessity.
9. Assess at every stage whether serving every industry and format needs further improvements, and add them without
   waiting to be asked (`NEXORA-OP-1` §2.1).

## 3. Master Roadmap

Each of the stages I–V states its objective, what it depends on, its exit criteria and its completion outcome, and is
divided into Parts. The exit criteria are measurable and verified with evidence recorded in
[`docs/STATUS.md`](../STATUS.md) (§4). A Part states its objective, its scope, what it delivers and when it is complete,
including the exit criteria of the stage that it settles. A closed stage records what it was closed against.

| Stage | Parts | What it hands to the next stage |
| --- | --- | --- |
| 0 — Initial Foundation | — | A working planning engine, workflow catalog, agents, Skills, CI and policies |
| I — Foundation & Stabilization | 2 | A verified, versioned plan contract that a generator can rely on |
| II — Website Production Engine | 4 | Complete website projects that build and pass their own tests |
| III — Autonomous Execution & Quality | 4 | Websites built, checked and corrected by the agents, with quality evidence |
| IV — Deployment & Client Delivery | 3 | A repeatable path from a validated website to a deployed and handed-over one |
| V — Production Readiness & Continuous Improvement | 2 | A verdict, with evidence, on repeatable commercial production |

### Stage 0 — Initial Foundation (complete)

**Objective:** Build the first working foundation: the deterministic planning engine, the adaptive workflow catalog,
the Claude Code agents and Skills, the Microsoft 365 document registry, CI and the operating policies.

**Closed against:** the six scope items that version 1.0 of this roadmap gave Stage I (architecture and module
ownership; the planning engine and adaptive workflows; the agents and Skills; Graphify findings and repository
quality; GitHub integration, CI, security and policies; limitations that could block later stages), validated at
foundation depth, with the evidence per item in `docs/STATUS.md`.

**Completion outcome:** Delivered and closed on 2026-12-21. It was recorded at the time as "Stage I" (commit ce1d393,
merged in 9a6357e); the user renumbered it Stage 0 on 2026-12-21, when the stabilization work that follows became
Stage I.

### Stage I — Foundation & Stabilization (complete)

**Objective:** Establish a reliable and maintainable foundation for further development.

**Scope** (the areas Stage 0 validated at foundation depth, now audited at component level and stabilized):

- Audit the architecture, module ownership, interfaces and data contracts component by component, with an
  adversarially verified findings register and a production-readiness matrix.
- Resolve the confirmed findings in the planning engine, classification, dependency detection, adaptive workflows,
  agents, Skills and documentation.
- Version the plan contract and pin the planning output with golden example plans, so Stage II builds on a stable
  interface.
- Extend the Graphify findings ledger into a findings registry with persistent identities, lifecycle states and
  recurrence records.
- Re-verify the GitHub integration, CI, security and operating policies, and fix or record their gaps.
- Identify the minimum architectural requirements for Stage II and the limitations that could obstruct later stages.

**Exit criteria:**

1. `npm run verify` and CI on `main` pass, and the Graphify findings ledger has no open entry.
2. Every audit finding of Part I is fixed with a regression test or a documentation change, or recorded as a known
   limitation, as a dependency of a named later stage or as a user action under `NEXORA-OP-1` §4; none is left
   unclassified.
3. A component-level production-readiness matrix covers every component, and each component not production-ready
   names its remaining findings or the stage that resolves it.
4. The planning engine's output is pinned by golden example plans and a versioned plan contract that Stage II can
   consume, and findings have persistent identities, lifecycle states and recurrence records.

**Depends on:** Stage 0.

**Closed against:** the four exit criteria above, with the evidence per criterion in `docs/STATUS.md` and the final report
of each Part in its document.

**Completion outcome:** A stable, verified foundation ready for website production capabilities. Closed on 2026-12-23 with
the verdict "ready with documented limitations": what Stage II has to settle, and before which of its steps, is in the
document of Part II.

#### Part I — Repository Audit, Architectural Assessment & Production Foundation

**Document:** [Part I — Repository Audit, Architectural Assessment & Production Foundation](stage-1/PART-I.md)

**Objective:** Audit the repository, correct its confirmed weaknesses and establish the contracts that later work needs.

**Scope:** The scope of this stage, component by component, as its document details it.

**Delivers:** The findings register, the corrected components, the versioned plan contract with golden example plans,
the findings registry and the production-readiness matrix.

**Complete when:** The completion criteria in its document are met. It settles exit criteria 1, 2 and 3, and
exit criterion 4 except whether Stage II can consume the plan contract.

#### Part II — Foundation Integration, End-to-End Verification & Stage II Readiness

**Document:** [Part II — Foundation Integration, End-to-End Verification & Stage II Readiness](stage-1/PART-II.md)

**Objective:** Verify that the components stabilized in Part I work as one coherent and predictable system.

**Scope:**

- Integration of the components with each other, and architectural coherence with the remaining technical debt.
- The planning engine from brief to plan, end to end: repeatability, golden plans, and incomplete, contradictory and
  blocked briefs.
- Qualification of the plan contract for the generator of Stage II.
- Repository controls and security, compared with their actual behaviour.

**Delivers:** An updated production-readiness matrix, the dependencies of Stage II and the verdict on Stage I.

**Complete when:** The parts are verified together with reproducible evidence, and the verdict on the plan contract
settles exit criterion 4. It builds nothing of Stage II.

### Stage II — Website Production Engine

**Objective:** Transform the existing planning system into an actual website creation engine.

**Boundaries:** The projects it generates are verified with a minimal quality harness (build, unit tests, link check)
and basic responsive checks; the full QA automation, responsive and visual validation included, is Stage III. It
handles development secrets only; production credentials are Stage IV.

**Exit criteria:**

1. For every example brief in `examples/briefs/` whose plan is not blocked, NEXORA generates a project repository
   from that plan that installs, builds and passes its own tests with no manual edits; a blocked brief yields no
   project.
2. Each generated project implements every page and capability its plan lists, checked against the plan by a test,
   not by hand.
3. The minimal quality harness and the development secret handling run in every generated project.

**Depends on:** Stage I (the versioned plan contract, the golden example plans and the workflow catalog).

**Completion outcome:** NEXORA can independently produce complete website projects from approved project plans.

#### Part I — Production Architecture & Project Scaffolding

**Document:** [Part I — Production Architecture & Project Scaffolding](stage-2/PART-I.md)

**Objective:** Translate an approved plan into the structure of a real website project.

**Scope:**

- The generator's architecture: it reads a plan only through the plan contract and builds nothing from a blocked plan.
- Scaffolding: directory structure, starter templates, configuration, project-level dependencies and the technology
  stack that the plan selects.
- A repository for each project, with its own guard rails and separate from this one.
- Development secret handling (local configuration that is never committed) and the minimal quality harness, in every
  scaffold.
- The [minimum requirements](stage-1/PART-I.md#67-inputs-and-minimum-requirements-for-stage-ii) that Stage I hands over.

**Delivers:** Valid, structured and buildable project scaffolds.

**Complete when:** For each technology stack that the example plans select, a scaffold installs, builds and passes its
harness with no manual edits, and the [isolation of projects](../architecture/OVERVIEW.md#project-isolation) is enforced: two
projects generated one after the other share no file, configuration or credential, a slug already in use is refused, and a
test shows that a run for one project cannot write to the other or to this repository. It settles exit criterion 3.

#### Part II — Design System & Component Generation

**Document:** [Part II — Design System & Component Generation](stage-2/PART-II.md)

**Objective:** Give the generated projects a consistent and reusable visual foundation.

**Scope:**

- A design system for each project: design tokens, typography and colors.
- Layout primitives and reusable UI components, and their composition.
- Responsive foundations.
- Validation of each component, and of consistency across pages.

**Delivers:** A design system and a component set that every page of a generated project uses.

**Complete when:** Every generated component passes its own tests, and a check shows that a project's components and
layouts take their visual values only from its design system.

#### Part III — Page Generation & Website Implementation

**Document:** [Part III — Page Generation & Website Implementation](stage-2/PART-III.md)

**Objective:** Implement the complete website that an approved plan describes.

**Scope:**

- Pages, navigation and routing, composed from the layouts and components of Part II, for new websites and for the
  modernization of existing ones.
- Formats and pages:
  - Multi-page websites of the different website types, and of the formats within them: event, public institution,
    school, association or parish, documentation, directory or listings, community, course platform, artist or
    photographer, private occasion. The plan records the recognised format with its reason; the closed list of website
    types stays as it is. The format decides the first proposal of pages, navigation and structured data.
  - Ordinary pages: after the split of the feature rules, a feature that names no action or function is an ordinary page
    by default, in every industry. One optional question lists all pages read that way.
  - Pages that the client's position may require (operator's details, privacy, cookies, terms, accessibility statement),
    each in the list of pages as a draft for the client's legal approval.
  - Collections of repeated entries (listings, catalogue items, events, timetables, notices, obituaries, episodes,
    vacancies) as a page type of their own, with a list and a detail page. The plan asks how many entries there are, how
    often they change, and who edits them or which system supplies them, and chooses a CMS or an import accordingly.
  - Restricted sites (private, internal, for guests or members): no indexing and no public sitemap, also in the workflows
    of the plan; a question who may see the site; protection by a server or by a function of the host, never by a static
    page alone.
- What visitors can do:
  - A way to the main outcome on each site. When the outcome is calls, enquiries or visits and no form, booking or shop is
    planned, the plan asks how visitors get in touch, and assumes a telephone link and an e-mail address on every page.
  - The kinds of selling that a brief can name, each with its own question, dependency and pages, and not all as a parcel
    shop: goods, tickets (an external ticketing system by default), food orders, quote baskets, reservation for
    collection, subscriptions with recurring charges, files delivered after purchase, passes, and several sellers with
    payouts.
  - Orders without an online payment (on delivery, on collection, by invoice), which a missing payment provider does not
    block.
  - Booking wording read by its action and not by fixed phrases, after the split of the feature rules: "umów", "arrange" or
    "schedule" with a visit, viewing, drive or consultation, and "zapisy" with an event or class, are booking; a callback
    request is a form; advice about a visit is a page. The example providers follow the client's trade.
  - Forms, interactive elements and the external integrations that the plan requires, with development secrets only.
  - Contributions of visitors (a review, a guest book, a condolence, a signature under a petition) through a form: they go
    to the client first and stand on the site only after the client has read them.
- Content, assets and languages:
  - Content and asset placement.
  - Media that the site does not serve itself (films, audio, live transmissions): a dependency for their hosting that starts
    from the client's existing channel or a free service embedded with consent, paid streaming only with authorization, and
    captions or transcripts as part of the content.
  - Better language detection. A translation from, into or between languages is a service of the client, not a language of
    the site, unless the feature names the site or a version of it. Where both are possible, the question about languages
    is important and the further language is not planned.
- Components and design:
  - The components that the page types and industries need beyond those of Part II, decided by capability and format and
    not only by the example briefs: header with logo, action and language switch; table that scrolls inside a named region
    that can take the focus; compact grid (two columns on a phone); rows for prices, menus and opening hours; radio group
    and file field; breadcrumbs and pagination; accordion; badge; layout with a side column; figure tile. The contract test
    and the catalogue of Part II hold them.
  - The client's own brand material: an optional second colour with its own roles, computed and tested like the first, and a
    font file with a web licence, served from the site itself. Without a file the plan asks for it, and the fonts of the
    character stay.
  - A fixed dark ground as a choice of the design (`design.ground`: light or dark, one per site, no switch), with the same
    twelve roles computed on it and held by the same contrast tests, for the industries whose brand is dark.
- What the Parts before it hand over: the tables "Handed on" of [Part I](stage-2/PART-I.md#37-findings-and-limitations) and
  [Part II](stage-2/PART-II.md#37-findings-and-limitations). First come the split of the feature rules, before the first new
  planning rule of this Part, and the list of pages, before the first page.

**Delivers:** Complete website implementations of the approved plans, the further components in all three frameworks,
and an example brief for each page type and format that is added.

**Complete when:** Each generated project implements every page and capability that its plan lists, each further
component passes the contract test and stands in the catalogue, and each format of the scope has an example brief whose
plan names the format and gives a project. It settles exit criterion 2.

#### Part IV — Generated Project Qualification

**Objective:** Prove that the generated projects are complete and usable before the agents work on them autonomously.

**Scope:**

- Clean installation, build, unit tests, link check and configuration of every generated project.
- Completeness of each project against its plan.
- Basic responsive checks: no horizontal overflow at the breakpoints of the responsive-implementation workflow.
- Regression tests that fail when a change to the engine breaks a generated project.
- Coverage of the example briefs: every website type and format that Part III serves, and industries with different needs,
  half of them in Polish. Among them are at least a public institution, an event with tickets, a listings site, a course
  or community platform, a documentation site and a local trade. Each brief is added in Part III together with the page
  type it proves; this Part finds and closes what is missing.

**Delivers:** Reproducible evidence for each example brief, a table of the types, formats and industries that the briefs
cover, and the known limitations of the generated projects.

**Complete when:** The example briefs have the coverage that the scope names, held by a test, and all three exit criteria
hold together for every one of them. It settles exit criterion 1.

### Stage III — Autonomous Execution & Quality

**Objective:** Automate the website development lifecycle through coordinated Claude Code agents and adaptive
workflows.

**Boundaries:** It executes the existing workflow catalog with the existing agents and Skills, and extends them only
where a workflow needs it. It works on generated projects in development; deployment is Stage IV.

**Exit criteria:**

1. The agents execute end to end, on a generated project, every workflow its plan selects from intake through the
   performance phase (the deployment and maintenance workflows are Stage IV), with no manual step other
   than the decisions `NEXORA-OP-1` §4 reserves for the user.
2. Every produced website passes its end-to-end tests (Playwright) and its responsive checks at the breakpoints of the
   responsive-implementation workflow, shows no serious or critical accessibility violation (axe), and meets the
   Lighthouse budgets of the workflow catalog (performance at least 90, accessibility at least 95, SEO at least 95),
   with an evidence report per run. For a restricted site, the check that it cannot be indexed replaces the SEO budget.
3. A failed check leads to a corrective change and a re-run, and the failure is recorded in the findings registry.

**Depends on:** Stage II (websites to execute and test on); Stage I's findings registry.

**Completion outcome:** NEXORA can independently implement, validate and improve websites while maintaining defined
production quality standards.

#### Part I — Workflow Orchestration

**Objective:** Execute a plan's workflows in a predictable and traceable sequence.

**Scope:**

- Execution of the planned workflows in the order of their dependencies.
- Execution state and log.
- Handling of failures, and recovery of an interrupted run.
- Execution boundaries: a run stops at every decision that `NEXORA-OP-1` §4 reserves for the user.

**Delivers:** An orchestrator for selected development workflows.

**Complete when:** On a generated project, selected workflows run in the order of their dependencies, an interrupted run
resumes from its recorded state, and a run stops where the user must decide.

#### Part II — Agent Coordination & Delegation

**Objective:** Let several agents work on one project without conflicting responsibilities or uncontrolled changes.

**Scope:**

- Delegation of tasks, with one owner for each, and the tools each agent needs for its tasks.
- Shared execution context and the contracts for what one agent hands to the next.
- Prevention of conflicting changes.
- Aggregation of the results.
- The functions that a generated project reports as unsupported, built with the workflows of its plan as far as the
  client's decisions allow.

**Delivers:** Coordinated execution of the development workflows by the agents.

**Complete when:** The agents execute every development workflow that the plan of a generated project selects, each
change is attributed to one agent and task, and a test shows that conflicting changes are refused.

#### Part III — Automated Quality Assurance

**Objective:** Verify the quality of a website systematically and with evidence.

**Scope:**

- Functional and end-to-end tests with Playwright in the browser.
- Responsive validation and visual regression.
- Accessibility checks, and performance measurement and optimization, smaller versions of large pictures included.
- SEO checks only for sites meant for search engines; for a restricted site the check is that it cannot be indexed.
- Audits of existing websites.
- A quality report for each run.

**Delivers:** The quality workflows of the catalog as automated runs with evidence reports.

**Complete when:** Every check of exit criterion 2 runs on a generated project and detects a defect planted for it. With
the quality workflows running through the agents, it settles exit criterion 1.

#### Part IV — Failure Analysis & Corrective Execution

**Objective:** Find the cause of a failed check, correct it and prove the correction.

**Scope:**

- Automatic failure analysis and classification of defects.
- Corrective implementation.
- Controlled re-execution with a limit on attempts, and tests that prevent a regression.
- Recording in the existing findings registry.

**Delivers:** Websites whose failed checks are corrected and verified, or reported with their cause.

**Complete when:** A failed check leads through analysis and correction to a passing re-run and a registry entry, and
every produced website passes the checks. It settles exit criteria 2 and 3.

### Stage IV — Deployment & Client Delivery

**Objective:** Enable reliable deployment and professional project handover.

**Boundaries:** Preparation is automated; what costs money, uses production credentials, changes production or reaches
the client waits for the user's authorization ("Depends on").

**Exit criteria:**

1. The deployment and maintenance workflows execute end to end: a produced website deploys to a target environment
   and passes post-deployment checks (every route answers, TLS is valid, the end-to-end smoke tests pass), and the
   rollback procedure is documented and has been exercised.
2. No credential enters a repository; secret scanning and push protection are enabled.
3. The client handover package is generated from the templates in "Nexora documents".

**Depends on:** Stage III (validated websites); the Word templates in "Nexora documents"; secret scanning and push
protection, which only the user can enable; the user's authorization under `NEXORA-OP-1` §4.1 (hosting, domains and
anything else that costs money), §4.3 (production credentials and access) and §4.4 (production deployment and
communication with the client).

**Completion outcome:** NEXORA can take a validated website through deployment and prepare a complete client
handover.

#### Part I — Deployment Architecture & Infrastructure Preparation

**Objective:** Prepare a validated website for a controlled deployment without changing production.

**Scope:**

- Hosting and deployment architecture for the technology stacks in use.
- Preparation of VPS and other infrastructure, and domain and DNS workflows.
- Environment and deployment configuration, and its validation.
- What a website cannot bring itself or only with its final domain: permanent redirects from old addresses at the host of a
  static site, and canonical addresses, language links and sitemap when the domain is settled only here.
- Credential boundaries: where production credentials are kept and what may read them.

**Delivers:** A deployment configuration for each website, validated before anything is deployed.

**Complete when:** The configuration of a validated website passes its checks in a run that changes nothing in
production. It settles exit criterion 2, which every later deployment must keep.

#### Part II — Automated Deployment & Post-Deployment Verification

**Objective:** Deploy a validated website and verify that it works.

**Scope:**

- Execution of the deployment, with the configuration and the credentials of the target environment used only within the
  boundaries of Part I.
- Post-deployment checks: routes, TLS and smoke tests.
- Rollback.
- Evidence of each deployment.

**Delivers:** Deployed websites with evidence of their operational state.

**Complete when:** A website is deployed to a target environment, passes its post-deployment checks, and has been rolled
back and deployed again. It settles exit criterion 1 except the client handover and the maintenance workflow.

#### Part III — Client Documentation & Delivery

**Objective:** Prepare the complete handover of a deployed website to the client.

**Scope:**

- The handover package, with the deployment summary and the technical documentation.
- Maintenance instructions and update procedures.
- Reusable delivery templates in the existing Microsoft 365 document system.

**Delivers:** Complete client handover packages, ready for the user to send.

**Complete when:** A deployed website has a handover package generated from the templates, and its deployment and
maintenance workflows have been executed to the end. It settles exit criterion 3 and the remaining part of exit
criterion 1.

### Stage V — Production Readiness & Continuous Improvement

**Objective:** Validate NEXORA as a repeatable commercial website production system.

**Boundaries:** It uses the production path of Stages II to IV and improves it from measured results; a new capability
needs a finding that shows the need for it.

**Exit criteria:**

1. At least three realistic projects, of at least three different website types, are delivered end to end, each
   meeting the Stage III quality checks and the Stage IV delivery checks.
2. The execution time and cost of each delivered project are measured and recorded.
3. Every failure pattern that recurred across those projects has a catalog rule or a regression test.

**Depends on:** Stage IV.

**Completion outcome:** NEXORA is ready to support repeatable commercial website production.

#### Part I — Real-World Project Validation

**Objective:** Show on realistic projects that the established production path delivers.

**Scope:**

- Realistic projects of different website types, industries and levels of complexity, from brief to handover.
- Assessment of quality and reliability, with the time and cost of each project measured.

**Delivers:** Delivered projects with their evidence, and the list of failures that occurred.

**Complete when:** The projects are delivered and measured. It settles exit criteria 1 and 2.

#### Part II — Optimization & Commercial Readiness

**Objective:** Improve the production path from the results of Part I and judge its commercial readiness.

**Scope:**

- Optimization of execution time, cost and resources.
- Analysis of recurring failures, and improvements to workflows and templates.
- Production reliability and operational documentation.
- Final verification of the security, quality and delivery procedures.

**Delivers:** The improved production path, its operational documentation and the final assessment.

**Complete when:** The improvements are verified against the measurements of Part I, and the final assessment states
with evidence whether NEXORA is commercially ready. It settles exit criterion 3.

## 4. Roadmap Execution Rules

- The roadmap defines product milestones, not rigid implementation sequences.
- Each stage must begin with an assessment of the current repository state.
- The assessment at the start and at the end of a Part also asks what the system needs in order to serve more industries
  and formats, or to serve them better. The Part document records the answer. What the Part itself needs is added to it;
  the rest is added to the scope of the Part that will build it, with an entry in §7.
- Tasks should be derived from actual architectural needs and validated findings.
- Existing functionality must be reused whenever practical.
- Every significant implementation must include appropriate tests and documentation.
- A stage is not considered complete merely because its planned tasks have been implemented. Its completion must be
  supported by verification evidence.
- Dependencies between stages must be identified explicitly.
- New capabilities may be implemented earlier when they are necessary to unblock another stage.
- Every open stage is divided into Parts by engineering responsibility. The Parts of a stage are done in order, each on
  the verified result of the one before. A stage is complete when all its Parts are complete and its exit criteria hold.
- This roadmap describes the objective, scope and outcome of a Part. Its detailed tasks are held in one document,
  `docs/roadmap/stage-<n>/PART-<x>.md` (for example [`stage-1/PART-I.md`](stage-1/PART-I.md)), created when the Part
  starts. Avoid any other sub-stages or planning documents.
- When the assessment at the start of a stage or Part shows that a Part is unnecessary, too broad or wrongly placed, the
  smallest justified change is made here and recorded in §7. Every exit criterion keeps a Part that settles it.
- An item an earlier Part defers to a stage belongs to that stage's scope: the stage is not complete until each such
  item is resolved or deferred again, with a reason, to a named later stage or recorded as a known limitation.

Where these rules are kept: each stage's Parts, exit criteria and dependencies are in this roadmap (§3); a Part's
detailed tasks are in its Part document; the current stage and Part, its assessment and the verification evidence for
completion are recorded in [`docs/STATUS.md`](../STATUS.md).

## 5. Production Quality Requirement

All production-facing components must meet appropriate production standards before being considered complete.

This includes:

- Maintainable architecture.
- Correct error handling.
- Security and access control.
- Automated regression testing.
- Appropriate integration testing.
- Performance and reliability.
- Clear documentation.
- Verifiable implementation results.

Do not weaken quality thresholds to obtain a successful validation result.

## 6. Roadmap Ownership

This document is the central product development roadmap for NEXORA.

Detailed implementation plans should be created only when the corresponding stage or Part is ready to begin, in its
Part document.

The roadmap should evolve when actual implementation results demonstrate that a change is necessary. Any substantial
change to the product direction must be documented with its rationale (§7).

## 7. Revision History

| Version | Date | Change and rationale |
| --- | --- | --- |
| 1.0 | 2026-12-20 | Initial roadmap draft, adopted on the user's explicit instruction. |
| 1.1 | 2026-12-21 | On the user's instruction (the Stage I Part I assignment): the closed initial foundation becomes Stage 0, so the numbering of the five stages is consistent with the work under way; a stage's detailed tasks are held in Part documents, and an item an earlier Part defers to a stage stays in that stage's scope until it is resolved or deferred again; every open stage (I–V) gains measurable exit criteria and an explicit "Depends on" line, so completion and dependencies can be verified, and Stage 0 records what it was closed against; Stage I's scope restates the areas Stage 0 validated as component-level audit and stabilization work; Stage II gains a minimal quality harness and development secret handling, which its exit criteria need before Stages III and IV; responsive validation and the deployment and maintenance workflows are placed in the stages whose tooling verifies them (III and IV). The product direction is unchanged. |
| 1.2 | 2026-12-22 | On the user's instruction: every open stage is divided into Parts, each with its objective, scope, deliverables and completion condition, and the exit criteria it settles; an overview shows what each stage hands to the next. Objectives, exit criteria, dependencies and completion outcomes of the stages are unchanged, and so is Part I of Stage I. The former scope lists of Stages II–V are now the scopes of their Parts, or their boundaries. Four adjustments to the proposed division: the minimal quality harness and the development secret handling start in the first Part of Stage II, because an exit criterion wants them in every generated project; the modernization of existing websites is not optional, because an example brief needs it; in Stage III the criterion that all workflows run through the agents is settled with the quality workflows, not before them, so performance optimization, a step of the performance workflow, is done there too; and the final verification of security, quality and delivery stays in Stage V. |
| 1.3 | 2026-12-22 | On the user's instruction (the update of Stage I Part II): the isolation of projects, which the scope of Stage II Part I named as a separate repository for each project, becomes part of that Part's completion condition, so that it cannot be left for later. Objectives, exit criteria, scopes and dependencies are unchanged. |
| 1.4 | 2026-12-22 | Stage I is closed: both of its Parts are complete and its four exit criteria are met, with the evidence in `docs/STATUS.md`. Nothing else changes: the objectives, the exit criteria and the Parts of all stages stay as they are. |
| 1.5 | 2026-12-23 | Stage II has been assessed and its Part I started, with a document of its own. The assessment confirms the four Parts and changes no objective, exit criterion, scope or dependency. The date on which Stage I closed is corrected to that of the merge that closed it, 2026-12-23 (UTC). |
| 1.6 | 2026-12-24 | Part I of Stage II is complete, and Part II started on the user's instruction, with a document of its own. Its assessment changes no objective, exit criterion, scope or dependency. |
| 1.7 | 2026-12-27 | Part II of Stage II is complete. On the user's instruction: the objective names websites of every industry and format, and the assessment at the start and at the end of each Part looks for improvements that this needs, which the agent adds without asking (§1, §2, §4). The first such assessment, at the end of Stage II Part II on the user's instruction, planned trial briefs of many industries and formats. What it found to be a defect is corrected in that Part; what needs new pages, components or planning rules is placed here, because the scopes named website types only and the example briefs show few industries. Stage II Part III is widened by the formats of a site, ordinary and legal pages, collections of entries, further components, the kinds of selling, the way to the main outcome, booking wording, the languages of a translator, restricted sites, media hosted elsewhere, and a second colour, a typeface and a dark ground of the client's brand, and it names what the Parts before it hand over. Stage II Part IV is widened by the coverage of the example briefs, and both Parts by deliverables and completion conditions that show it. In Stage III, a restricted site is checked for not being indexed in place of the SEO budget (exit criterion 2 and Part III), as it cannot meet both; Stage V Part I names industries. The other exit criteria, the exit criteria that each Part settles and the dependencies are unchanged. |
| 1.8 | 2026-12-27 | Part III of Stage II started with its assessment, on the user's instruction, and has a document of its own. The assessment changes no objective, exit criterion or dependency. It adds one thing to the scope of the Part itself, contributions of visitors that the client reads before they stand on the site, because several trades need them and the scope named only forms. What it hands to later Parts is added to their scopes, so that it is not lost: the functions that a project reports as unsupported to Stage III Part II, smaller versions of pictures to Stage III Part III, and redirects at the host and full addresses to Stage IV Part I. It proposes a clearer wording of exit criterion 2 for functions that wait for the client's account and for those that the engine cannot build; the wording stands in the document of the Part and is not applied here. |

## Final Product Vision

A client provides a concise description of their website requirements. NEXORA analyzes the project, selects the
appropriate architecture, prepares the implementation plan, autonomously develops the website, validates its quality,
corrects identified problems, prepares deployment and delivers the finished project with the necessary
documentation.

The system should require minimal human intervention while maintaining professional production quality.
