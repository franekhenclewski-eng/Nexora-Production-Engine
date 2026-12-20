---
name: nexora-pr-lifecycle
description: Publish and drive a NEXORA pull request to a justified final status — preparation checklist, creation via gh api, CI and Graphify validation, failure fixing loop, review handling, status report, gated merge (npm run merge-pr). Use when work on a branch is ready to publish or a PR needs follow-up.
---

# NEXORA PR lifecycle

Permissions: `NEXORA-OP-1` (docs/policy/OPERATING-POLICY.md). Procedure: docs/workflows/PR-LIFECYCLE.md.

1. `npm run verify` — must pass.
2. Preparation checklist (PR-LIFECYCLE §3): diff review, no secrets (`git diff origin/main... | grep -iE "key|secret|token|password"`), docs + STATUS updated.
3. Push the feature branch: `git push -u origin <branch>` (retry network errors with backoff; never force).
4. Create/update the PR with `gh api repos/{owner}/{repo}/pulls` using `.github/pull_request_template.md`.
5. Subscribe to PR activity when the environment supports it; otherwise poll check-runs at sensible intervals.
6. On failures: root cause → fix → regression test → push → re-check (PR-LIFECYCLE §5).
7. Compatibility (NEXORA-OP-1 §11), after every push: GitHub — workflow runs, required checks, mergeability; Graphify —
   `review_status` for the **current** head SHA (older head = stale). Fix every error, then re-check.
8. Graphify ledger (docs/quality/GRAPHIFY-LEDGER.md): save the review JSON outside the repo, run
   `npm run graphify:triage -- <file>` (current head only; none yet = pending); fix new findings and possible
   matches, re-verify recurring resolved ones with `npm run check:ledger` instead of re-working them; `--update`
   to record; commit ledger changes with the fixes (`fixed` needs a `test:` regression-test evidence).
9. Report with NEXORA-OP-1 §8 fields (Graphify: new / fixed / known-recurring `GF-` ids) and one §7 status.
10. Merge (NEXORA-OP-1 §2.5, PR-LIFECYCLE §8): only through `npm run merge-pr -- <n> --head <sha>` (run it with
    `--dry-run` first; exit 3 = wait and retry, exit 1 = fix). Never a raw merge command, the merge API, the UI or an
    admin bypass. PRs the agent did not create or that touch §2.5/§3/the guard rails need the user's go-ahead.
    Afterwards verify CI on `main` for the merge commit and report `MERGED — VERIFIED`.
