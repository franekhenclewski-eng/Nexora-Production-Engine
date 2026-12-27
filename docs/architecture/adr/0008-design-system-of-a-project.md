# ADR-0008: The design system of a generated project and its components

- Status: Accepted (2026-12-24)

## Context
Every page of a generated project has to look like the same site, and like the site of this client. The generator reads ids and
closed values, never a sentence ([ADR-0005](0005-project-generator.md)), so "calm earthy colours" in a brief cannot become a
colour by itself. The three frameworks share no component format, and Tailwind brings hundreds of values that belong to no
design. Part II of Stage II ends only when a check shows that all visual values come from the design system.

## Decision
- **Input:** the optional part `design` of the brief, with `character` (`calm`, `warm`, `editorial`, `bold`, `practical`) and
  `primaryColor` (`#rrggbb`). The plan always has a character, from the project type when the brief gives none (since
  2026-12-27 from a known trade first, see the addition below), and the colour or `null`; the character then has colours of its own. Whoever writes the brief turns the client's words into these values, and the client approves the result.
- **Place:** `src/design/` in every project. `tokens.css` removes every value of Tailwind's theme and holds the scale that all sites
  share, down to the forms of a picture and the width of a line. `brand.css`, written by the generator, comes after it and holds
  what makes this site itself (colours, fonts, sizes, corners). `design.css` imports Tailwind and both, and holds the rules
  for bare elements, for a `Prose` text, for the arrow of a list that opens, for a checkbox and for a picture in its box.
- **Palette:** twelve roles computed from one colour, in OKLCH, with the contrast measured on the rounded values. The client's
  colour is never changed where it fills an area of a page. Where the border of a button or of a ticked checkbox needs more
  contrast against the page, it gets a darker shade. Links have the colour of the text and a line below; the focus mark is a dark
  ring with a light one, so that it shows on every ground. The favicon, which the generator writes too, has the shade of the main
  colour that is seen on light and dark
  browser tabs alike.
- **Fonts** are lists of those that systems have. Nothing is loaded from another server.
- **Components:** the same names, properties and HTML in each framework, thin files around shared ones: classes, property types
  and the wiring of a form field. A component accepts no class and no style, has no text of its own and works without a script.
  Some have code all the same: it closes the menu after a click on one of its links, and in Next.js and SvelteKit it keeps what a
  visitor has typed.
- **Tests:** one contract file, the same in every project, gives the expected HTML of each component. The components on disk, in the
  contract and in the catalogue have to be the same set, and the catalogue has to show every look.
- **Catalogue:** a test writes it to `.harness/`, and only the browser of the harness can open it. It is measured like a page, also
  from right to left, and photographed for people.
- **Check `design`:** the harness reads every rule, class and style of the built and running pages and of the catalogue. A visual value
  that is not one of the design system, a class without a rule, a style that names left or right, a text without enough contrast
  on the ground it stands on, and a checkbox or radio button that the site draws itself and nobody can see fail the project. For
  that, `Checkbox` draws its box and its tick itself: nothing can measure what a browser paints. The turns and shares in the
  arrow of a list and in that tick are the geometry of a drawing: they need no name.

## Alternatives
- **Only a character, no colour:** a client's brand colour is the one thing most of them have.
- **A palette in the brief:** nobody gives twelve colours, and nothing would hold their contrast.
- **A component library as a package:** none covers all three frameworks with the same HTML, and each brings its own look and scripts.
- **A lint rule or a search for forbidden classes:** it cannot see which value wins, nor the styles that a framework adds.
- **Storybook or a hidden page in the site:** a large tool for a page that one test can write, or an internal page on a client's site.

## Consequences
+ A change of `brand.css` changes the whole site, and an unreadable colour fails a test.
+ Part III composes pages from components that already fit small screens and texts from right to left.
− Two sites of the same kind without a brand colour look alike until the client gives one.
− A site looks a little different on each system, because its fonts are the system's.
− Each component is written three times. The contract finds a difference; it does not prove the look, which only people see in the
  pictures.
− The check has limits. As a trial it missed sizes in percent or of the window, scaling, a value used for the wrong purpose and the
  browser's colour of an unstyled control; P3 of Part II closed these. It still cannot judge a text on a picture, nor the
  contrast in a state such as hover. The head of `harness/design.ts` names everything that it does not see or judge.
− A sixth character raises the version of the plan contract, as every new value of a closed list does.

## Addition (2026-12-27): the industry
The character came from the kind of site alone, so a funeral home, a kindergarten and a night club started from the same look.

- **Input:** when the brief gives no `design.character` and the site is a `marketing-site` or a `modernization`, the short field
  `business.industry` decides, through a closed table of trades in English and Polish (`src/knowledge/industries.ts`). A trade
  that the table does not have, and every other kind of site, keeps the character of the kind of site.
- **No sentence is read,** neither `business.brandContext` nor the purpose. The rule of this decision stays: a look is never taken out of a text.
- **It is said:** without a character in the brief the plan has the gap `design-character`. Its assumption names the character,
  what decided it and the other four. When the client described the look in words, it is `important` and says that those words
  are not applied by themselves.
- **Not chosen:** a sixth character (dark, luxury), which would raise the version of the plan contract; a default colour per
  trade, because the colour follows the character already. A dark ground is a choice of its own, not a character: it is in the scope
  of Stage II Part III ([roadmap](../../roadmap/MASTER-ROADMAP.md)).
- **Consequence:** two sites of the same trade without a brand colour still look alike; two of different trades often do not.
  A wrong match costs one correction by the client, as the plan names the choice.
