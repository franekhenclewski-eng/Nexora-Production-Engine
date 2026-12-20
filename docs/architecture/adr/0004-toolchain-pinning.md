# ADR-0004: Toolchain pinning

- Status: Accepted (2026-12-20)

## Context
At adoption time npm `latest` for TypeScript is 7.x (native compiler), while typescript-eslint 8.76 supports
TypeScript `>=4.8.4 <6.1.0`.

## Decision
Pin exact versions: TypeScript 6.0.3, typescript-eslint 8.76.0, ESLint 10.17.0, vitest 5.1.2, zod 4.6.7,
yaml 2.9.1, Node ≥ 22.13 (ESLint 10 needs `^20.19 || ^22.13 || >=24`; CI uses `.nvmrc`).

## Consequences
+ Lint and type-aware tooling work together; reproducible installs via `package-lock.json`.
− Revisit when typescript-eslint supports TypeScript 7 (upgrade in a dedicated PR).
