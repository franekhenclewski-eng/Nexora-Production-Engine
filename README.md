# NEXORA Production Engine

Autonomous website-production engine. Give it a **concise project brief**; it identifies missing
requirements, documents assumptions, selects a stack, surfaces external dependencies (accounts, access, paid
services, content) early, and builds an **adaptive workflow plan** — each reusable workflow is reused,
configured or redesigned for the project — for Claude Code agents and Skills to execute. That execution layer
(`.claude/` agents and Skills, the workflow catalog) is defined but run manually today: a Claude Code session starts
the agents and Skills; automated orchestration is Stage III of the roadmap.

```bash
npm ci
npm run nexora -- plan examples/briefs/pl-bakery-website.yaml        # markdown plan
npm run nexora -- plan examples/briefs/eshop-handmade.yaml --format json
npm run nexora -- plan examples/briefs/en-blog-cms.json --today 2026-12-01   # JSON brief, fixed planning date
npm run nexora -- validate examples/briefs/saas-landing-minimal.yaml
npm run nexora -- workflows
npm run nexora -- documents
npm run verify                                                       # full quality gate
```

Repository tooling (not part of the planning engine):

| Command | Purpose |
| --- | --- |
| `npm run verify` | Lint, typecheck, tests, `check:policy`, `check:ledger` and build: the gate before every push |
| `npm run check:policy` | Policy integrity: required references, guard-rail deny rules and hook, gated-merge wiring, CI shape, links, secrets |
| `npm run check:ledger` | Re-runs only the tests the Graphify ledger cites as evidence and checks its cited documents and commits |
| `npm run graphify:triage -- <review.json> [--update]` | Triages a Graphify review against the findings ledger (`NEXORA-OP-1` §11) |
| `npm run merge-pr -- <n> [--head <sha>] [--dry-run]` | Gated merge of PR `<n>` into `main` (`NEXORA-OP-1` §2.5) |

Minimal brief (five required fields):

```yaml
project:
  name: Piekarnia Złoty Kłos
  purpose: Strona wizytówka lokalnej piekarni rzemieślniczej
goals:
  primaryOutcome: Więcej zamówień tortów i odwiedzin w sklepie
audience:
  primary: Mieszkańcy okolicy i klienci zamawiający torty okolicznościowe
features:
  - formularz kontaktowy
  - galeria wypieków
  - mapa dojazdu
```

## Documentation

| Document | Purpose |
| --- | --- |
| [CLAUDE.md](CLAUDE.md) | Always-on rules for Claude Code sessions |
| [Operating policy `NEXORA-OP-1`](docs/policy/OPERATING-POLICY.md) | Authoritative autonomy, Git, GitHub, PR, CI/CD policy |
| [Principle `NEXORA-PR-1`](docs/principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md) | Minimal intake and adaptive workflows |
| [Architecture](docs/architecture/OVERVIEW.md) | Modules, data flow, ADRs |
| [PR lifecycle](docs/workflows/PR-LIFECYCLE.md) | PR and CI procedure |
| [Development standards](docs/standards/DEVELOPMENT-STANDARDS.md) | Engineering and website quality bars |
| [Microsoft 365](docs/integrations/MICROSOFT-365.md) | "Nexora documents" folder for client document templates |
| [Guard rails](docs/quality/GUARD-RAILS.md) | How the deny rules, the guard hook and the GitHub ruleset enforce `NEXORA-OP-1` §3: threat model and known limitations |
| [Graphify ledger](docs/quality/GRAPHIFY-LEDGER.md) | Graphify findings ledger ([`graphify-ledger.json`](docs/quality/graphify-ledger.json)): format, triage and evidence (`NEXORA-OP-1` §11.4) |
| [Roadmap `NEXORA-RM-1`](docs/roadmap/MASTER-ROADMAP.md) | Master product roadmap: Stage 0 (closed) and stages I–V; current stage and Part in [`docs/STATUS.md`](docs/STATUS.md) |
| [Status](docs/STATUS.md) | Current state, roadmap stage and next steps |
