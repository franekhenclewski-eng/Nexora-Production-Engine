# NEXORA Principle — Minimal Project Intake and Adaptive Autonomous Workflows

| Field     | Value                                                                       |
| --------- | --------------------------------------------------------------------------- |
| Status    | **Permanent product principle**                                             |
| Principle ID | `NEXORA-PR-1`                                                            |
| Adopted   | 2026-12-19                                                                  |
| Relation  | Operates within the autonomy boundaries of [`NEXORA-OP-1`](../policy/OPERATING-POLICY.md). |

## 1. Goal

Starting a new website project requires only a **concise brief** from the user. NEXORA performs the analysis
and preparation, and the majority of the development lifecycle then proceeds autonomously.

Optimize for **minimal user involvement, maximum practical automation, project-specific adaptability and
consistently high production quality** — not automation for its own sake.

**Every industry, every format** (user decision, 2026-12-27). NEXORA is made for clients of any industry and for any
format of website: every website type, such as a landing page, a company site, a portfolio, a blog, a shop, a web
application or the modernization of an existing site, and the formats within them, such as an event, a public
institution, documentation, a directory, a community or a course platform, also with bookings, a member area or
several languages. It therefore works tactically: it reads from the brief what this industry and this format need
(content, structure, functions, tone), names the topics on which the trade may have rules or professional ethics of
its own, for the client to confirm, and chooses its means accordingly, instead of pressing each project into one
pattern. No industry or format is ruled out by a template, a component or a rule. What the system cannot do yet has to
be named in the plan or the report, never passed over in silence. Where a plan still says nothing, that is a defect to
record. Both are candidates for the next improvement (`NEXORA-OP-1` §2.1).

## 2. Minimal brief

Required (and nothing else):

| Field | Meaning |
| --- | --- |
| `project.name` | Working name of the project |
| `project.purpose` | Why the website exists |
| `goals.primaryOutcome` | The result the site must deliver (leads, sales, sign-ups, bookings…) |
| `audience.primary` | Who the site is for |
| `features[]` | Essential functionality, in free text (Polish or English) |

Optional context (business, brand, existing website, locales, budget tier, deadline, preferred stack, domain,
hosting, assets, character and main colour of the design) improves the plan but is never mandatory. Schema: [`src/brief/schema.ts`](../../src/brief/schema.ts).
Examples: [`examples/briefs/`](../../examples/briefs/).

## 3. What NEXORA does independently from the brief

| Responsibility | Implemented by |
| --- | --- |
| Normalize free-text features into canonical capabilities (EN + PL) | `src/analysis/features.ts`, with its rules in `src/analysis/features/` |
| Classify the project archetype | `src/analysis/classify.ts` |
| Identify missing but necessary requirements | `src/analysis/gaps.ts` |
| Make and **document** reasonable assumptions for non-critical details | `src/analysis/gaps.ts` → plan `assumptions` |
| Select technology stack and architecture | `src/stack/select.ts` |
| Identify infrastructure, account, access and external dependencies **early** | `src/dependencies/detect.ts` |
| Select and adapt the workflows, and name the agents, Skills and outputs of each one in the plan (the agents and Skills are started by hand today: [OVERVIEW §7](../architecture/OVERVIEW.md#7-execution-layer)) | `src/workflows/planner.ts` + `workflows/catalog/` |
| Establish implementation and validation plan | `src/plan/build.ts` |
| Attach the client documents needed at each stage | `src/integrations/documents.ts` (Microsoft 365 "Nexora documents") |
| Start productive work without repeated clarification | plan readiness: `ready-to-start` / `ready-with-assumptions` |

Only **blocking** gaps — those NEXORA must not assume because they involve money, legal commitments,
credentials or fundamental product direction (`NEXORA-OP-1 §4`), or because the brief's requirements certainly
contradict each other (a capability plainly required and plainly ruled out, an explicit project type against a plain
requirement, several required platforms for one stack layer, a preferred stack plainly naming another platform than
the required one) — are turned into questions for the user. Everything else proceeds on documented assumptions,
including wording that only may contradict ("No online shop for now" next to "Online shop"): the plan says which side
it follows, and the client can correct it.

## 4. Adaptive workflows — foundations, not templates

Every catalog workflow (`workflows/catalog/*.yaml`) is evaluated per project and receives one mode:

| Mode | Meaning |
| --- | --- |
| `reuse` | The shared workflow fits as is. |
| `configure` | Reused with project-specific configuration (rules in `adaptation.configure`). |
| `custom` | Substantially redesigned for this project (rules in `adaptation.redesign`). |

Where the catalog has no fitting workflow (e.g. a bespoke feature), NEXORA **generates** a custom workflow.
Ordinary content pages (pricing, about us, team, FAQ, careers, legal pages, contact details, ...) are not bespoke:
they are standard pages built by `core-development` and never get a generated workflow.
When a workflow proves insufficient, extend, combine or rebuild it in the catalog while preserving shared
capabilities — never fork parallel copies.

Lifecycle coverage: intake and requirements · audits and modernization · architecture and technology selection ·
design system · content and assets · component and page development · responsive implementation ·
SEO and accessibility · testing and visual validation · performance · deployment preparation ·
post-delivery maintenance.

## 5. Evolution rules

1. Add automation where a step is **repeatable across projects**; keep project-specific steps explicit.
2. Every new workflow needs: conditions (`appliesWhen`), adaptation rules, validation checks and tests.
3. A rule that produced a wrong plan gets a regression test with the brief that exposed it.
4. Review the catalog after each delivered project (maintenance workflow) and record learnings in an ADR when they change architecture.
5. At every stage, ask which industries and formats the present state would serve badly, and close the gap or place it in
   the roadmap (`NEXORA-OP-1` §2.1). An example brief or a test shows that the gap is closed.
