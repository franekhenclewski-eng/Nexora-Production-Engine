# Graphify findings ledger

Procedure for [`NEXORA-OP-1`](../policy/OPERATING-POLICY.md) §11.4. The rules are in the policy; this file
describes the format and *how* to use the ledger.

**Ledger:** [`graphify-ledger.json`](graphify-ledger.json) — the history of every Graphify review finding seen
on this repository's pull requests, and of the defects another source found, as far as they are recorded
([`origin`](#findings-from-another-source)). **Code:** `src/quality/graphify-ledger.ts` (schema, matching, triage),
`src/quality/graphify-triage-cli.ts`, `src/quality/ledger-registry.ts` (recurrences, transitions, lookup, metrics)
and `src/quality/ledger-registry-cli.ts`. **Tests:** `tests/graphify-ledger.test.ts`, which also validates the
ledger itself on every `npm run verify` / CI run, `tests/ledger-registry.test.ts` and `tests/ledger-transitions.test.ts`.

## Why

Graphify reviews each new head SHA from scratch. A finding that was already fixed, or refuted with evidence, can
be reported again on later heads. Without a history each recurrence would be re-investigated as if it were new.
The ledger records what was decided and on what evidence, so a recurrence costs one evidence re-check instead of
a new investigation — while every genuinely new finding is still surfaced.

## Entry format

| Field | Meaning |
| --- | --- |
| `id` | `GF-0001`, `GF-0002`, … — contiguous, never reused or deleted (an entry is resolved, not removed) |
| `title`, `aliases` | Graphify's wording (another source's entry: see [below](#findings-from-another-source)); rewordings of a key-matched finding are kept as aliases |
| `graphifyKeys` | Graphify's own stable finding keys (`<!-- graphify-finding:v1 key=… -->` in its inline PR comments); a key belongs to one entry |
| `sources` | URLs of the PR comments where Graphify reported it |
| `file`, `symbol`, `category`, `severity` | As Graphify reported them (`unknown` when an inline comment does not say) |
| `blocking` | Seen in a review Graphify gated as blocking: only the user may dismiss it |
| `status` | `open` · `fixed` · `false-positive` · `user-accepted` |
| `heads` | Every head SHA whose review reported the finding, before or after it was resolved (`recurrences` below holds only the re-posts after). The merge gate needs every commit Graphify posted the finding on ([below](#posted-commits)) |
| `firstSeenAt`, `lastSeenAt` | Real calendar dates `YYYY-MM-DD` (from the review or its comments) |
| `resolution` | Required unless `open`: what was done, or why the finding is wrong |
| `evidence` | Required unless `open` or a [duplicate](#optional-fields) — see below |
| `notes` | Optional, e.g. "Possible duplicate of GF-nnnn" |

Evidence kinds: `test:tests/<file> › <test name>` · `doc:<path> › <text>` · `commit:<sha>` ·
`pr-comment:https://github.com/…` · `ci-run:<id>` · `user-decision:<where/when>`. The first two rules in this
list do not hold for a [duplicate](#optional-fields):

- `fixed` needs at least one `test:` — a regression test. `<test name>` is a part of the test's **expanded** full
  name (for `it.each`, the name with the row filled in, e.g. `"App store links" is not misread` — never the
  `%j` template).
- `false-positive` needs a technical justification (≥ 40 characters) and `test:`, `doc:`, `pr-comment:` or
  `user-decision:` evidence.
- `user-accepted`, and `false-positive` on a `blocking` entry, need `user-decision:` — only the user accepts a
  risk (NEXORA-OP-1 §4).
- `npm run check:ledger` (part of `npm run verify`, and the job `ledger-evidence` in CI) runs every cited test file
  and fails unless each `test:` evidence matches at least one test and **every** test whose full name contains its `<test name>`
  **passed** (an ambiguous name that also matches a skipped, todo or failing test fails, and the problem lists
  every match with its status), each `doc:` file contains its text, and each `commit:` exists (CI fetches full
  history; a shallow clone skips the commit check with a note). A `<test name>` must be at least 12 characters.

### Optional fields

Added in Stage I Part I (P24; design: [PART-I.md §4](../roadmap/stage-1/PART-I.md#4-error-intelligence-design-summary)).
An entry may leave out any of them, and nothing fills in a default. `status` stays authoritative: apart from the
schema check, the reopen [below](#reopening-and-the-optional-fields), the report's naming of a duplicate's canonical
entry, the recording and listing of [recurrences](#recurrences) and the [transition check](#transitions), triage and the
merge gate read none of these fields.

| Field | Meaning |
| --- | --- |
| `origin` | What detected the finding: `graphify` (also when absent) · `agent-review` · `pr-review` · `ci` (CI or a local check) · `codeql` · `dependabot` · `npm-audit` · `runtime` · `user-report` |
| `externalIds` | Identities from other sources, e.g. an independent review's label; each is recorded once in the whole ledger |
| `state` | Refines `status`. `open`: `new` (also when absent), `investigating`, `confirmed`, `known-open`, `reopened`; `fixed`: `stale`; `false-positive`: `not-actionable`; any status: `duplicate` |
| `duplicateOf` | The canonical entry of a duplicate; present exactly when `state` is `duplicate`. It names an existing other entry that is not a duplicate itself, with the same `status` |
| `relatedTo` | Ids of other existing entries |
| `rootCauseGroup` | A name shared by the entries with one root cause |
| `rootCauseCategory` | `functional` · `architectural` · `integration` · `data-contract` · `type-or-schema` · `dependency` · `security` · `performance` · `reliability` · `configuration` · `documentation` · `test-infrastructure` · `tooling-or-ci` · `policy-violation` · `permission-guard-bypass` |
| `severityLevel` | `critical` · `high` · `medium` · `low` · `info` (`severity` keeps Graphify's wording); how to set it: [below](#classification) |
| `recurrences` | Append-only re-posts of a resolved finding: `key`, `commit`, `date`, `outcome` and `note`. Outcomes: `pending` (not classified yet), `regression` (the defect is back), `stale` (false alarm: the fix still holds on that commit), `not-actionable` (false alarm: the dismissal, or the risk the user accepted, still stands). Every outcome except `pending` needs a `note` with its evidence |
| `history` | Append-only changes: `date`, `from` and `to` (a status or a state), `reason` |
| `resolvedAt` | Date of the resolution |
| `verification` | `failsBefore` (a commit on which the regression test fails) and `fixedIn` (the commit with the fix); both optional |

A duplicate may leave out `evidence`, and evidence it does give may be of any kind (a `fixed` one needs no `test:`): its
canonical entry has the same status and must meet the rules above itself. Its `resolution` is still required unless
`open`, and says why it is the same defect as its canonical entry; it has no minimum length. The user's
decision is the exception for the evidence: a duplicate that is `user-accepted`, or `false-positive` with `blocking`
`true` or `unknown`, needs `user-decision:` evidence of its own, because a decision on the canonical entry does not name
the duplicate. When a review re-posts a resolved duplicate, the triage report names the canonical entry whose evidence
to re-verify.

The schema checks one version of the ledger. Which change of state is allowed, and that the append-only lists only
grow, compares two versions: [`npm run check:ledger -- --since <commit>`](#transitions) does that.

### Classification

P26 filled these fields for GF-0001–GF-0092, each only where the entry's own text supports it. Classify a new entry the
same way when you resolve it.

- `severityLevel` puts the reported `severity` on one scale, also for a finding that was refuted: `bug` → `high`,
  `risk` → `medium`, `nit` → `low`; `medium` and `low` stay as they are. The order is Graphify's own: the P1, P2 and P3
  counts in its summaries of PR #2 match the bug, risk and nit entries of those reviews. Since 2026-12-24 its comments show
  the priority itself: `p0` → `critical`, `p1` → `high`, `p2` → `medium`, `p3` → `low`. An `unknown` severity gets no level.
- `rootCauseCategory` names the cause, not the file: a wrong ledger count in a document is `documentation`, a test that
  cannot fail is `test-infrastructure`. A `false-positive` gets none, because there is no defect.
- `rootCauseGroup` is set only when the texts of at least two entries describe one cause.
- `relatedTo` holds every entry that the entry's title, resolution, evidence or notes name, and one whose text describes
  the same mechanism. One direction is enough: `ledger:lookup` follows it both ways.

### Findings from another source

A defect that an independent review, CI or a user found gets an ordinary entry: the next `GF-` id, its `origin`, and the
source's own label in `externalIds` (`npm run ledger:lookup -- --id R-gate-0` finds it). `graphifyKeys` and `sources` stay
empty, `heads` holds the reviewed commit, and what the source did not say, or the repository does not record, is
`unknown`: also `blocking`, so such an entry cannot be dismissed without the user's decision. Such an entry follows every
rule above, blocks a merge while it is open, and unlocks none.

GF-0082–GF-0092 are the 11 defects of the review described [below](#a-head-graphify-has-not-reviewed): R-guard-0 to
R-guard-4, R-gate-0, R-gate-1 and R-other-0 to R-other-3. The repository keeps no copy of that review, so P26 wrote them
from the fix commits, the tests and this ledger, with titles of its own and no severity level.

### Extending the schema

The merge gate runs from `main`, and `main`'s schema is strict: it refuses a PR whose ledger holds a field it does not
know. So a new field takes two PRs:

1. **Phase A, schema only.** Add the field to `src/quality/graphify-ledger.ts` as `.optional()`, never `.default()`
   (a default would add the key to every entry on the next `--update`, which `main`'s schema then refuses). `version`
   stays 1. No ledger entry uses the field in this PR.
2. **Phase B, data.** Only after Phase A is merged may a PR write the field into `graphify-ledger.json`.

### Reopening and the optional fields

When `--update` reopens a dismissed entry (GF-0045, step 3 below), it removes the entry's `resolvedAt` and keeps `state`
and `duplicateOf` valid:

- the entry gets `state: reopened`, also when it had no `state` before;
- a duplicate whose canonical entry is not reopened by the same review is detached from it: `duplicateOf` is removed, its
  `state` becomes `reopened`, and its `notes` name the former canonical entry. Only `user-decision:` evidence cited on
  the duplicate itself keeps it dismissed: the canonical entry's does not prevent this reopen;
- the duplicates of a reopened entry follow it to `open` and stay its duplicates, even one the user dismissed. One that
  the review gates as blocking too becomes `blocking`. The report lists them, with that status, under "Duplicates
  reopened with their canonical entry"; without `--update` it names each one that recording the triaged review would
  reopen. They lose their `resolvedAt` too.

`--update` also adds a `history` item for each entry it reopens.

## Procedure after every push

1. Wait for the Graphify review of the current head (a finished head review that reports findings is triaged before
   the merge; a merge may go ahead without the head's own review only when the commit of Graphify's last review of
   the PR is an ancestor of the head and the ledger is the only path changed since,
   [below](#a-head-graphify-has-not-reviewed) — Graphify does not review a merged PR, so nothing can be triaged after
   the merge). Get the findings as JSON in scratch space (not the repository). Preferred — complete and keyed — the PR's inline review comments:
   `gh api --paginate "repos/{owner}/{repo}/pulls/{n}/comments?per_page=100" > /tmp/review.json`. Every page is
   needed (`--paginate`): one page holds at most 100 comments, replies included, and the newest come last.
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
     Graphify comment with the entry and evidence. If it fails, reopen the entry (`status: open`,
     `state: reopened` and a `history` item, see [Recurrences](#recurrences)) and fix it; keep the item even when the
     fix is in the same PR.
     An entry closed as `false-positive` without `user-decision:` evidence that a review Graphify gates as
     blocking reports is not left alone: step 3 reopens it, and this report already shows it as
     *known-open (to be reopened by --update)* and names its duplicates — fix it, or get the user's
     decision (NEXORA-OP-1 §11).
3. Record the review: `npm run graphify:triage -- /tmp/review.json --update` (a comment list records every
   reviewed commit, oldest first). Unmatched findings become `open` entries; known ones get the head SHA, the date,
   any new key and source. The tool changes one status only: an entry closed as `false-positive` without
   `user-decision:` evidence goes back to `open` (blocking) when a review gates it as blocking, with the reason
   appended to its `notes`, and the report lists it under "Reopened by this update" (fix it, or get the user's
   decision). Its duplicates are reopened with it ([above](#reopening-and-the-optional-fields)). Every other status
   change is made by hand.
4. When a finding is fixed or refuted, edit its entry: `status`, `resolution`, `evidence`. Commit the ledger with
   the fix; `commit:` evidence can only name an earlier commit, so rely on `test:` evidence for the fix itself.
5. Classify every [recurrence](#recurrences) the report lists as pending, then run
   `npm run check:ledger -- --since origin/main`, which refuses an unclassified one.
6. Report in the PR (NEXORA-OP-1 §8): new / fixed / known recurring, each with its `GF-` id.

**Stopping rule.** A ledger change that only records heads, keys, sources or dates is committed together with the
next substantive change (or once at the end of the PR's work), not pushed on its own. A push that changes only
such bookkeeping needs no further `--update` for its own review unless that review posts a finding, new or known, as
an inline comment: the gate needs that commit too ([below](#posted-commits)). This keeps "record the review → commit →
new head → new review" from looping: a commit that only records a triage may merge before Graphify reviews it
([below](#a-head-graphify-has-not-reviewed)).

## Posted commits

The merge gate (condition `graphify-triaged`, NEXORA-OP-1 §11.4) requires every pair of a Graphify finding key and the
commit it was posted on to be in the ledger: the entry that holds the key has the commit's full id in its `heads`. So a finding
that was resolved and is then posted again on a later commit cannot be merged past without a triage. The gate
requires what `--update` records, and also three kinds of pair that it does not record (last three points):

- Graphify's own inline comments on the PR, each at the commit it was made on (`original_commit_id`), also when the
  comment is resolved or outdated or a force-push took the commit out of the PR. A comment list fetched with every page
  (`--paginate`) holds them all.
- A finding that a review only carries in its summary has no comment of its own, so it adds no pair, and neither does a
  commit that only records a triage, unless Graphify reviews it and posts a finding there.
- A key quoted in another account's comment adds no pair. A comment without an author counts as Graphify's, but
  the triage does not record it: check the comment and add its commit to the entry's `heads` by hand.
- The triage records one finding per comment, as Graphify posts them. If a comment ever carries more, the gate requires
  every key, but the report only lists the further ones as not parsed: add those keys and commits to their entries by
  hand. A marker whose key cannot be read is listed there too, and the gate refuses a PR that has one.
- The triage reads a title only in the forms Graphify is known to write, because a guessed title could merge two findings.
  A comment in another form is listed as not parsed: read it, record its key and commit by hand, and teach `readHeader`
  in `src/quality/graphify-ledger.ts` the new form.

When a pair is missing, the gate's detail names the entry, the key and the commit and gives the command:
`npm run graphify:triage -- <review.json> --head <sha> --update`. Classify the recurrences it lists and commit the ledger.
A key that no entry holds is refused too, whoever's comment it is in. When the triage does not record it (the three kinds
above, or another account's comment), check the comment and record the key and the commit by hand: in the entry of the
same defect, or in a new one.

## Recurrences

When a finding with a Graphify key is posted again after its entry was resolved, on a commit that the entry's `heads`
do not hold yet, `--update` appends `{ key, commit, date, outcome: "pending" }` to the entry's `recurrences`. The status
does not change. A finding without a key (`review_status` input) adds none. The triage report ends with every recurrence
still to classify. For each, re-run the entry's evidence on that commit and set its `outcome` with a `note`:

- `stale`: the fix still holds;
- `not-actionable`: the dismissal, or the risk the user accepted, still stands;
- `regression`: the defect is back. Reopen the entry: `status: open`, `state: reopened`, and a `history` item such as
  `{ "date": "2026-12-22", "from": "fixed", "to": "reopened", "reason": "…" }`, dated on or after the recurrence. Remove
  its `resolvedAt`.

Set `resolvedAt` when you resolve an entry, and again when you resolve it after a reopen. It keeps a late-recorded review
from before the resolution from counting as a recurrence. It also catches a re-post on a commit that was first recorded
from keyless `review_status` input, when the review is dated after the day in `resolvedAt`; on the same day, or without
`resolvedAt`, that recurrence is lost, so prefer the PR's comments as input.

An entry that `--update` itself reopens (GF-0045, step 3 above) gets `state: reopened` and a `history` item, and a
duplicate that is reopened with its canonical entry gets a `history` item too; both lose their `resolvedAt`. A pending
recurrence of an open entry may wait until the entry is resolved.

`--update` can now write `recurrences`, `history` and `state`, so it needs a `main` whose schema knows them
([Extending the schema](#extending-the-schema)).

## Transitions

`npm run check:ledger -- --since <commit>` compares the ledger in the working tree with the one at the merge base of
`<commit>` and HEAD, and fails on a change that is not allowed. It re-runs no evidence: plain `npm run check:ledger` does
that. CI runs it with `--since origin/main` in the `verify` job, right after the build; `npm run verify` does not run
it. It fails as well when there is no such commit, no ledger there, or a ledger that the current schema refuses.

- An entry is never removed or replaced by another finding. `heads`, `graphifyKeys`, `externalIds`, `history` and
  `recurrences` only grow; the one change inside them is the classification of a pending recurrence. `blocking` is never
  lowered from `true`.
- An entry without a `state` needs no new field for an ordinary change: open → resolved, a new entry, more heads.
- An open entry that is not a duplicate, whatever its `state`, may become `investigating`, `confirmed`, `known-open`, a
  duplicate or resolved without a `history` item, but not `new` again, and `reopened` only from a resolution or a refuted
  duplicate link.
- A resolved entry whose status stays gets `state: stale` or `not-actionable`, or loses it (`stale` → `fixed`,
  `not-actionable` → `false-positive`), only with a `history` item.
- A resolved entry goes back to `open` only as `state: reopened` with a `history` item. One resolution becomes another
  only through such a reopen.
- A resolved entry becomes a duplicate, a duplicate changes status with its canonical entry or names another one
  (`duplicate` → `duplicate`), and a duplicate whose link is refuted becomes `reopened`, each only with a `history` item.
  The link itself keeps the status: a `fixed` entry linked to a `false-positive` one needs `fixed` → `duplicate` and
  `fixed` → `false-positive`.
- The check sees only the two ends. When a PR made several steps, the new `history` items carry the entry from one to the
  other (for example `fixed` → `reopened`, and the entry is `fixed` again), and each step must be allowed. An entry whose
  new items end at `stale` or `not-actionable` has that state, and one whose new items end that state does not have it.
- A resolved entry has no `pending` recurrence, and a recurrence newly classified as `regression` needs a reopened entry:
  when the entry is resolved again, a reopen in its new `history` items dated on or after the recurrence.

## Lookup and metrics

Both commands only read the ledger and never affect triage; add `--json` for the full data. The lookup prints the first
10 results as text and gives every result with `--json`; `--limit <n>` sets the number for both.

- `npm run ledger:lookup -- [<words>] [--title <t>] [--file <path>] [--symbol <s>] [--key <hex>] [--id <id>] [--limit <n>] [--json]`: run it
  before you investigate a defect, whatever reported it. `<id>` is an entry id or an external id, in any case; the words
  search covers both too. It searches every file and other wordings, says why each entry matched (id, key, fingerprint, title, similar title, words, symbol, file) and names the linked entries. The results are
  candidates: only a key or an exact title in the same file makes a finding known ([Matching](#matching)). The
  fingerprint (a hash of the normalised path, symbol and title) is computed, never stored.
- `npm run ledger:metrics`: counts by status, state, origin, severity, root cause and file; open entries and duplicates;
  recurrences by outcome; reopened entries; and the days from the first report to the resolution where `resolvedAt` is set.

## A head Graphify has not reviewed

Graphify does **not** review a merged PR: a run still waiting when the PR is merged completes as "Not reviewed: the
pull request was merged first", with no review. When the commit Graphify last reviewed (R) is not the head (H), the
gate counts H as reviewed only when R is an ancestor of H and this ledger is the only path that differs between R's
tree and H's tree (it compares the trees, so the commit that records the triage of R's review needs nothing more;
any other change, a mode change, a rename, a symbolic link or a submodule breaks it; GF-0047). Otherwise the gate
waits (exit 3) while Graphify's run on H is queued or in progress, then refuses (exit 1): wait for Graphify's review
of H (about 30 minutes after the last push); when its run on H completed without a review ("Not reviewed: …"), a new
push gets a new run (the placeholder "Review started for this commit" alone is no such end: its review runs in a newer
run). Nothing recorded in this ledger stands in for that review.

**No independent-review records** (NEXORA-OP-1 §2.5, user decision of 2026-12-20). The ledger used to hold an
`independentReviews` array: an independent review of R..T that, only together with the user's go-ahead for the PR
and head, could cover a head Graphify did not review. Nothing reads it since the go-ahead was removed, so the array,
its schema and its procedure are gone. PR #1's last changes, `d06c5ce..6e147ee`, were merged (merge commit 89e2e3b)
before Graphify reviewed them; an independent review workflow with adversarial verification reviewed them afterwards,
in PR #2, and found 11 defects (5 in the guard, 2 in the gate, 4 elsewhere), all fixed in PR #2 (its round-2 lanes)
and recorded as GF-0082–GF-0092 ([Findings from another source](#findings-from-another-source)).

## Matching

A finding is **known** only when it carries a Graphify key recorded on an entry, or when its normalised title
(lower case, letters of any script, digits, the operators of comparisons, `&&` and `||`, and HTML entities as they are
written — `>=` and `>` differ, so do "1" and "0")
equals an entry's title or alias in the same file, with a compatible category (`unknown` matches any) and symbol
(a missing symbol matches any). Within one review each entry is claimed by at most one finding. Similar titles
(word-set similarity ≥ 0.4, negations kept) are reported as `possible-match`, never merged automatically: a
false "known" could hide a real defect, a false "new" costs one investigation.

## Limitations

- Graphify exposes only part of its findings: inline comments (for example 9) and `review_status` top findings
  (for example 5 of 23, without keys). The ledger records what Graphify exposes; the triage marks partial
  reviews, and absence from a review is never treated as evidence that a finding is fixed.
- The carried-findings check (NEXORA-OP-1 §2.5) bounds the findings still open by the distinct keys Graphify posted
  on the PR; it assumes each verdict's reviews posted all of its new findings, as on PR #2 (4b2688a: 7 new, 6 + 1
  keys in two reviews; 5fa82a2: 2 new, 2 keys). A verdict that posted only some, while keys of findings fixed
  since make up the count, is not caught: a known limitation, to close with a per-verdict count (each posted
  verdict's own keys at least its new findings) when the gate is split into modules (NX-AUD-079).
- Graphify reviews run asynchronously: its check run reports "review starts once pushes stop for 30 minutes".
  Every push restarts that wait, so batch fixes into few pushes. Until a finished review of the PR exists, the
  Graphify part of NEXORA-OP-1 §11 is reported as *pending*, not as passed; a still-pending (queued or running)
  review of the head is reported as pending until it arrives, or until only the ledger changed since the last
  reviewed commit and that commit is an ancestor of the head.
- Merging (NEXORA-OP-1 §2.5, §11) need not wait for a queued or running review of the final head when the reviewed
  commit is an ancestor of the head and only the ledger changed since: the gate needs a settled Graphify review made
  for this PR (of the head, or of an older commit of the PR that is an ancestor of the head with only the ledger
  changed since, the trees compared), every finding posted on the PR (on any commit) in the ledger with a status
  other than `open` and [every commit it was posted on](#posted-commits), and no open entries. Once Graphify has completed a review of the head — clean or with findings,
  made for this PR or for another — the gate does not fall back to an older review: it waits (retryable, exit 3) during the 5 minutes after that review completes and while a
  re-run of it is queued, running or only started (and, for the carried findings below, while a run on an earlier
  commit is queued, running or only started; an earlier verdict still settling is normally numbered after the head's,
  which refuses with exit 1), then refuses (exit 1) while a findings review's inline findings are missing or when the head's review was made for
  another PR only, and needs the head review's findings in the ledger like any other. A head review that reports
  only findings carried from earlier reviews of the PR needs no inline-findings review of the head: it counts when
  its summary's "Since the last review: X of Y fixed, Z open" and findings line ("N P1, N P2, N P3 bugs", for one bug also "1 P1 bug checked against the code") read, the
  findings total is at most Z, every Graphify verdict on the PR's commits (superseded runs and the head's
  included) is made for this PR, concluded success or neutral, and has an inline-findings review of its commit
  that belongs to it (the newest verdict completed before the review was submitted), is clean or itself only carries
  findings (so every carried finding was posted on the PR and is triaged here; a run on any commit of the PR still
  queued or running, an earlier verdict settling (such a verdict completed after the head's settled one, so Graphify normally numbers it after the head's and the numbering refuses first: exit 1, re-run the head's review or push), or a commit whose newest run is the placeholder waits), every
  verdict carries Graphify's number ("Review N · last reviewed `<commit>`", its own commit) and the numbers are
  exactly 1 to N with the head's N (no review of a force-pushed commit or of another PR missing), the verdicts chain
  (each one's Y the bugs of the one before it), Z is no more than the distinct findings Graphify
  posted on the PR's earlier commits or in an earlier review of the head (a re-review of the head), and every finding posted on the PR is
  resolved here (no open entries); anything unreadable or any new finding keeps the refusal (NEXORA-OP-1 §2.5;
  PR #2's head a46cac6). When more than the ledger
  changed after the reviewed commit, it waits while Graphify's run on the head is queued or in progress and then
  refuses. Graphify never reviews the head after the merge.
