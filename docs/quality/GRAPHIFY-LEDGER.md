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

1. Wait for the Graphify review of the current head (a merge does not wait for it while it is queued or running once
   a finished review of the PR counts — see the notes below; then run this procedure for the final head after the
   merge; a finished head review that reports findings is triaged before the merge). Get the findings as JSON in scratch space (not the
   repository). Preferred — complete and keyed — the PR's inline review comments:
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
3. Record the review: `npm run graphify:triage -- /tmp/review.json --update` (a comment list records every
   reviewed commit, oldest first). Unmatched findings become `open` entries; known ones get the head SHA, the date,
   any new key and source. Statuses are never changed by the tool.
4. When a finding is fixed or refuted, edit its entry: `status`, `resolution`, `evidence`. Commit the ledger with
   the fix; `commit:` evidence can only name an earlier commit, so rely on `test:` evidence for the fix itself.
5. Report in the PR (NEXORA-OP-1 §8): new / fixed / known recurring, each with its `GF-` id.

**Stopping rule.** A ledger change that only records heads, keys, sources or dates is committed together with the
next substantive change (or once at the end of the PR's work), not pushed on its own. A push that changes only
such bookkeeping needs no further `--update` for its own review unless that review reports new findings. This
keeps "record the review → commit → new head → new review" from looping.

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
  Graphify part of NEXORA-OP-1 §11 is reported as *pending*, not as passed; once one exists with every finding
  resolved, a still-pending (queued or running) review of the head is reported as pending and triaged after the
  merge.
- Merging (NEXORA-OP-1 §2.5, §11) does not wait for a queued or running review of the final head: the gate needs
  one finished Graphify review of any commit of the PR, made for this PR (the head's own review included), every
  finding posted on the PR (on any commit) in the ledger with a status other than `open`, and no open entries. Once
  Graphify has completed a review of the head — clean or with findings, made for this PR or for another — the gate
  does not fall back to an older review: it waits (retryable, exit 3) only during the 5 minutes after that review
  completes, then refuses (exit 1) while a findings review's inline findings are missing or when the head's review
  was made for another PR only, and needs the head review's findings in the ledger like any other. When `npm run merge-pr` prints "Graphify review of <sha> pending:
  triage it after merge", run this procedure for that head once its review arrives (`--head <sha>`) and fix its
  valid findings in a follow-up PR.
