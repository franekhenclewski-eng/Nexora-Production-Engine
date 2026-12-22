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
   `review_status` for the **current** head SHA once it arrives (older head = stale for the changes after it). Fix
   every error, then re-check. The merge needs a settled review made for this PR with all findings resolved (step
   10); a completed head review (clean or with findings) is never passed over for an older one, and its findings are
   triaged first. Graphify does not review a merged PR: when the commit it last reviewed is not the head, the head
   counts as reviewed only when that commit is its ancestor and the ledger is the only path changed since (the gate
   compares the trees; GF-0047). Otherwise wait for its review of the head; nothing else stands in for it.
8. Graphify ledger (docs/quality/GRAPHIFY-LEDGER.md): save the review JSON outside the repo, run
   `npm run graphify:triage -- <file>` (current head only; none yet = pending); fix new findings and possible
   matches, re-verify recurring resolved ones with `npm run check:ledger` instead of re-working them; `--update`
   to record (the merge gate refuses while a commit Graphify posted a finding on, new or known, is not in the finding's
   `heads`); classify the pending recurrences it lists and run `npm run check:ledger -- --since origin/main`; commit ledger changes with the fixes (`fixed` needs a `test:` regression-test evidence).
9. Report per NEXORA-OP-1 §8/§8a: a detailed report of every stage with the §8 fields (Graphify: new / fixed /
   known-recurring `GF-` ids) and one §7 status in its body, ending with **To fix** and **Proposals**; nothing
   follows them.
10. Merge (NEXORA-OP-1 §2.5, PR-LIFECYCLE §8): every ready PR you opened, permission-core PRs included (the policy,
    the hook, the gate, CI, `.claude` settings, `package.json` scripts), with no go-ahead from the user — only through
    `npm run merge-pr -- <n> --head <sha>`, run from a checkout of `main`'s commit (a detached worktree at
    `origin/main`, PR-LIFECYCLE §8), never from the PR branch: gate integrity compares only the three gate files, so
    a PR's own `ci.yml` and `check:policy` produce its Verify check, and run from the PR branch its own wrapper and
    `merge-pr` script would decide which gate runs (run it with `--dry-run` first;
    exit 3 = wait and retry; exit 1 = fix, or not merged after GitHub definitely refused the merge request; exit 2
    after the merge request = state unknown: check the PR by hand, never report it merged or not merged blindly).
    Never a raw merge command, the merge API, the UI or an admin bypass. The gate merges only a PR opened by the account it runs as; leave a PR opened by anyone
    else to the user.
    The merge needs a settled Graphify review made for this PR (of the head, or of an older commit that is an
    ancestor of the head with only the ledger changed since) with all its findings resolved; a completed head
    review, clean or with findings, is never passed over (exit 3 in the 5 minutes after it completes and while a re-run of it is queued, running or only
    started; then exit 1 when it was made for another PR only, or while its inline findings are missing [unless it
    reports only findings carried from earlier reviews, each posted by Graphify on an earlier commit or in an earlier review of the head, every verdict
    of the PR posted or only carrying, numbered 1 to N without a gap, the verdicts chaining, all resolved; exit 3
    while a run of the PR is queued, running or only started, or an earlier verdict that Graphify numbered before
    the head's still settles]). When more than the ledger changed since the reviewed commit: exit 3
    while Graphify's run on the head is queued or in progress, exit 1 after that (step 7). Afterwards verify CI on
    `main` for the merge commit and report `MERGED — VERIFIED`, naming the review that covered the head; nothing is
    left for after the merge (NEXORA-OP-1 §11). Then clean up the unused branches (NEXORA-OP-1 §2.5).
