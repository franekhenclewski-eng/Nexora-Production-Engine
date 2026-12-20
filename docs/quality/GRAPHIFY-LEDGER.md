# Graphify findings ledger

Procedure for [`NEXORA-OP-1`](../policy/OPERATING-POLICY.md) §11.4. The rules are in the policy; this file
describes the format and *how* to use the ledger.

**Ledger:** [`graphify-ledger.json`](graphify-ledger.json) — the history of every Graphify review finding seen
on this repository's pull requests. **Code:** `src/quality/graphify-ledger.ts` (schema, matching, triage) and
`src/quality/graphify-triage-cli.ts`. **Tests:** `tests/graphify-ledger.test.ts`, which also validates the
ledger itself on every `npm run verify` / CI run.

## Why

Graphify reviews each new head SHA from scratch. A finding that was already fixed, or refuted with evidence, can
be reported again on later heads. Without a history each recurrence would be re-investigated as if it were new.
The ledger records what was decided and on what evidence, so a recurrence costs one evidence re-check instead of
a new investigation — while every genuinely new finding is still surfaced.

## Entry format

| Field | Meaning |
| --- | --- |
| `id` | `GF-0001`, `GF-0002`, … — contiguous, never reused or deleted (an entry is resolved, not removed) |
| `title`, `aliases` | Graphify's wording; rewordings of a key-matched finding are kept as aliases |
| `graphifyKeys` | Graphify's own stable finding keys (`<!-- graphify-finding:v1 key=… -->` in its inline PR comments); a key belongs to one entry |
| `sources` | URLs of the PR comments where Graphify reported it |
| `file`, `symbol`, `category`, `severity` | As Graphify reported them (`unknown` when an inline comment does not say) |
| `blocking` | Seen in a review Graphify gated as blocking: only the user may dismiss it |
| `status` | `open` · `fixed` · `false-positive` · `user-accepted` |
| `heads` | Every head SHA whose review reported the finding (its length is the number of recurrences) |
| `firstSeenAt`, `lastSeenAt` | Real calendar dates `YYYY-MM-DD` (from the review or its comments) |
| `resolution` | Required unless `open`: what was done, or why the finding is wrong |
| `evidence` | Required unless `open` — see below |
| `notes` | Optional, e.g. "Possible duplicate of GF-nnnn" |

Evidence kinds: `test:tests/<file> › <test name>` · `doc:<path> › <text>` · `commit:<sha>` ·
`pr-comment:https://github.com/…` · `ci-run:<id>` · `user-decision:<where/when>`.

- `fixed` needs at least one `test:` — a regression test. `<test name>` is a part of the test's **expanded** full
  name (for `it.each`, the name with the row filled in, e.g. `"App store links" is not misread` — never the
  `%j` template).
- `false-positive` needs a technical justification (≥ 40 characters) and `test:`, `doc:`, `pr-comment:` or
  `user-decision:` evidence.
- `user-accepted`, and `false-positive` on a `blocking` entry, need `user-decision:` — only the user accepts a
  risk (NEXORA-OP-1 §4).
- `npm run check:ledger` (part of `npm run verify` and CI) runs every cited test file and fails unless each
  `test:` evidence matches a test that **passed**, each `doc:` file contains its text, and each `commit:` exists
  (CI fetches full history; a shallow clone skips the commit check with a note).

## Procedure after every push

1. Wait for the Graphify review of the current head (a finished head review that reports findings is triaged before
   the merge; a merge may go ahead without the head's own review only when the ledger is the only path changed since
   Graphify's last review of the PR, or on the user's explicit go-ahead for the PR and head with an independent
   review of the changes since recorded below — Graphify does not review a merged PR, so nothing can be triaged
   after the merge). Get the findings as JSON in scratch space (not the repository). Preferred — complete and keyed — the PR's inline review comments:
   `gh api "repos/{owner}/{repo}/pulls/{n}/comments?per_page=100" > /tmp/review.json`.
   Alternative: the Graphify MCP tool `review_status` called **with** `repository` and `pr_number` (without
   `pr_number` it returns a listing the tool rejects), saved as JSON — top findings only, no keys.
2. Triage: `npm run graphify:triage -- /tmp/review.json`. It triages the review of the **current** `git HEAD`
   and fails if there is none (report Graphify as pending); `--head <sha>` triages an older review on purpose.
   Unfinished or superseded `review_status` results are rejected. Every finding is classified as:
   - **new** — investigate; fix with a regression test, or decide it is a false positive with a technical
     justification;
   - **possible-match** — resembles an entry but is not the same by key or exact title: investigate as new
     (titles that differ by "not" or an operator describe different defects). Merge it into the older entry by
     hand only after confirming it is the same defect (move its key, title and heads; keep ids contiguous);
   - **known-open** — already recorded and still being fixed;
   - **recurring-resolved** — recorded as fixed / false positive / user-accepted. `npm run check:ledger`
     re-runs its evidence. If it holds, do not re-work it: report it as *known recurring (GF-nnnn)* and answer the
     Graphify comment with the entry and evidence. If it fails, set the entry back to `open` and fix it.
     An entry closed as `false-positive` without `user-decision:` evidence that a review Graphify gates as
     blocking reports is not left alone: step 3 reopens it, and this report already shows it as
     *known-open (to be reopened by --update)* — fix it, or get the user's decision (NEXORA-OP-1 §11).
3. Record the review: `npm run graphify:triage -- /tmp/review.json --update` (a comment list records every
   reviewed commit, oldest first). Unmatched findings become `open` entries; known ones get the head SHA, the date,
   any new key and source. The tool changes one status only: an entry closed as `false-positive` without
   `user-decision:` evidence goes back to `open` (blocking) when a review gates it as blocking, with the reason
   appended to its `notes`, and the report lists it under "Reopened by this update" (fix it, or get the user's
   decision). Every other status change is made by hand.
4. When a finding is fixed or refuted, edit its entry: `status`, `resolution`, `evidence`. Commit the ledger with
   the fix; `commit:` evidence can only name an earlier commit, so rely on `test:` evidence for the fix itself.
5. Report in the PR (NEXORA-OP-1 §8): new / fixed / known recurring, each with its `GF-` id.

**Stopping rule.** A ledger change that only records heads, keys, sources or dates is committed together with the
next substantive change (or once at the end of the PR's work), not pushed on its own. A push that changes only
such bookkeeping needs no further `--update` for its own review unless that review reports new findings. This
keeps "record the review → commit → new head → new review" from looping.

## Independent reviews

Graphify does **not** review a merged PR: a run still waiting when the PR is merged completes as "Not reviewed: the
pull request was merged first", with no review. When the commit Graphify last reviewed (R) is not the head (H), the
gate counts H as reviewed only when R is an ancestor of H and this ledger is the only path that differs between R's
tree and H's tree (it compares the trees, so the commit that records the triage of R's review needs nothing more;
any other change, a mode change, a rename, a symbolic link or a submodule breaks it). When more than the ledger
changed and the PR is to be merged without waiting for Graphify's review of H (about 30 minutes after the last
push), it needs the user's **explicit go-ahead for that PR and that head** (`--user-authorized`, NEXORA-OP-1 §2.5)
and the changes R..H reviewed **independently before the merge** (NEXORA-OP-1 §2.5, §11), recorded in the ledger's
top-level `independentReviews` array (absent means none). **A record alone never lets a head merge**: the PR writes
this ledger itself, so the gate consults a record only with the user's go-ahead (GF-0047), and only once Graphify's
run on H is no longer queued or in progress (while it is, the gate waits, exit 3).

| Field | Meaning |
| --- | --- |
| `pr` | The PR number |
| `graphifyReviewedCommit` | R: the commit Graphify's counted review of the PR was made of (full 64-hex SHA; `merge-pr` names it) |
| `reviewedThrough` | T: the last commit the independent review covered (full 64-hex SHA; it reviewed R..T, so T comes after R: R is an ancestor of T, which the gate checks) |
| `reviewedAt` | `YYYY-MM-DD` or an ISO 8601 date-time with a time zone |
| `reviewer` | How the review was done (the review workflow, its dimensions, the adversarial verification) |
| `scope` | What it covered (the range, the files or areas) |
| `findings` | Number of defects it found (≥ 0) |
| `resolution` | How each was resolved (the fixing commits, inside R..T) |
| `verdict` | `clean` — nothing unresolved remains in R..T (the only accepted value) |

Procedure:

1. Review the diff R..T (`git diff R T`, T normally the current head) with the review workflow: every review
   dimension, and adversarial verification of each candidate defect. Fix every confirmed defect and re-review until
   nothing is left; T is then the last commit (the fixes are inside R..T).
2. Add the record (verdict `clean`) and commit it on its own: after T, nothing but this ledger may change. Push.
3. Report the final head to the user and ask for the go-ahead (NEXORA-OP-1 §8a); without it, wait for Graphify's
   review of the head instead.
4. `npm run merge-pr -- <n> --head <full head SHA> --user-authorized '<their words>' --dry-run`: with the go-ahead
   the gate reads the ledger at the head and accepts the record when it is for this PR and from R, and T is the
   head, or an ancestor of the head with only this ledger changed after T (`compare/T...H`) and R an ancestor of T
   (`compare/R...T`: R..T must run forward from R, never back to a commit before it). Any other change after T, a T
   that does not come after R, a failed comparison or no record refuses (exit 1); then review the new changes and
   record a new T, or wait for Graphify's review of the head. Without `--user-authorized` the record is not read
   at all.
5. If Graphify's review of the head arrives before the merge, it is the head's review: triage it as above.

**PR #1 is not recorded here.** Its last changes, `d06c5ce..6e147ee`, were merged (merge commit 89e2e3b) before
Graphify reviewed them, and an independent review workflow with adversarial verification reviewed them afterwards,
in PR #2: it found 11 defects (5 in the guard, 2 in the gate, 4 elsewhere), all fixed in PR #2 (its round-2 lanes).
This array cannot record that honestly: its `verdict` `clean` states that nothing unresolved remains in R..T and
its `resolution` names fixing commits inside R..T, while `6e147ee` still held those 11 defects and their fixes lie
outside `d06c5ce..6e147ee`.

`npm run check:ledger` validates every record against this schema (strict: no unknown keys).

## Matching

A finding is **known** only when it carries a Graphify key recorded on an entry, or when its normalised title
(lower case, letters of any script, digits and comparison operators — `>=` and `>` differ, so do "1" and "0")
equals an entry's title or alias in the same file, with a compatible category (`unknown` matches any) and symbol
(a missing symbol matches any). Within one review each entry is claimed by at most one finding. Similar titles
(word-set similarity ≥ 0.4, negations kept) are reported as `possible-match`, never merged automatically: a
false "known" could hide a real defect, a false "new" costs one investigation.

## Limitations

- Graphify exposes only part of its findings: inline comments (for example 9) and `review_status` top findings
  (for example 5 of 23, without keys). The ledger records what Graphify exposes; the triage marks partial
  reviews, and absence from a review is never treated as evidence that a finding is fixed.
- Graphify reviews run asynchronously: its check run reports "review starts once pushes stop for 30 minutes".
  Every push restarts that wait, so batch fixes into few pushes. Until a finished review of the PR exists, the
  Graphify part of NEXORA-OP-1 §11 is reported as *pending*, not as passed; a still-pending (queued or running)
  review of the head is reported as pending until it arrives, or until only the ledger changed since the last
  reviewed commit. The user's go-ahead with an independent review of the changes since (above) counts only once
  Graphify's run on the head is no longer queued or in progress (no run, or completed without a review): while it
  is, the gate waits (exit 3), go-ahead and record or not.
- Merging (NEXORA-OP-1 §2.5, §11) need not wait for a queued or running review of the final head when only the
  ledger changed since the reviewed commit (see the end of this item): the gate needs
  one finished Graphify review of any commit of the PR, made for this PR (the head's own review included), every
  finding posted on the PR (on any commit) in the ledger with a status other than `open`, and no open entries. Once
  Graphify has completed a review of the head — clean or with findings, made for this PR or for another — the gate
  does not fall back to an older review: it waits (retryable, exit 3) only during the 5 minutes after that review
  completes, then refuses (exit 1) while a findings review's inline findings are missing or when the head's review
  was made for another PR only, and needs the head review's findings in the ledger like any other. When the
  counted review is of an older commit, the gate also needs the head to count as reviewed through it (only the
  ledger changed since, the trees compared) or, on the user's explicit go-ahead for the PR and head, an
  independent review of the changes since in `independentReviews` ([above](#independent-reviews)); without either it
  waits while Graphify's run on the head is queued or in progress and then refuses. Graphify never reviews the head
  after the merge.
