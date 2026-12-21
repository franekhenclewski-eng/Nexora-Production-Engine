# NEXORA Production Engine

Autonomous website-production engine. Give it a **concise project brief**; it identifies missing
requirements, documents assumptions, selects a stack, surfaces external dependencies (accounts, access, paid
services, content) early, and builds an **adaptive workflow plan** — each reusable workflow is reused,
configured or redesigned for the project — which Claude Code agents then execute.

```bash
npm ci
npm run nexora -- plan examples/briefs/pl-bakery-website.yaml        # markdown plan
npm run nexora -- plan examples/briefs/eshop-handmade.yaml --format json
npm run nexora -- validate examples/briefs/saas-landing-minimal.yaml
npm run nexora -- workflows
npm run nexora -- documents
npm run verify                                                       # full quality gate
```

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
| [Roadmap `NEXORA-RM-1`](docs/roadmap/MASTER-ROADMAP.md) | Master product roadmap: Stage 0 (closed) and stages I–V; current Part: [Stage I Part I](docs/roadmap/stage-1/PART-I.md) |
| [Status](docs/STATUS.md) | Current state, roadmap stage and next steps |
