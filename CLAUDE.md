# CLAUDE.md — NEXORA Production Engine

NEXORA is an autonomous website-production engine: a concise project brief in → analysed requirements,
documented assumptions, stack, external dependencies and an adaptive workflow plan out — then the
development lifecycle proceeds autonomously.

## Governing documents (read before non-trivial work)

| ID | Document | Scope |
| --- | --- | --- |
| `NEXORA-OP-1` | [docs/policy/OPERATING-POLICY.md](docs/policy/OPERATING-POLICY.md) | **Authoritative** autonomy, Git, GitHub, PR and CI/CD policy |
| `NEXORA-PR-1` | [docs/principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md](docs/principles/MINIMAL-INTAKE-AND-ADAPTIVE-WORKFLOWS.md) | Minimal intake and adaptive workflows |
| — | [docs/workflows/PR-LIFECYCLE.md](docs/workflows/PR-LIFECYCLE.md) | PR and CI procedure |
| — | [docs/standards/DEVELOPMENT-STANDARDS.md](docs/standards/DEVELOPMENT-STANDARDS.md) | Engineering standards |
| — | [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) | Architecture and ADRs |
| — | [docs/integrations/MICROSOFT-365.md](docs/integrations/MICROSOFT-365.md) | "Nexora documents" folder (client document templates) |
| — | [docs/quality/GRAPHIFY-LEDGER.md](docs/quality/GRAPHIFY-LEDGER.md) | Graphify findings history (ledger) and triage |
| `NEXORA-RM-1` | [docs/roadmap/MASTER-ROADMAP.md](docs/roadmap/MASTER-ROADMAP.md) | Master product roadmap (Stage 0, closed, and stages I–V with their Parts; a started Part's detailed document in `docs/roadmap/stage-<n>/`); current stage and Part in STATUS |
| — | [docs/STATUS.md](docs/STATUS.md) | Current project status and roadmap-stage assessment |

## Always-on rules (summary of NEXORA-OP-1 — the policy file wins on any conflict)

- **Autonomous by default.** Do not ask approval for ordinary, reversible engineering or GitHub operations
  (branch, commit, push feature branches, open/update PRs, fix CI, answer reviews). Document assumptions and continue.
- **Every industry, every format; improvements unasked.** The system has to suit clients of any industry and any website
  format (NEXORA-PR-1 §1). At every stage assess by yourself what is missing for that, and add, extend and update it
  without asking; what belongs to a later Part goes into the roadmap (NEXORA-OP-1 §2.1).
- **Never without explicit authorization:** force-push, history rewrite, merge into `main` except through the gated
  `npm run merge-pr` (NEXORA-OP-1 §2.5), deleting important branches/data, destructive cleanup, weakening required checks.
- **Merging:** the agent merges every ready PR it opened into `main` itself, only with `npm run merge-pr -- <n>` after
  the §11 verification of the head; never raw merge commands, the UI or an admin bypass (they stay denied; NEXORA-OP-1
  §2.5). That includes PRs that change the permission core (the policy, the hook, the gate, CI, `.claude` settings,
  `package.json` scripts): no go-ahead from the user is needed or asked for (user decision, 2026-12-20: full merge
  autonomy; PR #2 is the last PR opened by the agent that the user merges by hand). The gate merges only a PR opened
  by the account it runs as; a PR opened by anyone else is left to the user. Run `npm run merge-pr` from a checkout
  of `main`'s commit, never from the PR branch: gate integrity compares only the three gate files with `main`'s, so a
  PR's own `ci.yml` and `check:policy` produce its Verify check, and run from the PR branch its own wrapper and
  `merge-pr` script would decide which gate runs (NEXORA-OP-1 §2.5).
- **After every merge, clean up the unused branches:** check that GitHub deleted the PR's branch, and remove local
  branches and worktrees that are fully in `origin/main`, only with `git branch -d` and `git worktree remove` (no
  `--force`), after checking the worktree for ignored files such as `out/projects/`, which git deletes without a
  warning; never `main`, an open PR's branch, unmerged work or someone else's branch (NEXORA-OP-1 §2.5).
- **Ask the user only for:** money, credentials/security boundaries, irreversible or production operations,
  external communication on the user's behalf, legal commitments, critical uncertainty (NEXORA-OP-1 §4).
  Then follow the critical-blocker protocol (§5): stop only the risky operation, keep working on the rest.
- **Before every push:** right branch, only intended changes, no secrets or sensitive data. Review the changes since the
  last reviewed state, and before a PR's final push the whole `main...head` diff, the way Graphify does, with adversarial
  verification (NEXORA-OP-1 §2.3).
- **One topic per PR, or a bundle of independent topics** (no size limit). Dependent or risky changes (guard hook, gate
  files, a phase of a phased change) keep their own PR. When a new topic starts, say in the report in one sentence
  whether it gets its own PR or which bundle it joins (NEXORA-OP-1 §2.3, §8a).
- **Guard hook frozen after PR #2:** change it only for regressions or bypasses the GitHub ruleset does not stop; record
  other variants as known limitations (NEXORA-OP-1 §2.3).
- **After every push:** verify GitHub (runs, required checks, mergeability) and Graphify (the review of the current
  head once it arrives) and fix every error; triage Graphify findings against the ledger (NEXORA-OP-1 §11,
  `npm run graphify:triage`). A merge needs a settled Graphify review made for this PR with every finding resolved
  and every commit Graphify posted it on recorded in the ledger (`--update`);
  a completed head review (clean or with findings) is never passed over for an older one. Graphify does not review a
  merged PR, so when the commit it last reviewed is not the head, the head counts as reviewed only when that commit
  is its ancestor and the ledger is the only path changed since (the gate compares the trees; GF-0047); otherwise
  wait for Graphify's review of the head (§2.5, §11).
- **Honest reporting:** never claim a push, PR, passing check or deployment that was not verified.
  Give every PR report one status from NEXORA-OP-1 §7, in its body, before the closing sections.
- **Report every stage** (NEXORA-OP-1 §8a): each lifecycle phase, fix/review round, push/PR + verification,
  configuration change or blocker ends with a detailed report to the user (outcome, changes and reasons, evidence,
  gaps, improvements found for more industries and formats or none, next stage), always closed by **To fix**
  (*Do naprawy*) and **Proposals** (*Propozycje*) — for every task; nothing follows them.

## Commands

```bash
npm run verify          # lint + typecheck + tests + policy integrity + build (run before pushing)
npm run nexora -- plan examples/briefs/pl-bakery-website.yaml   # brief → project plan (markdown)
npm run nexora -- generate <plan.json> [--dry-run]             # verified plan → project in ~/nexora-projects/<slug>/
npm run check:projects -- [--framework <id>]                   # a project of every example brief, for real (minutes, network, browser)
npm run nexora -- workflows                                    # adaptive workflow catalog
npm run nexora -- documents                                    # Microsoft 365 client-document registry
npm run graphify:triage -- /tmp/review.json [--update]         # Graphify review vs findings ledger
npm run machine                                                # how busy this machine is, and the tasks that run or wait
npm run task -- [--priority high|normal|low] <script> [args]   # a heavy script, started when it fits; use it when several run at once
npm run merge-pr -- <n> [--head <sha>] [--dry-run]             # gated merge of PR <n> into main (NEXORA-OP-1 §2.5)
```

## Repository conventions

- TypeScript strict, ESM (`.js` suffix in relative imports), zod for every external input.
- Shared domain contract: `src/types.ts`. Workflow catalog: `workflows/catalog/<id>.yaml` (file stem = id).
- Agents: `.claude/agents/`. Skills: `.claude/skills/`. Both reference NEXORA-OP-1 instead of restating it.
- Client-document templates live in Microsoft 365 OneDrive folder **"Nexora documents"**, registered in
  `integrations/microsoft365/nexora-documents.json`. Never commit client documents or personal data to the repo.
