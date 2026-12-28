# NEXORA — Stage II, Part III: Page Generation & Website Implementation

| Field | Value |
| --- | --- |
| Document | `NEXORA-RM-1` Stage II Part III (Part document under the roadmap's §4 Parts rule) |
| Stage | [Stage II — Website Production Engine](../MASTER-ROADMAP.md#stage-ii--website-production-engine) |
| Assigned | 2026-12-27, on the user's explicit instruction, to start after Part II has been closed and reported. "§18" and other numbers after "assignment" are those of that text |
| Baseline | `main` at d7013cc, the merge of the last corrections of Part II (#43). The assessment read cdd7fc6 |
| Status | In progress: assessed, the feature rules are split (P1 and P2, one pull request), the plan lists the pages (P3) and reads the languages of the site and of each page (P5) and who may see each page (P8: a project tells search engines to leave such a page out, but it is closed to everybody until its protection is built, and its result says so), and a project has all of them with titles, navigation and languages (P6a, P6b), with a notice in the place of each block. Each run compares the built site with the plan and says what is open (P7), the header can hold a logo, an action and the languages, and a page below another one shows the way up to the start page (P10). No content is built yet, and of the functions only the choice of the language |
| Governed by | [`NEXORA-OP-1`](../../policy/OPERATING-POLICY.md); where this document and the policy conflict, the policy wins |

## Objective

Turn a generated project from a start with a design into the website that its approved plan describes: every page, route, navigation, text structure,
form, function and integration of the plan, or an open statement of what is missing.

**In scope:** the scope of the [roadmap](../MASTER-ROADMAP.md#stage-ii--website-production-engine) for this Part: the list of pages in the plan;
pages, routes, navigation and error pages in the three frameworks; content, assets and languages; forms, functions and integrations with development
configuration; formats, collections, restricted sites and kinds of selling; the further components and the client's brand material; the modernization
of existing sites; a check of the project against its plan, and a report of the result.

**Out of scope:** the full qualification of generated projects and the test of the coverage of the briefs (Part IV); orchestration by agents,
Playwright E2E, axe, Lighthouse, comparison of pictures, correction loops (Stage III); deployment, domains, production keys, live payments and
production webhooks (Stage IV); commercial readiness (Stage V).

## Decisions

All were taken by the agent on 2026-12-27 after the assessment (§1). The first five are in
[ADR-0009](../../architecture/adr/0009-pages-of-a-generated-project.md) with the details and the alternatives.

| # | Decision | Reason |
| --- | --- | --- |
| 1 | The list of pages stands in the plan, in one new field `site` (pages, blocks that stand everywhere, forms). The generator resolves layout, components, wording and content needs through closed typed tables. `schemaVersion` stays 1, `ENGINE_VERSION` rises to 0.3.0 and again with each later field, and `verifyPlan` names the version before a missing field. New closed values that raise the schema come in one step | The generator may not read wishes, the client has to approve the pages, and `verifyPlan` protects the list without a change. The policy of the contract keeps the version for an added field. Without the version an old plan gives only "expected object, received undefined" (170), and this would come back with each later field |
| 2 | A page that the brief does not name is offered in one question and never added (optional; important when the plan has no other page than the start page and the legal ones). Exceptions, each with its source: start page, entry page of a collection, legal pages as drafts for approval (decision 6), not-found page. Pages that a planned function cannot do without (basket, sign-in, search results) are named by that function | The assignment (§5.1) forbids pages from assumptions. The roadmap's "first proposal of pages" of a format is this question |
| 3 | Pages enter a project as one typed data file, the same for the three frameworks, read by shared functions in `templates/common/src`. Each framework has one section renderer over closed ids and one catch-all route for the pages built in advance; a project with a server has a second route for the pages that need the request. Client text is data and never code | One logic instead of three. Each framework escapes data by itself, and the templates stay real files under types, lint and digest. Whether a page is built in advance is a setting of its route, so one route cannot hold both kinds |
| 4 | A missing planned page or route is `failed`. A required page, capability, asset or text that is incomplete, a draft or not connected gives `generated-with-warnings`. The status ids stay. The result and the harness result rise to version 3 once. The new check `pages` compares the plan with the pages found in the built site | Today only warnings lower the status, so a project without its pages is `generated` (167). A data file compared with itself proves nothing |
| 5 | What the engine cannot build is said: a bespoke function (a block `custom`), a provider without an adapter, and a function of a system that is not chosen, such as the stock of a shop platform. The project shows a marked notice, the report says "unsupported" with the reason, and the status is never the plain `generated`. Stage III is where it is built | An invented implementation would be false, and a refused project would lose everything else. See the limitation below |
| 6 | Content is JSON in `src/content/`, read through one module. Each text has an origin (`client`, `existing-site`, `draft`) or is marked missing. Drafts are refused for facts: reviews, people, certificates, figures, prices, hours, contact data, legal texts. A legal page is planned and marked as a draft for the client's legal approval; its text is a marked gap until the client gives it. Client content and files come in through `generate <plan> --content <folder>`, with a security review of its own. Each file names its origin and the basis of its use; this Part places only files that the client hands over, and finds, buys or makes none. The words of the interface exist in Polish, English and German; other languages come from the folder | The brief holds no text for visitors and no file. Data without HTML needs no parser and cannot run code, and a Git-based CMS can edit it. No program can check a licence, and a picture from elsewhere would show a place that is not the client's. The three languages are those of the example plans; nobody here could check more |
| 7 | One contract for forms, checked on both sides by the same pure function, and one way of delivery, `endpoint`. A static site posts to a configured public address; without one it shows a notice in place of a dead form, and the check `pages` takes that notice as the place of the form with the state `needs-configuration`. No success is ever faked. An integration reports `implemented`, `needs-configuration` or `unsupported`. No new package where it can be avoided | Six of the ten example plans that are not blocked are static, and each of them has a form or a booking. A server for each form would change hosting and cost. A package that only some plans need would multiply the lockfiles |
| 8 | Modernization: an optional list `business.existingPages` in the brief (old address; keep, replace or drop; new page), and redirects as tested data. Functions that have to stay are ordinary features, and the plan asks for them. The engine never opens, crawls or changes the original | The list decides which pages the plan has, so it belongs where `verifyPlan` protects it. A second list of functions would say the same thing twice. A crawler would read untrusted pages and could be led to internal addresses |
| 9 | Each new example brief comes with the page type that it proves, never before its rules: 13 drafts | Today most of these plans are wrong, and a golden plan would record the mistake. The 11 present briefs stay as they are: they prove the client who gives no facts |
| 10 | Planning rules come in this order: split; list of pages; languages; restricted sites; kinds of selling, orders without an online payment, booking by its action, media; ordinary page by default and legal pages; formats and collections; way to the main outcome. The generator starts after the list of pages, and the components can run beside both | The default hides real functions unless the rules that recognize them come first: in the trial 390 of 922 bespoke texts became pages, and 267 of 5,618 tests failed (§1.1) |

**Limitation of exit criterion 2, said openly.** It wants every page *and capability* of the plan implemented. For the three cases of decision 5 this
is not possible, and the criterion counts them as **reported, not implemented**. This concerns five of the 24 briefs (§1.9) and several kinds of
selling (§1.8). A function that waits for the client's account, key or address is another case: its code is complete and tried. The result calls it
`needs-configuration` and never `implemented`. The criterion says neither yet. Proposed wording for the roadmap, which STATUS has to repeat word for
word; it is **not applied** and needs a version of the roadmap with its reason:

> 2\. Each generated project implements every page and capability its plan lists, checked against the plan by a test, not by hand. A function that
> waits for the client's account, key or address counts when its code was tried against a local stand-in, and the result says what it waits for. A
> function or a provider that the engine cannot build counts as reported, not as implemented: the plan names it, the project shows a marked notice in
> its place, and the result calls it unsupported and names the later Stage or the decision of the client that it needs.

**The community format comes without a forum of its own.** The roadmap gives the format to this Part, and the forum is its main function. But a forum
with replies at once needs a store in production, moderation, and somebody who answers for what strangers write. P23b builds members, profiles and
protected pages. For the forum the plan asks which service the client uses (question and dependency in P9), and the project leads to it. Without a
service the notice stands there, and the result says `unsupported`. Reports and other contributions reach the client through a form (P18). Not chosen:
a forum that works only in development, because it would look finished; and a service that the client did not name.

**The roadmap** gets no new exit criterion in version 1.8. It adds the contributions of visitors to the scope of this Part (§1.5), and to the scope of three later Parts what this Part hands to them (§1.4): the
functions reported as unsupported (Stage III Part II), smaller versions of pictures (Stage III Part III), and the redirects and full addresses that
only the host or the final domain can give (Stage IV Part I).

## Phases

The phases are those of the assignment.

| Phase | Content | Pull requests | State |
| --- | --- | --- | --- |
| A | Assessment and architecture | P1 | Assessed; recorded in P1 |
| B | Page model and generation contract | P2, P3, P5, P9, P12, P17, P25 | In progress: the feature rules are split (P2), and the plan lists the pages (P3) with the languages of each (P5) and with who may see it (P8) |
| C | Routes, navigation, error pages | P6a, P6b, P10, P11 | In progress: addresses, languages and navigation (P6a), data file, routes, renderers and the page for unknown addresses (P6b). The new `Header` and the way up to the start page (P10). Open: the page for a request that fails in Next.js and Astro (P11) |
| D | Content and composition, languages | P4, P5, P6a, P11, P15 | In progress: the components for the first pages (P4) and the second set of them (P15), the languages in the plan (P5), the words of the interface (P6a) |
| E | Assets | P13, P14, P24 | Planned |
| F | Forms and interactive functions | P18, P19a | Planned |
| G | Integrations | P19b, P20, P22b, P22c, P23b | Planned |
| H | Website types, formats, modernization | P8, P9, P12, P16, P17, P21, P22a, P23a, P23b | In progress: restricted sites in the plan, and in a project closed until their protection (P8). Open: the protection (P23a, P23b) and the other pull requests of this row |
| I | Place in the pipeline | P6b, P7, P14 | In progress: a run writes the pages (P6b) and compares them with the plan before the commit (P7). Open: content and files of the client (P14) |
| J | Verification of pages and functions | P7, then every pull request | In progress: the check `pages`, the comparison with the plan and fourteen planted defects in each variant, sixteen with a server (P7, P8) |
| K | Report of the generation | P7, then every pull request | In progress: result of version 3 with the state of each page, function, connection, file, text and language (P7) |
| L | Documents, matrix, final report and verdict | P1, every pull request, the closing change | Planned |

## Pull request sequence

Three lanes: **planning** (P2, P3, P5, P8, P9, P12, P16, P17, P25), **generator** (P6a, P6b, P7, P11, P13, P14, P18 to P23b) and **components** (P4,
P10, P15, P24). A letter marks the parts of a large topic: each has its own commits and is reviewed by itself before the push, also when one bundle
carries several. Numbers in brackets are findings (§2 here, and those of Part II). "Criteria" are those below that the change serves; criteria 8, 9
and 10 hold for each.

**Pull requests.** The steps P1 to P25 were planned as 29 pull requests and a closing one. On 2026-12-27 the user asked for a structure that takes
less time, so 15 bundles and the closing one carry them. Bundle D joined the pull request of bundle C, because P8 closes a finding that
Graphify had on the pages of P6b. Each pull request costs a review of its head and a gated merge, whatever its size. A bundle
joins steps that do not depend on each other, or steps of one topic (`NEXORA-OP-1` §2.3). The steps keep their content, their commits and their
tests, and the review before the push covers each step by itself. Online payments, sign-in, the password for guests, the form contract and the
reading of the client's content folder share no pull request with another topic. Later steps that use the form contract or that reader, or check a
file of the client by its first bytes (P20, P21, P22a, P24), may be bundled.

| Bundle | Steps | Why together, or why alone | After | May be open beside |
| --- | --- | --- | --- | --- |
| A | P1, P2 | Graphify reviews no change that only touches documents, and the merge gate needs its review | — | — |
| B | P3, P4 | Independent: the plan contract, and components in the templates | A | — |
| C | P5, P6a, P6b, P15 | P6 is one topic, the pages in a project; P5 (languages) and P15 (components) do not depend on it | B | — |
| D | P7, P8, P10 | Independent of each other: the check `pages`, restricted sites in the plan, and the `Header`. In the pull request of C | — | — |
| E | P9, P11 | Independent of each other: planning rules, and the content model | D | — |
| F | P12, P16 | One topic: the kinds of pages and formats that a plan can have | E | G |
| G | P13, P14 | One topic, alone: the client's content folder, how it is read and how it stays out of this repository. Untrusted input | E | F |
| H | P18 | Alone: forms receive personal data | F | I |
| I | P17, P20 | Independent: the way to the main outcome, and content from another system | F, G | H |
| J | P23a | Alone: it protects private pages | H, I | — |
| K | P19a, P19b, P21 | P19 is one topic, the functions of a site; P21 does not depend on it | H, I | — |
| L | P22a, P24 | Independent: selling without an online payment, and the client's brand material | J, K | — |
| M | P22b, P22c | One topic, alone: online payments | L | N |
| N | P25 | What is left of the planning rules | L | M |
| O | P23b | Alone: sign-in | M | — |

The next bundle is built while the one before it is reviewed, on a branch of its own that takes `main` in after the merge.

| PR | Content | Files it mainly touches | Tests and evidence | Criteria |
| --- | --- | --- | --- | --- |
| P1 | Assessment, this document, ADR-0009 | `docs/` | tests/roadmap.test.ts | 10 |
| P2 | First the comparison of the assessment with the repository after the closing corrections of Part II (§1). Then the split of the feature rules (078) into ten modules behind `features.ts`, without a new rule. The 13 drafts stand as made-up data in a file of the tests, which `check:policy` allows; each moves to `examples/briefs/` in the pull request that brings its rules | `src/analysis/features.ts`, `src/analysis/features/`, `tests/draft-briefs.ts` | Old and new rules give the same on every text of the tests, briefs, drafts and fixtures; the golden plans without an update | 9 |
| P3 | `site` in the plan, filled from the present rules, with `access` on each page and an id, topic and title on each block; addresses with a digest where a title gives none; agreement of the parts; the limit of its size (193); section "Pages" in the report; engine version and its message (168, 170). The workflows name this list and no sitemap that an agent has to define | `src/types.ts`, `src/plan/`, `src/knowledge/` with the new `pages.ts` and `page-wording.ts`, new `src/analysis/pages.ts`, new `src/plan/site.ts`, `src/analysis/locale.ts` and `unplanned.ts`, `src/dependencies/detect.ts`, `src/report/`, `src/workflows/planner.ts`, four files of `workflows/catalog/` (`architecture-and-stack`, `content-production`, `core-development`, `seo-accessibility`), golden plans | A planted defect of each kind is refused: missing page, double address, unknown parent, missing language, dropped capability. A table by hand gives each feature of the 24 briefs and each kind of selling (§1.8) the kind that it has at the end of the Part, and each of these kinds is in the closed list | 1, 2 |
| P4 | Components for the first pages (154): picture in `Figure`, its look for a missing picture, `Grid` compact and side, compact `Card`, figure look of `Text`, `Rows`, `Badge`, `Accordion` | `templates/common/src/design/`, `templates/common/tests/`, component folders | Contract, catalogue, `design`, `responsive` in the six variants | 3, 12 |
| P5 | Language of the site: evidence for both languages, a third language, translators, a page that exists only in some languages (045, 156, 171). No IP address or `localhost` as the old site (186), a check of one field that waits for nothing. No field of the plan was added, so the engine version stays. One golden plan changed: the clinic, whose brief is in English and asks for several languages without naming them, has English before the Polish of its region, and an important question about it | `src/analysis/locale.ts`, `languages.ts`, `gaps.ts`, new `page-languages.ts`, `language-wishes.ts` and `plain-wording.ts`, `pages.ts`, `unplanned.ts`, `features.ts` and `features/capabilities.ts`, `src/workflows/planner.ts`, `src/plan/site.ts`, `src/knowledge/` with the new `language-signs.ts` and `regions.ts`, `src/brief/schema.ts` | Wordings in both languages, briefs in German, Ukrainian, Arabic; a page in one of two languages; private addresses in each spelling | 2, 4, 8 |
| P6a | What the routes stand on: the type of the data file, the shared functions for addresses, languages and navigation, and the dictionaries of the interface in Polish, English and German. The trial of the two routes in the three frameworks came first (ADR-0009, decision 3). Two addresses that are the same, and an entry whose id is no address, stop the build (168). The plan keeps the id `main` and the address `on-request` from titles (200) | `templates/common/src/structure/`, `templates/common/tests/structure.test.ts`, `tests/project-structure.test.ts`, `src/knowledge/pages.ts`, `src/plan/site.ts` | Fast tests of addresses, languages, navigation (more than seven pages, a page below another, a page or entry in only some languages, a site of one page) and collisions (168); each key in each dictionary; the closed lists against those of the plan; for the 24 briefs, also in four languages, an address for each page and a link to each one that no control opens | 2, 4 |
| P6b | Data file in the project, route for the pages built in advance and renderer, titles, navigation, footer, switch to the same page in another language, not-found page; refusal of a file that replaces a template (169); a kind that is not built yet as a marked notice; pages in `nexora.project.json`. From the trial: the data file is TypeScript and names whether the site has one page (`onePage`); on a static host one 404 page answers for all languages, so it names each language with its own words and a link to its start page; the page of SvelteKit for other errors gets components and the words that P6a brought. The tests of the present routes (`pages.test`, in SvelteKit also `language.test.ts` and `not-found.test.ts`) are written anew for the new ones | `src/generator/render.ts`, `metadata.ts`, routes and layouts of the three frameworks, `README.md` of the templates, `tests/scaffolds.test.ts` | Names that look like code; the example projects; a list of the kinds not built yet. The test "without the brief" allows the titles of `site` and still refuses wishes, purpose, goals, audience, brand context and notes | 1, 2, 3, 6 |
| P7 | Check `pages`, results of version 3 with the places that ADR-0009 names, status by completeness, structured limitations, state and evidence per capability (167). The check asks for each address itself, because no link leads to a page such as the result of a payment. The limitation that names the pages without a link and those of single entries (`pagesWithoutLink`, since P6b) goes into `pages`. Since P6b a block that is open is marked in the HTML with `data-unfinished`, and with the id of its form in `data-form`. The matrix in CI gets six jobs, by framework and runtime, each with a budget of 12 minutes. The time that the checks have (10 minutes) and the 500 page versions of `site-size` are settled together: an Astro site with 489 versions took 9 min 25 s, of which `responsive` 368 s and `design` 165 s, on a computer that was busy with other work (load about 11 on 4 cores), so on a slower one such a site could end without a project. The time for many languages belongs to it, because the catalogue of the components is measured in each. Directly after P6b | `src/generator/generate.ts`, `result.ts`, `report.ts`, `templates/common/harness/`, `.github/workflows/ci.yml` and the test that pins the job | In a clone: a page, a route, a block, a form, an integration and a language version removed, each reported once; one test for each status; time of CI measured | 1, 2, 5, 7, 11 |
| P8 | Restricted sites (153, 172): the values of `access`, question who may see the site, `noindex` and no sitemap, no static plan for a protected page. The planning half is built: each page has its `access`, also the account of a member; `profile.access` and `profile.indexing` give the strictest of them and whether search engines may list the site; the question `site-access`, the dependency `guest-password`, the server, the notes of three workflows and the report follow them (engine 0.4.0). What only may close something is asked about and closes nothing. Words that plainly close a part count also where they may be its name: a harmless "Private prices" is closed and asked about until P25 looks at such names. A wish that limits only the entry to a place ("Members-only club") closes nothing and is asked about. The project half is built, too: a page that is not public has `noindex`, and on a site that search engines may not list every page has it, also the one for unknown addresses; the check `pages` and the comparison with the plan hold the site to it in both directions. A project has no sitemap and no `robots.txt`. A public page names no more of a closed one than its title. The start page can be closed in all three frameworks; in Next.js the route `on-request/[[...path]]` makes it. **Such a page is closed until its protection is built:** its server answers with the status 403 to everybody, and only a variable for trials on the developer's own computer opens it (`access.ts` in `templates/common/src/structure/`). The check `pages` asks for each such page also on a server without that variable. Until P23a and P23b the result of a run has a warning and a limitation of high severity, and its status is never `generated` | `src/analysis/` with the new `access.ts`, `access-wording.ts` and `prose.ts`, `src/plan/`, `src/dependencies/detect.ts`, `src/stack/select.ts`, `src/workflows/`, `src/report/`, `seo-accessibility`, `core-development` and `quality-assurance` in `workflows/catalog/`, golden plans; `src/generator/structure.ts` and `metadata.ts`, `src/plan/completeness.ts`, `templates/common/src/structure/`, `templates/common/harness/planned.ts`, layouts and the second route, `tests/planted/closed.ts` | Wordings in both languages and in both directions; a planted defect for each new agreement of the parts; plans of an intranet, a page with a password and a wedding; the built page has `noindex`; none of these projects is `generated`; in a clone of each variant a site that is not to be listed, with a server one that is closed as a whole | 5, 8 |
| P9 | Recognition of the kinds of selling with the question, dependency and pages of each (§1.8), orders without an online payment, booking by its action, media, a forum (149, 155, 157); the basket, the lessons, the discount code and the application form that a plan loses today (179); what is sold without a shop or beside it, such as vouchers, a membership fee or access to a course: since P3 it has a page of its own with a payment, but nothing asks for its price, its choices, or how the buyer gets it; providers that are named plainly (173, 174); "later" no longer blocks a plan | `src/analysis/features/`, `gaps.ts`, `src/dependencies/`, golden plans | Wordings in both languages and a planning test for each kind of selling; cash on delivery is not blocked, a plain online shop without a provider still is | 5, 7 |
| P10 | `Header` with logo, action and languages, one level with at most seven entries, and a mark on the entry above the current page (`aria-current="true"`; today `Header` knows only the page itself). The way up to the start page on each page below another one, with `Breadcrumbs`. A title that is missing and English words on a page in another language need their own `lang` and `dir` there | `Header` in three frameworks, `props.ts`, layouts | Contract, catalogue, trial at 360 px and from right to left, menu in the browser with keyboard and on a phone | 2, 3, 12 |
| P11 | Content model: `src/content/`, one reader, origin or `missing` for each text, description of a page, `noindex` while a required fact is open, list of open points; the page for a request that fails (191); full addresses, `hreflang` and a sitemap of a public site whose domain is known. `design.css` leaves `src/content/` out for Tailwind, as it does the pages, and `tests/scaffolds.test.ts` wants that of each file with words of the client. A trial of the JSON import in the three builds and in plain Node.js comes first | `templates/common/src/`, new module in `src/generator/`, layouts, renderers | A draft of a fact, an empty text and "lorem ipsum" are refused; no sitemap for a restricted site or without a domain | 4 |
| P12 | An ordinary page by default, several pages in one feature, legal pages as drafts for approval without a text of the engine (decision 6), a public school as a public body, the marks of a refused page and of a wish about the whole site, a list with "/" (151, 175, 176, 194 to 199, 201) | `src/analysis/features/pages.ts`, `unplanned.ts`, `src/knowledge/industries.ts`, golden plans; brief `pl-parafia` | Each test that changes its result is read by itself; wordings that the drafts do not use | 1, 7, 12 |
| P13 | `check:policy` knows a client's content folder and refuses it in this repository. It changes a required check, so it is reviewed by itself | `scripts/check-policy.mjs` | Good and bad folders | 8 |
| P14 | `--content <folder>`: reading rules, manifest with origin and basis of use, pictures, logo, documents; alternative texts in the check `links` (177, 178, 190, 192); three made-up sample folders; the Skill `nexora-intake` knows the folder. Security review of its own | `src/cli.ts`, new module in `src/generator/`, `templates/common/harness/links.ts`, `examples/`, `.claude/skills/nexora-intake/` | Path out of the folder, link, pipe, wrong type, SVG with code, too large, missing picture, missing alternative text, no origin; texts that look like a secret to the check `project`; the folder is unchanged after a run | 4, 8 |
| P15 | `Table`, `Choices`, `FileField`, `Breadcrumbs`, `Pagination` (154); every page and component at 320 px with text of 200 %, and the main button on paper. `navigationOf` gives the way up to the start page since P6a (`trail`), and P10 shows it on the pages with `Breadcrumbs` | As P4, and `templates/common/harness/` | As P4 | 3, 12 |
| P16 | `format` with its reason and the structured data that belongs to it (organization, local business, event, article, product), made only from confirmed facts; collections with list and entry page (150, 152, 179). The plan asks how many entries there are, how often they change, who edits them, and which system supplies them, and chooses a CMS or an import from a file; it names one editor for a Git-based CMS and not two. Blocks for documentation (code, contents, links to other versions), a way to another system. A sample of equal entries: the first, the last and the longest at all widths, status and links for all | `src/analysis/`, `src/knowledge/`, `src/stack/select.ts`, renderers, `templates/common/harness/`, golden plans; briefs `pl-gmina-urzad`, `en-conference-tickets`, `en-software-docs` | A plan names each format and its reason; no structured data from a missing fact; a made-up collection of 300 entries in two languages stays inside the time limit, and the report says how many were measured | 1, 4, 7, 12 |
| P17 | Way to the main outcome (158), `business.contact` in the brief, public name of the site (180), what only the purpose promises (181), the question about the files of logo and pictures (177), public contact data in the instruction of the implementer (189) | `src/brief/schema.ts`, `src/analysis/gaps.ts`, header and footer data, golden plans, `.claude/skills/nexora-intake/`, `.claude/agents/nexora-implementer.md`; brief `pl-hydraulik` | No `tel:` or `mailto:` without a value; the question when nothing delivers the outcome | 4, 5, 12 |
| P18 | Form contract, `endpoint`, the second route of the frameworks with a server, its address as an optional variable (the rule for these stands since P8), local test receiver (183). The id of a field begins with that of its form, so that it is never the id of a block of the page. Files (`FileField`): where they go, and the check of their kind, size and number by the address that takes them. The checks of `Choices` that no browser does: "at least one" of several checkboxes, and that the free field and the choice beside it agree. Contributions of visitors (review, guest book, condolence, petition, report) as a purpose of a form: they go to the client, who reads and publishes them, and the page says so | `templates/common/src/`, `src/env.ts` twice, `server/` folders, renderers, `harness/` | Empty and wrong values, focus, a file of the wrong kind, one that is too large and one too many, no choice where one is needed, a free field without its choice and the other way round, success with the entry in the receiver, refusal, no answer, no script; each static form of the matrix once without an address and once with the receiver; a form with GET and a "sent" without a request are found | 5, 6 |
| P23a | One password for guests, for the whole site or a part of it, without accounts. Security review of its own. It stands here, directly after the first route with a server, because until then nobody can open a restricted page | `server/` folders, renderers, `harness/`; brief `en-wedding-guests` | Wrong password, many attempts, no session, end of the session, refusal in production without a secret; the check asks with and without a session; no protected page in the built files | 5, 8, 12 |
| P19a | Functions of the site itself: search, filter, gallery, downloads. With the search comes the control that leads to its page, because since P6b no link does. Above 200 pages the search index holds titles and descriptions only, and the report says so | `templates/common/src/`, components, renderers; brief `pl-ogloszenia-nieruchomosci` | Browser trial of each function in each variant, with and without a script | 5, 6, 12 |
| P19b | Content from elsewhere: `Embed` for map, media, booking page and chat after a click, captions; analytics after consent (157, 184) | components, renderers, `src/dependencies/detect.ts`, golden plans | Browser trial in each variant; no request to another server before the click | 5, 6, 12 |
| P20 | Content from another system: files as the base, entries from one file of the content folder (JSON or CSV), Sanity as a read-only source, the editor that the plan names. A link that fetches from the client's own system by itself is reported as unsupported | Reader of P11, `src/generator/` | Local stand-in; without network the build uses the files and says so; a file with a double id, a missing column and 300 entries | 4, 5 |
| P21 | Modernization: `business.existingPages`, the question which functions of the old site have to stay, old texts and files through the content folder with the origin `existing-site`, redirects, what is not moved (185). The list comes from the client or from an agent in the workflow `site-audit`, which gets its format | `src/brief/schema.ts`, `src/analysis/`, `src/generator/`, `workflows/catalog/site-audit.yaml`, `.claude/skills/nexora-intake/`, golden plans; brief `pl-szkola-podstawowa` | No double, chain, loop or conflict with a new page. Both modernization briefs are static, so a trial project with a server proves the real redirect; a static one says that it does not redirect yet. A limitation for each page without its text and for accounts, orders, bookings and comments, which cannot be moved | 1, 4, 8 |
| P22a | Selling without an online payment (149): list, product, basket, order, quote and reservation for collection through the form contract. With the basket comes the control that leads to it, and from it the way to the checkout | `src/analysis/`, `src/knowledge/`, `templates/`, golden plans; briefs `pl-pizzeria-zamowienia`, `en-parts-quote` | Browser trial of the basket in each variant; no page calls a request confirmed; the page from right to left | 5, 12 |
| P22b | Contract of a hosted checkout and Stripe in test mode, signed notification. Security review of its own | `templates/common/src/`, `server/` folders, renderers | Local stand-in, false and old signatures, no "paid" without the provider's answer, amounts only from the server | 5, 8 |
| P22c | PayU and Przelewy24 on the same contract | `templates/common/src/`, `server/` folders | The trials of P22b for each provider | 5, 8 |
| P23b | Accounts in development, member pages, profiles, lessons for buyers. With them comes the control that leads to the sign-in and to the account. Security review of its own | `server/` folders, renderers, golden plans; briefs `pl-kursy-online`, `en-community-forum` | The trials of P23a with accounts; access after a purchase in test mode and none without it | 5, 8, 12 |
| P24 | Client's brand material: dark ground, second colour, font file with the client's statement that its licence allows use on the web (159, 160) | `src/brief/schema.ts`, `src/generator/design/`, `templates/common/src/design/`; brief `pl-fotograf-slubny` | The grid of colours on both grounds, print, WOFF2 by its first bytes; no font without the statement | 3, 4, 12 |
| P25 | What is left of the planning rules (083, 088, 089, 091, 092), names that P8 closes although they are harmless ("Private prices", "Hidden pages of the town", an offer such as "Free coffee with the password …"), functions and names of pages in further languages than Polish and English (since P5 a question, `wishes-language`, says that they are hardly recognized), a wish for a language of the site in such words ("Englische Version", "Website auf Deutsch und Englisch": since P5 the question `locales` quotes it) or in a Polish or English form that is only asked about ("Polish website", "English and Polish, but no German"), a page's own language in such words ("Karriere nur auf Deutsch": neither followed nor asked about by itself), as a refusal or beside a function ("Bez tłumaczeń bloga", "Blog nie po angielsku", "Online booking, English only": since P5 a question, `page-languages`), a CMS planned twice, providers by trade, the trade of a beekeeping club (187). The workflows no longer ask an agent for what the generator has made: `core-development`, `content-production`, `cms-integration`, `forms-and-integrations` (182) | `src/analysis/`, `src/knowledge/`, `workflows/catalog/`, golden plans | Wordings in both languages; a static plan asks for no check on a server | 9, 10 |

**So that parallel work does not collide:**

- Only one pull request at a time changes planning rules, the plan or `tests/golden/`: the planning lane, and also P19a, P19b, P21, P22a, P23a, P23b
  and P24, which add briefs, fields or a dependency. The text of a workflow stands in the plans, so it counts too. P14, P18, P20, P22b and P22c change
  no plan; what they need there comes in P16, P17 and P25.
- A pull request that adds a field to the plan raises `ENGINE_VERSION` (170).
- Every change below `templates/` raises the version of the scaffolds in `src/generator/scaffold.ts` and the digests in
  `tests/scaffold-versions.json`. Of two such pull requests the second takes `main` first and then raises them again. This holds in every lane, also
  for a planning change such as P8 or P16.
- Never open together, unless one bundle carries both: two steps that change the three renderers (P6b, P11, P16, P18, P19a, P19b, P22a, P22b, P23a, P23b), or two that change
  the three layouts (P6b, P8, P10, P11, P17).
- `tests/roadmap.test.ts`, `tests/plan.test.ts`, `tests/generator-parts.test.ts` and `tests/scaffolds.test.ts` hold fixed lists of briefs. A pull
  request with a brief extends them. The test of the matrix needs a list of plans for each Part.
- A pull request with a brief writes the measured time of its CI job into its description. Above 12 minutes it does not merge before the job is
  faster: several tabs side by side first, then fewer pages in the brief.
- A Skill or an agent that a pull request makes outdated is changed in the same pull request.
- `en-conference-tickets` and `en-community-forum` replace the two `scenario-` briefs of `tests/example-projects.ts`, so that all six variants come
  from example briefs.

## Progress

Each row is one step, and "Bundle" is the pull request that carries it (table above). A row says "In progress" until the next change records its
merge.

| PR | Topic | Depends on | Bundle | State |
| --- | --- | --- | --- | --- |
| P1 | Assessment, this document, ADR-0009 | The report of Part II | A | Merged on 2026-12-27 as PR #44 (fa657d3) |
| P2 | Comparison with the assessment, split of the feature rules, drafts of the briefs | P1 | A | Merged on 2026-12-27 as PR #44 (fa657d3) |
| P3 | List of pages in the plan | P2 | B | Merged on 2026-12-28 as PR #45 (19a46ee) |
| P4 | Components for the first pages | P1 | B | Merged on 2026-12-28 as PR #45 (19a46ee) |
| P5 | Languages of the site | P3 | C | In progress |
| P6a | Shared page functions and dictionaries | P3 | C | In progress |
| P6b | Pages, routes and navigation in a project | P4, P6a | C | In progress |
| P7 | Check `pages`, status and result, six jobs in CI | P6b | D | In progress |
| P8 | Restricted sites in the plan | P5, P6b | D | In progress |
| P9 | Selling, booking and media recognized | P8 | E | Planned |
| P10 | `Header` with logo, action and languages | P4, P6b | D | In progress |
| P11 | Content model | P7 | E | Planned |
| P12 | Ordinary pages and legal pages | P9 | F | Planned |
| P13 | Policy check for content folders | P11 | G | Planned |
| P14 | Client content and files | P10, P13 | G | Planned |
| P15 | Second set of components | P4 | C | In progress |
| P16 | Formats and collections | P11, P12, P15 | F | Planned |
| P17 | Way to the main outcome and contact data | P10, P14, P16 | I | Planned |
| P18 | Forms | P16 | H | Planned |
| P23a | Password for guests | P8, P17, P18 | J | Planned |
| P19a | Search, filter, gallery, downloads | P16, P17, P18 | K | Planned |
| P19b | `Embed`, media, analytics | P9, P19a | K | Planned |
| P20 | Content from another system | P14, P16 | I | Planned |
| P21 | Modernization | P14, P17, P18 | K | Planned |
| P22a | Selling without an online payment | P9, P14, P16, P18 | L | Planned |
| P22b | Hosted checkout with Stripe | P22a | M | Planned |
| P22c | PayU and Przelewy24 | P22b | M | Planned |
| P23b | Accounts | P19b, P22c, P23a | O | Planned |
| P24 | Client's brand material | P14, P19a, P23a | L | Planned |
| P25 | Remaining planning rules and the texts of the workflows | P17, P19b, P20, P22a | N | Planned |

The closing change (the recorded matrix, the final report in the 22 points of the assignment, and the verdict) follows them and is not listed, as a
change cannot record its own merge.

## Completion criteria

Criteria 1 to 11 are those of the assignment (§18.1 to §18.11); 12 is what the roadmap adds. Each says how it will be proved.

1. **Pages:** every example plan that is not blocked gives every page that its plan lists, and none is left out silently. Proof: the check `pages` in
   every project of the matrix, compared by the engine with the plan; a page that is removed in a clone has to be reported.
2. **Routes and navigation:** every planned route exists in every language, every internal link leads to a page, and every page can be reached. Proof:
   `pages` and `links`; engine tests of addresses, parents and collisions.
3. **Design system:** every page is built from the components and takes no visual value from anywhere else. Proof: `design`, the contract test, and
   tests/scaffolds.test.ts for own markup in pages.
4. **Content and assets:** the content structures exist, available files are placed, and missing texts, files and languages are marked on the page and
   listed in the result. Proof: projects with a sample content folder and without one; tests that refuse drafts of facts, filler text and files
   without an origin.
5. **Functions:** every required form, interactive element and supported integration has a behaviour that a test shows, and no control pretends.
   Proof: unit tests of every state, browser trials against the local receiver and stand-ins in each variant, and a state with its evidence for each
   capability in the result. What is not built is exactly what §1.8 and §1.9 name.
6. **Frameworks:** the same logical cases pass in Astro, Next.js and SvelteKit, each static and with a server. Proof: the matrix of `npm run
   check:projects` in CI.
7. **Example plans:** every one that is not blocked is generated and checked; a blocked one gives no project. Proof: the same matrix, compared with
   the plans by tests/roadmap.test.ts.
8. **Security and isolation:** the rules of ADR-0006, the paths, the development secrets and the separation of client data hold, also for the content
   folder. Proof: the present tests, new ones for each new input, and the security reviews (P14, P22b, P23a, P23b).
9. **Regression:** every confirmed defect has a test, the negative cases of the assignment (§13.6) exist, and `npm run verify` passes.
10. **Documents and findings:** the documents describe what exists, no workflow, agent or Skill asks for work that the generator has done, every
    finding has a disposition, CI and the Graphify review pass, and the findings ledger has no open entry. Proof: tests/roadmap.test.ts, `npm run
    check:ledger`, the record of each merge.
11. **Exit criterion 2 of Stage II** can be settled with this evidence, with the limitation under "Decisions". Proof: the results of the matrix with
    pages and capabilities for each plan. Stage II stays open: Part IV remains.
12. **Components and formats** (roadmap): each further component passes the contract test and stands in the catalogue, and each format of the scope
    has an example brief whose plan names the format and gives a project. Proof: the contract and catalogue tests; golden plans and matrix of the 13
    briefs.

## 1. Assessment

Done on 2026-12-27 at cdd7fc6 in seven parts: generator, plan contract, planning rules, example briefs, design, functions, content. It planned all 11
example briefs and 13 drafts of new ones, further trial briefs and 51 single wordings. It tried prototypes of the split, the page model, the form
contract, a dark palette and a table. No project was installed or built for it, and no framework ran a new component. The wordings quoted in 172 to
176, 179 and 184 were planned once more at 31b1fc2, with the results that §2 gives.

**Gate of the assignment (§0):** Part II is complete with the verdict READY WITH DOCUMENTED LIMITATIONS ([PART-II §3.9](PART-II.md#39-verdict)).
P1 and P2 are merged only after its final report, which the user got on 2026-12-27. The assignment puts the assessment and the implementation after that report,
too. Later on the same day the user allowed steps of this Part to begin earlier, but only those that do not collide with the closing of Part II. So
the assessment, which only read the repository, was done before the report. The split of the feature rules and the drafts of P2 were prepared before it
too, outside `main`.

**Comparison after the closing** (assignment §0.1), the first step of P2, done on 2026-12-27: the branch of P1 and P2, which holds the closing
corrections of Part II, against cdd7fc6. Those corrections are on `main` since d7013cc (#43). The tables of §1.1 and §1.2 keep what the assessment read.

- **Changed since then:** the closing corrections of Part II, P2 itself (the split, the test of its order, the drafts) and the documents. The
  corrections are four: the question about what a feature names beside a capability now also reads what is wanted after a refusal and what stands before
  "customer panel", tables in a text keep their words and numbers whole (166), a check waits only for a page that the browser leaves for another one
  (GF-0223), and a task within a task keeps its lower priority. In the templates `design.css`, `openPage` of the harness and one comment changed. The
  example briefs, the golden plans, the workflows, the plan contract and the generator are the same.
- **Result:** no decision, phase or place in the sequence changes.

| Compared | At the assessment | Now |
| --- | --- | --- |
| Plans of the 11 example briefs | 40 features, 1 of them bespoke | The same 11 plans |
| Plans of the 13 drafts | 81 features, 42 of them bespoke | The same 13 plans. One draft got another made-up address of the old site, and its plan differs only in that address |
| 21 further trial briefs, the 51 single wordings, and 17 wordings and 4 briefs that §1 and §2 quote | Planned or read by the assessment | The same |
| Feature rules | `features.ts` with 4,157 lines | `features.ts` with 271 lines and ten modules with 150 to 591 lines, 4,342 together |
| Old and new feature rules on every text of the tests, briefs, drafts and fixtures | Trial split: 19,789 texts and 1,603 plans, no difference | 19,968 texts, no difference. Of 1,618 plans one differs: it has the new question about what is wanted after a refusal |
| Ordinary page by default, tried again on the present rules | 390 of 922 bespoke texts became pages, 267 of 5,618 tests failed | 390 of 922, and 266 of 5,625 tests failed. The one less is the policy check, which had failed only because the copy had no `README.md`. The golden plans still do not notice |
| Components, and forms, frames or pictures in them | 17, none | 17, none |

Not measured again: the time in CI. The trial of the catalogue in CI now looks at more tables and one width more. The times that P7 measured are in §1.10.

### 1.1 Starting point

| Area | State |
| --- | --- |
| Pipeline | Sound; it needs no second generator. Pages can enter at one place, `renderScaffold`. Dry run, path check, commit and comparison of the files then cover them |
| Pages | A start page in each language and a 404 page, whatever the plan asks for. The language links lead only to start pages, and no project has a menu |
| Plan | No page, address, navigation, section, form field or contact data. `standardPage` is one yes/no per feature, which may name two pages |
| Page model | A prototype fitted all 11 example plans and 8 trial plans and refused ten of ten planted defects. It is a probe, not product code |
| Feature rules | `features.ts` has 4,157 lines. A trial split into ten modules had no import loop and gave the same for 19,789 texts and 1,603 plans |
| Ordinary page by default | In a trial 390 of 922 bespoke texts of four test files became pages, real functions among them, and 267 of 5,618 tests failed. The golden plans did not notice |
| Status | Depends on warnings only (167) |
| Content | A plan holds a name, languages and a colour that visitors may see. The rest is written to NEXORA and must never reach a page |
| Files | No way in: the brief has only yes/no and readiness |
| Components | 17, enough for most sections. The first gap is a picture: no component writes an `<img>`, and a page may not |
| Functions | No form, request or frame in any template. A prototype of the form contract passed its eight trials in plain Node.js, not in a framework |
| Providers | Only Stripe, PayU, Przelewy24 and Sanity are named in the example plans |
| Modernization | A type, an address and a workflow for an agent; no list of old pages |
| Time in CI | 4.5 to 6.5 minutes per framework of 20. By estimate a page costs 0.25 to 0.7 s per run, so about 1,000 pages reach the limit of the harness (10 minutes). Seven of the 13 drafts are Astro sites, so by estimate the Astro part would need 10 to 14 minutes with real pages. The same step took 142 to 256 s on different runners |

**What a plan can tell a generator** (the 13 kinds of information of the assignment, §4.2):

| Information | In the plan today | Filled by |
| --- | --- | --- |
| Complete list of pages | No. One yes/no per feature, which may stand for two pages | P3 |
| Purpose and type of a page | No | P3 |
| Navigation | Only a sentence in a workflow | P3 |
| Content sections | No | P3 |
| Components | No, and none needed: they follow from the kind of a block | Generator, P6b |
| Forms and their fields | Only that there is a form. Files, filters and recipient are lost | P3; purposes in P18 |
| Interactive functions | 15 capabilities; a bespoke one only as text | P3, P9 |
| External integrations | Structured, with ids. The provider is mostly open, and none is tied to a page | P3, P9 |
| CMS | An id, but empty where the plan only recommends two | P16 |
| Shop | An id, `null` in all examples; number and source of the products only as a question | P9 |
| Languages | Structured. The words of a feature may be in another language than the site: each is read for its own, and a question names what is doubtful | Done in P5 |
| Assets and content | One level for the whole site; `assets.images` is read by no rule | P11, P14, P17 |
| Dependencies of a page | No | P3 |

Beyond these 13 there is no place for contact data (P17), the pages of an old site (P21), and the format (P16). Who may see a page stands in `access` since the plan of P8.

### 1.2 Coverage of the example plans

"Pages" counts kinds of pages with the start page, without the 404 page, legal pages and further languages. It is a reading of the plans by hand: the
plans have no list yet, and P3 will give the binding number. Every plan is `ready-with-assumptions` except the blocked one. Needs that all share
(frame, `Section`, `Heading`, `Text`, `Link`) are left out. "Expected" is the highest honest result while the brief gives no content and no account:
always with warnings.

| Example | Type | Framework, runtime | Languages | Pages | Functions | Integrations (provider) | Components beyond the frame | Expected: what stays open |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| clinic-modernization | modernization | Astro, static | pl, en | 4 | Booking, two languages | Booking (none), old site | `Card`, `Figure`, `Select`, `Embed` | Booking address, doctors, list of old pages |
| en-blog-cms | blog-content | Astro, static | en | 5 | Blog, search, newsletter | CMS (not settled), newsletter (none) | `Card`, `Prose`, `Badge`, `Pagination` | Address for the newsletter, choice of the editor |
| en-outdoor-shop | e-commerce | Next.js, server | en, de | 12 | Shop, payments, accounts, booking, blog, search, newsletter, chat, analytics | Stripe; CMS (not settled); shop platform, sign-in, database and the others (none) | `Choices`, `Table`, `Breadcrumbs`, `Pagination`, `Rows` | Platform or test keys, most providers; stock and order history **unsupported** without a platform |
| eshop-handmade | e-commerce | Next.js, server | pl, en | 6 | Shop, payments, newsletter | Przelewy24; platform and newsletter (none) | `Card`, `Figure`, `Select`, `Breadcrumbs` | Platform or test keys, address for the newsletter; stock and discount code **unsupported** without a platform |
| eshop-missing-payment | e-commerce | Next.js, server | en | 0 | — | — | — | **Blocked:** no project |
| member-portal | web-application | Next.js, server | en | 3 | Accounts; bespoke training plans | Sign-in, database (none) | `Card`, `Input`, `Table`, `Text` | Accounts in development only; training plans **unsupported** |
| pl-architecture-portfolio | portfolio | SvelteKit, static | pl | 5 | Contact form, gallery, CMS | Sanity; e-mail (none) | `Figure`, `Prose`, `Textarea` | Sanity project, address of the form |
| pl-bakery-website | marketing-site | Astro, static | pl | 4 | Order form, gallery, map | E-mail (none), map | `Figure`, `Rows`, `Embed` | Address of the form, hours, pictures |
| pl-foundation-donations | marketing-site | Astro, server | pl | 7 | Donations, volunteers' form, news, downloads | PayU; CMS and e-mail (none) | `Choices`, `Checkbox`, `Prose` | Test keys, address of the form, editor |
| pl-restaurant-booking | marketing-site | Astro, static | pl | 5 | Booking, gallery, map | Booking (none), map | `Figure`, `Rows`, `Embed` | Booking address, dishes and prices |
| saas-landing-minimal | landing-page | Astro, static | en | 1 | Waitlist | Newsletter (none) | `Input`, `Button`, `Notice` | Address for the waitlist |

A static Next.js site and a SvelteKit site with a server come from no example brief yet; two of the new ones do that (P16, P23b).

### 1.3 Components and their need

What Part II did not build. The 17 of that Part keep the needs of [PART-II §1.3](PART-II.md#13-components-and-their-need). P4 built `Rows`,
`Badge` and `Accordion` and the new looks of `Figure`, `Grid`, `Card` and `Text`. The assessment drafted the compact grid with two columns
on a phone and four on a wide screen. It has as many as fit, from two to four: beside a side column, four fixed ones would be about 97 px
wide at 768 px. On paper a closed `Accordion` shows its answer. The rule of Part II, that a word breaks from 15 letters on, does not hold in
a compact card: its line has about 118 px on a phone of 320 px and 138 px on one of 360 px. There a title has the size of the text, and it
and a badge break from 10 letters on. A long Polish word such as "Personalizowane" still breaks at any letter at 320 px in Chrome, which
does not know Polish, unless it has a soft hyphen. A large number is smaller where seven digits would have no room, also inside a card in a
compact grid, and breaks only where it is longer than its place. It is never smaller than 0.625rem, so in a card inside another one seven
digits break on a phone of 320 px with text of 200 %. On such a phone a number in a card of the normal size or in a `Notice` is also smaller
than the note below it, because its digits stay whole. With text of the usual size a number that stands directly, or in a `Stack` or
`Cluster`, in one card is larger than its note at every width: for that, a compact grid with numbers in normal cards has one column on a
phone of 320 px. In a further box with a padding of its own (a `Notice`, an `Accordion` or a second card in the card) it can be smaller than
its note; no page is built so. In a row of things, such as beside a button in a `Cluster`, a compact grid with numbers has one column of
8.5rem, or of as much more as the padding of a card in it takes, or less where there is no room for it. In a `Cluster` inside such a grid a
number and its note are as wide as their content where a `Stack` or a list item of the `Cluster` holds them itself, and else 8.5rem wide.
With forced colours every list that opens, also the select and the menu of Part II, shows the arrow of the browser.

P15 built `Table`, `Choices`, `FileField`, `Breadcrumbs` and `Pagination`. None needs a script. What they leave to a page or to a later step:

- `Table` has one row of column names and no merged cells, and it neither sorts nor filters. A cell is a text or a link. A table with
  merged cells still comes from a CMS or a file, through `Prose`. On paper a long word of a table with many columns can break at any
  letter, and so can a number where a row of them is wider than a sheet, or the last columns would be lost. The build counts letters for that, for an
  upright sheet of A4: in a narrower place on paper a table of large numbers can still run over its edge.
- `Choices` does not tie its free field to the choice beside it, and a browser knows no "at least one" of several checkboxes. The code that
  reads a form has to check both (P18).
- `FileField` only lets a visitor choose. The address that takes the files, and its checks of kind, size and number, belong to the form contract
  (P18). The browser writes the words on the button, in its own language and not in that of the site.
- `Pagination` gets every address from the page, so a list of many thousand pages hands over as many entries. Which address a page has is
  decided with the collections (P16).

P15 also closed two gaps of the design system that the first components had left. At 320 px with text of 200 % (WCAG 2.2, 1.4.4 and 1.4.10) a table of
two columns in a client's text made the page 192 px wider than the window: each of its columns is at least 7.5rem wide. Now a table that has no
room scrolls in its own box, also one that stands in a cell, a list or a quote, a cell that an editor forbade to break its line does so all the
same where the table cannot scroll, and the check `responsive` opens every page in this view too. On paper
the text of the main button was nearly white on white, as a browser prints no grounds unless it is asked to. It is dark there now, and a test
in each project wants that of every look on the main colour. Cards and buttons are not torn between two sheets, and a heading
goes to the next one with the card below it.

Left as it is: on paper a long word in the first row of a table of a client's text can still break at any letter. A table there whose
frame is a cell of another one inside a compact card can stand out of the card by a few pixels, and one of six or more columns in such a card
on paper, where nothing scrolls, by more. Before a card that is longer than a sheet the rest of the sheet stays empty: CSS cannot ask how long a card is.
Something with a fixed width that an editor put into a cell of a table of two columns, such as a player for sound, can be wider than a phone.
A table in Chinese, Japanese or Korean with more than four columns, one of them a long text, can have only one letter in a line on a narrow phone: CSS cannot tell a column
of names from one of numbers, and those must not scroll where they have room.

P10 built the new `Header`: a logo in the place of the name, the entries, up to three languages by their own names, and one action. More than three languages would not
fit into a line of a phone, so one entry leads to the whole list in the footer. The entry of the page itself and the one above it are marked, and
a title in another language has its own `lang` and `dir`. On a small screen one button opens entries and languages, without a script, and the action is always seen. What is left:

- The pages fill the entries and the languages. **No page has a logo or an action yet:** the logo comes with the client's files (P14), the action with the way to
  the main outcome (P17). Until then only the catalogue and the trial in the browser show them.
- Each page below another one shows the way up to the start page above its heading, with `Breadcrumbs`, whose entries can now name a language and a direction of their own.
  **No plan has such a page yet** but that of a single entry, which comes with the entries (P16). So the trial makes a site with pages on three levels, in English and in Arabic without a title.
- With six or more entries the list takes a row of its own below the languages and the action, but comes before them in the HTML. A visitor with the keyboard therefore
  reaches the lower row first.
- A long name in one word breaks on a phone at any letter and without a hyphen, because a name has no language.

| Component | Needed by |
| --- | --- |
| `Figure` with a picture and a look for a missing one | Bakery, restaurant, portfolio, both shops, clinic, blog; almost every trade |
| `Header` with logo, action and languages | Every site with a brand, trades that live from calls, every multilingual site |
| `Grid` compact and side, compact `Card` | Shops, galleries, listings, documentation, accounts |
| `Rows` | Prices, menus, opening hours: restaurant, bakery, local trades, parish |
| `Badge` | Tags of a blog, new or sold out, allergens, categories |
| `Accordion` | Questions of clinics, law firms, public bodies, courses |
| `Table` | Size and data tables, timetables, programmes, orders of an account |
| `Choices` | Amount of a donation, answer to an invitation, filters, booking options |
| `FileField` | Applications and quotes, only where a server or a service takes files |
| `Breadcrumbs`, `Pagination` | Sites with a second level; collections, blog, search |
| `Embed` | Maps, films, booking pages, transmissions, after a click |
| `Text` for a figure | Results in numbers, only with a source from the client |

Not built, as no plan needs them or something simpler does it: carousel, tabs, dialog, drop-down menu, icons, text over a picture. Their absence is
said in the document of the format that asks for one.

### 1.4 Dependency register

| Dependency | Class | Evidence and place |
| --- | --- | --- |
| Loading and verification of a plan | READY | `verifyPlan` compares every top-level field, so `site` is protected without a change |
| Isolation, path checks, commit, move in one step | READY | ADR-0006; dry runs of all plans |
| Template folders and versions of the scaffolds | READY | `src/generator/scaffold.ts`; the digest test |
| A blocked plan gives no project | READY | `eshop-missing-payment`: exit code 2 |
| Language and direction of a page, start page per language | READY | `templates/common/src/locales.ts`. No example has a language from right to left yet: `en-parts-quote` (P22a) |
| Secrets of a project | READY | `harness/project.ts`; the result gives names only |
| Second generation of a project | READY WITH DOCUMENTED LIMITATIONS | It is refused; a new plan needs another projects folder or the removal of the old project |
| 17 components, contract, catalogue, check `design` | READY WITH DOCUMENTED LIMITATIONS | [PART-II §3.7](PART-II.md#37-findings-and-limitations): no program judges the look |
| The 11 example briefs | READY WITH DOCUMENTED LIMITATIONS | They hold no facts and no files, so their projects end with warnings |
| Protection of client data | READY WITH DOCUMENTED LIMITATIONS | A brief accepts personal data in its notes; no sentence of it reaches a project. A content folder is not known yet (P13) |
| Ids of dependencies and providers | READY WITH DOCUMENTED LIMITATIONS | Enough to choose an adapter; most providers are open, and some plain names are missed (173) |
| Configuration of the CLI, package entry (033, 040) | READY WITH DOCUMENTED LIMITATIONS | Nothing in this Part needs them (§1.6) |
| Split of the feature rules (078) | IMPLEMENT IN THIS PART | Done in P2, without a difference (§1, "Comparison after the closing") |
| List of pages, agreement, version (085) | IMPLEMENT IN THIS PART | No field in `ProjectPlanSchema`: P3 |
| Pages, routes, navigation, error pages | IMPLEMENT IN THIS PART | §1.1: P6a, P6b, P10, P11 |
| Status, result version 3, check `pages`, pages in the metadata | IMPLEMENT IN THIS PART | Done in P6b and P7 (§1.10); later steps fill the places that are empty today |
| Languages, restricted sites, selling, booking, media, ordinary and legal pages, formats, collections, main outcome (045, 149 to 153, 155 to 158) | IMPLEMENT IN THIS PART | Each still shows in trial plans: P5, P8, P9, P12, P16, P17 |
| Content model, dictionaries, missing facts | IMPLEMENT IN THIS PART | The pages of a project have no content yet: P6a, P11 |
| Client content, logo, pictures, font | IMPLEMENT IN THIS PART | `generate` takes only a plan: P13, P14, P24 |
| Contact data | IMPLEMENT IN THIS PART | `business.phone` is refused as an unknown field: P17 |
| Forms, optional variables, delivery | IMPLEMENT IN THIS PART | Since P8 a variable of `src/env.ts` may be optional (`optionalEnv`, in SvelteKit the rule `optional`); a missing one of the others stops the build. P18 uses this for the address of a form |
| Search, filter, gallery, downloads, maps, booking, chat, analytics | IMPLEMENT IN THIS PART | No account or only a public address: P19a, P19b |
| CMS as a source, entries from a file | IMPLEMENT IN THIS PART | `sanity` in one plan, an open choice in three: P16 (choice), P20 |
| Hosted checkout in test mode; orders without payment | IMPLEMENT IN THIS PART | Three providers named; signature tried in a prototype: P22a, P22b, P22c |
| Accounts in development, protected pages | IMPLEMENT IN THIS PART | `scrypt` and `node:sqlite` tried on Node.js 24: P23a, P23b |
| Old pages and redirect data | IMPLEMENT IN THIS PART | Only an address in the brief: P21 |
| Further components, brand material (154, 159, 160) | IMPLEMENT IN THIS PART | 24,576 dark palettes tried, none unreadable: P4, P10, P15, P24 |
| New example briefs | IMPLEMENT IN THIS PART | 13 drafts, planned; 42 of their 81 features are bespoke today, by reading 29 of these are ordinary pages or lists |
| Time in CI | IMPLEMENT IN THIS PART | Done in P7: six jobs in place of three and a budget of 12 minutes for each (measured on a computer here: §1.10); P16: a sample of equal entries; several tabs side by side when a job comes near the budget |
| Test of the coverage of types, formats, trades and languages; own briefs for subscriptions, files after purchase, passes, several sellers | DEFER TO A NAMED LATER PART | Stage II Part IV. The question, dependency and pages of these kinds come here with planning tests (P9, §1.8) |
| Charges that repeat, protected files after a purchase, validity of a pass, accounts and payouts of several sellers | DEFER TO A NAMED LATER PART | Stage III Part II; until then unsupported (§1.8). Each needs a store in production, a contract of the client with a provider, or both |
| Bespoke functions; a forum of the site itself; a provider without an adapter; a link that fetches from the client's system by itself | DEFER TO A NAMED LATER PART | Stage III Part II, with the workflows of the plan (decision 5). Its exit criterion 1 already wants every workflow of a plan carried out; its scope names it since version 1.8 |
| Other browsers, screen readers, comparison of pictures, that a restricted site is not indexed | DEFER TO A NAMED LATER PART | Stage III Part III |
| Smaller versions of pictures | DEFER TO A NAMED LATER PART | Stage III Part III measures performance; in its scope since version 1.8. A large picture gives a warning here |
| Redirects of static sites; `hreflang`, canonical addresses and sitemap while the domain is not known | DEFER TO A NAMED LATER PART | Stage IV Part I, in its scope since version 1.8: only the host can do the first, and the others need the final address. With a known domain P11 writes them |
| Production database, live keys and webhooks, real provider accounts | DEFER TO A NAMED LATER PART | Stage IV Part I; assignment §16.3 |
| Checkout, stock and orders on a shop platform | BLOCKED | `commerceId` is `null` in both shops: the choice and the paid account are the client's (`NEXORA-OP-1` §4.1). It blocks no pull request: P22a to P22c build list, product, basket and the hosted checkout of the named payment provider, without stock and order management, and say so |

### 1.5 Industries and formats

What more trades and formats need was looked for in every part, as the roadmap asks (§4). No format needs a component outside §1.3 or another project
type. The new briefs, eight of them in Polish, all of made-up clients:

| Format or trade | Brief | What it proves | Comes in |
| --- | --- | --- | --- |
| Association or parish | `pl-parafia` | Ordinary pages, rows of hours, notices, transmission from elsewhere | P12; the transmission in P19b |
| Public institution | `pl-gmina-urzad` | Notices, service cards, accessibility statement, a language without a dictionary | P16 |
| Event | `en-conference-tickets` | Programme as a table, speakers, way to the outside ticket system; static Next.js | P16 |
| Documentation | `en-software-docs` | Side column, contents, code, links to other versions | P16 |
| Local trade | `pl-hydraulik` | A page whose action is a call | P17 |
| Directory or listings | `pl-ogloszenia-nieruchomosci` | Collection with filters and a page for each entry | P19a |
| School | `pl-szkola-podstawowa` | Calendar, menus, modernization | P21 |
| Food orders | `pl-pizzeria-zamowienia` | Order without an online payment | P22a |
| Wholesale | `en-parts-quote` | Quote basket, data table, right to left | P22a |
| Course platform | `pl-kursy-online` | Lessons for buyers only, outside video with captions | P23b |
| Community | `en-community-forum` | Members and profiles on a SvelteKit server, reports through a form; no forum of its own ("Decisions") | P23b |
| Private occasion | `en-wedding-guests` | Restricted site, answer to an invitation | P23a |
| Artist or photographer | `pl-fotograf-slubny` | Dark ground, albums, galleries for single clients | P24 |

Before a brief is added, its name is checked against real businesses. Every new rule also gets wordings that the drafts do not use, in both languages.
One improvement that the scope of the roadmap did not name was found: contributions of visitors (a review, a guest book, a condolence, a signature
under a petition) that go to the client first and stand on the site only after the client has read them. Funeral homes, associations, hosts and
foundations need it. It is a purpose of the form contract and no new system, so P18 adds it, and the scope of this Part names it since version 1.8.

### 1.6 Dispositions of what Parts I and II handed over

| Item | Class | Reason and place |
| --- | --- | --- |
| Pages composed from the components of Part II | IMPLEMENT IN THIS PART | P6b, then every page type |
| Split of the feature rules (078) | IMPLEMENT IN THIS PART | Done in P2, before the first new rule |
| List of pages (085) | IMPLEMENT IN THIS PART | P3, before the first page |
| Better language detection (045) | IMPLEMENT IN THIS PART | Done in P5; functions and further pages in other languages than Polish and English in P25 |
| Configuration of the CLI, package entry (033, 040) | READY WITH DOCUMENTED LIMITATIONS | Known limitation: `--catalog` and an import of the package have no user in this Part. They wait for the first one outside this repository |
| Time and tentative wording, mixed features, lists, notes and refusals, language names, rebuild wording (rests of 083, 088, 089, 091, 092); a CMS planned twice | IMPLEMENT IN THIS PART | "Later", which blocks a plan wrongly, in P9; the rest in P25 |
| 149 Kinds of selling, orders without an online payment | IMPLEMENT IN THIS PART | Recognition, question and dependency in P9, pages and functions in P22a to P22c; what stays unsupported is in §1.8 |
| 150 Collections | IMPLEMENT IN THIS PART | P16 |
| 151 Ordinary and legal pages | IMPLEMENT IN THIS PART | P12 |
| 152 Formats | IMPLEMENT IN THIS PART | P16 |
| 153 Restricted sites | IMPLEMENT IN THIS PART | Done in P8 but for the protection, which comes with P23a and P23b; the check of indexing is Stage III Part III |
| 154 Components | IMPLEMENT IN THIS PART | P4, P10, P15, P19b |
| 155 Booking wording | IMPLEMENT IN THIS PART | P9; examples of providers by trade in P25 |
| 156 Languages of a translator | IMPLEMENT IN THIS PART | Done in P5 |
| 157 Media from elsewhere | IMPLEMENT IN THIS PART | Recognition and dependency in P9, `Embed` and captions in P19b |
| 158 Way to the main outcome | IMPLEMENT IN THIS PART | P17 |
| 159 Dark ground; 160 second colour and typeface | IMPLEMENT IN THIS PART | P24 |
| 161 Example brief for each page type and format | IMPLEMENT IN THIS PART | §1.5; Part IV closes what is missing |
| Dark mode of a logo, clipped content, other browsers | DEFER TO A NAMED LATER PART | The question about a logo for a dark ground is in P24; the rest is Stage III Part III |

### 1.7 Risks

| Risk | What this Part does about it |
| --- | --- |
| The default page hides a real function | It comes after the rules that recognize functions; one question lists every page read by default; changed tests are read one by one (P12) |
| Complete only on paper: empty pages count as pages | Missing facts are marked, counted and listed; a required one keeps the status at "with warnings" |
| Exit criterion 2 cannot be met to the letter | The limitation and the proposed wording stand under "Decisions" |
| Most projects end with warnings, which can look like a failure | The report says for each open point who has to act |
| A new closed value raises `schemaVersion` again and again | A table by hand of the kinds that the 24 briefs and the kinds of selling need in the end, before P3 is merged |
| Pull requests on templates collide | The rules below the sequence |
| CI grows beyond its limit | Logic in fast tests, one clone per variant, small briefs, six jobs with a budget of 12 minutes, and the measured time in each pull request with a brief |
| A long list ends without a project, because all checks together have 10 minutes | A sample of equal entries, with a test of 300 (P16) |
| The content folder is untrusted: paths, links, size, SVG with code, place data in photos | P14 with a security review of its own |
| Sign-in and payment notifications are written by hand | P22b, P23a and P23b with reviews of their own; test keys and development only |
| A static form has no second check or limit of its own | Said in the report; the receiver has to do it |
| Nobody can use a guest site before P23a: its closed pages answer with the status 403 | The plan says which pages are not public and asks about it. The result of its project has a warning and a limitation of high severity, and its pages have `noindex`. Nothing is put online in Stage II, and P23a comes directly after the first route with a server |
| An address made from a title changes when the client words the wish differently | The report of the plan names such addresses; a project that stands is never changed by a new plan |
| A search index too large for a phone: 2.6 MB for 1,000 pages in the prototype | A smaller index above 200 pages, and the report says what it leaves out (P19a) |
| A text of the client can look like a secret to the check `project`: a value with a digit under a name that ends in "token" or "password" | Fixed names of the content fields that do not end so, and such texts in a test (P14) |
| Texts in German, Ukrainian and Arabic are checked by nobody here | Said in the report; German should be read by a native speaker |
| Statements about providers and some about the frameworks come from general knowledge or documentation | Each is tried or read before its pull request builds on it (P6a, P11, P18, P20, P22b, P22c) |

**Not verified:** the JSON import in the three builds (the data file of the pages is TypeScript and was tried); the second route on Vercel, Netlify and Cloudflare, above all the rewrites of Next.js together with its `proxy.ts`; forms of a static site against
real services; redirects of a static SvelteKit site; the limits for files and old pages; whether the names of the drafts are free.

### 1.8 Kinds of selling

The roadmap gives each kind its own question, dependency and pages. P9 brings all of them with a planning test for each kind. The last column says
what a project does at the end of this Part; "unsupported" means a notice on the page and a line in the report (decision 5).

| Kind | The plan asks | Dependency | Pages | Function in a project |
| --- | --- | --- | --- | --- |
| Goods | How many products, from which source, how they are delivered, who takes the payment | Payment provider; shop platform when stock and orders are wanted | List, product, basket, checkout, result | Built: basket in P22a, hosted checkout in test mode in P22b and P22c. Stock and order management unsupported without a platform |
| Tickets | Which system sells them | Outside ticket system | Event with the way to that system | Built as a link (P16). A sale of its own is unsupported |
| Food orders | Collection or delivery, area, payment | Address for the orders | Menu, basket, order | Built without an online payment (P22a) |
| Quote basket | Who receives the requests | Address for the requests | List, product, basket for quotes | Built (P22a) |
| Reservation for collection | Who confirms, how long it is kept | Address for the reservations | List, product, reservation | Built as a request that is not confirmed yet (P22a). The stock is not checked |
| Subscription with recurring charges | What is charged, how often, how it ends | Payment provider that charges again by itself | Offer, terms | Offer built (P9, P12). The charge is unsupported |
| Files after purchase | Which files, how long the way to them is open | Payment provider, protected store for the files | List, product, checkout, result | Checkout as for goods. The delivery of the file is unsupported |
| Passes | What a pass is valid for, who checks it | Payment provider, or the client's system for passes | Offer, checkout, result | Sale as for goods. Validity and entries are unsupported |
| Several sellers | Who sells, who is paid, what the operator keeps | Marketplace platform with payouts | List, product with its seller | List built as for goods. Accounts of sellers and payouts are unsupported |

### 1.9 Functions that stay unsupported, by brief

Read from the features of the 11 present briefs and the 13 drafts. What only waits for an account, an address or content is in §1.2.

| Brief | Not built in this Part | Why, and what would change it |
| --- | --- | --- |
| member-portal | The training plans made by AI | Bespoke; Stage III Part II |
| en-outdoor-shop | Stock and orders, and so the order history in the account | They belong to a shop platform, which the client has to choose |
| eshop-handmade | Stock and orders, the discount code of the newsletter | As above |
| pl-kursy-online | Progress in a course, the certificate | Bespoke; Stage III Part II. Lessons for buyers only are built (P23b) |
| en-community-forum | Topics with replies, the queue of the moderators | See "Decisions"; an outside forum of the client replaces them |

`eshop-missing-payment` gives no project. The other 18 briefs name no function that the engine cannot build. Five wordings that look like one are read
so: the version switcher of `en-software-docs` is a list of links to the other versions; the tickets of `en-conference-tickets`, the public register
of `pl-gmina-urzad` and the school diary of `pl-szkola-podstawowa` are ways to another system; the live transmission of `pl-parafia` is an `Embed`. P3
fixes this reading in its table, and the result of each project shows whether it holds.

### 1.10 What P7 compares, and the measured times

**Built.** The check `pages` of a project asks for every planned page in every language, also for one that no link leads to. The engine compares what it found with the
plan itself, before the commit. The result of a run says for each page, function, connection, place for a file, text and language what its state is, and for each limitation its
effect, its severity and what becomes of it. In a clone of each of the six variants fourteen defects are planted: a page is missing in the site, and another one also in
`nexora.project.json`; an address is another one; a block, a form, a connection and a language are missing; the titles of two pages are changed over, and those of two blocks of one page;
nothing leads to a page; one block has the attribute `hidden`, one is empty, and one is hidden by the styles; a public page has `noindex`. With a server the route for requests is missing, too, and a closed page has no `noindex`. Each has to be reported exactly once.

In the same clone a site is built that search engines may not list. With a server it is one page for the guests of a wedding, so the start page itself is closed; without a server, which can keep nobody out,
it is a site that is only not to be found. Every page has to have `noindex`, also the one for unknown addresses; `/robots.txt` and `/sitemap.xml` are not there; no public page and no file that everybody can open
holds a part of the closed page; and a link leads from the sign-in to the start page (`tests/planted/closed.ts`).

**Not built, and said so in the result:**

- **No plan reaches `generated` yet.** Almost every block still shows a notice. And the title of the introduction of the start page is `null` in all 24 plans of the
  example briefs and the drafts, because it is a sentence of the client; P11 has to say where the comparison takes it from.
- **What the comparison of the titles leaves out:** a block with the same title as its page has no heading of its own, so nothing is compared there. A block that shows nothing but its heading counts as
  one with a text: the check does not know the titles, and a sentence of the client can stand in a heading.
- **What is hidden in another way:** a block that is transparent, has `visibility: hidden`, stands outside the window or under something else is not reported. A script may bring it in, and no rule tells
  that from a mistake.
- Restricted pages are closed to everybody, also to those whom they are for, until P23a and P23b let these in. The warning and the limitation name them. The variable `OPEN_CLOSED_PAGES` opens them for a
  trial; whoever sets it on a server that others reach shows them to everybody, and only the log of that server says so.
- `assets` counts every place as missing (P14), and no plan has a block for media yet (P9). `content.open` of the harness is `null` until the content comes (P11).
  No connection has names of variables, as none is built.
- Of the functions only the choice of the language has a test that is named as evidence. Every other one says `not-tried`.
- `responsive` and `design` open a page only when a link leads to it. The result of a payment, for one, is asked for and compared, but not measured.
- The second request with a session (P23a), the second build of a static form (P18) and the ids of entries from the reader of the content (P16) come with those steps.

**The time that the checks have** was 10 minutes for every site. It is now 10 minutes, 1.5 seconds more for each page in each language, and 10 seconds for each language.
Measured with Astro and static files only, on a computer with 4 cores that was busy with other work; the load is the number of tasks that ran or waited:

| Site | Load | Time of all checks | Limit |
| --- | --- | --- | --- |
| 26 page versions, 2 languages | 4.5 and 9.0 | 54 s and 66 s | 10 min 59 s |
| 40 page versions, 20 languages | 8.4 | 3 min 1 s | 14 min 20 s |
| 492 page versions, 3 languages | 6.8 and 12.3 | 8 min 16 s and 12 min 36 s | 22 min 48 s |

The CI of a project (`templates/common/.github/workflows/ci.yml`) has the same time as the engine: 10 minutes for the install and the browser, and the time of the checks for
the planned pages (`ciMinutes`). It is 21 minutes for a small site. The README of each project says to raise it when the site grows far beyond its plan.

On the large site `responsive` took 290 s, `design` 175 s and `pages` 1 s. Next.js and SvelteKit were not measured with a large site.
These times are from before the fifth view of `responsive`, 320 px with text of 200 %, which makes that check longer by about a quarter (calculated, not measured).

**The six jobs** of `generated-projects`, each run once on the same computer, one after another. The time is that of `npm run check:projects` for the variant: every example project, the clone, and
all trials in it. The policy check, the install and the browser come on top in CI. **Their time in CI is not known before the first push:**

| Variant | Projects made | Time | Of it the clone with its trials |
| --- | --- | --- | --- |
| Astro, static | 5 | 9 min 29 s | 5 min 6 s |
| Astro, server | 2 | 5 min 13 s | 3 min 29 s |
| Next.js, static | 1 | 6 min 38 s | 5 min 16 s |
| Next.js, server | 3, and one blocked plan | 7 min 45 s | 4 min 8 s |
| SvelteKit, static | 1 | 5 min 41 s | 4 min 24 s |
| SvelteKit, server | 1 | 5 min 6 s | 4 min 7 s |

The load after each run was between 6.2 and 8.7: other work ran on the computer at the same time.
Every project ended as `generated-with-warnings`, every planted defect was reported exactly once, and the trials of the header and of the site that is not to be listed passed
in all six. The variant with the least room is Astro without a server, which makes five projects; a brief more for it takes 40 to 50 seconds here.
A second run of it, at a load of 9.8, took 11 min 27 s and passed as well; about 5 seconds of it are the site that is not to be listed. Its budget of 12 minutes in CI has to be looked at with the first push.

## 2. Findings register

Numbered on from Part II (NX-AUD-167 and later). These are defects that the assessment found in what exists; 195, 196, 198 and 199 were found by the review of P3, 197 by the review of the words of the trades, 200 by the trial and the work of P6a, 201 by the join of P3 and P5. The points 149 to 161 stay in the
[register of Part II](PART-II.md#2-findings-register), and their places are in §1.6. The table defect that the assessment found is 166 there, and
fixed.

| ID | Finding | Class | Disposition |
| --- | --- | --- | --- |
| 167 | A project without the pages of its plan has the status `generated`: only warnings lower it, and the missing pages are a limitation | High, functional | Fixed in P7: a page, route, block, form or connection that is missing gives no project, and what is there and open gives `generated-with-warnings` (§1.10) |
| 168 | `slugify` gives the same word for every title in Cyrillic, Arabic or Chinese, and the same 40 characters for two long titles, so addresses made from titles would collide without a notice | Medium, functional | Fixed in P3, P6a and P6b: in the plan `titleIds` gives each title an address of its own; in a project `placesOf` stops at two pages or entries with one address and names both. The routes call it since P6b |
| 169 | In `renderScaffold` a generated file with the path of a template replaces it without a word | Low, reliability | Fixed in P6b: it is refused, and only the template files of a closed list may be changed (ADR-0009) |
| 170 | A plan of an older engine is refused with "expected object, received undefined" and without the advice to plan again, and the engine version did not rise when the field `design` was added | Low, functional | Fixed in P3: `verifyPlan` compares the version first, and it rose to 0.3.0 |
| 171 | A brief in German, Ukrainian, Arabic or Czech gives an English site, and the plan calls the question optional. An English brief that names Kraków or Poland gives a Polish one | Medium, functional | Fixed in P5: the words of the brief decide (`languageSigns`), a place does not, and the question is important where the language is doubtful |
| 172 | The wish not to be found by search engines is not understood: "Strona niewidoczna dla wyszukiwarek" plans a search function, the opposite of what is meant, and "Not to be found by search engines" a bespoke function. The workflow `seo-accessibility` makes a public sitemap for a restricted site too | High, functional | Fixed in P8: both wordings set `profile.indexing` to `refused` and are neither a function nor a page, the workflow leaves the sitemap out, and every page of the project has `noindex`. A sentence that may only complain about how it is today ("Our website is invisible on Google") changes nothing and is asked about |
| 173 | A provider that the brief names plainly can stay open: "Donations via PayPal" and "Table booking via Booksy" give no `providerId`, and Resend, which the plan itself proposes, is no known service | Medium, functional | Planned: P9 |
| 174 | "Subskrypcja powiadomień SMS" is planned as a newsletter by e-mail | Low, functional | Planned: P9 |
| 175 | A page that is named beside a form is lost or replaced by it: "Home, about us, services and contact pages" plans only a contact form, which a question mentions, and "Wydziały i kontakty" (departments) becomes a contact form without one. "Contact" alone always gives a form with an e-mail service | Medium, functional | Planned: P12. Done in P3: contact data in any words is one contact page with one form, and a feature that lists only legal texts gives a page for each. "Contact but no form", "Kontakt, ale bez formularza" and "Contact, no form and no map" give the contact page without a form. A feature that lists the start page and known subjects gives a page for each; where a function brings one of them ("Home, about, news, contact") the list is still one page beside that of the function, and a question names the other known pages and functions in it, also a shop ("Homepage, shop, contact"); a list without the start page ("About us, services, contact") is still one page, and a question names the rest |
| 176 | The same page is read differently in the two languages: "FAQ" is a page and "Najczęstsze pytania" a bespoke function, "Certyfikaty" is a page and "Certificates" a bespoke function. "English only", a statement about the language, is marked as a page too, so P3 leaves it out of the list | Medium, functional | Planned: P12. Done in P3: a statement about the language gives no page, and the list calls both wordings of a pair by one address; the title is the client's own word where it is in the language of the page. Both wordings of a pair in one brief are one block when both are marked as pages; a pair with one wrong mark ("Jobs" and "Careers") still gives two blocks on the page. The mark of the feature is still wrong |
| 177 | The brief asks for the state of the pictures (`assets.images`) and no rule reads it; a confirmed logo ends the question about it, and nobody asks for the file | Medium, functional | Planned: P14 (the files), P17 (the question) |
| 178 | No check looks for the alternative text of a picture | Medium, tests | Planned: P14 |
| 179 | A plan loses a part of a feature and asks nothing: the basket of "Quote basket - buyers collect products and request a quote", the lessons of "Lekcje wideo z napisami i materiałami do pobrania", the page of each property, the service cards of an office, the discount code of "Newsletter sign-up with discount code", the form of "Application form and mailing list sign-up", and the second of two lists of posts ("Blog" and "Articles about nutrition") | High, functional | Planned: P9 for the basket, the lessons, the discount code and the application form, P16 for collections and a second list of posts. Done in P3: two bookings, searches, newsletters, galleries, maps or payments for different things stay two, and a question names what a wish for the start page lists and the plan does not have |
| 180 | The site shows the internal name of the job: "Medica Clinic website modernization" stands in the header and the title | Medium, functional | Planned: P17 |
| 181 | What only the purpose promises is neither planned nor asked about: the offer of the bakery, the projects of the foundation, the progress of the members | Medium, functional | Planned: P17 |
| 182 | The workflow `forms-and-integrations` asks every plan for a second check and a rate limit on the server, also a static site, which has none | Low, documentation | Planned: P25 |
| 183 | The check `links` accepts a form that sends its data to an address of this computer, so a site built with a test address would pass | Low, tests | Planned: P18 |
| 184 | A map always needs a secret key in the plan, although its own text names a way without one | Low, functional | Planned: P19b |
| 185 | A modernization can end as `generated` without a word about the old site | Medium, functional | Planned: P21 |
| 186 | `business.existingWebsite` accepts `localhost` and private IP addresses, and the workflow `site-audit` sends an agent there | Medium, security | Fixed in P5: the brief is refused with an IP address in any spelling, `localhost` or a name of a private network. A public name that leads to a private address shows only in a lookup, which planning does not do; it stays for whoever opens the site |
| 187 | A club of beekeepers is asked about the rules for food, because the trade table knows the word only from honey producers | Low, functional | Planned: P25 |
| 188 | STATUS gives `features.ts` about 3,400 lines; it has 4,157 | Low, documentation | Fixed in P2: STATUS says of when that number is, and that the file is split |
| 189 | The instruction of `nexora-implementer` forbids personal data of the client in a commit without an exception, although public contact data belongs in the client's own project | Low, documentation | Planned: P17 |
| 190 | The path check of a project accepts a name with an invisible character that turns the direction of the text (U+202E). Harmless while only the engine names files | Low, security | Planned: P14 |
| 191 | The Next.js and Astro templates have a page for a missing address, but none for a request that fails (`error.tsx`, `500`); SvelteKit has one | Low, functional | Planned: P11 |
| 192 | "Already generated from this plan" compares only the plan, so new content for the same plan would be taken for the same project | Low, functional | Planned: P14 |
| 193 | A brief may have 200 features and 200 languages. The site of such a plan has more addresses than the check `links` follows (5,000), and its result can be larger than the engine reads (256 KiB). Nothing refuses it | Low, reliability | Fixed in P3: above 500 page versions the plan is `blocked` with the gap `site-size`. P7 measured it and keeps 500: a site of 492 page versions in three languages passed every check, the time that the checks have now grows with the site, and the engine reads a result of up to 16 MiB (§1.10) |
| 194 | A public school is asked either about children or about the duties of a public body, such as the accessibility statement, never about both: in the trade table "szkoła podstawowa" and "primary school" have only the topic of children, "public school" and "state school" only that of a public body | Medium, functional | Planned: P12 |
| 195 | The rules mark a refused page as a wanted one: "No FAQ" and "Bez cennika" have `standardPage` and not `excluded`. Found by the review of P3 | Medium, functional | Planned: P12. Done in P3: the list, the report, the workflows and the questions leave such a page out (`isRefused`), also with an alternative beside it ("No shop, only a catalogue") or a word after it ("No prices on the site"); an alternative that names no known page is asked about, also behind a bespoke function ("No app, only by phone"). A list ("Not needed: shop, blog"), one page ("No video on the front page") and "We don't sell online yet" are refusals too. The mark of the feature is still wrong for an ordinary page; a refused bespoke function is `excluded` |
| 196 | A wish about the whole site is marked as a page or a bespoke function: "Responsive design", "Fast loading", "Cookie banner", "Only guests with the password can see the site". Found by the review of P3 | Medium, functional | Planned: P12 for the mark, so that what every project has already is not called unsupported; P8 for the password (done: such a wish closes the pages and is none itself); P16 for the wishes of a documentation, such as "Version switcher", which are still pages. Done in P3: the known wordings in Polish and English, also of what the site goes without ("No animations", "Bez reklam"), stand under "On every page" and are no pages |
| 197 | A "/" in a wish becomes a space before the rules read it, so a list whose items together are the name of a trade is read as that trade: "Golf / cart" and "Cart / track order" plan no shop. Found by the review of the words of the trades | Medium, functional | Planned: P12. The rules have to see where an item ends, while a refusal such as "Bez rejestracji / logowania" still reaches both items |
| 198 | "We don't sell online courses" plans a shop: the refusal is read, and "online courses" behind it is not. Found by the review of P3 | Low, functional | Planned: P12 |
| 199 | Sentences of what a client does not want are read apart from what stands around them: "We don't want a blog on the site" plans a blog, "We don't want a shop, we sell by phone" a shop. The other way round, "Nie chcemy skomplikowanego sklepu" and "No complicated shop" refuse the shop without a question, and "Nie mamy mapy szlaków, prosimy dodać" the map. As on `main` before P3. Found by the review of P3 | Medium, functional | Planned: P12 |
| 200 | A wish called "Main" gets a block with the id `main`, which is that of the main part of every page, so the link past the navigation could lead to the wrong place. One called "On request" gets the address `/on-request/`, which the second route of Next.js needs for itself. Found by P6a | Low, functional | Fixed in P6a: both words are reserved, such a title gets a digest at its end, and `readPlan` refuses a plan that uses them |
| 201 | A refusal of several things reaches only the first when the last stands in another case ("Bez bloga, sklepu, cennik" plans a shop with payments), one with a colon is read as the name of a page ("Bez: cennik, oferta"), and "All pages in both languages" is a bespoke function. Found by the join of P3 and P5 | Medium, functional | Planned: P12 |
