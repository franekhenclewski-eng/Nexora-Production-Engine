# ADR-0007: The minimal quality harness of a generated project

- Status: Accepted (2026-12-23)

## Context
Exit criterion 3 of Stage II wants a minimal harness in every generated project. Its results must be comparable between
frameworks and readable by a program. The full quality automation is Stage III.

## Decision
- One harness, the same code in every project, started with `npm run verify`. Only one file differs per framework: how the
  built site is started and which pages it has.
- **Checks:** project (no secret, no `.env` in Git), types, lint, unit tests, build, links, pages (added on 2026-12-28,
  see the last addition), responsive and design (added on 2026-12-24, [ADR-0008](0008-design-system-of-a-project.md)). The generator adds the clean install. Types and lint are
  included because a build can pass with type errors.
- **Links:** every internal link, asset and `#` target of the built and running site is followed. Links to other sites are listed,
  never opened, so a foreign server cannot fail a project.
- **Responsive:** the site must not be wider than the window at 360, 768, 1024 and 1440 px, the widths of the
  `responsive-implementation` workflow, measured in a real browser through `playwright-core`, and (added on 2026-12-28) at
  320 px with text of twice its size, the least room that WCAG 2.2 asks for (1.4.4 and 1.4.10). Each page also needs a viewport
  declaration, a title and a language.
- **Design** (added on 2026-12-24): every visual value that the built pages and the catalogue of the components show has to
  come from `src/design/`, and every text in the HTML needs enough contrast on its ground, read in the same browser. The head
  of `harness/design.ts` says what the check allows, what it does not see and what it does not judge.
- **Honest results:** without a browser the last two checks fail; they are not skipped. A check is skipped only when the
  one it needs has failed, and the harness then fails as well.
- **Result:** `.harness/result.json` with each check's id, status, duration and details. The generator trusts it only when every
  check is present and passed and the exit code agrees. A new check raises the `schemaVersion` of the result: 2 since `design`.

## Consequences
+ A project is qualified in the same way whatever its framework, and Stage III can extend one harness.
+ `playwright-core` is one package without an install script, and the browser suite of Stage III builds on the same library.
− Every machine and CI that qualifies a project needs a browser.
− A page that a server makes for each request is opened in the browser only when another page leads to it. The check `pages` asks for it by its address.
− The checks see a page as it loads: no menus, dialogs or clipped content. That is Stage III.

## Correction, 2026-12-24: menus are opened
The last consequence no longer applies to what a `<details>` opens, such as the menu of a small screen. The check `responsive`
measures a page as it loads, then opens every `<details>` whose button is visible, one after the other, and measures again each
time. It also measures the catalogue of the components ([ADR-0008](0008-design-system-of-a-project.md)) as it measures a page,
keeps its pictures, and wants each of its texts, pictures and fields to be visible, and nothing to lie over a link or button.
Covered texts that belong to no link or button, dialogs that need a script and, on the pages of the site, clipped content stay
unseen. The check `design` opens nothing: it reads what stands in a closed menu, but what a script adds only after an action
stays unseen there.

## Addition, 2026-12-27: the catalogue asks no other server
A foreign server still cannot fail a page: the browser refuses what a page asks one for, without a word, as a site can need a
map or a film. Only a redirect from the site to another server is followed. What a Worker asks for can get through. For the
catalogue of the components such a request is now an error. `responsive` names each address of a picture, background, font,
stylesheet or frame once, with the first page of the catalogue that asks for it, also when it comes from the frame of the
start page. A script is not reported, because the Content-Security-Policy of the catalogue refuses each one before it is
asked for. The scripts and what loads late in a frame with a page of the site stay unseen: that policy does not reach into
it, and no component has a frame.

What only a state such as hover asks for is not asked for in the check. `design` reads every rule anyway, so it reports each
address of another server in the rules and `style` attributes of every page, the catalogue included. Only styles count: a map or
a film in a page stays allowed. The site's own address, written in full, is known from a page that names it in
`<link rel="canonical">`: each framework keeps it in another place, and Next.js in no configuration file.

## Addition, 2026-12-27: the catalogue cuts nothing off
In the catalogue, a text or field that a box with `overflow: hidden` or `clip` cuts off is an error, in whole or in part, at each
width, with everything closed and with everything open. `responsive` names it with that box. An ellipsis is no excuse: no component
has one. Not reported are a text for screen readers only, a picture, as it can be cut to its form, and the text in an SVG, what can be
scrolled, a list that shows nothing while it is closed, less than two pixels, and the little that a line as high as the size of its
letters takes off them. What a round corner, a `clip-path` or `contain: paint` cuts off stays unseen. The pages of the site are not
held to this: there a slide can wait for its script, or a text show only its start, on purpose, and a false alarm would stop the
whole project.

## Addition, 2026-12-28: the pages of the plan
The ninth check, `pages` ([ADR-0009](0009-pages-of-a-generated-project.md), decision 4), asks the running site for each page that `nexora.project.json`
names, in each language, also for one that no link leads to. It knows a page only by its HTML: status, language, title, first heading, and the marks of
each block (its id, `data-unfinished`, `data-form`, `data-needs`). `links` tells it what the links alone lead to from the start pages. A page or form that
the list does not name is written down and is no error, because the owner may add one. One page is an exception: directly below a list, as `/blog/archive/`,
it counts as an entry and needs the block of an entry, until the check gets the ids of the entries (P16). There the owner names the page in
`nexora.project.json`, and the message says so. The check needs `build` and not `links`, so a broken link does not
hide a missing page.

The result has version 3. New in it are what the check found (`pages`), a kind for each finding of the check `project` (`findings`), the number of unit
tests (`tests`) and the open points of the content (`open`), which is `null` as long as a project has no content. A project that was made before keeps its
own harness and its own format; the engine reads only the version that it writes.

`responsive` and `design` still open only what links lead to. A page such as the result of a payment is asked for, but not measured.
