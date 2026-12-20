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
| `id` | `GF-0001`, `GF-0002`, … (never reused) |
| `title`, `aliases` | Graphify's wording; later rewordings of the same finding are kept as aliases |
| `graphifyKeys` | Graphify's own stable finding keys (`<!-- graphify-finding:v1 key=… -->` in its inline PR comments) |
| `sources` | URLs of the PR comments where Graphify reported it |
| `file`, `symbol`, `category`, `severity` | As Graphify reported them |
| `status` | `open` · `fixed` · `false-positive` · `user-accepted` |
| `heads` | Every head SHA whose review reported the finding (its length is the number of recurrences) |
| `firstSeenAt`, `lastSeenAt` | `YYYY-MM-DD` |
| `resolution` | Required unless `open`: what was done, or why the finding is wrong |
| `evidence` | Required unless `open`: `commit:<sha>`, `test:<path> › <test name>`, `doc:<path> › <text>`, `pr-comment:<url>`, `ci-run:<id>`, `user-decision:<where/when>` |
| `notes` | Optional |

The ledger test fails if a non-`open` entry has no resolution or evidence, if a `test:`/`doc:` path does not
exist or does not contain the quoted text, or if `user-accepted` lacks `user-decision:` evidence — only the user
accepts a risk (NEXORA-OP-1 §4).

## Procedure after every Graphify review

1. Get the findings as JSON in scratch space (not the repository). Preferred — complete and keyed — the PR's
   inline review comments: `gh api "repos/{owner}/{repo}/pulls/{n}/comments?per_page=100" > /tmp/review.json`
   (Graphify's comments are grouped by the commit they review). Alternative: the Graphify `review_status` output
   (top findings only, no keys). A review whose head is not the PR's current head is stale: wait for the new one.
2. Triage: `npm run graphify:triage -- /tmp/review.json [--head <sha>]` (default: the latest reviewed commit).
   Every finding is classified as:
   - **new** — investigate; fix with a regression test, or decide it is a false positive with a technical
     justification;
   - **known-open** — already recorded and still being fixed;
   - **recurring-resolved** — recorded as fixed / false positive / user-accepted. Re-run the tests listed in its
     evidence. If they pass, do not re-work it: report it as *known recurring (GF-nnnn)*. If they fail, set the
     entry back to `open` and fix it.
3. Record the review: `npm run graphify:triage -- /tmp/review.json --update` (a comment list records every
   reviewed commit, oldest first). New findings become `open` entries; known ones get the head SHA, the date, any
   new key, source and wording. Statuses are never changed by the tool.
4. When a finding is fixed or refuted, edit its entry: `status`, `resolution`, `evidence`. Commit the ledger with
   the fix.
5. Report in the PR (NEXORA-OP-1 §8): new / fixed / known recurring, each with its `GF-` id.

## Matching

A finding carrying a Graphify key matches the entry that recorded that key. Otherwise it matches an entry only
when the file and category agree (`unknown` — inline comments carry no category — is compatible with any)
**and** the titles are similar enough
(word-set similarity ≥ 0.4 with the same symbol, ≥ 0.6 when the symbol differs), or the title equals the entry's
title or an alias. Findings of one review never merge into each other. Matching is deliberately conservative:
when in doubt a finding is **new**. If a recurrence is not recognised because Graphify reworded it strongly,
add the new wording to the entry's `aliases` by hand — never loosen the thresholds to make a finding disappear.

## Limitations

- `review_status` exposes only Graphify's top findings (for example 5 of 22) and no keys; prefer the PR comments.
  The ledger can record only what Graphify exposes; the triage marks partial reviews as *partial coverage*, and
  absence from a review is never treated as evidence that a finding is fixed.
- Graphify reviews run asynchronously after a push; until the review of the current head exists, the Graphify
  part of NEXORA-OP-1 §11 is reported as *pending*, not as passed.
