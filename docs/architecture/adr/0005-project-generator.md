# ADR-0005: The project generator and its boundary with the planning engine

- Status: Accepted (2026-12-23)

## Context
Stage II turns a plan into a website project. The planning engine already decides what is built; the generator must not decide
it a second time. It also creates folders and runs programs, while the planning engine writes at most its own plan file.

## Decision
- The generator is a layer of its own, `src/generator/`. It imports the plan contract (`src/plan/` without `buildPlan`,
  `src/types.ts`, `src/brief/`), file reading (`src/input/`), the shared constants and the report helpers. Nothing but the CLI
  and the package entry imports it, and it never imports a planning step or the repository tooling (`src/github/`,
  `src/quality/`). `tests/import-boundaries.test.ts` holds these rules.
- Its only input is a plan that `verifyPlan` accepts: `ProjectPlanSchema`, the agreement of the parts, and the same plan when
  the embedded brief is planned again. It reads ids and closed values, never a sentence of the plan.
- It refuses, before it writes anything: a blocked plan, a framework without an id or without a scaffold, a separate back end
  and a host that cannot run the site. It never replaces a framework by another.
- Each framework has its own scaffold: folders of plain template files and an entry with its id, version and variants. The
  files that change per project are the same for every scaffold, so one renderer changes them.
  What all projects share (harness, guard rails, secret handling) is one common template. There are no conditions on the
  framework inside a template file.
- A scaffold has a version, raised with every change of its templates; a test holds it to a digest of their files.
- `nexora generate <plan.json>` is the command: exit code 0 for a project or a dry run without a problem, 2 when the plan is
  blocked or its stack is refused, 1 for any other error.

## Addition of 2026-12-27 (ADR-0009)
- Beside ids and closed values the generator reads the titles of the pages and blocks in `site`. They are meant for visitors and can be the client's
  words, and they are written only as JSON into `src/structure/pages.ts`. Wishes, purpose, goals, audience, brand context and notes stay forbidden; a
  test holds every text of the example briefs to that (`tests/scaffolds.test.ts`).
- A file that the generator writes and a template also holds is refused. The generator changes these template files and no other: `package.json`,
  `package-lock.json`, `src/site.ts`, `README.md` and `.github/workflows/ci.yml` (the minutes of its job), and since P8, in a project with pages that are not for everybody, `src/env.ts` and
  `.env.example`, which get the name of one variable.

## Consequences
+ A new framework is its folders and an entry; the pipeline does not change.
+ The pipeline is tested in seconds with a scaffold made for the tests.
− An old plan is refused after an engine update and has to be planned again.
− Each set of packages has its own lockfile, which has to be kept up to date; the static and the server variant of a scaffold
  can differ.
