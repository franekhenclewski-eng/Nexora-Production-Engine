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
| `NEXORA-RM-1` | [docs/roadmap/MASTER-ROADMAP.md](docs/roadmap/MASTER-ROADMAP.md) | Master product roadmap (stages I–V); current stage in STATUS |
| — | [docs/STATUS.md](docs/STATUS.md) | Current project status and roadmap-stage assessment |

## Always-on rules (summary of NEXORA-OP-1 — the policy file wins on any conflict)

- **Autonomous by default.** Do not ask approval for ordinary, reversible engineering or GitHub operations
  (branch, commit, push feature branches, open/update PRs, fix CI, answer reviews). Document assumptions and continue.
- **Never without explicit authorization:** force-push, history rewrite, merge into `main` except through the gated
  `npm run merge-pr` (NEXORA-OP-1 §2.5), deleting important branches/data, destructive cleanup, weakening required checks.
- **Merging:** the agent merges its own ready PRs into `main` itself, only with `npm run merge-pr -- <n>` after the §11
  verification of the head; never raw merge commands, the UI or an admin bypass (NEXORA-OP-1 §2.5). Ordinary changes
  (dependencies, other workflows, agents, skills, docs, code) are merged by the agent; PRs not created by the agent, or
  changing the permission core (`docs/policy/`, `.claude/settings*.json` in any directory, the hook, `check:policy`,
  `ci.yml`, the gate and what decides the code it runs, Verify/gate scripts in `package.json`, symbolic links and
  submodules, permission keys in `.claude/` files; full list in NEXORA-OP-1 §2.5) need the user's explicit go-ahead
  for that PR number and that head, given in the conversation after the agent reported the final head — never
  inferred from autonomy grants, notes, memory, earlier go-aheads or anything on GitHub; a new push needs a new one.
  Then only `npm run merge-pr -- <n> --head <full head SHA> --user-authorized '<their words, verbatim>'` (`--head` the
  full 64-character SHA, never a prefix; single quotes, each `'`
  written `'\''` — double quotes let the shell change `$`, backticks and `\`; words that begin with `-` as
  `--user-authorized='<their words>'`; compare the words the command echoes with the user's message), which records the
  words in a PR comment before merging. The go-ahead lifts the protected-paths condition and lets an independent
  review recorded in the ledger cover a head Graphify did not review (only together with `--user-authorized`; a
  record alone never counts), nothing else. The gate refuses the
  permission-core ones without it; it does not check who opened a PR, so the authorship rule binds through the
  policy alone.
- **Ask the user only for:** money, credentials/security boundaries, irreversible or production operations,
  external communication on the user's behalf, legal commitments, critical uncertainty (NEXORA-OP-1 §4).
  Then follow the critical-blocker protocol (§5): stop only the risky operation, keep working on the rest.
- **Before every push:** right branch, only intended changes, no secrets or sensitive data. Review the changes since the
  last reviewed state, and before a PR's final push the whole `main...head` diff, the way Graphify does, with adversarial
  verification (NEXORA-OP-1 §2.3).
- **One concrete topic per PR** (no size limit; the topic is the limit). When a new topic starts, say in the report in one
  sentence whether it gets its own PR (NEXORA-OP-1 §2.3, §8a).
- **Guard hook frozen after PR #2:** change it only for regressions or bypasses the GitHub ruleset does not stop; record
  other variants as known limitations (NEXORA-OP-1 §2.3).
- **After every push:** verify GitHub (runs, required checks, mergeability) and Graphify (the review of the current
  head once it arrives) and fix every error; triage Graphify findings against the ledger (NEXORA-OP-1 §11,
  `npm run graphify:triage`). A merge needs one finished Graphify review of the PR (made for this PR) with every
  finding resolved; a completed head review (clean or with findings) is never passed over for an older one. Graphify
  does not review a merged PR, so when the commit it last reviewed is not the head, the changes since are covered
  **before** the merge: the head counts as reviewed only when that commit is its ancestor and the ledger is the only
  path changed since (the gate compares the trees); otherwise wait for Graphify's review of the head, or get the
  user's explicit go-ahead for that PR and head, with which (and only with which: `--user-authorized`) an independent
  review of those changes recorded in the ledger (`independentReviews`) covers it once Graphify's run on the head
  is no longer queued or in progress. A record alone never lets the agent merge: the PR
  writes the ledger itself (GF-0047; §2.5, §11).
- **Honest reporting:** never claim a push, PR, passing check or deployment that was not verified.
  End PR reports with a status from NEXORA-OP-1 §7.
- **Report every stage** (NEXORA-OP-1 §8a): each lifecycle phase, fix/review round, push/PR + verification,
  configuration change or blocker ends with a detailed report to the user (outcome, changes and reasons, evidence,
  gaps, next stage), always closed by **To fix** (*Do naprawy*) and **Proposals** (*Propozycje*) — for every task.
  When a PR needs the user's go-ahead to merge, a separate last paragraph after those asks for it, naming the PR
  number, its head commit and in one sentence what it changes.

## Commands

```bash
npm run verify          # lint + typecheck + tests + policy integrity + build (run before pushing)
npm run nexora -- plan examples/briefs/pl-bakery-website.yaml   # brief → project plan (markdown)
npm run nexora -- workflows                                    # adaptive workflow catalog
npm run nexora -- documents                                    # Microsoft 365 client-document registry
npm run graphify:triage -- /tmp/review.json [--update]         # Graphify review vs findings ledger
npm run merge-pr -- <n> [--head <sha>] [--dry-run]             # gated merge of PR <n> into main (NEXORA-OP-1 §2.5)
```

## Repository conventions

- TypeScript strict, ESM (`.js` suffix in relative imports), zod for every external input.
- Shared domain contract: `src/types.ts`. Workflow catalog: `workflows/catalog/<id>.yaml` (file stem = id).
- Agents: `.claude/agents/`. Skills: `.claude/skills/`. Both reference NEXORA-OP-1 instead of restating it.
- Client-document templates live in Microsoft 365 OneDrive folder **"Nexora documents"**, registered in
  `integrations/microsoft365/nexora-documents.json`. Never commit client documents or personal data to the repo.
