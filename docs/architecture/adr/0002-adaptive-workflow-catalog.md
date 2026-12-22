# ADR-0002: Adaptive workflow catalog

- Status: Accepted (2026-12-20)

## Context
NEXORA-PR-1 requires reusable workflows that are *foundations, not rigid templates*: some steps are reused, some
configured per project, some redesigned, and bespoke features need workflows that do not exist yet.

## Decision
- One YAML file per workflow in `workflows/catalog/` (file stem = id), validated by a zod schema.
- `appliesWhen` uses a small AND-only condition DSL over the project profile (types, capabilities — `anyCapability`,
  `allCapabilities` and `noneOfCapabilities` — existing site, custom features, locales, budget, content readiness,
  `dynamic` = needs a server runtime). `dynamic` evaluates the
  same `isDynamicProfile` predicate as stack selection and the hosting gap, so rules about shops/apps also hold for
  a modernized shop (type `modernization`) or a content site with accounts or payments.
- `noneOfCapabilities` lets one capability select different workflows: a shop (`e-commerce`) gets
  `commerce-integration` (catalog, cart, shipping), while payments without a shop (donations, deposits, plan checkout)
  get `payments-integration` (`anyCapability: [payments]`, `noneOfCapabilities: [e-commerce]`: hosted checkout,
  webhooks, receipts, refunds).
- Each workflow declares `adaptation.configure` and `adaptation.redesign` rules; the planner assigns
  `reuse | configure | custom` and records the matched notes.
- Free-text features with no canonical capability are either **standard pages** (pricing, about us, FAQ, team,
  careers, legal pages, contact details, ... — listed in a configure note of `core-development`, which builds them)
  or **custom features**, which produce generated `custom-feature-*` workflows. They depend on
  `core-development` and on the shop or payments workflow (`commerce-integration`, `payments-integration`) the plan
  has, because a feature may extend it and its e2e test then needs it (changed 2026-12-22, NX-AUD-094). They are placed
  right after the last of these, before the same-phase integrations not yet placed.
- `validateCatalog` enforces unique ids, known dependencies, no cycles and no dependency on a later phase.

## Consequences
+ Non-code editing of workflows; adaptation decisions are explicit in every plan.
+ Catalog mistakes fail CI, not production projects.
− The DSL is deliberately small; complex logic belongs in TypeScript rules, not YAML.
