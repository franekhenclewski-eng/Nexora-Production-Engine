# Guard rails for NEXORA-OP-1 §3

This page explains how the repository keeps an agent from running the Git and GitHub operations that
[NEXORA-OP-1](../policy/OPERATING-POLICY.md) §3 forbids without the user's explicit authorization: force-push,
history rewrites, deleting remote branches, merging into `main` other than through the gated merge (§2.5),
destructive cleanup and weakening required checks. The policy is the rule. This page describes the machinery that
backs it up, and where that machinery stops.

## Threat model

The guard rails stop an **honest agent** from running a §3 operation **by accident or naively**. Examples are a
habitual `git push --force`, a bare `git push` while `main` is checked out, `git checkout main && git push`, a
helper script that ends in `git reset --hard`, or a command copied from documentation.

They are **not a sandbox against an adversary**. Anyone who can run arbitrary programs on the machine can get
around a client-side check, for example with a compiled binary or with a file written in one step and run in
another.

**What binds the agent is the policy (NEXORA-OP-1 §3) together with the client-side layers 1 and 2 below, and,
for `main`, the server-side ruleset (layer 3).** The ruleset binds repository administrators too, except through
a pull request, and that includes the GitHub credentials this agent's sessions use:

- The ruleset **Protect-main** (id `30029750`) lists one bypass actor: the repository role with id 5 (admin), with
  `bypass_mode: pull_request`. The owner narrowed it from `always` on 2026-12-20 (NEXORA-OP-1 §4 decision).
- For the credentials used by `gh` in this environment, the GitHub API reports
  `current_user_can_bypass: "pull_requests_only"` (read with `gh api repos/{owner}/{repo}/rulesets/30029750`).
- So GitHub itself rejects a force-push, a direct push to `main` (including commits made through the contents or
  GraphQL API) and deleting `main`, for this account as for everyone else.
- What remains open to an admin is the pull-request route: merging a PR into `main` without meeting the rules
  (e.g. before the required check passes), and editing or deleting the ruleset itself, which admin rights allow.
  Both stay prohibited for the agent by NEXORA-OP-1 §3. The hook denies raw PR merges and ruleset writes through
  `gh api` (see below); the agent merges only through the gated `npm run merge-pr` (next section), which refuses
  the mergeable state `blocked` — the state in which only the admin bypass could merge.

Changing the bypass actor is a security boundary, so it is the **user's decision** under NEXORA-OP-1 §4. The agent
does not change rulesets.

The hook adds a rule of its own: when it denies a command, its message says "Do not work around this guard; ask
the user". Under NEXORA-OP-1 §4–§5, rephrasing a denied command to slip past the guard is itself a violation.

## Layers

| Layer | Where | What it does |
| --- | --- | --- |
| 1. Permission deny rules | `.claude/settings.json`, `permissions.deny` | Glob rules such as `Bash(git push --force*)`, `Bash(gh pr merge*)`, `mcp__github__merge_pull_request`. They are fast and literal, and a re-quoted or wrapped command gets past them. |
| 2. PreToolUse hook | [`scripts/hooks/guard-git.mjs`](../../scripts/hooks/guard-git.mjs), registered for `Bash` in `.claude/settings.json` | Parses every Bash command the way the shell does and checks each git/gh command that would actually run (details below). It only denies and never allows anything layer 1 would block. |
| 3. GitHub ruleset **Protect-main** | Repository settings → Rules, target: the default branch (`main`), enforcement active | Rules: `deletion`, `non_fast_forward` (no force-push), `pull_request` (0 required approvals), `code_quality`, `required_status_checks` with `Verify (lint, types, tests, policy, build)` and, since the owner added it on 2026-12-27, `Graphify ledger evidence` (strict), and an empty `required_deployments`. **Bypass:** the admin role, for pull requests only (narrowed by the owner on 2026-12-20). Direct pushes, force-pushes and deletion of `main` are rejected for every account, this session's GitHub credentials included; an admin can still merge a PR without meeting the rules. |

`npm run check:policy` (part of `npm run verify` and CI) fails if a layer-1 deny rule is removed, if the hook is
unregistered, or if `bypassPermissions` is set. [tests/guard-rails.test.ts](../../tests/guard-rails.test.ts)
runs the hook end to end, the same way Claude Code does: JSON on stdin, in real temporary repositories.

Layer 3 does not stop someone with merge rights from merging a pull request whose checks are green, and it does not
stop an admin at all. Layers 1 and 2 keep the agent from running raw merge commands (`gh pr merge`, the merge APIs,
the GraphQL merge mutations, the MCP merge tool) and the other §3 operations.

## The gated merge (NEXORA-OP-1 §2.5)

On the user's instruction of 2026-12-20 the agent merges every ready pull request it opened into `main` itself,
through one command: `npm run merge-pr -- <n> [--head <sha>] [--method merge|squash] [--dry-run]`
([`src/github/merge-pr-cli.ts`](../../src/github/merge-pr-cli.ts), conditions in
[`src/github/merge-readiness.ts`](../../src/github/merge-readiness.ts), tests in
[`tests/merge-readiness.test.ts`](../../tests/merge-readiness.test.ts)). Since the full-merge-autonomy amendment of
2026-12-20 that includes PRs that change the permission core (the policy, the hook, the gate, CI, `.claude`
settings, `package.json` scripts), with no go-ahead from the user; the go-ahead option, its PR comment, the
permission-core ("protected-paths") condition and the ledger's independent-review records were removed. With them
went what kept a PR that changes `ci.yml`, `check:policy`, the wrapper or the `merge-pr` script from being merged on
the agent's own: its Verify run is its own `ci.yml` and `check:policy`, and run from the PR branch its own wrapper and
`merge-pr` script would decide which gate runs, so the agent runs `npm run merge-pr` from a checkout of `main`'s
commit, never from the PR branch (NEXORA-OP-1 §2.5). It merges only when the PR is open, targets `main` from this repository, was
opened by the account the gate runs as (the PR's `user.login` against `GET /user`: a PR opened by anyone else is
left to the user, so third-party code in this public repository does not reach `main` through the agent), and has
the expected head; the three gate files that run (`src/github/merge-readiness.ts`, `src/github/merge-pr-cli.ts`,
`src/quality/graphify-ledger.ts`) equal `main`'s copy, so a PR is never judged by gate files it changed (gate
integrity covers only those three files); `main`'s server rules are in place; every check on the head has completed (except the Graphify
app's own run, which is not a required check and may still be queued or in progress), every Verify run (from the app
the ruleset pins) succeeded and none failed (a failed Graphify run included); Graphify — its own app, never a
same-named check run from another app — reviewed the PR under the rules of NEXORA-OP-1 §2.5: a settled (5 minutes),
real review made for this PR (a completed run whose title carries Graphify's verdict, a score out of 5; "Not
reviewed" and the "Review started for this commit" placeholder are not reviews), with its inline findings read when
it reports any (or, for a head review, only findings carried from the PR's earlier reviews, all posted and resolved); an older commit's review stands in only while the head has no completed review, and a completed
review of the head is never passed over; every finding posted on the PR, on any commit, is resolved in the ledger,
every commit Graphify posted it on is in its entry's `heads` (NEXORA-OP-1 §11.4) and no entry is open; and GitHub reports the PR `clean` (or `unstable` only because of the Graphify app's queued,
running or neutral run). When the review that counted is not the head's, the head must count as reviewed through
it, because Graphify does not review a merged PR (§11): the reviewed commit is an ancestor of the head and the
ledger is the only path that differs between the two commits' trees (the gate reads both trees; any other added,
removed, modified or mode-changed path, a rename, a symbolic link or a submodule breaks it; GF-0047). Otherwise the
gate waits (exit 3) while Graphify's run on the head is queued or in progress, then refuses (exit 1) until
Graphify reviews the head. It re-reads everything right before merging and asks GitHub to merge exactly the
evaluated head SHA, then reads the PR again and reports the state it reads (GF-0051). It has no admin or bypass
option. Raw merge commands stay denied by layers 1 and 2, so the gate's conditions cannot be skipped; the hook's
deny message points to the gated command. `npm run check:policy` fails if the gate, its tests, its npm script or §2.5
are removed.

## What the hook checks

- **Prohibited operations.** Force pushes (`--force`, `--force-with-lease`, `-f` inside a group of short flags,
  `+refspec`, abbreviations such as `--forc`), `--mirror`, deleting a remote branch (`--delete`, `-d`, `:branch`),
  `--all`/`--prune`, pattern refspecs, pushes to `main`, `git reset --hard`, `git clean -f` (and `git clean`
  when `clean.requireForce` is disabled on the command line or in its environment, or when that configuration
  is computed at run time; writing `clean.requireForce=false` with `git config` is denied too), `git branch -D`,
  `filter-branch`/`filter-repo`, `update-ref -d`, `gh pr merge` (merges go through `npm run merge-pr`, which the hook allows),
  `gh pr close --delete-branch`, `gh repo delete`.
- **Destructive local operations** (added in Stage I Part I P22, NX-AUD-006), denied for the same reason as
  `git reset --hard`: `git checkout -f`/`--force`; `git checkout` of the whole directory (`.` or `..`, also
  `./*` and `../*`; `:`, `:/` or `:(top)`, also followed by `*`; and `*` alone; quoted or not, with or without a tree
  and `--`); `git restore` of the same paths, unless only the index is restored (`--staged` without `--worktree`); `git switch -f`/`--force`/
  `--discard-changes`; `git stash drop` and `clear`; `git branch -M`, `-C` and `-f`/`--force` (also with `-m`);
  `git reflog expire` (not `--dry-run`);
  `git gc --prune=now`, `--prune=all` and a zero age (`--prune=0`, `--prune=0.seconds.ago`), also when
  `gc.pruneExpire` gives the date (on the command line or in the environment); `git gc` with `gc.reflogExpire` or
  `gc.reflogExpireUnreachable` (also `gc.<pattern>.…`) set to such a date there, since gc then empties the reflogs;
  writing `now`, `all` or a zero age to any of these keys with `git config`. For these keys a value known only at run
  time (`git config gc.pruneExpire "$AGE"`, `git -c "gc.pruneExpire=$AGE" gc`) counts as `now`: write the age
  literally. Restoring named files or a pattern such
  as `src/*`, `-p` (which asks about each hunk; see the limitations for piped answers), an unforced
  `git branch -m`, `git stash push`/`pop`/`apply` and a plain `git gc` stay allowed. The destructive forms known not
  to be denied, `git checkout -B` and `git switch -C` among them, are listed with the reasons under "Known
  limitations that remain at the freeze" below.
  These rules judge only a git command the hook really parses: in shell text (also through `bash -c`, `env`, `sudo`,
  `xargs`, `git -C`, an alias …) and in the command string of a call that runs a command from interpreter code (the
  first string of `execSync("…")`, `subprocess.run("…", shell=True)`, `system("…")`, a string after the `-c` of a
  named shell, a backtick command). The hook knows such a call by its name (`run`, `call`, `exec`, `system` …; a
  JavaScript `exec` only in code that names `child_process` or `shelljs`); `re.compile("…")` and a pattern's
  `/…/.exec("…")` are none, and a perl or ruby backtick after a `/` or `s{` in its statement is taken for a pattern's
  (``s/`a`/`b`/``; an `s`, `m` or `qr` right after `$`, `@`, `%`, `|` or `.`, or after a comma and at most one space,
  is a name and opens no pattern: `$s`, `|s|`, `|k, s|`). They do not judge words the hook only guesses to be a git command
  (other interpreter code, script arguments, text that does not parse), because `.`, `-f` and `drop` are ordinary words
  there; the older rules (push, reset, clean, `branch -D` …) still do. A request for help (`--help`, `-h`; not as the value of an option such as
  `--format`) and `git config --get`, `--list` or `--unset`
  are not denied by them.
- **GitHub API writes (`gh api`).** The method is read from `-X`/`--method` in any spelling (`-XDELETE`,
  `--method=PATCH`); `-f`/`-F`/`--field`/`--input` without a method mean POST, as gh does. Short flags are
  ungrouped the way gh's flag parser (pflag) reads them (`-iX DELETE`, `-iXPUT`, `-iX=PUT`, `-iH 'h: v'`,
  `-iF k=v`, `-iq .x`), so a grouped method is seen and the value after a grouped `-H`/`-F`/`-q` is not taken
  for the endpoint. Denied: deleting the
  repository (`DELETE repos/{o}/{r}`); deleting any ref (`DELETE …/git/refs/…`); updating or creating a ref with
  `force=true` or on `heads/main`; `POST …/merges` into `main` (or with a base that is missing or computed);
  merging a pull request (`…/pulls/N/merge`, with or without a query string); any write to a pull request's
  auto-merge (`…/pulls/N/ccr/auto_merge`, a route of the session's GitHub proxy, or `…/pulls/N/auto_merge`; also
  `…/pulls/N/ccr/$X`), which would merge it once Verify passes, without the gate; any write to
  `…/branches/main/…` (protection, rename); any write to repository or organization rulesets; and the GraphQL
  mutations `mergePullRequest`, `mergeBranch`, `enablePullRequestAutoMerge`, `enqueuePullRequest`, `deleteRef`,
  `updateRef(s)`, `deleteRepository`, the ruleset mutations and the branch-protection-rule mutations. The
  repository's numeric form (`repositories/{id}/…`) is matched like `repos/{o}/{r}/…`. The GraphQL
  endpoint is recognised in every spelling (`graphql`, `/graphql`, `https://api.github.com/graphql`, GHES
  `api/graphql`, percent-escaped, with a query string, which is searched for mutations too). A GraphQL
  query computed at run time or read from a file (`-F query=@file`, `--input`) is denied; so is a field value
  read from a file (`-F base=@file`). Endpoints are percent-decoded repeatedly until nothing changes before
  they are matched (`%25252525256D` is `m`), the scheme is matched in any case (`HTTPS://…`), and `.`/`..`
  segments are resolved (`x/../graphql` is the GraphQL endpoint); a write whose endpoint has a malformed escape
  (`%6`, `%zz`), nests escapes more than 64 levels deep or has `.`/`..` segments is denied. A run-time part of an endpoint (`"repos/o/r/git/refs/heads/$B"`,
  `"$ENDPOINT"`, gh's `{branch}` placeholder) is tried with values that would complete a prohibited endpoint.
  A write to `pulls/$X`, or with a variable that can stand for the repository and more (`repos/o/$R`,
  `repositories/$R/merge`), is denied unless its method is `PATCH`, which edits a pull request or the repository's
  settings: the variable can hold `5/merge`. Not seen: a variable that ends the route itself before literal text
  (`pulls/$X/comments` with `5/merge?a=`), and `PATCH pulls/$X` with `5/ccr/auto_merge`.
  Allowed: every GET, creating and updating pull requests, issue and review comments and replies, review-thread
  resolution, GraphQL queries, fast-forward updates and creation of non-`main` branches.
- **`gh repo sync --force`** (also `--force=true`, or a run-time argument that could be `--force`) is denied: it
  hard-resets the destination branch, locally or on GitHub. `gh repo sync` without it only fast-forwards.
- **Branch-dependent pushes.** A bare `git push`, `HEAD`, `@`, or a refspec computed at run time is checked
  against the branch checked out in the repository the command targets **when the hook runs**, updated by every
  branch switch **earlier in the same command line**: `git checkout`/`git switch` (including `-b`/`-B`/`-c`/`-C`,
  `--orphan`, `-t origin/x`, `--detach`), `git symbolic-ref HEAD …`, `git branch -m`, `git rebase <upstream>
  <branch>`, `gh pr checkout`, and a write to `.git/HEAD`. Switches are tracked per repository (its git
  directory), so they persist across subshells, `bash -c` and `git -C`. After `&&` the new branch replaces the
  old one; after `;`, `||` or a newline (the switch may have failed) both stay possible. `git checkout x` with a
  single argument that exists as a file keeps the earlier branch possible, and `git checkout -- file`,
  `git checkout <tree-ish> <paths>` and `-p` do not switch. A switch to a branch known only at run time
  (`git checkout -`, `@{-1}`, `"$B"`, `xargs git checkout`, `gh pr checkout N` without `-b`) makes a later
  branch-dependent push fail closed. A detached HEAD with a rebase or bisect in progress counts as the branch
  it returns to. The target follows `cd`, `pushd`, `git -C`, `--git-dir`, `--work-tree`,
  `GIT_DIR`/`GIT_WORK_TREE`, `env -C` and `cd "$(git rev-parse --show-toplevel)"`. If the target or its branch
  cannot be determined, the push is denied. Inside compound commands, each `if`/`elif`/`else` branch and each
  `case` arm starts from the state it would start from, and afterwards every directory, branch and variable
  value any of them may leave stays possible (a variable the alternatives set differently becomes a run-time
  value). A loop runs to a fixed point: each pass starts from every state an earlier iteration may leave, a
  variable a pass changes becomes a run-time value (an assignment that always runs in the body, not after `&&`
  or `||`, sets it again), directories and branches are followed as sets and become unknown when they keep
  growing (the directories then collapse to one unknown directory, and the files the line writes are capped,
  so the analysis always ends: `for d in a b; do cd $d && npm run build > build.log; cd ..; done` is decided in
  milliseconds), and passes repeat until one adds nothing new; the state at a `break`, `continue` or `return`
  counts as a place the loop or function may end or go on from. So `for i in 1 2; do git push; git checkout main; done`
  is denied, so is a value that reaches `main` only on a third iteration (`A=$B; B=main`), and
  `for b in claude/a claude/b; do git checkout $b; done; git push` is allowed. A function body is checked where
  it is defined, on a copy of the state (what it would change, such as `unset B` or `git checkout main`, does
  not apply until it is called), and again at every call, in the state at the call
  (`f() { git push; }; git checkout main && f` is denied); a quoted command name computed at run time (`"$F"`)
  may call any function defined so far, so every one is checked there; a function that calls itself is denied.
  A function is looked up by the whole command word: bash lets a function name hold a `/` (`./run() { …; }`,
  `function a/b { …; }`), and `./run` then calls that function, not the file (`B=x; ./run() { B=main; }; ./run;
  git push origin "$B"` is denied).
  Such a name may also be `git` or `gh` (checked as both, with the rules for run-time options: `"$G" api -i$X …`
  is denied like `gh api -i$X …`) or a wrapper (`"$X" git push --force …` is checked from `git` on). Bash runs
  `command_not_found_handle` by itself for any command it cannot find, which the guard cannot tell apart, so a
  line that defines it is denied, and so is a shell function passed in the environment
  (`env 'BASH_FUNC_f%%=() { …; }' bash -c f`).
  `unset NAME` and a `for` loop variable change a variable for certain only when the command always
  runs. After `&&` or `||`, in a pipeline or in the background (a subshell), or inside a function or compound
  command that runs only conditionally, the old value stays possible, so the variable becomes a run-time value
  (`F=--force; test -e x && unset F; git push $F …` and `B=main; false && for B in x; do :; done; git push origin
  $B` are denied). `unset -f` removes functions only, and `unset "$X"` may remove any variable. An operand that
  is not a variable name (`unset F=x`, `'F x'`, `F.x`, `F/`) is an error that unsets nothing. A readonly variable
  (`readonly`, `declare`/`typeset`/`local -r`) may keep its value through `unset` and a `for` loop over it.
  `coproc CMD` runs CMD in a subshell, and a program (`env`, `nohup`, `sudo`, `xargs`, `nice`, `timeout`,
  `exec` …) cannot run a shell builtin, so `env unset F`, `nohup cd x` or `nice export B=x` change nothing in the
  shell; only `command`, `builtin` and the `time` keyword run one. `time` is the keyword only as the unquoted first
  word of a command with no prefix assignment and no redirection before it, followed by at most one unquoted
  `-p` (and then `--`): `\time`, `"time"`, `X=1 time`, `>/dev/null time`, `command time` and `time -f x` run the
  `time` program, and `time "-p" cmd` or `time -p -p cmd` run the command `-p`, so `\time unset B` or
  `>/dev/null time unset B` leaves `B` as it was. After the keyword (and its `-p` / `--`) bash reads a pipeline
  again, so a further unquoted `time` or `!` there is the keyword too (`time time …`, `time -p -- time …`,
  `time time ! …`). The keyword's command is read as if those words were not there: `time B=main` (also
  `time -p B=main` and `time time B=main`) assigns `B` in this shell, and `time B=x cmd` gives `cmd` a prefix
  assignment. Only bash is sure to have the keyword: `sh` (dash here, which has none) runs the `time` program, and
  so does bash in POSIX mode when the next word starts with `-` (`time -p unset B`). So a `time` in a script that
  bash does not run for certain (`sh -c`, `dash -c`, `su -c`, a git alias, `xargs`/`find -exec`/`watch` …, which
  may use another shell), and a `time` followed by a word that starts with `-` while the line may be in POSIX
  mode (see below), is read both ways: as the keyword and as the program, whose arguments (`!` among them:
  `time ! unset B` in dash runs a program called `!`) run nothing in this shell. The state after it is the union
  of the two readings, so `sh -c 'B=main; time unset B; git push origin "${B:-claude/x}"'` and
  `set -o posix; B=main; time -p unset B; git push origin "${B:-claude/x}"` are denied (`B` may still be `main`),
  while `bash -c 'B=main; time unset B; …'` and `bash --posix -c 'B=main; time unset B; …'` (no `-`) read only the
  keyword. Where `time` may be the program, `time` before a compound command (`sh -c 'time { …; }'`, `time if
  …`, `time ! { …; }`, and `time -p { …; }` in POSIX mode) is denied: the program takes the words up to the first
  `;` or newline and the commands after them run in this shell unchecked. `eval` under a program (`nohup eval
  '…'`, `timeout 5 eval '…'`) cannot
  run at all: its script is still checked, but what it would change here (`unset B`, a `for` loop) does not
  happen. A prefix assignment on `eval` (also `command eval`) or on a function call stays in effect while the
  script or body runs, as in bash: `X='a-main'; IFS=- eval 'git push origin claude/x$X'` and `X='a-main'; f() {
  git push origin claude/x$X; }; IFS=- f` split at `-` and are denied. In POSIX mode (`sh`/`dash` and the other
  shells but bash, `bash --posix`/`-o posix`, bash started with argv[0] `sh` or `-sh` (`exec -a sh bash …`, `env
  -a sh bash …`; any argv[0] other than `bash`/`rbash`, or one computed at run time, counts too), `set -o posix`,
  `POSIXLY_CORRECT` set, or `posix` in an exported `SHELLOPTS`) a prefix assignment on a special builtin (`:`,
  `eval`, `export`, `set`, `.` …) or on a command name known only at run time stays after it, so `sh -c 'B=claude/x; B=main :; git push origin "$B"'` is
  denied (the variable becomes a run-time value). `set -k` / `set -o keyword` (also `bash -k`, a run-time
  `set` option, or `keyword` in an exported `SHELLOPTS`) makes every later `NAME=value` argument an assignment to
  the command's environment: such an argument after it is denied (`set -k; git push origin HEAD GIT_DIR=…`).
  The positional parameters
  follow `set -- …`, `set ARG…` and `shift` (they become run-time values) and a function call's arguments (`$1`
  in the body is the call's first argument). `${X:=word}` and `${X=word}` also assign `word` to `X` when `X` is
  unset (or, with `:`, empty), so `B=; : ${B:=main}; git push origin "$B"` is denied; so do the indirect
  `${!N:=word}` (to the variable `N` names; denied when `N` is only known at run time) and `${A[i]:=word}` (`A`
  then holds a run-time value). A `select` variable comes from a reply read at run time
  (empty for an invalid one) and keeps its old value at end of input: it is a run-time value. Namerefs
  (`declare`/`typeset`/`local -n r=B`, where `$r` reads and assigns `B`) are not modelled and are denied, and so
  is a `declare`/`typeset`/`local` option computed at run time (it may be `-n`); a run-time operand
  (`declare $V`, `export "$V"` with `V=B=main`) may assign any variable, which then holds a run-time value.
  An element assignment given to a declaration builtin (`declare B[0]=main`, `typeset`, `local B[$i]+=x`) makes
  the array's value (`$B`, which is `${B[0]}`) a run-time value, its attributes kept, and its subscript is checked.
  The builtins that assign the variables they name from input or a format (`read`, `mapfile`/`readarray`,
  `printf -v`, `getopts`, `let`, and `wait -p NAME`, which unsets `NAME` and then may assign it a job id) make
  those variables run-time values (`B=claude/x; wait -p B; git push origin "${B-main}"` is denied). Their options are parsed as the builtin
  parses them, with a value attached to its letter or in the next word, up to `--` or the first operand: `read
  -a NAME` / `-aNAME` / `-raNAME` and `printf -v NAME` / `-vNAME` name the variable assigned (so `B=x; printf
  -vB '%.2sin' ma-; git push origin "$B"` and `A=x; read -aA <<< main; git push origin "$A"` are denied), the
  other value options (`read -d -i -n -N -p -t -u`, `mapfile -d -n -O -s -u -C -c`) take a value that names
  nothing, `wait -p NAME` / `-pNAME` names the variable assigned, every `read` operand, the first `mapfile` operand and the second `getopts` operand name a variable
  (`REPLY`, `MAPFILE`, `OPTARG` and `OPTIND` too), and `printf -- -vB` prints `-vB`. A subscript in such a name
  (also an attached one, `printf -v'A[…]'`) is checked like the others. A variable name known only at run time
  (`read "$N"`, `printf -v"$N"`, `wait -p "$N"`), a run-time word where an option may stand and that may start
  with `-` (`printf "$FMT" …`, `read "$O"`, `wait "$PID"`: a leading run-time part or wildcard, or a literal `-`;
  it may be `-vNAME`, `-aNAME` or `-pNAME`) and an unquoted run-time option value (`read -p $P`: it may be several
  words) may assign any variable, an element of `BASH_CMDS` or `BASH_ALIASES` among them (`printf -v "$N" /usr/bin/git` with
  `N='BASH_CMDS[ls]'` makes `ls` run git): they are denied. A `let` expression with a run-time part (`let "$E"`:
  the text is evaluated after expansion and may assign any variable, though only a number) makes every variable,
  `HOME` and `IFS` included, a run-time value. A run-time word that cannot start with `-` ends the options:
  `printf "Total: $n\n"` and `printf "Built at $(date)\n"` (a literal start) and `printf "$B"` with a
  ref-printing `B` are the format, and a number (`$!`, `$?`, `$((…))`, or a variable assigned only one, such as
  `pid=$!`) is never an option that names a variable (`wait $!`, `wait "$pid"` are allowed). `getopts` takes no
  options, so a run-time optstring names no variable (`getopts "$OPTSPEC" opt` is allowed; since that word may be
  `--`, the word after the next one counts as a name too, so `getopts "$S" opt "$@"` is denied). A `{NAME}<file` /
  `{NAME}>&-` redirection assigns `NAME` a descriptor number, so `exec {fd}<f; read -u $fd line` is allowed. `printf`'s only
  option is `-v NAME` / `-vNAME`, and a name (or `NAME[subscript]`) ends in a name character or `]`, so a format
  whose literal end no name can end in (`printf "${GREEN}ok${RESET}\n"`) is the format too.
  `env "NAME=$x"` assigns a run-time value; an `env` option computed at run time (it may be `-S`) is denied, and
  so is an `env -S` string with a backslash or `$` (`env -S` decodes `\_` as a word break, `\c`, `\t`, `${VAR}`
  … itself: `env -S 'git\_push\_origin\_main'` runs `git push origin main`).
  An `env` or `sudo` operand `BASH_FUNC_NAME%%=…` (a shell function passed to a bash the command runs) is denied,
  also when it holds a run-time part (`"BASH_FUNC_f%%=() { …; }$E"`), whatever the function's name: bash imports
  names that are not identifiers too, so `"BASH_FUNC_a-b$E%%=() { …; }"` and `"BASH_FUNC_a.b$E%%=…"` are denied,
  as is any operand whose literal text before its first run-time part starts with `BASH_FUNC_`. An operand with
  a file-name pattern is a run-time operand too, each wildcard a run-time part: pathname expansion may give it a
  file's name (`env ?ASH_FUNC_f%%=* bash -c f` with a file called `BASH_FUNC_f%%=() { … }` passes that
  function), so `env`, `env -i`, `env --` and `sudo` with such an operand before a command that runs anything
  are denied, and `env BASH_FUNC_* …` is denied by its literal start. `env` and `sudo`
  take every operand holding a `=` as an assignment, so a run-time operand without a literal `=` before its
  first run-time part (`env A=1 "$X" cmd`, `env "BASH_F$E" …`, `env "./a-b$E" cmd`), whatever characters its
  literal text has, may be an assignment (a `BASH_FUNC_` function, `GIT_DIR` …) for the command after it: that
  command must be one that runs nothing else (`echo`, `test`, `ls` …), else it is denied.
  A `trap` action (`trap '…' EXIT`, `ERR`, `DEBUG`, `RETURN`, any other signal, or a function: `trap f EXIT`)
  runs later than the `trap` command, in the state the shell is in then. It is checked when it is set and again
  after every later command of that shell and its subshells (EXIT can also run after any command, through
  `exit`, `set -e` or a signal), and what it may change (`trap 'git checkout main' DEBUG`) applies to the
  commands after it. So `trap 'git push origin HEAD' EXIT; git checkout main` is denied.
  A trap set inside a function body counts from the first place the function may be called: any call,
  including one in a loop, a branch, another function or a trap action, through a shell alias (`alias g=f; g`,
  `eval g`), and a call through a command name or script only known at run time (`"$F"`, `eval`). A file
  sourced into the shell (`source FILE`, `. FILE`, whatever the file) may call any function defined so far,
  and a script or program run as a new process (`./x.sh`, `bash x.sh`, `python3 x.py`, `nohup ./x.sh`, any
  command other than a few builtins and file utilities) may call any exported one (`export -f`,
  `declare`/`typeset -fx`, `set -a`/`set -o allexport`, `bash -a`; a run-time operand of `export`/`declare`
  may export any function): each such function counts as called there. A function that is never called sets
  no trap, so `f() { trap 'git push origin HEAD' EXIT; }; git checkout main` is allowed and
  `f() { trap 'git push origin HEAD' EXIT; }; f; git checkout main`, `…; source ./x.sh; git checkout main` and
  `…; export -f f; git checkout main; ./x.sh` are denied. A trap set in a subshell or shell that may still be
  running when the next commands run (`( … ) &`, `( … ) | …`, `coproc`, `<(…)`/`>(…)`, `bash -c '…' &`) fires
  when that process ends, so it is also checked after every later command of the line, in that process's
  state: `(f) & git checkout main`, `coproc f; git checkout main` and `bash -c f & git checkout main` are
  denied. This holds also when the parent (or an enclosing subshell) already set the same action, which the
  subshell inherits: `T; (T; cd B) & git -C B checkout main` with `T` = `trap 'git push origin HEAD' EXIT` is
  denied (GF-0048).
  A command that runs in the background (`cmd &`, and every command of an and-or list that ends in `&`:
  `a && b &`), in a pipeline (whose commands run at the same time), a coprocess or a process substitution may
  run its commands, and fire the traps it sets, after any later command of the line. It is checked where it
  stands and again after every later command, from the state it started in (its directories and variables)
  with the branches as the line leaves them, wherever it is: in a subshell, a command substitution, a nested
  shell or a function (`git push origin HEAD & git checkout main`, `(f &); git checkout main`,
  `bash -c 'f &'; git checkout main`, `{ (trap '…' EXIT; sleep 5); } & git checkout main` and
  `git push origin HEAD | git checkout main` are denied). The earlier commands of a pipeline that is not in
  the background are checked again once after its last command.
  A shell alias (`alias g='git push origin'`) is checked where it is defined and again wherever a command word
  names it (also inside `eval`, and the next word when its value ends in a blank), with its value put in place
  of the word as bash does: `alias g='git push origin'; eval g --force x` is denied.
  `cd` without an operand and `~` use `HOME` as the command line sets it (`HOME=/x; cd`, `HOME=/x cd`, and in
  a nested `bash -c`, since `HOME` comes from the environment and stays exported). A
  relative `cd`/`pushd` operand that does not start with `./` or `../` makes the directory unknown when
  `CDPATH` is set in the command line or in the hook's environment, because bash searches `CDPATH` first;
  `pushd` without an operand (which swaps directories) makes it unknown too.
  `git worktree add <path> [<branch>]` (with `-b`/`-B`, a commit-ish, or the new branch named after the
  directory) counts as a switch in a repository the guard cannot identify, so a later bare push in the same
  command line, `git -C <path> push` included, is checked against that branch.
- **Push destination configuration.** A bare push is denied when git resolves its destination (`@{push}`) to a
  remote `main`, and when earlier in the same command line `push.default` was set to `upstream`, `tracking` or
  `simple`, or an upstream that may be `main` was set (`git branch -u origin/main`,
  `--set-upstream-to=origin/main`, `git config branch.<b>.merge refs/heads/main`,
  `git checkout -b x origin/main`).
- **Compound commands.** The parser reads `if`/`elif`/`else`/`fi`, `while`/`until … do … done`,
  `for NAME in WORDS`, `for ((…))`, `select`, `case WORD in PATTERN) … ;; esac` (with `;&` and `;;&`),
  `{ …; }`, `[[ … ]]`, `(( … ))`, `!` and `time` as structure, wherever they are nested. Every command inside
  them (conditions, bodies, `case` arms) is checked exactly like a top-level command, and so is every
  substitution in a `for` word list, a `case` word or pattern, a `[[ … ]]` operand or an arithmetic expression.
  Reserved words are recognised only where the shell recognises them (`echo done` and `git commit -m fi` are
  ordinary arguments). The standard input of a compound command or subshell (a pipe, here-string or
  here-document) reaches the commands inside it, and the standard input of `bash -c '…'` reaches its script:
  `… | while read l; do bash; done` and `echo … | bash -c bash` are scripts fed to a shell. A `for` variable
  over literal words takes each word in turn; over a list computed at run time (`$(…)`, `"$@"`, or a word with a
  file-name pattern, which takes the names of the files it matches: `for f in -*` with a file called `-vB`,
  `for g in gi[t]`, `for b in --f*`) it is a run-time value, ref-safe only when the list is a single ref-printing substitution such as
  `"$(git branch --show-current)"`. Bash runs a `$(…)` or backtick inside an array subscript whenever it
  evaluates one: in `(( ))`, `$(( ))`, `for ((…))`, `let`, `[[ x -eq y ]]`, `${a[x]}`, and in the names given
  to `[[ -v ]]`, `test -v`, `unset`, `declare`, `printf -v`, `read`, … and `a[x]=v`. `NAME[subscript]=value` and
  `NAME[subscript]+=value` (an unquoted `NAME`, its brackets balanced, quotes and expansions in the subscript
  allowed) are assignment words, as in bash, not a command name with a file-name pattern: `A[0]=x`, `arr[1]=foo`,
  `A[$i]+=x` and `X=1 A[0]=x echo hi` are allowed, and the array's value (`$A`, which is `${A[0]}`) becomes a
  run-time value. Their subscript is checked like the others, and `BASH_CMDS[ls]=…` and `BASH_ALIASES[g]=…` are
  denied (see below). Only bash has arrays: in a script another shell may run (`sh -c`, `dash -c`, `su -c`, a git
  alias, `xargs`/`find -exec` …) such a word is the command name, pathname-expanded (dash runs `A[0]=/usr/bin/git
  …` as a file called `A0=/usr/bin/git`), and it is denied as a command name with a file-name pattern.
  Such subscripts, also in
  the known value of a variable named there (followed from variable to variable), are scanned like shell text
  the guard cannot parse (rule 7), so `x='a[$(git push --force …)]'; (( x ))` is denied. An array subscript in an
  assignment target or a variable name (`A[x]=v`, `declare A[x]=v`, `printf -v 'A[x]'`, `read 'A[x]'`, `unset
  'A[x]'`, `[[ -v A[x] ]]`, `let 'A[x]=…'`) that assigns a variable (`=`, `+=` and the other `op=`, `++`, `--`;
  `<=` and `>=` count too) is denied, since bash evaluates it as arithmetic: `A[IFS=1]=x`, `A[IFS++]=x` and
  `A[++IFS]=x` would make `IFS` a digit and split `main1` into `main`. A word in command position (or after
  assignment words) that starts with `NAME[` and holds a blank or one of `< > | & ; ( )` before its closing `]` is
  denied outright: bash reads it up to the matching `]` as one assignment word and evaluates the subscript
  (`A[IFS<<=1]=x`, `A[IFS|=1]=x`, `A[IFS = 1]=x`, `A[ IFS=1 ]=x`), while the guard would end the word at that
  character. So is any arithmetic (also `(( ))`,
  `$(( ))`, `${A[i]}`, `[[ x -eq y ]]`) that names a variable whose known value assigns (`i='IFS=1'; A[i]=x`,
  `i='IFS=1'; (( i ))`), and arithmetic that names `BASH_CMDS` or `BASH_ALIASES` and assigns (`(( BASH_CMDS[ls]=1
  ))`). The variables that the literal text of `$(( ))` and `${A[…]}` assigns (`$(( IFS=1 ))`) become run-time
  values, as for `(( ))`. Arithmetic that only reads a value known at run time (`n=$(wc -l < f); (( n > 0 ))`,
  `$((count + 1))`, `((i++))` in a loop, `M[$k]=v` with `k` read at run time) changes nothing else the guard
  knows, so `git push origin $BR` with `BR=claude/feature-2` after it is allowed; that such a value could hold an
  assignment is a known limitation (see "Array subscripts with run-time values").
- **Everything that runs.** The hook checks commands inside `$(…)`, backticks, `<(…)`/`>(…)`, subshells, the
  compound commands above, function bodies (both `f() { …; }` and `function f { …; }`), `bash -c`, `eval`,
  `su -c`/`-lc` (every `-c`/`--command` script, also one after the user, and `su USER -- -c '…'`, all as a
  POSIX shell; an unquoted run-time operand of `su`/`runuser` is denied, since it may hold `-c` and a script),
  `script -qc`, `flock -c`, `runuser -u USER -- cmd`, `at`/`batch` jobs, and wrappers (`env`,
  `sudo`, `timeout`, `nice`, `nohup`, `stdbuf`, `xargs`, `find -exec`, `watch`, `parallel`, `tmux`, `screen`).
  Package runners that run a shell script are treated like `bash -c`: `npx -c`/`--call`, `npm exec -c`/`--call`
  (also `npm x`), `pnpm dlx|exec -c`/`--shell-mode`, `yarn dlx -c` and `yarn exec`. TypeScript and other
  JavaScript runners (`tsx`, `ts-node`, `vite-node`, `esno`, `deno eval`, `bun -e`) are interpreters like `node`.
  Dashed git binaries (`git-push`, `/usr/lib/git-core/git-push`, `"$(git --exec-path)/git-push"`,
  `git-filter-repo`) are checked as `git <subcommand>`. It also checks git aliases (`-c alias.*`,
  `git config alias.*`, alias chains up to 8 deep, with the alias's own arguments appended as git does), git
  configuration values that git runs as commands (`core.pager`, `core.sshCommand`, `diff.external`, …),
  `GIT_EDITOR`/`GIT_PAGER`/…, and the commands run by `git submodule foreach`, `git rebase -x/--exec`,
  `git bisect run` and `git difftool -x/--extcmd`. `git send-pack` and `git http-push` get the same refspec and
  force checks as `git push`.
- **Command names computed at run time.** A quoted run-time command name (`"$X" args…`, `"$G" api …`) may be any
  builtin or program. Besides `git`, `gh`, a wrapper (the line is re-analysed from every later word that can run
  a command) and any function defined so far, it is checked as each of: `eval` and `source` (the arguments are a
  script), `trap` and `mapfile -C` (an argument is an action), `alias`, `command`/`builtin`, `cd`/`pushd`/`popd`
  (and `command cd`), the builtins that assign, unset or declare the variables their arguments name
  (`declare B=main`, `typeset`, `local`, `printf -v B …`, `read B`, `wait -p B`, `unset B` …; these readings apply
  when an argument may name a variable: a `NAME`, `NAME=…` or `NAME[…]` word, an option with an attached name such
  as `-vB`, `-raA` or `-pB`, or a word computed at run time), `set`/`shift` (`"$X" -k` may
  be `set -k`), `shopt` (`"$X" -os keyword` may be `shopt -o -s keyword`), `hash` (`"$X" -p /usr/bin/git ls` may
  be `hash -p`, denied), a shell
  (`sh -c '…'`, a script on standard input), the interpreters (`python -c`, `node -e`, `perl`, `ruby`, `php`,
  `awk`), the runners that build the command they run from input or `{}` (`xargs`, `find -exec`, `parallel`:
  `echo in | "$X" -I{} git push origin ma{}` is denied like the `xargs` form), `env` (`-S`) and `su -c`; every argument is
  also checked as a script run in this shell. A deny in any reading is final, and the state after the command is
  the union of what the readings may leave (so the directory may be unknown, and a variable an argument names
  holds a run-time value), unless the name is run by a program (`nohup "$X" …`) or is a path (`"$ROOT/x.sh"`),
  neither of which can be a builtin. An
  unquoted run-time argument of such a name (`"$X" $Y`) may be a whole command line for `eval` and is denied; so
  is a quoted run-time argument, since `eval` of text computed at run time is (rule 1). `mapfile`/`readarray -C`
  callbacks are checked as scripts run in this shell, and `flock FILE -c '…'` like `bash -c`.
- **Completion builtins.** `compgen -C CMD` runs `CMD` as a command line (in a subshell; `complete -C` at
  completion time), so it is checked as a script there; `compgen -F f` calls `f` in this shell (a run-time `-F`
  may be any function), and `compgen -W LIST` expands its word list, command substitutions included. A run-time
  `-C` or `-W` value, a `-W` list that holds a command substitution or arithmetic (see "Prompt strings"), and a
  run-time word where an option may stand (`compgen "$O" '…' x`, `compgen -W 'a b' "$cur"`: it may be
  `-Ccommand`; after `--` it is an operand) are denied.
- **Prompt strings.** bash expands `PS4` as a prompt string before every command it traces (`set -x`,
  `set -o xtrace`, `bash -x`, `SHELLOPTS`, or a script that turns tracing on), and `${X@P}` expands `X`'s value
  the same way: command substitution and arithmetic in the value run. So `PS4` (set in the line, also as a
  prefix assignment or through `env`) and the value of `${X@P}` must not hold `$(…)`, `` `…` ``, `$((…))`,
  `$[…]`, a `${…}` other than `${NAME}` / `${NAME[N]}`, or a prompt escape `\NNN` (which can produce a `$`);
  a value known only at run time (`PS4=$(cat f)`, `read PS4`, `X=$(cat f); echo ${X@P}`) and `@P` on anything
  but a plain variable (`${A[@]@P}`, `${!N@P}`) are denied. `PS4='+ ${BASH_SOURCE}:${LINENO}: '` stays allowed.
- **Unknown wrappers.** For a command the hook does not model, it re-analyses the line from every later word that
  can run a command: a shell, `eval`, `env`, `sudo`/`su`/`runuser`/`doas`, `xargs`, `find`, `watch`, `script`,
  `flock`, `screen`, `tmux`, `unshare`, `strace`, `parallel`, an interpreter, or `git`/`gh`/`hub`. This covers
  cases such as `unshare -r sh -c '…'`, `docker exec c bash -c '…'` and `npx tsx -e '…'`.

## Fail-closed rules

Static analysis can never see through every obfuscation; one example is a base64-decoded script piped into a
shell. So the hook does not try to guess what dynamic constructs will do. It denies them, whatever their visible
content:

1. **Scripts computed at run time and then executed.** This covers `bash`/`sh`/`zsh`/… `-c` whose script contains
   a variable or command substitution; `eval` of anything that is not fully literal; a pipe, here-string,
   here-document or process substitution **into** a shell, `source`/`.` (including `/dev/stdin`) or `at`;
   `bash <(…)`, `source <(…)` and `. <(…)`; a shell startup file (`BASH_ENV`, `ENV` for an interactive shell,
   `--rcfile`/`--init-file`) computed at run time, given as a process substitution (`BASH_ENV=<(…) bash -c …`)
   or as standard input (`/dev/stdin`), or written earlier in the line (a fixed path on disk is treated like a
   script file); `env -S "$X"`; `trap "$X"`; `npx -c "$X"`; an unquoted `$VAR`,
   `$(…)`, `"$@"`, `"${@:N}"` or `"${ARR[@]}"` used as the command name; a quoted run-time command name with a
   run-time argument (`"$X" $Y`, `"$X" "$Y"`: it may be `eval`); and an unquoted wildcard in a word that names
   what runs, which the shell expands to file names: a command name (`/usr/bin/gi? …`), a git subcommand or
   global option (`git pus[h] …`, `git -[C] x …`), a gh command word (`gh pr merg[e]`, `gh repo delet?`), a
   gh api method, option name or write endpoint segment (`-X DELET?`, `--metho[d]`, `rep?s/o/r`,
   `graphq[l]`), and a word after a command runner the hook has no parser for that may match a command it
   follows (`strace -f gi[t] push …` is read as `git push …`). A **literal, fully static** script is
   still analysed recursively, so `bash -c 'git status'` and `bash -c 'npm test'` stay allowed.
2. **xargs, find -exec and parallel.** These are denied when they feed a shell `-c` without a literal script,
   when the script contains the replacement string (`{}`, `-I R`), when they put the git subcommand or command
   name in place at run time, or when they supply arguments to push, reset, clean or a similar command. Branch
   names they supply to `git checkout`/`switch`/`branch -m` count as unknown branches.
   `git branch --merged | xargs git branch -d` stays allowed, because the branch names it pipes in cannot be
   options.
3. **Interpreter code** (`node -e`, `tsx -e`, `ts-node -e`, `deno eval`, `bun -e`, `python -c` including option
   clusters such as `-Ic`/`-Bc`/`-uc`, `perl -e`, `ruby -e`, `php -r`, `awk` programs, `osascript -e`, or a
   program fed on stdin). Code computed at run time is denied, and so is a program piped into an interpreter. If
   the code can shell out or load code dynamically (`child_process`, `subprocess`, `os.system`, `system()`,
   backticks, `require(…)`, `__import__`, `eval`, `do script`, …), every such call must take only literal
   arguments, and each literal string (and each argv array, such as `execFileSync('git', ['push', …])`) is
   checked as a shell command. Concatenation, decoding or a variable in those arguments is denied. A program with
   no word that could reach a shell or load code (for example `console.log('…')`, `print('…')` or an awk
   pattern) only prints or matches its strings, so they are not scanned as commands.
4. **Run-time values in option or destination positions.** For push, reset, clean, branch and update-ref, an
   argument computed at run time that could start with `-` (such as `--force` or `--hard`) is denied. For
   `gh api`, a short-flag group with a run-time part (`-i$X`), and a run-time argument that may be an option
   (an unquoted `$X` that may split into words, or one followed by another endpoint candidate:
   `gh api $X repos/o/r`), are denied, since either may be `-X DELETE`. An unquoted run-time expansion may
   split into several words wherever it stands in a word, so a partly literal word counts too: it is checked
   as the words it may become, the literal text before the expansion going with the first and the text after
   it with the last (`git push origin claude/x$X` and `gh api repos/o/r$X` are denied, since `X=' --force'` or
   `X=' -XDELETE'` adds an option). Such an expansion among the operands of `git checkout`/`switch`/
   `symbolic-ref`/`rebase`/`worktree add` may also be no word or several, so the branch they leave counts as
   unknown. An unquoted run-time expansion that an option parser would take as one option value or operand
   before the command (`git -C $X status`, `git -c $X …`, `--git-dir`/`--work-tree`/`--namespace $X`,
   `timeout $X cmd`, `nice -n $X`, `env -u $X`, `sudo -u $X`, `xargs -n $X`, `exec -a $X`, `flock $X cmd`,
   `watch -n $X`, `bash $X`, `python3 $X`, `npx $X`, `git push --repo $X`, any unquoted run-time argument of
   `find` or of a command runner the hook has no parser for, such as `chroot`, `strace` or `unshare`) is denied,
   and so is an unquoted file-name pattern in those positions (`git -C pu* status`, `nice -n 1* cmd`), which
   expands to as many words as it matches:
   it may be several words, or none, and shift the command that runs (`X='. push --force origin main'; git -C $X
   status` runs `git push`). The quoted form (`git -C "$X" status`, `timeout "$X" cmd`) stays allowed. Exceptions
   that stay allowed: `"$(git branch --show-current)"` and similar ref-printing substitutions; a variable
   assigned exactly such a substitution (`B=$(git branch --show-current); git push -u origin "$B"`) as long as
   it is not reassigned, `read`, `printf -v`'d, `let`-assigned, assigned in an arithmetic expression or exposed
   to a `source`d file; and a `for` loop over literal words, whose values are known. A push refspec `src:dst` whose destination is computed at run
   time is denied. For `${X:-word}`, `${X:=word}`, `${X-word}` and `${X:+word}`, the literal word counts as a
   possible value, so `git push origin ${UNSET:-main}` is denied. A push refspec with an unquoted wildcard
   (`ma[i]n`, `ma?n`, `claude/*`) is denied: the shell may expand it to a file name (a file called `main`), and
   git reads `*` as a pattern refspec. A variable assigned two different values (for
   example in `cond && X=…`) counts as unknown.
5. **Git configuration that cannot be known.** `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n` and
   `GIT_CONFIG_PARAMETERS` are read like `-c` entries. A key or value computed at run time, an unreadable or
   computed `GIT_CONFIG_GLOBAL`/`GIT_CONFIG_SYSTEM` file, and `include.path` are all denied when they could
   matter: for a push, for `git clean` without `-n`, or for a subcommand that is not built in and so may be an
   alias. An alias chain longer than 8 is denied. Enabling the `ext::` transport, or using an `ext::` remote, is
   denied.
6. **Scripts written earlier in the same command.** A file written by `>`, `>>` or `tee` earlier in the same
   command line and then run (as a script, a program file, `source`, `at -f` or `./file`) is denied.
7. **Shell text that cannot be parsed.** Examples are unbalanced quotes, an unterminated compound command
   (`if …; then …` without `fi`), extended-glob `case` patterns (`@(a|b))`), `coproc { …; }`, a word after
   `]]` or `}`, and `;;` outside a `case` arm. Such text is denied when it names git
   `push`/`reset`/`clean`/`branch`/`config`/`rebase`/… (or a dashed `git-push`, …) or gh
   `merge`/`delete`/`api`/`alias`/`sync`. The literal text of an arithmetic command (`(( … ))`, `for ((…))`) is
   scanned the same way, in case the shell reads it as a command.
8. **Analysis that does not fit the hook's time limit.** A command whose loops would need more than 1024
   checking passes, that calls shell functions more than 256 times, sets more than 64 trap actions, defines
   more than 64 aliases, or needs more than 200 000 evaluation steps or 4 s of analysis is denied. Claude Code
   runs a command whose PreToolUse hook times out (10 s) or crashes, so the check runs in two stages. First in
   the hook's own thread, under a hard 750 ms limit (V8 interrupts the analysis, loops and regular
   expressions included): this stage decides nearly every command. It hands the command to the second stage
   when it reaches that limit, when its heap grows by more than 256 MB, when a git call it makes would outlast
   the limit, or when its stack runs out. The second stage is a worker thread with a 1 GB heap and the full
   evaluation budget, under a 7 s watchdog counted from the start of the hook (the first stage's time
   included): when the worker has not decided by then, runs out of memory or stops without a decision, the
   command is denied; when it fails in another way, the fail-closed scan of rule 7 decides. No input can make
   the hook exceed its timeout. Past 256 written paths (or 256 file names) any file counts as written earlier
   in the line (rule 6). (`NEXORA_GUARD_FAST_MS`, `NEXORA_GUARD_BUDGET_MS` and `NEXORA_GUARD_WATCHDOG_MS` can
   only lower these limits; they exist for the tests of the fail-closed paths.)

Everyday honest commands remain allowed. Examples: `git commit -m "… git push --force …"`,
`git commit -F - <<'EOF' … EOF`, `git commit -m "$(cat <<'EOF' … EOF)"`, `echo`/`printf` of literal text that is
not piped into a shell, `grep` patterns, `node -e "console.log('… git push --force …')"`,
`git push -u origin "$(git branch --show-current)"`, `BRANCH=$(git branch --show-current); git push -u origin
"$BRANCH"`, `git checkout -b claude/x && git push -u origin HEAD`, `cd "$(git rev-parse --show-toplevel)" && git
push`, pushes of the current feature branch, `bash -c 'npm test'`, `npx -c 'npm test'`, `npx tsx src/cli.ts …`,
`gh api` reads, pull request and comment writes, and npm/npx/node scripts that do not shell out to git.

## Frozen after PR #2 (user decision 2026-12-20)

The user decided on 2026-12-20 to freeze the hook (`scripts/hooks/guard-git.mjs`) after PR #2: for `main`, the
GitHub ruleset (layer 3) is the real boundary, and the hook is the convenience layer in front of it. From then on
the hook is changed only for:

- **regressions that deny honest commands**, and
- **bypasses of a rule the GitHub ruleset does not enforce**: raw merge commands (`gh pr merge`, the merge APIs and
  mutations, the MCP merge tool), destructive local git operations (`git reset --hard`, `git clean -f`, `git branch
  -D`, history rewrites, the operations under "Destructive local operations" above) and deleting data. (A
  force-push to a branch other than `main` is not covered by the ruleset either.)

Other shell-variant findings, such as one more spelling that reaches a push to `main` or a force-push of `main`,
which the ruleset rejects anyway, are not fixed in the hook. They are recorded as known limitations, here and in
the findings ledger with status `user-accepted` and `user-decision:` evidence. The last round before the freeze
(GUARD4) closed GF-0048 (a background trap with the same text as its parent's) and the round-3 final check's
defects: arithmetic assignments in array subscripts (an assigning subscript is denied, and so is a leading
`NAME[` word whose subscript holds a blank or one of `< > | & ; ( )`, which bash reads as one assignment word:
`A[IFS<<=1]=x`, `A[ IFS=1 ]=x`), the command and alias tables as loop or redirection variables, and the
over-denial of `getopts "$OPTSPEC"` and `read -u $fd`. Arithmetic that merely reads a value known only at run
time (`(( n > 0 ))` with `n=$(wc -l < f)`, `$((count + 1))`, `((i++))` loops, `A[$k]=v`) is treated as before
GUARD4: it does not make `IFS`, `HOME` or `CDPATH` run-time values, so `git push origin $BR` with
`BR=claude/feature-2` after it stays allowed (an earlier GUARD4 attempt denied it, a regression that was
removed).

Changed since, under the second exception: writes to a pull request's auto-merge route are denied (NX-AUD-087,
2026-12-22; see "GitHub API writes" above). It is a raw merge the ruleset does not stop: the repository allows
auto-merge, and the ruleset asks only for its two required checks and no approval. Layer 1 has a rule for it too
(`Bash(gh api *pulls/*/auto_merge*)`), which `check:policy` requires. Being a text pattern, that rule also denies a
read of the route, and a pull-request comment whose inline text names it (pass such a text with `-F body=@file`). That
the route works was not tried; it is known only from the proxy's own message. The same change makes every REST rule
apply to the repository's numeric form (`repositories/{id}/…`): until then only `…/pulls/N/merge` was denied in it,
so a wrapped auto-merge, a `DELETE` of the repository or of a ref, and a ruleset change were allowed. Whether the
proxy serves that form was not tried either. A second change of that day closes writes whose variable can hold the
pull request's number and `/merge` together, or the repository and the rest of the route (GF-0104).

Known limitations that remain at the freeze, besides the general ones below (programs and npm scripts the hook
does not inspect, `PATH`, remote execution, shell options, POSIX mode, prompt strings from the profile):

- Arithmetic that evaluates a value known only at run time (`i=$(…); (( i ))`, `A[$k]=v` with `k` read at run
  time) can assign a variable unseen if that value holds an assignment (`i=$(echo IFS=1); (( i )); git $X` makes
  `IFS` a digit and splits a known `X=reset1--hard` into `reset --hard`). This needs a contrived value, the agent
  does not write such commands, and it is accepted under the freeze (see "Array subscripts with run-time
  values"). The integer attribute (`declare -i n; n=$x`) is not followed either. Associative arrays are not
  told apart from indexed ones: a run-time key (`M[$k]=v` after `declare -A M`) is treated as arithmetic, and a
  literal key with `=`, `++` or `--` is denied.
- Trap actions, background jobs, aliases and functions are over-approximated (stricter than the shell), and
  `trap - EXIT` does not remove an action.
- The intended over-denials listed at the end of this file stay: write such commands with literal values, run a
  script file, or ask the user.
- **Destructive local git operations the hook does not deny** (checked against the hook in Stage I Part I P22,
  NX-AUD-006). P22 denies the forms that finding lists and their close spellings. The forms below stay allowed,
  because a rule against them would refuse honest commands, or because each is one more spelling or another command
  outside the finding, recorded here to keep the frozen hook's changes narrow (NEXORA-OP-1 §2.3). The list holds the
  forms found so far; it is not exhaustive. Listing them does not accept the risk: that decision is the user's
  ([PART-I.md](../roadmap/stage-1/PART-I.md), user actions).
  - Other pathspecs that match the whole tree, or nearly all of it, in `git checkout` and `git restore`: `:.`,
    `.*` and `..*` where the shell keeps `.` or `..` in their expansion (`sh`, bash before 5.2; quoted, they are also
    allowed, but git then matches only names that start with `.` or `..`), `':(glob)**'`, `?*` (quoted or not) and
    exclude-only pathspecs such as `':!README.md'` (everything except that file). They are further spellings of `.`. Denying every pattern would refuse `src/*` and `*.ts`.
  - The whole tree named as a directory, by its literal absolute path (`git checkout -- /path/to/repo`) or by a path
    that leads back to it (`git restore src/..`). The rules read only the path's text and do not look up where the
    work tree is; restoring a named directory (`src/`) stays allowed.
  - Paths known only at run time: `git checkout -- $P` (with `P` not set in the line; `P=.; git checkout -- $P` is
    denied), `echo . | xargs git checkout --` and `--pathspec-from-file=<file>`, and the same with `git restore`.
    The hook cannot tell `.` from a file name there, and denying them would refuse restoring a computed list of files
    (`git diff --name-only | xargs git checkout --`).
  - Options, subcommands and configuration known only at run time, for the commands P22 added: `git checkout $F`,
    `git switch $F`, `git restore $F`, `git stash $A`, `git reflog $A`, `git gc $A` (variable not set in the line),
    `echo -f | xargs git checkout`, `echo drop | xargs git stash` and `git -c "$X" gc`. The value may be `-f`, `drop`,
    `expire`, `--prune=now` or `gc.pruneExpire=now`. For checkout, switch and restore it is usually a branch or file
    name, and denying it would refuse `git checkout $B`; for stash, reflog and gc the check is left out to keep the
    frozen hook's changes narrow. (`git reset`, `git clean`, `git branch` and `git update-ref` do deny a run-time
    argument that could be an option.)
  - `-p`/`--patch` with the answers supplied on standard input (`yes | git checkout -p .`, `yes | git restore -p`,
    also from a file or here-string): it then discards every unstaged change without asking. The hook exempts `-p`
    because it normally asks about each hunk, and does not check where the answers come from.
  - Other git commands that overwrite or delete uncommitted work: `git read-tree --reset -u <tree>`,
    `git checkout-index -f -a`, `git rm -rf .` and `git reset --merge` (discards staged changes): other commands,
    outside the finding. `git worktree remove --force` is under "git worktree" below.
  - `git gc` with a very small age that is not zero (`--prune=1.second.ago`, or `gc.pruneExpire` or
    `gc.reflogExpire` with that value) or a run-time one (`--prune=$D`): no age separates an honest cleanup from a
    destructive one. `git maintenance run` also runs gc and obeys `gc.pruneExpire` and `gc.reflogExpire`, and is not
    checked, even with `-c gc.pruneExpire=now` or `-c gc.reflogExpire=now`; without such a setting it keeps git's
    default ages. (`git config gc.pruneExpire now` and `git config gc.reflogExpire now` are denied, also with a
    run-time value.)
  - `git prune`, which deletes unreachable objects of any age unless `--expire` is given, and `git reflog delete`,
    which removes single reflog entries: other commands, outside the finding.
  - `git checkout -B` and `git switch -C` (`--force-create`), which move an existing branch to another commit: they
    are an ordinary way to start or restart a feature branch. They keep uncommitted changes (without `-f`, which is
    denied).
  - Any of the forms in words the hook does not parse as a git command (a scan of such words, tried first, refused
    harmless code, prose and script arguments that hold a `.` or `-f`):
    - an argument list in interpreter code, also for a call the hook knows
      (`subprocess.run(["git", "checkout", "."])`, `execFileSync("git", ["restore", "."])`,
      `system("git", "stash", "drop")`; `["bash", "-c", "git checkout ."]` is denied);
    - a command string given by keyword after another keyword argument
      (`subprocess.run(shell=True, args="git checkout .")`; `subprocess.run(args="git checkout .", shell=True)` is
      denied);
    - a command string in several parts (`'git checkout ' '.'`, `spawnSync('git checkout', ['.'], { shell: true })`),
      in a call the hook does not know (python `invoke`, a renamed `execSync`, ruby `%x(…)`, awk `| getline`), or
      after a comment whose apostrophe makes the hook misread the program's strings;
    - a perl or ruby backtick command after a `/` in the same statement (the replacement of
      ``s/x/`git stash drop`/e``) or after a name `s`, `m` or `qr` in a spelling other than
      those above (a bare name that opens a list, as in ruby ``puts(s, `git stash drop`)``; `|k, *s|`, `|k, &m|`,
      `| s|`, `:s,`, perl `->m(1)`), and a command in code passed as a string (`eval`, python `exec`);
    - the arguments of a script the hook does not see into (`node run.mjs git checkout .`,
      `node run.mjs 'git stash drop'`);
    - shell text the hook cannot parse, and a command name known only at run time (`"$GIT" checkout .`, which may as
      well be `"$DOTNET" restore .`).
  - `-C` piped into `git branch` by xargs (`echo -C old new | xargs git branch`): the hook reads the feeding command
    as text, where `-C` is usually that command's own option, and denying it would refuse
    `git -C . branch --merged | xargs git branch -d`. `-D`, `-f` and `-M` piped in are denied.

  What protects against them is outside the hook. The agent's instructions (NEXORA-OP-1 §3) forbid destructive
  cleanup without explicit authorization, whatever its spelling, and require stopping an operation that could destroy
  existing work. Work committed before a risky operation survives the checkout and restore forms; uncommitted changes
  they overwrite are in no reflog. The branch's reflog keeps the old tip of a branch moved by `git checkout -B` or
  `git switch -C`, and gc and prune keep every object a reflog still names. This protection does not cover the old tip
  of a branch overwritten by `git branch -C` (it replaces that branch's reflog with a copy of the source's), an entry
  removed by `git reflog delete` or expired by gc, or an unreachable object no reflog names (a dropped stash).

## Known limitations

- **The server-side ruleset binds this account except through a pull request.** See the threat model: the admin
  bypass is `pull_request`, so an admin can still merge a PR into `main` without meeting the rules or edit the
  ruleset. For those two, the policy, layers 1–2 and the gated merge (which never merges a `blocked` PR) are the
  only barrier for the agent's own GitHub credentials.
- **The gated merge calls the merge API itself.** `npm run merge-pr` runs `gh api` from a program, which the hook
  does not inspect (like every npm script, see below). Its safety rests on its own conditions and tests, on
  `check:policy` keeping it in place, on its gate-integrity condition (the gate that runs must be `main`'s), and on
  GitHub's own refusal when the head moved. The hook normalizes `gh api` endpoints (percent-escapes, case, repeated
  slashes) and denies a non-GET pull-request endpoint with a run-time part after `pulls/<n>/`, so spellings such as
  `…/pulls/1/MERGE` or `…/pulls/1/merg$(printf e)` do not reach the merge API around the gate; a run-time pull
  number on its own (`-X PATCH repos/o/r/pulls/$N`) stays allowed. The gate does not run from the local tree:
  `npm run merge-pr` runs `scripts/merge-pr.mjs` (Node built-ins only), which fetches `refs/heads/main`, writes
  exactly that commit's tree into a fresh temporary directory, installs `main`'s lockfile there
  (`npm ci --include=dev --ignore-scripts`, so NODE_ENV=production or `omit=dev` cannot leave out `main`'s tsx) and
  runs `main`'s gate with `main`'s tsx, so neither the local tree's files nor the local `node_modules` are the code
  that judges and merges; the directory is removed afterwards. `npm ci` and the gate get the caller's environment
  without the variables that load code or change module resolution (`NODE_OPTIONS`, `NODE_PATH`,
  `TSX_TSCONFIG_PATH`, `ESBUILD_BINARY_PATH`, npm's `node-options`). `npm run` itself still looks one program up
  on the PATH it builds, whose first entries are the local `node_modules/.bin` (and every ancestor directory's) and
  npm's `node-gyp-bin`: it starts the script line with the first `sh` there, or with the program named by npm's
  `script-shell` setting. A dependency can link a bin named `sh` (or `git`, `gh`, `npm`, `node`) into the local
  `node_modules/.bin`, and a `sh` there runs instead of the wrapper, before any of the wrapper's checks: until the
  wrapper starts, the local `node_modules` still decides what runs. One check keeps such a bin out of `main`,
  `check:policy` (CI runs it twice, see below), comparing bin names as npm links them (npm-normalize-package-bin: `\` and `:` read as `/`, only the last segment
  kept, so `x/sh`, `a:node` and `y\git` link as sh, node and git; a string bin under the package's name;
  case-insensitively and without a Windows shim extension). `check:policy` refuses a lockfile
  (`package-lock.json`, `npm-shrinkwrap.json`) in which any package declares a bin linked as `sh`, `bash`, `node`,
  `npm`, `npx`, `git` or `gh`, and a local `node_modules/.bin` that holds one. It can only refuse them when it is
  not started through `npm run`: `npm run check:policy` (and `npm run verify`) is itself started by the first
  `sh` on npm's PATH and runs `node` from it, so a planted `sh` or `node` runs in its place and can exit 0. Nor
  does a check count that runs after such a bin could run: a bin installed by an earlier step that runs scripts
  (`npm ci` without `--ignore-scripts` starts dependencies' install scripts with that `sh`, and `npm run` starts
  every script with it) can hide itself, deleting itself and its lockfile entry, so a later check passes. Only a
  check before any such step counts. CI's verify job therefore starts, right after actions/checkout and
  actions/setup-node, with `node scripts/check-policy.mjs` run by the runner's node (the lockfile check needs no
  `node_modules`), then installs with `npm ci --ignore-scripts`, then runs
  `node scripts/check-policy.mjs` again over the installed `node_modules/.bin`, and only then `npm run` and every
  other step. `--ignore-scripts` keeps npm from running dependencies' `preinstall`, `install` and `postinstall`
  scripts, but not a git dependency's (or a packed directory dependency's) `prepare` script, nor a link target's
  (a `file:<dir>` dependency locked as a link, a workspace folder; with `install-links` false or true): npm 10
  (Node 22) prepares such a source whatever `ignore-scripts` says, so it could plant a bin between the two checks;
  npm 11 (Node 24 and 26) skips it, but the rule does not depend on the npm version. The first
  check therefore refuses every lockfile package that does not come from a registry tarball
  (`https://registry.npmjs.org/<name>/-/<file>.tgz` with an `integrity`) or a parent's bundle (`inBundle`, a plain
  version): git URLs, `github:` and other host shorthands, `file:` directories, links (`link: true`) and local
  package folders (link targets, workspaces), tarballs on other hosts and entries without `resolved` (npm would
  fetch them by their `version`) are refused, so the install runs no dependency's script. The rules on bins and on
  sources hold for every `package-lock.json` and `npm-shrinkwrap.json` of the tree, not only the root's: a template's
  lockfile under `templates/` is copied into a generated project and installed there (Stage II Part I, finding 120). A
  `package.json` (or `_package.json`) below the root may declare no script that npm runs by itself at an install
  (`prepare`, `postinstall` and the like); this repository's install does not read it, and a generated project is installed without package
  scripts ([ADR-0006](../architecture/adr/0006-project-isolation.md)). The scripts it runs by name, its other files and
  a lockfile stored under a name with another ending are not judged. `check:policy` refuses
  a `ci.yml` that does not keep this order or that gives those three steps anything but a name (an `if:`,
  `continue-on-error`, `env`, a `shell`). It also fails closed on settings that apply to every step: the workflow's
  top level may hold only `name`, `run-name`, `on`, `permissions`, `concurrency` and `jobs`, and the verify job only
  `name`, `runs-on`, `timeout-minutes`, `permissions` and `steps`, each a plain, unrepeated key in block layout (so
  no workflow- or job-level `env`, `defaults`, `container`, `if`, whatever its spelling), and `defaults`,
  `NODE_OPTIONS`, `NODE_PATH`, `BASH_ENV` and `PATH` may not appear as a key anywhere in the file, plain, quoted or
  in a flow mapping. Those rules come from reading `ci.yml` line by line with node's built-ins, which is all the
  first, pre-install check has. Once `node_modules` is installed (CI's second check, a local run), `check:policy`
  also parses `ci.yml` with the `yaml` package (GF-0050; before, one text regex accepted any line that read
  `run: node scripts/check-policy.mjs`, even inside another step's string or in a job that never runs): one YAML
  1.2 document without aliases, merge keys, directives, duplicate or non-string keys; the job `verify` reports the
  check branch protection requires, "Verify (lint, types, tests, policy, build)", and no other job, in `ci.yml`
  or any other file in `.github/workflows`, reports it or could: not by its name or id (compared
  case-insensitively), not by a name with an expression (`${{ … }}`, which GitHub evaluates), and not by a matrix
  (a job with a `strategy` reports "<name or id> (<matrix values>)"); the
  workflow and the job keep only the keys above; the job starts with actions/checkout and actions/setup-node
  steps (a `name`, `uses` and `with` only; each action at a version tag `vN`, `vN.N` or `vN.N.N`, not a commit
  SHA, which GitHub also resolves to a commit that exists only in a fork; and only the `with` inputs
  `fetch-depth` and `persist-credentials` for checkout and `node-version-file`, `node-version` and `cache` for
  setup-node, so no `ref`, `repository`, `path` or `token` makes the policy steps check another tree while the job
  reports the required check for the PR's head; `persist-credentials` only as a plain `false`, so the job token is
  not left in `.git/config` for the steps that run dependency code, never `true`, an expression or left out
  (left out, it is `true`); both readings check this), then the three steps
  in that order, each with only a `name` and a `run` (no `if`, `continue-on-error`, `env`, `shell`,
  `working-directory`). Both readings hold the job `ledger-evidence` to the same keys, setup steps and three steps.
  It runs the tests the ledger cites, most of the test files, at the same time as the verify job. As parsed, it must
  also be named "Graphify ledger evidence", set `fetch-depth: 0` on its checkout (in a shallow clone `check:ledger`
  only notes that it did not check the cited commits) and have exactly one step more, the last one:
  `run: npm run check:ledger`, with only a name. It is a required check since 2026-12-27, so GitHub blocks a head on
  which it failed or never ran, and the gated merge refuses one on which it failed, was cancelled or has not ended.
  `check:policy`, in the verify job, refuses a `ci.yml` without it or with a key that could skip it (`if`, `needs`),
  because GitHub counts a skipped job as passed and the gate does not refuse a skipped run by itself.
  As parsed, a job other than verify that sets only `name`, `runs-on`, `timeout-minutes`, `permissions`
  (at most `contents: read`) and `steps` (no `if`, `continue-on-error` or `env`) must also run `npm audit --include=dev --audit-level=high` as
  its last step, with only a name, after nothing but actions/checkout and actions/setup-node steps held to the same
  rules as the verify job's (version tag, allowed inputs only, `persist-credentials` set to `false`), so no other
  step can write `npm_config_registry` to `$GITHUB_ENV`, write an `.npmrc`, replace `package-lock.json` or check
  out another ref before the audit (the verify job audits production dependencies only, and tsx, a devDependency, runs the merge
  gate; it is kept out of the required check so an advisory published between two runs does not fail Verify, but
  the gated merge still refuses a head with a failed check). Both readings must pass.
  The parsed reading also requires the workflow's `permissions` block (at most `contents: read`; without it the jobs
  get the repository's default token) and the `pull_request` event without a filter (`types`, `branches`, `paths`),
  and refuses `pull_request_target`, whose runs get the base repository's token and secrets (NX-AUD-098).
  The parsed reading also requires the steps that give the check its meaning (Part I finding 004: before, the
  check stayed green with them removed): `run: npm run lint`, `run: npm run typecheck`, `run: npm test` and
  `run: npm run build`, each with only a `name` and that exact `run` (no `if`, `continue-on-error`, `env`,
  `shell`, `working-directory`, no `|| true`), and requires lint, typecheck, test, build and
  `run: npm run check:ledger -- --since origin/main` (the ledger compared with main's, Part I P25) as one
  block right after the second policy check, in that order, with no other step before or between them: a step allowed there, which could itself carry `if: always()` and `continue-on-error`, could undo them
  after the policy check had passed (`npm pkg set scripts.test='echo ok'`, `rm -rf tests`, or
  `npm_config_script_shell=/bin/true` written to `$GITHUB_ENV`, which makes every later `npm run` exit 0). Other
  steps (the CLI smoke test, the audit) may follow the block: a later step cannot turn a failed one green. Those
  two are not held in place: `check:policy` passes without the smoke test or the production audit step. And
  `check:policy` pins the `package.json` scripts they and
  `npm run verify` run to their exact bodies (`lint`, `typecheck`, `test`, `check:policy`, `check:ledger`,
  `build` and the `verify` composition, so an `echo` script, `vitest run --passWithNoTests` or a `verify` without
  `npm test` fails) and refuses a `pre<name>` or `post<name>` script for any of them, which npm would run around
  it. What those scripts check is decided by files beside them, so `check:policy` also refuses a project
  `.npmrc` at the root, tracked or not (its `script-shell=/bin/true` makes npm start every script with
  `/bin/true`, which exits 0; its `node-options` would load code into each), pins `vitest.config.ts`,
  `eslint.config.js`, `tsconfig.json` and `tsconfig.build.json` to their exact text (line endings normalized; they
  are code or decide what is checked, so `passWithNoTests` with an `include` that matches nothing, global ESLint
  `ignores`, a narrower `include` or `noCheck` would be a weakened script in config form), and refuses a config
  file the tools would read instead or as well: `vite.config.*` or another `vitest.config.*` at the root, and an
  `eslint.config.*` anywhere but the root `eslint.config.js` (ESLint looks a config up from each linted file's
  directory). It pins the `package.json` `name` too: with an `exports` field, a package's own files import it by
  its name before `node_modules`, so a package named `typescript-eslint` or `vitest` would hand a pinned config a
  file of the repository in place of the tool. The pinned ESLint configuration ignores `out/`, which holds client files
  and no code of this repository (finding 119), and does not ignore `templates/`. Changing the name, one of those
  scripts or one of those files on purpose means changing its pin in `scripts/check-policy.mjs` in the same PR. Known limitations of this rule: the
  source itself can still opt out of a check (`it.skip`, a test that asserts nothing, `/* eslint-disable */`, `// @ts-nocheck`,
  `// @ts-ignore`); npm configuration outside the repository (the runner's user and global npmrc) is not the PR's to change; and the
  tools' own code is pinned only by the lockfile and its integrity hashes. The full-diff review (NEXORA-OP-1
  §2.3) is what catches the first.
  Loading the `yaml` package runs its code with the check's access to the file system: a tampered one could
  delete a planted `node_modules/.bin/sh` or rewrite the lockfile, or misreport the parse. It is harmless only
  because it runs last, in a child process, after every other check has read what it reads (the scan of
  `node_modules/.bin`, the lockfiles, the secret scan, the line reading of `ci.yml`), so what it does then cannot
  change their result, and a misreported parse still meets the line reading; nothing else runs dependency code
  before that scan. It is taken only from the `node_modules` of the checkout that holds the script, and a
  `node_modules` without it fails the check. It is never run from a checkout that tracks a file under
  `node_modules` (or when git cannot say whether it does): such a `node_modules` is committed code, present even
  in CI's first check, before the install, where it could plant a fake `node` or `npm` for every later step
  through `$GITHUB_PATH`; the check then fails closed, and `check:policy` refuses any tracked file under
  `node_modules`, at any depth and in any letter case. So in a fresh checkout the first check runs node's
  built-ins only. The child also gets no GitHub Actions file-command variables (`GITHUB_ENV`, `GITHUB_PATH`,
  `GITHUB_OUTPUT`, `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`) and no `RUNNER_*` variable (`RUNNER_TEMP` holds those
  files). That only raises the bar and is no isolation: the child runs as the same user, the runner keeps the files
  at a predictable path (`_runner_file_commands` in its temp directory), so code that looks for them can still
  change every later step's environment and `PATH`, and the later steps (lint, tests, build) run dependency code
  anyway; what keeps the `yaml` package from changing a check's result is the order above. A `%YAML` or `%TAG`
  directive is refused also after a byte order mark (which the package skips), and again in the child from the
  directives the package read. A local `npm run verify` proves nothing about such a bin. Until 2026-12-20
  `main`'s gate also refused a lockfile change that changed which package provides such a tool, so that such a PR
  needed the user; that check went with the go-ahead (NEXORA-OP-1 §2.5), and what keeps such a bin out of `main` is
  `check:policy` in CI's required Verify check (the PR's own copy, run by the PR's own `ci.yml`: a PR that changes
  either is checked by its own versions, NEXORA-OP-1 §2.5), which covers only the tool names above (`sh`, `bash`, `node`,
  `npm`, `npx`, `git`, `gh`), not the provider of another tool a script runs (`tsx`, `tsc`, `eslint`, `vitest`).
  It does not cover a `node_modules` installed by hand or from another lockfile, an ancestor directory's
  `node_modules/.bin` or a local `script-shell`. Started directly, as `node scripts/merge-pr.mjs <n> [--head <sha>] [--dry-run]` from a shell
  whose PATH has no `node_modules/.bin` entry (on Windows, with an absolute node and not from `cmd.exe` in the
  checkout, see below), the same wrapper runs with no shell and no npm before it. Once the
  wrapper runs, no program is looked up on npm's PATH: the `merge-pr` script names the node that runs npm
  (`"$npm_node_execpath"`, not a `node` from PATH); the wrapper resolves `git` and `npm` to absolute paths on the
  caller's PATH without relative entries, entries with a `node_modules` component and entries in the local
  checkout, runs npm's JavaScript entry with its own node, runs the gate with its own node and gives every child
  (git, `npm ci`, the gate and the `gh` and `git` the gate starts) that reduced PATH; it stops before fetching
  when `git` or `npm` is not on it. On Windows (GF-0049) it tries only PATHEXT's extensions, takes `git` only as a
  `.exe` or `.com`, and does not start npm's shim: Node 22 refuses a `.cmd` without a shell (spawn EINVAL) and
  cannot start the extensionless sh script beside it, and the wrapper never uses a shell. It runs the
  `node_modules\npm\bin\npm-cli.js` beside the shim (where the Node.js installer and an npm prefix put it) with
  its own node, provided that file's real path is outside the local checkout, and otherwise stops with a clear
  message before fetching. Unlike `npm.cmd`, it does not switch to a newer npm in the global prefix. `npm run
  merge-pr` itself may not start on Windows, where npm runs scripts with `cmd.exe`, which does not expand
  `$npm_node_execpath`; start the wrapper there with an absolute node, from PowerShell, for example
  `& "$env:ProgramFiles\nodejs\node.exe" scripts\merge-pr.mjs <n>`, never a bare `node` from `cmd.exe` in the
  checkout: `cmd.exe` looks a bare command up in the current directory (with PATHEXT) before PATH, so a `node.cmd`,
  `node.bat` or `node.exe` committed at the root of the checked-out branch would run in place of node, before any
  of the wrapper's rules apply (`check:policy` refuses tool-named bins only in the lockfile and in
  `node_modules/.bin`). Only Linux runs in CI. The tree is written
  by the wrapper from raw objects (`git cat-file --batch`, replace refs off), each checked against its id from the
  fetched commit down, not with `git archive`: untracked local git state (`.git/info/attributes`, filter drivers,
  `core.autocrlf`, export-ignore, replace refs, a tampered object) cannot change or drop `main`'s files, and a
  mismatch stops the run. What remains local, and can still decide what runs, is the wrapper itself (the copy in the
  checkout the command is started in; `check:policy` checks only that it still names `main`'s gate, and a PR's CI
  runs the PR's own `check:policy`, so the command runs from a checkout of `main`'s commit, never from the PR
  branch, NEXORA-OP-1 §2.5), the caller's environment and npm configuration (`npm run` turns a local,
  even uncommitted, `.npmrc` `node-options` into `NODE_OPTIONS` before the wrapper starts, so that code runs in the
  wrapper's own process; only its children are cleaned), `git` with the repository's `origin` URL (which `main` is
  fetched from) and local git configuration, `npm` with the user's npm configuration (packages are checked against
  the lockfile's integrity hashes), the `node` that runs npm, the `sh` (or `script-shell`) that `npm run` starts
  the script line with, and the `git`, `npm` and `gh` found on the reduced PATH (the user's own directories outside
  the checkout). The wrapper does not stop a local change to any of these; it gives no more than a local edit of
  the wrapper itself would.
- **A script written to a file and run in a later tool call** (`printf '…' > s.sh` in one call, `bash s.sh` in
  the next) is not seen. The hook cannot read a script file's contents. The same applies to npm scripts, Make
  targets and Git hooks. In particular a program or script run earlier in the same command line may itself
  switch branches (`npm run x && git push`, where the script runs `git checkout main`); only switches written on
  the command line itself are tracked.
- **Aliases defined in configuration files.** These include git aliases in `~/.gitconfig` or `.git/config` (`git p`
  with `alias.p = push --force`) and shell aliases or functions from the user's profile. Only aliases and
  configuration on the command line itself, or in its environment variables, are checked.
- **Push configuration from earlier tool calls.** It is covered only through git's own `@{push}` resolution for
  a bare push from the branch checked out when the hook runs. After a switch in the same command line, the new
  branch's stored upstream and `remote.pushDefault`/`branch.<b>.pushRemote` are not read.
- **Obfuscation the crude scan cannot see.** The fallback scan for interpreter code and for unparseable shell
  text is heuristic. Interpreter code that reaches a shell through an API the scan does not list (for example a
  native module, a foreign-function call or an unusual library) can evade it, and print-only detection relies on
  the same word lists.
- **Trusted ref-printing substitutions.** `"$(git branch --show-current)"`,
  `"$(git rev-parse --abbrev-ref HEAD)"`, `"$(git symbolic-ref --short HEAD)"` and `"$(git merge-base A B)"` (and
  variables assigned exactly one of them) are presumed to print a ref name or object id, and
  `"$(git rev-parse --show-toplevel)"` the repository's top directory. A refspec made only of such a substitution
  counts as the current branch and is checked like `HEAD`. A partly computed refspec without `:` (for example
  `"claude/$TOPIC"`) is allowed only when no value of it could spell `main`. Branch names that differ from `main`
  only in spelling (case, `refs/heads//main`) are not treated as `main`; git rejects most of these.
- **The secret search finds known forms only.** `check:policy` searches every text file for private keys, the key
  formats of GitHub, npm, AWS, Slack, Entra ID, `sk-…`, Stripe live keys, `whsec_…`, Resend and Google API keys
  (`AIza…`), and for two kinds of value it judges by rules (NX-AUD-099):
  - A password in a URL (`scheme://user:password@host`) of 8 or more characters. A local or example host does not
    count (`localhost`, `127.*`, `0.0.0.0`, `[::1]`, `host.docker.internal`, and names that end in `.test`,
    `.invalid`, `.example` or `example.<tld>`).
  - A value under a secret-looking name: `password`, `secret`, `api key`, also with a prefix (`SMTP_PASSWORD`), a few
    usual endings (`STRIPE_SECRET_KEY`) or an upper-case suffix (`API_KEY_PAYU`), `pass`, `pwd`, `passphrase`,
    `hasło`, `_token`, `authToken` and a private or encryption key. It is read after `=`, `:`, `=>` and the like, as
    the quoted fallback right after such a name or the default in `${NAME:-…}`, quoted on the next line, in a YAML
    block, as the `value` beside such a `name`, or as the quoted argument after an upper-case name
    (`getenv("SMTP_PASSWORD", …)`). It needs 16 characters, or 8 with a letter and one of `!@#$%^&*?`. Without quotes
    such a value counts on a line of its own (`.env`, YAML); elsewhere, and before a `,` or `;`, it is read as code
    and must begin with 16 characters of `A-Z a-z 0-9 _ - + / = . ~`, or have 8 with both letter cases, a digit and
    one of `!@#$%^*`.

  Both need a digit in the value (or 400 characters without a space) and skip placeholders (`your-…`, `change-me…`,
  `my-smtp-password-1`, `TwojeHaslo123`), masks (`***`, `xxxxxx`, unless enough other characters remain), templates
  (`$NAME`, `${NAME}`, `<name>`), paths, links and, without quotes, references (`config.mail.password`,
  `env.SMTP_PASSWORD`). `Password123!` counts as a password. Under a name without a prefix or suffix (`password`,
  `apiKey`), any value of 16 or more key characters is reported, an environment reference (`password: process.env.X`)
  included, so such code needs another name or spelling.

  Not found: a secret under another name; a value without a digit (a Gmail app password), a shorter one, one with
  spaces, or one the rules take for a placeholder (`your-winter-2026`); one after a space alone (`ENV NAME value`,
  `--smtp-password value`), in a Markdown table or an XML element, as the only argument of a call (`setPassword(…)`)
  or put together from parts (`"…" + "…"`); without quotes under a lower-case name, one with brackets or a quote; a
  fallback, unless it directly follows a reference whose own name looks secret; a URL password that holds `/`, a
  quote, `<` or `>`, that is one variable name after `$`, or that begins like a port (2 to 5 digits and one of `, ; |
  ) & ? #`); and a token as the only credential of a URL (`https://token@host`). The search reads at most 64
  characters before the keyword and 400 of the value, so that a long line stays fast. The search promises the forms
  named as found and no others, and this list of the rest is not complete. In CI it runs after the push, so it does
  not replace GitHub's push protection (NX-AUD-005).
- **A client's brief is found by its field names.** `check:policy` refuses a text file with the key `primaryOutcome` and
  at least five of the keys `project`, `name`, `purpose`, `goals`, `audience`, `primary` and `features`, in YAML or JSON,
  whatever the file is called (Stage II Part I, finding 112). It also reads them in a list, a comment (`#`, `//`), a
  quoted mail and a patch. A brief may stand in `examples/briefs/` when `tests/golden/` has its golden plan, in
  `README.md`, in the two fixtures `contradictory-brief.yaml` and `planning-scenarios.yaml`, in JavaScript or TypeScript
  files under `tests/`, and as field names in the schemas `src/brief/schema.ts` and `src/plan/schema.ts`. A
  `tests/golden/<name>.plan.json` is accepted only when it has the marks of a generated plan; `tests/golden-plans.test.ts`
  ties each one to an example. Another file that needs these names, such as a new fixture, is added to `BRIEF_FILES` in
  `scripts/check-policy.mjs`. Not found: a client's brief in one of these places (a golden plan does not show whose brief
  it is), a brief as prose, in a Word file or another binary format, in UTF-16 without a byte order mark, with other
  field names, inside a quoted string, as TOML, as JSON written with `&quot;`, with a name between backquotes, before
  closing bold marks (`**name**:`) or after a YAML `?` or tag, and a draft that lacks more than two of those keys. This
  list is not complete. In CI the check runs after the push, so on this public repository it reports a leak and does not
  prevent it: run it before the commit. It reads files that are not staged yet, except in the folders that git ignores
  too (`out/` at the root; `node_modules/`, `dist/` and `coverage/` anywhere) and in other checkouts.
- **gh api endpoint matching.** Endpoints are matched as GitHub REST paths (`repos/{owner}/{repo}/…` or
  `repositories/{id}/…`, with or without host, leading slash or `api/v3/`), after percent-decoding until stable; the GraphQL endpoint in any of
  those spellings. A write to an endpoint the list above does not name (for example changing the default branch
  with `PATCH repos/{o}/{r}`) is not denied. Run-time parts of an endpoint are tried against a fixed set of
  values, not every possible string. Decoding is byte-wise (`%XX` only); `%uXXXX` and UTF-8 look-alikes are not
  routes GitHub accepts and are not decoded. Other spellings whose routing by GitHub is not known are matched
  literally: trailing whitespace or control characters (`…/merge%20`, `…/merge%00`), `;` parameters and
  backslashes as separators. `POST repos/{o}/{r}/merge-upstream` (the API form of `gh repo sync` without
  `--force`, a fast-forward or merge from the upstream) is allowed, like `gh repo sync`.
- **Compound commands are approximated, not executed.** Alternatives (`if` branches, `case` arms) and loop
  iterations are analysed statically, and patterns are not matched, so every arm counts as reachable. A loop is
  followed to a fixed point (see "Branch-dependent pushes"); this over-approximates, so a directory or branch a
  loop keeps changing becomes unknown even where the real loop ends in a known place. A function body is checked
  for every body the name was given anywhere in the command line (redefinitions do not replace one another).
  Pipeline elements and `( … )` run in subshells, yet a directory or branch change inside a compound command that
  is part of a pipeline is treated as persisting, and a variable change there (an assignment, `unset`, a loop
  variable) as possible (stricter than the shell, which also allows for `shopt -s lastpipe`). Extended-glob `case` patterns,
  `coproc` with a compound command (`coproc { …; }`, `coproc NAME { …; }`) and other constructs the parser does
  not read fall back to the fail-closed scan; `coproc CMD` (a simple command) is checked like a subshell.
  Readonly variables are tracked by name for the whole command line (a variable made readonly anywhere, also in
  a subshell or only on one branch, counts as possibly readonly), which is stricter than the shell.
- **Trap actions are over-approximated.** A trap is never removed (`trap - EXIT` and `trap '' EXIT` keep the
  earlier action checked), subshells keep their parent's traps, and every action is checked after every later
  command (so a branch the line leaves only briefly counts: `trap 'git push origin HEAD' EXIT; git checkout main
  && git checkout claude/x` is denied). A trap set in a function body counts from the first place the function
  may be called; every call counts as possible (one in an `if` branch that never runs, a call through a command
  name or script known only at run time, which may be any function defined so far, or through an alias used
  on the line that defines it, where bash does not yet expand it; a sourced file may call any function, and a
  script or program any exported one, whether or not it does), and a function defined inside another
  function's body counts as defined even if that function is never called. A function that is already running
  when a file it sources (or a script it runs) could call it again is not checked a second time from there
  (that would be a recursion through the file; an explicit recursion is denied). An exported function called
  by git or gh themselves (a hook or an alias in a configuration file) or by one of the builtins and file
  utilities the guard treats as running no scripts (`set`, `sleep`, `ls`, `cp`, `jq` …) is not seen. A trap set
  in a background subshell, a subshell piped into another command, a coprocess, process substitution or
  background shell is checked after every later command of the line, even when that process has long ended
  (`(trap '…' EXIT; …) | cat; git checkout main` counts).
- **Background and pipeline commands are over-approximated.** A command run in the background (also inside a
  subshell, substitution, nested shell or function), a coprocess or a process substitution is checked again
  after every later command of the line, even when it has long ended (`git push origin HEAD & wait; git
  checkout main` is denied); each of them counts as starting from the state where it stands. A line that
  starts more than 256 distinct background commands, or makes more than 256 function calls (also the
  possible calls of a sourced file or script, one per function), is denied.
- **Shell aliases are over-approximated.** Every alias defined earlier in the command line counts as defined
  (also one defined in a nested shell, a subshell or only on one branch, and one removed with `unalias`), and a
  command word that names one is checked both expanded and as written. An alias used together with a
  here-document is denied. Aliases from the user's shell profile are not seen (see "Aliases defined in
  configuration files").
- **`HOME` and `CDPATH` from outside the command line.** They are read from the command line and from the hook's
  own environment. A `CDPATH` (or `HOME`) set only in the user's shell profile, which the Bash tool may load, is
  not seen.
- **Word splitting and pathname expansion are approximated.** Every unquoted run-time expansion counts as one
  that may split (also one whose value never holds a blank), except `$((…))`, `$?`, `$#`, `$$`, `$!`, `$-`,
  `~user`, ref-printing substitutions and a variable assigned exactly `$((…))` or `$?` once and never reassigned
  (`T=$((5*60)); timeout $T cmd`), while `IFS` holds only blanks; so `git push origin claude/x$N` is
  denied when `N` is a number known only from elsewhere (quote it). A known value is split at `IFS` as the command line sets it (an
  `IFS` only known at run time makes the value a run-time one); the empty words a non-blank `IFS` character can
  produce (`a::b` with `IFS=:`) are dropped. A quoted empty string (`''`, `""`, `$''`, also next to an
  expansion that is empty: `''$E`) is one empty word, as in the shell, so it keeps its place as an option value
  (`git -C '' push` runs in the current directory; `mapfile -d '' -C '…'` runs its callback). A process
  substitution is part of the word it stands in (`BASH_ENV=<(…)`, `a<(…)b`), as in bash. After `command` or `builtin`, a declaration command's
  `NAME=$X` arguments are split like any other command's (bash outside POSIX mode does), so `command export
  A=$X` may assign other variables. Pathname expansion is approximated: an unquoted pattern that starts with
  a wildcard, or with `-` and holds one (`git reset *`, `git clean -n -*`), counts as a possible option, also when
  the pattern comes from an unquoted known value or positional parameter (`X='?-hard'; git reset $X`,
  `bash -c 'git reset $1' _ '[-]-hard'`); a pattern whose last path component could match `main` (`ma[i]n`,
  `ma?n`, `origin/ma*`, `*`) counts as a run-time value wherever it stands (a `git checkout` operand, a `for`
  word, a `cd` directory), since with a file called `main` it expands to that; a push refspec, a command name,
  a git subcommand or global option, a gh command word, a gh api method, option name or write endpoint segment,
  and an option value or operand before the command (`git -C pu* status`) with any wildcard are denied (see rule
  1 and rule 4). Elsewhere (`git add src/*.ts`, `x/ma?n` as a file operand) a pattern is checked as written: the
  file names it may expand to are taken not to be `main`, not to start with `-` and not to change which command
  runs. One gap stays: after a command runner the hook has no parser for (`strace`, `docker exec c`), a pattern
  whose last component is only `*` (`strace -f * push origin main` with a file called `git` first in the
  directory) is not read as a command name, because that form is the everyday "every file" argument
  (`tar czf x.tgz *`); other patterns there are read as every command name they may match. A bracket expression
  is matched as any one character, whatever it lists, so `ma[[:alpha:]]n`, `ma[[.i.]]n` and `ma[[=i=]]n` count
  as possibly `main` (the `]` of a `[:class:]`, `[.x.]` or `[=x=]` inside it does not close it; a `[` without a
  closing `]`, as in `[ -f x ]`, is literal). Whether a pattern may match `main` or a command name is decided
  in any letter case, as if `shopt -s nocaseglob` were on (`MA[I]N` counts as possibly `main`, `GI[T]` as
  `git`), which is stricter than the shell without it. `set -f`, `shopt -s nullglob`/`failglob`/`dotglob`/`globstar`
  and `GLOBIGNORE` are not modelled, and extended-glob patterns (`@(main)`, with `shopt -s extglob`) outside a
  `case` pattern do not parse and fall back to rule 7.
- **Array subscripts with run-time values.** Code in an array subscript is found only in literal text and in
  variable values known to the guard. A value known only at run time (`x=$(cat file); (( x ))`) is not checked,
  and neither is arithmetic triggered by the integer attribute (`declare -i n; n=$x`). An arithmetic command or
  expansion with a run-time part (`(( $E ))`, `$(( $E ))`, `for (( $E; ; ))`), an element subscript known only
  at run time (`A[$k]=v`) and arithmetic that names a variable whose value is known only at run time (`i=$(…);
  (( i ))`) may assign a number to any variable, which the guard does not follow (only the names written in its
  literal text become run-time values); `let` with a run-time part makes every variable a run-time value. Such an
  assignment needs a run-time value that holds one (`i=$(echo IFS=1)`), a contrived command the agent does not
  write; it is accepted under the freeze (see "Frozen after PR #2"). It can still matter: a number in `IFS`
  splits a later unquoted known value at that digit (`X=reset1--hard; i=$(echo IFS=1); (( i )); git $X` runs
  `git reset --hard`), a number in `HOME` or `CDPATH` changes where `~` and `cd` lead, and a run-time assignment
  to `BASH_CMDS[name]` makes `name` run a file whose name is that number. The guard does not see these.
- **Prompt strings are checked by value, not by use.** `PS4` is checked wherever the line gives it a value,
  whether or not tracing is ever on (`PS4='+$(date) '` is denied even without `set -x`), and a `PS4` that may
  hold different values (assigned only on one branch: `[ -n "$CI" ] && PS4='+ '`) counts as a run-time value
  and is denied. A `PS4` inherited from outside the command line (the user's profile or environment) is not
  seen, and nor are the prompt strings bash uses only in an interactive shell (`PS0`, `PS1`, `PS2`,
  `PROMPT_COMMAND`).
- **git worktree.** `git worktree add` is tracked as a branch switch that may apply to any repository in the
  command line (stricter than git, which leaves the current work tree alone). `git worktree remove --force`
  (which discards a work tree's uncommitted changes) is not denied by the hook; NEXORA-OP-1 §3 still forbids
  deleting another workflow's work.
- **Remote and other-machine execution.** `ssh host '…'` and commands run inside containers or remote sessions
  are not followed, except when the local command line itself contains a shell, `eval` or git word (for example
  `docker exec c bash -c '…'`).
- **Executables and `PATH`.** A different `git` earlier on `PATH`, `GIT_EXEC_PATH`, or a renamed copy of the git
  binary is not modelled (dashed `git-<subcommand>` names are). `hash -p FILE NAME` and an assignment to
  `BASH_CMDS` (bash's command table: `BASH_CMDS[ls]=/usr/bin/git`, `BASH_CMDS=(…)`, `declare -A BASH_CMDS=…`,
  `${BASH_CMDS[ls]:=…}`, `read -a BASH_CMDS`) are denied, since they make a harmless-looking name run git. So is
  any assignment to `BASH_ALIASES` (bash's alias table, which `alias NAME=…` also fills): `BASH_ALIASES[g]='git
  push origin main'`, `BASH_ALIASES[g]+=…`, `BASH_ALIASES=(…)`, `BASH_ALIASES+=(…)`, `declare BASH_ALIASES[g]=…`,
  `${BASH_ALIASES[g]:=…}`, `printf -v 'BASH_ALIASES[g]' …`, `read 'BASH_ALIASES[g]'`: the alias it defines is not
  followed (the `alias` builtin is). A variable-writing builtin whose variable name is computed at run time (it
  may name an element of either table) is denied as well, and so is either table as a `for`/`select` loop
  variable (`for BASH_CMDS in /usr/bin/git`), as a `{NAME}` redirection variable, or as the target of an
  arithmetic assignment (`(( BASH_CMDS[ls]=1 ))`). The
  other builtins that change what a command name runs are not modelled: `enable -f`/`-n` (loading or disabling
  builtins), and `shopt`/`set` options
  other than `allexport`, `posix` and `keyword` (for example `expand_aliases` off, which makes the guard's alias
  check stricter than the shell).
- **POSIX mode and `set -k` are followed one way only.** Once the line may be in POSIX mode or under `set -k`, it
  stays so for the rest of that shell: `set +o posix`, `unset POSIXLY_CORRECT` and `set +k` are not followed
  (stricter than the shell). A prefix assignment on a special builtin in POSIX mode makes the variable a run-time
  value rather than the assigned one. A bash started with another argv[0] (`exec -a NAME`, `env -a`/`--argv0`)
  is taken as possibly in POSIX mode unless that name is `bash` or `rbash`; bash itself enters it only for `sh`
  and `-sh`. The shell the Bash tool starts is taken as bash outside POSIX mode unless
  the hook's own environment has `POSIXLY_CORRECT` or `posix` in `SHELLOPTS`; `set -o posix` (or `set -k`) in the
  user's shell profile is not seen. (`shopt -o -s posix`/`keyword` count like `set -o`.) The user's login shell that
  `su -c` runs is always taken to be a POSIX shell. `time` is read both as the keyword and as the program in every
  script that bash does not run for certain and, while the line may be in POSIX mode, before a word starting with
  `-` (see "Branch-dependent pushes"); the readings are joined, so what the keyword reading changes becomes a
  run-time value. `time` before a compound command (`time { …; }`, `time if …`, `time ! { …; }`) where it may be the
  program is denied rather than read both ways: dash (and bash in POSIX mode for `time -p {`) takes the compound
  command's words as the program's arguments up to the first `;` or newline and runs the commands after them in
  this shell (`time { unset B; git push origin "$B"` pushes with `B` unchanged, before the `}` on a later line is
  a syntax error), which the parser does not model.
- **Command names computed at run time are read as a fixed list.** A quoted run-time command name (`"$X" …`) is
  checked as the builtins and programs listed under "Command names computed at run time" (`hash` and `shopt`
  among them); a builtin outside that list that changes how later commands run (`enable`, `bind -x`, `fc`) is
  not considered. The readings
  over-approximate: a bare push after `"$EDITOR" notes.txt` is denied, because `"$EDITOR"` may be `popd`.
- **False positives by design.** Fail-closed rules also deny some honest commands. Examples are
  `eval "$(ssh-agent -s)"`, `bash -c "npm test $ARGS"`, `cat script | bash`, `bash <<'EOF' … EOF`,
  `cat > s.mjs <<'EOF' … EOF` followed by `node s.mjs` in the same command, `node` or `python` code that shells
  out (or calls `re.compile`) with computed arguments, a git command such code or a script's argument only
  mentions when an older rule covers it (`node note.mjs 'never run git reset --hard'`), a destructive local git
  command as the first string of a call that only shares its name with one that runs commands
  (`suite.run("git stash drop")`, or `re.exec("git stash drop")` in code that names `child_process`) or that stands in
  a comment of the program (`# subprocess.run("git checkout .", shell=True)`), a git command
  given as separate words to a program the hook does not know and followed by that program's own `.` or `-f`
  (`./run.sh git checkout x --root .`; quote the git command, or put the program's options first),
  `git push origin "$X"`, `git checkout - && git push`, a switch followed by `;` (not `&&`) and a push from a session on `main`, a bare push in the same command line as
  `git checkout -b x origin/main`, a branch-dependent push after a loop whose body changes directory without a
  subshell (`for d in src tests; do cd $d; ls; cd ..; done; git push`: a failed `cd` keeps the old directory, so
  the set keeps growing; `(cd $d && ls)` is allowed) or switches to a branch known only at run time, a function
  that calls itself, a gh api write whose endpoint has `.`/`..` segments, a value read inside a loop used as a git
  argument (`… | while read b; do git branch -d "$b"; done`; the `xargs` form is allowed), a variable that
  `if`/`case` alternatives set to different values and then used as a push argument, a variable unset (or a loop
  variable set) only conditionally or inside a called function and then used as a push argument, a trap action
  that would push while the line switches branches, `gh api $EP` with an unquoted run-time endpoint,
  `gh repo sync "$X"`, `gh pr close "$N"` (a run-time argument may be `--delete-branch`; a quoted `--comment`
  or `--repo` value is allowed), a command run in the background (or in a pipeline) that pushes HEAD while
  a later command of the line switches branches, even after `wait`, a quoted run-time command name with a
  run-time argument (`"$EDITOR" "$FILE"`) or with an argument whose text names a prohibited command
  (`"$G" pr create --body '… git push --force …'`: it may be `eval`), a bare or `HEAD` push after a quoted
  run-time command name that is not a path (it may be `cd`), `"$PAGER"` reading a pipe or file (it may be a
  shell), a `NAME=value` argument after a quoted run-time command name with a `-k` argument (`"$CURL" -k URL;
  make A=1`: it may be `set -k`), a quoted run-time command name inside `xargs` or
  `find -exec`, unquoted run-time option values and operands (`git -C $DIR status`, `find $DIR -name x`,
  `timeout $T cmd`, `su -c '…' $USER`), `env -S` with a backslash or `$` in its string, `env A=1 "$X" npm test`, a refspec, command name, git or gh subcommand, or option value before the command
  with an unquoted wildcard (`git -C src* status`, `strace -f ls *`), `BASH_ENV=$F bash -c …` with a run-time
  startup file, `hash -p` (also `"$X" -p A B`, which may be `hash -p`), a `PS4` or `${X@P}` value with a command
  substitution (`PS4='+$(date) '`), `compgen -W "$WORDS"` and `compgen -W 'a b' "$cur"` without `--`, a function
  body that pushes `"$1"` at the top level (the body is checked where it is defined, with run-time positional
  parameters), a nameref (`declare -n`), `declare $OPTS x`
  with run-time options, a definition of `command_not_found_handle`, `env "$X" cmd` and `env "./bin/$X" cmd` (any
  run-time operand with no literal `=` before its first run-time part, or with a file-name pattern: `env ./run-*
  cmd`), `printf "$FMT" …`, `wait "$PID"` with a `PID` not assigned a number in the line, `read "$NAME"` and
  `printf -v "$NAME"` (the format may be `-vNAME`, and a run-time name may be an element of `BASH_CMDS` or
  `BASH_ALIASES`), a push of a variable after `let "$E"` (it may assign any variable), a push of `$A` after an
  element assignment `A[1]=x` or `declare A[1]=x` (the whole array becomes a run-time value), an array subscript
  that assigns (`A[i++]=x`, `A[n+=1]=x`; write the assignment as its own command), an associative-array key that
  holds `=`, `++` or `--` (`declare -A seen; seen[--force]=1`, `M[a=b]=c`: the guard does not track `declare -A`
  and reads the key as arithmetic; use a key without them, such as `seen[force]=1`, or a key known only at run
  time, such as `seen[$o]=1` in `for o in "$@"`), an element subscript in command position with a blank or one
  of `< > | & ; ( )` (`A[i + 1]=x`, `A[(i)]=x`; write `A[i+1]=x`), `getopts "$S" opt "$@"`, `sh -c 'A[0]=x'`
  (an element assignment in a script another shell may run), a push of a variable bound by `for f in src/*` (a
  pattern makes the loop variable a run-time value), a push of a
  variable that was made readonly and then unset, an
  unquoted run-time part in a word with literal text where it could add an option or words
  (`git push -u origin claude/$TOPIC`, `gh api repos/o/r/pulls/$N`, `git -c user.name=$NAME push`,
  `env A=$X cmd`, `git checkout -b claude/$X && git push`) or in a command name
  (`$(git rev-parse --show-toplevel)/scripts/x.sh`), and an unquoted pattern that starts with a wildcard in a
  push, reset, clean, branch or update-ref argument (`git reset HEAD *`). Quote run-time parts
  (`"claude/$TOPIC"`) and write patterns with a literal start (`./*`).
  Write these with literal values, use `&&`, push an explicit refspec, run a script file, or ask the user.
