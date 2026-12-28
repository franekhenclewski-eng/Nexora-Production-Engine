# NEXORA Architecture Overview

## 1. System shape

NEXORA has three layers:

1. **Deterministic planning engine** (this repository, TypeScript) — turns a minimal brief into a reproducible
   `ProjectPlan`. Rule-based and fully tested; deterministic: the same brief, catalog, registry and planning date
   (`today`) always produce the same plan (`buildPlan`, `src/plan/build.ts`). It is not pure I/O-free code: unless
   the caller passes them, `buildPlan` reads the bundled workflow catalog and the client-document registry from disk
   ([ADR-0001](adr/0001-deterministic-planning-engine.md)).
2. **Project generator** (`src/generator/`, TypeScript) — turns a plan that the engine has checked into a website project in a
   folder and a Git repository of its own ([ADR-0005](adr/0005-project-generator.md); [§2, Generator](#generator)), with
   Astro, Next.js or SvelteKit.
3. **Execution layer** — Claude Code agents and Skills (`.claude/`) that read the plan and execute the selected
   workflows under the operating policy [`NEXORA-OP-1`](../policy/OPERATING-POLICY.md). The layer is defined but run
   manually today: a Claude Code session starts the agents and Skills, and nothing executes a plan automatically
   ([STATUS](../STATUS.md), "Known limitations"); automated orchestration is Stage III of
   [`NEXORA-RM-1`](../roadmap/MASTER-ROADMAP.md). Who runs when, and what each step hands back:
   [§7 Execution layer](#7-execution-layer).

From a brief file to a plan: the CLI parses the file (`loadBriefFile`) and renders the plan, and `buildPlan`'s own
steps run between them in call order:

```text
brief file (YAML/JSON) ──► loadBriefFile (CLI) ──► buildPlan:
     validateBrief (zod) ──► normalizeFeatures ──► settleRefusals ──► collectCapabilities ──► classifyProject ──► resolveLocales
                                                                                                                         │
     buildProfile (classification, features, locales, constraintCapabilities) ◄──────────────────────────────────────────┘
          │
          ├──► analyzeGaps ─────────────────────────────────────────────────────────────────────────────────┐
          ├──► selectStack ─────────────────────────────────────────────────────────────────────────────────┤
          ├──► hostingConflictGap (the client's hosting against the stack, added to the gaps) ──────────────┤
          ├──► planWorkflows (catalog YAML, adaptation modes) ──────────────────────────────────────────────┤
          ├──► detectDependencies (reads the profile, the stack, the features and the planned workflows) ───┤
          ├──► planSite (the pages, what stands on each, and the forms; reads features and dependencies) ───┤
          ├──► mustUseGap (constraints.mustUse entries that no part of the plan names, added to the gaps) ──┤
          ├──► sitePageGaps (usual pages that the brief does not name, a site that is too large) ───────────┤
          └──► documentsForWorkflows (Microsoft 365 registry) ──────────────────────────────────────────────┤
                                                                                                            ▼
     ProjectPlan (assumptions from the gaps and the stack, readiness from the gaps)
          ├──► renderPlanMarkdown / JSON (CLI) ──► execution layer (agents & Skills, run manually today)
          └──► plan file (JSON) ──► nexora generate ──► project in ~/nexora-projects/<slug>/ (§2, Generator)
```

`buildPlan` normalizes the brief's features once, settles what is left of those that begin with a refusal (`settleRefusals`), and hands
the result to every step that reads them (`collectCapabilities`, `resolveLocales`, `buildProfile`, `analyzeGaps`,
`detectDependencies`, `planWorkflows`, `planSite`, `sitePageGaps`).

The arrows are data flow, not imports. The module imports run one way: neither a file nor a directory of `src/` imports
itself through others, type-only imports included.

```text
knowledge, input ◄─ brief ◄─ types.ts ◄─ stack ◄─ analysis ◄─ workflows, report ◄─ dependencies, integrations ◄─ plan ◄─ cli.ts, index.ts
```

Each module imports only modules to its left (`src/github/` and `src/quality/` stand apart, and so does `src/generator/`).
`src/knowledge/` and `src/input/` are the leaves: they import nothing else of the engine. `src/knowledge/` holds the shared
tables, constants and predicates that no single step owns. A new one goes there, not into the module that uses it first;
tables kept that way once tied four directories into a loop (NX-AUD-031).
Functions that read a brief or a profile for one step stay with it, also when a later step uses them (`bookingContext` in
`src/analysis/gaps.ts`, `requiredPlatforms` in `src/stack/select.ts`).

The rules that read a feature stand in ten modules in `src/analysis/features/`. A module imports only modules of the folder
that stand before it in this order:

```text
words, keywords, booking, payments, payment-on-site, selling, pages, capabilities, negation, refusals
```

`src/analysis/features.ts` is their public door: `normalizeFeatures` and `excludedCapabilities` stand there, and no other file
of `src/` outside the folder imports from it. A new rule goes into the module of its family.

`tests/import-boundaries.test.ts` refuses a loop, any import out of `src/knowledge/` and `src/input/`, and an import
against the order of the feature rules or around their door. It also holds the rules of the generator, `src/generator/`
([ADR-0005](adr/0005-project-generator.md)): it may import only `src/plan/` without `build.ts`, `src/knowledge/`,
`src/input/`, `src/report/`, `src/brief/` and `src/types.ts`, and only `src/cli.ts` and `src/index.ts` may import it.

## 2. Modules

| Module | Responsibility |
| --- | --- |
| `src/types.ts` | Shared domain contract (the domain types modules exchange; option and helper-result types stay in their own modules; see also Shared predicates below) and, re-exported from `src/knowledge/vocabulary.ts`, the value lists the schemas share (`PROJECT_TYPES`, `CAPABILITIES`, `WORKFLOW_PHASES`, `BUDGET_TIERS`, `CONTENT_READINESS`, `SITE_RUNTIMES`, `SITE_INDEXING`, `DESIGN_CHARACTERS`, and those of the pages: `PAGE_TYPES`, `PAGE_ACCESS`, `NAVIGATION_PLACES`, `BLOCK_KINDS`, `FORM_PURPOSES`, `FIELD_TYPES`) |
| `src/knowledge/` | What more than one step knows; imports nothing of the engine outside itself: the closed value lists (`vocabulary.ts`), the form, length and derivation of ids and slugs (`identifiers.ts`: `KEBAB_CASE_ID`, `MAX_SLUG_LENGTH`, `slugify`, `titleIds`), keyword matching over normalized text and the negators (`text.ts`), the trade phrases that name no function of a website when they are the whole feature (`other-uses.ts`: `isTradePhrase`), which one known name a text settles on (`names.ts`: `nameReader`), by which words, letters and scripts a text shows its language (`language-signs.ts`: `languageSigns`), which languages are spoken in the countries that the regions of an audience name (`regions.ts`: `regionLanguages`; a country with several has none, and what a region leaves out counts for nothing), known platforms and their ids (`platforms.ts`: `platformId`), known hosts, their ids and what they run (`hosting.ts`: `KNOWN_HOSTS`, `hostId`, `hostRuns`, `OWN_PLATFORM_HOSTS`), payment and booking providers and the ids of all providers (`providers.ts`), other known services (`services.ts`), what the trade of a client means (`industries.ts`: the character of the design, the topics that the plan asks the client to confirm in the gap `industry-requirements`, and the health note of `privacy-compliance`), the known subjects of pages with their names, addresses and terms, the blocks of each capability, the usual pages of each project type and the limits of a site (`pages.ts`), how a wish is read for the list of pages: the subject it names, what it refuses, whether it says more than its function (`page-wording.ts`), and what capabilities mean for the whole engine (`capabilities.ts`) |
| `src/input/` | Reading a text file that a user names (`text-file.ts`): a regular file only, a size limit, strict UTF-8, and the place of a JSON error without the text around it. The brief and the plan loader share it |
| `src/brief/` | Brief schema (`schema.ts`: text rules and size limits) and file loading (`load.ts`: the 1 MiB file cap, empty-file and load-failure messages) and the recognition of credentials (`credentials.ts`, see Credentials and private data below; the generator takes its known key formats out of the logs); the limits are listed in the [README](../../README.md) |
| `src/analysis/` | Feature normalization (EN/PL; `features.ts`, with its rules in the folder of the next row), classification, locale inference, profile, gap analysis (`gaps.ts`; `server-need` asks about a feature that a site without a server cannot offer), what the design starts from (`design.ts`), the list of pages (`pages.ts`: `settleRefusals`, `planSite`, `sitePageGaps`), a wish without the words that only say that it is one (`plain-wording.ts`), what a wish refuses and what is left of it (`refused-wishes.ts`: `readWish`; without the words about the languages of its page: `wishOf` in `page-languages.ts`), the languages of a single page (`page-languages.ts`: `pageLocales`), wishes that may ask for a language of the site and that no rule reads (`language-wishes.ts`: `openLanguageWishes`, for the question `locales`), who may see the site or a part of it and whether search engines may list it (`access.ts`: `readAccess`, `siteAccessGap`; the wordings in `access-wording.ts`, the password that a wish gives away in `password-value.ts`), the sentences of the notes and how a text is quoted (`prose.ts`) and, in `locale.ts`, the language of the brief (`briefLanguage`), what makes it doubtful (`languageDoubt`) and that of each wish (`wordingLanguages`) |
| `src/analysis/features/` | The rules that read a feature, by family: shared words and helpers (`words.ts`), the keywords of each capability (`keywords.ts`), booking (`booking.ts`), donations, vouchers, paid access and subscriptions (`payments.ts`), payment that needs no online provider (`payment-on-site.ts`), shops and orders (`selling.ts`), ordinary pages and bespoke functions (`pages.ts`), which capabilities a text names (`capabilities.ts`), how far a negation reaches (`negation.ts`) and plain refusals (`refusals.ts`) |
| `src/stack/` | Rule-based stack recommendation with rationale, alternatives and ids (`select.ts`); the hosting a client gives, read by the table of known hosts (`hosting.ts`) |
| `src/dependencies/` | Early detection of accounts, access, credentials, decisions and content needed |
| `src/workflows/` | Catalog schema + loader/validator, condition matcher, adaptive planner, lifecycle order (`lifecycle.ts`) |
| `src/integrations/` | Microsoft 365 client-document registry |
| `src/plan/` | Orchestration into a `ProjectPlan` and readiness verdict (`build.ts`); the plan's runtime schema `ProjectPlanSchema` (`schema.ts`) and its readers `readPlan` (`read.ts`, with the agreement of the pages in `site.ts`) and `verifyPlan` (`verify.ts`; all under Plan contract below); what a built site has of its plan (`completeness.ts`: `completenessOf`, under Generator below); the loader of a plan file (`load.ts`); the file `plan --out` writes (`file.ts`); project slug, digests of a brief and of a plan, and engine version (`identity.ts`) |
| `src/generator/` | The project generator (Generator below): the run from a plan to a project (`generate.ts`), the three scaffolds and what is known of their frameworks (`scaffold.ts`), the choice of a scaffold or the refusal (`stack.ts`), the files of a project from templates (`render.ts`), its colours and characters (`design/palette.ts`, `design/characters.ts`), `nexora.project.json` (`metadata.ts`), the formats of the harness result and of a run's result (`result.ts`), the closed list of limitations (`limitations.ts`) and the report (`report.ts`) |
| `src/generator/project/` | The isolated workspace of a generated project ([ADR-0006](adr/0006-project-isolation.md)): the projects folder and the place of a project (`root.ts`), a run that writes, checks, publishes and cleans up (`workspace.ts`), the programs of a project with their environment and redacted output (`child.ts`), and its Git repository (`git.ts`) |
| `src/report/` | Markdown rendering of a plan, and the escaping that every report uses |
| `src/cli.ts` | `nexora plan | generate | validate | workflows | documents` |
| `src/index.ts` | Re-exports the engine's API (types, `validateBrief`, `loadBriefFile`/`parseBrief`, the brief limit constants, `buildPlan`, `readPlan`, `verifyPlan`, `loadPlanFile`, `ProjectPlanSchema`, `projectSlug`, `digestBrief`, `digestPlan`, `ENGINE_VERSION`, `renderPlanMarkdown`, `generateProject` with the schemas of its result and metadata and its report, `loadCatalog`/`validateCatalog`, `planWorkflows`, the documents registry); the CLI calls the same functions directly; no package entry point yet |
| `src/quality/` | Graphify findings ledger (NEXORA-OP-1 §11): schema, key/exact-title matching, triage, evidence check (`npm run graphify:triage`, `npm run check:ledger`); registry tooling (`ledger-registry.ts`: recurrences, transition check `check:ledger -- --since`, `npm run ledger:lookup`, `npm run ledger:metrics`), which the merge gate does not import — repository tooling, not part of the planning engine |
| `src/github/` | Gated merge into `main` (NEXORA-OP-1 §2.5): pure readiness conditions (`merge-readiness.ts`) and the `npm run merge-pr` CLI that calls GitHub through `gh api` — repository tooling, not part of the planning engine |
| `templates/` | The files of the generated projects: `common/` for all, and for each framework `files/` and one folder per variant, `static/` and `server/`. They have their own packages, lockfiles and tool configuration, and are part of the engine's package |
| `workflows/catalog/` | Reusable workflow definitions (one YAML per workflow) |
| `integrations/microsoft365/` | Registry of the "Nexora documents" OneDrive folder |
| `scripts/check-policy.mjs` | Policy integrity, link and secret checks (CI) |
| `scripts/merge-pr.mjs` | Wrapper of `npm run merge-pr`: runs `main`'s gate (`src/github/merge-pr-cli.ts`) from a fresh checkout of `main` (NEXORA-OP-1 §2.5) |
| `scripts/machine-load.mjs` | `npm run machine`: how busy the machine is and whether another heavy task fits; reads only, needs Node.js alone |
| `scripts/run-task.mjs`, `scripts/machine-tasks.mjs` | `npm run task`: starts heavy npm scripts by priority and shares the machine between them ([below](#sharing-the-machine-between-heavy-tasks)) |
| `scripts/hooks/guard-git.mjs` | PreToolUse guard for NEXORA-OP-1 §3 — threat model, layers and limitations: [GUARD-RAILS](../quality/GUARD-RAILS.md) |

### Sharing the machine between heavy tasks

`npm run task -- [--priority high|normal|low] <script>` runs one of a closed list of npm scripts. Tasks of all checkouts and
sessions of a user on one computer know of each other through notes in `~/.cache/nexora/`; no program runs all the time.

- **Start:** the higher priority first, then who has waited longest. A task gets a part of the cores that its own and higher
  priorities and other programs leave; the test runner takes it as its number of workers. What lower priorities hold counts as
  free. Tasks of one priority that wait together share evenly.
- **While they run:** the operating system moves the power at every moment. Where all want the same cores, `high` gets about
  three times the time of `normal` and nine times that of `low`; what nobody else wants is free for each. On Linux this also holds
  between sessions, where the usual priority of a program alone has no effect; a program that the script starts in a session of
  its own gets the priority a few seconds later, unless that session has a lower one already. On Windows the more important task has
  the core and the other one what is left. A script that has started keeps its number of workers.
- **Memory** cannot be taken back, so a task of any priority waits until there is enough, or starts with fewer cores, and nobody
  behind it in the order overtakes. After five minutes it starts with one core all the same when no other task runs whose end
  could make room.
- **Learning:** the cores and the memory that a script needs are the highest of its last five successful runs with the same
  arguments. Before the first one they come from the table in `machine-tasks.mjs`. A run of a second or two teaches nothing. Only
  Linux says what programs that have ended used, so only there a script comes to want fewer cores.
- **Everyone has a turn:** a waiting task moves up by one priority every ten minutes, up to `high`, where the time of waiting
  decides. This changes the order, not the share.
- **The end:** when the command or its npm is ended, the script has ten seconds to clean up, and then nothing of it is left. What a
  script leaves running when it ends by itself is ended in the same way, as nobody would count it any more. Only a program that has
  left the group of the script in the last seconds before the end can be missed.
- **Limits:** no running script is paused, because its tests would run into their time limits. Scripts started without the command
  count as other programs. When the command itself is ended with SIGKILL, its script goes on. Where the system has no `ps`, or
  Windows no PowerShell, nothing is learned. There is code for macOS and Windows, but it has run on Linux only.

### Feature contract (`NormalizedFeature`)

Every free-text feature from the brief is normalized (EN + PL keywords; duplicates are dropped when their text is the
same after case and diacritics are normalized and every run of characters other than letters and digits, punctuation
and whitespace included, is collapsed: "Online shop", "Online shop." and "online-shop!" are one feature, "Blog" and
"Blog 2" are two; currency signs, "<", ">" and a "+" or "#" that ends a word count as text) into exactly one of four classes:

| Class | Fields | Delivered by |
| --- | --- | --- |
| Capability-backed | `capabilities` non-empty | Catalog workflows selected by those capabilities; `core-development` builds user accounts, search, galleries and file downloads (each a configure note), `deployment-preparation` sets up analytics, and several languages configure the workflows they concern |
| Standard page | `standardPage: true`, `custom: false` | `core-development` (listed in its "Standard pages" configure note). A page that shows data of an outside system ("Price list synced with our ERP") also gets an access dependency. A refused page ("No FAQ", "No shop, only a catalogue") keeps this mark until P12 (195), and "English only" has it too (176); neither gets a page or stands in the note, and the report shows the refused one as excluded |
| Custom | `custom: true` | A generated `custom-feature-*` workflow plus a `custom-features` gap |
| Excluded | `excluded: true`, no capabilities, `standardPage` and `custom` false | Nothing: all of its capability wording is negated ("No user accounts", "Bez newslettera"), or it has neither capabilities nor a standard page and every clause plainly refuses bespoke wording: a negator, the plain name of a function and at most a time or a courtesy ("No AI configurator", "Bez kalkulatora", "We don't want a price calculator for now"). A list of functions joined by "or", by "and" after a refusal in a sentence, or in Polish by the genitive refuses each of its things ("No blog, newsletter or live chat"). A refusal that says more or names no function ("We don't want the shop to be slow", "We don't want accounts, not counting staff", "No downtime", "Nie zmieniać adresów URL"), or a refusal in a sentence next to something wanted ("Loyalty cards, we don't want an app"), excludes nothing. One exception: a refused bespoke function with only another way beside it ("No app, only by phone") is excluded and asked about (`refused-features`); the report lists it as "excluded (negated in the brief)" |

Capabilities take precedence over standard pages and over bespoke functionality: a feature that names a calculator, a
configurator, AI or a dashboard is custom only when it names no capability. A feature that names a capability together
with a page or a plainly named bespoke function ("Booking with a 3D room configurator", "Contact form, about us and
pricing pages") is delivered by the workflows of its capability; the rest is not planned, and the
`feature-parts-unplanned` gap quotes the page, when it is a commonly listed one (about us, team, services, pricing, FAQ,
careers and the like) or, in most cases, stands in a list as one or two words and "page" ("Contact form, privacy policy
page"), or the function, "member profiles" and "profile członków" among them. The gap also quotes an AI assistant or an AI
chatbot (a plain chatbot is the live chat), a dashboard or the panel or portal of a group of people, a loyalty programme, a
job board and a widget; an app, a forum, a marketplace, an intranet, a directory or a notice board that stands in a list; and
legal texts, opening hours, contact details, delivery and returns, and job openings. In a feature that begins with the start page and
goes on to other things ("Homepage, shop, contact") it quotes the other known pages too, and each function that no feature of the brief brings. A part that another feature of the brief
asks for is not quoted (the panel or portal of a customer alone, without reports, when the brief has user accounts, and job
openings when it has a careers page or a job board, among them), nor one that is refused right behind its name ("Online shop,
mobile app not needed", "mobile app: no"), nor one that belongs to the capability:

- opening hours beside a contact form, a map or a search, and contact details when the brief has a contact form or a map, or
  beside user accounts, a booking or a search, which show or ask for those of somebody else;
- delivery and returns when the brief has a shop or payments, or beside user accounts, and a product directory beside a shop;
- a privacy or cookie policy when the site takes personal data: the plan then asks about the policy and drafts it;
- the dashboard of an analytics service, any dashboard of a content system that is not somebody else's or for reports, and
  the panel with which a blog, a shop or a booking is run, known by its name ("admin", "owner") or by what is done in it
  ("a dashboard to manage orders"); one for sellers, suppliers or customers is quoted, and one for sales and reports too,
  except beside analytics, where it is mostly the one of the service ("Google Analytics, sales dashboard");
- a panel or a portal that is the place to log in ("Employee portal with login"): the plan holds the login, not what else
  the portal is to show;
- the widget of the service that provides the capability.

The names are closed lists in Polish and English, and where a name stands decides whether it is wanted or only spoken of. So
apart from what the gaps below ask (`server-need`, `payment-unplanned`), nothing is asked about:

- other bespoke wording ("Blog, gift wrapping"), and a name that the lists do not have ("Rezerwacja wizyt, panel recepcji");
- "wirtualna asystentka" without "AI", which is a trade ("Rezerwacja wizyt, wirtualna asystentka");
- a dashboard, a panel or a widget in one phrase with the capability ("Booking dashboard for the staff", "Blog, news widget");
- an app, a forum or another thing of that list, contact details, delivery and returns behind "with", "for" and the like ("Blog
  with a forum"), and job openings there, except behind "with" beside a blog or a gallery ("Newsletter with vacancies");
- a legal text behind such a word beside a form, a newsletter, a chat or a search, where it is mostly the consent ("Contact
  form with terms and conditions"), and opening hours behind one beside a newsletter, a booking or a chat;
- a legal text beside downloads, and any of these texts and details, job openings among them, beside several languages or when
  a content system is said to be for them or to edit them ("PDF downloads, terms and conditions", "CMS for our staff, opening
  hours"); a job board or another bespoke function there is quoted;
- a dashboard, a panel, a portal, a loyalty programme or a job board right behind "integrated with", "connected to" and the
  like, which is a system that is there already ("Online shop integrated with the supplier portal"), unless "a" or "new"
  stands before it ("Online shop integrated with a loyalty programme");
- a legal text, or a name in the plural, behind the topic of a blog or a newsletter ("Blog about wine, privacy policy");
- what stands in brackets or behind a colon or a dash, unless the feature begins with a shop or user accounts ("Newsletter -
  loyalty programme"), and what goes on after a refusal without a comma ("Blog without comments and a job board").

The other way round, a few parts are quoted that nobody wants: a virtual assistant with whom a consultation is booked
("Booking of consultations with a virtual assistant"), a kind of work that a gallery shows, named behind "with" without
its noun ("Portfolio gallery with dashboard, app and website designs"), and the first of two things that one refusal behind
them refuses together ("Sklep, kalkulator i aplikacja mobilna niepotrzebne"), because the same words often want the first.

List what is wanted as a feature of its own. A system the feature connects ("integrated with our ERP") is an access
dependency; a portal or a loyalty programme that it connects gives none yet, so list that connection as a feature too. A
loyalty programme as the feature itself is custom; its rules or a page about it are a standard page.

The brief is also read for what the plan leaves out (`src/analysis/unplanned.ts`). These gaps only ask; they add nothing
to the plan: `unlisted-capabilities` (a shop, payments, user accounts or booking named only in the purpose or goal),
`notes-requirements` (notes that name a capability or a language of the site the plan lacks, or refuse a capability it
has or, in the bare form "No German version", a language; notes that ask for several languages in general are asked
about even when `project.locales` lists them), `wishes-language` (wishes in a language other than Polish and English, whose
functions are hardly recognized) and `must-use-unplanned` (`constraints.mustUse` entries the plan does not
settle on: named nowhere, only as one of several options, or only in a feature that a question repeats). So that a misread
feature never passes in silence,
`content-pages` names every standard page that has more than a usual page name and says that it is built as content alone;
`refused-features` names every feature read as refused that says more than the refusal ("Order without online payment", "No online payments, cash only", "No app, only by phone");
`start-page-parts` names what a feature puts on the start page and the plan has no block or page for ("Logos of clients on the homepage"), and is important when a function is among it;
`payment-unplanned` and `accounts-unplanned` ask about a feature that speaks of paying or of logging in while the plan has
no payments, or no user accounts, or, for a feature with another capability, has them only for its other features. A
refused shop answers neither question. The questions about what costs most name the features they were read from, so a
capability nobody wants is seen before anyone builds it: `payment-provider` and `booking-provider` (while no provider is
named), `product-catalog` and `account-access`. `server-need` asks about a feature that sounds like an application on a static
site, also where a gallery, a blog, a map, downloads or a search is planned for it. The report of a plan also lists the
topics of trades with rules of their own that the plan asks nothing about, which is no gap: a plan can be ready to start
with it.

`site-access` asks who may see the site as soon as a wish, the purpose or the notes close something, and names what is closed and how. One
password for all (`guests`) is planned unless the words speak of accounts, a login, staff, members and the like (`accounts`); it also stands in
place of accounts that the brief refuses ("Members only, no accounts"). What only may close something ("Parking for hotel guests only", "Portal
for dealers", "On a password until we open") closes nothing: it is planned open and asked about, and so is what the audience or the goal says. A
door that the client refuses ("The website must not be password protected") closes nothing either. "Everything except the home page for members
only" closes everything and asks which pages stay open. A wording that keeps the search engines away with two refusals in it may mean the
opposite, so it is followed and asked about. "We don't want the site to be hidden from Google" and "Do not block search engines" leave the site listed,
and no page, search or function is planned for them. One that may only say how it is today ("Our website is invisible on Google") leaves the site listed
and is asked about, in whatever field it stands.

**In doubt a page, a part or a site is closed and asked about.** So an offer beside the password ("Free coffee with the password …") spares nothing,
and "Private prices" (as against those of the public health service) or "Hidden pages of the town" are closed as well, although they are harmless:
P25 looks at such names again. One wording alone is read the other way: a wish that limits nothing but the entry to a place ("Wstęp tylko dla
członków", "Members-only club") leaves the site open and is asked about, as long as it names neither a site nor anything that a site holds, nor the people of a site: users,
subscribers and whoever is registered, authorised or logged in. "Website of a club for members only", "Film club for members only" and "Entry for
registered users only" close something.

A site or a thing on it that is locked, hidden or closed until the password is entered is closed, and so it is where the client refuses the login and
wants a password in its place. With two such words ("Hidden gallery locked until …") the gallery is closed and not the site. A code from an SMS, an
e-mail or a picture closes nothing, and no such rule closes what visitors do: booking, contact, order, search, newsletter, quiz, vote. "Nie mogą być widoczne
dla obcych" closes what its own clause names or directly follows ("Zdjęcia dzieci …"). Beside a shop or anything that visitors do it is a sentence about
privacy ("Sklep internetowy, dane klientów …"): the page stays open and is asked about, also where such a function stands in the same wish as photos
("Galeria zdjęć dzieci nie może być widoczna dla obcych, zapisy na zajęcia"). So does "Galeria sali, która nie jest dostępna …", which may speak of the hall.

A forum, a discussion board, a poll, a vote, a quiz or an order portal for some people stays a bespoke function beside their account, also when only
writing in it needs the login. Where nothing closes its page, that page is open to everybody: `site-access` says so and asks who it is for, and
`account-access` names the wish as well. A message board, a knowledge base or file sharing behind the password stays a function on the closed page.

A chat stands on a page of its own only where its own clause limits it to a group ("Live chat for logged in clients only") and nothing else is named
beside it. With a time, a day, a language or a number behind "only", or beside a booking, a contact form, a map, a shop, a site or a closed
gallery, it stays on every page, and the question names it.

The value of a password that a wish gives away becomes no title, address or id of a page where it is quoted or has digits. One or two plain words
behind the password count as one only on a page that a password closes, where the thing was named before it and the words name no group, thing, place
or time ("Gallery with the password …"); the usual documents, events and trips stay, and so does a word in small letters behind "a password". The question
then says that the name was shortened. Behind a colon ("Dokumenty za hasłem: Kalina") or in
brackets a plain word may be the thing, so it stays in the title. "Pod hasłem" brings in a motto or a password: its words stay in the title, and
such photos or documents are closed only where nothing follows or the wish says for which group they are. Behind a colon or a comma it is a motto
("Album pod hasłem: Polska na rowerze"), which closes nothing and is asked about. "Na hasło" closes the thing directly before it, and photos, films, documents,
files, results and lists of people also from further away ("Zdjęcia dzieci z przedszkola na hasło"); beside a shop, an offer, an advertisement, a print, a photo studio
or a contest ("Sesje zdjęciowe na hasło LATO") it is asked about. Two wishes that only such a value tells
apart are numbered. Where the question names a feature, `accounts-unplanned`, `refused-features` and `content-pages` do not name it again.

Two more gaps of `src/analysis/gaps.ts` ask about what the engine only assumes: `industry-requirements` (the topics that the
client has to confirm because of the trade, without saying what a law asks) and `design-character` (which character was
chosen, why, and the other four).

### Plan contract (`ProjectPlan`)

The plan, as `buildPlan` returns it and `nexora plan --format json` writes it, is the interface to whatever executes it.
Its type is `ProjectPlan` (`src/types.ts`) and its runtime schema is `ProjectPlanSchema` (`src/plan/schema.ts`, exported
from `src/index.ts`); the typecheck fails when the two differ. CI's smoke step parses every example plan of the built CLI
with it. The schema checks the structure of the plan, not the agreement between its parts, which `buildPlan` guarantees
with the bundled catalog (with an injected one that lacks a bundled workflow, a dependency can be needed by a workflow
that is not planned; `readPlan` refuses that plan). `readPlan`
(`src/plan/read.ts`, exported from `src/index.ts`) reads a plan to show or inspect it: it checks the schema,
`briefDigest` against the embedded brief and the agreement below, and lists what is wrong:

- readiness and the blocking questions against the gaps;
- the project (name, purpose, slug) against the brief;
- unique ids, every reference to a planned workflow or a listed client document, and the workflow order;
- each feature in exactly one class, its capabilities in the profile, and one generated workflow per custom feature;
- the project type and the existing site, which the classification and the profile both give;
- the pages (`src/plan/site.ts`): each wanted feature and each capability is delivered and no refused feature is, each page has
  every language, or only those that its wishes give it while the question `page-languages` names it, and an address of its own that is not reserved, and parents, forms, needs and sources exist;
- who may see the pages (also `site.ts`): `profile.access` is the strictest of all pages, a page that is not public needs a server and a public
  page that lets people in, legal pages are public, an entry has the access of its list, and `indexing` is `refused` when the start page is not public;
- that no text of the brief is recognized as a credential.

It compares nothing else, so it accepts an edit that keeps the parts in agreement: another stack, another title of a page, an
assumption or a dependency edited, or a blocking gap removed together with its question, which turns a blocked plan into a ready one.

**A program that builds from a plan therefore reads it with `verifyPlan`** (`src/plan/verify.ts`, exported from
`src/index.ts`). It compares the version of the engine first, so a plan of an older engine is refused with its version and not
with a field that it lacks. Then it runs `readPlan`, plans the embedded brief again with the recorded planning date, compares every field
and returns the plan it made itself, never the file's. It refuses, with the names of the fields that differ:

- an edited plan, whatever was edited. Two edits are not refused: a planning date that alters nothing else in
  the plan is taken as it stands, and a field that the schema does not know, outside the brief, is left out;
- a plan of another `engineVersion`;
- a plan whose brief `validateBrief` refuses;
- a plan made with other rules, another catalog or another document registry, also of the same `engineVersion`, so a plan
  made before such a change is out of date.

The answer is the same each time: plan the brief again. A refused plan is not repaired. `verifyPlan` does not show who
edited a plan, because whoever can edit the brief can plan it. A blocked plan passes, as it is a true one: the program
checks `readiness` and builds nothing from a plan that is `blocked`. The generator (below) calls `verifyPlan` directly
before it writes, so nothing stands between the check and the use.

`loadPlanFile` (`src/plan/load.ts`) does this for a file: it reads a regular file of at most 16 MiB as UTF-8 JSON and lists at
most 20 problems of at most 500 characters. A syntax error is named by its place, without the text, which holds the client's
brief; other problems name fields and ids, and the id of a custom feature is made of the client's words. A key that occurs
twice in the file is harmless: the last value is the one checked, and the plan returned is the engine's own in any case.

Each planned workflow names what its execution needs: the `agents` and `skills` that execute it and the `outputs` it
delivers, next to its steps, validation and dependencies. A catalog workflow has those of its catalog entry; a generated
one (`custom-feature-*`, `standard-pages`) has those of one constant, `GENERATED_WORKFLOW_DEFAULTS`
(`src/workflows/planner.ts`). The Markdown report lists them under each workflow.

The plan records what it was made from and which project it belongs to:

| Field | Content |
| --- | --- |
| `engineVersion` | Version of the engine package (`ENGINE_VERSION`, equal to `package.json`). It is not raised for each rule change, so two commits with the same version can plan differently |
| `planningDate` | The date the deadline was checked against (`today`, `--today`); `null` when the caller gave none |
| `project.slug` | The project's stable id: the brief's optional `project.slug`, otherwise derived from the name ("Piekarnia Złoty Kłos" gives `piekarnia-zloty-klos`; `project` when no letter or digit of the name can be kept; `con-project` for "Con", as OneDrive and Windows reserve `con`, `prn`, `aux`, `nul`, `com0`-`com9` and `lpt0`-`lpt9`, which the brief's own slug may not be). It names the working folder `out/projects/<slug>/`, the project's repository `~/nexora-projects/<slug>/` and `Clients/<project>/` in Microsoft 365. Planning does not check that it is unique; the generator refuses a slug that is in use. When two projects would share it, one brief sets `project.slug` |
| `brief` | The validated brief, whole, so nothing of it is lost (audience, deadline, business, notes) |
| `briefDigest` | SHA-256 of the brief's canonical JSON (keys sorted, no whitespace): `digestBrief` of a validated brief gives the same value unless the brief was edited. Compute it on `brief` as read, not after `ProjectPlanSchema` of another engine version, which drops brief fields it does not know (`readPlan` does so) |

The stack and the providers have ids for programs, next to the texts for people (NX-AUD-030, NX-AUD-096). A program
never reads a platform out of a text:

| Field | Content |
| --- | --- |
| `stack.frameworkId` | The site framework (`astro`, `next-js`, `sveltekit`); also a server framework or a CMS when the site is built in it alone (`django`, `wordpress`). `null` when the client's text names no framework the engine knows ("TYPO3", "TypeScript and Tailwind CSS") or is not plain: a program then builds nothing and asks for the framework |
| `stack.backendId` | The server framework behind a separate front end (`django` in "Astro with Django") |
| `stack.cmsId` | The CMS or site builder the brief settles on, or the framework that is itself the CMS (`wordpress`); of alternatives in `constraints.preferredStack` the first, as for the framework (NX-AUD-093). `null` without one, for several in `constraints.mustUse`, and while the plan only recommends some, also the one option left ("No Keystatic"). A CMS that `constraints.mustUse` requires has its id also where the plan still lists it among its options and asks how it is used |
| `stack.commerceId` | The commerce platform the brief settles on; the first of alternatives and `null` as for `stack.cmsId` |
| `stack.hostingId` | The host (`vercel`) or kind of hosting (`vps`) the client gives; `null` when the rules only recommend, and for an unknown host ("home.pl"), several ("VPS with S3") or a text that says more ("GitHub Pages for now"). Only `constraints.hosting` and `constraints.mustUse` are read, not a host in `constraints.preferredStack` |
| `stack.runtime` | `static` when the site can be delivered as files, `server` when it needs a server or serverless functions (`isDynamicProfile`, or a server framework). With a `null` `frameworkId`, `static` is only what the brief asks for: the framework may need a server |
| `dependencies[].providerId` | The one provider that every entry quoted in the `reason` settles on (`przelewy24`); `null` for none, several ("Stripe / PayU"), an unknown one, an entry that says more ("anything but Stripe", "Stripe for now", "e.g. Stripe"), and for a dependency without a provider |

`hostingId` and `providerId` are readings of free text, both by `nameReader` (`src/knowledge/names.ts`): it takes the known
names out of the words of the text and settles only when they are one name, every other word is in a short closed list of
harmless words ("via", "our", "payments", "free plan") and there is no question mark or slash. A word that no list has leaves
the text open, so an unusual wording costs a question and never gives a wrong id. The order of the words is not read: a word
that turns the meaning round in some combination ("from", "for", "current", "domain") must not be added. What such a text
shows in everyday use may be a spelling of its own instead ("AWS S3", "own VPS"). `null` means "not settled", not "none
wanted", and the integration step confirms the provider with the client before it is used, as the deployment step confirms
the hosting. The lists are in `src/stack/hosting.ts` and `src/dependencies/services.ts`, the wordings that need them in
`tests/fixtures/hosting-and-provider-wordings.yaml`.

The design has two closed values ([ADR-0008](adr/0008-design-system-of-a-project.md)), and no program reads a look out of
`business.brandContext`. The generator writes `src/design/brand.css` and `favicon.svg` of the project from them.

| Field | Content |
| --- | --- |
| `design.character` | One of `DESIGN_CHARACTERS`: `calm`, `warm`, `editorial`, `bold`, `practical`. The brief's `design.character`, otherwise by `business.industry` for `marketing-site` and `modernization` (`src/knowledge/industries.ts`), and else by the project type (`designCharacter`, `src/analysis/design.ts`) |
| `design.primaryColor` | The main colour of the brand as `#rrggbb` in lower case, from the brief's `design.primaryColor`; `null` when the brief gives none: the gap `brand-colors` then asks for it (`important` when the client has brand guidelines), and the design starts from the default colours of its character |

The pages stand in `site` ([ADR-0009](adr/0009-pages-of-a-generated-project.md)). The report shows them in the section "Pages", so the
client approves them with the plan. The generator writes them into the project as data; what stands on them comes with the further steps of
[Stage II Part III](../roadmap/stage-2/PART-III.md#pull-request-sequence), and until then a notice stands in its place and the result of a run says so.

| Field | Content |
| --- | --- |
| `site.pages` | In the order of the navigation. Each has an id, a closed `type`, an open `topic` or `null`, its `parent`, its place in the `navigation`, its `access` (`public`, `guests` or `accounts`), its `sources`, its `blocks` and one entry in `versions` for each language that it exists in: address and title. These are all languages of the site, unless the client's wish gives the page only some; the start page and the legal pages always have all. A `null` title is one that the engine does not know |
| `profile.access`, `profile.indexing` | The strictest `access` of all pages, and `refused` when search engines are not to list the site: by the client's wish, or because the start page is not public. The workflow conditions `restricted` and `indexed` read them. A project tells search engines to leave such pages out (`noindex`). Until their protection is built (P23a and P23b in the Part document), a page that is not public is closed to everybody: its server answers with the status 403, and the result of the run names such pages in a warning and a limitation |
| `site.everywhere` | The blocks that stand on every page: live chat, analytics, the editing of content, the choice of the language, and wishes about the whole site, such as "Responsive design", "Cookie banner" or "No animations" |
| `site.forms` | Each form with its `purpose` and its fields, so the client approves what is asked of a visitor |

An id is the kebab-case form of the name in `KNOWN_PLATFORMS`, `FRAMEWORK_PROFILES`, `KNOWN_HOSTS` or of the provider's
keyword, so there is no second list; `tests/stack-ids.test.ts` pins them. The schema takes any kebab-case id: a platform
added later is no new value of a closed list and does not raise `schemaVersion`, so a reader must expect an id it does not
know.

The Markdown report shows the slug, the planning date and the engine version, but not the embedded brief: of the notes it
says only that there are some and what they are read for, because they are where a client writes a private remark. As the JSON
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

### Generator

`nexora generate <plan.json>` (`generateProject`, `src/generator/generate.ts`) makes a project from a plan. It decides nothing
that the plan has decided ([ADR-0005](adr/0005-project-generator.md)).

1. `loadPlanFile` reads the file and `verifyPlan` plans the embedded brief again and compares.
2. `resolveStack` finds the scaffold, or refuses the plan (below).
3. The Node.js version, Git, the projects folder and the place of the project are checked, `renderScaffold` makes the files
   in memory, and their paths are checked as the workspace checks them. **A dry run ends here; nothing was written.**
4. In a temporary folder: write the files, `git init` with the hooks, `git add`, check that Git ignores `.env` and none of the
   files, `npm ci`.
5. `npm run verify`, without network settings, and its result in `.harness/result.json`. The checks have 10 minutes, and 1.5 seconds more for each
   page in each language and 10 seconds for each language (`harnessLimit`).
   Then `completenessOf` holds what the check `pages` found to the plan. Where something of the plan is missing, the run ends here (`pages-incomplete`).
6. Remove `.git`, which the checks could write to, and compare the generated files with what they were: their size, their
   executable bit and their bytes, whose line ends Git may even out. Only then make and stage the repository again and compare
   the ids of the two trees: Git would wait for a pipe in the place of a file it reads. Commit, check that no file is left
   over, also none that Git does not list (one named `.git` in a folder, a pipe, a socket), and move the project to its place
   in one step. The engine starts the Git it found before the install, without hooks, and only the `.gitignore` in the root of
   the project says what may be left: the checks could have replaced the first, or added to the others.

`resolveStack` reads only ids and closed values of the plan. The first reason that applies refuses it:

| Code | When |
| --- | --- |
| `plan-blocked` | `readiness` is `blocked`; the result lists the blocking questions |
| `framework-unrecognized` | `frameworkId` is `null` |
| `backend-unsupported` | There is a `backendId`: no scaffold has a separate back end |
| `framework-unsupported` | No scaffold has the `frameworkId`; another framework is never taken instead |
| `runtime-unsupported` | The scaffold has no variant for `runtime` |
| `hosting-incompatible` | The site needs a server and the `hostingId` is that of a host that certainly runs none (`hostRuns` says `no`: GitHub Pages, GitLab Pages, Amazon S3, static hosting), also where the `hosting-conflict` gap of the plan only asks. The result gives the question of that gap. Where the gap blocks, `plan-blocked` comes first, with the same question |

Any other hosting lets the project be made, and the result says what is known of it:

| Hosting | When | Shown as |
| --- | --- | --- |
| `compatible` | The engine knows the host, and it runs the project as it is built | — |
| `adapter-needed` | A site with a server on Vercel, Netlify or Cloudflare, which run no plain Node.js server: the adapter of the framework has to be exchanged before the deployment. Where the framework needs none, its scaffold says so (`runsAsBuiltOn`) | limitation |
| `unknown` | The brief gives a text that settles on no host the engine knows ("home.pl", "Vercel or Netlify"), and the site is static; not with a CMS that also hosts sites (next row but one) | limitation |
| `not-chosen` | The brief gives no hosting | limitation |
| `unconfirmed` | The hosting may not run the server the site needs, the brief does not settle on one for it, or it names a platform that only hosts what is built in it ("Wix"). Also any text that settles on no known host when the CMS belongs to such a platform (Wix, Webflow, Squarespace, or WordPress for WordPress.com): the plan then does not ask, and its ids do not say which hosting is meant | warning |

The answer does not depend on the machine: the Node.js version (24, from 24.16 on) and Git are looked at only afterwards.

**A scaffold** (`SCAFFOLDS` in `src/generator/scaffold.ts`) is an id, a version and lists of template folders, of which a
later one wins. Every file in these folders goes into every project, so a test compares them with what Git tracks.

| Scaffold | Static site | Site with a server | Hosts with a platform of their own that run its server as it is built |
| --- | --- | --- | --- |
| `astro` | Files in `dist/` | `@astrojs/node`, standalone | None: another adapter is needed |
| `next-js` | Export to `out/` | `next build` without an adapter | Vercel, Netlify |
| `sveltekit` | `@sveltejs/adapter-static` | `@sveltejs/adapter-node` | None: another adapter is needed |

A change of a template, or of a package in one, needs a new `version` of each scaffold that uses it; `common/` belongs to all
three. `tests/scaffolds.test.ts` keeps a digest of the templates of each version and says what to do. The same test renders every example
plan without installing it. `npm run check:projects` (`tests/example-projects.ts`; CI job `generated-projects`) makes the
projects for real: of every example brief and of three briefs of its own: for the variants no example selects (Next.js static,
SvelteKit with a server), and an intranet, which is closed as a whole (Astro with a server; `tests/example-briefs.ts`). `--framework` and `--runtime` choose a variant, and CI has a part for each of the six. It wants the install and every check passed, one commit, a clean Git status and no path of the
engine in the project, and it installs and checks a clone of one project per variant. In the clone it then plants the mistakes
of `tests/planted/`, four of them in looks of components that no page uses, builds once more, and wants the check `design` to
report each of them once and nothing else. It also puts the pages of a brief of its own into the clone, once as they are and once with the defects
of `tests/planted/pages/`: a page is missing in the site, and another one also in `nexora.project.json`; an address is another one; a block, a form, a connection, a language
and, with a server, the route for requests are missing; the titles of two pages and of two blocks are changed over, nothing leads to a page, three blocks are hidden, empty or hidden by the styles, a public page has `noindex` and, with a server, a closed one has none. The checks `pages` and `responsive` and the comparison with the plan have to report each one exactly once, and nothing of the whole site. Then it builds a site that search engines may not list, with a server one whose start page is closed (`tests/planted/closed.ts`). That one is looked at opened and closed, in every way in which the framework asks for a page, and once more without the guard in `view.ts`: the harness has to find that. Outside CI the browser of the clone shows text in `system-ui` in
a wide font (DejaVu Sans, on Linux where it is installed), as the machines of GitHub do, so that what does not fit there shows
before the push. Text with other fonts, such as all text of the character `editorial`, keeps them.

The same few files change in every project (`src/generator/render.ts`): the name in `package.json` and `package-lock.json`, the
name and languages in `src/site.ts`, `{{name}}` and `{{slug}}` in `README.md`, and in `.github/workflows/ci.yml` the minutes that the install and the checks
of so many pages may take (`ciMinutes`); and only with pages that are not for everybody, the name of the variable for a
trial (below) in `src/env.ts` and `.env.example`. The name is the client's text, so it reaches
code only as a JSON string and the README only escaped. Every other file that the generator writes is new (`brand.css`, the favicon,
`src/structure/pages.ts`, `nexora.project.json`), and a template with the path of one is refused. Three files have another name in the templates: `_gitignore`, `_npmrc`
and `_eslint.config.js`.

**The look** of a project stands in `src/design/`, the same way for every framework. `tokens.css` (spacing, widths, line
heights, the forms of pictures, the width of a line) and `design.css` (styles of plain elements, of a `Prose` text, of
the arrow of a list that opens, of a checkbox and of a picture in its box) are templates in `common/`. `brand.css` is in
no template: `brandCss` writes it for each project from the closed values of `design` in the plan, never from a text of
the brief. `CHARACTERS` (`src/generator/design/characters.ts`) gives each character its fonts, text sizes, corners, the
tint of its greys and a default main colour; `makePalette` (`palette.ts`) makes the colour of each role from the client's main colour or that
default. On the pages the client's colour is never changed where it fills an area. The text on it is white, dark or
black, and its shade for borders is darkened only as far as WCAG 2.2 AA asks. `ALWAYS_READABLE` names the pairs of
colours that are readable for every main colour; a test tries a grid of 4096 with the tint of every character
(`PALETTE_STEP=5 npx vitest run tests/project-design.test.ts` tries 140 608), and another holds the looks of the
components to these pairs, in each state such as hover. It leaves out decorative lines, the edge of a disabled control
and, on a section in the main colour, the edges of parts whose text says what they are. `tests/design.test.ts` of a
project holds its own files to the same pairs,
also after somebody has changed them. The check `design` of the harness
([ADR-0007](adr/0007-minimal-quality-harness.md)) reads the built pages and the catalogue of the components, and refuses
every visual value that comes from neither `tokens.css` nor `brand.css`. The favicon is in no template either:
`faviconSvg` writes it into the folder of the files that are served as they are (`publicFolder` of the scaffold), in the
shade of the main colour with the same contrast on light and dark browser tabs (`shadeForTabs`), about 2.8:1, which is
as much as one colour can have on both. The digest of a scaffold covers `brand.css` and the favicon too, so a change of
the palette or of a character needs a new `version` of all three. A template folder is not a project by itself: only the
generator adds `brand.css`, which `design.css` imports.

**The components** stand in `src/components/` of a project (SvelteKit: `src/lib/components/`): 25 of them, with the same
names, properties and HTML in each framework, and `Field`, the inner frame of `Input`, `Textarea`, `Select` and `FileField`. What they share is in
`common/`: classes (`src/design/classes.ts`), properties (`props.ts`), what the fields have in common (`field.ts`) and the
attributes of a picture (`picture.ts`), which stops the build at a picture without an address or a size, or without a text
that does not say that it is decoration. A picture that the page does not have yet is a box with a text and `data-missing-asset`,
never an `<img>`; one without an id or a text stops the build, too. `table.ts` stops it at a table without a caption, a name of a column
or row, a text for its empty cells or the address of a link, `pagination.ts` at a page that the list does not have, and `field.ts` at a field for files that does not
say what it takes and at a free choice that has the value of another one, or a field with the name or id of the group.
`tests/components.test.ts` gives the expected HTML of each one, with the names of its looks, and holds the components on
disk, in this contract and in `tests/catalogue.ts` to the same set; only `tests/render.ts` differs per framework. The
test writes the catalogue, every component in every look, to `.harness/catalogue/`. There the check `responsive` shows
it in the styles of the built site (`harness/catalogue.ts`), measures it like a page, wants everything in it to be
visible and no text or field to be cut off by its box, and keeps the pictures; no built file holds it.
It opens every page at the four widths of the workflow `responsive-implementation` and, with text of twice its size, at 320 px
(WCAG 2.2, 1.4.4 and 1.4.10): the browser's own text size is set there, so the breakpoints change with it, as for a visitor. Of that view
there is no picture.
Every page gets a tab of its own at each width, which is closed after it. The check `design` reads the catalogue, too,
so a look that no page uses is held to the design system as well. The frame, the pages and the page for unknown addresses are built
from the components. `npm run check:projects` plants mistakes in the components of a clone of each variant and wants
exactly those reported, and the types have to refuse a class, a style, the browser's names of a first value and a picture
without a text, a group of checkboxes that has to be answered and a file that the page chooses. It also builds pages of its own and tries in a browser what no unit test runs: in every framework that without scripts the
header, the labels and the heading of the page show their texts, the menu opens, a link leads on and the start page of
the project shows its heading, that a link of the menu closes it, also one to a part of the same page, that the header with everything it can
hold works with the keyboard and on a phone (`tests/planted/header.ts`), that the way up to the start page is right on a site with pages below others, also
from right to left (`tests/planted/trail.ts`), and for
SvelteKit and Next.js what a form with every kind of field that has a first value holds when it is filled in early, sent or reset, or gets other
values or options.

**The pages** are data ([ADR-0009](adr/0009-pages-of-a-generated-project.md), decision 3). `structureFile` (`src/generator/structure.ts`) writes the `site` of
the plan into `src/structure/pages.ts` as JSON in a TypeScript file, with the runtime, whether it is a site of one page and whether search engines may list it. The titles in it can be the client's text; nothing
else of the brief is there. Tailwind makes a rule of every word that could be a class, such as "border-3", the address of a page called "Border 3", so `design.css`
tells it to leave out `src/structure/` and `src/site.ts`, and a test wants that of every file with words of the client. What reads it stands beside it and is the same for every framework:

| File | Content |
| --- | --- |
| `types.ts` | The type of the data; `tests/project-structure.test.ts` here holds its closed lists to those of the plan |
| `addresses.ts` | The address of each page and entry, the same page in other languages, which pages the server makes for each request. `placesOf` stops at two pages with one address, and `requestedAddress` reads the path of a request, in which letters can be encoded |
| `navigation.ts` | Header (seven entries at most, and the languages: up to three by name, for more of them one entry that leads to the list in the footer), footer, choice of the language, the pages above and below. The way up to the start page (`trail`) stands above the heading of each page below another one. A public page names of a closed one only the title, so there the header leaves out the parts of a closed start page |
| `words.ts` | The words of the interface in Polish, English and German; every other language gets the English ones with their `lang` and `dir` |
| `access.ts` | `mayBeShown`: whether the server may show a page. Everything but `public` is closed, as nothing lets single visitors in yet |
| `view.ts` | Everything that a page shows, as plain data: title, frame, whether search engines have to leave it out (`head.noindex`), and for each block its title and the notice in its place. `blockStates` says of each closed kind of block whether it is built, and a test names those that are not |

A framework adds its routes, its layout and one renderer (`src/blocks/`, in SvelteKit `src/lib/blocks/`), which take such a view and know no plan. One catch-all route
builds the pages in advance. With a server a second one makes those for each request that are not public or show what became of a payment, and no cache keeps them. An unknown address on a server gets
the status 404 and the page in the language of its first part. A static host has one file for all of them, so that page speaks every language of the site; with Astro
and Next.js the address of a missing file gets it on a server, too. In Next.js `src/proxy.ts` gives the status, so a page that somebody adds in a folder of its own has to
be named there.

**A page that is not public is closed until its protection is built** (P23a, P23b). `viewFor` (`view.ts`) asks `mayBeShown` at the one place where a server makes a view, so it counts for every way in which the framework asks
for a page: also for the data that a link gets in place of a document, and for an address with encoded letters. A closed page has the status 403, `private, no-store` and `noindex`, and says in the language of its address that it is not open
yet. It names no block, form or part of the page; its title stands only in the navigation, as on every other page. In Next.js `src/proxy.ts` gives the status and asks the same function. In SvelteKit the
answer to `__data.json` has the status 200, as the framework gives it for every error, and holds the status 403 and the closed view. Only the variable `OPEN_CLOSED_PAGES` with the one value `only-on-this-computer` opens these pages,
for a look on the computer of a developer, and the server says so once in its log. The generator writes its name into `src/env.ts` and `.env.example` of a project with such pages, and of no other. The harness sets it
to look at the pages as planned; then the check `pages` starts a second server without it (`harness/closed.ts`), asks for each of them again, and fails when one has another status than 403, may be kept or listed, or names a block or shows the title of one.

A block that is not built, or has no content yet, is a section with the id of the block and a `Notice` with `data-unfinished`: `no-content`, `not-built` or `unsupported`, with the id of its form in `data-form`. `data-needs` names what a block does not work without, by the ids of the plan.
`nexora.project.json` (version 2) holds the pages by their ids, types, access, addresses and blocks, each block with its form and its needs, and says whether a link
has to lead to the page and whether search engines may list the site, all without a title. It is written from the plan and read by no route: the check `pages` of the project holds the built site to it.

**The header** (`Header`) takes the name with the way home, a logo, the entries, one action and the languages. The entry of the page itself has `aria-current="page"`, the one above it
`aria-current="true"`. Text in another language than the page has its own `lang` and `dir`. On a small screen a `<details>` opens the list and the languages together, without a script; the action is always seen. No page
fills the logo and the action yet: they come with the client's files (P14) and with the way to the main outcome (P17).
`tests/structure.test.ts`, `tests/view.test.ts` and `tests/pages.test.*` of a project try the functions with languages of their own, and every page of the site in its frame.

**No other server** is needed for the checks `responsive` and `design`: the browser refuses what a page asks one for. A
WebSocket of a page is closed at once. Only a redirect from the site itself is followed, and what a Worker asks for can
get through; the WebSockets of one and what a SharedWorker asks for mostly do. For a page that is no error, as a site
can need a map or a film. In the styles of a page it is one: `design` reports each address of another server in a rule
or a `style` attribute, also for a state such as hover, a font or print. The site's own address counts as such for both
checks once a page gives it itself in `<link rel="canonical">`, but not that of a stylesheet, which neither can read
there. A page that sends its visitor on at once with a `<meta>`, as a redirect of Astro with the status 301 does, is
no page that a visitor sees: both checks wait until the browser has left it, for 10 seconds at most, and read the page
behind it. Without a status Astro shows its own page for two seconds, and the checks read that one. A page whose
script sends its visitor to another server at once is not read; when no page is left, or the script
leads to the same page elsewhere, `design` fails. For the catalogue `responsive` reports each address that is asked for
once, also one that only the `<head>` or the styles of the start page bring. The policy of the catalogue refuses scripts
before they are asked for, so a foreign script is not reported. That policy does not reach into a frame with a page of
the site: there a foreign script is refused only when it is asked for, and goes unreported, as does what loads late.

**What nobody sees is not there.** The check `pages` reports a block or a form with the attribute `hidden` on it or around it, a block without a text, picture, field or frame, and a notice in place of a form
whose block does not say that it is unfinished; none of them counts as complete. A link in an element with the attribute `hidden` is no way to a page, unless a button, a tab, a menu item or a link with `aria-expanded` that can be seen and used opens that
element (`aria-controls`, `popovertarget`) or React moves it into the page while it loads (`id="S:0"`). The content of a `<template>` counts only as a shadow root (`shadowrootmode`). Where only such a hidden link leads to a page, the line says so. What only the styles hide is seen in a browser: `responsive` gets the ids of the blocks of each planned page and reports one of
which nothing is drawn at a width, also after everything was opened that a visitor can open. A static site has no status for a redirect, so a page with a refresh of 0 seconds counts as one.

**The comparison with the plan** (`completenessOf`, `src/plan/completeness.ts`) is pure and imports only the plan's types and `src/knowledge/`. It reads what the check
`pages` found and the plan, and no file of the project. A page in a language, a block, a form or a connection of the plan that is not there, a page in another language, another heading of a page or of a block than the title of the
plan, and a page that has to be linked and is not, are problems and end the run. A page does not repeat its own heading above a block of the same title, so such a block is not asked for one. A form that is
only a notice counts as not built, also in a block that seems to be complete. A page or form that the plan does not have is a warning. What is there and open (`openIn`) keeps the
status at `generated-with-warnings`. The title of the start page's introduction is a sentence of the client that no plan holds, so **no plan reaches `generated` yet**; P11 has to say where the
comparison takes that sentence from.

**A project counts as made** only when the install passed, the harness wrote a result with each of its checks exactly once,
all of them passed, the site has what the plan asks for, the exit code agrees, and no file was changed or left over (`files-changed`). A missing or malformed
result is a failure; the problem then says how the checks ended and has the last lines of their output. The details of a
failed check are the last lines of its redacted log, or what the harness says where the check has no log or its last lines are
longer than what is kept of it. They are redacted as one text, as a private key covers several lines. The engine follows no
link in what the checks wrote, refuses a result of more than 16 MiB (that of a site with 492 page versions had 324 kB) and keeps at most the last 256 KiB of each log. A result
does not contradict itself: its schema ties the status to the other fields, the findings to the check `project`, and the passed tests to all of them.

**The result** (`GenerationResultSchema`; `--format json`, and `result.json` next to the logs) holds a status, the plan's
digest, the stack with the judgement of the hosting, the scaffold, the design, the place, the files, the commit, each check with
its time, details and log, the number of unit tests, the findings of the check `project` by kind, the names of the development secrets, the problem, warnings and limitations.
Six places say what the site has of its plan, each `null` until the comparison has run: `pages`, `capabilities` (with the kind of evidence for each), `integrations`, `assets`, `content` and `locales`.
A limitation has an id of a closed list, what it means for the site, a severity, what becomes of it, the Part or Stage that builds it, and the ids of the plan that it is about. `design` holds the
character, the client's main colour or `null`, and at most two notes on what became of that colour; without one the report says
that the client has to approve the default colours. Its `schemaVersion` follows the policy of the plan contract (§2): a field added
within a version does not raise it, and an older result without that field is refused with its path. The ids of the checks are a
closed list, so a new check raises it, in this result and in that of the harness (`HarnessResultSchema`): both have version 3
since the check `pages`. The engine reads only the result of its own run. The statuses:

| Status | Meaning | Exit code |
| --- | --- | --- |
| `generated` | The project is in its place, every check passed, and nothing of the plan is open | 0 |
| `generated-with-warnings` | The same, but something of the plan is there and still open, or there is a warning. The report names it | 0 |
| `would-generate` | A dry run met nothing that stops it. No check has run | 0 |
| `blocked` | The plan is blocked or its stack is refused. Nothing was written | 2 |
| `failed` | Anything else: an invalid plan, a place that is taken, a failed check, a page or block of the plan that is missing, a stop. No project was made | 1 |

`nexora.project.json` (`ProjectMetadataSchema`) stands in the project and is committed: its name, languages, framework and
scaffold with their versions, the ids of the stack, the digest of the plan and the engine version. Neither file holds the
brief, its notes or a secret value. The result of a refused plan can hold the plan's questions, which quote the brief; it is
only printed, never saved. Of the custom features, whose names are the client's text, the limitations give only the number, and of
something the client requires and the plan has not settled (`must-use-unplanned`) only that there is such a thing. With a site
builder as the CMS they say that it is still open whether the site is built in it instead of this project.

### Credentials and private data

**The rule:** a password, key or token is never part of a brief. The plan embeds the whole brief, the report quotes most of
its fields, and both are kept and passed on, so replacing it in one output would not be enough.

| Boundary | What happens |
| --- | --- |
| Brief | `validateBrief` checks every text of a brief (`src/brief/credentials.ts`) and refuses it with the field and the line, never with the text. `parseBrief` also checks the comments of a YAML file, which are in no field but stay in the file. Nothing is planned or written |
| Plan | `buildPlan` validates the brief again; `readPlan` and `verifyPlan` refuse a plan whose brief holds one |
| Messages | No message quotes a refused value, an unknown field that does not look like a field name, or the line of a syntax error; they name the place |
| Report | It does not repeat the notes, and it leaves the query out of the address of the existing website |
| Files | `plan --out` writes the plan in one step, readable by its owner only, and does not replace a file that is no plan of the same project: one with its slug and, unless the brief states `project.slug`, its name. An empty file is no plan, as another run may be writing it. A plan made read-only is not replaced (except by root, whom file modes do not stop), nor is a file that cannot be read, and a link to a missing file is refused. Where the file system has no hard links, a new plan is written straight to a file that only this run can have made, its first byte last: another run that meets it before it is whole is refused, and a run that is killed, or cannot remove the file after a failed write, leaves a part, which is to be removed by hand. Where the folder does not let a file be removed, the temporary file `.nexora-*.tmp` stays beside the plan without a word; it holds the same text and is readable by its owner only. The file at the path is looked at again right before it is replaced; what someone puts there in the instant between is lost. Two runs that replace the same existing plan at the same moment are not told apart: the last one stays. When a brief is refused or cannot be read, the command says that an earlier plan at that path is still there |

**What is recognized:**

- keys in a known format, private keys, web addresses and connection strings with a password or a key (also URL-encoded),
  `Authorization` headers, environment variables with a telling name, and passwords in the usual commands and in code;
- after "password" or "hasło", alone or with a usual system or description ("hasło do FTP", "hasło bazy danych", "new
  password"), and a colon: any single value in the same line or the next ones, unless it reads like a description ("min.
  8 characters", "will be sent later"), is a hashtag without digits or has the form of a web address (except plain words
  such as "example.com", and a name without "www." or a path that, its ending included, mixes upper case, lower case and
  digits, unless it ends in ".pl", ".com", ".eu", ".net" or ".org"), or the text calls it a slogan; after a dash that
  follows the label, or after "is" in English ("hasło to …" introduces a slogan), a single plain word counts too, but
  after "is" not one that ends like an adjective or a verb form ("-al", "-ant", "-ing");
- after "password" with any other word or without a colon, after "login", "token", "API key" and the like, in a login
  pair or a table column: a value that looks like a password, that is, one that mixes letters with digits or symbols as
  no name, version ("iOS17+") or profile does ("@studio24" anywhere after "account:", or directly after "login:",
  "user:" or "panel:" in the same line, unless a slash, a bar or a single word that may be its password follows, or
  "password" or "hasło" with one at the end of its clause). With a "!" the version of a product is one only with a point
  ("SAML2.0!") or for iOS, iPadOS, macOS and Android. In the same line without a colon, only a value with a symbol or a
  long key counts after "login", "FTP", "token" and the like, and none after "panel", "account" or "access"; a value
  that looks like a password also counts there after a slash that directly follows the label ("Panel / …", not "Panel
  jan / …") and, for "login", "FTP" and "panel", in a line of its own below, unless it is only a word with a number
  ("Faktury2026"), which can be an entry of a menu;
- after "pass:", alone or with a usual system ("FTP pass:"), next to a line such as "Login: jan" or "FTP user: jan": any
  single value of four or more characters that is no description and no plain number; after "PIN", "door code", "gate code",
  "alarm code", "entry code", "kod do drzwi", "kod do domofonu" and the like: a number of four or more digits. After another
  word ("Shop pass:") only a value that looks like a password counts, and "code for the door" is not read;
- directly behind a word for a password, without a colon ("protected by the password …", "chronione hasłem …", "with access code …"): letters mixed
  with digits, or four to eight digits that are no year, but only where the sentence names something that a site holds and the line names no price, discount, offer or goods
  and nothing that is free; a photo session, a workshop and the "pin code" of a delivery are nothing that a site holds. Beside an offer ("Free gallery behind the password …") the brief is accepted, and such a value stands in no title or address
  of the site; a plain word stands in none where the page is closed by it.

**What is not promised:** a pattern cannot recognize every secret. A password that nothing introduces ("swordfish" alone
in a line) looks like any other word and is accepted, and so is a plain word after "login", "API key", an unusual label
("hasło księgowości") or "hasło główne" (a main password or the main slogan), under a label without a colon, a dash or
"is", in a table or in a login pair: it can as well be a service, a slogan or a role. Several plain words after "password:"
are taken for a text, so a plain word followed by a remark without punctuation ("… for the admin panel") is accepted, and
so is one in square, angle or curly brackets or between underscores, which mark a placeholder. Where a value has to look like a password, random ones made
of letters and digits only are not always found: with lower case only or upper case only they pass (keys in lower case of
24 or more characters are found), and of those with both cases about a third at 8 characters and up to a tenth from 10
characters on. One that begins with "@", or has fewer than 12 letters and digits after the name of a network
("Konto Figma:"), looks like a profile. The rule above therefore stays with whoever writes the
brief, and the brief and the plan are client data either way (ADR-0003).

The other mistake happens too: an ordinary text is refused when it looks like one, for example a single word after
"password:" that the list of descriptions lacks, the name of a network after "Wi-Fi:" ("Nazwa sieci Wi-Fi: Hotel_Goscie24";
with "Wi-Fi: sieć" before it, it passes), a profile of 12 or more characters with several numbers ("Konto Instagram:
Klon4You2Day"), or an identifier that mixes letters and digits after "name /". The message
names the field and the line; word the text differently. It is never changed silently.

**Where credentials go instead:** the plan names each access it needs as a dependency (`kind` `access`, `account` or
`credential`; `requiresUser: true` when the user must give it), without a value. A workflow asks for it when it needs it (NEXORA-OP-1 §4), and it is
kept outside the brief, the plan, the repository and Microsoft 365: for development in the project's own ignored `.env`,
with an `.env.example` that has names only (Stage II Part I), for production in the secret store of the hosting provider
(Stage IV). Planning reads no environment variable and needs no credential.

### Project isolation

One project must never read, change or publish the files of another, or of this repository. The engine plans one brief at a
time and knows no other project; the workspace of the generator (`src/generator/project/`,
[ADR-0006](adr/0006-project-isolation.md)) keeps the generated projects apart. **Enforcing it is a prerequisite of the first
generated project, and part of the completion condition of Stage II Part I.**

| Requirement | How it is met |
| --- | --- |
| Identity | `project.slug`, a valid folder name. The projects folder, `~/nexora-projects/`, is the record of the slugs in use, for every checkout of this machine and user: a slug in use is refused, also when it differs only in case, and nothing is written |
| Workspace | `nexora generate` makes a project next to its place in `~/nexora-projects/<slug>/` and moves it there in one step. The folder can be another one (`--projects-root`), but not inside a checkout of the engine, below a `package.json` that cannot be read (it may be the engine's) or in another project. What exists is never replaced, except an empty folder. The brief and the plan stay in `out/projects/<slug>/`. A project installs, builds and passes its checks without this repository; `npm run check:projects` shows it in a clone |
| Artifacts | `plan --out` replaces only a plan of the same project. The workspace writes only new files below the project; an absolute path, `..`, a link on the way, `.git`, a secret file, and a project with a link that leaves it or leads to nothing, are refused |
| Access across projects | A run for one project cannot write to another or to this repository; a test shows it for the files the generator writes and for npm and Git with an environment that points there. This is no sandbox: the code of a project runs as the same user. The agents' file tools and Bash are not limited to a folder |
| Configuration | The catalog and the registry are shared and only read. Each project gets its own Git repository; neither the user's nor the machine's Git and npm settings are used to make it. Its first commit is what the scaffold wrote, in a repository made again after the checks: what they did to `.git` does not count, and no hook runs. A file that the install or a check changed, or left and the `.gitignore` of the scaffold does not cover, stops the run. The settings of its tools are in the project's repository |
| Environment and credentials | The programs of a project get an environment made from an allow list. Only the install gets network settings, and it runs no package script. Logs and messages lose the values that the engine's environment holds under a telling name, the logins in addresses, keys of a known form, and in one line the value after a telling name with `=` or `:` (the rest of the line, where its end is not clear). Each project has its own `.env`, which Git ignores, and a committed `.env.example` without values; its check `project` refuses both a committed `.env` and what looks like a secret |
| Client data | It belongs to the client: git-ignored `out/`, `Clients/<project>/` in Microsoft 365 (ADR-0003). `check:policy` refuses a root `projects/` folder, a generated plan and a client's brief, known by its field names. The limits of that check: [GUARD-RAILS](../quality/GUARD-RAILS.md#known-limitations). Of the brief only the name and the languages of the site, the character of its design and the main colour of the brand reach a project |
| Temporary files | Planning writes none except the file `plan --out` puts into place. A run of the generator uses `~/nexora-projects/.nexora/tmp/<run>/` and a short folder in the system's temporary folder and removes both, also after a failure or Ctrl-C; the next run removes those of a run that was killed. What cannot be removed is named in the result. Only the result and the redacted logs of the last run that could write one stay, in `.nexora/results/<slug>/`; once the project is made, those of the run that made it |
| Guard rails | This repository's cover this repository only (NX-AUD-008). Every project has its own: Git hooks in `.githooks/`, deny rules in `.claude/settings.json`, a CI workflow and a ruleset file for GitHub, which the user imports once; the check `project` fails when a hook, the workflow or a deny rule is missing |

Limits: projects are generated on Linux and macOS (tested on Linux only); on Windows the engine runs in WSL. The record of
slugs holds for one machine and user. A run that is stopped asks its programs to end and gives them 3 seconds; the same
holds for programs that still run when the work on the project has ended, well or not. A program that leaves its process
group outlives the run unless the one that started it ends it in that time, and so do the programs of a run that is killed
with SIGKILL or ended at once by a second Ctrl-C. The programs of a run are the project's templates and npm packages from its
lockfile: one that leaves its process group on purpose and races the engine is not guarded against. Of the generated files
only the content and the executable bit are compared: an empty folder, another mode or a second hard link that a check
leaves is not noticed; the project's folder itself is closed to other users. Unless the engine's environment holds the same
value (of six characters or more), a log keeps a secret on another line than its name, a password that nothing introduces, a
value of a few characters, one in JSON inside JSON or after a type of the project's own, one after a bare word such as
`PASS` or `KEY`, and after `token:`, `cookie:` or `jwt:` a word without a digit that is shorter than 20 characters.

### Assessment of `buildPlan`

`buildPlan` (`src/plan/build.ts`) is a straight-line pipeline. Measured with the compiler's API on 2026-12-22, it called 26
functions of the project, each once: 19 of other modules and 7 local ones. Two modules call it: `src/cli.ts`, and
`src/plan/verify.ts`, which plans the embedded brief again. `src/index.ts` re-exports it, and 19 test files use it: 22
dependents, against 21 at the earlier review. That number of callees is the orchestration itself, one call per step of
the planning process, so it is not split: the steps are modules of their own already, and a layer between them would
only move the calls. The list of pages (Stage II Part III) added five calls: `settleRefusals`, `wordingLanguages`,
`externalSystems`, `planSite` and `sitePageGaps`. The languages of the site added one: `isTranslator`. Who may see the site added two:
`readAccess` and `needsAccounts`.

The other two functions with many callers are the same kind of thing. `loadBriefFile` (`src/brief/load.ts`) is the one
way to read a brief from a file: only `src/cli.ts` calls it, and tests. `normalizeFeatures` (`src/analysis/features.ts`)
is the one reading of a feature: `buildPlan` calls it for the list, `src/analysis/gaps.ts`, `src/analysis/unplanned.ts`,
`src/analysis/refused-wishes.ts`, `src/analysis/locale.ts` and `src/analysis/pages.ts` for single texts, so that a gap and the plan never read the same words differently. Neither keeps any state between
calls. The debt here was the size of the rule files, not the calls (NX-AUD-078). The feature rules are split since
Stage II Part III (§1); `gaps.ts` and `unplanned.ts` are still large.

- **Inputs:** it changes neither the brief, the catalog nor the registry, and the plan shares no object with them (checked
  with deep-frozen inputs).
- **Determinism:** with the catalog, the registry and `today` given it reads no file, clock or environment variable.
  Without them it reads the bundled files; without `today` the deadline is not checked.
- **Order:** the profile comes before the gaps, the stack and the workflows; the stack before the wording of the workflows;
  the workflows before the dependencies and the documents; the dependencies before the pages; `mustUseGap` after them, because it
  reads the plan. The questions of `sitePageGaps` come after it, because they only offer: `mustUseGap` must not take their words for something planned.
- **Errors:** it throws on an invalid brief, date or catalog, an unreadable bundled file, a dependency cycle and a client
  document the registry lacks. What a valid brief leaves open is returned as gaps, never thrown.
- **Imports:** they run one way (§1); `tests/import-boundaries.test.ts` refuses a loop, type-only imports included.

### Planning time

An ordinary brief is planned in milliseconds. The largest list of features the schema accepts has 200 of 2,000 characters.
A test that ran out of time in CI on 2026-12-22 showed that the time grew with the square of a feature's length: every
refusal in it read the rest of the feature again, and every keyword was tried on its own, again for each repeated name.

| 20 features of 2,000 characters | Before (4a7cd3d) | After |
| --- | --- | --- |
| Ordinary text | 0.1 s | 0.1 s |
| Wanted functions in a list | 0.4 s | 0.2 s |
| Refusals without punctuation, English | 7.7 s | 0.4 s |
| Refusals without punctuation, Polish and English | 9.6 s | 0.4 s |
| Lists of nine refused things | 26.5 s | 0.4 s |

Ten times as many features take up to ten times as long: of 59 kinds of large briefs at the limits, the slowest took 6.3 s.
Measured on 2026-12-22 on one shared 4-core machine, so only the order of magnitude counts.

A refusal now reads no more of its context than it needs, a keyword list is one pattern, a text that is normalized already is
not normalized again, and a name is examined once per feature. Results are kept for one call only; what lives longer are the
compiled patterns of the keyword lists. More than 11,000 random briefs gave the same plans byte for byte before and after, and
no golden plan changed. `tests/planning-time.test.ts` compares the time of the same amount of text in short and in long features, and
of short and long notes. It counts the time that the processor works, so neither a slow nor a busy machine fails it, and holds the
largest briefs to a bound.

An alert of CodeQL then led to the notes: with 20,000 characters that repeat one mark, "i", a word of buying or "login no"
they took up to 1.5 s, as each of them had the row read again. Now each of the about 4,650 words in the rules, repeated in the
notes, takes less than 0.25 s. The same words beside each of 14 joining words ("no", "bez", "and", "online") were measured with
10,000 characters, and the slowest of these pairs with 20,000, where they take up to 0.13 s. More than 21,000 more random
briefs gave the same plans.

The list of pages costs little: about 4% of the time to plan the 11 example briefs and the 13 drafts together (12 ms of 294 ms, median of 25
runs on a machine in use, 2026-12-27). 200 wishes of 2,000 characters that each list what stands on the start page take up to about 4 s. The largest site, 200 features that each give a page in 200 languages, is planned and read in about 0.1 s
each. The list of pages repeats each title for each language, so the plan file, JSON indented as the command line writes it, has with languages
such as `en-PL` about 10 MB when the wishes are too long for a title (more than 60 characters), about 14 MB when each gives a title, with or without a
form or a map, and about 20 MB when each adds both. Private language tags of about 30 characters add up to 4 MB. Such a plan is always `blocked` by `site-size`.
A known limit: a file of more than the 16 MiB (16.8 MB) that `loadPlanFile` reads is refused as too large instead of blocked.

### Shared predicates

- `isDynamicProfile` (`src/knowledge/capabilities.ts`) — the project needs a server/serverless runtime (e-commerce or
  web-application type, or the e-commerce, user-accounts or payments capability). Used by stack selection, the
  hosting gap and the `dynamic` workflow condition, so they never disagree.
- `hostRuns` (`src/knowledge/hosting.ts`) — whether a host, by its id, runs a site with a given runtime and language: `yes`,
  `no` or `unknown`. A host that is not in the table is never judged, so it is always `unknown`. Read by the
  `hosting-conflict` gap and by the generator, which refuses a `no` whatever the severity of the gap. Beside it,
  `OWN_PLATFORM_HOSTS` names the hosts that run server code only in a form of their own: only the generator needs it.
- `clientHosting` (`src/stack/hosting.ts`) — the hosting the client gives and the id of the known host it settles on:
  `constraints.hosting`, unless it is one of a few whole texts that give none ("none", "do ustalenia"), else the one entry of
  `constraints.mustUse` that is a hosting and nothing else ("VPS", not "Cloudflare", which may mean its DNS). Read by the stack,
  the `hosting` gap and the `hosting-conflict` gap. Software of a server and companies that sell several kinds of hosting add
  nothing beside a kind that runs a server ("VPS with Docker", "shared hosting OVH"); beside any other host they leave the
  text open.

  The `hosting-conflict` gap blocks only when `constraints.hosting` settles on a host that certainly runs no server and the
  client himself needs one: the brief gives the project type of a shop or a web application, or a feature is a shop. Anything
  that may serve that part elsewhere turns the block into a question: an entry of `constraints.mustUse` or
  `constraints.preferredStack` that is no payment provider or front-end framework; a shop, login or payment feature that says
  more than the plain thing ("Shop via Ecwid", "Card payments"); a custom feature; notes that are not empty; and, in any other
  field of the brief, a word such as "back end", "API" or "server" or the name of a known host, platform, marketplace or
  social network ("More orders in our Shopify store", "Website for our Allegro shop", "Landing page for our Facebook shop").
  Still missed, so it blocks, is a service the engine does not know that only the purpose, the goal or another such field
  names, or a feature that needs no server ("Shop built with Snipcart", "Gallery of our Ecwid products").
  In every other case where the hosting may not run a planned server it asks one question: about logins and payments, which
  may be links, about a host it does not know or that a text leaves open, about a back end in another language and about a
  platform whose needs the engine does not know ("Strapi"). For a static site it asks nothing, unless the client names a server
  language or such a platform, or the hosting is a platform that only hosts what is built in it ("Wix") and the site is not. It
  does not ask when the brief also names that builder for the site ("Wix" in `constraints.mustUse`): what is built in it is
  decided in the architecture workflow. A shop platform that is only required ("Shopify" as the hosting and in
  `constraints.mustUse`) may be the back end of another front end, so there it asks.

  Not checked: a host named in `constraints.preferredStack` ("Next.js on Vercel"); the hosting of a separate CMS or shop back
  end (Strapi or a required PrestaShop behind Next.js); another hosting given for a site that is built in a site builder; and a
  framework or CMS the engine does not know for a site that needs no server otherwise ("TYPO3" or "Express" with GitHub Pages):
  its `frameworkId` is `null`, so a program asks for the framework.
- `PERSONAL_DATA_CAPABILITIES` and `mayCollectPersonalData` (`src/knowledge/capabilities.ts`), the second for a bespoke
  feature in which visitors hand something in — together drive the legal-documents dependency, the DPA client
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
| [0005](adr/0005-project-generator.md) | The generator is a layer of its own that reads only verified plans; one scaffold per framework |
| [0006](adr/0006-project-isolation.md) | Each generated project lives outside this checkout, with its own repository, environment and guard rails |
| [0007](adr/0007-minimal-quality-harness.md) | One minimal quality harness, the same for all scaffolds, with a result a program can read |
| [0008](adr/0008-design-system-of-a-project.md) | A design system in every generated project, made from two closed values of the plan, and components that take every visual value from it |
| [0009](adr/0009-pages-of-a-generated-project.md) | The list of pages stands in the plan, enters a project as data, and is compared with the built site; what the engine cannot build is said (built: the list, the pages in a project and the comparison; contents and functions come with later pull requests of Stage II Part III) |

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
- New framework for generated projects → its folders in `templates/<id>/` (`files/`, and `static/` or `server/` or both), an
  entry in `SCAFFOLDS` (`src/generator/scaffold.ts`), its two parts in the CI job `generated-projects` and its entry in
  `.github/dependabot.yml`; tests ask for the last two. An example brief, or one in `tests/example-briefs.ts`, for each variant.
- Change of a template, of a package in it, or of `src/generator/design/` → a new `version` of each scaffold that uses it (`tests/scaffolds.test.ts` says how).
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

A client project has two folders (`<slug>` is the plan's `project.slug`, §2). The brief, the plan and the filled client
documents stay in the git-ignored working folder `out/projects/<slug>/`; the brief and the plan are also kept in the client's
subfolder of the Microsoft 365 "Nexora documents" folder ([ADR-0003](adr/0003-client-documents-in-microsoft-365.md)). The
code, tests and ADRs are in the project's own repository `~/nexora-projects/<slug>/`, which `nexora generate` makes
([ADR-0006](adr/0006-project-isolation.md)), never in this checkout: there they would use this repository's packages,
configuration and Git. The main session makes that repository: after the hand-back of `nexora-architect` and before it starts
`nexora-implementer`, it runs `npm run nexora -- generate out/projects/<slug>/plan.json`. When the architect's decision needs
another stack, the brief is changed and planned again first. Decisions that the architect put in the hand-back are then
recorded in `docs/adr/` of the project. This repository's ADRs
(`docs/architecture/adr/`) and its workflow catalog (`workflows/catalog/`) record engine decisions only.

Most catalog workflows and every generated workflow of a client project name the `nexora-pr-lifecycle` Skill, and
some catalog workflows name `nexora-pr-steward`. A client project's repository is local, and nothing of it
is published as a pull request yet: the steward drives only this engine repository's PRs, and for a client project
the main session reports.

| Agent | Runs when | Input | Output, handed back to the main session | Next |
| --- | --- | --- | --- | --- |
| `nexora-intake-analyst` | A new brief, or a changed one | The client's brief; it follows the `nexora-intake` Skill | `out/projects/<slug>/brief.yaml`, `PLAN.md` and `plan.json`, the readiness verdict, the blocking questions, one consolidated request for the dependencies that need the user, the target subfolder `Clients/<project>/`; or, when a required brief field is missing, only the question for it | The main session writes the brief and plan to Microsoft 365 and asks the blocking questions; when the plan is not blocked, `nexora-architect` |
| `nexora-architect` | After intake, before implementation | `plan.json`, the interface of §2, and `PLAN.md`, the same plan to read (stack, workflows and their adaptation modes) | The confirmed stack with versions, the confirmed adaptation modes and recorded deviations, the components that the pages need and the set lacks, project ADRs in `docs/adr/` of the project's repository, any engine defect found | The main session runs `nexora generate`, then `nexora-implementer` |
| `nexora-implementer` | A plan workflow that names it; an engine fix | The plan, the architect's decisions, DEVELOPMENT-STANDARDS and, for a client project, its README (design system, components) | Code and tests in the project's repository `~/nexora-projects/<slug>/` (client project) or on an engine feature branch (engine change) | `nexora-qa-validator` |
| `nexora-qa-validator` | After the implementer's hand-back: before a PR is opened or updated, and before a deployment | The project folder or the branch, and the plan's validation; for a client project also `.harness/result.json` and the pictures of its catalogue | Each check as passed, failed or could not run, with evidence; root cause and fix for each failure | Failures: `nexora-implementer`. All passed: `nexora-pr-steward` for an engine branch; for a client project the main session reports, and a deployment needs the user's authorization (`NEXORA-OP-1` §4.4) |
| `nexora-pr-steward` | An engine branch is ready to publish, or a PR needs attention | The branch; it follows the `nexora-pr-lifecycle` Skill | The PR with one §7 status, the §8/§8a report, the gated merge (`npm run merge-pr`), the Graphify steps it could not run (delegated to the main session) | The main session reports to the user |

The Skills: `nexora-intake` (followed by `nexora-intake-analyst`, or by the main session directly),
`nexora-client-documents` (the main session; of the agents only `nexora-intake-analyst` can read with it),
`nexora-pr-lifecycle` (followed by `nexora-pr-steward`).
