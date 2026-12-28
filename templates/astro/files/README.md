# {{name}}

A website built with [Astro](https://docs.astro.build), TypeScript and Tailwind CSS. NEXORA generated this project; from
here on it stands on its own. Project id: {{slug}}

## First steps

You need Git and Node.js 24 (24.16 or later).

```bash
npm run setup   # turns on the Git hooks; once in every clone
npm ci          # installs the exact versions of package-lock.json
npm run dev     # http://localhost:4321
```

Then start a branch, change something, and run `npm run verify` before you push.

Astro prints a notice about usage data once on every computer. This project sends none, and does not ask for newer versions
of Astro (`astro.config.ts`).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Builds the site into `dist/` |
| `npm run preview` | Serves the last build on this computer |
| `node dist/server/entry.mjs` | With a server (`adapter` in `astro.config.ts`): starts the last build; `HOST` and `PORT` set its address. It does not read `.env`; `node --env-file=.env dist/server/entry.mjs` does |
| `npm run verify` | All checks; the result is in `.harness/result.json` |
| `npm run types`, `npm run lint`, `npm test` | One check on its own |
| `npm run harness:browser` | Downloads the browser that opens the pages for `npm run verify` |

`npm run verify` looks for committed secrets, checks types, code style and unit tests, and builds the site. Then it checks
the built site:

- It follows every internal link, picture and form that asks for a page, after redirects too, and stops at 5000 addresses.
  The page of such a form has to answer without its fields too; a form that sends data is not tried. Links to other sites
  are listed, never opened. A link that runs code (`javascript:`) is an error: check an address from a CMS or a visitor
  before a page uses it. So is a link to an address of this computer (`localhost`). So write addresses inside the site without a
  host, also in pages that a server makes: on the built server `Astro.url` has the host `localhost`, unless
  `security.allowedDomains` in `astro.config.ts` names the host of the request. `Astro.site`, for a full address, needs
  `site` in `astro.config.ts`. If the site needs `security.allowedDomains`, list `127.0.0.1` there too, for this check.
- It asks for every page that `nexora.project.json` names, in every language, and wants there the status 200, the language, a
  title, one heading of the first level, each block of the page with its form and with what it needs, and a way to the
  page from a start page where `linked` is `true`. A link in an element with the attribute `hidden` is a way only when a
  button that can be used opens the element and names its id in `aria-controls` or `popovertarget`. A block that has the
  attribute `hidden`, or nothing in it, is an error, and so is a page that sends its visitors on at once. A notice in
  the place of something that is not finished is no error when `data-unfinished` says so, and neither is a page that the
  list does not name: `.harness/result.json` holds both under `pages`. But a page directly below a list, such as
  `/blog/archive/`, counts as an entry of it and needs the block of an entry. When you add a page of another kind there,
  name it as a page in `nexora.project.json`.
  A page that search engines may not list has to say so (`noindex`), and no other page of the list may; on a site that is
  not to be listed at all the page for unknown addresses has to say it too.
- It opens every page at 360, 768, 1024 and 1440 px, and at 320 px with text of twice its size, as a visitor with weak eyes
  sets it in the browser (WCAG 2.2, 1.4.4 and 1.4.10). Nothing may be wider than the window, also where `overflow-x` hides
  it, and every page needs a viewport declaration, a title and a language. Each page is measured as it loads, and again
  with each part that opens by a click (`<details>`), such as the menu of a phone. A block that
  `nexora.project.json` names and the styles hide in one of these views is an error; what is only transparent, or has
  `visibility: hidden`, is not, because a script may bring it in. The catalogue of the components is
  measured in the same way, and each of its texts, pictures and fields has to be visible, at least with the menu open; a
  link that shows itself only with the focus, such as the one past the menu, gets it. No box with `overflow: hidden` or
  `clip` may cut off a text or field there, not even with an ellipsis. On the pages of the site nothing looks for that.
- It reads the styles of every page and of the catalogue of the components, so also of a component that no page uses.
  A colour, size, font or duration that `src/design/` does not declare is an error, and so are a class without a rule,
  a style that names left or right instead of start or end, a text with too little contrast on its ground, and a
  checkbox or radio button that the site draws itself and nobody can see. The message names the page, the class or
  element and the value. No token can hold a place that a script measures, or a share that comes from data: move a row
  of pictures with scroll snap, keep something in view with `position: sticky`, and draw a share with `<progress>` or
  in an SVG. `harness/design.ts` begins with what this check allows and what it does not see, such as pictures, and
  what appears only after a click or some time after loading. The page transitions of Astro may keep their own times
  and curve; another time comes from `src/design/`, as in `fade({ duration: "var(--transition-duration-page)" })`.

The last two checks use the program file named in `HARNESS_BROWSER`, else the browser of `harness:browser`, else an
installed Chrome or Edge. Without any browser they fail. They open a page that a server makes for each
request only when another page leads to it.

A page that is built in advance and sends its visitor on needs the status: `Astro.redirect("/en/", 301)`. Without it Astro
shows a page of its own for two seconds first, which both checks read and find without a language and a design.

Both checks refuse what a page asks another server for; only a redirect from the site itself to one is followed, and
what a Worker asks for can get through. A page may ask for something, such as a map or a film; the check then sees the
page without it. Its styles may not: `design` reports each address of another server in them, also one that only a
state such as hover, a font or paper needs. The catalogue of the components may not either: a picture, background,
font, stylesheet or frame that it asks another server for is an error, with its address. That includes what the
`<head>` and the styles of the start page bring, as the catalogue is shown in them. No script of the catalogue runs,
so one from another server is not reported there. Of a frame with a page of the site, the check reports neither the
scripts nor what loads late. An address of the site itself may be written in full once a page names it in
`<link rel="canonical">`. That does not hold for a stylesheet, which the checks cannot read there.

A page that computes without end is stopped after a minute. The site has to stand at the root of its address; a base
path is not supported.

## Where things are

| Path | What it holds |
| --- | --- |
| `src/site.ts` | Name and languages of the site |
| `src/locales.ts` | Address, name and writing direction of each language |
| `src/structure/` | The pages of the site and what follows from them (below) |
| `src/pages/`, `src/layouts/` | The routes that show them, their common frame |
| `src/blocks/` | What stands on a page, block by block |
| `src/components/` | The components that pages are built from (below) |
| `src/design/` | The look of every page (below) |
| `src/env.ts`, `.env.example` | Environment variables |
| `public/` | Files served as they are |
| `tests/`, `harness/` | Unit tests; the checks of `npm run verify` |
| `nexora.project.json` | The plan and the versions this project was generated from, and the pages that it should have |

## Pages

`src/structure/pages.ts` holds every page of the site: its title and address in each language, its place in the navigation
and its blocks. Header, footer, language switch, titles and the page for unknown addresses follow from it.
`src/blocks/Content.astro` shows a page, one section for each block, whose id in the HTML is that of the block.

- **Nothing is made up.** A title that is missing, a text that is missing and a function that is not built yet show a notice,
  so the site is not ready to go online before the last one is gone. `src/structure/view.ts` says which kinds of blocks are
  not built yet.
- **To add, change or remove a page,** change it in `src/structure/pages.ts` and its entry in `nexora.project.json`, where
  the pages of the site stand by their ids and addresses, with their blocks; `npm run verify` says what does not agree. Two pages with one address stop the build. A page or a title in a
  language that is new also needs that language in `src/site.ts`.
- **Pages without a link:** a page such as the basket or the search is opened by a control. Until that control is built no link
  leads to the page, and one that is for everybody opens by its address only. The page of a single entry of a list comes with
  the entries.
- **Which route shows a page:** `src/pages/[...path].astro` builds every page in advance, and `404.astro` is the page for
  unknown addresses. On a site with a server `[...request].astro` makes the pages for each request that are not the same for
  everybody, such as the result of a payment, and answers every address without a page with the status 404.
- **Pages that are not for everybody** have `access` `guests` or `accounts`, in `src/structure/pages.ts` as in
  `nexora.project.json`. Every page of the list that has it is made for each request and tells search engines to leave it out;
  so does the whole site when `indexing` is `refused` in both files. **Such a page is closed to everybody** until
  its protection is built: the server answers with the status 403 and a page that says in the language of the address that it
  is not open yet, and nothing else about it. `mayBeShown` in `src/structure/access.ts` decides that, and `[...request].astro` asks
  it for each request; a route that you add for such a page has to ask it, too. A public page names only its title. The
  project has no `robots.txt` and no sitemap: a `robots.txt` that forbids a page would keep a search engine from reading
  this mark.
- **To look at closed pages on your own computer,** set `OPEN_CLOSED_PAGES=only-on-this-computer` in `.env` and start
  `npm run dev` or `npm run preview` again. No other value opens them, and the server says so in its log. **Never set it where others reach the site:**
  everybody could read these pages. `npm run verify` sets it itself to look at them, and then asks a second server without it
  whether each one is closed. A site without such pages does not have this variable:
  with the first page that is not for everybody, write `OPEN_CLOSED_PAGES=` in `.env.example` and
  `OPEN_CLOSED_PAGES` in the list `optionalEnv` of `src/env.ts`.
- **A page with a file of its own** stands in `src/pages/` and gives `Layout` the frame of its address: `frameOf(structure,
  "/prices/", "Prices")`. No navigation leads to it by itself.

## The look

The colours, fonts, larger text sizes and corners of this site stand in `src/design/brand.css`: change them there. The
spacing, widths, line heights, the forms of pictures and the width of a line are in `tokens.css`, the styles of plain
elements, of a `Prose` text, of the arrow of a list that opens, of a checkbox and a radio button, of a table on paper and of a picture in its box in `design.css`.
`public/favicon.svg` is a dot in the shade of the main colour that is seen on light and dark tabs alike. It does not change
with `brand.css`; replace it by a sign of the client. Pages are built from the components (below).
Where none fits, they use the names of these values and hold none:
`bg-primary text-on-primary` is the main colour with the text on it, `py-section` the space above and below a section.
Each such value has a name, for example `--spacing-4`; the messages of the check call it a token, and all of them together
the design system. Tailwind's own colours, text sizes, distances, corners and shadows are removed, so a class such as
`bg-red-500` or `p-7` does nothing. A class that brings its own value, such as `border-8`, `aspect-3/2`, `gap-px` or
`p-[7px]`, still works, but a change in `src/design/` does not reach it. `npm run verify` reports both. Declare a value
that is missing in `brand.css` or `tokens.css`, even when only one place needs it, and mark an element that only a script
looks for with a `data-` attribute instead of a class. A new colour, or a value of a new kind such as a duration, also needs
a line in `tests/design.test.ts`.

`npm test` names the two colours when a text or the edge of a control is no longer readable on its ground (WCAG 2.2 AA). The
fonts are those a computer or phone already has, so the site looks a little different from one device to another.

A browser prints no grounds unless the visitor asks for them, and a white text would then stand on white paper. So every look with
a text on the main colour needs a dark one there, with `print:bg-surface print:text-ink` as the main button has it; `npm test` names
one that lacks it.

A heading breaks a word of 15 letters or more with a hyphen, and a badge or the title of a compact card one of 10, where
the browser knows the language of the page. Chrome does not know Polish, for example, and breaks a word that is wider than
its line at any letter. Say in such a word where it may break: with `&shy;` between two tags, as in
`<h2>Odpowiedzial&shy;ność</h2>`, and with `\u00ad` in a string of the code, as in `title={"Odpowiedzial\u00adność"}` for
a component. Nobody sees it anywhere else.

## Components

Build pages from the components in `src/components/`: `Header`, `Section`, `Stack`, `Cluster`, `Grid`, `Heading`,
`Text`, `Link`, `Button`, `Badge`, `Card`, `Figure`, `Rows` (prices, opening hours), `Accordion` (questions and
answers), `Table`, `Breadcrumbs`, `Pagination`, `Prose` (a text from a CMS or a file), `Notice`, `Input`, `Textarea`,
`Select`, `Choices` (radio buttons or checkboxes), `FileField` and `Checkbox`. A file in `src/pages/`
imports one with `import Button from "../components/Button.astro"`. What each one takes stands in
`src/design/props.ts`; the other attributes of its element pass through, except for a class or a style, and `Header`
takes no others. How they look is in `src/design/classes.ts`. They have no text of their own and work without a script
in the browser.

**A picture** stands in a `Figure`, with a text for those who do not see it, and with its own width and height in pixels, so
that the page does not jump while it loads:

```
<Figure image={{ src: "/oven.jpg", alt: "The oven of the bakery", width: 1200, height: 675 }} />
```

One that only decorates says so with `decorative: true` instead of `alt`. The types refuse one that has neither, and the
build, or a page that a server writes, stops at an empty address or text, at a missing size and at a `Figure` that was
given nothing, or only what a condition leaves when it does not hold (`{photo && …}`). The first large picture of a page
gets `eager`; every other one loads when the visitor comes near. Where a picture is not there yet, `missing={{ id: "oven", text: "Picture of the oven" }}` keeps its place with a box that
nobody takes for a picture. It stands in place of a picture between the tags of the `Figure`, too, so take it out when
that one is there.

**Tables, choices and files.** Their texts are all yours:

- `Table` is for facts in rows and columns, such as times, sizes or prices. A name stands above each column and at the start of
  each row; mark the column that names the rows with `names` if it is not the first. `number: true` puts the digits of a column below each
  other. An empty cell shows the text of `empty`, such as "closed", because nobody can tell nothing from something forgotten;
  the build, or a page that a server writes, stops at a cell without either. Wider than its place, the table scrolls in its own box, which
  the keyboard can reach. On paper nothing scrolls: there a long word of a table with many columns can break at any letter. A number does so
  only where a row of them is wider than an upright sheet of A4, such as amounts for twelve months: give those in thousands, or in two tables.
  A table in a `Prose` text scrolls in the same way where its columns have no room.
- `Choices` shows all answers to one question: one of them, or with `multiple` as many as the visitor likes. `free` adds a last choice with a
  field of its own, such as another amount; give that field a name of its own, too. No script ties the two together, so whoever reads
  the form has to ask again when the field and the choice do not agree. A closed choice (`disabled`) is struck through, unless it is the
  chosen one: say why in its `hint`.
- `FileField` lets a visitor choose files and sends nothing. Its form needs `method="post"`, `enctype="multipart/form-data"` and an address that
  takes files, and that address has to check the kind, the size and the number again: `accept` is only a proposal to the browser. The
  browser writes the button in its own language, and the name of a long file goes on below it.

**Ways through the site.** `Breadcrumbs` gets the pages above and the title of the page itself. The pages of `src/structure/pages.ts` that
have a `parent` show it already. `Pagination` gets the address of every page of a list and the place of the current one, and shows the
first, the last and those beside it. Answer an address behind the last page as not found: the component stops there.

Astro writes colours, classes and `left` or `right` into the HTML of a Markdown file, and `npm run verify` reports them. For
such a file in a `Prose`:

- Set `markdown: { syntaxHighlight: false }` in `astro.config.ts`, and name no language at a block of code.
- Do not align the columns of a table (`:---`, `---:`).
- For footnotes, write rules for `.footnotes` and `.data-footnote-backref` in `design.css`; for a list of tasks, rules for
  `.contains-task-list` and `.task-list-item`, and one that gives the boxes in it an `accent-color`.

`npm run verify` draws every component in every look into `.harness/catalogue/`, one picture for each language and width,
such as `en-360.png`, and `en-360-open.png` with the menu and every closed answer open; there are none with
large text. The pictures are for people, for example a client who has to approve the look. They are no part of the site. Names of months stand for the texts: Node.js has them in
nearly every language, so that nothing is made up, and joined together they make the long words that show whether a text
leaves its box. There is always a language written from right to left.

To add a component:

1. Write `src/components/<Name>.astro`, its properties in `src/design/props.ts` and its look in `src/design/classes.ts`,
   only with values of `src/design/`, and with `start` and `end` instead of left and right.
   Give it no styles in its own file: the catalogue has only those of the start page.
2. Add the HTML it has to write to `contract` in `tests/components.test.ts`, with the name of each look in place of its class.
3. Show it in each of its looks in `tests/catalogue.ts`.

`npm test` fails when a component or a look of `classes.ts` is missing in one of the two.

## Secrets

Copy `.env.example` to `.env` and fill in the values there. Git ignores `.env`; no value belongs in any other file. To add
a variable, write its name in `src/env.ts` and in `.env.example`; both files show how. Code that needs it calls `readEnv`,
or `readOptionalEnv` for one that may be missing.
Call it on the server or during the build, not in a `<script>` for the browser.

A variable in `requiredEnv` of `src/env.ts` that is missing stops the build, and every other command that reads `astro.config.ts`: `dev`,
`types`, `test` and `preview`. The message names it and never shows a value. So set it also where `npm run verify` runs
without `.env`, for example in `.github/workflows/ci.yml`. The variables of the live site are set at its host; a server of
Astro does not look at them when it starts, but a page that calls `readEnv` fails when a visitor asks for it.

In `.env`, a dollar sign is a character like any other.

## Guard rails

- `.githooks/pre-commit` refuses `.env` files and secrets it recognizes by their form or name.
- `.githooks/pre-push` lets the first push create `main` and then refuses to push to it or to delete it. Changes go
  through a branch and a pull request.
- `.claude/settings.json` denies Claude Code destructive Git commands and reading `.env`.
- `.github/workflows/ci.yml` runs `npm run verify` and, as a check that is not required, `npm audit` for every pull request.
  `timeout-minutes` of its job `verify` fits the pages that were planned. Raise it when the site has many more of them.
- `.github/main-ruleset.json` protects `main` on GitHub. After the first push, import it once: **Settings > Rules >
  Rulesets > New ruleset > Import a ruleset**.

What they do not do: the hooks work only in a clone where `npm run setup` was run, and `--no-verify` skips them. The hook
knows forms and names only: the usual forms of keys, and a value of at least 8 characters with a digit and without spaces,
under a name that ends in token, secret, password or a kind of key. Under a name in capitals (`API_TOKEN`) it finds the
value with or without quotes, under one in small letters (`apiKey`, `password`) only in quotes. Without quotes it reads
only up to the first `$`, comma, semicolon, quote or bracket, and that part needs the 8 characters and the digit. Words
and short numbers joined by hyphens, dots or slashes, such as `text-2xl`, count as a name when they stand in quotes. Any
other secret gets through. Begin a made-up value with `example`, and rename a variable that holds no secret. The rules for
Claude Code match the text of a command, so another wording or another tool is not stopped. Only the imported ruleset
protects `main` for everyone, and GitHub may offer rulesets for private repositories only with a paid plan. A secret that
was committed or pushed has to be replaced at its provider.

## Packages

All versions are fixed. Three `overrides` in `package.json` replace packages of `svgo`, which Astro uses, because the
versions it asks for have known vulnerabilities; remove them when `npm audit` is clean without them. Two packages of the build
have a copyleft licence and are used unchanged: `lightningcss` (MPL-2.0) and the `libvips` library of `sharp`
(LGPL-3.0-or-later).
