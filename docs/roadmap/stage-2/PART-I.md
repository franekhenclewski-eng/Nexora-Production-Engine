# NEXORA — Stage II, Part I: Production Architecture & Project Scaffolding

| Field | Value |
| --- | --- |
| Document | `NEXORA-RM-1` Stage II Part I (Part document under the roadmap's §4 Parts rule) |
| Stage | [Stage II — Website Production Engine](../MASTER-ROADMAP.md#stage-ii--website-production-engine) |
| Assigned | 2026-12-22, on the user's explicit instruction, to start after Stage I had been closed and reported |
| Baseline | `main` at 36d54b5 (the close of Stage I, PR #23) |
| Status | Complete: every completion criterion is met (§3.1); verdict in §3.9 |
| Governed by | [`NEXORA-OP-1`](../../policy/OPERATING-POLICY.md); where this document and the policy conflict, the policy wins |

## Objective

Turn an approved plan into a real website project: a generator that reads a verified plan, refuses what it cannot build,
and writes an isolated project that installs, builds and passes its own checks without a manual edit.

**In scope:** the generator and its command, machine-readable ids for the stack, the check of hosting against framework, one
scaffold for each framework the example plans select, a repository with guard rails for each project, development secrets
and the minimal quality harness.

**Out of scope:** the design system and components (Part II); pages, content, forms and integrations (Part III); the full
qualification of generated projects (Part IV); orchestration, E2E tests, axe and Lighthouse (Stage III); deployment and
production secrets (Stage IV).

## Decisions

| Date | Decision | Source |
| --- | --- | --- |
| 2026-12-22 | The order is fixed: close and report Stage I, assess Stage II, write this document, then implement | The user's instruction |
| 2026-12-23 | Three scaffolds, not two: an example plan selects SvelteKit | The assignment ("every framework actually selected by the example plans"); the assessment (§1.2) |
| 2026-12-23 | Projects are created in `~/nexora-projects/<slug>/`, outside this checkout, with `--projects-root` as the only override. The assignment proposed `out/projects/<slug>/` and asked to verify it first | The agent's decision after the experiments in §1.4; [ADR-0006](../../architecture/adr/0006-project-isolation.md) |
| 2026-12-23 | A generator reads a plan with `verifyPlan`, not only with `ProjectPlanSchema`, which `verifyPlan` applies | Stage I Part II (107); [ADR-0005](../../architecture/adr/0005-project-generator.md) |
| 2026-12-23 | A host that is known not to run the site (static files or a server) is refused by the generator, also where the plan only asks about it | The assignment §6.3; the assessment (§1.2) |
| 2026-12-23 | One harness for all scaffolds, with types, lint and a check for secrets added to the five checks of the assignment. Types and lint are there because a build can pass with type errors (shown with SvelteKit) | [ADR-0007](../../architecture/adr/0007-minimal-quality-harness.md) |
| 2026-12-23 | Hosts and providers are read with closed lists of harmless words: any other word leaves the text open, which costs a question and never a wrong id. Lists of the words that refuse a name grew in every review round and still gave wrong ids | The agent's decision in P4; [OVERVIEW](../../architecture/OVERVIEW.md) ("Shared predicates") |
| 2026-12-23 | `nexora generate` checks the whole project before it is put in its place: a failed install or check leaves no project, only its logs. A dry run ends with a status of its own, `would-generate`, so that no program takes it for a project | The agent's decision in P7; [OVERVIEW](../../architecture/OVERVIEW.md#generator) |
| 2026-12-23 | P8 and P9 are one pull request: the check of the example projects covers every brief, so it can pass only with all three scaffolds | The agent's decision in P8 |
| 2026-12-23 | The code that runs the harness (`harness/run.ts`) is tested in this repository (tests/harness-run.test.ts), not in every project: it is the same everywhere, and its tests took 31 of the 35 seconds of `npm test` | The review of P8 |
| 2026-12-23 | The split of `features.ts` (078) waits for Part III: this Part adds no capability, only one correction (P4: an account on a social network is no user account of the site) | The assessment (§1.3) |

## Phases

| Phase | Content | State |
| --- | --- | --- |
| A | Completion gate of Stage I and the assessment of Stage II | Done (§1); recorded in P1 |
| B | Prerequisites: Node version, shared constants, stack ids, policy check | Done |
| C | Generator: plan loading, isolated workspace, resolver, pipeline, command | Done |
| D | Scaffolds with harness and guard rails; every example brief | Done |
| E | Final report and verdict | Done (§3) |

## Progress

Each row is one pull request, in the order of its dependencies. "Own" says why a change is not bundled (`NEXORA-OP-1` §2.3).

| PR | Topic | Depends on | State |
| --- | --- | --- | --- |
| P1 | Assessment, this document, ADR-0005 to 0007 | — | Merged on 2026-12-23 as PR #24 (8fb859a) |
| P2 | Node 24 for Verify, 22 and 26 in a compatibility job (007, 118, 121). Own: it changes CI | P1 | Merged on 2026-12-23 as PR #25 (fb7313c) |
| P3 | Shared constants in a leaf module (031). In one pull request with P1: Graphify reviews no change that only touches documents, and the merge gate needs its review | P1 | Merged on 2026-12-23 as PR #24 (8fb859a) |
| P4 | Ids of the framework, back end, CMS, shop platform, hosting and providers; the runtime; the gap for hosting against framework (030, 096). Own: it changes the plan contract | P3 | Merged on 2026-12-23 as PR #28 (3af49f3) |
| P5 | The policy check finds a client's brief and checks every lockfile (112, 119, 120). Own: it changes a required check | P1 | Merged on 2026-12-23 as PR #26 (0ddae32) |
| P6 | Loading a plan file; the isolated project workspace | P3 | Merged on 2026-12-23 as PR #29 (147d8dc) |
| P7 | Generator core and `nexora generate`, tested with a scaffold made for the tests | P4, P6 | Merged on 2026-12-23 as PR #30 (57861b2) |
| P8 | The common template (harness, guard rails, secrets), the Astro scaffold and the CI job for the example projects | P2, P5, P7 | Merged on 2026-12-23 as PR #31 (843ea5c) |
| P9 | The Next.js and SvelteKit scaffolds. In one pull request with P8 | P8 | Merged on 2026-12-23 as PR #31 (843ea5c) |

The closing change (P10: the recorded matrix, the final report and the verdict) follows them and is not listed, as a change cannot
record its own merge.

## Completion criteria

1. The generator reads a plan only through the plan contract, builds nothing from a blocked, invalid or unsupported plan, and
   does not repeat the planning.
2. The stack is resolved from ids, always with the same result; an unsupported framework or an incompatible host is refused,
   never replaced.
3. Every framework that the example plans select has a scaffold that installs reproducibly, builds and passes its harness
   without a manual edit.
4. Each project is isolated: two projects generated one after the other share no file, configuration or credential; a slug
   in use is refused; a test shows that a run for one project cannot write to the other or to this repository.
5. Every scaffold handles development secrets: they are ignored by Git, and no secret reaches a project, a report or a log.
6. The minimal quality harness runs in every scaffold with a machine-readable result: clean install, build, unit tests, links
   and basic responsive checks.
7. For every example brief, a plan that is not blocked gives a project that passes criterion 3, and a blocked one gives none;
   the results are recorded and can be reproduced.
8. The inputs that Stage I handed over are resolved, or deferred again with a reason (§1.3).
9. The architecture, the decisions and `docs/STATUS.md` describe what exists; every finding has a disposition.
10. `npm run verify`, CI and the Graphify review pass, and the findings ledger has no open entry.

## 1. Assessment

Done on 2026-12-23 on `main` at 36d54b5, before any implementation: seven reviews (contract, stack, isolation, Node and
constants, and a working trial project for each of the three frameworks) and one reviewer who tried to refute them and ran
the proposals together. The trials were made outside the repository.

### 1.1 Completion gate of Stage I

| Condition | Evidence |
| --- | --- |
| Part II is formally qualified | [PART-II §6.8](../stage-1/PART-II.md): ready with documented limitations |
| The final report has been delivered to the user | 2026-12-23, before this assessment began |
| The exit criteria of Stage I are met | The four rows in [`docs/STATUS.md`](../../STATUS.md) |
| The plan contract is qualified for Stage II | [PART-II §5.1](../stage-1/PART-II.md#51-qualification-of-the-plan-contract) |
| The repository is synchronized | Local, GitHub and Graphify's index at 36d54b5; no open pull request; four of four checks passed |

### 1.2 Planning output and stack coverage

**What a generator may use.** After `verifyPlan`: the slug (a valid folder name of at most 40 characters), `readiness`, the
capabilities, locales, the feature marks (`standardPage`, `custom`, `excluded`), `blockingQuestions`, dependency and workflow
ids, `briefDigest`, `planningDate`, `schemaVersion` and `engineVersion`. The order, agents, Skills and outputs of the
workflows are valid references too; this Part does not need them, orchestration does (Stage III).
**What it must not interpret:** the texts of the stack (framework, CMS, hosting), names, notes and everything under `brief`.
They are the client's words: a name can hold a line break or `${…}`, so it reaches code only as a JSON string.

`readPlan` alone is not enough: it accepts the slug `con` and one of 300 characters when the brief agrees; `verifyPlan`
refuses both. No function read a plan from a file at the assessment; `loadPlanFile` does since P6.

**Stack coverage.** All eleven example briefs were planned again; each result is that of its golden plan. "Runtime", `static` files
or a `server`, was not in the plan at the assessment: it was derived in the trial, and P4 added it.

| Example plan | Readiness | Framework | CMS | Hosting | Runtime | Capabilities, standard pages and custom features | Scaffold |
| --- | --- | --- | --- | --- | --- | --- | --- |
| clinic-modernization | With assumptions | Astro | None | Not chosen | static | booking, multilingual; page "Doctor profiles and services list" | Astro |
| en-blog-cms | With assumptions | Astro | Git-based, not chosen | Not chosen | static | blog, cms, newsletter, search | Astro |
| pl-bakery-website | With assumptions | Astro | None | Not chosen | static | contact-form, gallery, maps | Astro |
| pl-restaurant-booking | With assumptions | Astro | None | Not chosen | static | booking, gallery, maps; page "Menu z cenami i daniami sezonowymi" | Astro |
| saas-landing-minimal | With assumptions | Astro | None | Not chosen | static | newsletter | Astro |
| pl-foundation-donations | With assumptions | Astro | Git-based, not chosen | Not chosen | server | contact-form, payments, blog, file-downloads | Astro |
| en-outdoor-shop | With assumptions | Next.js | Headless, not chosen | Not chosen | server | e-commerce, payments, blog, booking, newsletter, user-accounts, search, analytics, live-chat | Next.js |
| eshop-handmade | With assumptions | Next.js | None | Not chosen | server | e-commerce, payments, newsletter | Next.js |
| member-portal | With assumptions | Next.js | None | Not chosen | server | user-accounts; custom feature "AI-generated training plans" | Next.js |
| eshop-missing-payment | **Blocked** | Next.js | None | Not chosen | server | e-commerce, payments | None: refused |
| pl-architecture-portfolio | With assumptions | SvelteKit | Sanity | Not chosen | static | contact-form, cms, gallery; pages "O nas" and "Oferta" | SvelteKit |

**Hosting against framework.** At the assessment a shop on GitHub Pages, or a Django site there, was planned as "ready with
assumptions". Since P4 the plan has a gap for it (`hosting-conflict`), which blocks only when the brief plainly names a host
that runs no server and the client himself needs one; otherwise it asks one question. The generator refuses such a hosting in
either case (P7).

### 1.3 Dispositions of what Stage I handed over

The requirements of [PART-I §6.7](../stage-1/PART-I.md#67-inputs-and-minimum-requirements-for-stage-ii):

| Requirement | Class | Reason and place |
| --- | --- | --- |
| Runtime plan validation | READY WITH DOCUMENTED LIMITATIONS | `verifyPlan` accepts every golden plan and refused every edit it was tried on, except a changed planning date that alters nothing else (107); reading a file safely is added in P6 |
| Blocked plans | IMPLEMENT IN THIS PART | The contract carries `readiness`; the refusal is the generator's (P7) |
| Unsupported schema versions | READY | Version 2 and "1" as a text are refused, with the path |
| Ids for framework, CMS and hosting (030), provider ids (096) | IMPLEMENT IN THIS PART | P4, before any scaffold; `schemaVersion` stays 1, as only fields are added |
| Hosting compatibility | IMPLEMENT IN THIS PART | The gap in P4, the refusal in P7 |
| Project isolation (008, 039, 112) | IMPLEMENT IN THIS PART | P6 and P8 |
| Client data isolation | IMPLEMENT IN THIS PART | Projects outside this checkout (P6); a client's brief saved here is refused (P5) |
| Minimal quality harness | IMPLEMENT IN THIS PART | P8 |
| Development secret handling | IMPLEMENT IN THIS PART | P8 |
| Shared constants in a leaf module (031) | IMPLEMENT IN THIS PART | P3: `src/knowledge/`, no import loop left, plans identical |
| Feature rules split (078) | DEFER TO STAGE II PART III | Assessed: this Part adds no feature rule. It comes before the first new one, which the list of pages will need |
| Supported Node version (007) | IMPLEMENT IN THIS PART | P2: Verify on Node 24, the job `node-compatibility` on 22 and 26; 22 stays supported until 2027-04-30 |
| CLI configuration, package entry (033, 040) | DEFER TO STAGE II PART III | The generator needs only its own options |
| Better language detection (045) | DEFER TO STAGE II PART III | It matters for content; `project.locales` states the language until then |
| Gate split (079) | DEFER TO STAGE II PART IV | The generator does not touch the gate; a pull request of its own |

The other rows of the [register of Part II](../stage-1/PART-II.md#52-stage-ii-dependency-register):

| Dependency | Class | Reason and place |
| --- | --- | --- |
| List of pages (085) | DEFER TO STAGE II PART III | Before page generation; no page is generated in this Part |
| Planning rules: time and tentative wording, mixed features, lists, notes and refusals, language names, rebuild wording (rests of 083, 088, 089, 091, 092); a feature that the CMS already gives is planned twice | DEFER TO STAGE II PART III | New rules come after the split of 078 |
| Same plan on other Node versions and in a Turkish locale | IMPLEMENT IN THIS PART | Identical in the assessment: on `main` with Node 24, and on 22, 24 and 26 with the trial build of P3, each with four settings of the locale variable. P2 checks the golden plans in CI on all three versions, in a Turkish locale on 22 and 26 |
| An edited plan cannot be told from an outdated one | READY WITH DOCUMENTED LIMITATIONS | Both are refused; plan again |
| Credentials are recognized by their form (104) | READY WITH DOCUMENTED LIMITATIONS | The generator never copies the brief into a project |
| Order of booking and payment | READY WITH DOCUMENTED LIMITATIONS | The architecture workflow of the project confirms it |
| TypeScript 7 (080) | READY WITH DOCUMENTED LIMITATIONS | The scaffolds stay on version 6 too; `@astrojs/check` does not accept 7 either |
| 013, 028, 029, 032, 038, 054, 055, 057, 058; recurrence data | DEFER TO STAGE III | Unchanged |
| Word templates (036, 037), secret scanning (005) | DEFER TO STAGE IV | User actions, needed there |
| Actions pinned by commit (012) | DEFER TO STAGE V | Unchanged |
| CodeQL alerts and Actions settings, destructive local git forms (006), e-mail privacy (020), auto-merge (087) | READY WITH DOCUMENTED LIMITATIONS | Settings and choices of the user, listed in STATUS under "User actions outstanding"; none blocks this Part |

None is BLOCKED.

### 1.4 Isolation

A project inside this checkout does not stand on its own. In the trials nested projects used this repository's packages, its
TypeScript, ESLint and Vitest configuration and its Git repository, and Next.js took this repository for its workspace, none
of it with an error. Outside the checkout the projects installed and built, two of them also after the engine had been moved
away. Hence the location in the decisions; `out/projects/<slug>/` keeps what it holds today: the brief and the plan.

The design is in [ADR-0006](../../architecture/adr/0006-project-isolation.md). A prototype passed 150 tests, two runs at the
same moment among them. The review then changed three points, which the tests of P6 cover: the temporary folder of a run is short and
lies outside the projects folder (the browser refused a long path), the browser setting is passed on, and a failed project is
removed, not kept.

### 1.5 Templates, secrets and harness

The design, as built in P8 and P9:

- **Templates:** plain files under `templates/`, with a lockfile for each set of packages, and a short list of files that
  change per project. The starter shows the site's name and languages and no invented sentence, so it is right in every language.
- **Secrets:** `.env` ignored, `.env.example` with names only, and a check of required variables that names a variable, never
  its value. The commands of a project get only a short list of named values that hold no secret. The install also gets the
  network settings, whose proxy address may hold a password; it runs no package script.
- **Harness:** the same code in all three projects; only the start of the built site differs. In the trial all three passed it on
  Node 24; in the Astro project a link to a missing page, a missing `#` target, an element that is too wide and a planted secret each made it fail.

Measured on 4 cores: 3 to 12 s for an install and 9 to 15 s for the checks of one project.

### 1.6 Risks

| Risk | What this Part does about it |
| --- | --- |
| A generated project runs as the same user, so an environment list is no sandbox: its code can read the user's files | Documented; installs run without package scripts (P7). A container belongs to Stage III |
| Local hooks can be skipped; only GitHub enforces a protected branch | The project carries the ruleset file, and its README the step for the user (P8) |
| The register of used slugs is the projects folder, so it holds for one machine and one user | Documented; across machines the client's folder in Microsoft 365 is the record, checked at intake |
| Three frameworks with their lockfiles need updates | Dependabot covers the templates, and CI builds the example projects on every pull request (P8, P9) |
| Two packages in the dependency trees have copyleft licences: libvips (LGPL-3.0-or-later, with Astro and Next.js) and lightningcss (MPL-2.0) | Used unmodified, as separate packages; the README of a project names them (P8, P9) |
| Not verified: macOS, a real deployment, the CI of a generated project on GitHub | Stated in the final report; deployment is Stage IV |

## 2. Findings register

Numbered on from Stage I (NX-AUD-116 and later).

| ID | Finding | Class | Disposition |
| --- | --- | --- | --- |
| 116 | The next steps in STATUS named two frameworks for the scaffolds; an example plan selects a third, SvelteKit | Low, documentation | Fixed in P1: STATUS and this document |
| 117 | `OVERVIEW` §7, `MICROSOFT-365.md` and the instructions of two agents place a project's code or ADRs in `out/projects/<slug>/` inside this checkout, where it uses this repository's packages, configuration and Git | Medium, architecture | Fixed: the workspace in P6, the documents and agents in P7 |
| 118 | Three tests fail on Node 24, whose npm no longer runs the `prepare` scripts of linked packages and git dependencies when scripts are off | Low, tests | Fixed in P2: the tests expect what each npm does; the check refuses such entries with every npm |
| 119 | `npm run lint` also checks the ignored `out/` folder, so a client's file there could fail it | Low, configuration | Fixed in P5: ESLint ignores the folder |
| 120 | The policy check reads only the repository's own lockfile, not one in a subfolder | Low, security | Fixed in P5: every lockfile and shrinkwrap file is checked, and the npm scripts of every nested `package.json` |
| 121 | The declared Node range (from 22.13) is lower than two locked packages need (22.18), and the lockfile states another one (22.12) | Low, configuration | Fixed in P2: one range for Node 22, 24 and 26, checked against every locked package and the CI matrix by `tests/node-versions.test.ts` |
| 122 | The check of the four widths has no automated test that it finds a page that is too wide; only a trial by hand showed it (§1.5) | Low, tests | Fixed in P8: `npm run check:projects` runs it in a clone of each variant on good pages and on six that are too wide, three of them hidden with `overflow-x`, and expects exactly those six at all four widths |
| 123 | No test runs the build and the checks of a real project with a filled `.env` and looks for the value in the output and the logs; only the scaffold made for the tests has one | Low, tests | Fixed in P8: the clone of each variant has one, and no command may print the value or write it to a file outside `node_modules` |
| 124 | The CI of a generated project has no dependency audit, which DEVELOPMENT-STANDARDS §2 wants for a website | Low, security | Fixed in P8: the job "Dependency audit" of the project's workflow, not a required check |
| 125 | No document says who runs `nexora generate`, and when, between `nexora-architect` and `nexora-implementer` | Low, documentation | Fixed in P8: OVERVIEW §7, the agent and the intake Skill |
| 126 | ADR-0007 does not say that the check `responsive` also needs a viewport declaration, a title and a language on each page | Low, documentation | Fixed in P8 |
| 127 | The README does not say how to install the browser before the first project, nor that a dry run does not look for it | Low, documentation | Fixed in P8 |

## 3. Final engineering report

Written on 2026-12-23 on `main` at 843ea5c, the merge of the last package. Sections 1 and 2 stay as the record of the
work; this section says what came out of it. The assessment, with the stack coverage and the dispositions, is §1. The closing
change alters only documents and two tests: tests/roadmap.test.ts holds the matrix (§3.6) to the plans of §1.2, and
tests/scaffolds.test.ts holds the CI of a project to its audit.

### 3.1 Result against the completion criteria

| # | Criterion (short) | Evidence | Met |
| --- | --- | --- | --- |
| 1 | A plan only through its contract; nothing from a blocked, invalid or unsupported one; no second planning | `loadPlanFile`, `verifyPlan`, `resolveStack`; tests/plan-load.test.ts, tests/generator.test.ts ("refused before anything is written"), tests/import-boundaries.test.ts | Yes |
| 2 | Stack from ids, always the same; unsupported or incompatible refused, never replaced | §3.2; tests/generator-parts.test.ts, tests/stack-ids.test.ts | Yes |
| 3 | A scaffold for every framework of the example plans | §3.3, §3.6; tests/scaffolds.test.ts | Yes |
| 4 | Projects isolated | §3.4; tests/project-workspace.test.ts, tests/generator.test.ts ("a place that is taken") | Yes |
| 5 | Development secrets in every scaffold; none in a project, a report or a log | §3.4; tests/project-child.test.ts, tests/scaffolds.test.ts; a filled `.env` in a clone of each variant (§3.6) | Yes |
| 6 | The harness in every scaffold, with a machine-readable result | §3.5, §3.6; tests/harness-run.test.ts | Yes |
| 7 | Every example brief gives a project, or none when it is blocked; recorded and reproducible | §3.6 | Yes |
| 8 | Inputs of Stage I resolved or deferred with a reason | §1.3, §3.7 | Yes |
| 9 | Documents describe what exists; every finding has a disposition | §2; OVERVIEW, ADR-0005 to 0007, STATUS | Yes |
| 10 | `npm run verify`, CI and Graphify pass; no open ledger entry | §3.8 | Yes |

### 3.2 Generator

`src/generator/` is a layer of its own between the plan and the project. The pipeline, the refusal codes, the statuses and the
result are in [OVERVIEW](../../architecture/OVERVIEW.md#generator), the boundary with the planning engine in
[ADR-0005](../../architecture/adr/0005-project-generator.md).

| Part | Module | What it does |
| --- | --- | --- |
| Reading a plan | `src/plan/load.ts`, `src/plan/verify.ts` | Reads the file with limits, plans the embedded brief again and refuses a plan that differs from the result (not a changed planning date that alters nothing else, 107); fields it does not know are dropped |
| Resolver | `stack.ts` | Readiness, framework, back end, runtime and hosting, from ids and closed values. The first reason that applies refuses the plan |
| Scaffolds and files | `scaffold.ts`, `render.ts`, `metadata.ts` | Template folders per framework and runtime; the few files that differ per project; `nexora.project.json` |
| Workspace | `project/` | The projects folder, the temporary folder, the programs and their environment, Git, the move to the place |
| Pipeline and result | `generate.ts`, `result.ts`, `report.ts` | The order of the steps; a schema that ties the status to the checks, the commit and the place |
| Command | `src/cli.ts` | `nexora generate <plan.json>` with `--projects-root`, `--dry-run` and `--format`; no option to replace a project or to leave out a check |

A blocked plan or a refused stack gives `blocked` and exit code 2, any other problem `failed` and 1. In neither case is there a
project.

### 3.3 Scaffolds

What each project holds, its commands, how it handles secrets and what its guard rails do not do are in its own README; how the
scaffolds are built is in [OVERVIEW](../../architecture/OVERVIEW.md#generator).

| | Astro | Next.js | SvelteKit |
| --- | --- | --- | --- |
| Example plans | 6 | 4, one of them blocked | 1 |
| Version of the framework; of the scaffold | Astro 7.5.3; 1 | Next.js 16.5.3; 1 | SvelteKit 3.7.0; 1 |
| Static site | Files in `dist/` | Export to `out/` | `@sveltejs/adapter-static` |
| Site with a server | `@astrojs/node`, standalone | `next build` without an adapter | `@sveltejs/adapter-node` |
| Start of that server, as the README names it | `node dist/server/entry.mjs` | `npx next start` | `node build` |
| Lockfiles | One per variant | One for both | One per variant |
| Hosts with a platform of their own that run its server as built | None: another adapter is needed | Vercel, Netlify | None: another adapter is needed |

The same in all three:

- **Files:** a start page in each language of the plan and a page for a missing address, without an invented sentence; unit tests,
  harness, guard rails, README. TypeScript is strict; styles go through Tailwind CSS.
- **Packages:** exact versions with a lockfile, installed with `npm ci`; Node.js 24, from 24.16 on. The packages with a copyleft
  licence are named in the README.
- **Metadata:** `nexora.project.json` with the name, languages, ids of the stack, versions and digest of the plan; nothing else of the brief.
- **Changes:** a digest of the templates asks for a new version of the scaffold with every change of them (tests/scaffolds.test.ts).

No example plan selects a static Next.js site or a SvelteKit site with a server. Two briefs of `tests/example-projects.ts` cover them.

### 3.4 Isolation and security

The rules and their limits are in [OVERVIEW](../../architecture/OVERVIEW.md#project-isolation) and
[ADR-0006](../../architecture/adr/0006-project-isolation.md). What shows them:

| Rule | Evidence |
| --- | --- |
| Projects stand outside every checkout of the engine and outside other projects | tests/project-workspace.test.ts ("the projects folder") |
| A slug in use, a foreign folder, a file or a link is never replaced; of four runs with one slug one makes the project | tests/project-workspace.test.ts ("the place of a project"), tests/project-processes.test.ts |
| No absolute path, no `..`, no link out of the project | tests/project-workspace.test.ts ("what a run writes") |
| A run cannot write to another project or to this repository | tests/project-workspace.test.ts ("cannot write to another project or to this repository, …") |
| Each project is a repository of its own, with one commit, hooks, deny rules, a CI workflow with a dependency audit, and a ruleset file | tests/project-workspace.test.ts ("a whole project"), tests/scaffolds.test.ts ("the CI of a project") |
| The environment of the engine gives a project no secret; logs and messages are redacted | tests/project-child.test.ts, tests/project-workspace.test.ts ("holds no secret of the engine, …") |
| `.env` is ignored, `.env.example` holds names only, and the check `project` finds a secret in the files | tests/generator.test.ts, tests/scaffolds.test.ts ("a secret in the files of a project") |
| A value in a filled `.env` stands in no output of the setup, the install and the checks, and in no file that they write outside `node_modules` (there the cache of Vitest, which Git ignores, holds the variables of an Astro project) | `npm run check:projects`, in a clone of each variant |
| A project holds no path of the engine in its files outside `node_modules` and no link that leads out of it, and it works in a clone once its original is gone | `npm run check:projects` (§3.6) |
| A client's brief and a generated plan are refused in this repository, within the limits that OVERVIEW names | `check:policy`; tests/policy-client-data-and-templates.test.ts |

Production secrets and deployment are not implemented; they are Stage IV.

### 3.5 Quality harness

`npm run verify` in a project runs seven checks: `project`, `types`, `lint`, `test`, `build`, `links` and `responsive`. The
generator adds the clean `install`. A project counts as made only when all eight passed. What each check does and why a missing
browser is a failure is in [ADR-0007](../../architecture/adr/0007-minimal-quality-harness.md).

- **Result:** `.harness/result.json` with the id, state, time and details of each check. The generator reads it with
  `HarnessResultSchema` and trusts it only when every check is there once and the exit code agrees.
- **That it can fail:** tests/generator.test.ts ("a project that is not good is not made") for the install, the build and the
  checks; tests/harness-run.test.ts for the program that runs the checks; `templates/common/tests/`, in every project, for links
  and secrets. For the widths, `npm run check:projects` gives the check five good pages and six that are too wide, three
  of them with their overflow hidden, in a clone of each variant, and it must report exactly those six at all four widths.
- **Results of the example projects:** the columns of §3.6.

### 3.6 Matrix of the example plans

The output of `npm run check:projects` in the job `generated-projects` of the CI run 51402190686 on `main` at 843ea5c,
which has one part per framework; their three tables are joined here. A number is the time in seconds of a check that passed;
`clone` is all that is done in a clone of the project, once per variant: setup, install, all checks, the search for the value of
`.env` and the trial of the width check. The readiness of each plan is in §1.2. The two rows that begin with `scenario-` are the
briefs of §3.3. For the blocked plan the job also checks that no folder was made.

Node.js v24.24.0, times in seconds

| Brief | Framework | Runtime | Result | install | project | types | lint | test | build | links | responsive | clone | Total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| clinic-modernization | astro 7.5.3 | static | generated | 4.1 | 0.1 | 4.4 | 1.3 | 4.1 | 1.6 | 0.1 | 1.3 | 26.2 | 44.2 |
| en-blog-cms | astro 7.5.3 | static | generated | 4.2 | 0.2 | 4.5 | 1.3 | 4.2 | 1.6 | 0.1 | 1.0 | — | 18.7 |
| en-outdoor-shop | next-js 16.5.3 | server | generated | 4.6 | 0.1 | 1.8 | 1.2 | 2.2 | 4.2 | 0.3 | 1.5 | 23.1 | 39.8 |
| eshop-handmade | next-js 16.5.3 | server | generated | 4.5 | 0.1 | 1.8 | 1.2 | 2.2 | 4.2 | 0.3 | 1.4 | — | 16.7 |
| eshop-missing-payment | next-js | server | blocked | — | — | — | — | — | — | — | — | — | 0.3 |
| member-portal | next-js 16.5.3 | server | generated | 4.6 | 0.1 | 1.9 | 1.3 | 2.3 | 4.2 | 0.3 | 1.0 | — | 16.5 |
| pl-architecture-portfolio | sveltekit 3.7.0 | static | generated | 1.9 | 0.1 | 3.5 | 1.5 | 4.0 | 2.4 | 0.6 | 1.0 | 21.7 | 37.9 |
| pl-bakery-website | astro 7.5.3 | static | generated | 4.1 | 0.1 | 4.4 | 1.3 | 4.0 | 1.6 | 0.1 | 0.9 | — | 17.7 |
| pl-foundation-donations | astro 7.5.3 | server | generated | 4.1 | 0.2 | 4.4 | 1.3 | 4.1 | 1.7 | 0.2 | 0.9 | 24.6 | 42.5 |
| pl-restaurant-booking | astro 7.5.3 | static | generated | 4.1 | 0.2 | 4.3 | 1.2 | 4.0 | 1.6 | 0.1 | 1.0 | — | 17.6 |
| saas-landing-minimal | astro 7.5.3 | static | generated | 4.1 | 0.2 | 4.3 | 1.2 | 4.0 | 1.6 | 0.1 | 0.9 | — | 17.5 |
| scenario-next-js-static | next-js 16.5.3 | static | generated | 4.5 | 0.1 | 1.8 | 1.2 | 2.1 | 4.0 | 0.1 | 1.6 | 22.4 | 38.6 |
| scenario-sveltekit-server | sveltekit 3.7.0 | server | generated | 1.7 | 0.1 | 3.4 | 1.4 | 3.5 | 2.5 | 0.6 | 1.4 | 21.9 | 37.5 |

**To reproduce it:** `npm run check:projects` with Node.js 24 (24.16 or later), Git, network and a browser. CI does it for every
pull request and every push to `main`; the times differ, and so can `-with-warnings`, which depends on the machine and the date;
the rest must not. tests/roadmap.test.ts compares the table with §1.2:
every example plan, its framework, runtime and expected outcome, and a pass in each of the eight checks.

### 3.7 Findings and limitations

**Findings:** 12 in §2 (116 to 127), all fixed. One keeps a limit: the dependency audit of a project's CI (124) is no required
check, so a new advisory shows there and stops no pull request. Of the inputs of Stage I, 007, 008, 030, 031, 039, 096 and 112 are done.

**Known limitations:**

- **A project is a start:** the pages, features and design of its plan are still to be built, and a CMS or shop platform is
  recorded but not connected. The result of each run says so, except for the design.
- **Not a sandbox:** the code of a project runs as the same user. The record of slugs holds for one machine and one user.
- **Windows:** `nexora generate` refuses to run there; it needs WSL.
- **Not verified:** macOS, a real deployment, and the CI and the ruleset of a generated project on GitHub.
- **The checks are minimal:** a page is measured as it loads, without menus or dialogs; links to other sites are listed, not
  opened; a secret is found only by its form or name. Accessibility, Lighthouse and browser tests are Stage III.
- **Hosting:** Astro and SvelteKit with a server need another adapter on Vercel, Netlify and Cloudflare, and Next.js on Cloudflare.
- **Enforcement:** `generated-projects` is no required check. The merge gate refuses a failed one, a merge by hand would not.
- **After a change of the engine** a plan is refused, and has to be planned again, when the engine has another version or would now
  plan the brief differently.

**Handed on:**

| To | What |
| --- | --- |
| Part II | The start page and the styles of each scaffold, where the design system goes in. A changed template needs a new scaffold version and a run of `npm run check:projects` |
| Part III | The split of the feature rules (078) before the first new rule, the list of pages (085) before page generation, CLI configuration and package entry (033, 040), language detection (045), the planning rules of §1.3 |
| Part IV | The split of the merge gate (079); exit criterion 1 for projects with all their pages |
| Stages III to V | The rows of §1.3 |

The user actions are in [STATUS](../../STATUS.md#user-actions-outstanding); none blocks Part II.

### 3.8 GitHub and verification

The merged heads of #24 to #30 had passed every check, and the Graphify review of each gave 5/5, "Looks safe to merge". "Findings"
are those that Graphify posted on the pull request; those of #24 to #30 are resolved in the ledger.

| Pull request | Packages | Merge | Findings |
| --- | --- | --- | --- |
| #24 | P1, P3 | 8fb859a | 3: 2 fixed, 1 false positive (GF-0129 to GF-0131) |
| #25 | P2 | fb7313c | None |
| #26 | P5 | 0ddae32 | 1 fixed (GF-0132) |
| #28 | P4 | 3af49f3 | 9: 4 fixed, 5 false positives (GF-0133 to GF-0141) |
| #29 | P6 | 147d8dc | 6: 3 fixed, 3 false positives (GF-0142 to GF-0147) |
| #30 | P7 | 57861b2 | 5: 1 fixed, 4 false positives (GF-0148 to GF-0152) |
| #31 | P8, P9 | 843ea5c | 23: 11 fixed, 12 false positives (GF-0153 to GF-0175) |

The merged head of #31: every check passed, and the Graphify review gave 5/5, "Looks safe to merge". #27 (57833c7) made a check of the merge approval faster; it is no package of this Part.
Pull request #n is at `https://github.com/franekhenclewski-eng/Nexora-Production-Engine/pull/n`; its merge commit names its branch.

| Check | Result |
| --- | --- |
| `npm run verify` at 843ea5c | Passed on Node.js 24: 9,509 tests passed, 2 skipped |
| Tests in CI at 843ea5c | 9,511 of 9,511 on Node.js 24, and the same on 22 and 26 |
| CI on `main` at 843ea5c | Every check succeeded |
| Findings ledger | 175 entries: 138 fixed, 37 false positives, 0 open |
| Not run | macOS, a deployment, a generated project on GitHub |

A review of Graphify reads the changed files it can review, not every file; it is one piece of evidence. The packages also had
reviews of their own before the push. The closing change has its own pull request, which cannot record its merge here.

### 3.9 Verdict

**READY WITH DOCUMENTED LIMITATIONS**

Every completion criterion is met (§3.1), every finding is resolved, and no blocker is open for Part II. The limits are in §3.7: a project is a start without the pages and features of its plan, its checks are minimal, and neither a deployment nor the CI and ruleset of a generated project on GitHub has been tried.
