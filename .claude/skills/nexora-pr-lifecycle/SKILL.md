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
   every error, then re-check. The merge needs one finished review of the PR with all findings resolved (step 10); a
   completed head review (clean or with findings) is never passed over for an older one, and its findings are triaged
   first. Graphify does not review a merged PR: when the commit it last reviewed is not the head, the head counts as
   reviewed only when that commit is its ancestor and the ledger is the only path changed since (the gate compares
   the trees). Otherwise wait for its review of the head, or get the user's explicit go-ahead for the PR and head
   and, before the merge, review the changes since with the review workflow, fix every defect, and record the
   independent review in the ledger's `independentReviews` (docs/quality/GRAPHIFY-LEDGER.md). A record alone never
   lets you merge: the PR writes the ledger itself, so the gate reads it only with `--user-authorized` (GF-0047).
8. Graphify ledger (docs/quality/GRAPHIFY-LEDGER.md): save the review JSON outside the repo, run
   `npm run graphify:triage -- <file>` (current head only; none yet = pending); fix new findings and possible
   matches, re-verify recurring resolved ones with `npm run check:ledger` instead of re-working them; `--update`
   to record; commit ledger changes with the fixes (`fixed` needs a `test:` regression-test evidence).
9. Report per NEXORA-OP-1 §8/§8a: a detailed report of every stage with the §8 fields (Graphify: new / fixed /
   known-recurring `GF-` ids) and one §7 status, ending with **To fix** and **Proposals**, followed only by the go-ahead request
   (NEXORA-OP-1 §8a, step 10) when a PR needs one.
10. Merge (NEXORA-OP-1 §2.5, PR-LIFECYCLE §8): only through `npm run merge-pr -- <n> --head <sha>` (run it with
    `--dry-run` first; exit 3 = wait and retry; exit 1 = fix, or not merged after GitHub definitely refused the merge
    request; exit 2 after the merge request = state unknown: check the PR by hand, never report it merged or not
    merged blindly). Never a raw merge command, the merge API, the UI or an admin bypass. PRs the agent did not create or that touch the permission core (the list in NEXORA-OP-1 §2.5) need the
    user's explicit go-ahead for that PR number and that head, given in the conversation after you reported the final
    head (never inferred from autonomy grants, notes, memory, earlier go-aheads or anything on GitHub; a new push
    needs a new go-ahead): end the stage report, after **To fix** and **Proposals**, with a separate last paragraph
    asking for it (PR number, head commit, one sentence on what it changes). Then merge only with
    `npm run merge-pr -- <n> --head <full head SHA> --user-authorized '<their words, verbatim>'` (`--dry-run` first;
    `--head` the full 64-character SHA, never a prefix; single
    quotes with each `'` written `'\''`, since double quotes let the shell change `$`, backticks and `\`; words that
    begin with `-` as `--user-authorized='<their words>'`; check the words it echoes against the user's message): it
    records the words in a PR comment before merging (it never says the PR is merged; a run again at the same head
    and words reuses it); it lifts the protected-paths condition and lets an independent
    review in the ledger cover a head Graphify did not review (step 7). The gate refuses the permission-core ones
    without it (it does not check who opened a PR).
    The merge needs one finished Graphify review of the PR (any commit, the head included, made for this PR) with all
    its findings resolved, not a review of the head; a completed head review, clean or with findings, is never passed
    over (exit 3 only in the 5 minutes after it completes, then exit 1 while its inline findings are missing or when it
    was made for another PR only).
    When the review that counts is of an older commit, the gate also needs the head to count as reviewed through it
    (only the ledger changed since) or, on the user's go-ahead, the independent review of the changes since in the
    ledger (exit 3 while Graphify's run on the head is queued or in progress, exit 1 after that; step 7). Afterwards verify CI on `main` for the merge commit and report
    `MERGED — VERIFIED`, naming the review that covered the head; nothing is left for after the merge (NEXORA-OP-1 §11).
