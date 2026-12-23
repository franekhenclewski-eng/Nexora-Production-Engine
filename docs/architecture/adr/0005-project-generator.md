# ADR-0005: The project generator and its boundary with the planning engine

- Status: Accepted (2026-12-23)

## Context
Stage II turns a plan into a website project. The planning engine already decides what is built; the generator must not decide
it a second time, and it writes to the disk and runs programs, which the engine never does.

## Decision
- The generator is a layer of its own, `src/generator/`. It imports the plan contract, the shared constants and the report
  helpers; nothing but the CLI and the package entry imports it, and it never imports the repository tooling
  (`src/github/`, `src/quality/`). A test holds these rules.
- Its only input is a plan that `verifyPlan` accepts: `ProjectPlanSchema`, the agreement of the parts, and the same plan when
  the embedded brief is planned again. It reads ids and closed values, never a sentence of the plan.
- It refuses, before it writes anything: a blocked plan, a framework without an id or without a scaffold, a separate back end
  and a host that cannot run the site. It never replaces a framework by another.
- Each framework has its own scaffold: a folder of plain template files and one module that says which files change per project.
  What all projects share (harness, guard rails, secret handling) is one common template. There are no conditions on the
  framework inside a template file.
- A scaffold has a version, raised with every change of its templates.
- `nexora generate <plan.json>` is the command: exit code 0 for a project, 1 for an error, 2 for a blocked plan.

## Consequences
+ A new framework is a folder and a module; the pipeline does not change.
+ The pipeline is tested in seconds with a scaffold made for the tests.
− An old plan is refused after an engine update and has to be planned again.
− Each variant carries its own lockfile, which has to be kept up to date.
