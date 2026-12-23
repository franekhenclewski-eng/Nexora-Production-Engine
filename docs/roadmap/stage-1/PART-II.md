# NEXORA — Stage I, Part II: Foundation Integration, End-to-End Verification & Stage II Readiness

| Field | Value |
| --- | --- |
| Document | `NEXORA-RM-1` Stage I Part II (Part document under the roadmap's §4 Parts rule) |
| Stage | [Stage I — Foundation & Stabilization](../MASTER-ROADMAP.md#stage-i--foundation--stabilization-complete) |
| Assigned | 2026-12-22, on the user's explicit instruction |
| Baseline | `main` at c2ac0c7 (PR #19, the close of Part I); the gate of [§1](#1-start-gate) was checked there |
| Status | Complete (2026-12-22): READY WITH DOCUMENTED LIMITATIONS ([§6.8](#68-verdict)) |
| Governed by | [`NEXORA-OP-1`](../../policy/OPERATING-POLICY.md); where this document and the policy conflict, the policy wins |

This document holds the detailed tasks of Part II, its evidence and its final qualification report. It starts from the
results of [Part I](PART-I.md) and does not repeat them.

## Objective

Establish with reproducible evidence whether the components stabilized in Part I work as one coherent and predictable
system on which Stage II can be built:

- **A. Integration:** audit the data flow and the interfaces between the components, and record a result for every
  important boundary.
- **B. Planning engine:** validate the way from brief to plan end to end, with representative scenarios, repeatability
  and golden plans.
- **C. Plan contract:** qualify the `ProjectPlan` contract for its consumer in Stage II.
- **D. Architecture:** review coherence and technical debt from the actual integration findings.
- **E. Controls:** compare the repository's controls, security and documentation with their actual behaviour.
- **F. Qualification:** give the final assessment of Stage I and one verdict on its readiness for Stage II.

**Out of scope:** scaffolding, templates, design system and page generation, production components, deployment and
client-delivery automation (Stages II to IV). Working code is not restructured for looks; only confirmed problems are
fixed, each with a regression test.

## Decisions

| Date | Decision | Source |
| --- | --- | --- |
| 2026-12-22 | What the start gate or the audit finds is fixed directly; it is not handed back as a list of gaps | The user's instruction |
| 2026-12-22 | Audit findings of this Part are numbered on from Part I (NX-AUD-081 and later) and classified as critical, high, medium or low, with a separate answer to whether they block Stage II | The assignment; the numbering is the agent's decision |
| 2026-12-22 | The scope is extended by credentials in a brief, the planning time of large briefs, a new look at `buildPlan`, the integrity of a plan and the isolation of projects (§2, 104 to 115); Stage II is not started | The user's instruction ("Part II update") |
| 2026-12-22 | Historical findings keep their recorded disposition as long as their evidence holds; they are not investigated again. Graphify's recurrences go through the ledger's procedure | The user's instruction (second "Part II update") |
| 2026-12-22 | A brief with a recognized credential is refused instead of redacted in the report, because the JSON plan embeds the brief | The user's instruction; the form is the agent's decision |

## Phases

| Phase | Content | State |
| --- | --- | --- |
| A | Preflight and start gate | Done: 8 of 8 conditions, and the preflight of the update (§1) |
| B | Audit of integration, planning, contract, architecture and controls | Done: 35 findings confirmed (§2 to §5) |
| C | Fixes with regression tests | Done: 33 of 35 findings; the other two are Stage II's (§2) |
| D | Final qualification and verdict | Done (§6) |

## Progress

| PR | Topic | State |
| --- | --- | --- |
| #21 | Controls: the auto-merge route, CI events and permissions, a wider secret search (087, 098, 099) | Merged on 2026-12-22 (f134453) |
| #22 | Findings of the audit in the engine, the plan contract and the documents (the other 30 fixed findings) | Merged on 2026-12-22 (0fbe13d) |

## Completion criteria

1. Part I's completion criteria still hold on the assessed state.
2. The principal components are verified at their integration boundaries.
3. Representative planning scenarios pass end to end.
4. The golden plans and their contract validation behave as documented.
5. The `ProjectPlan` contract is qualified for Stage II.
6. The production-readiness matrix covers every relevant component.
7. No critical or high integration blocker is open.
8. Every finding is resolved, deferred with a reason, or a user action.
9. The findings registry and the Graphify state agree with the assessed commit.
10. Tests, build, policy checks and CI pass.
11. The security and repository controls are verified against their actual behaviour.
12. All remaining limitations and the dependencies of Stage II are documented.
13. The four historical findings on credentials are evaluated again, every confirmed defect in handling credentials is
    corrected and tested, and the security boundary is documented.
14. The historical timeout of the classification test is evaluated again, its cause is corrected, and the planning time of
    large briefs is tested and documented.
15. `buildPlan` is assessed again, the integrity of a plan is established for its consumer, and the isolation of projects
    is an explicit prerequisite of Stage II.

## 1. Start gate

Checked independently on `main` at c2ac0c7 on 2026-12-22, by three reviewers against the code, the history and GitHub;
a second reviewer tried to refute every gap they reported.

| # | Condition | Result |
| --- | --- | --- |
| 1 | Every task of Part I is completed, deferred with a reason, or a known limitation | Met: of 80 findings 55 are applied, 24 are deferred or known limitations with a reason, and 005 is a user action |
| 2 | Every pull request of Part I is reviewed and its disposition documented | Met: #3 to #10 and #12 to #19 are merged; #11 (Dependabot, TypeScript 7.1.2) was closed unmerged by Dependabot |
| 3 | The changes are on `main` | Met: every merge commit and head is an ancestor of c2ac0c7; twelve fixes were sampled in the code |
| 4 | The plan contract and the golden plans are available and versioned | Met |
| 5 | The findings registry has persistent identities, lifecycle states and recurrence handling | Met; recurrence handling is proven by tests, no real case has occurred yet |
| 6 | The findings ledger has no unclassified open finding | Met: 102 entries, 0 open |
| 7 | The readiness matrix exists and reflects the repository | Met; one rating was too good: the CLI failed on a closed pipe, which this Part fixes |
| 8 | The verification commands and CI pass | Met: every check on c2ac0c7 succeeded |

**Graphify at the gate:** its review of PR #19 is of the head 0500a2a, whose files are those of c2ac0c7. It passed without
a finding, but is marked as incomplete coverage: it read the one changed file it could review. Its index was at b886b66,
the head of `main` after PR #20, when checked on 2026-12-22. No conclusion of this Part rests on the index.

**Preflight of the update:** the work goes on from the branch `claude/blissful-goldberg-keaxoi` at 4a7cd3d, which
contains `main` at f134453 (#21 merged). Its pull request #22 is the only open one; there its Verify check had failed on
one test, the timeout of 113, and Graphify had rated it 2/5 with four findings, those of 104. Reading and writing on
GitHub worked as before.

## 2. Findings register

Five audits (pipeline, surroundings, planning, contract, controls) reported 30 findings on c2ac0c7. Four other reviewers
tried to refute them, one reviewer per finding: 27 were confirmed and 3 refuted or already recorded. Merged where two
audits found the same defect, that is 22 findings; the start gate added 103. 104 to 114 come from the update of 2026-12-22, whose
audits examined the earlier findings again: 104 holds Graphify's four findings on passwords, all confirmed, and 113 the test
that ran out of time in CI. None is critical. "Blocks" says whether the
finding, left as it was, would have blocked Stage II. The evidence of a fixed finding is the test named in its row, which
holds the inputs that showed the problem.

Before the push of the fixes, three reviewers swept the changed engine files line by line with about 900
invented inputs, and other reviewers ran each finding again and tried to refute it: 24 were reproduced, one of them
only in half (1 high, 13 medium, 10 low). Most are wordings that the new rules around 082, 083, 088, 089, 091, 092 and
093 misread or missed. Some the fixes had brought in themselves: compared with `main` a shop named with a language
("Web store in English") and a price list in two languages were lost, a refused language was planned, and planning 200
features that name a service took seconds instead of milliseconds. All 24 are fixed here; they were defects of
corrections not yet merged, so they belong to the findings named above and have no number of their own. A defect found
beside them, which `main` has too, is 115. A last reviewer then compared about 550 wordings before and after these fixes and named eleven
points: a wish after a refusal ("We don't run a shop, customers order and pay online") that was no longer asked about, a
refused migration read as ordered, two slow readings of long lists, and smaller ones; they are fixed too, except where
§5.2 names a limit. The tests are in tests/unplanned-requirements.test.ts, tests/regressions-classification.test.ts,
tests/stack-dependencies.test.ts and tests/stack-overrides.test.ts.

| ID | Component | Problem | Severity | Blocks | State and resolution | Test |
| --- | --- | --- | --- | --- | --- | --- |
| 081 | Workflow catalog | User accounts, search, galleries and file downloads were reported as built by catalog workflows, but no step or note of any workflow mentioned them | high | yes | Fixed: configure rules in `core-development.yaml`; analytics stays with `deployment-preparation` | tests/workflows.test.ts: every capability is named by a workflow |
| 082 | Gap analysis | A shop, payments, login or booking named only in the purpose or goal was lost without a question | high | yes | Fixed: a gap quotes the text and asks; nothing is added on a guess | tests/unplanned-requirements.test.ts |
| 083 | Feature analysis | A feature that names a capability and also a page or bespoke work ("Booking with a 3D room configurator") lost the second part | high | yes | Fixed for commonly listed pages (about us, pricing, FAQ and the like) and plainly named functions (calculator, configurator, quiz, 3D view and the like): a gap names the part that is not planned. Other bespoke wording next to a capability gives no gap (§5.2) | tests/unplanned-requirements.test.ts |
| 084 | Gap analysis | The deadline assumption promised a timeline per phase that no plan contains | medium | no | Fixed: the text says what the plan does | tests/unplanned-requirements.test.ts, golden plans |
| 085 | Plan contract | The plan has no list of pages (`features[].standardPage` in `src/types.ts` is all it says), while exit criterion 2 of Stage II measures "every page its plan lists" | medium | no | Deferred to Stage II, before its page generation: the sitemap is made by the architecture workflow, whose output needs a checked form (§5.2) | With that change |
| 086 | Intake procedure | The Skill, the agent and two documents handed over only `PLAN.md`, not the JSON plan that is the documented interface | medium | no | Fixed: `plan.json` is written and handed over beside it | tests/agent-instructions.test.ts |
| 087 | Guard hook, deny rules | Neither covered the REST route for auto-merge that the session's proxy names. Auto-merge set through it would merge without the gate (inferred from the proxy's message and the repository's settings; the route was not called) | medium | no | Fixed in #21 (permission core); the hook now also applies every REST rule to the repository's numeric form, and denies writes whose variable can hold the merge route (GF-0104) | tests/guard-rails.test.ts |
| 088 | Classification | An explicit type "modernization" without a URL promised an audit and planned none | medium | no | Fixed: it counts as an existing site, so the audit, its dependencies and the question for the address follow. A purpose that names the work and the site ("Przebudowa strony hotelu", "Hotel website redesign"), also with a time ("next year"), counts too | tests/regressions-plans.test.ts |
| 089 | Locale | Plain statements of the site language ("Strona tylko w języku angielskim", "Wersja ukraińska") became custom features and the language stayed wrong | medium | no | Fixed. A language version that a feature names in a usual form ("German version") beside two or more given locales gives a question instead of being left out | tests/regressions-classification.test.ts |
| 090 | Constraints | A `constraints.mustUse` entry the engine has no rule for disappeared from the plan | medium | no | Fixed: a gap lists each entry the plan does not settle on, also one it only offers among several options (Netlify, Resend) | tests/unplanned-requirements.test.ts |
| 091 | Brief notes | Requirements and refusals written in `notes` were ignored, and nothing said so | medium | no | Fixed: a gap names the line whose sentence asks for a capability or a language of the site the plan lacks, or plainly refuses a capability it has or, in the bare form "No German version", a language; the report says that there are notes, and the report, the schema and the Skill say what they are read for | tests/unplanned-requirements.test.ts |
| 092 | Dependency detection | Services the brief names (Mailchimp, Intercom, HubSpot) were missing or replaced by other suggestions | medium | no | Fixed: they are quoted, a system that a feature connects gets its own access entry, and one list of known services (`src/analysis/known-services.ts`) also serves the payment and booking questions | tests/stack-dependencies.test.ts |
| 093 | Stack selection | "Next.js or Astro" was planned as one framework of that name, against row 001 of Part I | medium | no | Fixed: one is planned and the choice is stated | tests/stack-overrides.test.ts |
| 094 | Planner | Custom features that need the shop or the payments were planned before them, without a dependency | medium | no | Fixed: they depend on the planned shop and payment workflows (ADR-0002) | tests/workflows.test.ts |
| 095 | Workflow catalog | `seo-accessibility` changes code but named only an agent that cannot write files | low | no | Fixed: it names the implementer first | tests/workflows.test.ts |
| 096 | Plan contract | The provider of an integration and the commerce platform are only in prose, which 030 did not mention (Przelewy24 only in the reason of `payment-provider-account` in the plan of `eshop-handmade`) | low | no | Deferred to Stage II as part of 030 (§5.2) | With 030 |
| 097 | STATUS, Part I | Dependabot alerts were recorded as unreadable; the API now answers (read on 2026-12-22, no alert) | low | no | Fixed in STATUS; Part I stays as the dated record | None: external state |
| 098 | `check:policy` | It accepted a `ci.yml` without its permissions block or its `pull_request` trigger | low | no | Fixed in #21 | tests/merge-pr-wrapper.test.ts |
| 099 | `check:policy` | The secret search missed the usual variable names, service keys and credentials in URLs | low | no | Fixed in #21 | tests/regressions.test.ts |
| 100 | Feature analysis | "Home" and "Start page" became custom features with a workflow of their own | low | no | Fixed | tests/regressions-classification.test.ts |
| 101 | Plan contract | A plan whose parts contradict each other passes the schema, and no requirement of Stage II covered that | low | no | Fixed: `readPlan` is the documented way to read a plan to show it; it checks the brief's digest and the agreement listed in [OVERVIEW](../../architecture/OVERVIEW.md) §2, "Plan contract". What it does not notice is there too, and `verifyPlan` covers it (107) | tests/plan-schema.test.ts |
| 102 | Golden plans | They did not notice changes of several rules: no portfolio, no chosen framework, no refused feature, no inferred shop | low | no | Fixed: two more examples, and table tests of the confidence and language tables | tests/golden-plans.test.ts, tests/analysis.test.ts |
| 103 | CLI | A reader that closes the pipe early gave a stack trace and a wrong exit code | low | no | Fixed | tests/cli.test.ts |
| 104 | Brief schema, report | A password or a key in a brief was planned: the report replaced plain forms only, and the JSON plan kept all of them (GF-0113, GF-0120 to GF-0123) | high | yes | Fixed: such a brief is refused before anything is planned or written; the redaction in the report is gone | tests/brief-credentials.test.ts |
| 105 | Brief loading and errors | Messages repeated the brief: the line of a syntax error, a refused locale, domain or field name, and warnings that the YAML library printed itself | medium | no | Fixed: messages name the place, not the text | tests/brief-credentials.test.ts |
| 106 | Brief loading | A credential in a YAML comment was seen by no check, and the file is kept and copied like the plan | medium | no | Fixed: comments are checked | tests/plan-verify.test.ts |
| 107 | Plan contract | `readPlan` accepted an edit that keeps the parts in agreement: a blocked plan without its blocking gap became ready, and dependencies that need the user became free | high | yes | Fixed: `verifyPlan` plans the embedded brief again and compares; it is the way to read a plan before building from it | tests/plan-verify.test.ts |
| 108 | CLI | `--out` replaced a file of another project with the same slug without a word, left half a plan when a write failed, and made it readable by every user of the machine | medium | no | Fixed: only a plan of the same project is replaced, in one step, readable by its owner; a project that states its slug can be renamed. Of two runs that make the same new file at the same moment none replaces the plan of another project, also on a file system without hard links, and a path that cannot be read is named (GF-0124 to GF-0128) | tests/plan-verify.test.ts, tests/plan-file-race.test.ts |
| 109 | `buildPlan` | An injected workflow catalog was not checked: a mistyped dependency or condition gave a wrong plan | low | no | Fixed: it is checked like the bundled one. A filter that could never remove anything is gone | tests/plan-verify.test.ts |
| 110 | Plan contract | A problem that `readPlan` reports could quote a feature, and a deeply nested field made it throw | low | no | Fixed | tests/plan-schema.test.ts, tests/plan-verify.test.ts |
| 111 | Client data rules | Nothing said how long the local copy of a client's files is kept, or that the architect's queries to outside services must not name the client | low | no | Fixed in [MICROSOFT-365](../../integrations/MICROSOFT-365.md) §6 and the agent | tests/m365-client-data.test.ts |
| 112 | Architecture | The isolation of projects was a remark in the register, without requirements | medium | no | Fixed as a prerequisite: requirements in [OVERVIEW](../../architecture/OVERVIEW.md#project-isolation), part of the completion condition of Stage II Part I. Enforcing them is Stage II, as there is no generated project before it | tests/roadmap.test.ts: the completion condition of Stage II Part I names the requirements, and the link to them resolves |
| 113 | Feature analysis | The planning time grew with the square of a feature's length, and with every repeated refusal: a test ran out of time in CI, and the largest brief the schema accepts, full of refusals, took minutes | medium | no | Fixed: it grows with the length, and that brief takes seconds ([OVERVIEW](../../architecture/OVERVIEW.md#planning-time)). No plan changed | tests/planning-time.test.ts |
| 114 | Classification, dependencies | "Order history export to our ERP" counted as the order history page of the shop, so the export and the access to the ERP were planned nowhere (found by a new scenario) | low | no | Fixed: it is a custom feature, and the system gets its access entry | tests/regressions-classification.test.ts |
| 115 | Feature analysis | Of a list refused in one feature ("No blog, newsletter or live chat") only the first thing was refused; the later ones were planned | medium | no | Fixed: the refusal reaches every thing of such a list; the forms it does not reach are in §5.2 (rest of 091) | tests/regressions-classification.test.ts |

**Refuted or already recorded:** static hosting for a preferred Wix or Shopify on a site without a shop (rows 001 and 003
of Part I), plain HTML planned with TypeScript (row 001) and the PR steward named by two client workflows
(OVERVIEW §7).

**Findings of Part I** keep their identity and state in [PART-I](PART-I.md) §2 and §3. Three
changed here: the remainder on the closed pipe is fixed (103), the missing portfolio example is fixed (102), and 030 now
covers 096. The ledger of Graphify findings is separate: [graphify-ledger.json](../../quality/graphify-ledger.json).

## 3. Cross-system integration report

### 3.1 Component interactions

Every boundary was checked by running it on 22 probe briefs and the examples, or against the code where a run is not
possible. "Limited" means it works with a limitation that §5.2 or Part I records.

| Source | Receiving component | Contract or interface | Result | Findings |
| --- | --- | --- | --- | --- |
| Brief file | `loadBriefFile`, `validateBrief` | YAML or JSON, `ProjectBriefSchema` | Verified | — |
| Brief text | Credential check | `findCredential` in `validateBrief`, `parseBrief` and `readPlan` | Limited: recognizable forms | 104, 105, 106 fixed |
| Validated brief | `buildPlan` | `plan.brief`, `briefDigest` | Verified | — |
| Features | Capabilities and flags | `NormalizedFeature` | Limited: keyword rules | 083, 100 fixed |
| Purpose, goal, notes | Gap analysis | Text of the brief | Verified after the fix | 082, 091 fixed |
| Brief and features | Classification, locale, profile | `Classification`, `ProjectProfile` | Limited: keyword rules; 045 | 088, 089 fixed |
| Profile and constraints | Stack selection | `StackRecommendation` | Limited: values are text (030) | 090, 093 fixed |
| Profile, stack, features | Dependency detection | `ExternalDependency`, `neededBy` | Verified after the fix | 092 fixed |
| Workflow catalog | Planner | `WorkflowDefinition`, conditions, lifecycle order | Verified after the fix | 081, 094, 109 fixed |
| Workflow catalog | Agents and Skills | Names in `.claude/` | Limited: the PR agent and Skill cover this repository only (008) | 095 fixed |
| Planned workflows | Client documents | Registry ids and stages | Verified; all ten templates are missing (037) | — |
| Gaps | Readiness and questions | `readiness`, `blockingQuestions` | Verified; exit code 2 | 084 fixed |
| Plan | JSON, `ProjectPlanSchema`, `readPlan`, `verifyPlan` | `schemaVersion` 1 | Verified: equal after parsing and after planning again | 101, 107, 110 fixed |
| Plan | Markdown report | `renderPlanMarkdown` | Verified; brief text is escaped | 091 fixed |
| Plan | CLI | Exit codes 0, 1 and 2, stdout, stderr, `--out` | Verified | 103, 108 fixed |
| Intake Skill and agent | Plan | `PLAN.md`, `plan.json`, `out/projects/<slug>/` | Verified by reading; no run on a client project | 086 fixed |
| Graphify | Findings ledger | `graphify:triage` | Verified on the comments of a real PR | — |
| Ledger | Evidence check, transitions, lookup | `check:ledger` | Verified; recurrences on test data only | — |
| Ledger, CI, Graphify | Merge gate | `npm run merge-pr` | Verified by the real merges of this repository | 087 fixed |
| Repository scripts | CI | `npm run verify`, `ci.yml`, ruleset | Verified | 098, 099 fixed |

### 3.2 Controls (objective E)

| Control | Actual state, 2026-12-22 | Findings |
| --- | --- | --- |
| Ruleset `Protect-main` | Active: pull request, the Verify check of the CI app, strict up-to-date, no force-push, no deletion; the admin bypass is limited to pull requests | — |
| Merges | Each merged PR had a successful Verify run on its head before the merge. The review conditions are enforced by the gate, not by GitHub, whose auto-merge setting is on | 087 fixed |
| CI | Verify, the audit of all dependencies and CodeQL succeed on `main`; `contents: read`, no persisted credentials | 098 fixed |
| Secrets | GitHub's secret scanning and push protection are off (user action); `check:policy` searches tracked files | 099 fixed |
| Dependencies | `npm audit` finds nothing; Dependabot updates run; its alerts answer with none; security updates are off | 097 fixed |
| Guard hook and deny rules | 20 of 20 documented forms denied and 7 of 7 honest commands allowed, tested as text in a throwaway repository | 087 fixed |
| Findings ledger | Evidence and transitions hold | — |
| Not readable by the agent | CodeQL alerts, Actions settings, Actions secrets | User action |

No control is documented as active that is off. Two did less than their documents say: the guard rails did not cover one
possible way to merge without the gate (087), and the secret search was narrower than Part I §6.5 implies (099).

### 3.3 Architecture (objective D)

No engine module imports the repository tooling (`src/quality/`, `src/github/`), and there
is no import cycle at run time. The loop of four folders and one type-only cycle are those of Part I (031). One rule was
kept in two forms and gave a wrong plan: "the project has an existing site" (088). Errors reach the user as one message with
their cause, and the engine reads no environment variable. The size of `features.ts` and of the gate (078, 079) makes
changes slow, not wrong; both stay in Stage II.

## 4. End-to-end planning validation

Thirty fictional briefs, 14 in Polish and 16 in English, were planned through the CLI; what each should give was written
down before the first run. Then 15 passed, 6 passed with a recorded limitation and 9 failed. The update of 2026-12-22 added
three (31 to 33), which makes 16 in Polish and 17 in English. All 33 are now a
regression test ([planning-scenarios.yaml](../../../tests/fixtures/planning-scenarios.yaml), run by
`tests/planning-scenarios.test.ts`), which also reads each plan with `readPlan` and `verifyPlan` and plans each brief twice.

| Scenario | Briefs | Expected | First run | Now | Findings |
| --- | --- | --- | --- | --- | --- |
| Simple website | 01, 02 | Landing page or marketing site with its contact form and map | Passed | Passed | — |
| Several pages | 03, 04 | Each page a standard page, no custom workflow | Passed | Passed | — |
| Complex site or portal | 05, 06, 28, 30 | Every capability, account and language | 30 failed (language) | Passed | 089 |
| Incomplete brief | 07, 08 | 07 planned with its gaps; 08 refused with the faults named | Passed | Passed | — |
| Ambiguous requirements | 09, 10 | The open choice is asked or stated | 09 failed ("React or Vue") | Passed; tentative wording is not modelled (§5.2) | 093 |
| Contradictory requirements | 11, 12 | 12 blocked, 11 asked | Passed | Passed | — |
| Missing technical requirements | 13, 14 | Blocked on the payment provider | Passed | Passed | — |
| Conflicting technology | 15 | Blocked on the two shop platforms | Passed | Passed; hosting against framework is Stage II | — |
| Unusual constraints | 16, 17 | Every constraint is planned or asked about | 17 failed ("No cookies" lost) | Passed | 090 |
| External integrations | 18, 19 | Each named service is a dependency; systems of the shop come after it | Both failed | Passed | 092, 094 |
| Dependent capabilities | 20, 21 | Accounts and payments follow from the wording, and custom features come after the payments | 21 failed (order) | Passed; in 20 the order of booking and payments is not derived (§5.2) | 094 |
| Modernization | 22, 23 | Audit, access and export of the old site | Passed; 23 with a limitation (order) | Passed | 094 |
| Several languages, past deadline | 24 | Four locales in order, the deadline reported | Passed | Passed | — |
| Requirement outside the features | 25, 26 | A shop in the goal, a refusal and a further language in the notes: asked | Both failed | Passed | 082, 091 |
| Language of the site | 27 | An English site from a Polish brief | Failed | Passed | 089 |
| Refused features | 29 | Three refusals excluded | Passed | Passed | — |
| Repeated requirements | 31 | Each planned once | Passed | Passed | — |
| A password in the notes | 32 | Refused before planning, without its text in the output | Passed | Passed | 104 |
| Large project, Polish and English | 33 | Every function, integration and refusal; blocked on the payment provider | Failed (the export of orders was lost) | Passed | 114 |

The six with a limitation in the first run were 10 (a shop wished for later becomes a custom feature), 15 (hosting is not
checked against the framework), 16 (the framework is the client's text, 030), 20 (the order of booking and payments), 23
(the order of the migration, fixed with 094) and 28 ("Editors publish content themselves" becomes a custom workflow
although the CMS covers it). All but 23 still apply. The regression test also holds the expectations added with the
fixes, such as the order in 23.

**Repeatability.** The same brief gives the same bytes, in JSON and in Markdown. Besides the brief, only the planning
date, the engine version, the catalog and the document registry change a plan; the file name, the working directory, the
time zone and the environment do not. Not verified: a Turkish system locale and other Node versions.

**Golden plans.** All were reproduced byte for byte from their own embedded briefs before the fixes. They were regenerated
once for this Part, and every difference follows from a finding above. A blocked plan is printed, marked and ends with
exit code 2; `readPlan` refuses one whose readiness was edited.

## 5. Plan contract and Stage II dependencies

### 5.1 Qualification of the plan contract

| Test | Result |
| --- | --- |
| 1. Valid plans | Every golden plan and 200 generated ones, made with the bundled catalog, are accepted unchanged; every reference resolves |
| 2. Invalid plans | Wrong types and values are refused with the path of the field |
| 3. Incomplete plans | A missing field is refused by path; unknown fields are dropped, as documented |
| 4. Blocked plans | The engine's are right; a contradictory one passed the schema and is now refused by `readPlan` (101) |
| 5. Several pages and capabilities | Several capabilities per feature work; pages have no list of their own (085) |
| 6. External integrations | Stable ids and references; the provider is named in text (096) |
| 7. Different stacks | Astro, Next.js, SvelteKit, WordPress and Django plans pass; the values are text (030) |
| 8. Workflow dependencies | Topologically ordered and complete; a reference to a workflow that is not planned, a wrong order and a custom feature without its workflow are now refused (101) |
| 9. Versions | Another `schemaVersion` is refused, added fields are accepted, a plan without a required field is refused by path |
| 10. Edited plans | Of 5,295 systematic edits of three golden plans `readPlan` accepted 3,450; `verifyPlan` refused every one of the 1,900 accepted edits it was tried on, except a planning date that changes nothing else in the plan (107) |

What a website production engine needs, and where it is:

| Need | In the plan | Enough for Stage II |
| --- | --- | --- |
| Create the project structure | `project.slug`, `stack.framework` | Yes, with the framework id of 030 |
| Select the stack | `stack` | Yes, with the ids of 030; versions are the architect's (OVERVIEW §7) |
| Know the pages | Features marked `standardPage` | Not yet: 085, before page generation |
| Know components and capabilities | `profile.capabilities`, `features`, workflow notes | Yes, since 081 and 083, with the limit on mixed features in §5.2 |
| Order the work | `workflows[].dependsOn`, `dependencies[].neededBy` | Yes |
| Know the integrations | `dependencies` | Yes, with the provider id of 096 |
| Know the constraints | `brief.constraints`, `gaps`, `stack.constraintNotes` | Yes, since 090; hosting against framework is with 030 |
| Know what to verify | `validation` of each workflow, `validationPlan` | As text: enough for the minimal harness; typed checks are 029 (Stage III) |

**Verdict: READY WITH DOCUMENTED LIMITATIONS.** The contract is versioned, its structure and the agreement listed in
OVERVIEW are checked at run time, and it is reproducible from its own brief. The limitations (030 with 096, 085, 029) are additions that keep `schemaVersion` 1,
and each has its place before the work that needs it.

### 5.2 Stage II dependency register

The reasons for the items of Part I, and its remaining known limitations, are in [PART-I](PART-I.md) §3.

**Effect of the limits on wording:** a wish the rules misread gives a wrong or missing entry in the plan, not a failure.
The report lists every feature with what was made of it, so it shows there, and the intake Skill gives the user the
project type and the key assumptions. A brief that states `project.type`, or two or more `project.locales`, leaves those
two nothing to misread; to a single locale the languages the features name are added, and the plan says so. A further
language that a feature names beside two or more given locales is not planned. The plan asks about it when the feature names
it in a usual form ("German version", "Site in German", a list of languages), also where that is the version of a document
("Downloadable brochure, German version"). In another form ("Website with German translation", "Blog in German") it shows
only in the feature list.

| Kind | Dependency | Needed before |
| --- | --- | --- |
| Technical blocker | None is open | — |
| Architectural constraint | A program that builds from a plan reads it with `verifyPlan`, directly before it writes, and builds nothing from a `blocked` one | Any generator |
| Architectural constraint | Ids for the framework, CMS, hosting and commerce platform, a provider id on a dependency (null when the client has not chosen), and a gap when the hosting cannot run the framework (030, 096) | Scaffolding |
| Architectural constraint | A list of pages (id, title, source feature, locales), as an added plan field or as a schema-checked output of `architecture-and-stack`; one feature can name several pages (085) | Page generation; exit criterion 2 is measured against it |
| Prerequisite of Stage II Part I | [Project isolation](../../architecture/OVERVIEW.md#project-isolation): own repository, guard rails, configuration, `.env` and temporary files for each project, a refused duplicate slug, and no client data in this repository, a saved brief file included (008, 039, 112) | The completion of Stage II Part I; the first generated project |
| Architectural constraint | Shared constants in a leaf module and the feature rules split; until then a new rule is slow to add and to check, but no result is wrong (031, 078) | New planning rules |
| Architectural constraint | A newer supported Node version, tested in CI (007); after 2027-04-30 Node 22 gets no security fixes | 2027-04-30; planned for the start of Stage II, after its assessment, which can run on Node 22 |
| Known limitation | The rules match keywords. Time wording ("Online shop later" plans the shop now; a wish that the notes put off, "Later we also want a shop", is neither planned nor asked about) belongs to the split of 078 | New planning rules, Stage II |
| Known limitation | Tentative wording ("maybe") is not read | New planning rules, Stage II (with the split of 078) |
| Known limitation | An AI assistant, a dashboard, a loyalty programme, a job board, a legal text, opening hours, contact details, delivery and returns, or other bespoke wording ("a weather widget") named in the same feature as a capability are not planned, and mostly not asked about either; as a feature of its own each is planned (rest of 083) | New planning rules, Stage II |
| Known limitation | Whether a booking comes before or after its payment is not derived from the text; both workflows are planned (brief 20) | The architecture workflow of the project, which confirms the plan |
| Known limitation | Polish without diacritics can be taken for English, and the site is then planned in the wrong language; `project.locales` states it (045) | Content production, Stage II |
| Known limitation | `verifyPlan` cannot tell an edited plan from one made before a rule, the catalog or the document registry changed, as `engineVersion` does not change with them; both are refused and planned again. It does not show who edited a brief | Accepted: the brief is the source, and an ordinary one is planned in milliseconds |
| Known limitation | A credential is recognized by its form or by the word before it. One that nothing introduces is accepted, and so is a plain word after "login", "API key" or an unusual label ("hasło księgowości") ([OVERVIEW](../../architecture/OVERVIEW.md#credentials-and-private-data)); then the JSON plan and, outside the notes, the report hold it; an ordinary text can be refused by mistake and has to be worded differently (rest of 104) | Whoever writes the brief; the files are client data either way. Stage II Part I adds the project's own `.env`, Stage IV the production secrets |
| Known limitation | Notes that ask for a bespoke function (a price calculator) or name a service (HubSpot) give no question; the report says that there are notes, not what they say. A refusal limited to a place or a use ("not needed on the home page") is not reported as a contradiction. In a feature, what follows a refusal after a comma counts as wanted unless the list goes on: with "or", with "and" after a refusal in a sentence ("We don't need a shop, a blog and gallery"), or in Polish with a last thing in the genitive. "No shop, blog and gallery" plans the last two, and so does a list whose first thing is no function of the site ("No cookies, analytics or tracking" plans analytics) (rest of 091) | New planning rules, Stage II (with the split of 078) |
| Known limitation | A list of language names without a heading ("Norwegian and English") stays a custom feature, as it can name what a school or translator offers; a person or city after "integrated with" or "connected to" can be taken for a system, a product whose name begins with a word of the site ("Order Desk", "Email Octopus") is not, and a page that names a system without saying it is connected ("Katalog produktów z Subiekta") asks for no access. The origin of goods named without a shop ("Menu z włoską kuchnią, wersja angielska") is read as a language of the site (rest of 089, 092) | New planning rules, Stage II (with the split of 078) |
| Known limitation | Less usual wording of a rebuild ("Zmiana wyglądu strony") is not read, and one that is postponed counts as wanted now; `business.existingWebsite` or the type states it (rest of 088) | New planning rules, Stage II (with the split of 078) |
| Known limitation | A feature that states what the CMS already gives ("Editors publish content themselves", brief 28) is planned a second time as a custom workflow, with a question about its scope | New planning rules, Stage II (with the split of 078) |
| Known limitation | That the same brief gives the same plan was checked on Node 22, not on other versions or under a Turkish system locale; a difference there would not be known | With the CI matrix of 007, Stage II |
| Known limitation | Recurrences, reopened findings and duplicates have met test data only; their metrics have no data | Stage III |
| Known limitation | TypeScript 7 waits for typescript-eslint; the project stays on version 6 until then (080) | The first typescript-eslint release that accepts it; tests/dependabot.test.ts then fails |
| Deferred improvement | CLI configuration, another catalog, package exports (033, 040): a program can pass them, the CLI cannot. The gate split (079): changes to the gate take longer | When needed in Stage II |
| Deferred improvement | Authorization markers, typed validation, the order of QA and performance, agent tools (028, 029, 032, 038, 013); proof that a test fails before the fix, replies to Graphify, importers for CodeQL, Dependabot and npm audit, a required `rootCauseCategory` (054, 055); coverage and type-checked scripts (057, 058); the first run of the agents on a client project. Until then people and agents read these parts of a plan as text, and Graphify gets its answers by hand | Stage III |
| Deferred improvement | Actions pinned by commit; until then a moved tag could change what CI runs (012) | Stage V |
| User action | The ten Word templates (037), and with them the template locator (036); until then no client document can be prepared from a template | Stage IV |
| User action | Secret scanning and push protection (005); until then GitHub does not stop a pushed secret, and `check:policy` finds only known forms, after the push | At the latest before Stage IV; does not block Stage II |
| User action | The CodeQL alerts and the Actions settings, which the agent cannot read: an open alert would not be known here. The destructive local git forms left allowed (006), which can delete uncommitted local work | The user, at any time; does not block Stage II |
| Optional optimization | GitHub's e-mail privacy settings (020); turning off "Allow auto-merge", which closes 087 on GitHub's side too | The user's choice; blocks nothing |

## 6. Final engineering report

Written on 2026-12-22 on `main` at 0fbe13d, the merge of the last package, and confirmed on the closing change, which alters
only documents and the test that checks them (tests/roadmap.test.ts). Sections 1 to 5 stay as the record of the work; this
section says what came out of it. Four of the seven deliverables stand in their own sections: the integration report (§3), the planning validation (§4), the contract
qualification (§5.1) and the dependency register (§5.2). The readiness matrix is §6.2 and the findings register §2.

### 6.1 Result against the completion criteria

| # | Criterion (short) | Evidence | Met |
| --- | --- | --- | --- |
| 1 | Part I's criteria still hold | §1: 8 of 8 conditions on c2ac0c7. Checked again on 0fbe13d: the checks and the ledger (§6.5, §6.6), and every finding of Part I still classified (tests/roadmap.test.ts) | Yes |
| 2 | Components verified at their boundaries | §3.1: 20 boundaries, none failing; 5 are limited, each with its limit recorded | Yes |
| 3 | Planning scenarios pass end to end | §4: 33 of 33 as a regression test, five of them with a recorded limitation | Yes |
| 4 | Golden plans and contract validation behave as documented | §4, §5.1; tests/golden-plans.test.ts, tests/plan-schema.test.ts | Yes |
| 5 | Plan contract qualified for Stage II | §5.1: ready with documented limitations | Yes |
| 6 | Readiness matrix covers every relevant component | §6.2 | Yes |
| 7 | No critical or high integration blocker open | §2: no critical finding; the five high ones (081, 082, 083, 104, 107) are fixed with tests | Yes |
| 8 | Every finding resolved, deferred or a user action | §2: 33 of 35 fixed; 085 and 096 deferred to Stage II with a reason; Part I's 80 keep their state | Yes |
| 9 | Findings registry and Graphify agree with the commit | §6.6: 128 entries, 0 open; #21 and #22, the pull requests of this Part, each have a settled review | Yes |
| 10 | Tests, build, policy checks and CI pass | §6.5 | Yes |
| 11 | Controls verified against their behaviour | §3.2 | Yes, except the settings the agent cannot read (§6.7) |
| 12 | Limitations and Stage II dependencies documented | §5.2: each with its effect and its owner | Yes |
| 13 | Credentials: historical findings, defects, boundary | §6.4: the four are reproduced, fixed and tested; [OVERVIEW](../../architecture/OVERVIEW.md#credentials-and-private-data) | Yes |
| 14 | Planning time of large briefs | §6.4 and [OVERVIEW](../../architecture/OVERVIEW.md#planning-time); tests/planning-time.test.ts | Yes |
| 15 | `buildPlan`, plan integrity, project isolation | §6.4; [OVERVIEW](../../architecture/OVERVIEW.md#assessment-of-buildplan) | Yes; enforcing the isolation is part of Stage II Part I |

### 6.2 Production-readiness matrix

It joins the 71 components of [PART-I §6.3](PART-I.md#63-component-readiness-now) where they work as one, and keeps its
terms (RWDL: ready with documented limitations). "Integration" is the result of §3.1 where a boundary stands there,
otherwise of §3.2 and §3.3. "Open" lists the findings that remain, and "Follow-up" the stage that takes them up.

| Component | Implementation | Integration | Test evidence | Known limitations | Open | Ready for Stage II | Follow-up |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Brief schema, validation and loading | RWDL | Verified; the credential check is limited to recognizable forms | tests/brief-input.test.ts, tests/brief-credentials.test.ts | A credential that nothing introduces is not recognized | — | Yes | — |
| Feature analysis | RWDL | Limited: keyword rules | tests/regressions-classification.test.ts, tests/analysis.test.ts | Tentative and time wording; bespoke wording beside a capability | 078 | Yes; new rules after the split | Split the file (Stage II) |
| Classification and locale | RWDL | Limited: keyword rules | tests/regressions-plans.test.ts, tests/regressions-classification.test.ts | Polish without diacritics; unusual wording of a rebuild | 045, 078 | Yes | Better detection, with the split (Stage II) |
| Project profile | PRODUCTION-READY | Limited: keyword rules in its input | tests/analysis.test.ts | — | — | Yes | — |
| Gaps, assumptions and conflicts | RWDL | Verified | tests/unplanned-requirements.test.ts, tests/requirement-conflicts.test.ts | Bespoke functions in the notes give no question | 078 | Yes | With the split |
| Stack selection | RWDL | Limited: values are text | tests/stack-overrides.test.ts | Hosting is not checked against the framework | 030 | Yes, once 030 is done | Ids before scaffolding (Stage II) |
| Dependency detection and known services | RWDL | Verified | tests/stack-dependencies.test.ts | The provider is named in text | 039, 078, 096 | Yes, once 096 is done | Provider id, with 030 (Stage II) |
| Workflow catalog and loader | RWDL | Verified | tests/workflows.test.ts | Validation is prose; no authorization marker | 028, 029, 032, 033 | Yes | Stage III; another catalog in Stage II |
| Planner and lifecycle order | RWDL | Verified | tests/workflows.test.ts | Custom features share generic steps; the order of booking and payment is not derived; quality assurance runs before the performance work | 032 | Yes | Stage III |
| Plan building and contract: `buildPlan`, readiness, schema, identity, `readPlan`, `verifyPlan` | RWDL | Verified | tests/plan-schema.test.ts, tests/plan-provenance.test.ts, tests/plan-verify.test.ts | No list of pages; the slug is not checked for uniqueness, and `engineVersion` does not change with each rule | 028, 029, 030, 040, 085, 096 | Yes, with the order of §5.2 | 030 with 096 before scaffolding, 085 before page generation (Stage II); 028, 029 in Stage III |
| Planning-to-execution interface | NEEDS IMPROVEMENT | Limited: read by people and agents, not by a program | tests/agent-instructions.test.ts | No program consumes a plan yet | 028, 029, 030 | Yes: Stage II builds the first consumer | Stages II and III |
| Markdown report | RWDL | Verified | tests/markdown-escaping.test.ts | Mentions and issue numbers stay as typed | — | Yes | — |
| CLI, configuration and error messages | PRODUCTION-READY; configuration and error messages RWDL | Verified | tests/cli.test.ts | Only `--format`, `--out` and `--today` | 033 | Yes | When needed (Stage II) |
| Example briefs, golden plans and scenarios | RWDL | Verified | tests/golden-plans.test.ts, tests/planning-scenarios.test.ts | No brief of a real client; the names in the older examples are not verified as fictional | — | Yes | — |
| Module structure and shared contract | RWDL | Verified: no import cycle at run time | tests/shared-definitions.test.ts | A loop of four folders | 031, 078 | Yes; new rules after 031 | Leaf module (Stage II) |
| Tests, build and tool configuration | RWDL | Verified | §6.5 | No coverage figure; one Node version | 007, 040, 057, 058, 080 | Yes | 007 at the start, after the assessment, 040 when needed (Stage II); 057, 058 in Stage III; 080 when typescript-eslint accepts TypeScript 7 |
| Agents and Skills | RWDL | Limited: this repository only | tests/agent-instructions.test.ts | No run on a client project yet | 008, 013, 038 | Yes | 008 before the first generated project (Stage II Part I); 013, 038 in Stage III |
| Microsoft 365 registry and client documents | RWDL; the ten templates BLOCKED (user) | Verified | tests/documents.test.ts, tests/m365-client-data.test.ts | The connector's scope is the whole account | 036, 037 | Yes; needed in Stage IV | User: templates |
| Client data and privacy | RWDL | Verified | tests/m365-client-data.test.ts | A brief file saved in the repository is not recognized | 008, 039 | Yes; 008 and 039 before the first generated project | Project isolation (Stage II Part I) |
| Guard hook and deny rules | RWDL | Verified | tests/guard-rails.test.ts | A guard rail, not a sandbox; forms listed in GUARD-RAILS | 006 | Yes | User: the forms left allowed |
| `check:policy` and secret search | RWDL | Verified | tests/merge-pr-wrapper.test.ts, tests/regressions.test.ts | Known forms of a secret only, after the push | 012 | Yes | Stage V |
| CI, CodeQL and dependency audit | RWDL | Verified | §6.5 | CodeQL and the audit are not required checks; the gate refuses a head with a failed check | 012 | Yes | Stage V; user: look at the CodeQL alerts |
| Merge gate | RWDL | Verified by real merges | tests/merge-readiness.test.ts, tests/merge-pr-wrapper.test.ts | GitHub does not enforce the review conditions | 079 | Yes | Split (Stage II) |
| Findings ledger, triage and lookup | RWDL | Verified | tests/graphify-ledger.test.ts, tests/ledger-registry.test.ts, tests/ledger-transitions.test.ts | Recurrences met test data only | 054 | Yes | Stage III |
| Graphify reconciliation | NEEDS IMPROVEMENT | Limited: one way | tests/merge-readiness.test.ts | Nothing answers Graphify | 055 | Yes: the gate handles it | Stage III |
| Repository security settings | NEEDS IMPROVEMENT | Verified as set | Read through the API (§3.2) | Secret scanning and push protection are off | 005 | Yes; needed in Stage IV | User |
| Governance code structure | NEEDS IMPROVEMENT | Verified | Its own suites | Large files, slow to change | 058, 079 | Yes | Stages II and III |
| Roadmap, STATUS and documentation | RWDL | Verified | tests/roadmap.test.ts | Tests check links, counts and states, not every sentence | — | Yes | — |
| Project isolation | NOT IMPLEMENTED | Requirements only ([OVERVIEW](../../architecture/OVERVIEW.md#project-isolation)) | tests/roadmap.test.ts (the requirement) | Names and rules keep projects apart, not code; two projects can state the same slug | 008, 039 | Yes: it is part of Stage II Part I | Stage II Part I, before the first generated project |
| Scaffolding, design system and page generation | NOT IMPLEMENTED | Input is qualified (§5.1) | — | — | 008, 030, 039, 085, 096 | It is Stage II | Stage II |
| Agent execution and quality infrastructure | NOT IMPLEMENTED | — | — | Named in the plan as text | 028, 029, 032, 038, 057 | Not needed; the minimal harness is part of Stage II | Stage III |
| Deployment and client delivery | Deployment NOT IMPLEMENTED; client delivery RWDL | — | tests/documents.test.ts, tests/m365-client-data.test.ts (delivery) | Planning level only | 028, 036, 037 | Not needed | 028 in Stage III; the rest in Stage IV |

### 6.3 What changed and what did not

**Changed:**

- **Planning:** a wish outside the features, or a second one inside a feature, is asked about instead of lost (082, 083, 090,
  091); named services, languages and rebuilds are read (088, 089, 092); a home page is a standard page (100); one framework
  is planned (093); features wait for what they need (094); every capability is named by a workflow (081); the SEO workflow
  names an agent that can write (095); the deadline text promises only what the plan holds (084).
- **Contract:** `readPlan` refuses a plan whose parts contradict each other (101), and `verifyPlan` any plan that is not
  what the engine makes of its brief (107); the JSON plan is handed over (086).
- **Controls:** the auto-merge route, the workflow's permissions and events, and more spellings of a secret (087, 098, 099).
- **Private data:** a brief with a recognized password or key is refused before anything is written (104, 106); messages do
  not repeat the brief (105); a plan file is written in one step, for its owner only, and not over the plan of a project with another slug, or with
  another name when the brief states no slug (108). That two projects do not state the same slug is checked from Stage II
  Part I on (§5.2).
- **Planning time:** a brief at the size limits takes seconds, not minutes (113).
- **Classification:** an export of the order history to another system is a function of its own (114), and every thing of a
  refused list is refused (115).
- **CLI and documents:** a closed pipe ends cleanly (103); STATUS records the Dependabot alerts as read (097).
- **Tests:** 33 scenarios, two more golden plans, and table tests of the language and confidence tables (102).

**Not changed, and why:**

- **085, 096 with 030:** a list of pages and stable ids belong to the page generation and scaffolding that use them; made now
  they would be guesses. Both keep `schemaVersion` 1.
- **Large files (078, 079) and the folder loop (031):** they slow changes down and give no wrong result.
- **Settings of the repository:** only the user may change them (`NEXORA-OP-1` §4).
- **Nothing of Stage II was started:** no scaffolding, template, design system or page.

### 6.4 The update of 2026-12-22

The findings an earlier review had reported were examined again on 4a7cd3d, the head they were reported on or the one
after it, before anything was changed:

| Historical finding | Classification | Evidence and correction |
| --- | --- | --- |
| A password with a slash stays visible | FIXED — VERIFIED | Reproduced on 4a7cd3d (GF-0120, NX-AUD-104); the brief is refused now: tests/brief-credentials.test.ts |
| A password with a comma or a semicolon is replaced in part | FIXED — VERIFIED | The same (GF-0121) |
| A plain word as a password stays visible | FIXED — VERIFIED | The same (GF-0122), when a word introduces it. Alone it cannot be told from any other word: accepted limitation, §5.2 |
| The end of a password longer than 200 characters stays visible | FIXED — VERIFIED | The same (GF-0123) |
| `plan.json` keeps what the report hides | FIXED — VERIFIED | Confirmed; the reason for refusing the brief instead of redacting the report (104) |
| The classification test exceeds 5,000 ms | FIXED — VERIFIED | Reproduced: a refusal read the rest of its text again, and every keyword was tried on its own. The limit of that test went down from 5 to 2 seconds; before and after in OVERVIEW, "Planning time" (113) |
| `buildPlan` calls 26 functions and has 21 dependents | ACCEPTED LIMITATION | Measured again: 26 functions, each called once. Two modules call it (the CLI and `verifyPlan`), `src/index.ts` re-exports it, and the other dependents are test files. Justified in OVERVIEW, also for `normalizeFeatures` and `loadBriefFile`; not split |
| `readPlan` does not notice every edit | FIXED — VERIFIED | Confirmed: it accepted 3,450 of 5,295 edits. `verifyPlan` refused each of the 1,900 of them it was tried on, except a planning date that changes nothing else in the plan (§5.1, 107) |
| Project isolation is an informal remark | FIXED — VERIFIED | It is a requirement now: in OVERVIEW and in the completion condition of Stage II Part I, which tests/roadmap.test.ts checks (112). The isolation itself is not implemented; enforcing it is Stage II Part I |
| Graphify's review was 2/5 with incomplete coverage | SUPERSEDED | New reviews of the changed heads, §6.6 |

New findings of the update: 105, 106, 108 to 111, 114 and 115 in §2.

### 6.5 Verification

| Check | Result |
| --- | --- |
| Lint, type check, `check:policy`, `check:ledger`, build | pass |
| Tests at 0fbe13d | 8438 of 8438 in CI; 8437 where they run as root, which skips the test that a read-only plan is not replaced. The closing change adds two tests to each number: Stage I is checked as a complete stage, and no later stage may have started unnoticed (tests/roadmap.test.ts) |
| CI on `main` at 0fbe13d | 4 of 4 checks succeeded |
| Not run | Other Node versions and a Turkish system locale; the agents on a client project |

### 6.6 Graphify

- **#21** (merge controls): eight reviews. The first seven posted 10 inline findings (GF-0103 to GF-0112), each answered and
  resolved in the ledger; the eighth, on the merged head 7a88428, gave 5/5 with no new finding.
- **#22** (the audit's other fixes and the update): six reviews. The first five gave 2/5 and posted 16 inline findings: 7 on
  3cfac17, 4 on 4a7cd3d, 2 on aaf5e74, 1 on abe975a and 2 on 8e03dcb (GF-0113 to GF-0128). Each is answered and resolved in
  the ledger. The sixth, on the merged head 9c70ef9, gave 5/5, "Looks safe to merge", with no new finding.
- **Coverage is incomplete:** that last review read the 4 changed files it could review, not every file of the pull request
  again. It still lists what it measures from the code alone, such as the calls of `buildPlan`; §6.4 answers those.

The ledger holds 128 entries: 116 fixed, 12 false positives, 0 open. A Graphify pass is one piece of evidence: its
reviews read only the files they can review. Both packages of this Part also had adversarial reviews before the push.

### 6.7 Remaining limitations and user actions

The limitations are in §5.2, with their effect and the stage that takes them up; those Part I accepted for good are in
[PART-I](PART-I.md) §3. The user actions, none of which blocks Stage II:

- Turn on secret scanning and push protection (005), at the latest before Stage IV.
- Supply the ten Word templates (037), before Stage IV.
- Look at the CodeQL alerts and the Actions settings, which the agent's session cannot read.
- Decide whether the destructive local git forms that the hook allows are acceptable (006).
- Optional: GitHub's e-mail privacy settings (020), and turning off "Allow auto-merge", which closes 087 on GitHub's side too.

### 6.8 Verdict

**READY WITH DOCUMENTED LIMITATIONS**

The parts work together: a brief becomes the same plan every time, the plan can be checked by the program that will read
it, and no critical or high finding is open. The verdict is not READY FOR STAGE II, because Stage II has to settle some
things before the work that needs them: a newer Node version (007) before 2027-04-30, the ids of 030 with 096 before
scaffolding, a list of pages (085) before page generation, the isolation of projects and client data (008, 039) before the
first generated project, as part of Stage II Part I, and the split of the rules (031, 078) before new ones. None of them stops Stage II from starting.
