# NEXORA — Stage II, Part II: Design System & Component Generation

| Field | Value |
| --- | --- |
| Document | `NEXORA-RM-1` Stage II Part II (Part document under the roadmap's §4 Parts rule) |
| Stage | [Stage II — Website Production Engine](../MASTER-ROADMAP.md#stage-ii--website-production-engine) |
| Assigned | 2026-12-24, on the user's explicit instruction, after Part I had been closed and reported. The scope is that of the roadmap. On 2026-12-27 the user's instruction to serve every industry and format added the assessment of §1.6 and its corrections (P6) |
| Baseline | `main` at 9d52f67 (the close of Part I, PR #32) |
| Status | Complete: every completion criterion is met (§3.1); verdict in §3.9 |
| Governed by | [`NEXORA-OP-1`](../../policy/OPERATING-POLICY.md); where this document and the policy conflict, the policy wins |

## Objective

Give the generated projects a consistent and reusable visual foundation: a design system made from the plan, and components
that take every visual value from it.

**In scope:** a design system for each project (colours, typography, spacing, corners), the few values a client can give for it,
layout primitives and reusable components in all three frameworks, their tests, and a check that nothing visual comes from
anywhere else.

**Out of scope:** pages, content, navigation between real pages, working forms and integrations (Part III); the qualification of
whole projects (Part IV); axe, Lighthouse and automatic comparison of pictures (Stage III).

## Decisions

All were taken by the agent on 2026-12-24 after the assessment (§1); the reasons are in
[ADR-0008](../../architecture/adr/0008-design-system-of-a-project.md). On 2026-12-27 the assessment of §1.6 added what the table says
about Part III, and one more decision: without a character in the brief the client's trade chooses it, for a company website or a
modernization (143).

| Decision | Reason |
| --- | --- |
| A brief gives at most two things about the design: one of five characters and the main colour of the brand. The plan always holds a character, and the colour or `null` | A program must not read a look out of a sentence. A second colour, fonts and corners had no need in any example plan. A second colour and a client's typeface come in Part III (160) |
| The palette is computed, not chosen: every accepted colour gives readable text | Clients give a colour, not a palette, and many brand colours cannot carry white text |
| Fonts are those that computers and phones already have | No request to another server, no package, letters for every script. The price is that a site looks a little different on each system |
| Light colours only | No plan asks for a dark version, and it would double every pair of colours to check. A fixed dark ground comes in Part III, for industries whose brand is dark (159) |
| Tailwind's own values are removed | A class that names one of them (`p-7`, `bg-white`) then does nothing. Values in brackets and bare numbers still work, so the check has to find them |
| Components take no class and no style | A page cannot leave the design system through a component |
| One contract test with the expected HTML for all three frameworks | A difference between the frameworks fails, without comparing projects |
| The catalogue of the components is made by a test and is never part of the site | A client's site must not publish an internal page |
| A component may have code in the browser, but has to work without it (criterion 6; at first it allowed none) | In Next.js and SvelteKit a header stays while the pages change, so its menu has to be closed, and a form keeps what a visitor has typed. Neither can be done in HTML alone |
| The check is a step of the harness of its own, `design`, and reads the built and running site | The completion condition needs a visible result, and only the browser knows which value wins |

## Phases

| Phase | Content | State |
| --- | --- | --- |
| A | Assessment with working prototypes in all three frameworks | Done (§1) |
| B | The design in the brief and the plan | Done |
| C | The design system in every project | Done |
| D | The components with their tests and catalogue; the check of the design system | Done |
| E | Both variants of each framework, every example plan; final report and verdict | Done (§3) |

## Progress

Each row is one pull request, in the order of its dependencies. "Own" says why a change is not bundled (`NEXORA-OP-1` §2.3).

| PR | Topic | Depends on | State |
| --- | --- | --- | --- |
| P1 | Assessment, this document, ADR-0008, and the design in the brief and the plan (128, first half). In one pull request: Graphify reviews no change that only touches documents, and the merge gate needs its review | — | Merged on 2026-12-24 as PR #33 (f22fb16) |
| P2 | The design system in every project: values, characters, palette, `brand.css`, readable colours as a test (128, 129). Own: it changes every template | P1 | Merged on 2026-12-24 as PR #35 (d20bff8) |
| P4 | The components in Astro, Next.js and SvelteKit, the contract test and the catalogue; the frames, start pages and 404 pages built from them (131). Own: it depends on P2 and changes every template | P2 | Merged on 2026-12-27 as PR #36 (c01201e) |
| P3 | The harness check `design`, also for the catalogue (130), and with it what the review of the whole Part left open: a checkbox that the component draws, a name for the form of a picture and the width of a line, a favicon in the main colour, texts that a box of the catalogue cuts off, and files of other servers in the catalogue and in styles. Own: it is a gate of every project | P2, P4 | Merged on 2026-12-27 as PR #37 (5a35cec) |
| P6 | Planning for every trade and format: the 17 defects that the assessment at the end of the Part found (132 to 148, §1.6), and questions with which a plan names what it may have misread. Own: it depends on P3, and changes the planning rules and the templates that all projects share | P3 | Merged on 2026-12-27 as PR #38 (8ef4631) |

The closing change (P5) follows them and is not listed, as a change cannot record its own merge. It holds the recorded matrix, the
final report and the verdict, and with them the rule on every industry and format (the operating policy, `NEXORA-PR-1`, CLAUDE.md
and version 1.7 of the roadmap), the instructions of three agents, and the tests that hold the report. P6 was added after P5 had
its number, and comes before it.

## Completion criteria

1. Every visual value of a project stands in `src/design/tokens.css` or `src/design/brand.css`, and what differs from project to
   project is made only from closed values of its plan.
2. Every colour that a brief can give results in colours that meet WCAG 2.2 AA for each pair the components use: a test of the
   engine tries a grid over all colours, and a test in each project holds its own files to it.
3. Every component exists in all three frameworks with the same properties and the same HTML, held by one contract test that each
   project runs.
4. A catalogue shows every component in each of its looks, in every language of the site and in one that is written from right to
   left. It fits the four widths and is not part of the built site.
5. The check `design` passes in every generated project, and in a clone with planted mistakes it reports exactly those.
6. No component has a text of its own or a request to another server, and each works without a script in the browser.
7. Every example plan that is not blocked gives a project that passes every check, in both variants of each framework; the blocked
   one gives none.
8. Every component has a named need in an example plan (§1.3), and every page that a project has today is built from the components.
9. The documents describe what exists, every finding has a disposition, `npm run verify`, CI and the Graphify review pass, and
   the findings ledger has no open entry.

## 1. Assessment

Done on 2026-12-24 on `main` at 9d52f67. Five trials worked on real generated projects, each on its own question: four in all three
frameworks, the one on the brand colours in Astro. A sixth tried to break their proposals and built one from what was left. That
one passes all checks, with the new one, in one variant of each framework (Astro static, Next.js with a server, SvelteKit static).

### 1.1 Starting point

| Area | State | What this Part does |
| --- | --- | --- |
| Look of the projects | Each frame uses values of Tailwind's own theme (`text-neutral-900`, `max-w-3xl`); a class with any other value works as well | P2 |
| Client's design in the brief | Only a sentence (`business.brandContext`) and whether a logo and guidelines exist. The gap `brand-guidelines` promised that values are derived from the logo, which nothing does (128) | P1 |
| Components | None: the frames are written out per framework | P4 |
| Consistency | Nothing fails when a page uses a value of its own | P3 |
| Harness | Seven checks and the install. Pages are measured as they load, so a closed menu is not seen (131) | P3, P4 |

### 1.2 What the trials showed

- **Removing Tailwind's values** (`--*: initial`) leaves none of them behind, but values in brackets (`p-[13px]`) and bare
  numbers (`opacity-60`, `border-8`) still work, and an unknown name is silent. Prevention alone does not meet the completion condition, so there is a check as well.
- **Colours:** for 100,000 random client colours, all 14 pairs the components use met the contrast that WCAG 2.2 AA asks for,
  computed with separate code. A client's colour is used unchanged for areas; the text on it is white, dark or black.
- **White text is often not possible:** a teal such as `#00a19a` needs dark text. The result of the generator has to say so
  (P2), because it can surprise a client.
- **The same component file in three frameworks** gave two real differences that only the expected HTML showed: Next.js shortened
  an address without its build setting, and Svelte left out the first text of a text field.
- **Text cut off by a rounded corner or a card** was found by no measurement. Two such cases were seen only in the pictures of the
  catalogue; the rule for long words and a limit for round corners prevent them. Since P3 the check `responsive` finds a text or
  field that a box of the catalogue cuts off, but not one under a round corner.
- **Contrast has to be measured where the text stands**, too: readable pairs do not say which colours meet on a page.

### 1.3 Components and their need

"All" means the ten example plans that are not blocked.

| Component | Needed by |
| --- | --- |
| `Header` (link past the navigation, name, navigation, menu on small screens) | All; the landing page without a navigation |
| `Section` (width of the page, band, also the end of the page), `Stack`, `Cluster`, `Heading`, `Text`, `Link` | All |
| `Grid` | Galleries (bakery, restaurant, portfolio), products (both shops), posts (blog, foundation), doctors (clinic); two halves for contact details beside a form |
| `Card` | Shops, blog, foundation, clinic, portfolio, member portal |
| `Prose` | Texts from a CMS or a file: blog, foundation, outdoor shop, portfolio; legal texts |
| `Figure` | Bakery, restaurant, portfolio, shops, clinic, blog |
| `Button`, `Input`, `Checkbox`, `Notice` | Every plan with a form or an account |
| `Textarea` | Contact forms: bakery, foundation, portfolio |
| `Select` | Booking and options: clinic, restaurant, both shops |

Left out, as no example plan needs them or a component above does it: tabs, accordion, dialog, carousel, badge, icon, breadcrumbs,
pagination, table, radio buttons. Part III adds those that page types and industries need (154).

### 1.4 Dispositions of what earlier Parts handed over

| Item | Class | Reason and place |
| --- | --- | --- |
| Design system and components ([Part I](PART-I.md), out of scope there) | IMPLEMENT IN THIS PART | P2 to P4 |
| The harness sees no menus or clipped content (ADR-0007) | IMPLEMENT IN THIS PART | A page is measured as it loads, and again with each menu opened (P4). In the catalogue a text or field that its box cuts off is an error (P3). On the pages of the site, and under a round corner, only people see it; comparing pictures is Stage III |
| Feature rules split (078), list of pages (085), planning rules, language detection (045), CLI options (033, 040) | DEFER TO STAGE II PART III | This Part adds no page. P6 did add rules to `src/analysis/features.ts`, before its split: they correct defects (§1.6), and the split stays the first step before the planning rules of Part III |
| Gate split (079) | DEFER TO STAGE II PART IV | Unchanged |
| Word template of the design approval | DEFER TO STAGE IV | A user action. The pictures of the catalogue are what a client can be shown until then |

### 1.5 Risks

| Risk | What this Part does about it |
| --- | --- |
| Two projects of the same kind without a brand colour look alike | Since P6 the client's trade chooses the character of a company website or a modernization (143), so there two trades often look different. The rest is deliberate: the plan asks for the colour, its report says that the default colours need the client's approval, and the result of the generator has to repeat it (P2) |
| The check trusts the two files with the values: whoever adds one there passes | A test holds the colours; taste is a matter of review |
| The check reads CSS as frameworks and Tailwind write it, and an update can change that | Mistakes are planted in a clone of every variant in CI, so an update that blinds the check fails |
| The trial version of the check missed a few kinds of values: sizes of boxes in percent or of the window, scaling, a value used for the wrong purpose, the colour that a browser gives an unstyled control, and text on pictures | P3 closed those that can be closed without false reports; the head of `harness/design.ts` names the rest |
| The other variants (Astro with a server, Next.js static, SvelteKit with a server) were not tried in the assessment | Every package is checked in all six in CI |
| System fonts differ between machines | Pictures are for people here; comparing them is Stage III |
| Not verified: Firefox, Safari, screen readers, real phones | Stated in the final report; browser coverage is Stage III |

### 1.6 Industries and formats, assessed at the end of the Part

On 2026-12-27, on the user's instruction that NEXORA has to serve every industry and format (`NEXORA-PR-1` §1), four lenses looked
for what the present state serves badly: services and professions, commerce, formats of a site, and the design. The first three
planned 82 trial briefs in Polish and English, from a law firm and a parish to a marketplace and a forum; the fourth looked at the
design of 17 more and at the templates. A second pass merged the points with one cause and tried to refute each. Of 31 points, 30 held:

- **17 defects of what exists**, corrected in this Part (132 to 148);
- **13 points that need new pages, components or planning rules**, placed in the [roadmap](../MASTER-ROADMAP.md) (149 to 161):
  twelve in Part III, one of them also in Stage III Part III (153), and one in Part IV and Stage V Part I, for which Part III adds
  the briefs (161).

One was **refuted:** that `calm` and `practical` are nearly the same design on phones without the named fonts. They still differ in
the size of titles, corners, tint and default colour, and nobody compares two characters on one site.

The corrections had reviews of their own, and these showed that closed lists of words always miss some wording. So a plan now
also says what it may have misread. It asks about a feature that speaks of paying or logging in when no payment or account is
planned for it (`payment-unplanned`, `accounts-unplanned`). It names what it read as a page with content only, apart from the
usual pages (`content-pages`), and what it read as refused although it says more (`refused-features`). It asks who gets an
account and who lets them in (`account-access`); where the brief is silent, nobody can register alone before the client confirms it.
The questions about payments and bookings (while no provider is named), the shop and the accounts name the features they were
read from. The report of a plan lists the topics of regulated trades that the plan asks nothing about, so that a trade it does
not know is not passed over in silence.

Limits: the duties of a trade were not looked up, so the plan names topics to confirm and no law. The points on code blocks, films
and long words were found in the code, not in a browser; since P6 `npm run check:projects` tries their correction in one.

## 2. Findings register

Numbered on from Part I (NX-AUD-128 and later).

| ID | Finding | Class | Disposition |
| --- | --- | --- | --- |
| 128 | The plan promised that colours and typography are derived from the client's logo, and a design system of its own when there is none; nothing does the first, and the brief had no field for a colour | Medium, functional | Fixed in P1: the fields `design.character` and `design.primaryColor`, the gap `brand-colors`, and assumptions and a workflow step without that promise. Fixed in P2: the generator makes the colours, fonts and corners of a project from them, and its result says what became of the client's colour |
| 129 | The frames of the projects take their colours and sizes from Tailwind's own theme, so there is nothing to change in one place | Medium, architecture | Fixed in P2: Tailwind's own theme is removed, and every value stands in `src/design/tokens.css` or `src/design/brand.css` |
| 130 | No check fails when a page uses a visual value of its own | Medium, tests | Fixed in P3: the check `design` of the harness reads every built page and the catalogue of the components, and fails for a visual value that `src/design/` does not declare. `npm run check:projects` holds it: in a clone of each variant the check has to report every mistake of `tests/planted/` once, and nothing else |
| 131 | The width check measures a page as it loads, so a menu that is too wide when it opens is not found | Low, tests | Fixed in P4: the check `responsive` opens each `<details>` with a visible button, one after the other, and measures again |
| 132 | A page word such as "ofert", "produkt" or "review" turns a function (import, filter, alert, comparison) into a plain page, and nobody asks about it | High, functional | Fixed in P6: a closed set of phrases in Polish and English recognizes such functions, also for saved entries, the panel of a professional and what visitors add. They are bespoke features, so the plan asks about them |
| 133 | A web application, a forum or a job portal is planned as a static marketing site and accepted | High, functional | Fixed in P6: a purpose that begins with a web application, or with a forum that is called an online, internet, community or discussion one, gives one (a bare "forum" may be a conference, so the plan only asks whether the type of project is right); private messages, user roles and the panel of an employer in wordings such as "Panel pracodawcy" or "Employer dashboard" need accounts; profiles of members are asked about and not planned as accounts, because a choir may only want to present its members; and a static site is a question (`server-need`) beside a feature that sounds like an application, also where a gallery, a blog, a map, downloads or a search is planned for it |
| 134 | "Prices after login" is planned as a public page, so confidential prices could be published | High, functional | Fixed in P6: such wording needs user accounts |
| 135 | Paying by card at the premises is read as an online payment and blocks the plan | High, functional | Fixed in P6: more places and "we accept cards" are read as payment on site, unless an online way is named as well |
| 136 | Ordering a service online is planned as a product shop and blocked on a payment provider | High, functional | Fixed in P6: an ordered service from a closed list is a bespoke feature that the plan asks about; ordered goods stay a shop |
| 137 | The note on health data is missing for psychologists, psychiatrists, dentists in everyday Polish, pharmacies and others | High, legal | Fixed in P6: one list of health professions serves every rule, and patients in the audience count as well |
| 138 | Personal data that a custom feature collects raises neither the privacy question nor the legal documents | High, legal | Fixed in P6: one shared rule for the gap, the legal documents and the data processing agreement recognizes a feature in which visitors hand something in |
| 139 | No plan asks what the client's trade is obliged to do: regulated goods and professions, public bodies, children, belief | High, legal | Fixed in P6: a closed table of trades gives one important question, `industry-requirements`, with topics to confirm; it states no law |
| 140 | An age check that names the checkout or the basket disappears from the plan | Medium, functional | Fixed in P6: it is a known function, so the plan asks about it |
| 141 | Paid membership, paid access and offerings are planned without payments | Medium, functional | Fixed in P6: a paid membership needs payments and accounts; offerings in wordings such as "Tithes and offerings" or "Ofiara online", paid content and paid listings need payments; dues need them only when they are paid on the website. "Paid access" may mean a sauna or a course, so the plan asks whether it is paid on the website (`payment-unplanned`) |
| 142 | Signing up for a training session gives user accounts, a database and an application | Medium, functional | Fixed in P6: it is a booking |
| 143 | The industry never influences the design: a funeral home, a kindergarten and a night club look the same | Medium, functional | Fixed in P6: without a character in the brief, a closed table chooses it from `business.industry` for marketing sites and modernizations |
| 144 | The plan does not say that the look was chosen for the client, nor that wishes for the look were not applied | Medium, functional | Fixed in P6: the gap `design-character` names the choice, its reason and the other four. When the brief describes the look in words, it is important and says that these words are not applied by themselves |
| 145 | Long lines of code and embedded films make a text page wider than a phone | Medium, functional | Fixed in P6: in a text code wraps, and a film or a map takes at most the width of the text. A film from YouTube, Vimeo, Dailymotion or Loom has the form 16:9; every other frame, and an upright film in a usual size, keeps the height that it was given. A table of three or more columns scrolls in its own box on a phone. The catalogue shows code, films, a form and tables |
| 146 | Names in Persian, Sinhala and some Indic spellings are refused by the brief | Medium, functional | Fixed in P6: the two joining characters are allowed between two letters of a script that needs them; paths stay strict |
| 147 | `Figure` always crops to 3:2 or a square | Medium, functional | Fixed in P6: an upright shape (`tall`), and one that shows the whole picture (`whole`) |
| 148 | Long words in large headings break at any letter, without a hyphen | Low, functional | Fixed in P6: words of 15 letters or more are hyphenated in the language of the page, where the browser knows it. Chrome does not know Polish, so the README of a project names the soft hyphen |
| 149 | There is one kind of selling: a parcel shop with an online payment | High, functional | Deferred to Stage II Part III: kinds of selling, and orders without an online payment |
| 150 | Nobody is asked who keeps content that changes, such as listings, notices and timetables | High, functional | Deferred to Stage II Part III: collections of repeated entries as a page type, with the question about their source |
| 151 | Ordinary pages of many industries become bespoke functions, and legal pages are in no plan | Medium, functional | Deferred to Stage II Part III: ordinary pages by default, and legal pages as drafts |
| 152 | A plan recognizes seven types of site and records no other format | Medium, functional | Deferred to Stage II Part III: formats recorded with their reason, without a new type |
| 153 | Private and internal sites are planned for search engines, and a page with a password is put on a static site | High, security | Deferred to Stage II Part III: restricted sites. Stage III Part III checks that they are not indexed |
| 154 | Components that many industries need are named in no Part, and tables and dense lists do not work on a phone | Medium, architecture | Deferred to Stage II Part III: a list of components, decided by capability and format |
| 155 | Requests for a meeting are missed, and advice about a visit is taken for a booking system | Medium, functional | Deferred to Stage II Part III: booking wording read by its action, after the split of the rules (078) |
| 156 | The languages a translator works in become the languages of the site | Medium, functional | Deferred to Stage II Part III: with the language detection (045) |
| 157 | Films, audio and live transmissions raise no question about hosting, cost or captions | Medium, functional | Deferred to Stage II Part III: media that the site does not serve itself |
| 158 | A plan whose main outcome is calls or enquiries can hold nothing that delivers them | Medium, functional | Deferred to Stage II Part III: a way to the main outcome on each site |
| 159 | No dark design is possible | Medium, functional | Deferred to Stage II Part III: a fixed dark ground as a choice of the design. Until then the plan says that a look described in words is not applied by itself (144) |
| 160 | A second brand colour or the client's own typeface cannot be stated or used | Low, functional | Deferred to Stage II Part III: the client's own brand material |
| 161 | The example briefs cover no public body, event, course, documentation, listings or community site, so the exit criteria of the stage cannot show that these work | Medium, tests | Deferred to Stage II Part IV: coverage of the example briefs, each added in Part III with its page type. Stage V Part I names industries |
| 162 | In Astro the menu of a phone stays open above the page after a link to a part of the same page | Medium, functional | Fixed after the closing: a script of `Header`, which a page gets only with a navigation, closes it. `npm run check:projects` tries it in a browser in each framework |
| 163 | The plan says nothing about an AI assistant, a dashboard, a loyalty programme, a legal text and other things that a feature names beside a capability (the rest of 083) | Medium, functional | Fixed after the closing: the gap `feature-parts-unplanned` asks about them, in Polish and English |
| 164 | The workflow `design-system` asks for tokens and components that the generator already makes | Low, documentation | Fixed after the closing: it asks to check and complete them, and to build only what is missing |
| 165 | On a busy computer the checks `responsive` and `design` can read a page that sends its visitor on at once, such as a redirect of Astro with the status 301, before the browser has left it, and report mistakes that are none | Medium, reliability | Fixed after the closing: both wait until the browser has left such a page, for 10 seconds at most |
| 166 | In a text, a table of three or more columns breaks numbers and short words inside from 768 px up and on paper ("120" becomes "12" and "0"), because only a phone lets it scroll | Medium, functional | Fixed after the closing: such a table scrolls in its own box at every width, and each column gets the room that its text needs. Paper does not scroll: there, in a text of full width, up to eight columns keep room for a short word and up to thirteen for a number of three digits; what is longer, or stands in a narrow place, can still break |

## 3. Final engineering report

Written on 2026-12-27 on `main` at 8ef4631, the merge of the last package (P6). Sections 1 and 2 stay as the record of the work; this
section says what came out of it. The closing change alters documents (the operating policy, `NEXORA-PR-1` and the roadmap among
them), the instructions of three agents and tests, but no template, nothing in `src/` and no check of a project, so the matrix (§3.6)
holds for it too.

### 3.1 Result against the completion criteria

| # | Criterion (short) | Evidence | Met |
| --- | --- | --- | --- |
| 1 | Visual values only in two files; what differs comes from closed values of the plan | The check `design` (§3.5, §3.6); `templates/common/tests/design.test.ts` ("the site gets the values of both files, and none of Tailwind's own"); tests/generator-parts.test.ts ("takes nothing of the brief but the name, the languages, the character and the main colour, …") | Yes, within what the check allows (§3.5) |
| 2 | Every colour of a client gives readable pairs | §3.3; tests/project-design.test.ts ("is readable for every colour with a tint of %d, …", "use no pair of colours that the palette does not hold readable", "passes the test that a project brings along, …"); `templates/common/tests/design.test.ts` in every project | Yes |
| 3 | The same components in three frameworks | §3.4; `templates/common/tests/components.test.ts` in every project (§3.6); the shared types in `props.ts` | Yes |
| 4 | A catalogue of every look, also from right to left, which fits and is no part of the site | §3.4; the same test and the check `responsive`; `npm run check:projects`, which looks for the catalogue in the built files | Yes |
| 5 | `design` passes in every project and finds exactly the planted mistakes | §3.5, §3.6; tests/harness-design.test.ts; `tests/planted/` in a clone of each variant | Yes |
| 6 | No text, no request to another server, no script needed | §3.4: the contract gives the whole HTML of each component; the catalogue is shown with scripts refused, and `responsive` reports what it asks another server for. §3.5: the start page of the project and pages with a menu and form fields are opened without scripts in each variant | Yes; what the checks do not notice is in §3.7 |
| 7 | Every example plan gives a project that passes every check, or none when it is blocked | §3.6 | Yes, two of the six variants through briefs of the tests (§3.6) |
| 8 | Every component has a need; the pages are built from the components | §1.3; tests/roadmap.test.ts ("each component of a project has a need in the document of a Part, …"); tests/scaffolds.test.ts ("… the frame and the pages of a project write no link, heading, section, header, footer, picture or control of their own, …") | Yes |
| 9 | Documents, findings, `npm run verify`, CI, Graphify and the ledger | §2, §3.8; OVERVIEW, ADR-0007, ADR-0008, STATUS | Yes |

The completion condition of the [roadmap](../MASTER-ROADMAP.md#stage-ii--website-production-engine) has two halves. "Every generated
component passes its own tests" is criterion 3, run in every project of §3.6. "A check shows that a project's components and layouts
take their visual values only from its design system" is criterion 5: the check reads the built pages for the layouts and the
catalogue for the components, as most of them stand on no page yet.

### 3.2 Scope delivered and architecture

| Part | Where | What it does |
| --- | --- | --- |
| Design in the brief and the plan | `src/brief/schema.ts`, `src/types.ts`, `src/analysis/design.ts` | `design.character` (one of five) and `design.primaryColor`; the plan always has a character, and the colour or `null` |
| Trades | `src/knowledge/industries.ts` | A closed table in Polish and English: which character suits a trade, which topics its client has to confirm, and whether its forms may receive health data |
| Planning rules | `src/analysis/`, `src/knowledge/capabilities.ts`, `src/dependencies/detect.ts`, `src/brief/schema.ts` | Functions, accounts, payments, bookings, health data and personal data that the trial briefs showed as misread, and names that the brief refused (132 to 138, 140 to 142, 146) |
| Questions about the reading | `src/analysis/unplanned.ts`, `src/analysis/gaps.ts`, `src/report/markdown.ts` | What a plan read as a page, as refused, or without a payment or a login; the features that its costly capabilities were read from; the topics of regulated trades that it asks nothing about (§1.6) |
| Palette and characters | `src/generator/design/` | Twelve colours from one, by a pure function; fonts, sizes and corners for each character; the colour of the favicon |
| Values of a project | `src/design/tokens.css`, `brand.css` | The scale that every site shares, and what makes this site itself. Only `brand.css` is written by the generator |
| Components | `src/components/`; in SvelteKit `src/lib/components/` | 17 per framework, each a thin file, and `Field`, the common frame of `Input`, `Textarea` and `Select`. Classes, property types and the wiring of a form field are shared |
| Contract and catalogue | `tests/components.test.ts`, `tests/catalogue.ts` | The expected HTML of each component, and every look of each for people and for the checks |
| Check `design` | `harness/design.ts` | The eighth check of `npm run verify` in every project |

The paths from the row "Values of a project" on are those of a project. The files of the components come from the folder of their
framework, and `brand.css` is written for each project; the others come from `templates/common/`, so they are the same in every
framework. How the parts work together is in [OVERVIEW](../../architecture/OVERVIEW.md#generator), why they are so in
[ADR-0008](../../architecture/adr/0008-design-system-of-a-project.md). The three scaffolds have version 6.

### 3.3 Design system

- **One place:** Tailwind's own theme is removed, so a class that takes its value from there does nothing. A change of `brand.css`
  changes the whole site, except the favicon, which is a file of its own.
- **Colours:** a client's colour is used unchanged for areas; the text on it is white, dark or black, and the edge of a button
  and of a ticked checkbox gets a darker shade where it needs one. A test tries 4,096 colours, and 140,608 on request, each with the
  tint of the greys of every character and with none, and wants the contrast of WCAG 2.2 AA for each of the 14 pairs in
  `ALWAYS_READABLE`. Another reads the classes of every component, in each state such as under the pointer, and wants only these pairs;
  free are decorative lines and the edge of a disabled control. On a section in the main colour some edges are free as well, where the
  text says what the part is. The 14 pairs are tested in every project, also after somebody has changed its files.
- **Characters:** without one in the brief the trade decides for a company website or a modernization, and otherwise the kind of
  site; the plan names the choice and its reason (143, 144). The ten example plans that are not blocked use all five: calm (clinic,
  foundation, handmade shop), warm (bakery, restaurant), editorial (blog, architecture portfolio), bold (landing page) and practical
  (outdoor shop, member portal). Only the clinic gives a colour, `#00a19a`.
- **Honest result:** the report of the generator names the character, says what became of the client's colour, and says when
  the colours are defaults that the client has to approve.

### 3.4 Components and catalogue

- **Same HTML:** one contract test, the same file in every project, compares what each component writes with the expected HTML. The
  components on disk, in the contract and in the catalogue have to be the same set, and every look has to be in both.
- **No way around the design system:** the property types leave out `class` and `style`, and in Astro `class:list`. A component has no
  text of its own; texts that look like markup stay texts.
- **Menu:** a `<details>`, so it opens without a script. Where scripts run, a link of the menu closes it, also one to a
  part of the same page (162).
- **Form fields:** in Next.js and SvelteKit a field shows a first value that comes later, for example after the form was sent, but
  never in place of what a visitor has typed or chosen. A list is always one that opens, for one choice; the types refuse another.
  The checkbox draws its box and its tick itself, so the check `design` can measure both.
- **Catalogue:** the contract test writes it to `.harness/catalogue/`, in the languages of the site and in Arabic when none of them is
  written from right to left. Only the browser of the harness opens it, in the styles of the built site. It is measured at four
  widths, everything in it has to be visible, no box may cut off a text or a field, it may ask no other server for anything, and its
  pictures are kept for people.
- **Pages:** the frame, the start pages and the 404 pages are built from the components, and write no link, heading, section or
  control of their own. Only `<body>` and `<main>` have a class. In SvelteKit a `<div>` in `app.html` has the class of `<body>`.

### 3.5 Quality harness

`npm run verify` in a project now runs eight checks: the seven of [Part I](PART-I.md#35-quality-harness) and `design`. With the
clean `install` of the generator a project counts as made only when all nine passed. `responsive` also measures the catalogue.
It names each address of another server that the catalogue asks for. It counts the texts and fields that a box of the catalogue
cuts off, and names the first three. It measures every page again with each menu opened (131).

`design` opens the built pages and then the catalogue in a browser. It fails for a visual value that is not one of `src/design/`, a
class without a rule, a style that names left or right instead of start or end, a file of another server in a style, a stylesheet
that cannot be read, such as one of another server, a text without
enough contrast on the ground where it stands, and a checkbox or radio button drawn by the site that cannot be seen. Some values are
always allowed, such as 0, simple shares and whole numbers for grids. The head of `harness/design.ts` lists them, with what the
check does not see and does not judge.

**That it can fail:** in a clone of one project of each variant, `npm run check:projects` plants

- mistakes in the components and the shared classes, and in the catalogue pictures from another server, things that nobody can see
  and things that are cut off. The contract test and `responsive` have to report exactly these;
- a file that gives components a class, a style and the browser's names of a first value. The types have to refuse exactly these;
- pages with a menu and the four kinds of fields. In every framework they and the start page of the project are opened without
  scripts: the texts and the heading show, the menu opens and a link leads on. With scripts, a link of the
  open menu closes it. In Next.js and SvelteKit the forms are then used as a visitor does, also before their code has arrived;
- eight pages that fit and eight that are too wide, one of them only with its menu open, and a style that asks another server for a
  picture. `responsive` has to report exactly those eight, at all four widths, and for the catalogue that server. In Part I these
  were five and six pages;
- the mistakes of `tests/planted/`, four of them in looks that no page uses. `design` has to report each once and nothing else.

### 3.6 Matrix of the example plans

The output of `npm run check:projects` in the job `generated-projects` of the CI run 52123338668 on `main` at 8ef4631, which has one
part per framework; their three tables are joined here. A number is the time in seconds of a check that passed; `clone` is all that
is done in a clone, once per variant: setup, install, all checks, the search for the value of `.env` and the trials of §3.5. The two
rows that begin with `scenario-` are briefs of `tests/example-projects.ts`, for the two variants that no example plan selects: a
static Next.js site and a SvelteKit site with a server. For the blocked plan the job also checks that no folder was made.

Node.js v24.24.0, times in seconds

| Brief | Framework | Runtime | Result | install | project | types | lint | test | build | links | responsive | design | clone | Total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| clinic-modernization | astro 7.5.3 | static | generated | 3.5 | 0.1 | 4.1 | 1.4 | 3.6 | 1.4 | 0.1 | 5.7 | 1.0 | 81.8 | 105.9 |
| en-blog-cms | astro 7.5.3 | static | generated | 3.4 | 0.1 | 4.1 | 1.4 | 3.7 | 1.4 | 0.1 | 3.9 | 0.8 | — | 22.1 |
| en-outdoor-shop | next-js 16.5.3 | server | generated | 6.1 | 0.1 | 2.8 | 1.8 | 3.0 | 5.7 | 0.3 | 6.0 | 1.2 | 89.0 | 119.2 |
| eshop-handmade | next-js 16.5.3 | server | generated | 6.0 | 0.1 | 2.6 | 1.8 | 2.5 | 5.3 | 0.3 | 6.0 | 1.2 | — | 26.9 |
| eshop-missing-payment | next-js | server | blocked | — | — | — | — | — | — | — | — | — | — | 0.4 |
| member-portal | next-js 16.5.3 | server | generated | 5.9 | 0.1 | 2.6 | 1.8 | 2.6 | 5.4 | 0.3 | 4.1 | 0.9 | — | 24.8 |
| pl-architecture-portfolio | sveltekit 3.7.0 | static | generated | 1.3 | 0.1 | 3.4 | 1.5 | 3.2 | 1.9 | 0.5 | 3.5 | 1.0 | 67.7 | 85.9 |
| pl-bakery-website | astro 7.5.3 | static | generated | 3.4 | 0.1 | 4.1 | 1.4 | 3.6 | 1.3 | 0.1 | 3.9 | 0.7 | — | 19.8 |
| pl-foundation-donations | astro 7.5.3 | server | generated | 3.4 | 0.1 | 4.1 | 1.4 | 3.6 | 1.5 | 0.2 | 4.0 | 0.8 | 71.1 | 93.8 |
| pl-restaurant-booking | astro 7.5.3 | static | generated | 3.4 | 0.1 | 4.1 | 1.4 | 3.7 | 1.4 | 0.1 | 3.9 | 0.7 | — | 20.2 |
| saas-landing-minimal | astro 7.5.3 | static | generated | 3.4 | 0.1 | 4.2 | 1.4 | 3.5 | 1.3 | 0.0 | 3.9 | 0.7 | — | 19.8 |
| scenario-next-js-static | next-js 16.5.3 | static | generated | 5.9 | 0.1 | 2.6 | 1.8 | 2.6 | 5.2 | 0.1 | 4.8 | 1.2 | 79.3 | 106.6 |
| scenario-sveltekit-server | sveltekit 3.7.0 | server | generated | 1.2 | 0.1 | 3.3 | 1.6 | 3.3 | 2.0 | 0.5 | 5.4 | 1.1 | 74.6 | 94.7 |

**To reproduce it:** as in [Part I](PART-I.md#36-matrix-of-the-example-plans). tests/roadmap.test.ts compares the table with §1.2 of
Part I, wants a pass in each of the nine checks, and wants both variants of each framework, each with one clone.

### 3.7 Findings and limitations

**Findings:** 39 in §2 (128 to 166): 26 fixed, and 13 handed to a later Part with a place in the roadmap (149 to 161). The last
five (162 to 166) were found and fixed on 2026-12-27, after the closing change.

**Known limitations** (those of [Part I](PART-I.md#37-findings-and-limitations) stay, except that menus are now opened and the design is
now made):

- **No program judges the look.** The contract compares HTML, and `design` compares values. Whether a component looks right, and
  whether a round corner cuts off a text, is seen only by people in the pictures of the catalogue. On the pages of the site nothing
  reports a text that a box cuts off.
- **`design` does not see everything:** among others pictures, what a script adds only after an action, and the contrast of a text on a
  picture or under the pointer (for the components a test holds those colours, §3.3). Whoever adds a value to `src/design/` passes. The
  turns and shares with which the arrow of a list and the tick of a checkbox are drawn have no name of their own; the check
  allows them as geometry.
- **Other servers:** a page may ask for a map or a film. The two browser checks then refuse it and see the page without, and say
  nothing; only a stylesheet of another server, or a file of one that a style names, is an error on a page. A script from another server in the catalogue is refused, not
  reported. A redirect of the site to another server is followed, and what a Worker asks for can get through.
- **Alike:** two sites of one trade or kind without a brand colour look alike until the client gives one. Fonts differ from one system
  to another. There is no dark design (159), and no second colour or typeface of the client (160).
- **Trades and formats:** the words for trades, functions and services are closed lists in Polish and English, so a wording that
  they do not have can still be misread. The plan then names or asks about much of it (§1.6), but not all. Since 2026-12-27 it
  asks about a job board or a weather widget beside a blog; other bespoke wording there ("Blog, gift wrapping"), and a
  name that its lists do not have, is still neither planned nor asked about ([OVERVIEW](../../architecture/OVERVIEW.md), "Feature
  contract", lists the places where a name is passed over). The plan names topics of a trade and states no law.
  What 149 to 161 describe is still so, with two exceptions: the plan asks about a login where a feature names a password (153),
  and a table of three or more columns in a text scrolls in its own box when it does not fit (154, 166).
- **By hand:** the favicon stays as it is when somebody changes `brand.css`. Chrome does not hyphenate Polish, so a long word in a
  heading needs a soft hyphen there.
- **Not verified:** Firefox, Safari, screen readers and real phones.
- **The workflow `design-system`** has one text for every plan. Since 2026-12-27 it asks to check and complete the tokens and
  components that a project already has, and to build only the missing ones. Which these are it does not say: that differs
  between a generated project and one in a framework that the generator does not make.

**Handed on:**

| To | What |
| --- | --- |
| Part III | Pages composed from these components, and the points 149 to 160. An example brief for each page type and format that it adds (161). The items of §1.4: feature rules (078), list of pages (085), planning rules, language detection (045), CLI options (033, 040) |
| Part IV | The split of the merge gate (079); exit criterion 1 for projects with all their pages; the coverage of the example briefs, where it finds and closes what is missing (161) |
| Stage III | Other browsers, screen readers, axe, comparison of pictures, clipped content on pages, dialogs, and that a restricted site is not indexed (153) |
| Stage IV | The Word template of the design approval. Until then the pictures of the catalogue show a client the design |
| Stage V | Realistic projects of different industries (161) |

The user actions are in [STATUS](../../STATUS.md#user-actions-outstanding); none blocks Part III.

### 3.8 GitHub and verification

"Findings" are those that Graphify reported for the pull request, all resolved in the ledger.

| Pull request | Package | Merge | Findings |
| --- | --- | --- | --- |
| #33 | P1 | f22fb16 | 1 fixed (GF-0176) |
| #35 | P2 | d20bff8 | 2 false positives (GF-0178, GF-0179) |
| #36 | P4 | c01201e | 14: 3 fixed (GF-0182, GF-0184, GF-0188), 11 false positives (GF-0180, GF-0181, GF-0183, GF-0185 to GF-0187, GF-0189 to GF-0193) |
| #37 | P3 | 5a35cec | 3 false positives (GF-0194 to GF-0196) |
| #38 | P6 | 8ef4631 | 10: 6 fixed (GF-0204 to GF-0206, GF-0208 to GF-0210), 4 false positives (GF-0207, GF-0211 to GF-0213) |

- **Checks:** the merged heads of #33, #35, #36 and #37 had passed every check of CI and CodeQL. For #38: the merged head (3e915fa) had passed all 18 checks, CodeQL and Graphify among them.
- **Graphify:** the merged heads of #33, #35 and #36 have a review with 5/5, "Looks safe to merge"; in each of these pull requests,
  and in #37, an earlier head had 3/5. The last review of #36 read no file, as only the ledger and STATUS had changed. The two
  reviews before it did not report complete coverage of the changed files, so nothing shows that Graphify read the whole merged
  change of #36. The merged head of #37 has no review of its own: the pull request was merged first. Its last commit changes only
  the ledger. The review of the commit before gave 2/5, "Fix before merging", because it posted GF-0195 again, now as P1. The
  ledger holds it as a false positive with its evidence. #38: the merged head has a review with 5/5, "Looks safe to merge"; two earlier heads had 3/5. That review read the four files changed since the one before it and did not report complete coverage either.
- **CodeQL** reported three alerts on earlier heads of #36 and two on one of #37, in the checks of the harness. All were fixed before
  the merges.
- #34 (92dba3a) taught the triage the new form of Graphify's comments, with one finding of its own (GF-0177, fixed). #39
  (77b41fa) added `npm run machine`, which says how busy the machine is, on the user's request; it also lets CI take the newest
  Node.js 22 and 26, and had seven findings of its own (GF-0197 to GF-0203, all fixed). Neither is a package of this Part. Pull
  request #n is at `https://github.com/franekhenclewski-eng/Nexora-Production-Engine/pull/n`.

| Check | Result |
| --- | --- |
| `npm run verify` at 8ef4631 | Passed on Node.js 24: 11,743 tests passed, 2 skipped |
| Tests in CI at 8ef4631 | 11,745 of 11,745 on Node.js 24, and the same on 22 and 26 |
| CI on `main` at 8ef4631 | Every check succeeded (run 52123338668) |
| Findings ledger at 8ef4631 | 213 entries: 156 fixed, 57 false positives, 0 open |
| Not run | macOS, a deployment, a generated project on GitHub, any browser but Chromium |

A review of Graphify reads the changed files it can review, not every file; it is one piece of evidence. The packages also had
reviews of their own before the push. The closing change has its own pull request (#40), which
cannot record its merge here. Graphify's four findings in it (GF-0214 to GF-0217) and an alert of CodeQL were all in one new test and
are fixed.

### 3.9 Verdict

**READY WITH DOCUMENTED LIMITATIONS**

Every completion criterion is met (§3.1), every finding is resolved or has its place in the roadmap, and no blocker is open for Part III.
The limits are in §3.7: no program judges the look, the check `design` does not see everything, and the projects were tried in Chromium
only.
