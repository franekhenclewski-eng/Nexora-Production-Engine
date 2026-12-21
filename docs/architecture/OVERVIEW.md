# NEXORA Architecture Overview

## 1. System shape

NEXORA has two layers:

1. **Deterministic planning engine** (this repository, TypeScript) — turns a minimal brief into a reproducible
   `ProjectPlan`. Rule-based, pure, fully tested ([ADR-0001](adr/0001-deterministic-planning-engine.md)).
2. **Autonomous execution layer** — Claude Code agents and Skills (`.claude/`) that read the plan and execute
   the selected workflows under the operating policy [`NEXORA-OP-1`](../policy/OPERATING-POLICY.md).

```text
brief.yaml ──► validate (zod) ──► normalize features ──► classify ──► resolve locales ──► profile
                                                                                        │
          ┌──────────────── analyzeGaps ◄──────────────────────────────────────────────┤
          │                 selectStack ◄──────────────────────────────────────────────┤
          │                 detectDependencies ◄───────────────────────────────────────┤
          │                 planWorkflows (catalog YAML, adaptation modes) ◄────────────┘
          │                 documentsForWorkflows (Microsoft 365 registry)
          ▼
     ProjectPlan ──► renderPlanMarkdown / JSON ──► agents & Skills execute workflows
```

## 2. Modules

| Module | Responsibility |
| --- | --- |
| `src/types.ts` | Shared domain contract (cross-module types; see also Shared predicates below) |
| `src/brief/` | Brief schema (`schema.ts`) and file loading (`load.ts`) |
| `src/analysis/` | Feature normalization (EN/PL), classification, locale inference, profile, gap analysis |
| `src/stack/` | Rule-based stack recommendation with rationale and alternatives |
| `src/dependencies/` | Early detection of accounts, access, credentials, decisions and content needed |
| `src/workflows/` | Catalog schema + loader/validator, condition matcher, adaptive planner |
| `src/integrations/` | Microsoft 365 client-document registry |
| `src/plan/` | Orchestration into a `ProjectPlan` and readiness verdict |
| `src/report/` | Markdown rendering |
| `src/cli.ts` | `nexora plan | validate | workflows | documents` |
| `src/index.ts` | Re-exports the planning-engine API (types, `validateBrief`, `loadBriefFile`/`parseBrief`, `buildPlan`, `renderPlanMarkdown`, `loadCatalog`/`validateCatalog`, `planWorkflows`, the documents registry); the CLI calls the same functions directly; no package entry point yet |
| `src/quality/` | Graphify findings ledger (NEXORA-OP-1 §11): schema, key/exact-title matching, triage, evidence check (`npm run graphify:triage`, `npm run check:ledger`) — repository tooling, not part of the planning engine |
| `src/github/` | Gated merge into `main` (NEXORA-OP-1 §2.5): pure readiness conditions (`merge-readiness.ts`) and the `npm run merge-pr` CLI that calls GitHub through `gh api` — repository tooling, not part of the planning engine |
| `workflows/catalog/` | Reusable workflow definitions (one YAML per workflow) |
| `integrations/microsoft365/` | Registry of the "Nexora documents" OneDrive folder |
| `scripts/check-policy.mjs` | Policy integrity, link and secret checks (CI) |
| `scripts/merge-pr.mjs` | Wrapper of `npm run merge-pr`: runs `main`'s gate (`src/github/merge-pr-cli.ts`) from a fresh checkout of `main` (NEXORA-OP-1 §2.5) |
| `scripts/hooks/guard-git.mjs` | PreToolUse guard for NEXORA-OP-1 §3 — threat model, layers and limitations: [GUARD-RAILS](../quality/GUARD-RAILS.md) |

### Feature contract (`NormalizedFeature`)

Every free-text feature from the brief is normalized (EN + PL keywords, deduplicated case/whitespace-insensitively)
into exactly one of three classes:

| Class | Fields | Delivered by |
| --- | --- | --- |
| Capability-backed | `capabilities` non-empty | Catalog workflows selected by those capabilities |
| Standard page | `standardPage: true`, `custom: false` | `core-development` (listed in its "Standard pages" configure note) |
| Custom | `custom: true` | A generated `custom-feature-*` workflow plus a `custom-features` gap |

Capabilities take precedence over standard pages; features naming bespoke functionality (calculator, configurator,
AI, dashboard, ...) stay custom.

### Shared predicates

- `isDynamicProfile` (`src/analysis/profile.ts`) — the project needs a server/serverless runtime (e-commerce or
  web-application type, or the e-commerce, user-accounts or payments capability). Used by stack selection, the
  hosting gap and the `dynamic` workflow condition, so they never disagree.
- `PERSONAL_DATA_CAPABILITIES` (`src/analysis/gaps.ts`) — drives the legal-documents dependency, the DPA client
  document (in the client-documents table and in every planned workflow) and the privacy gap (the gap additionally
  scopes the GDPR/UK GDPR regime to EU/UK, worldwide and unspecified audiences).
- `mustUseCapabilities` (`src/analysis/gaps.ts`) — capabilities required by `constraints.mustUse` alone (a payment
  provider → payments, a booking engine → booking, a CMS or site builder → cms); `buildPlan` adds them to the profile
  so a required provider or platform is never dropped. `mustUsePlatforms` / `migrationSourcePlatforms`
  (`src/stack/select.ts`) — required platforms set the stack's CMS, commerce platform or framework, and the platform
  a migration leaves is not recommended again; both are recorded in `StackRecommendation.constraintNotes` and listed
  as `stack:` assumptions.
- `bookingContext` (`src/analysis/gaps.ts`) — rooms, tables or appointments, so the booking gap and dependency name
  the same class of provider (hotel booking engines, table reservation systems or schedulers).

## 3. Key design decisions

| ADR | Decision |
| --- | --- |
| [0001](adr/0001-deterministic-planning-engine.md) | Deterministic, rule-based TypeScript planning engine; LLM agents execute, not plan-generate |
| [0002](adr/0002-adaptive-workflow-catalog.md) | YAML workflow catalog with condition DSL and reuse/configure/custom adaptation modes |
| [0003](adr/0003-client-documents-in-microsoft-365.md) | Client document templates live in Microsoft 365; repository holds only a registry |
| [0004](adr/0004-toolchain-pinning.md) | Toolchain pinned to TypeScript 6.0.x for typescript-eslint compatibility |

## 4. Readiness model

| Readiness | Condition | Next step |
| --- | --- | --- |
| `ready-to-start` | No gaps | Execute workflows |
| `ready-with-assumptions` | Only non-blocking gaps, each with a documented assumption | Execute workflows; assumptions visible in plan |
| `blocked` | ≥ 1 blocking gap (money, legal, credentials, product direction) | Ask only the blocking questions (CLI exit code 2) |

## 5. Extension points

- New capability → add to `CAPABILITIES`, keyword dictionary, stack/dependency rules, workflow conditions, tests.
- New workflow → `workflows/catalog/<id>.yaml`; validated by `validateCatalog` (ids, dependencies, cycles, phase order).
- New client document → registry entry + reference from a workflow's `clientDocuments`.
