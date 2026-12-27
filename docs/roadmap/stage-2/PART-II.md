# NEXORA — Stage II, Part II: Design System & Component Generation

| Field | Value |
| --- | --- |
| Document | `NEXORA-RM-1` Stage II Part II (Part document under the roadmap's §4 Parts rule) |
| Stage | [Stage II — Website Production Engine](../MASTER-ROADMAP.md#stage-ii--website-production-engine) |
| Assigned | 2026-12-24, on the user's explicit instruction, after Part I had been closed and reported. The scope is that of the roadmap |
| Baseline | `main` at 9d52f67 (the close of Part I, PR #32) |
| Status | In progress |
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
[ADR-0008](../../architecture/adr/0008-design-system-of-a-project.md).

| Decision | Reason |
| --- | --- |
| A brief gives at most two things about the design: one of five characters and the main colour of the brand. The plan always holds a character, and the colour or `null` | A program must not read a look out of a sentence. A second colour, fonts and corners had no need in any example plan |
| The palette is computed, not chosen: every accepted colour gives readable text | Clients give a colour, not a palette, and many brand colours cannot carry white text |
| Fonts are those that computers and phones already have | No request to another server, no package, letters for every script. The price is that a site looks a little different on each system |
| Light colours only | No plan asks for a dark version, and it would double every pair of colours to check |
| Tailwind's own values are removed | A class that names one of them (`p-7`, `bg-white`) then does nothing. Values in brackets and bare numbers still work, so the check has to find them |
| Components take no class and no style | A page cannot leave the design system through a component |
| One contract test with the expected HTML for all three frameworks | A difference between the frameworks fails, without comparing projects |
| The catalogue of the components is made by a test and is never part of the site | A client's site must not publish an internal page |
| The check is a step of the harness of its own, `design`, and reads the built and running site | The completion condition needs a visible result, and only the browser knows which value wins |

## Phases

| Phase | Content | State |
| --- | --- | --- |
| A | Assessment with working prototypes in all three frameworks | Done (§1) |
| B | The design in the brief and the plan | Done |
| C | The design system in every project | Done |
| D | The components with their tests and catalogue; the check of the design system | In progress |
| E | Both variants of each framework, every example plan; final report and verdict | Planned |

## Progress

Each row is one pull request, in the order of its dependencies. "Own" says why a change is not bundled (`NEXORA-OP-1` §2.3).

| PR | Topic | Depends on | State |
| --- | --- | --- | --- |
| P1 | Assessment, this document, ADR-0008, and the design in the brief and the plan (128, first half). In one pull request: Graphify reviews no change that only touches documents, and the merge gate needs its review | — | Merged on 2026-12-24 as PR #33 (f22fb16) |
| P2 | The design system in every project: values, characters, palette, `brand.css`, readable colours as a test (128, 129). Own: it changes every template | P1 | Merged on 2026-12-24 as PR #35 (d20bff8) |
| P4 | The components in Astro, Next.js and SvelteKit, the contract test and the catalogue; the frames, start pages and 404 pages built from them (131). Own: it depends on P2 and changes every template | P2 | Merged on 2026-12-27 as PR #36 (c01201e) |
| P3 | The harness check `design`, also for the catalogue (130), and with it what the review of the whole Part left open: a checkbox that the component draws, a name for the form of a picture and the width of a line, a favicon in the main colour, texts that a box of the catalogue cuts off, and files of other servers in the catalogue and in styles. Own: it is a gate of every project | P2, P4 | In progress |

The closing change (P5: the recorded matrix, the final report and the verdict) follows them and is not listed, as a change cannot
record its own merge.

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
| `Select` | Booking and options: clinic, restaurant, outdoor shop, shops |

Left out, as no example plan needs them or a component above does it: tabs, accordion, dialog, carousel, badge, icon, breadcrumbs,
pagination, table, radio buttons. Part III adds one when a page needs it.

### 1.4 Dispositions of what earlier Parts handed over

| Item | Class | Reason and place |
| --- | --- | --- |
| Design system and components ([Part I](PART-I.md), out of scope there) | IMPLEMENT IN THIS PART | P2 to P4 |
| The harness sees no menus or clipped content (ADR-0007) | IMPLEMENT IN THIS PART | A page is measured as it loads, and again with each menu opened (P4). In the catalogue a text or field that its box cuts off is an error (P3). On the pages of the site, and under a round corner, only people see it; comparing pictures is Stage III |
| Feature rules split (078), list of pages (085), planning rules, language detection (045), CLI options (033, 040) | DEFER TO STAGE II PART III | Unchanged; this Part adds no feature rule and no page |
| Gate split (079) | DEFER TO STAGE II PART IV | Unchanged |
| Word template of the design approval | DEFER TO STAGE IV | A user action. The pictures of the catalogue are what a client can be shown until then |

### 1.5 Risks

| Risk | What this Part does about it |
| --- | --- |
| Two projects of the same kind without a brand colour look alike | Deliberate: the plan asks for the colour, its report says that the default colours need the client's approval, and the result of the generator has to repeat it (P2) |
| The check trusts the two files with the values: whoever adds one there passes | A test holds the colours; taste is a matter of review |
| The check reads CSS as frameworks and Tailwind write it, and an update can change that | Mistakes are planted in a clone of every variant in CI, so an update that blinds the check fails |
| The trial version of the check missed a few kinds of values: sizes of boxes in percent or of the window, scaling, a value used for the wrong purpose, the colour that a browser gives an unstyled control, and text on pictures | P3 closed those that can be closed without false reports; the head of `harness/design.ts` names the rest |
| The other variants (Astro with a server, Next.js static, SvelteKit with a server) were not tried in the assessment | Every package is checked in all six in CI |
| System fonts differ between machines | Pictures are for people here; comparing them is Stage III |
| Not verified: Firefox, Safari, screen readers, real phones | Stated in the final report; browser coverage is Stage III |

## 2. Findings register

Numbered on from Part I (NX-AUD-128 and later).

| ID | Finding | Class | Disposition |
| --- | --- | --- | --- |
| 128 | The plan promised that colours and typography are derived from the client's logo, and a design system of its own when there is none; nothing does the first, and the brief had no field for a colour | Medium, functional | Fixed in P1: the fields `design.character` and `design.primaryColor`, the gap `brand-colors`, and assumptions and a workflow step without that promise. Fixed in P2: the generator makes the colours, fonts and corners of a project from them, and its result says what became of the client's colour |
| 129 | The frames of the projects take their colours and sizes from Tailwind's own theme, so there is nothing to change in one place | Medium, architecture | Fixed in P2: Tailwind's own theme is removed, and every value stands in `src/design/tokens.css` or `src/design/brand.css` |
| 130 | No check fails when a page uses a visual value of its own | Medium, tests | Fixed in P3: the check `design` of the harness reads every built page and the catalogue of the components, and fails for a visual value that `src/design/` does not declare. `npm run check:projects` holds it: in a clone of each variant the check has to report every mistake of `tests/planted/` once, and nothing else |
| 131 | The width check measures a page as it loads, so a menu that is too wide when it opens is not found | Low, tests | Fixed in P4: the check `responsive` opens each `<details>` with a visible button, one after the other, and measures again |
