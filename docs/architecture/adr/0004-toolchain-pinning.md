# ADR-0004: Toolchain pinning

- Status: Accepted (2026-12-20); Node versions decided on 2026-12-23 (finding 007)

## Context
At adoption time npm `latest` for TypeScript is 7.x (native compiler), while typescript-eslint 8.76 supports
TypeScript `>=4.8.4 <6.1.0`.

Node 22 gets no security fixes after 2027-04-30; Node 24 is supported until 2028-04-30 and Node 26 until 2029-04-30.

## Decision
Pin exact versions: TypeScript 6.0.3, typescript-eslint 8.76.0, ESLint 10.17.0, vitest 5.1.2, zod 4.6.7,
yaml 2.9.1.

Node:

- **24** is the version of `.nvmrc`, so of development and of CI's required Verify check.
- **22 and 26** are supported too. CI's `Node compatibility` job runs the tests, the build, a CLI smoke test and
  the golden plans in a Turkish locale on both. It is not a required check, but `npm run merge-pr` refuses a head on
  which it failed.
- `engines` in `package.json` is `^22.23.4 || ^24.11.0 || ^26.0.0`: only what CI tests. A later version is added to
  `engines` and to the CI job together. 22.23.4 is also the lowest Node 22 of Astro 7.4.2 and later, and 24.11.0 the
  first Node 24 with long-term support. 23 and 25 are out of support.
- `@types/node` stays on 22, the lowest supported version, so code that needs a newer Node fails the typecheck.

## Consequences
+ Lint and type-aware tooling work together; reproducible installs via `package-lock.json`.
− Revisit when typescript-eslint supports TypeScript 7 (upgrade in a dedicated PR).
− By 2027-04-30: remove Node 22 from `engines` and the CI job, raise `@types/node` to 24, and decide whether `.nvmrc`
  moves to 26.
− CI takes the newest release of Node 22 and 26 (`check-latest`), and of Node 24 the one that the runner image holds, or
  else the newest, so a new Node or npm can fail it without a change here.
