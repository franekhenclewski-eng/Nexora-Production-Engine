# Development Standards

Engineering standards for NEXORA and for websites produced by NEXORA. Operating permissions are governed by
[`NEXORA-OP-1`](../policy/OPERATING-POLICY.md); product principles by
[`NEXORA-PR-1`](../principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md).

## 1. NEXORA engine code

- **Language:** TypeScript (strict, `noUncheckedIndexedAccess`), ESM, Node 24 (`.nvmrc`); 22 (until 2027-04-30) and 26
  are supported and tested in CI ([ADR-0004](../architecture/adr/0004-toolchain-pinning.md)).
- **Validation:** every external data input (briefs, catalog YAML, registry JSON) is validated with zod before use.
  CLI arguments are parsed with `node:util` `parseArgs` (unknown options are rejected) and checked by hand
  (`--format`, the `--out` path; `buildPlan` rejects an invalid `--today`), not with zod. Domain logic receives
  typed data only.
- **Determinism:** planning is deterministic — the same brief, catalog, registry and planning date always produce the
  same plan with the same engine code. The plan names the package version (`ENGINE_VERSION` in `src/plan/identity.ts`,
  kept equal to `package.json` by a test; a new version changes the golden plans), which is not raised for each rule
  change: two commits with the same version can plan differently. No clock, randomness or I/O inside the rule modules;
  `buildPlan` reads the bundled catalog and registry from disk only when the caller does not pass them.
- **Contract:** the planning engine's shared domain types live in `src/types.ts`; the brief type is inferred from its
  zod schema in `src/brief/schema.ts`, and option and helper-result types are declared in the modules that own them
  (see the `src/types.ts` header); changing them requires updating `docs/architecture/OVERVIEW.md`.
- **Plan contract:** a change to `ProjectPlan` changes `ProjectPlanSchema` in the same PR and follows the `schemaVersion`
  policy ([OVERVIEW](../architecture/OVERVIEW.md) §2, "Plan contract").
- **No duplicate abstractions:** extend existing modules/workflows instead of adding parallel ones.
- **Tests:** vitest; every rule in analysis/stack/dependencies/planner has a test; bugs get regression tests.
- **Golden plans:** every brief in `examples/briefs/` (YAML or JSON) has a golden JSON plan in
  `tests/golden/<stem>.plan.json`, planned at a fixed `--today` (`tests/golden-plans.test.ts`). A change that alters
  an example plan fails that test; when the change is intended, regenerate on purpose with
  `UPDATE_GOLDEN=1 npx vitest run tests/golden-plans.test.ts` (refused in CI) and review the golden diff in the same PR.
- **Lint/format:** ESLint (typescript-eslint recommended + `consistent-type-imports`).
- **Template files** (`templates/`) are type-checked, tested and linted with their framework's rules inside a
  generated project; most of them need packages this repository does not install. The root `tsc` does not read them.
  The root Vitest runs `harness/run.ts` with `harness/watch.ts`, whose tests are only here
  (`tests/harness-run.test.ts`), the pre-push hook, and the templates' own tests of `src/env.ts`,
  `src/structure/`, `harness/project.ts` and the link check (`tests/harness-parts.test.ts`; for the last one `parse5` is a development dependency) and of the
  colours (`tests/project-design.test.ts`, with a `brand.css` that the engine makes). It also tries what the form fields share
  (`src/design/field.ts`, in `tests/project-fields.test.ts`). The two checks that use a browser
  are tested here with a stand-in for it (`tests/harness-widths.test.ts`, `tests/harness-design.test.ts`), and so is the
  catalogue of the components that both open (`tests/harness-catalogue.test.ts`);
  `npm run check:projects` tries them in a real one. The check `pages` is tried on a small local server (`tests/harness-pages.test.ts`), and in a built site with the defects of `tests/planted/pages/`. Whoever changes what `harness/design.ts` reports adds an example to
  `tests/planted/`: a mistake it must report, or correct code it must not. The root ESLint does read the templates'
  JavaScript and TypeScript files, and it knows no Node.js global (`console`, `process`, `URL`, `fetch`) in a template's
  `.js` or `.mjs` file, so a template's scripts are written in TypeScript. An ESLint configuration is stored as
  `_eslint.config.js`, because `npm run check:policy` refuses a second `eslint.config.*`.
  Before a push that changes a template or the generator, run `npm run check:projects`, with `--framework <id>` when
  only one framework is concerned, and `--runtime static` or `server` when only one variant is; a changed template also needs a new version of its scaffold
  (`tests/scaffolds.test.ts`).
- **Components of the templates:** a component is changed in all three frameworks in the same pull request;
  `templates/common/tests/components.test.ts` holds them to the same HTML. A new one needs its need in the document of a Part.
- **Dependencies:** free/open-source, pinned exact versions; justify each new runtime dependency in the PR.
- **Gate:** `npm run verify` must pass locally and in CI.

## 2. Websites produced by NEXORA (defaults, adaptable per project)

| Area | Default bar |
| --- | --- |
| Look | Colours, sizes, fonts and corners only from `src/design/` of the project, pages built from its components; the check `design` of its `npm run verify` holds the values |
| Accessibility | WCAG 2.2 AA; axe-core: zero serious/critical violations; Lighthouse accessibility ≥ 95 |
| Performance | Lighthouse ≥ 90 performance, Core Web Vitals "good" (LCP < 2.5 s, INP < 200 ms, CLS < 0.1) |
| SEO | Lighthouse SEO ≥ 95; valid structured data; sitemap, robots, canonical, hreflang for multi-locale |
| Testing | Unit (vitest), e2e + visual regression (Playwright) on mobile/tablet/desktop viewports |
| Privacy | GDPR/RODO: privacy policy, consent before non-essential cookies, DPA where personal data is processed |
| Security | No secrets in repo; dependency audit in CI; security headers; form spam protection |
| Content | Client-approved copy; images optimized (AVIF/WebP, responsive sizes) |

Deviations are allowed when justified by the project and recorded in the project plan's assumptions.

## 3. Documentation

- Significant architectural decisions of the engine → ADR in `docs/architecture/adr/NNNN-title.md` (context, decision,
  consequences). A client project's ADRs are kept with the project, never in this repository (OVERVIEW §7).
- `docs/STATUS.md` reflects the current state after each meaningful increment.
- Do not duplicate policy text; reference it by ID (`NEXORA-OP-1 §n`).

## 4. Data handling

- Client documents, contracts and personal data are stored in the Microsoft 365 "Nexora documents" folder
  (see [MICROSOFT-365.md](../integrations/MICROSOFT-365.md)), **never** in this repository.
- The repository stores only identifiers and template metadata.
- A client's brief and generated plan are client data too: work on them in the git-ignored `out/projects/<slug>/`
  (`project.slug` in the plan) and keep them in the client's subfolder of "Nexora documents". The JSON plan contains the
  whole brief. `examples/briefs/` (and so `tests/golden/`) is for briefs written as examples, never a client's.
  `npm run check:policy` fails when the repository holds a `projects/` folder, a generated plan (other than
  `tests/golden/*.plan.json`) or a brief that is not an example with its golden plan, a named test fixture, the example
  in `README.md` or part of a test's code under `tests/`. It knows a brief by its field names, so it cannot tell a
  client's brief from an example in those places ([GUARD-RAILS](../quality/GUARD-RAILS.md#known-limitations)).
