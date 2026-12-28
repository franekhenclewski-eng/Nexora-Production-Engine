# NEXORA Production Engine

Autonomous website-production engine. Give it a **concise project brief**; it identifies missing
requirements, documents assumptions, selects a stack, surfaces external dependencies (accounts, access, paid
services, content) early, and builds an **adaptive workflow plan** — each reusable workflow is reused,
configured or redesigned for the project — for Claude Code agents and Skills to execute. That execution layer
(`.claude/` agents and Skills, the workflow catalog) is defined but run manually today: a Claude Code session starts
the agents and Skills; automated orchestration is Stage III of the roadmap.

```bash
npm ci                                                               # Node 24 (.nvmrc); 22 and 26 are supported too
npm run nexora -- plan examples/briefs/pl-bakery-website.yaml        # markdown plan
npm run nexora -- plan examples/briefs/eshop-handmade.yaml --format json
npm run nexora -- plan examples/briefs/en-blog-cms.json --today 2026-12-01   # JSON brief, fixed planning date
npm run nexora -- validate examples/briefs/saas-landing-minimal.yaml
npm run nexora -- workflows
npm run nexora -- documents
npm run nexora -- generate out/projects/<slug>/plan.json --dry-run     # website project from a plan
npm run verify                                                       # full quality gate
```

Repository tooling (not part of the planning engine):

| Command | Purpose |
| --- | --- |
| `npm run verify` | Lint, typecheck, tests, `check:policy`, `check:ledger` and build: the gate before every push |
| `npm run check:projects -- [--framework <id>] [--runtime static\|server] [--out <file>]` | Makes a project of every example brief with the built CLI and checks each one, and a clone of one per variant (CI job `generated-projects`, one part per framework and runtime). Needs what `nexora generate` needs, and minutes |
| `npm run check:policy` | Policy integrity: required references, guard-rail deny rules and hook, gated-merge wiring, CI shape, links, secrets |
| `npm run check:ledger` | Re-runs only the tests the Graphify ledger cites as evidence and checks its cited documents and commits |
| `npm run check:ledger -- --since <commit>` | Checks instead that the ledger's changes since the merge base with `<commit>` are allowed (CI runs it with `origin/main`) |
| `npm run graphify:triage -- <review.json> [--update]` | Triages a Graphify review against the findings ledger (`NEXORA-OP-1` §11) |
| `npm run ledger:lookup -- [<words>] [--title <t>] [--file <path>]` | Finds earlier findings like a defect, in any file or wording, before you investigate it |
| `npm run ledger:metrics` | Counts the ledger's findings by status, severity, root cause, recurrence and time to resolution |
| `npm run machine -- [--watch [<seconds>]] [--json]` | How busy the machine is that it runs on (a cloud session or your computer), which programs use most of it, and whether another heavy task fits. For a program: `npm run -s machine -- --json`. It also shows the tasks of `npm run task` |
| `npm run task -- [--priority high\|normal\|low] <script> [<arguments>]` | Runs a heavy script (`lint`, `typecheck`, `test`, `build`, `check:policy`, `check:ledger`, `check:projects`, `verify`) when the machine has room for it. Several of them, also from different checkouts, share the cores and the memory by priority |
| `npm run merge-pr -- <n> [--head <sha>] [--dry-run]` | Gated merge of PR `<n>` into `main` (`NEXORA-OP-1` §2.5) |

Minimal brief (five required fields):

```yaml
project:
  name: Piekarnia Złoty Kłos
  purpose: Strona wizytówka lokalnej piekarni rzemieślniczej
goals:
  primaryOutcome: Więcej zamówień tortów i odwiedzin w sklepie
audience:
  primary: Mieszkańcy okolicy i klienci zamawiający torty okolicznościowe
features:
  - formularz kontaktowy
  - galeria wypieków
  - mapa dojazdu
```

Write every requirement in `features`, `constraints` or `project.locales`. The optional `notes` are read only for a
redesign or migration, the platform being left and the language the brief is written in. A sentence there that names a
capability or a language of the site the plan lacks, or refuses a capability it has (or a language, in the bare form "No
German version"), gives a question that names the line. The report says that there are notes, but does not repeat them.
Never write a password or a key anywhere in a brief, comments included: a brief in which one is recognized is refused
before anything is written, but no pattern recognizes every one
([credentials](docs/architecture/OVERVIEW.md#credentials-and-private-data)).

Brief input rules (`src/brief/`): the file is `.yaml`, `.yml` or `.json`, UTF-8 (a UTF-8 BOM is allowed; UTF-16,
UTF-32 and other encodings such as Latin-1 are rejected), a regular file (not a pipe or device) and at most
`MAX_BRIEF_FILE_BYTES` (1 MiB). A list holds at most `MAX_LIST_ITEMS` (200) items, a string at most
`MAX_STRING_LENGTH` (2000) characters after trimming, and `notes` at most `MAX_NOTES_LENGTH` (20000) characters;
characters are Unicode code points, so an emoji counts as one; a website address is measured with its scheme
(`https://` is added when missing), a locale and a domain also in their canonical form (`sh` becomes `sr-Latn`, `ż.pl`
becomes `xn--uda.pl`). No string may contain control characters other than tab and newline (a Windows line end, CRLF,
is read as a newline), zero-width characters (U+200B, U+2060, U+FEFF; a leading or trailing U+FEFF is trimmed, except in
`notes` and in the fields with fixed values or a date, which are not trimmed; the others are rejected at the ends too) or
bidirectional formatting characters (U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069), and every text field except
`notes` needs at least one letter or digit. The joiners U+200C and U+200D are allowed only between two letters of a script
that spells words with them, such as Arabic (Persian), Devanagari or Sinhala. U+200D may also stand behind a Malayalam
letter with virama, at the end of a word too, and inside an emoji sequence.
The optional `project.slug` names the project's folders: lower-case ASCII letters and digits joined by single hyphens,
at most `MAX_SLUG_LENGTH` (40) characters, and not a name OneDrive and Windows reserve, such as `con`; without it the
slug is derived from the name ("Piekarnia Złoty Kłos" gives `piekarnia-zloty-klos`), and `nexora validate` prints it.
The optional `business.domain` names the domain the new website will use, when it is already decided (`example.com`); the
plan then does not ask for one, unless it is an address under a shared platform such as `myshopify.com`.
The optional `design.primaryColor` is the main colour of the brand as `"#1f5a3c"` or `"#abc"`, in quotes, because an unquoted
`#` starts a comment in YAML; `design.character` is one of `calm`, `warm`, `editorial`, `bold` and `practical`. Without a
character the trade in `business.industry` decides for a company website or a modernization, when the engine knows it, and
otherwise the kind of site; the plan says which character was chosen and why. Without a colour the plan asks for it.
An error about a field names its path; `nexora` heads errors about reading the file "Cannot load brief" and errors
about its content "Invalid brief".

A plan is as confidential as its brief: the Markdown plan quotes parts of the brief and the JSON plan contains all of it.
Plan a real client's brief only in the git-ignored `out/projects/<slug>/` and never commit it or its plan
([ADR-0003](docs/architecture/adr/0003-client-documents-in-microsoft-365.md)); `examples/briefs/` is for
briefs written as examples only.

## Generating a project

`nexora generate <plan.json>` makes a website project from a JSON plan of the same engine version, for the frameworks **Astro,
Next.js and SvelteKit**, each as a static site or with a Node.js server, as the plan says; a plan with another framework is
refused. The project has every page of the plan in each language that the plan gives it, except for those of single entries of a list,
such as a product or an article, which come with the entries. Each page has its title, the navigation and a choice of the language. With them come a page
for unknown addresses, the design system, a set of components, the checks and the guard rails. The project has no content yet and none
of the functions: a marked notice stands in the place of each block, and no link leads to a page that a control will open, such as
the basket. The run compares the built site with its plan. Without a page, a block or a form of the plan there is no project; what is there and still open
gives the status `generated-with-warnings`, and the report names it: pages, functions, connections, texts, files and languages.

```bash
npm run nexora -- plan out/projects/<slug>/brief.yaml --format json --out out/projects/<slug>/plan.json
npm run nexora -- generate out/projects/<slug>/plan.json [--projects-root <dir>] [--dry-run] [--format md|json]
```

- **Place:** `~/nexora-projects/<slug>/`, or `<dir>/<slug>/`. A folder inside a checkout of the engine or another project is
  refused, and nothing that exists is replaced.
- **What it does:** it plans the embedded brief again and compares, chooses the scaffold, writes the files, installs the exact
  packages of the lockfile, runs the project's own checks, compares the pages that they found with the plan, and commits. Only then does the project get its place.
- **`--dry-run`** checks the plan, the stack, the Node.js version, Git, the place and the names of the files, and writes
  and runs nothing.
- **Output:** the report, or with `--format json` the result, goes to stdout; the steps and the problem go to stderr.
  Once the installation or a check has printed something, the result and the redacted logs also stay in
  `.nexora/results/<slug>/` of the projects folder. `npm run` prints its own lines first; `npm run -s` leaves them out.
- **Exit codes:** 0 made (or a dry run without a problem), 2 the plan is blocked or its stack is refused, 1 anything else.
- **Needs:** Linux or macOS (on Windows WSL), Git, Node.js 24 from 24.16 on, and a browser for the two checks of a project
  that open its pages: `HARNESS_BROWSER=<program file of a Chromium>`, or Playwright's own, an installed Chrome or Edge.
  Playwright's own is installed with `npx playwright-core@<version> install --only-shell chromium`, on Linux with
  `--with-deps` when system libraries are missing; `<version>` is that of `playwright-core` in the `package.json` of the
  framework under `templates/`. `npm run harness:browser` exists only inside a project. `--dry-run` does not look for the
  browser.

How it works: [OVERVIEW, Generator](docs/architecture/OVERVIEW.md#generator).

## Documentation

| Document | Purpose |
| --- | --- |
| [CLAUDE.md](CLAUDE.md) | Always-on rules for Claude Code sessions |
| [Operating policy `NEXORA-OP-1`](docs/policy/OPERATING-POLICY.md) | Authoritative autonomy, Git, GitHub, PR, CI/CD policy |
| [Principle `NEXORA-PR-1`](docs/principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md) | Minimal intake and adaptive workflows |
| [Architecture](docs/architecture/OVERVIEW.md) | Modules, data flow, ADRs |
| [PR lifecycle](docs/workflows/PR-LIFECYCLE.md) | PR and CI procedure |
| [Development standards](docs/standards/DEVELOPMENT-STANDARDS.md) | Engineering and website quality bars |
| [Microsoft 365](docs/integrations/MICROSOFT-365.md) | "Nexora documents" folder for client document templates |
| [Guard rails](docs/quality/GUARD-RAILS.md) | How the deny rules, the guard hook and the GitHub ruleset enforce `NEXORA-OP-1` §3: threat model and known limitations |
| [Graphify ledger](docs/quality/GRAPHIFY-LEDGER.md) | Graphify findings ledger ([`graphify-ledger.json`](docs/quality/graphify-ledger.json)): format, triage and evidence (`NEXORA-OP-1` §11.4) |
| [Roadmap `NEXORA-RM-1`](docs/roadmap/MASTER-ROADMAP.md) | Master product roadmap: Stage 0 (closed) and stages I–V; current stage and Part in [`docs/STATUS.md`](docs/STATUS.md) |
| [Status](docs/STATUS.md) | Current state, roadmap stage and next steps |
