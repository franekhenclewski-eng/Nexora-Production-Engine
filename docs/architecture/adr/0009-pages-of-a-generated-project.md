# ADR-0009: The pages of a generated project: list in the plan, data in the project, proof in the built site

- Status: Accepted (2026-12-27). Decided at the start of Stage II Part III. The list in the plan (decisions 1 and 2) is built with P3, which also
  corrected these two decisions where the work showed them wrong, and P5 built pages in only some languages. Decision 3 is built with
  P6a (shared functions, words of the interface, after a trial of the routes) and P6b (data file, routes, renderers, refusal of a replaced file, pages in
  `nexora.project.json`), except for the side column; the mark on the entry of a parent and the way up to the start page came with P10. Decision 4 is built with
  P7, except for what waits for a later step (named there), and of decision 5 the notices and their place in the result are. The pull requests that build the rest are in
  [PART-III](../../roadmap/stage-2/PART-III.md#pull-request-sequence).

## Context
Exit criterion 2 of Stage II wants each project to implement every page and capability that its plan lists, checked by a test. At the assessment a
plan lists no page: a feature has one yes/no mark (`standardPage`), and the texts of several workflows name a sitemap only as something to define or to
build from, never as data. A project has a start page in each language and a 404 page, and is still called `generated`. The generator may not read the client's wishes ([ADR-0005](0005-project-generator.md)),
so it cannot make the list itself. And a check that compares the project's page file with the pages made from that file would prove nothing.

## Decision

### 1. The list of pages stands in the plan
- `ProjectPlan` gets one new top-level field, `site`: `pages` in the order of the navigation, `everywhere` (blocks that stand on every page, such as a
  live chat) and `forms`. `buildPlan` makes it and the report of the plan shows it, so the client approves it.

| Field | Content | Used for |
| --- | --- | --- |
| `pages[].id` | Id of a known topic, or made from the client's title ("Addresses" below) | Reports, links, tests; the key between plan and project |
| `type` | Closed: `home`, `content`, `collection`, `entry`, `function`, `legal` | Layout, indexing |
| `topic` | Open id such as `about` or `prices`, or `null` | Wording and components of known subjects. The order is the client's; only the contact page stands last in the menu, or seventh where the menu is longer than the header |
| `parent`, `navigation` | Id of a page or `null`; `primary`, `footer` or `none` | Addresses, breadcrumbs, navigation, reachability |
| `access` | Closed: `public`, `guests` (one password for all), `accounts` (each person signs in). An entry has that of its list; the sign-in and the legal pages are always `public`. A wording that closes something is followed and asked about, also where it may be harmless ("Private prices"): a closed page can be opened, but a photo that everybody saw cannot be taken back. Only a wish that limits nothing but the entry to a place leaves the site open. `profile.access` is the strictest of all pages, and `profile.indexing` says whether search engines may list the site: `refused` when the client does not want it or the start page is not public. Without a server no page is anything but `public`. A project tells search engines to leave such pages out (decision 3). Until their protection is built (P23a, P23b) they are closed: a server answers with the status 403 to everybody, and the result of the run says so | Route, protection, indexing |
| `sources` | Why the page is there: the site itself, a feature, a capability without a feature, or a legal need, named by the id of its dependency | Completeness |
| `blocks[]` | Id, closed kind, topic, `titles` (one for each language, or `null`; empty for a kind without a heading, such as an entry or the live chat), capability, sources, form (also of a `checkout`), ids of the dependencies it needs | Sections, functions, state of the integrations, the menu of a one-page site; the id is the mark that the check looks for |
| `versions[]` | Language, address, title or `null` | Routes, language switch. `null` means that the engine does not know the title: the page shows a marked gap |
| `forms[]` | Id, purpose from a closed list, fields with type and `required` | Building and checking a form. The client approves what is collected |

- **The border:** what needs the client's words or approval stands in the plan. Layout, components, order inside a page, wording and content needs
  follow from closed values. They are typed tables of the generator, so a kind without an entry does not compile.
- **Required, optional, unsupported:** everything in `site` is required. An optional wish stays in a question and is not in `site`. "Unsupported" is
  said by the generator, for each block, in its result. Which text and picture a page cannot do without stands in the table of the block kinds.
- **A site of one page:** on a `landing-page` each planned part is a block of the start page, with its own id, topic and title, and the menu leads to
  these blocks. Pages of their own are only legal pages, collections with their entries, and functions that need an address, such as the results of
  a search. A collection needs one because the pattern of its entries would be `/:entry` on the start page and catch every address.
- **One wish, one place:** two wordings that say no more than the function itself ("Contact" and "Contact form", "Online booking" and "Bookings") are one
  block. A wording that names something of its own is another one ("Contact form for dealers", "Table booking in the restaurant"). A payment stands
  where its thing is paid for: at the checkout of the shop, at the booking, at the donations, or on a page of its own for what is sold without a
  shop. A map that does not show the way to the client has a page of its own. A wish about the whole site ("Responsive design", a password for
  everybody, "No animations") is a block of `everywhere`. Names of one subject are one block, in one language or in two ("O nas", "About us").
  A wish that says what stands on the start page ("Homepage with contact form", "Reviews on the home page") belongs to that page. Of the things that
  a comma, "and" or "or" parts, each known subject, the contact form, a map, a gallery, downloads and a newsletter are blocks there, and so is a bespoke
  function where none that the catalogue delivers stands in the same wish. What "and" adds to an unknown thing with a complement stays with it ("Logos
  of clients and partners"). A function with pages of its own, such as a shop, a booking or a blog, keeps them. What the plan
  then has neither a block nor a page for stands in a question in the client's words (`start-page-parts`): an unknown thing ("Logos of clients"), a
  bespoke function beside a planned one ("calculator and latest news"), a shop beside a payment ("shop and donation button"), or a thing that a
  colon, a dash, "with", "above" and the like join to a planned one ("news with a calculator"). Behind any other word a known page or function is
  noticed too, and the question quotes the whole part ("news under our team"), which is then no title. Not asked about are a name that belongs to the
  thing ("team photo gallery", "gallery of our projects"), pictures and films beside a planned thing, and an unknown thing behind a word that no rule
  knows ("news linking to our archive"). The question is important when it names a function. Two galleries for different things keep the client's words as their names also
  where one stands on the start page and one on a page of its own.
  Two pages can show one form: "Homepage with contact form" beside "Contact" is one form in two places.
- **Refusals:** a refused page is not in the list, and the question does not offer it again. A refusal that the Polish
  and English rules know is never a title, and neither is a sentence of what is not wanted: "We don't want the contact form to be spammed" belongs to
  the usual form, else to the forms that the other wishes name, and only without any it is a wish for the usual one. Where a later clause asks for a
  function ("We don't want phone calls, we want a complaint form"), it is one of its own. "We don't want a complicated shop" refuses no shop and is asked about, with an open title. What stands in place of the
  refused thing is planned where it names a known page, a function, or pictures and films ("No FAQ, only a phone number" gives the contact page,
  "Prices instead of a contact form" the prices); otherwise a question repeats the wish ("No online payments, cash only", "No app, only by phone").
  What is wanted beside a refusal keeps its page ("Offer, no FAQ"). A refusal for one page ("No prices on the services page") leaves the others alone. Where the contact page is
  refused and no contact form is wanted, opening hours, the address and the map stand on the start page. "Contact without a form" gives the contact
  page without one. A wording that only sounds like a refusal ("No win no fee", "Meals without meat", "Menu, no gluten") keeps the client's words.
- **Titles:** the client's own name of a known subject is the title ("Projects", not "Our work") where it is in the language of the page and all wishes
  agree on it; the other languages take the known name. "Our projects" keeps its "our", "Strona O nas" is called "O nas", "O nas / About us"
  gives each language its side, and a title begins with a capital letter unless the name itself does not ("eBike rental"). Each wish is read for its language by its own words. Where that is not sure, the title stays
  `null`, because an open title is seen and a wrong one is not. So it does where a wish has the thing in another form than its name ("Strona
  główna z przyciskiem wpłaty") and the table of such forms does not know the word; the address then comes from the client's words as they stand.
- **Languages:** a page has every language of the site, unless the brief says that it exists only in some. Then it has fewer `versions`, and a
  question names the page. The start page and the legal pages always have all. The language switch and `hreflang` leave out what does not exist.
  Such a wish names the language beside the page ("Careers, only in Polish", "Kariera (tylko po polsku)") or refuses its translation ("Blog without
  translations", which leaves the first language), and is read in Polish and English. "Not only in Polish" limits nothing. An entry follows its list,
  basket and checkout follow the shop, and the result of a payment has the languages of all pages where something is paid for. All wishes behind a page have to agree. The page keeps all languages, and the question says so,
  where something may be held or sold in a language ("Events only in English"), where the wish names a language that the site does not have or only
  refuses one ("Blog, but not in English"), and where a wish with "only" or "without translations" is about something else than a page that is known
  ("Workshops in English only", "Online booking, English only"), or ends with the code of a language alone ("Volunteering (PL)"). A page that stands beside a language version ("Careers, English version") is planned
  like any other. `readPlan` accepts fewer `versions` only where
  the wishes of the plan give them and the question names the page. Since P5 the plan is so; a project does not use the versions before P6.
- **Addresses:** a known topic brings its own word in Polish, English and German, whatever the client calls it; the page of another language takes the English word. For an unknown
  title the id and the address come from `slugify`. Where that gives nothing (another script), it is `page-` with a short digest of the client's words,
  and pages whose titles give the same word, or one that is reserved or belongs to a known topic, get such a digest at the end. The same title again
  is the same page. So addresses do not depend on the order of the features. They do change
  when the client words the wish differently, and the report names the addresses that were made from a title.
- **Collections:** the plan has one page of the type `entry` with the pattern `<address of the list>/:entry`. The entries are content and not in the
  plan. Each has an id in the content file of its collection. The reader refuses an id twice, or one of digits only, because the further pages of a
  list are `<address of the list>/2/`, `/3/` and so on.
- **Size:** at most 500 page versions (pages × languages, without entries). A larger site gets the blocking gap `site-size`, which asks what is left
  out, so the plan is `blocked` and nothing is built from it; it is no error, because the brief is valid. A brief may have 200 features
  and 200 languages, but the link check stops at 5,000 addresses, and the engine then read at most 256 KiB of a harness result (16 MiB since P7). P7
  measured a site of 492 page versions and keeps 500 ([PART-III](../../roadmap/stage-2/PART-III.md#110-what-p7-compares-and-the-measured-times), §1.10).
- **Closed lists:** a new value of a closed list raises `schemaVersion`, so the page types, block kinds, purposes and field types are complete in the
  first change. To fit the present plans proves little: 42 of the 81 features of the 13 drafts of Part III are `custom` today, and `custom` fits every
  list. So a table written by hand gives each feature of all 24 briefs, and each kind of selling, the kind that it has at the end of the Part, and a
  test wants each of these kinds in the list (`tests/site-kinds.test.ts`). The prototype lacked `media` (film, sound, transmission from elsewhere),
  `contact` (contact data, opening hours), `outside` (a way to another system, such as a ticket system, a public register or a forum) and `result`
  (what became of a payment, where the visitor comes back to); all four are in the list. If another value is needed later all the same, all of them
  come in one step.
- **Versions:** `schemaVersion` stays 1, as [OVERVIEW](../OVERVIEW.md#plan-contract-projectplan) says for an added field. `ENGINE_VERSION` rises to 0.3.0, and
  again with each later change that adds a field to the plan (0.4.0 with `profile.access` and `profile.indexing`). `verifyPlan` compares it before the structure, so an older plan is refused with its
  version and the advice to plan again, and not with a missing field.
- **In the plan it is checked** that each wanted feature and capability is delivered and no refused one is; that ids and addresses are unique and none
  is reserved; that each page has the languages it must have; that there is one start page; that parents, forms and needs exist; and that no page is
  left without a way to it: only the functions that a control on other pages leads to, such as the basket or the sign-in, may stand in no menu.

### 2. No page is guessed
A usual page that the plan does not have is offered in one question and is not in the list. The question is optional, and important when the plan has
no page beside the start page and the legal ones. The exceptions say their source: the start page,
the entry page of a collection, legal pages, and the not-found page, which every project has and the list does not hold. A legal page is marked as a
draft for the client's legal approval, and its text is a marked gap until the client gives it. The pages that a planned function cannot do without (basket and checkout of a shop, sign-in, search results) are no guess: the brief names the function, and the source
is that feature or capability.

### 3. Pages enter a project as data
- The generator writes one typed data file, the same for all three frameworks. Functions in `templates/common/src/structure/` read it: the places
  of the site with their addresses, the same page in other languages, the navigation. Each framework has one renderer over the closed kinds of
  blocks. The file is TypeScript: the three builds and plain Node.js read it. It says beside the pages which runtime the site has and whether it is a
  site of one page.
- **Each address belongs to one page.** The functions stop the build where two pages or entries have the same one, and at an entry whose id is no address
  (other letters than `a` to `z`, digits and hyphens, or digits only), and name them.
- **Routes:** each framework has one catch-all route for the pages that are built in advance. A project with a server gets a second one, in the
  `server/` folder of its templates, for the pages that need the request: every page whose `access` is not `public`, and the return from a payment.
  `access` and the kinds of blocks decide which route serves a page, and both use the same renderer. One route does not do both: in Astro it is a
  setting of the route file whether a page is built in advance, and the only route of Next.js has `dynamicParams = false`. SvelteKit has
  `prerender = "auto"` for both, but in the trial its crawler wrote the page of an account into a file that everybody can open.
- **How the second route stands beside the first** was tried on 2026-12-27 with six generated projects, static and with a server,
  built and served, with 37 to 53 planned addresses each:

| | Astro 7.5 | Next.js 16.5 | SvelteKit 3.7 |
| --- | --- | --- | --- |
| Built in advance | `[...path].astro`, `prerender = true` | `[[...path]]`, `dynamicParams = false` | `[...path]` with `entries` |
| For each request | `[...request].astro`, `prerender = false` | `on-request/[[...path]]`, reached through `rewrites` in `next.config.ts` | `[...path=onRequest]`, `prerender = false`; a matcher tells the two apart |
| Status of an unknown address on a server | 404 from the second route | 404 from `src/proxy.ts` | 404 from the first route |

  Two catch-all routes cannot stand at one place in Next.js, so the second has a folder of its own, and no page may have the address `on-request`.
  The second route also makes the start page of a site that is closed as a whole. In Next.js its path is optional for that reason, and `/on-request/` itself leads to the page for unknown addresses.
  An unknown address on a server is answered in the language of its prefix. A static host has one 404 page for the whole site, so it says in every language of the site that no page is there and leads to each start page. In Astro and Next.js an
  address with a dot, such as that of a missing file, gets that page on a server, too. In Next.js the status comes from a list of addresses, so a page that somebody adds in a folder of its own has to be named in `src/proxy.ts`. A page of the list is also found where letters of its address are encoded (`/en/%63ontact/`); for a page in a folder of its own Next.js itself answers that with 500. Vercel, Netlify and
  Cloudflare were not tried. In Next.js an unknown address that the router in the browser asks for by itself gets 500; only a broken internal link does
  that, and the check `links` finds those.
- **Search engines:** a page whose `access` is not `public` has `<meta name="robots" content="noindex">`, and where `profile.indexing` is `refused` every page has it. The page for
  unknown addresses goes with the start page. No `robots.txt` forbids anything, because a search engine that may not read a page never sees the mark and can still list its address;
  and there is no sitemap yet (P11), which would name such a page. The mark keeps a page out of the results and nobody out of the page.
- **What a public page says of a closed one** is its title and address in the navigation, and nothing more. So on a site of one page whose start page is closed, the header of the sign-in, of the
  legal pages and of the page for unknown addresses leaves out the parts of the start page.
- **Text of the client is data.** It is written as a JSON string and never becomes code, a path, a class or a style. The one exception is an address
  made by `slugify`, which holds only `a` to `z`, digits and hyphens. Tailwind reads the sources for words that could be a class, so `design.css` leaves out the
  files with words of the client; without that the title "Border 3" made a rule.
- **Navigation:** the header has one level with at most seven entries, in the order of the list and only with pages that exist in the
  language; P10 tried seven on a phone and on wider screens. Up to three languages stand beside them by their own names; for more of them one entry leads to
  the list in the footer. On a site of one page
  the parts of the start page come first, as many as the other pages leave room for. The footer names every page of the top level, also those that the header has no room for, and the report of
  the plan shows which these are. A page below another one is reached from the overview on its parent, from breadcrumbs and from a side column. The page itself is marked as the current
  one, and so is the entry of its parent. There is no value `secondary`, because the second level follows from `parent`.
- **Words of the interface** (menu, skip link, "page not found") come from dictionaries in Polish, English and German. They exist before the first
  route, because every text of a component is a property without a default. Another language shows English, marked with `lang="en"` and its
  direction, until the client's content brings its words.
- **Files:** a generated file that would replace a file of the templates is refused. The only exceptions stand in a closed list with a test:
  `package.json`, `package-lock.json`, `src/site.ts`, `README.md` and `.github/workflows/ci.yml`, in which the generator changes a marked place, and, only in a project with pages that are
  not for everybody, `src/env.ts` and `.env.example`, which get the name of the variable that opens them for a trial. The templates hold no data file
  of pages, as they hold no `brand.css`, and the data that the engine writes counts in the digest of a scaffold.

### 4. The plan is compared with the built site
- The harness gets a ninth check, `pages`. It asks the built and running site for each expected address and language, and looks for the blocks and
  forms of the page by their ids. The expected list is in `nexora.project.json`, written from the plan and not read by the router. The result of the
  harness holds what was found, and the engine compares that with the plan itself (`completenessOf`). The data file is never compared with itself: two titles
  that changed places, and a page that both files of the project lack, are found only by the engine. Both also hold each page to its `noindex`: one that has to have it and does not, and one that has it and may not.
- Each block names in `data-needs` what it does not work without, such as `newsletter-provider`: otherwise nobody could see in the built site that a
  connection was taken out. These are ids of the plan, never a name of the client or a key.
- **A form without an address:** the page shows a marked notice with the id of the form. The check takes it as the place of the form, with the state
  `needs-configuration`, never as a working form. With neither form nor notice the check fails. So that the form itself is proved, the matrix builds
  each static form a second time with the address of a local receiver and sends it.
- **Entries:** each entry of the content file has to answer. The blocks are looked for in the first, the last and the longest one, and the result says
  how many were looked at. An empty list says on the page that it is empty; its entry page is reported as incomplete and is no failure. Where a CMS
  gives the entries, the reader writes down the ids that it built from.
- **A page that is not public** is asked for twice: without a session it has to be refused, and with a development session its blocks have to be
  there. `links` and `responsive` use that session too. As long as the protection is not built, such a page is closed to everybody (status 403),
  and only a variable for trials on the developer's own computer opens it: with it the harness looks for the blocks, and a second server without it has to
  refuse the page. A plan with restricted pages gives a project with a warning and a limitation of high severity, and never the status `generated`.
- **Proof of a function:** a mark in the HTML proves that a block is there, not that it works. What it does is tried by unit tests and in a browser.
  The result says for each capability where that was done: in this project (its own tests ran) or only in the trials of the engine.
- **Status:** the five ids stay.

| Assignment | Id | When |
| --- | --- | --- |
| GENERATED | `generated` | Every planned page and required capability is there and checked, and nothing required is open |
| GENERATED_WITH_WARNINGS | `generated-with-warnings` | Every planned page is there, but a required page, capability, picture or text is incomplete, a draft, not connected or unsupported; or a warning as today |
| FAILED | `failed` | A planned page or route is missing, or a check failed. The project is not kept |
| BLOCKED | `blocked` | The plan or its stack is refused. Nothing was written |

  A limitation about something else, such as a hosting that is not chosen, does not change the status. A page or form that the plan does not have is a warning.
  A heading that is not the title in the plan fails the run, because it shows that two pages were changed over.
- **Not built with P7:** the second request with a session (P23a); the ids of the entries from the reader of the content, until which they are found by the
  links to them (P16); the second build of a static form (P18); places for files, all of which count as missing (P14); the names of the variables of a connection,
  with each step that builds one. Of the functions only the choice of the language has a test that is named as evidence.
- The result and the result of the harness rise to version 3 once, together with the check. What the assignment (§5.2, §14) wants to know stands here:

| Wanted | Place in the result |
| --- | --- |
| Id, slug, framework, plan version, time, status, build | As today |
| Pages and routes: planned, generated, missing, warnings of a page | `pages`: counts, and for each page its id, language, address, state, missing blocks and forms. The check `pages` |
| Capabilities | `capabilities`: `implemented`, `needs-configuration`, `incomplete` (a part of it is not built or has no content) or `unsupported`, with its pages and where it was tried |
| Integrations | `integrations`: id of the dependency, provider, `implemented`, `needs-configuration`, `incomplete` (a part that needs it is not built yet or has no content) or `unsupported`, names of the variables |
| Missing sections, forms, components | A missing block or form is named with its page. A block without a component cannot be built: the table of the renderer is checked by the types |
| Assets, content, languages | `assets`: needed, placed, missing. `content`: drafts and missing facts. `locales`: complete, draft or incomplete |
| Navigation | `links` (every link leads to a page) and `pages` (every page of the plan is reached from the start page) |
| Interaction, tests | The unit tests of the project with their number, and the evidence named for each capability |
| Limitations | Description, impact, severity, disposition, later Stage or Part |

### 5. What the engine cannot build is said
There are three such cases: a bespoke function, a provider that the client names and the engine has no adapter for, and a function that belongs to a
system which is not chosen, such as the stock of a shop platform. A bespoke function is a block of the kind `custom` in the plan; the others have the
kind of their function. In each case the project shows a marked notice in its place, without a control that does nothing. The result calls it
`unsupported` with the reason, and the project never gets the plain status `generated`. Another provider is never taken instead. Stage III, where the
agents run the workflows of the plan, `custom-feature-*` among them, is the place where such a function is built.

The same holds for a kind that a later pull request of the Part builds, with a mark of its own (`data-unfinished`: `unsupported`, `not-built`, or `no-content` for a text that is missing). A test names the kinds that are still in it
(`tests/view.test.ts` of the templates), so the list gets shorter with each of them. A block that stands on every page, such as a live chat, shows its notice on every page.

## What this changes in earlier decisions
Each of the two gets its addition in the pull request that builds the change.

| ADR | Until now | With this decision |
| --- | --- | --- |
| [0005](0005-project-generator.md) | The generator reads ids and closed values, never a sentence of the plan | It also reads named text fields that are meant for visitors (titles of pages and blocks, and contact data once the brief has them), and only as data (decision 3). Wishes, purpose, goals, audience, brand context and notes stay forbidden |
| 0005 | A verified plan is the only input | A folder with the client's content becomes a second, optional input. Its rules and its security review come with the pull request that adds it |
| 0005 | No rule for a generated file that has the path of a template | It is refused, with the exceptions of the closed list in decision 3 |
| [0007](0007-minimal-quality-harness.md) | Eight checks, results of version 2 | Nine checks with `pages`, results of version 3 |
| 0007 | A page that a server makes for each request is checked only when another page leads to it, because no list names such pages | The list names every page of the plan, and `pages` asks for each address, also with a development session |

ADR-0006 (isolation) and ADR-0008 (design system) stay as they are.

## Alternatives
- **The generator derives the pages:** it would have to read wishes, the client would see the pages only in the project, and the check would test the
  generator against its own idea.
- **A file made by the architecture workflow:** it needs an agent and is not deterministic. That is Stage III.
- **The kind of a block as an open id, like the ids of platforms:** a new kind would never raise `schemaVersion`. But then a plan could hold a kind
  that no generator knows, and nobody would notice before the project is made. The table over all 24 briefs is the cheaper protection.
- **One source file per page and framework:** three emitters and three kinds of escaping, and generated code that no template test sees.
- **Every page of a server project made for each request:** one route would do, but every public page would be slower and need the server.
- **Usual pages added by the engine:** more pages at once, but pages that nobody asked for or approved.
- **Refuse a plan with a function that cannot be built, or with restricted pages until they are protected:** the client would get nothing for one
  missing part. Nothing is put online in Stage II.
- **New names for the statuses:** they map one to one to the present ids, and the report prints them in capitals already.

## Consequences
+ `verifyPlan` protects the list without a change of its comparison, because it compares every field of the plan.
+ A misread wish is seen in the plan, before anything is built.
+ A new type of page or block is one value and its entries, for every trade and format.
− All golden plans change, and every older plan has to be planned again.
− The routes and the renderer are written three times, as the components are.
− Many projects will be `generated-with-warnings`, because a client seldom gives all texts, pictures and accounts at once.
− A page that the rules misread is built faithfully wrong. The list shows the mistake; it does not correct it.
− The expected list stands in the project, so its own `npm run verify` fails when somebody removes a page on purpose. The README of the project says
  how a page is added or removed together with its entry in the list.
− The time of the checks grows with pages, languages and widths.
