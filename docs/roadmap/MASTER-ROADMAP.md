# NEXORA — Master Product Roadmap

| Field      | Value                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| Roadmap ID | `NEXORA-RM-1` (cite as `NEXORA-RM-1 §<section>` or by stage, e.g. `NEXORA-RM-1 Stage II`)               |
| Version    | 1.1 — Stage 0, Parts, exit criteria and dependencies (2026-12-21; history in §7)                        |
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
handling different types of website projects and delivering them with consistent quality.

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

## 3. Master Roadmap

Each stage lists its exit criteria, which are measurable and verified with evidence recorded in
[`docs/STATUS.md`](../STATUS.md) (§4), and the stages and inputs it depends on.

### Stage 0 — Initial Foundation (complete)

**Objective:** Build the first working foundation: the deterministic planning engine, the adaptive workflow catalog,
the Claude Code agents and Skills, the Microsoft 365 document registry, CI and the operating policies.

**Completion outcome:** Delivered and closed on 2026-12-21 with verification evidence in `docs/STATUS.md`. It was
recorded at the time as "Stage I" (commit ce1d393, merged in 9a6357e); the user renumbered it Stage 0 on 2026-12-21,
when the stabilization work that follows became Stage I.

### Stage I — Foundation & Stabilization

**Objective:** Establish a reliable and maintainable foundation for further development.

**Scope:**

- Validate the existing architecture and module ownership.
- Stabilize the planning engine, classification, dependency detection and adaptive workflow system.
- Verify the Claude Code agent and Skill architecture.
- Resolve actionable Graphify findings and repository quality issues.
- Validate GitHub integration, CI, security and operating policies.
- Identify architectural limitations that could obstruct subsequent stages.

**Parts:** [Part I — Repository Audit, Architectural Assessment & Production Foundation](stage-1/PART-I.md).

**Exit criteria:**

1. `npm run verify` and CI on `main` pass, and the Graphify findings ledger has no open entry.
2. Every audit finding of Part I is fixed with a regression test or a documentation change, or recorded as a known
   limitation or as a dependency of a named later stage; none is left unclassified.
3. A component-level production-readiness matrix covers every component, and each component not production-ready
   names its remaining findings or the stage that resolves it.
4. The planning engine's output is pinned by golden example plans and a versioned plan contract that Stage II can
   consume, and findings have persistent identities, lifecycle states and recurrence records.

**Depends on:** Stage 0.

**Completion outcome:** A stable, verified foundation ready for website production capabilities.

### Stage II — Website Production Engine

**Objective:** Transform the existing planning system into an actual website creation engine.

**Scope:**

- Automated project scaffolding based on generated plans.
- Reusable website architecture and starter templates.
- Design system generation and implementation.
- Component, page and navigation development.
- Responsive layouts and cross-device compatibility.
- Support for new websites and modernization of existing websites.
- Adaptable technology stacks based on project requirements.
- Handling of content, assets, forms and required integrations.
- A minimal quality harness for the generated projects (build, unit tests, link check); the full QA automation is
  Stage III.
- Development secret handling for integrations (local configuration that is never committed); production credentials
  are Stage IV.

**Exit criteria:**

1. For every example brief in `examples/briefs/`, NEXORA generates a project repository from the approved plan that
   installs, builds and passes its own tests with no manual edits.
2. Each generated project implements every page and capability its plan lists (checked against the plan, not by
   hand) and renders without layout errors at the breakpoints the design system defines.
3. The minimal quality harness and the development secret handling run in every generated project.

**Depends on:** Stage I (the versioned plan contract, the golden example plans and the workflow catalog).

**Completion outcome:** NEXORA can independently produce complete website projects from approved project plans.

### Stage III — Autonomous Execution & Quality

**Objective:** Automate the website development lifecycle through coordinated Claude Code agents and adaptive
workflows.

**Scope:**

- Automated workflow orchestration.
- Agent coordination and task delegation.
- Website audits and implementation corrections.
- Automated functional and end-to-end testing.
- Playwright-based browser validation.
- Accessibility and SEO verification.
- Performance measurement and optimization.
- Visual regression and responsive validation.
- Automatic failure analysis and corrective implementation.
- Evidence-based quality reporting.

**Exit criteria:**

1. The agents execute the catalog workflows end to end on a generated project, orchestrated without manual steps
   other than the decisions `NEXORA-OP-1` §4 reserves for the user.
2. Every produced website passes its end-to-end tests (Playwright), shows no serious or critical accessibility
   violation (axe) and meets the performance, SEO and accessibility budgets set in the development standards
   (Lighthouse), with an evidence report per run.
3. A failed check leads to a corrective change and a re-run, and the failure is recorded in the findings registry.

**Depends on:** Stage II (websites to execute and test on); Stage I's findings registry.

**Completion outcome:** NEXORA can independently implement, validate and improve websites while maintaining defined
production quality standards.

### Stage IV — Deployment & Client Delivery

**Objective:** Enable reliable deployment and professional project handover.

**Scope:**

- Hosting and infrastructure preparation.
- VPS, domain and DNS configuration workflows.
- Environment and deployment configuration.
- Secure credential and access handling.
- Automated deployment and post-deployment verification.
- Client documentation and project handover.
- Maintenance and update procedures.
- Integration with the existing Microsoft 365 document system.

**Exit criteria:**

1. A produced website deploys to a target environment and passes post-deployment checks (every route answers, TLS
   is valid, the end-to-end smoke tests pass); the rollback procedure is documented and has been exercised.
2. No credential enters a repository; secret scanning and push protection are enabled.
3. The client handover package is generated from the templates in "Nexora documents".

**Depends on:** Stage III (validated websites); the Word templates in "Nexora documents"; the user's authorization
for anything that costs money, such as hosting and domains (`NEXORA-OP-1` §4).

**Completion outcome:** NEXORA can take a validated website through deployment and prepare a complete client
handover.

### Stage V — Production Readiness & Continuous Improvement

**Objective:** Validate NEXORA as a repeatable commercial website production system.

**Scope:**

- End-to-end testing with realistic client projects.
- Verification across different website categories and complexity levels.
- Cost, execution time and resource optimization.
- Identification and elimination of recurring failure patterns.
- Improvements to reusable workflows and templates.
- Production reliability and operational readiness.
- Final verification of security, quality and delivery procedures.

**Exit criteria:**

1. At least three realistic projects, of at least three different website types, are delivered end to end, each
   meeting the Stage III quality checks and the Stage IV delivery checks.
2. The execution time and cost of each delivered project are measured and recorded.
3. Every failure pattern that recurred across those projects has a catalog rule or a regression test.

**Depends on:** Stage IV.

**Completion outcome:** NEXORA is ready to support repeatable commercial website production.

## 4. Roadmap Execution Rules

- The roadmap defines product milestones, not rigid implementation sequences.
- Each stage must begin with an assessment of the current repository state.
- Tasks should be derived from actual architectural needs and validated findings.
- Existing functionality must be reused whenever practical.
- Every significant implementation must include appropriate tests and documentation.
- A stage is not considered complete merely because its planned tasks have been implemented. Its completion must be
  supported by verification evidence.
- Dependencies between stages must be identified explicitly.
- New capabilities may be implemented earlier when they are necessary to unblock another stage.
- A stage may be divided into Parts. Each Part has one document, `docs/roadmap/stage-<n>/PART-<x>.md` (for example
  [`stage-1/PART-I.md`](stage-1/PART-I.md)), that holds its detailed tasks; this roadmap stays at the level of
  stages. Avoid any other sub-stages or planning documents.

Where these rules are kept: each stage's exit criteria and dependencies are in this roadmap (§3); a Part's detailed
tasks are in its Part document; the current stage and Part, its assessment and the verification evidence for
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
| 1.1 | 2026-12-21 | On the user's instruction (the Stage I Part I assignment): the closed initial foundation becomes Stage 0, so the numbering of the five stages is consistent with the work under way; stages may be divided into Parts, each with its own document; every stage gains measurable exit criteria and an explicit "Depends on" line, so completion and dependencies can be verified; Stage II gains a minimal quality harness and development secret handling, which its exit criteria need before Stages III and IV. The product direction is unchanged. |

## Final Product Vision

A client provides a concise description of their website requirements. NEXORA analyzes the project, selects the
appropriate architecture, prepares the implementation plan, autonomously develops the website, validates its quality,
corrects identified problems, prepares deployment and delivers the finished project with the necessary
documentation.

The system should require minimal human intervention while maintaining professional production quality.
