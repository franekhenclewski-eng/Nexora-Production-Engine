# NEXORA — Master Product Roadmap

| Field      | Value                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| Roadmap ID | `NEXORA-RM-1` (cite as `NEXORA-RM-1 §<section>` or by stage, e.g. `NEXORA-RM-1 Stage II`)               |
| Version    | 1.0 — Initial Roadmap Draft                                                                             |
| Project    | Nexora Production Engine                                                                                |
| Target     | Production-ready autonomous website production system                                                   |
| Adopted    | 2026-12-20, on the user's explicit instruction                                                          |
| Status     | Central product development roadmap. The current stage and its assessment are kept in [`docs/STATUS.md`](../STATUS.md). |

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

### Stage I — Foundation & Stabilization

**Objective:** Establish a reliable and maintainable foundation for further development.

**Scope:**

- Validate the existing architecture and module ownership.
- Stabilize the planning engine, classification, dependency detection and adaptive workflow system.
- Verify the Claude Code agent and Skill architecture.
- Resolve actionable Graphify findings and repository quality issues.
- Validate GitHub integration, CI, security and operating policies.
- Identify architectural limitations that could obstruct subsequent stages.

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
- Avoid expanding the roadmap into excessive sub-stages or unnecessary planning documents.

Where these rules are kept: the current stage, its assessment, the verification evidence for completion and the
dependencies between stages are recorded in [`docs/STATUS.md`](../STATUS.md), not in separate planning documents.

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

Detailed implementation plans should be created only when the corresponding stage is ready to begin.

The roadmap should evolve when actual implementation results demonstrate that a change is necessary. Any substantial
change to the product direction must be documented with its rationale.

## Final Product Vision

A client provides a concise description of their website requirements. NEXORA analyzes the project, selects the
appropriate architecture, prepares the implementation plan, autonomously develops the website, validates its quality,
corrects identified problems, prepares deployment and delivers the finished project with the necessary
documentation.

The system should require minimal human intervention while maintaining professional production quality.
