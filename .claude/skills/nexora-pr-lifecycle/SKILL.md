---
name: nexora-pr-lifecycle
description: Publish and drive a NEXORA pull request to a justified final status — preparation checklist, creation via gh api, CI and Graphify validation, failure fixing loop, review handling, status report. Use when work on a branch is ready to publish or a PR needs follow-up.
---

# NEXORA PR lifecycle

Permissions: `NEXORA-OP-1` (docs/policy/OPERATING-POLICY.md). Procedure: docs/workflows/PR-LIFECYCLE.md.

1. `npm run verify` — must pass.
2. Preparation checklist (PR-LIFECYCLE §3): diff review, no secrets (`git diff origin/main... | grep -iE "key|secret|token|password"`), docs + STATUS updated.
3. Push the feature branch: `git push -u origin <branch>` (retry network errors with backoff; never force).
4. Create/update the PR with `gh api repos/{owner}/{repo}/pulls` using `.github/pull_request_template.md`.
5. Subscribe to PR activity when the environment supports it; otherwise poll check-runs at sensible intervals.
6. On failures: root cause → fix → regression test → push → re-check (PR-LIFECYCLE §5).
7. Graphify: if available, check `review_status` / `graphify_pr_changes` / `graphify_impact` for the PR.
8. Report with NEXORA-OP-1 §8 fields and one §7 status. Do not merge.
