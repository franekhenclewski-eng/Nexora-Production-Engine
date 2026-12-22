#!/usr/bin/env node
// PreToolUse guard for Bash (NEXORA-OP-1 §3). Complements the permissions.deny rules in
// .claude/settings.json: glob rules cannot express refspec deletions (`git push origin :x`), pushes
// that reach `main` without naming it (bare `git push` while `main` is checked out), combined short
// flags, wrappers (`env -i`, `timeout 60`, `sudo -u x`, `git -C <dir>`), or git commands that run inside
// command substitutions, process substitutions, `bash -c '…'`, `eval`, heredocs fed to a shell or
// `xargs`. This hook parses each command the way the shell does (quotes, expansions, nesting) and
// checks every git/gh command that would actually run, including inside compound commands (if, while,
// until, for, select, case, { …; }, [[ … ]], (( … ))). Literal text that is never executed (commit
// messages, `echo '…'`, quoted heredocs fed to `cat`) is not a command and is allowed.
//
// Branch-dependent pushes (no refspec, `HEAD`, or a refspec computed at run time) are judged by the
// repository the command targets: `cd <dir>` earlier in the line, `git -C <dir>` (repeatable, relative to
// the effective directory), `--git-dir`, `--work-tree`, `GIT_DIR=`/`GIT_WORK_TREE=` and `env -C <dir>`.
// When that repository or its branch cannot be determined (variables, `~user`, `cd -`, a missing
// directory), the push is denied: the guard fails closed. The branch is the one checked out when the
// hook runs, unless a `git checkout`/`switch`/`symbolic-ref`/`branch -m`/`rebase <up> <branch>` earlier
// in the same command line moved HEAD: those switches are tracked per repository (a switch to a branch
// known only at run time makes a later branch-dependent push fail closed).
//
// Static analysis cannot see through every obfuscation (a base64-decoded script piped to bash), so
// dynamic constructs fail closed whatever their visible content: a script whose text is computed at
// run time and then executed (bash -c "$X", eval "$(…)", a pipe / here-string / heredoc / process
// substitution into a shell or source, xargs/find/parallel filling in a shell script, interpreter code
// that shells out with non-literal arguments, a script written earlier in the same command line),
// run-time values that could be options (--force) or a push destination (src:$X), and git
// configuration that cannot be known (GIT_CONFIG_*, -c "$X"). Literal scripts are analysed recursively.
// Shell text it cannot parse is denied when it names a git/gh command that can be prohibited.
// Threat model and limitations: docs/quality/GUARD-RAILS.md.
//
// Claude Code runs a command whose PreToolUse hook times out or crashes, so the analysis is bounded (steps,
// time, loop passes, function calls) and runs under hard limits: first in this thread inside a vm context
// with a hard timeout, then, when that cannot decide in time, in a worker thread under a watchdog. When
// neither decides in time, the command is denied (see fastDecision and main).
//
// It only denies; it never allows anything the permission rules would ask about.
// Input: the PreToolUse JSON on stdin. Output: a deny decision as JSON, or nothing (no opinion).
// Behaviour is tested end to end in tests/guard-rails.test.ts.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, resolve as resolvePath } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const PROTECTED = new Set(["main"]);
/** Why a raw merge is denied: merges go only through the gated command (NEXORA-OP-1 §2.5). */
const GATED_MERGE = "merge through the gated command `npm run merge-pr -- <n>` (NEXORA-OP-1 §2.5); raw merge commands skip its conditions";
/** A value (directory, branch, variable) that is only known at run time. */
const UNKNOWN = Symbol("unknown");
/** Marks the part of a word whose value is only known at run time (private-use code point). */
const UNK = "\uE000";
// Unquoted brace-expansion characters and word-splitting points while a word is being expanded.
const LBRACE = "\uE001";
const COMMA = "\uE002";
const RBRACE = "\uE003";
const SPLIT = "\uE004";
// ${X:-word} with X unknown: either the run-time value or the literal word (expanded like braces).
const ALT_L = "\uE005";
const ALT_SEP = "\uE006";
const ALT_R = "\uE007";
// An unquoted run-time expansion (UNK on both sides of SOFT) that the shell may split into several words.
const SOFT = "\uE008";
const MAY_SPLIT = UNK + SOFT + UNK;
// Put before an unquoted wildcard (* ? [) while a word is being expanded: the word may be a glob pattern.
const GLOB = "\uE009";
const MARKERS = /[\uE001-\uE009]/;
const MAX_DEPTH = 32;
const MAX_FIELDS = 1024;
const MAX_ALIAS_DEPTH = 8;

class Deny extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
class ParseError extends Error {}
/** The in-thread check (fastDecision) cannot decide within its limits: the worker under the watchdog decides. */
class Escalate extends Error {}

// ---------------------------------------------------------------------------------------------
// Parser: shell source → list of nodes. A node is a simple command { type: "cmd", words, redirs,
// heredocs, op, raw }, a subshell { type: "group", body } or a compound command: { type: "brace",
// body } for `{ …; }`, { type: "if", clauses: [{ cond, body }], elseBody }, { type: "loop", cond, body }
// for while/until, { type: "for", name, words, body } for for/select over words (words null: "$@"),
// { type: "for", arith, segs, body } for `for ((…))`, { type: "case", word, arms: [{ patterns, body,
// term }] } and { type: "arith", text, segs } for `(( … ))`; `[[ … ]]` is a "cmd" whose words are the
// test's operands. Every node also has redirs, heredocs, op and raw; `op` is the operator that follows
// it (&&, ||, |, ;, &, newline or null). The compound command after NAME() or `function NAME` has
// `defines: NAME` (a function body). A word is a list of segments: literal text (quoted or not), a
// variable, a command substitution (parsed body) or an unknown value.
// ---------------------------------------------------------------------------------------------

const WORD_END = " \t\r\n;&|()<>";
const REDIRECT_OPS = ["&>>", "&>", "<<<", "<<-", "<<", "<>", "<&", ">>", ">&", ">|", "<", ">"];
// A word the shell reads as an assignment (NAME=…, NAME+=…, NAME[…]=…), by its source text.
const ASSIGNMENT_RAW = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
const SPLIT_SUBSCRIPT =
  "an array subscript with a blank or one of < > | & ; ( ) in an assignment (A[IFS <<= 1]=x, A[ IFS=1 ]=x) is evaluated as arithmetic that may assign a variable, which cannot be checked";

/**
 * True when a word starts with NAME[ (unquoted) and its `[` is not closed by an unquoted `]` within the word:
 * the shell, reading an assignment, would have gone on past the character that ended the word.
 */
function openSubscript(segs) {
  const first = segs[0];
  if (!first || first.k !== "lit" || first.q) return false;
  const m = /^[A-Za-z_][A-Za-z0-9_]*\[/.exec(first.v);
  if (!m) return false;
  let depth = 0;
  for (let j = 0; j < segs.length; j++) {
    const seg = segs[j];
    if (seg.k !== "lit" || seg.q) continue;
    for (let p = j === 0 ? m[0].length - 1 : 0; p < seg.v.length; p++) {
      if (seg.v[p] === "[") depth++;
      else if (seg.v[p] === "]" && --depth === 0) return false;
    }
  }
  return true;
}
// Reserved words, recognised only in command position (bash: unquoted, followed by a blank or operator).
const KEYWORD = /(if|then|elif|else|fi|do|done|case|esac|while|until|for|select|function|time|\{|\}|!|\[\[)(?=[ \t\r\n;&|()<>]|$)/y;
// Words that close a compound command's list; they cannot start a command of their own.
const CLOSERS = new Set(["then", "elif", "else", "fi", "do", "done", "esac", "}"]);

class Parser {
  constructor(src) {
    this.src = src;
    this.i = 0;
    this.pending = []; // heredocs whose body starts after the next newline
    this.stop = null; // the closing word (or ;; ;& ;;&) that ended the last list parsed with `stops`
  }

  parse() {
    return this.parseList(null);
  }

  /** The reserved word at this.i, else null. */
  keyword() {
    KEYWORD.lastIndex = this.i;
    return KEYWORD.exec(this.src)?.[1] ?? null;
  }

  /** True when the unquoted word `w` starts at this.i and ends there (followed by a blank, operator or the end). */
  atWord(w) {
    const after = this.src[this.i + w.length];
    return this.src.startsWith(w, this.i) && (after === undefined || WORD_END.includes(after));
  }

  /** Skips blanks, comments and newlines (reading any here-document bodies that start after them). */
  skipNewlines() {
    for (;;) {
      this.skipBlanks();
      const c = this.src[this.i];
      if (c === "\n") {
        this.i++;
        this.readHeredocs();
      } else if (c === "#") {
        while (this.i < this.src.length && this.src[this.i] !== "\n") this.i++;
      } else return;
    }
  }

  /** The text of an arithmetic expression from `from` to its closing `))`; null when there is none. */
  arithmeticEnd(from) {
    const src = this.src;
    let depth = 0;
    let j = from;
    for (; j < src.length; j++) {
      if (src[j] === "(") depth++;
      else if (src[j] === ")") {
        if (depth === 0) break;
        depth--;
      }
    }
    return src[j] === ")" && src[j + 1] === ")" ? j : -1;
  }

  /** Parses the compound command that starts with reserved word `kw` at this.i. */
  parseCompound(kw) {
    const start = this.i;
    this.i += kw.length;
    const node = (type, fields) => ({ type, ...fields, redirs: [], heredocs: [], start, op: null });
    switch (kw) {
      case "{":
        return node("brace", { body: this.parseList(null, ["}"]) });
      case "if": {
        const clauses = [];
        let elseBody = null;
        for (;;) {
          const cond = this.parseList(null, ["then"]);
          const body = this.parseList(null, ["elif", "else", "fi"]);
          clauses.push({ cond, body });
          if (this.stop === "elif") continue;
          if (this.stop === "else") elseBody = this.parseList(null, ["fi"]);
          return node("if", { clauses, elseBody });
        }
      }
      case "while":
      case "until": {
        const cond = this.parseList(null, ["do"]);
        return node("loop", { cond, body: this.parseList(null, ["done"]) });
      }
      case "for":
      case "select": {
        this.skipBlanks();
        if (kw === "for" && this.src.startsWith("((", this.i)) {
          const end = this.arithmeticEnd(this.i + 2);
          if (end < 0) throw new ParseError("unterminated for ((");
          const text = this.src.slice(this.i + 2, end);
          this.i = end + 2;
          this.loopHead();
          return node("for", { arith: text, segs: new Parser(text).readDq(null), body: this.parseList(null, ["done"]) });
        }
        const name = litWord(this.readWord());
        if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new ParseError(`invalid ${kw} variable`);
        this.skipNewlines();
        let words = null;
        if (this.atWord("in")) {
          this.i += 2;
          words = [];
          for (;;) {
            this.skipBlanks();
            const c = this.src[this.i];
            if (c === undefined) throw new ParseError(`unterminated ${kw}`);
            if (c === ";" || c === "\n") break;
            if (c === "#") {
              while (this.i < this.src.length && this.src[this.i] !== "\n") this.i++;
              continue;
            }
            const w = this.readWord();
            if (!w.raw) throw new ParseError(`unexpected ${c} in a ${kw} word list`);
            words.push(w);
          }
        }
        this.loopHead();
        return node("for", { name, words, select: kw === "select", body: this.parseList(null, ["done"]) });
      }
      case "case": {
        this.skipBlanks();
        const word = this.readWord();
        if (!word.raw) throw new ParseError("missing case word");
        this.skipNewlines();
        if (!this.atWord("in")) throw new ParseError("missing in after the case word");
        this.i += 2;
        const arms = [];
        for (;;) {
          this.skipNewlines();
          if (this.src[this.i] === undefined) throw new ParseError("missing esac");
          if (this.atWord("esac")) {
            this.i += 4;
            break;
          }
          if (this.src[this.i] === "(") this.i++;
          const patterns = [];
          for (;;) {
            this.skipBlanks();
            const w = this.readWord();
            if (!w.raw) throw new ParseError("missing case pattern");
            patterns.push(w);
            this.skipBlanks();
            const c = this.src[this.i++];
            if (c === ")") break;
            if (c !== "|") throw new ParseError("unexpected character in a case pattern");
          }
          const body = this.parseList(null, ["esac", ";;", ";&", ";;&"]);
          arms.push({ patterns, body, term: this.stop });
          if (this.stop === "esac") break;
        }
        return node("case", { word, arms });
      }
      case "[[": {
        // The test's operands are words; &&, ||, <, >, ( and ) are its own operators, not the shell's.
        const words = [{ segs: [{ k: "lit", v: "[[", q: false }], raw: "[[" }];
        for (;;) {
          this.skipBlanks();
          const c = this.src[this.i];
          if (c === undefined) throw new ParseError("missing ]]");
          if (c === "\n") {
            this.i++;
            this.readHeredocs();
          } else if (this.atWord("]]")) {
            this.i += 2;
            return { type: "cmd", words, redirs: [], heredocs: [], start, op: null, closed: true };
          } else if ("&|<>()".includes(c)) {
            const op = (c === "&" || c === "|") && this.src[this.i + 1] === c ? c + c : c;
            this.i += op.length;
            words.push({ segs: [{ k: "lit", v: op, q: true }], raw: op });
          } else {
            const w = this.readWord();
            if (!w.raw) throw new ParseError("unexpected character in [[ ]]");
            words.push(w);
          }
        }
      }
      default:
        throw new ParseError(`unexpected ${kw}`);
    }
  }

  /** The `;` / newlines and `do` between a for/select head and its body. */
  loopHead() {
    this.skipBlanks();
    if (this.src[this.i] === ";") this.i++;
    this.skipNewlines();
    if (!this.atWord("do")) throw new ParseError("missing do");
    this.i += 2;
  }

  skipBlanks() {
    for (;;) {
      const c = this.src[this.i];
      if (c === " " || c === "\t" || c === "\r") this.i++;
      else if (c === "\\" && this.src[this.i + 1] === "\n") this.i += 2;
      else return;
    }
  }

  /**
   * Parses commands until `closer` (")") or the end of the source; with `stops`, until one of those
   * reserved words in command position (or, for a case arm, ;; ;& ;;&), recorded in this.stop.
   */
  parseList(closer, stops = null) {
    const src = this.src;
    const nodes = [];
    let cur = null;
    // The name of a function whose body (the next compound command) is being read: NAME() / function NAME.
    let fnName = null;
    // `time` (and `-p`) read before the next compound command: { dashed } (see evalNode).
    let timed = null;
    // `at`: where the command starts in the source (its first word or redirection), for node.raw.
    const ensure = (at = this.i) => {
      if (!cur) fnName = null;
      return (cur ??= { type: "cmd", words: [], redirs: [], heredocs: [], start: at, op: null });
    };
    const defines = (node) => {
      if (fnName !== null) node.defines = fnName;
      fnName = null;
      if (timed) node.timed = timed;
      timed = null;
      return node;
    };
    const finish = (op) => {
      if (!cur) return;
      cur.op = op;
      cur.raw = src.slice(cur.start, this.i);
      nodes.push(cur);
      cur = null;
    };
    for (;;) {
      this.skipBlanks();
      const c = src[this.i];
      const next = src[this.i + 1];
      if (c === undefined) {
        if (closer) throw new ParseError("unterminated substitution or subshell");
        if (stops) throw new ParseError(`missing ${stops.join(" or ")}`);
        finish(null);
        return nodes;
      }
      if (c === ")") {
        if (closer !== ")" || stops) throw new ParseError("unexpected )");
        finish(null);
        this.i++;
        return nodes;
      }
      if (c === "#") {
        while (this.i < src.length && src[this.i] !== "\n") this.i++;
        continue;
      }
      if (c === "\n") {
        finish("\n");
        this.i++;
        this.readHeredocs();
        continue;
      }
      if (c === ";") {
        if (next === ";" || next === "&") {
          // ;; ;& ;;& end a case arm; anywhere else they are a syntax error.
          if (!stops?.includes(";;")) throw new ParseError("unexpected ;; outside a case arm");
          finish(";");
          const term = next === "&" ? ";&" : src[this.i + 2] === "&" ? ";;&" : ";;";
          this.i += term.length;
          this.stop = term;
          return nodes;
        }
        finish(";");
        this.i++;
        continue;
      }
      if (c === "&") {
        if (next === "&") {
          finish("&&");
          this.i += 2;
        } else if (next === ">") this.parseRedirect(ensure());
        else {
          finish("&");
          this.i++;
        }
        continue;
      }
      if (c === "|") {
        if (next === "|") {
          finish("||");
          this.i += 2;
        } else {
          finish("|");
          this.i += next === "&" ? 2 : 1;
        }
        continue;
      }
      // Command position (nothing read yet, or a compound command just ended): reserved words.
      const kw = !cur || cur.type !== "cmd" || cur.closed ? this.keyword() : null;
      if (kw && stops?.includes(kw)) {
        finish(null);
        this.i += kw.length;
        this.stop = kw;
        return nodes;
      }
      if (kw && cur) throw new ParseError(`unexpected ${kw} after a compound command`);
      if (kw === "!") {
        this.i++; // pipeline negation: the commands that follow are checked as usual
        continue;
      }
      if (kw === "time") {
        // `time` before a compound command (time { …; }, time for …, time ! { …; }); `time cmd` is the wrapper
        // below, and so is `time ! cmd` (evalCommand reads the `!`: where `time` may be the program, `!` is its
        // argument).
        let j = this.i + 4;
        while (src[j] === " " || src[j] === "\t") j++;
        const dashed = src.startsWith("-p", j) && /[ \t]/.test(src[j + 2] ?? "");
        if (dashed) for (j += 2; src[j] === " " || src[j] === "\t"; ) j++;
        const save = this.i;
        this.i = j;
        let following = src[j] === "(" ? "(" : this.keyword();
        if (following === "!") {
          this.i = j + 1;
          this.skipBlanks();
          const after = src[this.i] === "(" ? "(" : this.keyword();
          if (!after || after === "time" || after === "function" || after === "!" || CLOSERS.has(after)) following = null;
          this.i = j;
        }
        if (following && following !== "time" && following !== "function" && !CLOSERS.has(following)) {
          timed = { dashed };
          continue;
        }
        this.i = save;
      } else if (kw === "function") {
        // function NAME [()] compound-command: the body is checked here and again at each call (node.defines).
        this.i += kw.length;
        this.skipBlanks();
        const nameWord = this.readWord();
        if (!nameWord.raw) throw new ParseError("missing function name");
        fnName = litWord(nameWord);
        this.skipBlanks();
        if (src[this.i] === "(") {
          this.i++;
          this.skipBlanks();
          if (src[this.i] !== ")") throw new ParseError("unexpected (");
          this.i++;
        }
        // The body must be a compound command (anything else is a syntax error the scan below handles).
        this.skipNewlines();
        const body = src[this.i] === "(" ? "(" : this.keyword();
        if (!body || CLOSERS.has(body) || ["!", "time", "function"].includes(body)) throw new ParseError("a function body must be a compound command");
        continue;
      } else if (kw && CLOSERS.has(kw)) {
        throw new ParseError(`unexpected ${kw}`);
      } else if (kw) {
        cur = defines(this.parseCompound(kw));
        continue;
      }
      if (!cur && c === "(" && next === "(") {
        // (( arithmetic )) as a command; without a matching )) it is two nested subshells.
        const end = this.arithmeticEnd(this.i + 2);
        if (end >= 0) {
          const text = src.slice(this.i + 2, end);
          cur = defines({ type: "arith", text, segs: new Parser(text).readDq(null), redirs: [], heredocs: [], start: this.i, op: null });
          this.i = end + 2;
          continue;
        }
      }
      if (c === "(") {
        const last = cur?.type === "cmd" ? cur.words[cur.words.length - 1] : null;
        if (last && /^[A-Za-z_][A-Za-z0-9_]*\+?=$/.test(last.raw) && src[this.i - 1] === "=") {
          // NAME=( … ): an array assignment. Its elements are read as words (their substitutions are
          // checked); the array's value is unknown.
          this.i++;
          const inner = [];
          for (;;) {
            this.skipBlanks();
            const d = src[this.i];
            if (d === undefined) throw new ParseError("unterminated array");
            if (d === ")") {
              this.i++;
              break;
            }
            if (d === "\n") {
              this.i++;
              continue;
            }
            const w = this.readWord();
            if (!w.raw) throw new ParseError("unexpected character in an array");
            inner.push(...w.segs, { k: "lit", v: " ", q: true });
          }
          last.segs.push({ k: "unk", inner });
          continue;
        }
        if (cur && cur.type === "cmd" && this.isFunctionName(cur)) {
          // name() compound-command: the body is checked here and again at each call (node.defines).
          this.i++;
          this.skipBlanks();
          if (src[this.i] !== ")") throw new ParseError("unexpected (");
          this.i++;
          fnName = litWord(cur.words[cur.words.length - 1]);
          cur = null;
          continue;
        }
        if (cur) throw new ParseError("unexpected (");
        const start = this.i;
        this.i++;
        const body = this.parseList(")");
        cur = defines({ type: "group", body, redirs: [], heredocs: [], start, op: null });
        continue;
      }
      if ((c === "<" || c === ">") && next === "(") {
        const target = ensure();
        if (target.type !== "cmd" || target.closed) throw new ParseError("unexpected word after a compound command");
        target.words.push(this.readWord());
        continue;
      }
      if (c === "<" || c === ">") {
        this.parseRedirect(ensure());
        continue;
      }
      const start = this.i;
      const word = this.readWord();
      // NAME[… as the command word or after assignment words: bash reads the word up to the matching `]` as one
      // assignment word, blanks and < > | & ; ( ) included (A[IFS <<= 1]=x, A[ IFS=1 ]=x), and evaluates the
      // subscript as arithmetic. The word would end here at such a character: denied (fail closed).
      if (openSubscript(word.segs) && (!cur || (cur.type === "cmd" && !cur.closed && cur.words.every((w) => ASSIGNMENT_RAW.test(w.raw)))))
        throw new Deny(SPLIT_SUBSCRIPT);
      if (/^\d+$/.test(src.slice(start, this.i)) && (src[this.i] === "<" || src[this.i] === ">") && src[this.i + 1] !== "(") {
        this.parseRedirect(ensure(start)); // file-descriptor prefix such as 2>&1
        continue;
      }
      const target = ensure(start);
      if (target.type !== "cmd" || target.closed) throw new ParseError("unexpected word after a compound command");
      // `function NAME { …; }` (no parentheses): like NAME() { …; }, the body is parsed as commands.
      if (target.words.length === 2 && litWord(target.words[0]) === "function" && litWord(target.words[1]) !== null) target.words = [];
      target.words.push(word);
      // {NAME}<file, {NAME}>&-: bash opens a new descriptor and assigns its number to NAME (commandInput).
      // The word stays a word too (another shell reads it as one).
      const fdVar = /^\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(src.slice(start, this.i));
      if (fdVar && (src[this.i] === "<" || src[this.i] === ">") && src[this.i + 1] !== "(") this.parseRedirect(target, fdVar[1]);
    }
  }

  isFunctionName(cmd) {
    const n = cmd.words.length;
    if (n !== 1 && !(n === 2 && litWord(cmd.words[0]) === "function")) return false;
    let j = this.i + 1;
    while (this.src[j] === " " || this.src[j] === "\t") j++;
    return this.src[j] === ")";
  }

  parseRedirect(cur, fdVar) {
    const op = REDIRECT_OPS.find((o) => this.src.startsWith(o, this.i));
    this.i += op.length;
    this.skipBlanks();
    const start = this.i;
    if (op === "<<" || op === "<<-") {
      const w = this.readWord();
      const raw = this.src.slice(start, this.i);
      if (!raw) throw new ParseError("missing heredoc delimiter");
      const delim = w.segs.map((s) => (s.k === "lit" ? s.v : "")).join("");
      const doc = { quoted: /['"\\]/.test(raw), body: "", segs: [] };
      cur.heredocs.push(doc);
      this.pending.push({ doc, delim, dash: op === "<<-" });
      return;
    }
    const word = this.readWord();
    if (!word.raw) throw new ParseError("missing redirection target");
    cur.redirs.push(fdVar ? { op, word, fdVar } : { op, word });
  }

  readHeredocs() {
    const src = this.src;
    for (const { doc, delim, dash } of this.pending) {
      let body = "";
      while (this.i < src.length) {
        const nl = src.indexOf("\n", this.i);
        const line = nl < 0 ? src.slice(this.i) : src.slice(this.i, nl);
        this.i = nl < 0 ? src.length : nl + 1;
        const text = dash ? line.replace(/^\t+/, "") : line;
        if (text === delim) break;
        body += text + "\n";
      }
      doc.body = body;
      // An unquoted delimiter means the body undergoes $(…), `…` and $var expansion.
      if (!doc.quoted) doc.segs = new Parser(body).readDq(null);
    }
    this.pending = [];
  }

  /** Reads one word (up to an unquoted blank or operator), keeping quoting information. */
  readWord() {
    const src = this.src;
    const start = this.i;
    const segs = [];
    let lit = "";
    const flush = () => {
      if (lit) segs.push({ k: "lit", v: lit, q: false });
      lit = "";
    };
    for (;;) {
      const c = src[this.i];
      // <(…) / >(…) is a process substitution wherever it stands in a word (x=<(…), a<(…)b): the word
      // holds the name of a file (/dev/fd/N) its command writes or reads at run time.
      if ((c === "<" || c === ">") && src[this.i + 1] === "(") {
        flush();
        this.i += 2;
        segs.push({ k: "sub", body: this.parseList(")"), q: true, proc: true });
        continue;
      }
      if (c === undefined || WORD_END.includes(c)) break;
      if (c === UNK) {
        flush();
        segs.push({ k: "unk" });
        this.i++;
      } else if (c === "\\") {
        const d = src[this.i + 1];
        this.i += 2;
        if (d === undefined || d === "\n") continue;
        flush();
        segs.push({ k: "lit", v: d, q: true });
      } else if (c === "'") {
        flush();
        const end = src.indexOf("'", this.i + 1);
        if (end < 0) throw new ParseError("unterminated single quote");
        segs.push(...emptyQuoted(quotedText(src.slice(this.i + 1, end))));
        this.i = end + 1;
      } else if (c === '"') {
        flush();
        this.i++;
        segs.push(...emptyQuoted(this.readDq('"')));
      } else if (c === "$") {
        flush();
        const quotes = src[this.i + 1] === "'" || src[this.i + 1] === '"';
        const read = this.readDollar(false);
        segs.push(...(quotes ? emptyQuoted(read) : read));
      } else if (c === "`") {
        flush();
        segs.push(this.readBacktick(false));
      } else if (c === "~" && (this.i === start || (segs.length === 0 && /^[A-Za-z_][A-Za-z0-9_]*=$/.test(lit)))) {
        const name = /^(?:[+-]|[A-Za-z0-9._-]*)/.exec(src.slice(this.i + 1))[0];
        const after = src[this.i + 1 + name.length];
        if (after === undefined || after === "/" || WORD_END.includes(after)) {
          flush();
          // The result of tilde expansion is not split.
          segs.push(name === "" ? { k: "var", name: "HOME", q: true, tilde: true } : { k: "unk", tilde: true });
          this.i += 1 + name.length;
        } else {
          lit += c;
          this.i++;
        }
      } else {
        lit += c;
        this.i++;
      }
    }
    flush();
    return { segs, raw: src.slice(start, this.i), start };
  }

  /** Reads double-quoted content up to `term` ('"'), or to the end for heredoc bodies (term null). */
  readDq(term) {
    const src = this.src;
    const segs = [];
    let lit = "";
    const flush = () => {
      if (lit) segs.push({ k: "lit", v: lit, q: true });
      lit = "";
    };
    for (;;) {
      const c = src[this.i];
      if (c === undefined) {
        if (term) throw new ParseError("unterminated double quote");
        break;
      }
      if (c === term) {
        this.i++;
        break;
      }
      if (c === UNK) {
        flush();
        segs.push({ k: "unk", q: true });
        this.i++;
      } else if (c === "\\") {
        const d = src[this.i + 1];
        if (d === "\n") this.i += 2;
        else if (d !== undefined && ("$`\\" + (term ?? "")).includes(d)) {
          lit += d;
          this.i += 2;
        } else {
          lit += c;
          this.i++;
        }
      } else if (c === "$") {
        flush();
        segs.push(...this.readDollar(true));
      } else if (c === "`") {
        flush();
        segs.push(this.readBacktick(true));
      } else {
        lit += c;
        this.i++;
      }
    }
    flush();
    return segs;
  }

  /** Reads a $-expansion at this.i; returns its segments. */
  readDollar(quoted) {
    const src = this.src;
    const d = src[this.i + 1];
    if (d === "(" && src[this.i + 2] === "(") {
      // $(( arithmetic )): may itself contain $(…) substitutions.
      let depth = 0;
      let j = this.i + 3;
      for (; j < src.length; j++) {
        if (src[j] === "(") depth++;
        else if (src[j] === ")") {
          if (depth === 0) break;
          depth--;
        }
      }
      if (src[j] !== ")" || src[j + 1] !== ")") throw new ParseError("unterminated arithmetic expansion");
      const inner = new Parser(src.slice(this.i + 3, j)).readDq(null);
      this.i = j + 2;
      return [{ k: "unk", inner, q: quoted, noBlank: true }];
    }
    if (d === "(") {
      this.i += 2;
      return [{ k: "sub", body: this.parseList(")"), q: quoted }];
    }
    if (d === "{") {
      let depth = 1;
      let j = this.i + 2;
      while (j < src.length && depth > 0) {
        const c = src[j];
        if (c === "\\") j += 2;
        else if (c === "'" && !quoted) {
          const end = src.indexOf("'", j + 1);
          if (end < 0) throw new ParseError("unterminated single quote");
          j = end + 1;
        } else if (c === "$" && src[j + 1] === "{") {
          depth++;
          j += 2;
        } else if (c === "}") {
          depth--;
          j++;
        } else j++;
      }
      if (depth > 0) throw new ParseError("unterminated ${");
      const content = src.slice(this.i + 2, j - 1);
      this.i = j;
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(content)) return [{ k: "var", name: content, q: quoted }];
      if (/^(?:\d+|[@*])$/.test(content)) return [{ k: "pos", n: content, q: quoted }];
      // ${X:-word}, ${X-word}, ${X:=word}, ${X:+word}, ${X:?word}: the literal word is a possible value.
      const alt = /^([A-Za-z_][A-Za-z0-9_]*|\d+|[@*])(:?)([-=+?])([\s\S]*)$/.exec(content);
      if (alt) return [{ k: "alt", name: alt[1], colon: alt[2] === ":", op: alt[3], word: altWord(alt[4], quoted), q: quoted }];
      // "${ARR[@]}", "${!ARR[@]}" and "${@:2}" expand to several words even when quoted.
      const array = /^!?[A-Za-z_][A-Za-z0-9_]*\[@\]|^@:/.test(content);
      // ${!N:=word} assigns the variable N names, ${A[i]:=word} an element of A (A[0] is $A): `assigns`.
      const target = /^(!?)([A-Za-z_][A-Za-z0-9_]*)(\[[^\]]*\])?(:?)=/.exec(content);
      const assigns = target && (target[1] || target[3]) ? { indirect: !!target[1], name: target[2], colon: target[4] === ":", word: altWord(content.slice(target[0].length), quoted) } : undefined;
      // ${X@P} expands X's value as a prompt string (checkPromptTransform); prompt is "" for any other
      // parameter (${A[@]@P}, ${!N@P}, ${1@P}), which is denied.
      const prompt = /@P$/.test(content) ? (/^[A-Za-z_][A-Za-z0-9_]*@P$/.test(content) ? content.slice(0, -2) : "") : undefined;
      return [{ k: "unk", inner: new Parser(content).readDq(null), q: quoted, array, assigns, prompt }];
    }
    if (d === "'" && !quoted) {
      const { text, end } = ansiC(src, this.i + 2);
      this.i = end;
      return quotedText(text);
    }
    if (d === '"' && !quoted) {
      this.i += 2;
      return this.readDq('"');
    }
    if (d !== undefined && /[A-Za-z_]/.test(d)) {
      const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(this.i + 1))[0];
      this.i += 1 + name.length;
      return [{ k: "var", name, q: quoted }];
    }
    if (d !== undefined && /[0-9@*]/.test(d)) {
      this.i += 2;
      return [{ k: "pos", n: d, q: quoted }];
    }
    if (d !== undefined && /[#?$!-]/.test(d)) {
      // $# $? $$ $! are numbers and $- is option letters: no blanks to split at (with the default IFS).
      this.i += 2;
      return [{ k: "unk", q: quoted, noBlank: true }];
    }
    this.i++;
    return [{ k: "lit", v: "$", q: quoted }];
  }

  readBacktick(quoted) {
    const src = this.src;
    let j = this.i + 1;
    let content = "";
    for (;;) {
      const c = src[j];
      if (c === undefined) throw new ParseError("unterminated backtick");
      if (c === "`") break;
      if (c === "\\" && j + 1 < src.length && ("$`\\".includes(src[j + 1]) || (quoted && src[j + 1] === '"'))) {
        content += src[j + 1];
        j += 2;
        continue;
      }
      content += c;
      j++;
    }
    this.i = j + 1;
    return { k: "sub", body: new Parser(content).parse(), q: quoted };
  }
}

/** The literal text of an unquoted single-segment word, else null. */
function litWord(w) {
  return w.segs.length === 1 && w.segs[0].k === "lit" && !w.segs[0].q ? w.segs[0].v : null;
}

/** Segments of the `word` in ${X:-word}: quote removal applies unless the expansion is double-quoted. */
function altWord(text, quoted) {
  const p = new Parser(text);
  if (quoted) return p.readDq(null);
  const segs = [];
  while (p.i < text.length) {
    const before = p.i;
    p.skipBlanks();
    // A blank between words: kept (q) for the value, a split point when the expansion is unquoted (sep).
    if (p.i > before && segs.length) segs.push({ k: "lit", v: " ", q: true, sep: true });
    if (p.i >= text.length) break;
    const start = p.i;
    const w = p.readWord();
    if (p.i === start) {
      segs.push({ k: "lit", v: text.slice(p.i), q: true });
      break;
    }
    segs.push(...w.segs);
  }
  return segs;
}

/**
 * The segments of a quoted string ('…', "…", $'…', $"…"); an empty one ('' or "") is kept as an empty quoted
 * segment, so the word it stands in (`git -C '' push`, `mapfile -d '' -C …`) is still one (empty) word.
 */
function emptyQuoted(segs) {
  return segs.length > 0 ? segs : [{ k: "lit", v: "", q: true }];
}

function quotedText(text) {
  return text
    .split(UNK)
    .flatMap((part, n) => [...(n > 0 ? [{ k: "unk", q: true }] : []), ...(part ? [{ k: "lit", v: part, q: true }] : [])]);
}

/** Decodes a $'…' string starting at `start` (just after the quote). */
function ansiC(src, start) {
  const simple = { a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\", "'": "'", '"': '"', "?": "?" };
  let text = "";
  let j = start;
  for (;;) {
    const c = src[j];
    if (c === undefined) throw new ParseError("unterminated $'");
    if (c === "'") return { text, end: j + 1 };
    if (c !== "\\") {
      text += c;
      j++;
      continue;
    }
    const d = src[j + 1];
    let m;
    if (d !== undefined && d in simple) {
      text += simple[d];
      j += 2;
    } else if ((m = /^x([0-9A-Fa-f]{1,2})/.exec(src.slice(j + 1)))) {
      text += String.fromCharCode(parseInt(m[1], 16));
      j += 1 + m[0].length;
    } else if ((m = /^u([0-9A-Fa-f]{1,4})/.exec(src.slice(j + 1))) || (m = /^U([0-9A-Fa-f]{1,8})/.exec(src.slice(j + 1)))) {
      text += String.fromCodePoint(parseInt(m[1], 16));
      j += 1 + m[0].length;
    } else if ((m = /^[0-7]{1,3}/.exec(src.slice(j + 1)))) {
      text += String.fromCharCode(parseInt(m[0], 8));
      j += 1 + m[0].length;
    } else if (d === "c" && src[j + 2] !== undefined) {
      text += String.fromCharCode(src.charCodeAt(j + 2) & 31);
      j += 3;
    } else {
      text += "\\";
      j++;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Evaluation: walks the parsed commands in order, tracking `cd`, variables and exported GIT_* values,
// expands every word (running the checks on command substitutions first) and checks each command.
// ---------------------------------------------------------------------------------------------

const union = (a, b) => [...new Set([...a, ...b])];

function forkCtx(ctx) {
  // A subshell starts with the traps of its parent (bash keeps ERR / DEBUG / RETURN under set -E / -T):
  // they are re-checked after its commands too. Traps it sets itself end with it, unless it may still be
  // running when the parent goes on (ctx.async: see registerTrap).
  return { ...ctx, cwds: ctx.cwds.slice(), vars: new Map(ctx.vars), depth: ctx.depth + 1, traps: new Map(ctx.traps), parentCtx: ctx };
}

/**
 * Evaluates `fn` in `child`, a context that may still be running when the commands after it run (a
 * background subshell or shell, a coprocess, a process substitution): traps set in it or in the contexts
 * inside it count after those commands too (registerTrap). When it is done, a trap it added that would be
 * checked exactly like one already recorded (same action, directories and variables) is dropped, so a loop
 * that starts such a process each time reaches its fixed point.
 */
function inAsync(child, fn) {
  child.async = true;
  const before = new Set(child.asyncTraps);
  const result = fn();
  const seen = new Set([...child.asyncTraps].filter((e) => e.sig !== undefined).map((e) => e.sig));
  for (const entry of [...child.asyncTraps]) {
    if (before.has(entry) || entry.sig !== undefined || !within(entry.ctx, child)) continue;
    const sig = trapSignature(entry);
    if (seen.has(sig)) child.asyncTraps.delete(entry);
    else {
      entry.sig = sig;
      seen.add(sig);
    }
  }
  return result;
}

/** True when context `c` is `root` or was created inside it (all of them have finished when `root` has). */
function within(c, root) {
  for (let x = c; x; x = x.parentCtx) if (x === root) return true;
  return false;
}

/** What checking a trap action in a finished context depends on besides the shared state. */
function trapSignature({ action, ctx }) {
  const val = (v) => (v === UNKNOWN ? "?" : `'${v}`);
  const vars = [...ctx.vars].map(([k, v]) => `${k}=${v.unset ? "!" : val(v.value)}${v.exported ? "x" : ""}${v.refSafe ? "r" : ""}${v.blankless ? "b" : ""}`).sort();
  const cwds = ctx.cwds.map(val).sort();
  const positional = ctx.positional ? ctx.positional.map(val) : ["-"];
  return JSON.stringify([action.text, cwds, vars, positional, !!ctx.appended, ctx.replace ?? null, ctx.feed ?? null, ctx.readonly.size]);
}

/**
 * The value a variable has after an operation that may or may not have changed it (it ran only
 * conditionally, in a pipeline or in the background): the old entry when the new one agrees with it,
 * else a run-time value.
 */
function maybeSet(vars, name, entry) {
  const old = vars.get(name);
  if (old && old.value === entry.value && !!old.unset === !!entry.unset) return;
  vars.set(name, { value: UNKNOWN, exported: !!(old?.exported || entry.exported), refSafe: false });
}

/**
 * Records a shell variable. A variable assigned a second, different value (for example only on one
 * branch of `cond && X=…`) has no single known value: it becomes unknown.
 */
function setVar(vars, name, value, exported, refSafe = false, unconditional = false, blankless = false) {
  const old = vars.get(name);
  // A value an earlier loop iteration may have left (widened) is replaced by an assignment that always runs.
  const prev = old?.widened && unconditional ? undefined : old;
  const known = prev && !prev.unset ? prev.value : undefined;
  const next = known !== undefined && known !== value ? UNKNOWN : value;
  // `B=$(git branch --show-current)` keeps the ref-name guarantee only while B is never reassigned.
  // So does `N=$((…))` (a value without blanks, see blanklessMaySplit).
  vars.set(name, { value: next, exported: exported || (old?.exported ?? false), refSafe: refSafe && !prev, blankless: blankless && !prev });
}

/**
 * Branch state of the repositories this command line touches. `git checkout`/`switch` (and other
 * commands that move HEAD) earlier in the line change the branch a later bare / HEAD push uses, so the
 * possible branches of each repository (keyed by its git directory) are tracked across the whole line,
 * including subshells and nested shells: unlike `cd`, a checkout persists after a subshell exits.
 * `any` holds branches switched to in a repository that could not be identified (they may apply to
 * any repository); `pushDefault` / `upstreamMain` record push configuration written earlier in the line.
 */
function newHeads() {
  return { map: new Map(), orig: new Map(), any: new Set(), pushDefault: false, upstreamMain: false };
}

function snapshotHeads(ctx) {
  return new Map([...ctx.heads.map].map(([repo, set]) => [repo, new Set(set)]));
}

/** After a list boundary (`;`, `||`, newline) a failed checkout may have left the earlier branch. */
function mergeHeads(ctx, snapshot) {
  const h = ctx.heads;
  for (const [repo, set] of h.map) for (const v of snapshot.get(repo) ?? h.orig.get(repo) ?? [UNKNOWN]) set.add(v);
}

function enter(ctx) {
  if (ctx.depth > MAX_DEPTH) throw new Deny("the command nests shells or substitutions too deeply to be checked");
  step(ctx);
}

// Evaluation budget: the hook must decide well within its timeout (.claude/settings.json), because a hook
// that times out does not block the command. A command line that needs more work than this is denied.
const MAX_STEPS = 200000;
const BUDGET_MS = 4000;

/** Counts one unit of evaluation work; denies once the step or time budget is spent (fail closed). */
function step(ctx) {
  const b = ctx.loops;
  if (++b.steps > MAX_STEPS) throw new Deny(TOO_MUCH_ANALYSIS);
  if ((b.steps & 63) !== 0) return;
  const now = Date.now();
  if (now > b.deadline) throw new Deny(TOO_MUCH_ANALYSIS);
  // The in-thread check hands over to the worker once its own (shorter) limits are reached.
  if (fast.active && (now > fast.deadline || ((b.steps & 4095) === 0 && process.memoryUsage().heapUsed - fast.heapBase > FAST_HEAP_GROWTH))) {
    throw new Escalate();
  }
}

const TOO_MUCH_ANALYSIS = "the command needs too much analysis to be checked within the hook's time limit";

/**
 * For each node, the operator that ends the and-or list it belongs to (`a && b | c &`: "&" for all three):
 * bash runs the whole list in the background when that operator is `&`.
 */
function listEnds(nodes) {
  const ends = new Array(nodes.length);
  let end = null;
  for (let n = nodes.length - 1; n >= 0; n--) {
    const op = nodes[n].op;
    if (op !== "&&" && op !== "||" && op !== "|") end = op;
    ends[n] = end;
  }
  return ends;
}

function evaluate(nodes, ctx) {
  enter(ctx);
  let listStart = ctx.cwds.slice();
  let headStart = snapshotHeads(ctx);
  let piped = null;
  let prevOp = null;
  const ends = listEnds(nodes);
  // The earlier commands of the pipeline being evaluated (jobs: see backgroundJob).
  let members = [];
  for (let n = 0; n < nodes.length; n++) {
    const node = nodes[n];
    const background = ends[n] === "&";
    // A command of a background list, or of a pipeline (whose commands run at the same time), may still
    // run after the commands that follow it: it is checked again after them, from the state it started in.
    const job = background || node.op === "|" ? backgroundJob(ctx, node, piped) : null;
    // An assignment that runs whatever came before it: not after && / ||, not in a pipeline or in the
    // background, and not inside a compound command or function that itself runs only conditionally.
    const unconditional = !ctx.conditional && prevOp !== "&&" && prevOp !== "||" && !piped && node.op !== "|" && !background;
    if (unconditional || node.type === "cmd") evalNode(node, ctx, piped, unconditional);
    else {
      ctx.conditional = (ctx.conditional ?? 0) + 1;
      try {
        evalNode(node, ctx, piped);
      } finally {
        ctx.conditional--;
      }
    }
    checkPromptVariable(ctx.vars);
    if (background) addJob(ctx, job);
    else if (node.op === "|") members.push(job);
    if (node.op !== "|") {
      // The earlier commands of a pipeline may still be running when its last one has run.
      if (members.length > 0 && !background) runJobs(ctx, members);
      members = [];
    }
    prevOp = node.op;
    piped = node.op === "|" ? `${piped ? `${piped} | ` : ""}${node.raw ?? ""}` : null;
    if (node.op === "||") {
      ctx.cwds = union(ctx.cwds, listStart);
      mergeHeads(ctx, headStart);
    } else if (node.op !== "&&" && node.op !== "|") {
      // A failed `cd X && …` (or `git checkout X && …`) leaves things as they were for whatever follows.
      ctx.cwds = union(ctx.cwds, listStart);
      mergeHeads(ctx, headStart);
      listStart = ctx.cwds.slice();
      headStart = snapshotHeads(ctx);
    }
    runTraps(ctx);
  }
}

const MAX_TRAPS = 64;
// Background commands (jobs, see backgroundJob) and traps of background processes recorded for one line.
const MAX_JOBS = 256;

/**
 * trap ACTION SIGNAL…: the action runs later, when the signal comes. EXIT runs it when the shell ends
 * (also through `exit`, set -e or a signal, after any command), ERR after a failing command, DEBUG before
 * every command, RETURN after a function: each in the state the shell is in then, not the one at the
 * `trap` command. So every trap action set so far in this shell is checked again after each later
 * command (and so in the final state), and what it may change (DEBUG: git checkout main) is joined into
 * the state the following commands see. Traps are never removed (`trap - EXIT` keeps checking: fail closed).
 */
function registerTrap(fields, cc) {
  const args = fields.slice(1);
  if (args.some((f) => !f.unknown && /^-[lp]+$/.test(f.text))) return; // trap -p / -l only print
  const operands = args.filter((f) => f.unknown || f.text !== "--");
  const action = operands[0];
  if (!action || operands.length < 2 || (!action.unknown && (action.text === "-" || action.text.trim() === ""))) return;
  const traps = cc.ctx.traps;
  // A trap set in a subshell, coprocess, process substitution or shell that runs in the background may
  // fire (its EXIT when that process ends) after any later command of the line: it is checked after each
  // of them too, in the state of the process that set it and the branches as the line leaves them. This
  // comes before the duplicate check below: a subshell starts with a copy of its parent's traps (forkCtx),
  // so the same text set again there is already in `traps`, yet it fires in this process's state.
  if (cc.ctx.async && ![...cc.ctx.asyncTraps].some((e) => e.ctx === cc.ctx && !e.job && e.action.text === action.text)) {
    if (cc.ctx.asyncTraps.size >= MAX_TRAPS) throw new Deny("the command sets too many trap actions to be checked");
    cc.ctx.asyncTraps.add({ action, ctx: cc.ctx });
  }
  if (traps.has(action.text)) return;
  if (traps.size >= MAX_TRAPS) throw new Deny("the command sets too many trap actions to be checked");
  traps.set(action.text, action);
}

/** Checks every trap action of the shell in its current state (not inside a trap action itself). */
function runTraps(ctx) {
  if ((ctx.traps.size === 0 && ctx.asyncTraps.size === 0) || ctx.inTrap) return;
  const before = saveState(ctx);
  // Nothing to do when the state (and the traps and functions) are those of the last check.
  if (ctx.trapChecked && sameState(ctx, ctx.trapChecked, before)) return;
  ctx.inTrap = true;
  ctx.conditional = (ctx.conditional ?? 0) + 1;
  try {
    for (const action of ctx.traps.values()) {
      runScript(action, { ctx, vars: ctx.vars, cwds: ctx.cwds, stdin: null, piped: null, appended: false, op: null }, { sameShell: true });
    }
    for (const entry of ctx.asyncTraps) if (entry.ctx !== ctx && !entry.ctx.inTrap) runAsyncTrap(entry);
  } finally {
    ctx.inTrap = false;
    ctx.conditional--;
  }
  // The action may or may not have run by now.
  restoreState(ctx, joinStates(ctx, [before, saveState(ctx)]));
  ctx.trapChecked = saveState(ctx);
}

/**
 * A trap a background process set, checked in that process's own state (its directory and variables;
 * the branch state is shared, so it sees the checkouts made since). What the action changes in that
 * process's directories and variables is put back; a checkout it makes stays (joined by runTraps).
 * A job (see backgroundJob) starts from a fixed state, so it is checked again only when the state the
 * line shares (branches, written files, functions, aliases, readonly variables, exports) has changed.
 */
function runAsyncTrap(entry) {
  const { action, ctx, job } = entry;
  if (job && entry.checked && sameShared(ctx, entry.checked)) return;
  const cwds = ctx.cwds.slice();
  const vars = new Map(ctx.vars);
  ctx.inTrap = true;
  ctx.conditional = (ctx.conditional ?? 0) + 1;
  try {
    if (job) job(ctx);
    else runScript(action, { ctx, vars: ctx.vars, cwds: ctx.cwds, stdin: null, piped: null, appended: false, op: null }, { sameShell: true });
  } finally {
    ctx.inTrap = false;
    ctx.conditional--;
    ctx.cwds = cwds;
    ctx.vars.clear();
    for (const [k, v] of vars) ctx.vars.set(k, v);
  }
  if (job) entry.checked = sharedState(ctx);
}

/** The part of the state that every context of the line shares (what a job's check depends on besides its own). */
function sharedState(ctx) {
  const w = ctx.writes;
  const key = [w.paths.size, w.names.size, w.unknown, aliasCount(ctx), functionCount(ctx), ctx.readonly.size, ctx.exports.all, ctx.exports.names.size, [...ctx.calling].join(" ")].join(":");
  return { heads: cloneHeads(ctx.heads), key };
}

function sameShared(ctx, saved) {
  const now = sharedState(ctx);
  return now.key === saved.key && headsWithin(ctx, now.heads, saved.heads) && headsWithin(ctx, saved.heads, now.heads);
}

const jobKeys = new WeakMap();
let jobCount = 0;

/** A number that names a node (or other parsed object) in job signatures. */
function jobKey(obj) {
  let key = jobKeys.get(obj);
  if (key === undefined) {
    key = ++jobCount;
    jobKeys.set(obj, key);
  }
  return key;
}

/**
 * A command that runs in the background (`cmd &`, every command of `a && b &`) or in a pipeline runs in a
 * process of its own that may still run its commands, and fire the traps it sets, after any later command
 * of the line: `git push origin HEAD & git checkout main` may push main. A job is that command and a copy of
 * the shell state it starts from (a subshell: its directories and variables; the branch state is shared, so
 * it sees the checkouts made since). runTraps checks it again, like an async trap, after every later command.
 */
function backgroundJob(ctx, node, piped) {
  const command = { ...node, op: null };
  return laterJob(ctx, jobKey(node), (c) => evalNode(command, c, piped));
}

/** A job that runs `run(ctx)` in a copy of the state of `ctx` now; `key` names what it runs. */
function laterJob(ctx, key, run) {
  return { ctx: { ...forkCtx(ctx), inTrap: false, trapChecked: null }, key, job: run };
}

/**
 * Records a job (or any other run-later check: `job(ctx)` re-runs it in `ctx`) to be checked after every
 * later command of the line. One that would be checked exactly like one already recorded (same command,
 * directories and variables) is not added again, so a loop that starts it on each iteration reaches its
 * fixed point.
 */
function addJob(ctx, entry) {
  entry.sig = trapSignature({ action: { text: `\0job ${entry.key}` }, ctx: entry.ctx });
  for (const e of ctx.asyncTraps) if (e.sig === entry.sig) return;
  if (ctx.asyncTraps.size >= MAX_JOBS) throw new Deny("the command starts too many background commands to be checked");
  ctx.asyncTraps.add(entry);
}

/** Checks jobs once more now (the earlier commands of a pipeline, after its last one). */
function runJobs(ctx, jobs) {
  const before = saveState(ctx);
  ctx.conditional = (ctx.conditional ?? 0) + 1;
  try {
    for (const entry of jobs) if (!entry.ctx.inTrap) runAsyncTrap(entry);
  } finally {
    ctx.conditional--;
  }
  restoreState(ctx, joinStates(ctx, [before, saveState(ctx)]));
}

/** True when two saved states hold the same directories, branches, variables, writes and functions. */
function sameState(ctx, a, b) {
  if (a.writes !== b.writes || a.fns !== b.fns || a.vars.size !== b.vars.size) return false;
  if (!subsetOf(a.cwds, b.cwds) || !subsetOf(b.cwds, a.cwds)) return false;
  if (!headsWithin(ctx, a.heads, b.heads) || !headsWithin(ctx, b.heads, a.heads)) return false;
  for (const [name, v] of a.vars) if (!sameVar(v, b.vars.get(name))) return false;
  return true;
}

const INPUT_OPS = new Set(["<", "<<<", "<&", "<>"]);

/**
 * Standard input of a command or compound command: its own input redirection (a here-string, a
 * here-document, `< <(producer)`; a file gives { stdin: null }), else the pipe it reads from, else the
 * input of the enclosing compound command or shell (ctx.input: `… | while read x; do …; done`, `{ …; } <<<
 * '…'`, `echo … | bash -c '…'`). Expands the redirection words and records the files they write
 * (also for `( … ) > file` and `>&file`, GF-0030).
 */
function commandInput(node, ctx, piped) {
  let stdin = null;
  let own = node.heredocs.length > 0;
  for (const r of node.redirs) {
    if (r.fdVar) assignFdVariable(r.fdVar, ctx);
    const fields = expandWord(r.word, ctx, { redirect: true }).fields;
    if (INPUT_OPS.has(r.op)) own = true;
    if (r.op === "<<<") stdin = { text: fields.map((f) => f.text).join(" ") };
    // `< <(producer)`: standard input is produced by a command at run time.
    else if (r.op === "<" && fields.some((f) => f.proc)) stdin = { text: UNK, proc: true };
    else recordRedirect(ctx, r.op, fields);
  }
  for (const doc of node.heredocs) {
    // An unquoted heredoc's $(…) run now; its $var / $(…) parts are unknown (UNK) in the text.
    const text = doc.quoted ? doc.body : doc.segs.map((seg) => segText(seg, ctx, true)).join("");
    stdin = { text };
  }
  if (own) return { stdin, piped };
  if (piped) return { stdin: null, piped };
  return { stdin: ctx.input?.stdin ?? null, piped: ctx.input?.piped ?? null };
}

/**
 * {NAME}<file: bash assigns NAME the number of the descriptor it opens, a value without blanks (read -u
 * $fd stays one word). BASH_CMDS / BASH_ALIASES there name the command or alias table: denied. Another
 * shell (ctx.foreign) assigns nothing; a readonly NAME keeps its value (the redirection fails).
 */
function assignFdVariable(name, ctx) {
  if (TABLE_NAME.test(name)) throw tableDeny(name);
  if (ctx.foreign) return;
  const entry = { value: UNKNOWN, exported: ctx.vars.get(name)?.exported ?? false, blankless: true };
  if (mayBeReadonly(ctx, name)) maybeSet(ctx.vars, name, entry);
  else ctx.vars.set(name, entry);
}

/** Runs `fn` with ctx.input set to `input` (the standard input commands inside inherit). */
function withInput(ctx, input, fn) {
  const saved = ctx.input;
  ctx.input = input.stdin || input.piped ? input : null;
  try {
    return fn();
  } finally {
    ctx.input = saved;
  }
}

const NOT_FOUND_HOOK = "command_not_found_handle";
const NOT_FOUND_HOOK_REASON = "a command line that defines command_not_found_handle (which bash runs for every command it cannot find) cannot be checked";

function evalNode(node, ctx, piped, unconditional = false) {
  step(ctx);
  // Substitutions in the words of a pipeline element read that element's standard input.
  const outer = piped ? { stdin: null, piped } : (ctx.input ?? { stdin: null, piped: null });
  if (node.type !== "cmd") {
    // `time { …; }`, `time if …`: where `time` may be the program (sh / dash, or bash in POSIX mode before
    // `-p`), its compound command is words for the program up to the first `;` or newline, and the commands
    // after them run in this shell, in a state the keyword reading does not describe (dash runs `time {
    // unset B; git push origin "$B"` as the program `time` and then the push, with B unchanged).
    if (node.timed && (ctx.foreign || (node.timed.dashed && posixMode(ctx))))
      throw new Deny("`time` before a compound command in a shell that may not have the time keyword (sh, dash, bash in POSIX mode with time -p) runs the time program instead, and what follows cannot be checked");
    if (!node.defines) return evalCompound(node, ctx, outer, piped);
    // bash calls command_not_found_handle by itself for every command it cannot find, which the guard
    // cannot tell apart from one it can: a line that defines it is not checked.
    if (node.defines === NOT_FOUND_HOOK) throw new Deny(NOT_FOUND_HOOK_REASON);
    // NAME() compound: the body is checked where it is defined, but it does not run there: what it would
    // change (unset B, cd, git checkout, a trap it sets) is put back. Calls check it again in the state
    // where they run, so a trap set in the body counts from the first place the function may be called.
    // So are the aliases it defines and the traps it sets in a background process.
    const saved = saveState(ctx);
    const traps = [...ctx.traps];
    const asyncTraps = [...ctx.asyncTraps];
    const aliases = [...ctx.aliases].map(([name, values]) => [name, new Set(values)]);
    ctx.jumps.push([]);
    ctx.conditional = (ctx.conditional ?? 0) + 1;
    try {
      evalCompound(node, ctx, outer, piped);
    } finally {
      ctx.jumps.pop();
      ctx.conditional--;
      restoreState(ctx, saved);
      ctx.traps.clear();
      for (const [text, action] of traps) ctx.traps.set(text, action);
      ctx.asyncTraps.clear();
      for (const entry of asyncTraps) ctx.asyncTraps.add(entry);
      ctx.aliases.clear();
      for (const [name, values] of aliases) ctx.aliases.set(name, values);
    }
    defineFunction(ctx, node);
    return;
  }
  const aliased = aliasExpansions(node, ctx);
  if (aliased.length > 0) return evalAliased(node, ctx, piped, aliased);
  return evalCommand(node, ctx, piped, unconditional, outer);
}

// ---------------------------------------------------------------------------------------------
// Prompt strings. bash expands PS4 as a prompt string before every command it traces (set -x, set -o
// xtrace, bash -x, SHELLOPTS=xtrace, or a script that turns it on), and ${X@P} expands X's value the same
// way: parameter expansion, command substitution and arithmetic run on the value. compgen -W expands its
// word list like that too. So a value that may hold a command substitution ($(…), `…`), arithmetic
// ($((…)), $[…], whose subscripts run code) or an expansion other than $NAME / ${NAME} / ${NAME[N]}
// (${X:-$(…)}, ${a[$i]}) runs code the guard cannot see: denied, as is such a value known only at run
// time. A prompt's \NNN escape gives any character ($ included) before the expansion: denied too.
// ---------------------------------------------------------------------------------------------

const PROMPT_CODE =
  "a prompt string (PS4, which set -x / bash -x expands before every traced command, or ${X@P}) or a compgen -W word list that may hold a command substitution, arithmetic or a value computed at run time runs commands that cannot be checked";

/** True when expanding `value` (a prompt string or compgen -W list) may run code; `prompt`: \NNN counts. */
function expansionMayRunCode(value, prompt = true) {
  if (value === UNKNOWN || /[\uE000-\uE009]/.test(value)) return true;
  const rest = value.replace(/\$\{[A-Za-z_][A-Za-z0-9_]*(?:\[[0-9]+\])?\}/g, "");
  return /\$[({[]|`/.test(rest) || (prompt && /\\[0-7]/.test(rest));
}

/** Denies when PS4 (in `vars`) may hold a value whose prompt expansion runs code. */
function checkPromptVariable(vars) {
  const v = vars.get("PS4");
  if (v && !v.unset && expansionMayRunCode(v.value)) throw new Deny(PROMPT_CODE);
}

/** ${X@P}: X's value is expanded as a prompt string (`name` "" when it is not a plain variable: denied). */
function checkPromptTransform(name, ctx) {
  if (!name || expansionMayRunCode(lookupVar(ctx, name))) throw new Deny(PROMPT_CODE);
}

/** A simple command: expands its words, then checks it (analyzeVariants). */
// BASH_CMDS is bash's table of command names and the files they run (like `hash -p FILE NAME`): an assignment
// to it (BASH_CMDS[ls]=/usr/bin/git, BASH_CMDS=(…), declare -A BASH_CMDS=…, read -a BASH_CMDS) makes a
// harmless-looking command name run git. (A nameref to it needs declare -n, which is denied.) BASH_ALIASES is
// bash's table of aliases (like `alias NAME=VALUE`): an assignment to it (BASH_ALIASES[g]='git push origin
// main', BASH_ALIASES+=(…), declare BASH_ALIASES[g]=…, printf -v 'BASH_ALIASES[g]' …) defines an alias whose
// command line the guard does not see. Every assignment to either table is denied, as is naming either in
// arithmetic (checkSubscripts), as a for / select loop variable or as a {NAME} redirection variable.
const HASH_TABLE_WORD = /^BASH_(?:CMDS|ALIASES)(?:\[|\+?=)/;
const TABLE_NAME = /^BASH_(?:CMDS|ALIASES)$/;
const HASH_TABLE = "changing the shell's command table (hash -p, an assignment to BASH_CMDS) makes a command name run another program and cannot be checked";
const ALIAS_TABLE = "an assignment to BASH_ALIASES defines a shell alias, whose command line cannot be checked";
/** The denial for an assignment to the table `name` (BASH_CMDS or BASH_ALIASES, possibly with a subscript). */
const tableDeny = (name) => new Deny(name.startsWith("BASH_ALIASES") ? ALIAS_TABLE : HASH_TABLE);

function evalCommand(node, ctx, piped, unconditional, outer) {
  const expanded = withInput(ctx, outer, () => node.words.map((w) => expandWord(w, ctx)));
  for (const e of expanded) for (const v of [...e.variants, ...(e.assignVariants ?? [])]) for (const f of v) if (HASH_TABLE_WORD.test(f.text)) throw tableDeny(f.text);
  const { stdin, piped: pipedIn } = withInput(ctx, outer, () => commandInput(node, ctx, piped));
  piped = pipedIn;
  // `time` is the shell keyword (which runs its command in this shell, as if `time` were not there) only as
  // the unquoted first word, with no prefix assignment or redirection before it; `\time`, "time", `X=1
  // time`, `>f time` and `command time` run the program. The keyword takes one unquoted -p and then --:
  // `time "-p" cmd` and `time -p -p cmd` run the command -p. The keyword's words are dropped here, so what
  // follows is read like a command of its own: `time B=main` assigns B in this shell, `time B=x cmd` gives
  // cmd a prefix assignment. After the keyword (and its -p / --) the shell reads a pipeline again, so an
  // unquoted `time` or `!` there is the keyword once more: `time time B=main`, `time -p -- time B=main` and
  // `time time ! B=main` assign B in this shell too.
  // Only bash is sure to have the keyword: a script that sh (dash here, which has none), another shell, su
  // -c, a git alias … runs may read `time` as the program, and so does bash in POSIX mode when the next
  // word starts with "-" (`time -p unset B` runs /usr/bin/time). Where `time` may be either, the command
  // is read both ways (`starts`: the word each reading's command begins at) and the state after it is the
  // union of the readings: `sh -c 'time unset B'` may leave B as it was.
  const starts = [];
  let k = 0;
  if (node.words[0]?.raw === "time" && node.words[0].start === node.start) {
    for (;;) {
      const w = node.words[k]?.raw;
      if (w === "!") {
        k++;
        continue;
      }
      if (w !== "time") break;
      if (ctx.foreign || (posixMode(ctx) && node.words[k + 1]?.raw?.startsWith("-"))) starts.push(k);
      k++;
      if (node.words[k]?.raw === "-p") k++;
      if (node.words[k]?.raw === "--") k++;
    }
  }
  starts.push(k);
  const run = (first, unconditional) => {
    let k = first;
    const assigns = [];
    while (k < expanded.length && expanded[k].assign) assigns.push(expanded[k++].assign);
    // A[x]=value: the subscript is evaluated as arithmetic (x's value too, which may hold $(…) or assign).
    for (const a of assigns) if (a.subscript) checkElementSubscript(a.subscript, scanCc(ctx));
    let rest = expanded.slice(k);
    // set -k: an assignment-shaped argument anywhere (git push origin HEAD GIT_DIR=…) goes to the environment.
    if (ctx.keyword && rest.slice(1).some((e) => e.assign)) throw new Deny(KEYWORD_OPTION);
    // export A=$X, local A=$X …: assignments, not split (an ordinary command's A=$X argument is split).
    if (isDeclaration(rest)) rest = rest.map((e) => (e.assign ? { ...e, variants: e.assignVariants } : e));
    if (rest.every((e) => e.variants.every((v) => v.length === 0))) {
      for (const a of assigns) setVar(ctx.vars, a.name, a.value, false, a.refSafe, unconditional, a.blankless);
      return;
    }
    const vars = new Map(ctx.vars);
    for (const a of assigns) vars.set(a.name, { value: a.value, exported: true });
    analyzeVariants(rest, { ctx, vars, stdin, piped, appended: ctx.appended ?? false, replace: ctx.replace ?? null, feed: ctx.feed ?? null, op: node.op, unconditional });
    persistPrefixAssignments(rest, assigns, ctx);
  };
  if (starts.length === 1) return run(k, unconditional);
  const start = saveState(ctx);
  const outcomes = [];
  ctx.conditional = (ctx.conditional ?? 0) + 1;
  try {
    for (const s of starts) {
      restoreState(ctx, start);
      run(s, false);
      outcomes.push(saveState(ctx));
    }
  } finally {
    ctx.conditional--;
  }
  restoreState(ctx, joinStates(ctx, outcomes));
}

// ---------------------------------------------------------------------------------------------
// Shell aliases. `alias NAME=VALUE` defines one; bash replaces an unquoted command word that names an
// alias by its value (and, when the value ends in a blank, the next word too) before it parses the
// command, also inside eval and in later lines. A command whose word names an alias defined anywhere
// earlier in the line is checked both as written and with every value the alias may have: the
// expanded text is parsed and checked in this shell (a function it calls, a trap it sets, a branch it
// switches all count from there).
// ---------------------------------------------------------------------------------------------

const MAX_ALIASES = 64;
const MAX_ALIAS_TEXTS = 16;
const ASSIGNMENT_WORD = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;

function aliasCount(ctx) {
  let n = 0;
  for (const values of ctx.aliases?.values() ?? []) n += values.size;
  return n;
}

/** Records `alias NAME=VALUE` (every value a name is given is kept). */
function defineAlias(ctx, name, value) {
  const values = ctx.aliases.get(name) ?? new Set();
  if (values.has(value)) return;
  if (aliasCount(ctx) >= MAX_ALIASES) throw new Deny("the command defines too many shell aliases to be checked");
  values.add(value);
  ctx.aliases.set(name, values);
}

/**
 * The texts a simple command may become through alias expansion: [{ text, names }] (none when its
 * command word names no alias). The command word is the first word after any NAME=value words.
 */
function aliasExpansions(node, ctx) {
  if (ctx.aliases.size === 0 || node.raw == null || node.start == null) return [];
  let k = 0;
  while (k < node.words.length && ((node.words[k].segs[0]?.k === "lit" && !node.words[k].segs[0].q && ASSIGNMENT_WORD.test(node.words[k].segs[0].v)) || elementAssignment(node.words[k].segs, ctx))) k++;
  const nameAt = (i, chosen) => {
    const w = node.words[i];
    // Only an unquoted word without escapes or expansions is looked up (its source text is its value).
    if (!w || w.start == null || w.segs.length !== 1 || w.segs[0].k !== "lit" || w.segs[0].q || w.raw !== w.segs[0].v) return null;
    if (!ctx.aliases.has(w.raw) || ctx.aliasing.has(w.raw) || chosen.some((c) => c.name === w.raw)) return null;
    return w.raw;
  };
  const results = [];
  const walk = (i, chosen) => {
    const name = nameAt(i, chosen);
    if (!name) {
      if (chosen.length > 0) results.push(chosen);
      return;
    }
    for (const value of ctx.aliases.get(name)) {
      const next = [...chosen, { i, name, value }];
      // A value that ends in a blank: the next word is looked up as an alias too.
      if (/[ \t]$/.test(value)) walk(i + 1, next);
      else results.push(next);
      if (results.length > MAX_ALIAS_TEXTS) throw new Deny("a command whose aliases may expand in too many ways cannot be checked");
    }
  };
  walk(k, []);
  if (results.length > 0 && node.heredocs.length > 0) throw new Deny("an alias used with a here-document cannot be checked");
  return results.map((chosen) => {
    let text = node.raw;
    for (const { i, value } of [...chosen].sort((a, b) => b.i - a.i)) {
      const w = node.words[i];
      const at = w.start - node.start;
      text = text.slice(0, at) + value + text.slice(at + w.raw.length);
    }
    return { text, names: chosen.map((c) => c.name) };
  });
}

/**
 * A command whose word names an alias: checked with each expansion and as written (an alias defined
 * on the same line as its use is not expanded there by bash), from the same state; the state after it
 * is the union of the outcomes.
 */
function evalAliased(node, ctx, piped, aliased) {
  const start = saveState(ctx);
  const outcomes = [];
  ctx.conditional = (ctx.conditional ?? 0) + 1;
  try {
    for (const { text, names } of aliased) {
      restoreState(ctx, start);
      let nodes;
      try {
        nodes = new Parser(text).parse();
      } catch (e) {
        if (e instanceof ParseError) throw new Deny("an alias whose expansion cannot be parsed cannot be checked");
        throw e;
      }
      // The operator after the command (& or |) applies to the last command of its expansion.
      if (nodes.length > 0) nodes[nodes.length - 1].op = node.op;
      for (const name of names) ctx.aliasing.add(name);
      ctx.depth++;
      try {
        withInput(ctx, piped ? { stdin: null, piped } : (ctx.input ?? { stdin: null, piped: null }), () => evaluate(nodes, ctx));
      } finally {
        ctx.depth--;
        for (const name of names) ctx.aliasing.delete(name);
      }
      outcomes.push(saveState(ctx));
    }
    restoreState(ctx, start);
    evalCommand(node, ctx, piped, false, piped ? { stdin: null, piped } : (ctx.input ?? { stdin: null, piped: null }));
    outcomes.push(saveState(ctx));
  } finally {
    ctx.conditional--;
  }
  restoreState(ctx, joinStates(ctx, outcomes));
}

/**
 * Subshells and compound commands. Every command inside is checked like a top-level command, with the
 * standard input of the compound command. Alternatives (if/elif/else, case arms) are each evaluated
 * from the state they start in, and the shell state afterwards (directories, variables, branches) is the
 * union of their outcomes. Loops are run to a fixed point (evalLoop).
 */
function evalCompound(node, ctx, outer, piped) {
  const input = withInput(ctx, outer, () => commandInput(node, ctx, piped));
  if (node.type === "group") {
    const sub = forkCtx(ctx);
    // ( … ) & and ( … ) | …: the subshell may still be running (and its EXIT trap still to come) while
    // the commands after it run.
    if (node.op === "&" || node.op === "|") return inAsync(sub, () => withInput(sub, input, () => evaluate(node.body, sub)));
    return withInput(sub, input, () => evaluate(node.body, sub));
  }
  return withInput(ctx, input, () => {
    switch (node.type) {
      case "brace":
        return evaluate(node.body, ctx);
      case "arith":
        return evalArith(node.text, node.segs, ctx);
      case "if": {
        const outcomes = [];
        for (const { cond, body } of node.clauses) {
          evaluate(cond, ctx);
          const tested = saveState(ctx);
          evaluate(body, ctx);
          outcomes.push(saveState(ctx));
          restoreState(ctx, tested); // the next elif / else runs after this condition failed
        }
        if (node.elseBody) evaluate(node.elseBody, ctx);
        outcomes.push(saveState(ctx));
        return restoreState(ctx, joinStates(ctx, outcomes));
      }
      case "loop":
        return evalLoop(ctx, { cond: () => evaluate(node.cond, ctx), body: () => evaluate(node.body, ctx) });
      case "for":
        return evalFor(node, ctx);
      case "case":
        return evalCase(node, ctx);
      default:
        throw new Error(`unknown node type ${node.type}`);
    }
  });
}

/** case WORD in PATTERN) LIST ;; …: each arm from the state its patterns are tested in; ;& and ;;& carry on. */
function evalCase(node, ctx) {
  expandWord(node.word, ctx);
  let tested = saveState(ctx);
  let carried = null; // the state after an arm that ended with ;& (the next body runs too)
  const outcomes = [];
  for (const arm of node.arms) {
    restoreState(ctx, tested);
    for (const p of arm.patterns) expandWord(p, ctx);
    tested = saveState(ctx);
    restoreState(ctx, carried ? joinStates(ctx, [tested, carried]) : tested);
    evaluate(arm.body, ctx);
    const after = saveState(ctx);
    outcomes.push(after);
    carried = arm.term === ";&" ? after : null;
    if (arm.term === ";;&") tested = joinStates(ctx, [tested, after]); // the remaining patterns are tested too
  }
  outcomes.push(tested); // no pattern matched
  restoreState(ctx, joinStates(ctx, outcomes));
}

/**
 * for NAME in WORDS; do …; done (and select): NAME takes each word in turn (alternatives); words or a
 * list computed at run time ($(…), "$@", a file-name pattern) make it a run-time value, ref-safe only when the
 * list is a single ref-printing substitution. for ((init; cond; step)) checks its expressions.
 */
function evalFor(node, ctx) {
  if (node.arith !== undefined) {
    return evalLoop(ctx, { cond: () => evalArith(node.arith, node.segs, ctx), body: () => evaluate(node.body, ctx) });
  }
  // for BASH_CMDS in /usr/bin/git (select too) assigns the table's element 0: the command or alias table.
  if (TABLE_NAME.test(node.name)) throw tableDeny(node.name);
  const fields = node.words ? node.words.flatMap((w) => expandWord(w, ctx).fields) : null;
  let value = UNKNOWN;
  // select takes NAME from a reply read at run time (empty for an invalid reply), and ends at end of
  // input without changing NAME: a run-time value, and the state before the loop is one of its outcomes.
  // A word with a file-name pattern (-*, gi[t], --f*, src/*.ts) takes the names of the files it matches,
  // known only at run time (a file called -vB, git or --force): NAME is then a run-time value, so "$NAME"
  // is a run-time word wherever it is used (a printf / read option, a command name, a push option).
  if (!node.select && fields && fields.length > 0 && !fields.some((f) => f.unknown || f.pattern || f.glob)) {
    value = fields.length === 1 ? fields[0].text : `${ALT_L}${fields.map((f) => f.text).join(ALT_SEP)}${ALT_R}`;
  }
  const refSafe = !node.select && value === UNKNOWN && fields?.length === 1 && fields[0].refSafe === true;
  // A readonly NAME cannot be assigned: bash stops the loop with NAME unchanged.
  const readonly = mayBeReadonly(ctx, node.name);
  const bind = () => {
    const entry = { value, exported: ctx.vars.get(node.name)?.exported ?? false, refSafe };
    if (readonly) maybeSet(ctx.vars, node.name, entry);
    else ctx.vars.set(node.name, entry);
  };
  // A loop that runs only conditionally (after && / ||, in a pipeline or in the background, which run in a
  // subshell) may leave NAME as it was before: the state before the loop is one of its outcomes.
  evalLoop(ctx, { bind, body: () => evaluate(node.body, ctx), zero: node.select || readonly || value === UNKNOWN || (ctx.conditional ?? 0) > 0 });
}

const MAX_LOOP_PASSES = 1024;
const MAX_FUNCTION_CALLS = 256;
const JUMPS = new Set(["break", "continue", "return"]);
const MAX_CONCRETE_PASSES = 4;
const MAX_LOOP_CWDS = 16;

/** Number of function bodies defined so far (definitions only accumulate). */
function functionCount(ctx) {
  let n = 0;
  for (const bodies of ctx.functions.values()) n += bodies.size;
  return n;
}

/** Records a function body. A name defined more than once (on different branches) keeps every body. */
function defineFunction(ctx, node) {
  const bodies = ctx.functions.get(node.defines) ?? new Set();
  bodies.add(node);
  ctx.functions.set(node.defines, bodies);
}

/**
 * A call of a shell function defined earlier in the command line: every body the name may have is
 * checked again in the state at the call (the branch or directory may have changed since the
 * definition), with the call's standard input. A function that calls itself is denied: its recursion
 * would need the same fixed point as a loop.
 */
function callFunction(name, cc, args = null) {
  // IFS=- f, B=x f: the prefix assignments are in effect while the body runs (as for eval).
  return withPrefixAssignments(cc, () => callBodies(name, cc, args));
}

function callBodies(name, cc, args) {
  const { ctx } = cc;
  if (ctx.calling.has(name)) throw new Deny("a shell function that calls itself cannot be checked");
  if (++ctx.loops.calls > MAX_FUNCTION_CALLS) throw new Deny("the command calls shell functions too many times to be checked");
  ctx.calling.add(name);
  ctx.conditional = (ctx.conditional ?? 0) + 1;
  // The body sees the call's arguments as $1 … (not the caller's); unknown for a call the line does not show.
  const outerPositional = ctx.positional;
  ctx.positional = args && !args.some(mayBeNone) ? [outerPositional?.[0] ?? name, ...args.map((f) => f.text)] : null;
  try {
    const start = saveState(ctx);
    const outcomes = [];
    // States at a return (or a break/continue that leaves the function's loops) are outcomes too.
    const jumps = [];
    ctx.jumps.push(jumps);
    try {
      for (const body of ctx.functions.get(name)) {
        restoreState(ctx, start);
        evalCompound(body, ctx, { stdin: cc.stdin ?? null, piped: cc.piped ?? null }, null);
        outcomes.push(saveState(ctx), ...jumps.splice(0));
      }
    } finally {
      ctx.jumps.pop();
    }
    restoreState(ctx, joinStates(ctx, outcomes));
  } finally {
    ctx.positional = outerPositional;
    ctx.calling.delete(name);
    ctx.conditional--;
  }
}

/**
 * A call of any of the functions `names` that the guard cannot see (a command name known only at run time,
 * a sourced file, a script that may call an exported function): each may run here, or none, so the state
 * after it is the union of those outcomes.
 */
function mayCallFunctions(names, cc) {
  if (names.length === 0) return;
  const { ctx } = cc;
  const start = saveState(ctx);
  const outcomes = [start];
  for (const name of names) {
    restoreState(ctx, start);
    callFunction(name, cc);
    outcomes.push(saveState(ctx));
  }
  restoreState(ctx, joinStates(ctx, outcomes));
}

/**
 * Functions a sourced file or a script may call without the command line showing the call: every function
 * defined so far for a file sourced into this shell, only the exported ones (`export -f`, `declare -fx`,
 * `set -a`) for a script run as a new process. A function that is running already (the call would be a
 * recursion through the file) is checked from where it was called, not again.
 */
function hiddenCalls(ctx, exportedOnly) {
  const names = [...ctx.functions.keys()].filter((name) => !ctx.calling.has(name));
  return exportedOnly && !ctx.exports.all ? names.filter((name) => ctx.exports.names.has(name)) : names;
}

/**
 * A script file or program run as a new process (`./x.sh`, `bash x.sh`, `python x.py` …) may call any
 * exported function defined so far: each is checked as a possible call in a new shell, which shares the
 * branch state (a trap the function sets fires when that shell ends, so `export -f f; git checkout main;
 * ./x.sh` with f setting an EXIT trap that pushes HEAD is denied).
 */
function scriptMayCallExported(cc) {
  const names = hiddenCalls(cc.ctx, true);
  if (names.length === 0) return;
  const nested = nestedCtx(cc);
  mayCallFunctions(names, { ...cc, ctx: nested, vars: nested.vars, cwds: nested.cwds });
}

/**
 * export -f NAME…, declare/typeset -fx NAME…: the functions are exported (a script run later may call
 * them). A run-time operand may be an option or name any function, so then every function counts.
 */
function exportFunctions(name, fields, options, ctx) {
  const fnOption = options.some((f) => f.text.includes("f"));
  if (fnOption && (name === "export" || options.some((f) => f.text.includes("x")))) {
    for (const f of fields.slice(1)) {
      if (f.unknown) ctx.exports.all = true;
      else if (!f.text.startsWith("-")) ctx.exports.names.add(f.text);
    }
  }
  if (name !== "local" && name !== "readonly" && fields.slice(1).some((f) => f.unknown && !/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(f.text))) ctx.exports.all = true;
}

const KEYWORD_OPTION =
  "a NAME=value argument after set -k / set -o keyword (or bash -k) is an assignment to the command's environment (GIT_DIR=…, GIT_SSH_COMMAND=…), which cannot be checked";

/**
 * set -a / set -o allexport: every function is exported. set -o posix: POSIX mode (see posixMode).
 * set -k / -o keyword: a NAME=value argument of any later command is an assignment to its environment
 * (ctx.keyword: evalCommand denies such an argument). A run-time option may be any of them. Turning an
 * option off again is not followed (the guard keeps the stricter reading).
 */
function setOptions(fields, ctx) {
  for (let k = 1; k < fields.length; k++) {
    const f = fields[k];
    if (f.unknown) {
      if (f.text.startsWith(UNK) || f.split) {
        ctx.exports.all = true;
        ctx.keyword = true;
        ctx.posix = true;
      }
      continue;
    }
    if (f.text === "--" || !/^[-+]/.test(f.text)) break;
    if (/^-[A-Za-z]*a/.test(f.text)) ctx.exports.all = true;
    if (/^-[A-Za-z]*k/.test(f.text)) ctx.keyword = true;
    if (/^[-+][A-Za-z]*o$/.test(f.text)) {
      const value = fields[++k];
      if (!value || !f.text.startsWith("-")) continue;
      if (value.unknown || value.text === "allexport") ctx.exports.all = true;
      if (value.unknown || value.text === "keyword") ctx.keyword = true;
      if (value.unknown || value.text === "posix") ctx.posix = true;
    }
  }
}

// POSIX special builtins: in POSIX mode an assignment before one stays after it (B=main : sets B).
const SPECIAL_BUILTINS = new Set([":", ".", "source", "break", "continue", "eval", "exec", "exit", "export", "readonly", "return", "set", "shift", "times", "trap", "unset"]);

/**
 * True when the shell may be in POSIX mode: sh / dash and the other non-bash shells, bash --posix or
 * -o posix, set -o posix, or POSIXLY_CORRECT set (in this line, or in the environment the hook runs in).
 */
function posixMode(ctx) {
  if (ctx.posix) return true;
  const v = ctx.vars.get("POSIXLY_CORRECT");
  return v ? !v.unset : ENV_POSIX;
}
const ENV_POSIX = process.env.POSIXLY_CORRECT !== undefined || /(?:^|:)posix(?::|$)/.test(process.env.SHELLOPTS ?? "");

/**
 * POSIX mode: the prefix assignments of a command that may be a special builtin (B=main :, IFS=- eval …)
 * stay after it; they may (the name may also be a run-time word, or the mode may not be on), so each
 * such variable keeps its value only when it is unchanged, else it becomes a run-time value.
 */
function persistPrefixAssignments(rest, assigns, ctx) {
  if (assigns.length === 0 || !posixMode(ctx)) return;
  const special = rest[0]?.variants.some((v) => v[0] && (v[0].unknown || (!v[0].text.includes("/") && SPECIAL_BUILTINS.has(v[0].text))));
  if (!special) return;
  for (const a of assigns) maybeSet(ctx.vars, a.name, { value: a.value, exported: false });
}

/**
 * Runs a loop to a fixed point. Each pass binds the loop variable, then runs the condition (`cond`, for
 * while/until and for ((…))) and the body from the union of every state an earlier iteration may leave.
 * A variable a pass changes becomes unknown; directories and branches are followed as sets and become
 * unknown when they keep growing (the directory set then collapses to "unknown" alone). Passes repeat
 * until one adds nothing (no new directory, branch, push configuration, variable change, written file,
 * function or trap action), so a value that needs several iterations to reach a dangerous form
 * (A=$B; B=main) is still seen. The analysis is finite: each variable widens once, directories and
 * branches after MAX_CONCRETE_PASSES, and the written-file, function and trap counts only grow up to
 * their caps; MAX_LOOP_PASSES and the evaluation budget (step) bound it as well. The state after the
 * loop is the union of the state before it (a for loop over a run-time list, or a loop that runs only
 * conditionally, may not run), every state its condition can fail in and every state a pass ends in.
 */
function evalLoop(ctx, { bind = () => {}, cond = null, body, zero = true }) {
  const count = () => {
    if (++ctx.loops.passes > MAX_LOOP_PASSES) throw new Deny("the command nests too many loops to be checked");
  };
  // A for loop over a run-time list may run its body zero times; a while/until loop always runs its condition.
  const exits = cond || !zero ? [] : [saveState(ctx)];
  const widenedVars = new Set();
  let concrete = MAX_CONCRETE_PASSES;
  let cwdsWidened = false;
  let headsWidened = false;
  // States at a break or continue in a pass: the loop may end, or the next iteration start, there.
  const jumps = [];
  ctx.jumps.push(jumps);
  try {
    for (;;) {
      bind();
      const before = saveState(ctx);
      count();
      if (cond) {
        cond();
        exits.push(saveState(ctx));
      }
      body();
      const end = saveState(ctx);
      const after = jumps.length > 0 ? { ...joinStates(ctx, [end, ...jumps.splice(0)]), writes: end.writes, fns: end.fns } : end;
      const cwdsChanged = !cwdsWidened && !subsetOf(after.cwds, before.cwds);
      const headsChanged = !headsWidened && !headsWithin(ctx, after.heads, before.heads);
      const changedVars = [...new Set([...before.vars.keys(), ...after.vars.keys()])].filter(
        (n) => !widenedVars.has(n) && !sameVar(before.vars.get(n), after.vars.get(n)),
      );
      // A file written (or a function defined) in one iteration may be run in the next.
      const grew = after.writes !== before.writes || after.fns !== before.fns;
      if (!cwdsChanged && !headsChanged && changedVars.length === 0 && !grew) {
        exits.push(after);
        return restoreState(ctx, joinStates(ctx, exits));
      }
      // The next iteration may start where any earlier one ended, possibly many times over.
      const widened = joinStates(ctx, [before, after]);
      // Directories and branches are first followed as sets (cd .. after cd $d comes back); one that still
      // grows after MAX_CONCRETE_PASSES passes, or past MAX_LOOP_CWDS directories, becomes unknown.
      concrete--;
      cwdsWidened ||= cwdsChanged && (concrete < 0 || widened.cwds.length > MAX_LOOP_CWDS);
      headsWidened ||= headsChanged && concrete < 0;
      for (const n of changedVars) widenedVars.add(n);
      // Widened directories collapse to "unknown" (any directory): keeping the concrete ones would let
      // `cd $d` / `cd ..` add ever deeper directories (a/a/a…) and new written paths on every pass.
      if (cwdsWidened) widened.cwds = [UNKNOWN];
      if (headsWidened) widened.heads.any.add(UNKNOWN);
      for (const n of widenedVars) {
        const v = widened.vars.get(n);
        const exported = !!(v?.exported || before.vars.get(n)?.exported || after.vars.get(n)?.exported);
        widened.vars.set(n, { value: UNKNOWN, exported, refSafe: false, widened: true });
      }
      exits.push(after);
      restoreState(ctx, widened);
    }
  } finally {
    ctx.jumps.pop();
  }
}

/**
 * (( expr )) and for ((…)): substitutions in the expression run (and are checked); variables it
 * assigns become run-time values. Its literal text is also scanned like unparseable shell text, in
 * case the shell reads it differently.
 */
function evalArith(text, segs, ctx) {
  for (const s of segs) segText(s, ctx, true);
  const literal = segs.map((s) => (s.k === "lit" ? s.v : " ")).join("");
  crude(literal, scanCc(ctx), { strict: true });
  checkSubscripts([arithText(segs)], scanCc(ctx), true);
  forgetArithAssigned(text, ctx);
}

/** A context for scanning text that is not a command line of its own. */
function scanCc(ctx) {
  return { ctx, vars: ctx.vars, cwds: ctx.cwds, stdin: null, piped: null, appended: false, op: null };
}

/** The text of an arithmetic expression for checkSubscripts: literal parts, and $NAME as the name it reads. */
function arithText(segs) {
  return segs.map((s) => (s.k === "lit" ? s.v : s.k === "var" ? ` ${s.name} ` : " ")).join("");
}

// An array subscript holding a command substitution: a[$(cmd)], a[`cmd`] (a "[" followed anywhere later by
// "$(" or "`"). Searched with indexOf: the equivalent regular expression backtracks quadratically.
const hiddenSubscript = (text) => {
  const open = text.indexOf("[");
  return open >= 0 && (text.indexOf("$(", open) >= 0 || text.indexOf("`", open) >= 0);
};
const MAX_SUBSCRIPT_TEXTS = 256;

/**
 * Bash evaluates an array subscript arithmetically, running any $(…) or `…` it holds, wherever it
 * meets one: in (( )), $(( )), for ((…)), let, [[ x -eq y ]], ${a[x]}, and in the variable names given
 * to [[ -v ]], test -v, unset, declare, printf -v, read … A variable named in an arithmetic expression
 * is itself evaluated as an expression, so its value (and the variables it names, in turn) count too
 * (`follow`). Such text is scanned like shell text the guard cannot parse. A followed value that assigns
 * a variable (i='IFS=1'; (( i ))) is denied, and so is an expression that names BASH_CMDS / BASH_ALIASES
 * and assigns (an arithmetic assignment to an element of the command or alias table). Values known only at
 * run time cannot be seen: arithmetic that evaluates one (i=$(…); (( i )), A[$k]=v) could assign a variable
 * unseen if the value held an assignment, a contrived case accepted at the freeze (GUARD-RAILS.md, known
 * limitations).
 */
function checkSubscripts(texts, cc, follow) {
  const seen = new Set();
  const queue = [...texts];
  while (queue.length > 0 && seen.size < MAX_SUBSCRIPT_TEXTS) {
    const text = queue.pop();
    if (seen.has(text)) continue;
    seen.add(text);
    if (hiddenSubscript(text)) crude(text, cc, { strict: true });
    if (/\bBASH_(?:CMDS|ALIASES)\b/.test(text) && ARITH_ASSIGN.test(text)) throw tableDeny(/\bBASH_ALIASES\b/.test(text) ? "BASH_ALIASES" : "BASH_CMDS");
    if (!follow) continue;
    for (const [name] of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
      const v = cc.vars.get(name);
      if (!v || v.unset || v.value === UNKNOWN) continue;
      if (ARITH_ASSIGN.test(v.value)) throw new Deny(SUBSCRIPT_ASSIGNS);
      queue.push(v.value);
    }
  }
  if (queue.length > 0) throw new Deny("an arithmetic expression refers to too many variables to be checked");
}

// An assignment in arithmetic text: NAME=, NAME op= (+=, <<= …), ++, -- (== and != compare; <= and >= are
// read as assignments too, which only fails closed).
const ARITH_ASSIGN = /[^=!]=(?!=)|^=|\+\+|--/;
const SUBSCRIPT_ASSIGNS =
  "an array subscript or arithmetic value that assigns a variable (A[IFS=1]=x, A[i++]=x, i='IFS=1'; A[i]=x) changes it where the guard cannot follow";

/**
 * NAME[subscript] that bash evaluates as an assignment target or a variable name (A[x]=v, declare / local
 * A[x]=v, printf -v / read 'A[x]', unset 'A[x]', test -v 'A[x]', let A[x]=…): the subscript is arithmetic,
 * and an assignment in it (A[IFS=1]=x, A[IFS++]=x) changes a variable unseen: denied, as is one in a value
 * it names (checkSubscripts). A subscript known only at run time (M[$k]=v with k read at run time) is not
 * followed (GUARD-RAILS.md, known limitations). `text` is NAME[subscript], possibly with =value.
 */
function checkElementSubscript(text, cc) {
  const ends = [...text.matchAll(/\]\+?=/g)];
  const end = ends.length > 0 ? ends[ends.length - 1].index : text.lastIndexOf("]");
  const subscript = text.slice(text.indexOf("[") + 1, end < 0 ? text.length : end);
  if (ARITH_ASSIGN.test(subscript)) throw new Deny(SUBSCRIPT_ASSIGNS);
  checkSubscripts([subscript], cc, true);
}

/** Variables an arithmetic expression's literal text assigns (NAME=, NAME op=, ++NAME, NAME--) become run-time values. */
function forgetArithAssigned(text, ctx) {
  for (const m of text.matchAll(/([A-Za-z_]\w*)\s*(?:[-+*/%&|^]|<<|>>)?=(?!=)|(?:\+\+|--)\s*([A-Za-z_]\w*)|([A-Za-z_]\w*)\s*(?:\+\+|--)/g)) {
    const name = m[1] ?? m[2] ?? m[3];
    ctx.vars.set(name, { value: UNKNOWN, exported: ctx.vars.get(name)?.exported ?? false });
  }
}

// Shell state that alternatives and loop iterations can change: directories, variables, branches.
function cloneHeads(h) {
  return { map: new Map([...h.map].map(([repo, set]) => [repo, new Set(set)])), any: new Set(h.any), pushDefault: h.pushDefault, upstreamMain: h.upstreamMain };
}

function saveState(ctx) {
  const w = ctx.writes;
  // `writes` and `fns` only grow (and are capped): the loop fixed point compares them to see new files,
  // functions or trap actions an iteration added.
  const writes = `${w.paths.size}:${w.names.size}:${w.unknown}:${ctx.traps?.size ?? 0}:${ctx.asyncTraps?.size ?? 0}:${aliasCount(ctx)}`;
  return { cwds: ctx.cwds.slice(), vars: new Map(ctx.vars), heads: cloneHeads(ctx.heads), writes, fns: functionCount(ctx) };
}

/** Puts `state` back. The heads object is shared with subshell contexts, so it is updated in place. */
function restoreState(ctx, state) {
  ctx.cwds = state.cwds.slice();
  ctx.vars.clear();
  for (const [k, v] of state.vars) ctx.vars.set(k, v);
  const h = cloneHeads(state.heads);
  ctx.heads.map = h.map;
  ctx.heads.any = h.any;
  ctx.heads.pushDefault = h.pushDefault;
  ctx.heads.upstreamMain = h.upstreamMain;
}

/** True when every element of `a` is in `b`. */
const subsetOf = (a, b) => {
  const sb = new Set(b);
  return [...a].every((x) => sb.has(x));
};

function sameVar(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.value === b.value && !!a.unset === !!b.unset && !!a.exported === !!b.exported && !!a.refSafe === !!b.refSafe && !!a.blankless === !!b.blankless;
}

/** True when branch state `a` adds nothing to `b` (a repository `b` has not switched is on its original branch). */
function headsWithin(ctx, a, b) {
  if (!subsetOf(a.any, b.any) || (a.pushDefault && !b.pushDefault) || (a.upstreamMain && !b.upstreamMain)) return false;
  return [...a.map].every(([repo, set]) => subsetOf(set, b.map.get(repo) ?? ctx.heads.orig.get(repo) ?? [UNKNOWN]));
}

/**
 * The state after one of several alternatives ran: every directory and branch any of them may leave,
 * and each variable's value only where all agree (otherwise a run-time value; ref-safe only if all are).
 */
function joinStates(ctx, states) {
  const vars = new Map();
  for (const name of new Set(states.flatMap((s) => [...s.vars.keys()]))) {
    const entries = states.map((s) => s.vars.get(name));
    const first = entries[0];
    if (entries.every((e) => e === first)) vars.set(name, first);
    else if (entries.every((e) => e && e.value === first.value && !!e.unset === !!first.unset))
      vars.set(name, { ...first, exported: entries.some((e) => e.exported), refSafe: entries.every((e) => e.refSafe), blankless: entries.every((e) => e.blankless) });
    else vars.set(name, { value: UNKNOWN, exported: entries.some((e) => e?.exported), refSafe: false });
  }
  const heads = { map: new Map(), any: new Set(), pushDefault: false, upstreamMain: false };
  for (const repo of new Set(states.flatMap((s) => [...s.heads.map.keys()]))) {
    // An alternative that did not switch in this repository leaves the branch checked out when the hook ran.
    heads.map.set(repo, new Set(states.flatMap((s) => [...(s.heads.map.get(repo) ?? ctx.heads.orig.get(repo) ?? [UNKNOWN])])));
  }
  for (const s of states) {
    for (const v of s.heads.any) heads.any.add(v);
    heads.pushDefault ||= s.heads.pushDefault;
    heads.upstreamMain ||= s.heads.upstreamMain;
  }
  const last = states[states.length - 1];
  return { cwds: states.reduce((acc, s) => union(acc, s.cwds), []), vars, heads, writes: last.writes, fns: last.fns };
}

/**
 * Analyses every combination of possible word values (${X:-word} gives two) as its own command line;
 * directory changes from all of them are kept.
 */
function analyzeVariants(expanded, base) {
  let combos = [[]];
  for (const e of expanded) {
    if (e.variants.length === 1) {
      // One value: extend every combination in place (copying them per word is quadratic in long commands).
      for (const c of combos) for (const f of e.variants[0]) c.push(f);
      continue;
    }
    const next = [];
    for (const c of combos) for (const v of e.variants) next.push([...c, ...v]);
    combos = next;
    if (combos.length > 64) throw new Deny("the command has too many possible expansions to be checked");
  }
  const { ctx } = base;
  if (combos.length === 1) return analyze(combos[0], { ...base, cwds: ctx.cwds });
  const before = ctx.cwds;
  let after = [];
  for (const combo of combos) {
    ctx.cwds = before.slice();
    // `multi`: a checkout in one alternative does not replace the branch the others leave.
    analyze(combo, { ...base, cwds: ctx.cwds, multi: true });
    after = union(after, ctx.cwds);
  }
  ctx.cwds = after;
}

/** Records the file an output redirection writes (`>&word` only when word is not a descriptor). */
function recordRedirect(ctx, op, fields) {
  if ([">", ">>", ">|", "&>", "&>>", "<>"].includes(op)) recordWrites(ctx, fields);
  // `>&word` duplicates a descriptor when word is a number or "-" (2>&1, >&2, >&3-); otherwise it writes the file.
  else if (op === ">&") recordWrites(ctx, fields.filter((f) => f.unknown || !/^(?:\d+-?|-)$/.test(f.text)));
}

/**
 * File name (last path component) of a path whose text may hold run-time parts (UNK), or null when
 * that name is itself only known at run time: `"$D/s.sh"` can only name a file called s.sh, `$X` any file.
 */
function knownBasename(text) {
  const tail = text.slice(text.lastIndexOf(UNK) + 1);
  if (text.includes(UNK) && !tail.includes("/")) return null;
  const name = tail.slice(tail.lastIndexOf("/") + 1);
  return name && name !== "." && name !== ".." ? name : null;
}

/**
 * True when `field` may name a repository's HEAD file. Known paths are normalised against each
 * directory (.git//HEAD, .git/./HEAD, cd .git && … HEAD); a path known only at run time counts when its
 * file name is HEAD ("$(git rev-parse --git-dir)/HEAD") or, for a write target, may be anything (> $X).
 */
function mayBeHeadFile(field, cwds, write) {
  if (field.unknown) {
    const name = knownBasename(field.text);
    return name === null ? write : name === "HEAD";
  }
  if (HEAD_FILE.test(field.text)) return true;
  return cwds.some((cwd) =>
    cwd === UNKNOWN ? write && !field.text.startsWith("/") && basename(field.text) === "HEAD" : HEAD_FILE.test(resolvePath(cwd, field.text)),
  );
}

// Written files remembered by path and by name; past these, any file counts as written (writes.unknown).
// The caps also keep the loop fixed point finite: the writes fingerprint can only grow up to them.
const MAX_WRITE_PATHS = 256;
const MAX_WRITE_NAMES = 256;

/** Remembers files this command line writes (redirections, tee): running one later fails closed. */
function recordWrites(ctx, fields) {
  const w = ctx.writes;
  for (const f of fields) {
    if (mayBeHeadFile(f, ctx.cwds, true)) ctx.heads.any.add(UNKNOWN); // > .git/HEAD switches the branch
    for (const cwd of ctx.cwds) {
      if (w.unknown) break;
      if (f.unknown || (cwd === UNKNOWN && !f.text.startsWith("/"))) {
        // Where the file is depends on the run: keep its name when known (> "$D/s.sh"), else any file.
        const name = knownBasename(f.text);
        if (name && (w.names.has(name) || w.names.size < MAX_WRITE_NAMES)) w.names.add(name);
        else w.unknown = true;
      } else {
        const path = resolvePath(cwd === UNKNOWN ? "/" : cwd, f.text);
        if (w.paths.has(path) || w.paths.size < MAX_WRITE_PATHS) w.paths.add(path);
        else w.unknown = true;
      }
    }
  }
}

/** True when `field` (a script or program file) may have been written earlier in this command line. */
function writtenEarlier(cc, field) {
  const w = cc.ctx.writes;
  if (!field || (w.paths.size === 0 && w.names.size === 0 && !w.unknown)) return false;
  // A write whose target is only known at run time (> $X) may have written any script.
  if (field.unknown || w.unknown) return true;
  return cc.cwds.some((cwd) => {
    if (cwd === UNKNOWN && !field.text.startsWith("/")) return true;
    const path = resolvePath(cwd === UNKNOWN ? "/" : cwd, field.text);
    return w.paths.has(path) || w.names.has(basename(path));
  });
}

const WRITTEN_SCRIPT = "a script written earlier in the same command line and then run cannot be checked";

function lookupVar(ctx, name) {
  const v = ctx.vars.get(name);
  if (v) return v.unset ? "" : v.value;
  return name === "HOME" ? homedir() : UNKNOWN;
}

/** What `~` expands to: $HOME as the line left it (the account's home directory when HOME is unset). */
function tildeHome(vars) {
  const v = vars.get("HOME");
  return !v || v.unset ? homedir() : v.value;
}

/**
 * Value of a positional parameter ($0…$9, $@, $*): known only inside `bash -c 'script' args…`. "$@", and
 * $@ / $* where they are split, give one word per parameter (SPLIT between them, whatever IFS is).
 */
function positional(ctx, n, quoted, noSplit = false) {
  if (!ctx.positional) return UNKNOWN;
  if (n === "@" || n === "*") {
    const args = ctx.positional.slice(1);
    return (n === "@" && quoted) || (!quoted && !noSplit) ? args.join(SPLIT) : args.join(" ");
  }
  return ctx.positional[Number(n)] ?? "";
}

const DEFAULT_IFS = " \t\n";

/** IFS as the command line leaves it: the default when never assigned (bash ignores an inherited one) or unset. */
function ifsOf(ctx) {
  const v = ctx.vars.get("IFS");
  return !v || v.unset ? DEFAULT_IFS : v.value;
}

/**
 * A known value as an unquoted expansion leaves it: split at IFS characters (SPLIT), as the shell does.
 * Runs of separators give one split point (the empty fields a non-blank IFS character can make are
 * dropped). With IFS only known at run time the value may split anywhere: MAY_SPLIT.
 */
function splitValue(value, ctx) {
  const ifs = ifsOf(ctx);
  if (ifs === UNKNOWN) return value === "" ? "" : MAY_SPLIT;
  // Pathname expansion follows splitting: a wildcard in the value (X='?-hard') is a pattern, as in literal text.
  const marked = markGlob(value);
  if (ifs === "") return marked;
  const chars = [...new Set(ifs)].map((c) => c.replace(/[\\\]^-]/g, "\\$&")).join("");
  return marked.replace(new RegExp(`[${chars}]+`, "g"), SPLIT);
}

/** Marks the pathname-expansion characters of unquoted text (GLOB before each * ? [). */
const markGlob = (text) => text.replace(/[*?[]/g, (c) => GLOB + c);

/**
 * The wildcards of an unquoted word (text with GLOB marks): null when it has none that the shell expands
 * (a `[` without a closing `]` is literal, as in `[ -f x ]`). Otherwise `text`, the word with each
 * wildcard (*, ?, […]) replaced by a run-time part, and `mayBeProtected`: its last path component may
 * match a protected branch name (ma[i]n, ma?n, *; in any letter case, for nocaseglob: MA[I]N), so with a
 * file of that name the word expands to it.
 */
function globPattern(marked) {
  let text = "";
  let re = "";
  let effective = false;
  for (let k = 0; k < marked.length; k++) {
    const c = marked[k];
    if (c === "/") re = "";
    if (c !== GLOB) {
      text += c;
      if (c !== "/") re += c === UNK ? "[\\s\\S]*" : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      continue;
    }
    const w = marked[++k];
    if (w === "[") {
      // A bracket expression: [!…] / [^…] negate, a ] right after the opening (or the negation) is literal.
      let j = k + 1;
      if (marked[j] === "!" || marked[j] === "^") j++;
      if (marked[j] === "]") j++;
      const close = bracketEnd(marked, j);
      if (close < 0) {
        text += "[";
        re += "\\[";
        continue;
      }
      k = close;
      re += "[\\s\\S]";
    } else re += w === "*" ? "[\\s\\S]*" : "[\\s\\S]";
    text += UNK;
    effective = true;
  }
  if (!effective) return null;
  // Case-insensitively: with `shopt -s nocaseglob` (set in this line or not followed) MA[I]N matches main.
  const last = new RegExp(`^${re}$`, "i");
  return { text, mayBeProtected: [...PROTECTED].some((b) => last.test(b)) };
}

/**
 * The index of the `]` that closes a bracket expression whose members start at `j` (in text marked by
 * markGlob), or -1. A character class [:alpha:], collating symbol [.i.] or equivalence class [=i=] inside
 * it holds a `]` of its own that does not close the expression (ma[[:alpha:]]n matches main).
 */
function bracketEnd(marked, j) {
  for (; j < marked.length; j++) {
    const c = marked[j];
    if (c === "]") return j;
    const open = c === GLOB && marked[j + 1] === "[" ? j + 1 : c === "[" ? j : -1;
    const kind = open >= 0 ? marked[open + 1] : undefined;
    if (kind === ":" || kind === "." || kind === "=") {
      const end = marked.indexOf(`${kind}]`, open + 2);
      if (end >= 0) j = end + 1;
    }
  }
  return -1;
}

/** True when a run-time value without blanks ($((…)), $?, $#) may still split: IFS holds other characters. */
function blanklessMaySplit(ctx) {
  const ifs = ifsOf(ctx);
  return ifs === UNKNOWN || /[^ \t\n]/.test(ifs);
}

/**
 * Text of one segment; runs the checks on command substitutions it contains (not when `pure`: the text
 * only, for a second reading of a word whose checks already ran). Unless `noSplit`, the text of an unquoted
 * expansion holds its split points: SPLIT where a known value splits, MAY_SPLIT for a run-time value
 * (the shell splits it at IFS characters it may hold, so one word may become several, or none).
 */
function segText(seg, ctx, noSplit, pure = false) {
  switch (seg.k) {
    case "lit":
      if (seg.q || noSplit) return seg.v;
      return markGlob(seg.v.replace(/[{,}]/g, (c) => ({ "{": LBRACE, ",": COMMA, "}": RBRACE })[c]));
    case "var":
    case "pos": {
      const value = seg.k === "var" ? (seg.tilde ? tildeHome(ctx.vars) : lookupVar(ctx, seg.name)) : positional(ctx, seg.n, seg.q, noSplit);
      // "$@" is split into the positional parameters even when quoted.
      if (value === UNKNOWN) {
        if (noSplit || (seg.q && seg.n !== "@")) return UNK;
        // N=$((…)) and never reassigned: digits, which split only at an IFS that holds non-blanks.
        return seg.k === "var" && ctx.vars.get(seg.name)?.blankless && !blanklessMaySplit(ctx) ? UNK : MAY_SPLIT;
      }
      if (seg.q || noSplit) return value;
      // A value with run-time parts (an argument of `bash -c '…' _ "$X"`) may split there too.
      return splitValue(value.replaceAll(UNK, MAY_SPLIT), ctx);
    }
    case "sub":
      if (!pure) {
        const sub = forkCtx(ctx);
        // <(…) / >(…) run alongside the command (and what follows it); $(…) is waited for.
        if (seg.proc) {
          // It may also run its commands after any later command of the line (a job, like `cmd &`).
          const job = laterJob(ctx, jobKey(seg), (c) => evaluate(seg.body, c));
          inAsync(sub, () => evaluate(seg.body, sub));
          addJob(ctx, job);
        } else evaluate(seg.body, sub);
      }
      if (noSplit || seg.q) return UNK;
      // A ref name or object id ($(git branch --show-current)) has no blanks to split at.
      return !blanklessMaySplit(ctx) && isRefCommand(seg.body) ? UNK : MAY_SPLIT;
    case "alt": {
      // The word is always checked (it may hold a command substitution), whichever value is used. Unquoted,
      // both the value and the word are split.
      const splits = !noSplit && !seg.q;
      // Unquoted, the word's literal text is a pattern too (${X:-?-hard}).
      const word = seg.word.map((s) => (s.sep ? (splits ? SPLIT : s.v) : s.k === "lit" ? (splits && !s.q ? markGlob(s.v) : s.v) : segText(s, ctx, !splits, pure))).join("");
      const value = /^[A-Za-z_]/.test(seg.name) ? lookupVar(ctx, seg.name) : positional(ctx, seg.name, seg.q, !splits);
      if (seg.op === "=" && !pure) assignDefault(seg, value, ctx);
      if (value === UNKNOWN) {
        const runtime = splits ? MAY_SPLIT : UNK;
        if (seg.op === "?") return runtime;
        return `${ALT_L}${seg.op === "+" ? "" : runtime}${ALT_SEP}${word}${ALT_R}`;
      }
      const set = value !== "";
      const shown = splits ? splitValue(value.replaceAll(UNK, MAY_SPLIT), ctx) : value;
      if (seg.op === "+") return set ? word : "";
      if (seg.op === "?") return shown;
      return set ? shown : word;
    }
    default:
      if (seg.prompt !== undefined) checkPromptTransform(seg.prompt, ctx);
      if (!pure) {
        if (seg.assigns) assignTarget(seg.assigns, ctx);
        for (const s of seg.inner ?? []) segText(s, ctx, true);
        // $(( … )) and ${a[i]}, ${x:off:len}: arithmetic that can evaluate subscripts.
        // The variables they assign ($(( IFS=1 )), ${A[i++]}) become run-time values, as for (( )).
        if (seg.inner) {
          checkSubscripts([arithText(seg.inner)], scanCc(ctx), true);
          forgetArithAssigned(arithText(seg.inner), ctx);
        }
      }
      // ~user is not split; "${ARR[@]}" is, even when quoted.
      if (noSplit || seg.tilde || (seg.q && !seg.array)) return UNK;
      if (seg.noBlank) return blanklessMaySplit(ctx) ? MAY_SPLIT : UNK;
      return MAY_SPLIT;
  }
}

/**
 * ${X:=word} / ${X=word}: besides giving word, the shell assigns it to X when X is unset (or, with the
 * colon, empty). `value` is X's value before (UNKNOWN when only known at run time: X may then take word).
 * Positional parameters cannot be assigned this way (an error).
 */
function assignDefault(seg, value, ctx) {
  const name = seg.name;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return;
  if (TABLE_NAME.test(name)) throw tableDeny(name);
  const old = ctx.vars.get(name);
  // bash sets IFS itself (an inherited value is ignored): never unset unless the line unsets it.
  if (name === "IFS" && !old) return;
  if (value !== UNKNOWN && !(seg.colon ? value === "" : !!old?.unset)) return;
  const text = seg.word.map((s) => (s.sep || s.k === "lit" ? s.v : segText(s, ctx, true, true))).join("");
  const assigned = text.includes(UNK) || MARKERS.test(text) || value === UNKNOWN ? UNKNOWN : text;
  const entry = { value: assigned, exported: old?.exported ?? false, refSafe: false };
  // A readonly X is not assigned (the expansion fails): it may keep its value.
  if (mayBeReadonly(ctx, name)) maybeSet(ctx.vars, name, entry);
  else ctx.vars.set(name, entry);
}

/**
 * ${!N:=word} / ${!N=word}: assigns the variable whose name is N's value (when unset, or with the colon,
 * empty), like ${X:=word} for that name. N only known at run time may name any variable: denied.
 * ${A[i]:=word} assigns an element of A (${A[0]} is $A): A becomes a run-time value.
 */
function assignTarget(target, ctx) {
  let name = target.name;
  if (target.indirect) {
    name = lookupVar(ctx, target.name);
    if (name === UNKNOWN || name.includes(UNK) || !/^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?$/.test(name))
      throw new Deny("an indirect ${!N:=word} assigns a variable whose name is only known at run time, which cannot be checked");
    if (!name.includes("[")) return assignDefault({ name, colon: target.colon, word: target.word }, lookupVar(ctx, name), ctx);
    name = name.slice(0, name.indexOf("["));
  }
  if (TABLE_NAME.test(name)) throw tableDeny(name);
  const entry = { value: UNKNOWN, exported: ctx.vars.get(name)?.exported ?? false, refSafe: false };
  if (mayBeReadonly(ctx, name)) maybeSet(ctx.vars, name, entry);
  else ctx.vars.set(name, entry);
}

const REF = "[A-Za-z0-9_./@{}^~][A-Za-z0-9_./@{}^~-]*";
const REF_COMMAND = new RegExp(
  `^git (?:branch --show-current|symbolic-ref (?:(?:-q|--quiet) )?--short(?: (?:-q|--quiet))? HEAD|rev-parse (?:(?:--abbrev-ref|--verify|--short|-q|--quiet) )*${REF}|merge-base ${REF} ${REF})$`,
);

/** The text of a substitution body that is one fully literal command (output redirections only), else null. */
function literalCommand(body) {
  if (body.length !== 1 || body[0].type !== "cmd" || body[0].heredocs.length > 0) return null;
  if (body[0].redirs.some((r) => !/^\d*>/.test(r.op) && r.op !== "2>")) return null;
  const words = body[0].words.map((w) => (w.segs.every((seg) => seg.k === "lit") ? w.segs.map((seg) => seg.v).join("") : null));
  return words.includes(null) ? null : words.join(" ");
}

/** True for a substitution body that is a single git command printing a ref name or object id. */
function isRefCommand(body) {
  const command = literalCommand(body);
  return command !== null && REF_COMMAND.test(command);
}

/** Expands ${X:-word} alternatives: one string per possible value. */
function altExpand(s) {
  const a = s.indexOf(ALT_L);
  if (a < 0) return [s];
  let depth = 0;
  const seps = [];
  let b = a + 1;
  for (; b < s.length; b++) {
    if (s[b] === ALT_L) depth++;
    else if (s[b] === ALT_R) {
      if (depth === 0) break;
      depth--;
    } else if (s[b] === ALT_SEP && depth === 0) seps.push(b);
  }
  const bounds = [a, ...seps, b];
  const out = [];
  for (let n = 0; n + 1 < bounds.length; n++) {
    out.push(...altExpand(s.slice(0, a) + s.slice(bounds[n] + 1, bounds[n + 1]) + s.slice(b + 1)));
    if (out.length > MAX_FIELDS) throw new Deny("the command expands to too many words to be checked");
  }
  return out;
}

function braceExpand(s) {
  for (let a = s.indexOf(LBRACE); a >= 0; a = s.indexOf(LBRACE, a + 1)) {
    let depth = 0;
    const commas = [];
    let b = a + 1;
    for (; b < s.length; b++) {
      if (s[b] === LBRACE) depth++;
      else if (s[b] === RBRACE) {
        if (depth === 0) break;
        depth--;
      } else if (s[b] === COMMA && depth === 0) commas.push(b);
    }
    if (b >= s.length || commas.length === 0) continue;
    const bounds = [a, ...commas, b];
    const out = [];
    for (let n = 0; n + 1 < bounds.length; n++) {
      out.push(...braceExpand(s.slice(0, a) + s.slice(bounds[n] + 1, bounds[n + 1]) + s.slice(b + 1)));
      if (out.length > MAX_FIELDS) throw new Deny("the command expands to too many words to be checked");
    }
    return out;
  }
  return [s];
}

/**
 * Expands a word into fields { text, unknown, … }. A word in NAME=value form also yields `assign` (its
 * value, not split) and `assignVariants` (the word as one field): what it is as a prefix assignment or as
 * an argument of a declaration command (export, declare, local …), where the shell does not split it.
 * Elsewhere such a word is an ordinary argument and is split like any other (`git push o a=$X`).
 *
 * An unquoted run-time expansion may split into several words, or none, wherever it is in the word
 * (`claude/x$X` with X=' --force'). A word made only of run-time parts stays one field flagged `split`
 * (it may be any number of words); a word that also has literal text is split there, the literal text
 * before it going with the first field and the text after it with the last (`claude/x$X` gives the fields
 * `claude/x…` and `…`, the second of which may be an option), and its fields are flagged `split` too. With
 * `redirect` (a redirection target, which the shell does not let become several words) a run-time
 * expansion is not split.
 */
/**
 * NAME[subscript]=value / NAME[subscript]+=value (an array element assignment, which the shell reads as an
 * assignment word, not as a command name with a file-name pattern): { name, seg, end } where segs[seg]
 * holds the closing `]` at index `end` (the `=` or `+=` follows it there), or null. NAME is unquoted literal
 * text; the subscript may hold quotes and expansions, and its brackets nest (counted in unquoted literal
 * text, as the shell skips quoted parts and expansions when it looks for the closing bracket).
 *
 * Only bash (and zsh) has arrays. In a script another shell may run (sh -c, dash -c, su -c, a git alias,
 * xargs / find -exec: ctx.foreign) the word is the command name, pathname-expanded (dash runs
 * `A[0]=/usr/bin/git push` as the file A0=/usr/bin/git when one exists): null there, so the word stays a
 * command name with a file-name pattern, which is denied.
 */
function elementAssignment(segs, ctx) {
  if (ctx?.foreign) return null;
  const first = segs[0];
  if (!first || first.k !== "lit" || first.q) return null;
  const m = /^([A-Za-z_][A-Za-z0-9_]*)\[/.exec(first.v);
  if (!m) return null;
  let depth = 0;
  for (let j = 0; j < segs.length; j++) {
    const seg = segs[j];
    if (seg.k !== "lit" || seg.q) continue;
    for (let p = j === 0 ? m[1].length : 0; p < seg.v.length; p++) {
      if (seg.v[p] === "[") depth++;
      else if (seg.v[p] === "]" && --depth === 0) return /^\+?=/.test(seg.v.slice(p + 1)) ? { name: m[1], seg: j, end: p } : null;
    }
  }
  return null;
}

function expandWord(word, ctx, { redirect = false } = {}) {
  const first = word.segs[0];
  const element = elementAssignment(word.segs, ctx);
  const m = element ?? (first && first.k === "lit" && !first.q ? /^([A-Za-z_][A-Za-z0-9_]*)\+?=/.exec(first.v) : null);
  let s = "";
  let quoted = false;
  for (const seg of word.segs) {
    s += segText(seg, ctx, false);
    if (seg.q) quoted = true;
  }
  const proc = word.segs.some((seg) => seg.proc);
  // "$(git branch --show-current)" and similar print a ref name, which never starts with "-"; so does a
  // variable assigned exactly such a substitution and never reassigned (B=$(git branch --show-current)).
  const only = word.segs.length === 1 ? word.segs[0] : null;
  const refSafe =
    (only?.k === "sub" && !only.proc && isRefCommand(only.body)) ||
    (only?.k === "var" && ctx.vars.get(only.name)?.refSafe === true && lookupVar(ctx, only.name) === UNKNOWN);
  // "$(git rev-parse --show-toplevel)": the top directory of the repository the shell is in.
  const toplevel = only?.k === "sub" && !only.proc && /^git rev-parse --show-(?:toplevel|cdup)$/.test(literalCommand(only.body) ?? "");
  // $! $$ $? $# $((…)) (a number) or $- (option letters), alone or through a variable assigned only one
  // (N=$((…)), pid=$!): never an option that names a variable (wait "$pid", read -t $T).
  const numeric =
    (only?.k === "unk" && !!only.noBlank) || (only?.k === "var" && ctx.vars.get(only.name)?.blankless === true && lookupVar(ctx, only.name) === UNKNOWN);
  // A word made only of expansions (no literal text) that the shell may split into several words,
  // e.g. an unquoted $CMD, "$@" or "${ARR[@]}": as a command name it is a command line computed at run time.
  // So is a word with literal text and an unquoted run-time expansion (SOFT). A run-time value without
  // blanks ($((…)), $?, $#) under an IFS of blanks cannot split: segText leaves no split point for it.
  const split =
    (word.segs.length > 0 &&
      word.segs.every((seg) => seg.k !== "lit") &&
      word.segs.some((seg) => !seg.q || seg.n === "@" || seg.n === "*" || seg.array) &&
      (s.includes(SOFT) || s.includes(SPLIT))) ||
    (!redirect && s.includes(SOFT));
  const resolve = (w) => {
    if (!w.includes(SOFT)) return w;
    // Only run-time parts (and split points): one field, as before. A redirection target: not split.
    if (redirect || w.replace(/[\uE000\uE004\uE008]/g, "") === "") return w.replaceAll(MAY_SPLIT, UNK).replaceAll(SOFT, "");
    return w.replaceAll(SOFT, SPLIT);
  };
  const back = (t) => t.replace(/[\uE001-\uE003]/g, (c) => ({ [LBRACE]: "{", [COMMA]: ",", [RBRACE]: "}" })[c]);
  const variants = [];
  for (const variant of altExpand(s)) {
    const fields = [];
    for (const w of braceExpand(variant)) {
      const pieces = back(resolve(w)).split(SPLIT);
      for (const piece of pieces) {
        // Pathname expansion: a pattern that starts with a wildcard, or with "-" and holds one, may expand
        // to file names that are options (a file called --force), or to several words.
        const glob = piece.startsWith(GLOB) || (piece.startsWith("-") && piece.includes(GLOB));
        // A pattern whose file name may be main (ma[i]n, ma?n, *) names a file called main when one
        // exists: its value is only known at run time. `pattern`: the word holds a wildcard at all, and
        // `globText` is the word with each wildcard as a run-time part. Where a word names what runs (a
        // command name, a git or gh subcommand, a gh api method, endpoint or option) any wildcard makes it a
        // run-time value: a file called push turns `git pus[h]` into `git push`.
        const wild = piece.includes(GLOB) ? globPattern(piece) : null;
        const p = wild?.mayBeProtected ? wild.text : piece.replaceAll(GLOB, "");
        if (p || (pieces.length === 1 && quoted))
          fields.push({
            text: p,
            unknown: p.includes(UNK),
            proc,
            split,
            refSafe,
            toplevel,
            numeric,
            glob,
            pattern: !!wild,
            // `starOnly`: the last path component is only `*` (`*`, `src/*`), the everyday "every file" form.
            ...(wild ? { globText: wild.text, starOnly: /^(?:\uE009\*)+$/.test(piece.slice(piece.lastIndexOf("/") + 1)) } : {}),
          });
      }
      if (fields.length > MAX_FIELDS) throw new Deny("the command expands to too many words to be checked");
    }
    variants.push(fields);
  }
  const expanded = { fields: variants.flat(), variants };
  if (!m) return expanded;
  // As an assignment: the same segments read again, without splitting (their checks ran above).
  const a = word.segs.map((seg) => segText(seg, ctx, true, true)).join("");
  if (element) {
    // A[i]=value changes one element: $A (element 0) may change, so A's value is no longer known. The
    // subscript (A[x]: x's value is evaluated as arithmetic, A[$(…)]) is checked by evalCommand.
    const subscript = word.segs.slice(0, element.seg).map((seg) => segText(seg, ctx, true, true)).join("") + word.segs[element.seg].v.slice(0, element.end + 1);
    const assignVariants = altExpand(a).map((t) => [{ text: t, unknown: t.includes(UNK) }]);
    return { ...expanded, assign: { name: element.name, value: UNKNOWN, refSafe: false, blankless: false, subscript }, assignVariants };
  }
  const value = a.slice(m[0].length);
  const unknown = value.includes(UNK) || MARKERS.test(value);
  const assignVariants = altExpand(a).map((t) => [{ text: t, unknown: t.includes(UNK) }]);
  const assignRefSafe =
    !m[0].includes("+") &&
    word.segs.length === 2 &&
    word.segs[0].k === "lit" &&
    word.segs[0].v === m[0] &&
    word.segs[1].k === "sub" &&
    !word.segs[1].proc &&
    isRefCommand(word.segs[1].body);
  // N=$((…)), N=$?: a run-time value without blanks.
  const assignBlankless = !m[0].includes("+") && word.segs.length === 2 && word.segs[0].k === "lit" && word.segs[0].v === m[0] && word.segs[1].k === "unk" && !!word.segs[1].noBlank;
  return { ...expanded, assign: { name: m[1], value: unknown ? UNKNOWN : value, refSafe: assignRefSafe, blankless: assignBlankless }, assignVariants };
}

/** Declaration commands: their arguments in NAME=value form are assignments, which the shell does not split. */
const DECLARATION_COMMANDS = new Set(["export", "declare", "typeset", "local", "readonly", "alias"]);

/**
 * True when the words (after any prefix assignments) run a declaration command directly. After `command`
 * or `builtin` bash (outside POSIX mode) splits the arguments like any other command's: `command export
 * A=$X` with X='x B=main' also assigns B.
 */
function isDeclaration(rest) {
  const first = rest[0];
  const only = first && first.variants.length === 1 && first.variants[0].length === 1 ? first.variants[0][0] : null;
  return !!only && !only.unknown && DECLARATION_COMMANDS.has(only.text);
}

// ---------------------------------------------------------------------------------------------
// Command analysis.
// ---------------------------------------------------------------------------------------------

// Shell builtins that change the shell's own state (variables, directory); a program cannot run them.
const SHELL_STATE_BUILTINS = new Set(["unset", "cd", "pushd", "popd", "export", "declare", "typeset", "local", "readonly"]);
// Wrappers that are shell builtins or keywords and so can run a builtin in this shell.
const IN_SHELL_WRAPPERS = new Set(["command", "builtin"]);
const RESERVED = new Set(["{", "}", "!", "if", "then", "else", "elif", "fi", "do", "done", "while", "until", "esac", "coproc"]);
const NOT_A_COMMAND = new Set(["for", "select", "case", "[[", "(("]);
const SHELLS = new Set(["sh", "bash", "rbash", "zsh", "dash", "ksh", "mksh", "ash", "fish", "yash", "tcsh", "csh"]);
const JS_RUNNERS = ["node", "nodejs", "deno", "bun", "tsx", "ts-node", "ts-node-esm", "ts-node-script", "vite-node", "esno", "esr"];
const INTERPRETERS = new Set([...JS_RUNNERS, "python", "pypy", "perl", "ruby", "php", "awk", "gawk", "mawk", "nawk", "osascript"]);
// Shell builtins and programs that do not run other programs (a script among them cannot call an exported function).
const NO_SCRIPTS = new Set(["set", "shift", "wait", "exit", "return", "break", "continue", "umask", "ulimit", "shopt", "jobs", "kill", "disown", "times", "pwd", "dirs", "sleep", "ls", "mkdir", "rmdir", "rm", "touch", "cp", "mv", "ln", "chmod", "wc", "sort", "uniq", "cut", "tr", "date", "basename", "dirname", "realpath", "readlink", "mktemp", "stat", "du", "df", "diff", "cmp", "jq", "seq", "tac", "nl", "od", "xxd", "base64", "sha256sum", "md5sum", "file", "id", "whoami", "hostname", "uname", "unalias", "read", "mapfile", "readarray", "getopts", "let", "local", "unset"]);
// Commands that never execute their arguments: a `git` word among their arguments is just text.
const NON_EXECUTING = new Set(["echo", "printf", "grep", "egrep", "fgrep", "rg", "ag", "ack", "cat", "head", "tail", "less", "more", "man", "info", "which", "whereis", "type", "whatis", "apropos", "test", "[", "true", "false", ":", "hash", "help"]);

// Wrappers that run the command after their options: short options taking a value, long options
// taking a value, positional arguments before the command, and options that mean "run nothing".
const WRAPPERS = {
  command: { stop: ["-v", "-V"] },
  builtin: {},
  exec: { short: "a" },
  nohup: {},
  setsid: {},
  unbuffer: {},
  chronic: {},
  nocorrect: {},
  noglob: {},
  time: { short: "fo", long: ["--format", "--output"] },
  nice: { short: "n", long: ["--adjustment"], numeric: true },
  timeout: { short: "sk", long: ["--signal", "--kill-after"], positionals: 1 },
  doas: { short: "uC" },
  stdbuf: { short: "ioe", long: ["--input", "--output", "--error"] },
  ionice: { short: "cnpPu", long: ["--class", "--classdata", "--pid", "--pgid", "--uid"], stop: ["-p", "-P", "-u", "--pid", "--pgid", "--uid"] },
  chrt: { short: "TPD", long: ["--sched-runtime", "--sched-period", "--sched-deadline"], positionals: 1, stop: ["-p", "--pid", "-m", "--max"] },
  taskset: { positionals: 1, stop: ["-p", "--pid"] },
  caffeinate: { short: "tw" },
};

// Words from which an unknown command (a wrapper the guard does not model, such as `unshare -r`,
// `strace -f` or `docker exec c`) may be running a command of its own: the guard re-analyses the
// command line from each of them.
const SPECIAL = new Set([
  ...SHELLS,
  ...Object.keys(WRAPPERS),
  "eval",
  "source",
  "env",
  "sudo",
  "su",
  "runuser",
  "doas",
  "xargs",
  "find",
  "watch",
  "script",
  "flock",
  "screen",
  "tmux",
  "unshare",
  "strace",
  "ltrace",
  "parallel",
  "busybox",
  "nsenter",
  "chroot",
  "setpriv",
  "git",
  "gh",
  "hub",
]);
const interpreterBase = (name) => name.replace(/[\d.]+$/, "");
const isInterpreter = (name) => INTERPRETERS.has(interpreterBase(name));
const isSpecial = (text) => {
  const name = text.replace(/^.*\//, "");
  return SPECIAL.has(name) || isInterpreter(name);
};
const STDIN_PATH = /^\/dev\/(?:stdin|fd\/\d+)$|^\/proc\/self\/fd\/\d+$/;

const fieldOf = (text) => ({ text, unknown: text.includes(UNK) });
const joinFields = (fields) => fields.map((f) => f.text).join(" ");

/** Generic option scanner for wrappers; returns the index of the first non-option field. */
function parseOptions(fields, i, spec) {
  const opts = [];
  while (i < fields.length) {
    const f = fields[i];
    if (f.unknown) break;
    const t = f.text;
    if (t === "--") {
      i++;
      break;
    }
    if (!t.startsWith("-") || t === "-") break;
    if (t.startsWith("--")) {
      const eq = t.indexOf("=");
      if (eq >= 0) {
        opts.push({ name: t.slice(0, eq), value: fieldOf(t.slice(eq + 1)) });
        i++;
      } else if (spec.long?.includes(t)) {
        opts.push({ name: t, value: checkSplitValue(fields[i + 1]) });
        i += 2;
      } else {
        opts.push({ name: t });
        i++;
      }
      continue;
    }
    i++;
    if (spec.numeric && /^-\d+$/.test(t)) {
      opts.push({ name: t });
      continue;
    }
    for (let j = 1; j < t.length; j++) {
      const ch = t[j];
      if (spec.short?.includes(ch)) {
        const attached = t.slice(j + 1);
        if (attached) opts.push({ name: `-${ch}`, value: fieldOf(attached) });
        else opts.push({ name: `-${ch}`, value: checkSplitValue(fields[i++]) });
        break;
      }
      if (spec.optional?.includes(ch)) {
        const attached = t.slice(j + 1);
        opts.push({ name: `-${ch}`, value: attached ? fieldOf(attached) : undefined });
        break;
      }
      opts.push({ name: `-${ch}` });
    }
  }
  return { i, opts };
}

const dirOf = (cwd, field) => (cwd === UNKNOWN || !field || field.unknown ? UNKNOWN : resolvePath(cwd, field.text));

function analyze(fields, cc) {
  // Re-analysis from later words (wrappers, run-time command names) can nest: each one counts against the budget.
  step(cc.ctx);
  // PS4='$(…)' bash -x …, env PS4=… bash -x …: the command's own environment.
  if (cc.vars) checkPromptVariable(cc.vars);
  // exec -a NAME / env -a NAME: the argv[0] this command (and not one it runs in turn) starts with.
  const argv0 = cc.argv0;
  if (argv0) cc = { ...cc, argv0: undefined };
  let start = 0;
  let coproc = false;
  while (start < fields.length && !fields[start].unknown && RESERVED.has(fields[start].text)) coproc ||= fields[start++].text === "coproc";
  fields = fields.slice(start);
  const head = fields[0];
  if (!head) return;
  if (coproc) {
    // coproc CMD runs CMD in a subshell: what it changes in the shell (unset, cd, a variable) stays there,
    // while a checkout it makes changes the repository (the branch state is shared).
    const sub = forkCtx(cc.ctx);
    // The coprocess runs alongside the commands that follow it (and may run its command after them: a job).
    const run = (c) => analyze(fields, { ...cc, ctx: c, vars: new Map(cc.vars), cwds: c.cwds, unconditional: false });
    const job = laterJob(cc.ctx, `coproc ${JSON.stringify(fields.map((f) => f.text))}`, run);
    inAsync(sub, () => run(sub));
    return addJob(cc.ctx, job);
  }
  if (cc.replace != null && head.text.includes(cc.replace))
    throw new Deny("a command name that xargs, find or parallel fills in at run time cannot be checked");
  // /usr/bin/gi? or ./*: the shell expands the pattern to file names, which may be several words.
  if (head.pattern) throw new Deny("a command name with a file-name pattern (* ? […]) is expanded by the shell at run time and cannot be checked");
  if (head.unknown) {
    // An unquoted $VAR / $(…), "$@" or "${ARR[@]}" as the command name is a whole command line computed at run time.
    if (head.split) throw new Deny("a command line computed at run time (an unquoted $VAR, $(…), \"$@\" or \"${ARR[@]}\" as the command) cannot be checked");
    // "$(git --exec-path)/git-push": a dashed git binary is git <subcommand>.
    const dashed = /\/git-([A-Za-z][A-Za-z0-9-]*)$/.exec(head.text);
    if (dashed) return analyzeGit([fieldOf("git"), fieldOf(dashed[1]), ...fields.slice(1)], cc);
    // A single quoted run-time word ("$GIT"): check the rest as if it were git or gh.
    analyzeGit([fieldOf("git"), ...fields.slice(1)], cc, { speculative: true });
    analyzeGh([fieldOf("gh"), ...fields.slice(1)], cc, { speculative: true });
    // It may be a wrapper ("$X" git push …, with X=nohup or env): re-analyse from every later word that
    // can run a command, as for an unknown command below.
    reanalyzeLater(fields, cc);
    // It may be a builtin that runs its arguments as a script or changes this shell (eval, sh -c, cd …).
    runtimeCommandName(fields, cc);
    // It may also name any function defined so far ("$F"): each may run here, or none.
    return mayCallFunctions([...cc.ctx.functions.keys()], cc);
  }
  const name = head.text.replace(/^.*\//, "");
  if (name === "function") return analyze(fields.slice(2), cc); // function NAME { body
  if (name === "for" || name === "select") return loopVariable(fields, cc);
  // A function is looked up by the whole command word: bash lets a function name hold a `/` (./run() { …; },
  // a/b() …), and `./run` then calls that function, not the file (nor a function called run).
  if (cc.ctx.functions.has(head.text)) callFunction(head.text, cc, fields.slice(1));
  // break / continue / return: the enclosing loops (and function) may end or go on in this state.
  if (JUMPS.has(name)) for (const frame of cc.ctx.jumps) frame.push(saveState(cc.ctx));
  checkNameArguments(name, fields, cc);
  if (NOT_A_COMMAND.has(name)) return;
  // A program (env, nohup, sudo, xargs …) cannot run a shell builtin: `env unset F` or `nohup cd x`
  // fails and leaves this shell's variables and directory as they were.
  if (cc.external && SHELL_STATE_BUILTINS.has(name)) return;
  if (name === "git" || name === "hub") return analyzeGit(fields, cc);
  // git-push, /usr/lib/git-core/git-push, git-filter-repo …: a dashed git binary is git <subcommand>.
  if (/^git-[A-Za-z][A-Za-z0-9-]*$/.test(name)) return analyzeGit([fieldOf("git"), fieldOf(name.slice(4)), ...fields.slice(1)], cc);
  if (name === "gh") return analyzeGh(fields, cc);
  // A command that names a repository's HEAD file (cp x .git/HEAD, sed -i … .git/HEAD) may switch its branch.
  if (fields.some((f) => mayBeHeadFile(f, cc.cwds, false))) cc.ctx.heads.any.add(UNKNOWN);
  if (VAR_WRITERS.has(name) || name === "printf") forgetVariables(name, fields, cc);
  if (name === "cd" || name === "pushd") return changeDirectory(fields, cc);
  if (name === "popd") {
    cc.ctx.cwds = union(cc.ctx.cwds, [UNKNOWN]);
    return;
  }
  if (["export", "declare", "typeset", "local", "readonly"].includes(name)) return declare(name, fields, cc);
  if (name === "unset") return unsetVariables(fields, cc);
  if (head.text.includes("/") && writtenEarlier(cc, head)) throw new Deny(WRITTEN_SCRIPT);
  if (name === "alias") {
    // alias NAME='command': the alias body is a command line, checked here and wherever the alias is used.
    for (const f of fields.slice(1)) {
      if (!f.unknown && !f.text.includes("=")) continue;
      const value = fieldOf(f.text.slice(f.text.indexOf("=") + 1));
      runScript(value, cc);
      defineAlias(cc.ctx, f.text.slice(0, f.text.indexOf("=")), value.text);
    }
    return;
  }
  if (name === "trap") {
    const action = fields.slice(1).find((f) => f.unknown || !/^(-p|-l|--)$/.test(f.text));
    if (action && (action.unknown || action.text !== "-")) runScript(action, cc);
    return registerTrap(fields, cc);
  }
  if (name === "compgen" || name === "complete") return completionActions(fields, cc);
  if (name === "tee") {
    recordWrites(cc.ctx, fields.slice(1).filter((f) => f.unknown || !f.text.startsWith("-")));
    return;
  }
  if (name === "eval") return runEval(fields, cc);
  if (name === "source" || name === ".") return runSource(fields, cc);
  if (SHELLS.has(name)) return runShell(fields, cc, argv0);
  if (name === "busybox") return analyze(fields.slice(1), { ...cc, external: true });
  if (name === "env") return runEnv(fields, cc);
  if (name === "sudo") return runSudo(fields, cc);
  if (name === "xargs") return runXargs(fields, cc);
  if (name === "find") return runFind(fields, cc);
  if (name === "watch") return runWatch(fields, cc);
  if (name === "parallel") return runParallel(fields, cc);
  if (name === "tmux") return runEachAsScript(fields.slice(1), cc);
  if (name === "screen") return runScreen(fields, cc);
  if (DASH_C[name]) return runDashC(name, fields, cc);
  const spec = WRAPPERS[name];
  if (spec) {
    const { i, opts } = parseOptions(fields, 1, spec);
    if (opts.some((o) => spec.stop?.includes(o.name))) return;
    // Only `command`, `builtin` and the `time` keyword run a shell builtin in this shell; the other
    // wrappers (nohup, exec, nice, timeout …) are programs that cannot run one. evalCommand drops the
    // keyword's words, so a `time` here is the program (\time, "time", X=1 time, command time).
    const external = cc.external || head.text.includes("/") || !IN_SHELL_WRAPPERS.has(name);
    // timeout DURATION, taskset MASK …: an unquoted run-time value there may be several words (or none).
    for (const f of fields.slice(i, i + (spec.positionals ?? 0))) checkSplitValue(f);
    // exec -a NAME: the command runs with NAME as its argv[0] (bash started as `sh` runs in POSIX mode).
    const argv0 = name === "exec" ? opts.findLast((o) => o.name === "-a")?.value : undefined;
    const next = external ? { ...cc, external: true } : { ...cc };
    if (argv0) next.argv0 = argv0;
    return analyze(fields.slice(i + (spec.positionals ?? 0)), next);
  }
  if (PACKAGE_RUNNERS.has(name)) runPackageRunner(name, fields, cc);
  else if (name === "at" || name === "batch") runAt(fields, cc);
  else if (isInterpreter(name)) {
    scriptMayCallExported(cc);
    return runInterpreter(name, fields, cc);
  }
  // hash -p FILE NAME: NAME runs FILE from now on (hash -p /usr/bin/git ls; ls push …). An operand computed
  // at run time may be -p.
  if (["export", "declare", "typeset", "local", "readonly", "read", "mapfile", "readarray", "printf", "getopts", "let", "wait"].includes(name) && fields.some((f) => !f.unknown && TABLE_NAME.test(f.text))) throw tableDeny(fields.find((f) => !f.unknown && TABLE_NAME.test(f.text)).text);
  if (name === "hash") hashOptions(fields);
  if (NON_EXECUTING.has(name)) return;
  if (name === "set") setOptions(fields, cc.ctx);
  // shopt -o -s posix / keyword sets the same options as set -o (a run-time operand may be either).
  if (name === "shopt" && fields.slice(1).some((f) => f.unknown || /^-[A-Za-z]*o/.test(f.text))) {
    const operands = fields.slice(1).filter((f) => f.unknown || !f.text.startsWith("-"));
    if (operands.some((f) => f.unknown || f.text === "posix")) cc.ctx.posix = true;
    if (operands.some((f) => f.unknown || f.text === "keyword")) cc.ctx.keyword = true;
    if (operands.some((f) => f.unknown || f.text === "allexport")) cc.ctx.exports.all = true;
  }
  if (name === "set" || name === "shift") changePositional(name, fields, cc);
  if (name === "mapfile" || name === "readarray") mapfileCallback(fields, cc);
  // Any other program may run a script that calls an exported function (./x.sh, make, npm run …).
  if (!NO_SCRIPTS.has(name)) scriptMayCallExported(cc);
  // A command known to run another (strace, unshare, chroot …) without a parser here: an unquoted
  // run-time argument may be several words, among them the command it runs.
  if (isSpecial(head.text)) for (const f of fields.slice(1)) checkSplitValue(f);
  // An unknown command may be a wrapper the guard does not model (unshare -r, strace -f, docker exec
  // c, …): re-analyse the command line from every later word that can run a command.
  reanalyzeLater(fields, cc);
}

/**
 * Re-analyses a command line the guard has no parser for (strace -f …, docker exec c …, "$X" …) from every
 * later word that can run a command. A word with a file-name pattern (gi[t], g?t, *) may expand to such a
 * name when a file of that name exists: it is re-analysed as each of them it may match (not after a
 * program that never runs its arguments, such as `ls *` or `rm -rf dist/*`).
 */
function reanalyzeLater(fields, cc) {
  const runsNothing = !fields[0].unknown && NO_SCRIPTS.has(fields[0].text.replace(/^.*\//, ""));
  fields.forEach((f, k) => {
    if (k === 0) return;
    if (f.pattern) {
      if (!runsNothing) for (const name of patternReadings(f)) analyze([fieldOf(name), ...fields.slice(k + 1)], { ...cc, external: true });
    } else if (!f.unknown && isSpecial(f.text)) analyze(fields.slice(k), { ...cc, external: true });
  });
}

/**
 * The command names re-analysis follows (and dashed git binaries) that a word with a pattern may expand to.
 * A last component of only `*` (`tar czf x.tgz *`, `eslint src/*`) is not read as one: that form names every
 * file, and reading it as each command name would deny the everyday commands that use it (a known limit).
 */
function patternReadings(f) {
  if (f.starOnly) return [];
  const last = f.globText.replace(/^.*\//, "");
  // In any letter case (nocaseglob: GI[T] matches a file called git).
  const re = new RegExp(`^${last.split(UNK).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]*")}$`, "i");
  return [...SPECIAL, ...[...RISKY_GIT].map((n) => `git-${n}`)].filter((n) => re.test(n));
}

// What a quoted command name computed at run time ("$X") is read as, besides git, gh, a wrapper and a
// function: builtins and programs that run their arguments as a script or change this shell's state.
const RUNTIME_NAME_READINGS = [
  "eval",
  "source",
  "trap",
  "alias",
  "command",
  "builtin",
  "cd",
  "pushd",
  "popd",
  "unset",
  "export",
  "declare",
  "typeset",
  "local",
  "readonly",
  "read",
  "mapfile",
  "printf",
  "getopts",
  "let",
  "wait",
  "set",
  "shift",
  // hash -p FILE NAME changes what a later command name runs; shopt -o sets the options set -o sets
  // (keyword, posix, allexport).
  "hash",
  "shopt",
  "bash",
  "python",
  "node",
  "perl",
  "ruby",
  "php",
  "awk",
  // Programs that build the command they run from their arguments and from input read at run time
  // (xargs, find -exec, parallel), or split a string into one (env -S), and su / runuser -c.
  "xargs",
  "find",
  "parallel",
  "env",
  "su",
];
const VARIABLE_READINGS = new Set(["unset", "export", "declare", "typeset", "local", "readonly", "read", "mapfile", "printf", "getopts", "let", "wait"]);

/**
 * A quoted command name computed at run time ("$X" args…) may be any builtin or program. Besides git, gh,
 * a wrapper and a function (checked by the caller), it is read as each of RUNTIME_NAME_READINGS: eval and
 * source (the arguments are a script run in this shell), trap / mapfile -C (an argument is an action run
 * later), sh -c and interpreters (python -c, node -e), xargs / find / parallel (which fill the command in
 * from input or {} at run time), env (-S splits a string into a command), su -c, cd / pushd / popd and
 * command cd, and the builtins
 * that assign, unset or declare the variables their arguments name (declare B=main, printf -v B …, wait -p B,
 * unset B) or the positional parameters (set --, shift). A deny in any reading is final; the state after
 * the command is the union of what every reading may leave, the command running as a program included
 * (it changes nothing here). An unquoted run-time argument ("$X" $Y) may be a whole command line for
 * eval: denied.
 */
function runtimeCommandName(fields, cc) {
  const args = fields.slice(1);
  if (args.some(mayBeNone))
    throw new Deny('a command name computed at run time ("$X") with an unquoted run-time argument may be eval or a shell running a command line computed at run time, and cannot be checked');
  const { ctx } = cc;
  const start = saveState(ctx);
  const outcomes = [start];
  const positional = ctx.positional;
  const reading = (fn) => {
    restoreState(ctx, start);
    fn();
    outcomes.push(saveState(ctx));
  };
  const plain = { ...cc, external: false, runtimeName: true };
  // The builtins that assign or declare variables matter only when an argument can name one ("$X" -n 5
  // notes.txt is not a nameref declaration of anything): NAME, NAME=…, NAME[…], an option with an attached
  // name (-vNAME for printf, -aNAME for read, -pNAME for wait) or a word computed at run time (which may be
  // either).
  const namesVariable = args.some((f) => f.unknown || f.pattern || /^[A-Za-z_][A-Za-z0-9_]*(?:\[|\+?=|$)/.test(f.text) || /^-[A-Za-z]*[vap]/.test(f.text));
  for (const name of RUNTIME_NAME_READINGS) {
    if (!namesVariable && VARIABLE_READINGS.has(name)) continue;
    reading(() => analyze([fieldOf(name), ...args], plain));
  }
  // Any argument may be a script run in this shell (a trap action, a mapfile -C callback, complete -C …).
  for (const f of args) reading(() => runScript(f, plain, { sameShell: true }));
  const joined = joinStates(ctx, outcomes);
  if (cc.external || fields[0].text.replaceAll(UNK, "").includes("/")) {
    // Run by a program (nohup "$X" …), or a path ("$ROOT/x.sh"), the name cannot be a builtin: this shell's
    // state does not change.
    joined.vars = start.vars;
    joined.cwds = start.cwds;
    ctx.positional = positional;
  }
  restoreState(ctx, joined);
}

/**
 * hash -p FILE NAME… (or -pFILE NAME…): NAME runs FILE from now on (hash -p /usr/bin/git ls; ls push …):
 * denied. An option computed at run time may be -pFILE (unquoted, or a pattern, all three words). Without a NAME after it (`hash -p FILE`, `mkdir -p
 * dir` read as hash) the table does not change.
 */
function hashOptions(fields) {
  const args = fields.slice(1);
  for (let k = 0; k < args.length; k++) {
    const f = args[k];
    const wild = f.unknown || f.pattern;
    if (!wild && (f.text === "--" || !f.text.startsWith("-"))) return;
    if (!wild && !/^-[A-Za-z]*p/.test(f.text)) continue;
    // An unquoted $X or pattern may be all of -p FILE NAME.
    if (mayBeNone(f) || f.pattern) throw new Deny(HASH_TABLE);
    // -p FILE NAME takes two more words, -pFILE NAME (or a run-time word) one.
    const needed = !f.unknown && /p$/.test(f.text) ? 2 : 1;
    if (args.length - k - 1 >= needed) throw new Deny(HASH_TABLE);
    return;
  }
}

/** set -- ARGS / set ARGS / shift: the positional parameters change (they are no longer known here). */
function changePositional(name, fields, cc) {
  if (cc.external || !cc.ctx.positional) return;
  if (name === "shift") {
    cc.ctx.positional = null;
    return;
  }
  // set -e / set -o pipefail change options only; an operand, `-` or `--` sets the parameters.
  const args = fields.slice(1);
  for (let k = 0; k < args.length; k++) {
    const f = args[k];
    if (f.unknown || !/^[-+][A-Za-z]+$/.test(f.text)) {
      cc.ctx.positional = null;
      return;
    }
    if (/o$/.test(f.text)) k++;
  }
}

/**
 * compgen / complete: -C COMMAND runs COMMAND as a command line in a subshell (compgen at once, complete at
 * completion time), -F FUNCTION calls the function in this shell, and -W WORDLIST expands its words
 * (command substitutions included). A run-time -C or -W value, or a run-time word where an option may
 * stand (it may be -Ccommand), is denied; a run-time -F may name any function.
 */
function completionActions(fields, cc) {
  const { i, opts } = parseOptions(fields, 1, { short: "oAGWFCXPS" });
  const ended = i > 1 && !fields[i - 1].unknown && fields[i - 1].text === "--";
  if (!ended && fields[i]?.unknown) throw new Deny("a compgen / complete argument computed at run time may be the option -C COMMAND, which runs a command line that cannot be checked");
  for (const o of opts) {
    if (o.name === "-C") {
      // A subshell: what the command changes in this shell does not stay; a checkout does.
      const sub = forkCtx(cc.ctx);
      runScript(o.value ?? fieldOf(UNK), { ...cc, ctx: sub, vars: sub.vars, cwds: sub.cwds }, { sameShell: true });
    } else if (o.name === "-W") {
      if (!o.value || expansionMayRunCode(o.value.unknown ? UNKNOWN : o.value.text, false)) throw new Deny(PROMPT_CODE);
    } else if (o.name === "-F") {
      const names = !o.value || o.value.unknown ? [...cc.ctx.functions.keys()] : [o.value.text].filter((n) => cc.ctx.functions.has(n));
      mayCallFunctions(names, cc);
    }
  }
}

/** mapfile / readarray -C CALLBACK: the callback runs as a script in this shell (with -c, every N lines). */
function mapfileCallback(fields, cc) {
  const { opts } = parseOptions(fields, 1, { short: "dnOsuCc" });
  for (const o of opts) if (o.name === "-C") runScript(o.value ?? fieldOf(UNK), cc, { sameShell: true });
}

const HEAD_FILE = /(?:^|\/)(?:\.git|\.git\/worktrees\/[^/]+)\/HEAD$/;

// Commands whose operands are arithmetic expressions.
const ARITH_COMMANDS = new Set(["[[", "let"]);
// Commands that take variable names, where a subscripted name (a[…]) is evaluated.
const NAME_COMMANDS = new Set(["test", "[", "unset", "declare", "typeset", "local", "export", "readonly", "printf", "read", "mapfile", "readarray", "wait", "getopts"]);
const SUBSCRIPTED_NAME = /^[A-Za-z_][A-Za-z0-9_]*\[/;

/** Array subscripts that run code: arithmetic operands, subscripted variable names, a[…]=value as a command word. */
function checkNameArguments(name, fields, cc) {
  const arith = ARITH_COMMANDS.has(name);
  if (!arith && !NAME_COMMANDS.has(name) && !SUBSCRIPTED_NAME.test(fields[0].text)) return;
  const known = fields.filter((f, k) => !f.unknown && (arith ? k > 0 : SUBSCRIPTED_NAME.test(f.text)));
  // A subscripted name (unset 'A[x]', declare A[x]=v, let A[x]=…) is checked as an element subscript.
  for (const f of known) if (SUBSCRIPTED_NAME.test(f.text)) checkElementSubscript(f.text, cc);
  const texts = known.filter((f) => !SUBSCRIPTED_NAME.test(f.text)).map((f) => f.text);
  if (texts.length > 0) checkSubscripts(texts, cc, true);
}

// Commands that assign the variables named in their arguments from input read at run time.
// wait -p NAME (bash 5.1+) unsets NAME, then assigns it the id of the job it waited for, if any.
const VAR_WRITERS = new Set(["read", "mapfile", "readarray", "getopts", "let", "wait"]);
// Their options: the letters that take a value (attached, -aNAME, or the next word) and, among them, the
// ones whose value names the variable assigned (read -a NAME, printf -v NAME); `operands`: the operands
// that name variables (every one, the first, the second, none); `also`: the variables always assigned.
const VAR_WRITER_OPTIONS = {
  read: { values: "adinNptu", names: "a", operands: "all", also: ["REPLY"] },
  mapfile: { values: "dnOsuCc", names: "", operands: "first", also: ["MAPFILE"] },
  readarray: { values: "dnOsuCc", names: "", operands: "first", also: ["MAPFILE"] },
  printf: { values: "v", names: "v", operands: "none", also: [] },
  getopts: { values: "", names: "", operands: "second", also: ["OPTARG", "OPTIND"] },
  wait: { values: "p", names: "p", operands: "none", also: [] },
};

/**
 * read X, read -a A / -aA, mapfile A, getopts OPTS X, printf -v X / -vX, let X=…, wait -p X / -pX: the named
 * variables now hold values known only at run time (wait -p unsets X first, then may assign it a job id).
 * The options are parsed as the builtin parses them (a value attached to its letter or in the next word; the
 * options end at `--` or the first operand, also a run-time one that cannot start with "-"). A variable name
 * known only at run time (read "$N", printf -v"$N", an option word computed at run time that may be -vNAME,
 * -aNAME or -pNAME, a pattern, an unquoted run-time value that may be several words) may name any variable, among
 * them an element of BASH_CMDS or BASH_ALIASES (printf -v "$N" /usr/bin/git with N='BASH_CMDS[ls]' makes
 * `ls` run git): denied. A let expression with a run-time part (let "$E": the expression is evaluated after
 * expansion, and it may assign any variable, though only a number) makes every variable a run-time value,
 * HOME and IFS included. A table named literally (read -aBASH_CMDS, printf -v 'BASH_ALIASES[g]') is denied.
 */
const RUNTIME_VARIABLE_NAME =
  "a variable name computed at run time (read \"$N\", printf -v \"$N\", a run-time option word) may name BASH_CMDS or BASH_ALIASES (the command or alias table), which cannot be checked";

function forgetVariables(name, fields, cc) {
  const { ctx } = cc;
  const forget = (n) => ctx.vars.set(n, { value: UNKNOWN, exported: ctx.vars.get(n)?.exported ?? false });
  const forgetAll = () => {
    // read "$N", printf -v "$N" …: the name may be BASH_CMDS[ls] or BASH_ALIASES[g] (a string value, which
    // `let` cannot assign), and then a later command name runs another program or command line.
    if (name !== "let") throw new Deny(RUNTIME_VARIABLE_NAME);
    for (const n of new Set([...ctx.vars.keys(), "HOME", "IFS"])) forget(n);
  };
  const runtime = (f) => f.unknown || f.pattern || f.glob;
  // A run-time word where an option may stand is one only when it may start with "-": a leading run-time
  // part or wildcard, or a literal start "-" (printf "Total: $n\n" is the format, which ends the options).
  // A number ($!, $?, $((…)), a variable assigned only one: `numeric`) is never an option that names a
  // variable (wait $!, wait "$pid"). printf's only option is -v NAME / -vNAME, and NAME (or NAME[subscript])
  // ends in a name character or "]": a word whose literal end cannot (printf "${GREEN}ok${RESET}\n") is
  // the format.
  const mayNameByOption = (f) => {
    if (f.numeric) return false;
    const t = f.pattern && f.globText !== undefined ? f.globText : f.text;
    if (!t.startsWith(UNK) && !t.startsWith("-") && !f.glob) return false;
    return !(name === "printf" && /[^A-Za-z0-9_\]][^\]]*$/.test(t.slice(t.lastIndexOf(UNK) + 1)));
  };
  // NAME or NAME[subscript]; anything else is not a variable name (an error that assigns nothing).
  const named = (f) => {
    if (!f) return;
    if (runtime(f)) return forgetAll();
    const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\[.*\])?$/s.exec(f.text);
    if (!m) return;
    // read -aBASH_CMDS, printf -v'BASH_ALIASES[g]' …: the command or alias table (see HASH_TABLE_WORD).
    if (TABLE_NAME.test(m[1])) throw tableDeny(m[1]);
    // printf -v'A[$(…)]' (an attached name, which checkNameArguments does not see): the subscript is evaluated.
    if (f.text.length > m[1].length) checkElementSubscript(f.text, cc);
    forget(m[1]);
  };
  const args = fields.slice(1);
  if (name === "let") {
    for (const f of args) {
      if (runtime(f)) return forgetAll();
      for (const m of f.text.matchAll(/([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*(?:[-+*/%&|^]|<<|>>)?=(?!=)|(?:\+\+|--)\s*([A-Za-z_]\w*)|([A-Za-z_]\w*)\s*(?:\+\+|--)/g)) forget(m[1] ?? m[2] ?? m[3]);
    }
    return;
  }
  const spec = VAR_WRITER_OPTIONS[name];
  for (const n of spec.also) forget(n);
  let k = 0;
  for (; k < args.length; k++) {
    const f = args[k];
    if (runtime(f)) {
      // getopts "$OPTSPEC" opt: getopts has no options, so a run-time optstring names no variable (-vB is a
      // usage error). Only a run-time first word that is `--` moves the name to the word after next.
      if (name === "getopts" && !mayBeWords(f)) {
        named(args[k + 1]);
        if (k === 0) named(args[k + 2]);
        return;
      }
      // printf "$B" with B=$(git branch --show-current): a ref name never starts with "-", so it is the format.
      if (name === "printf" && f.unknown && f.refSafe && !f.pattern && !f.glob) return;
      // printf "Total: $n\n", wait $!: a word that cannot be an option naming a variable ends the options.
      if (!mayNameByOption(f)) break;
      return forgetAll();
    }
    if (f.text === "--") {
      k++;
      break;
    }
    if (!/^-./.test(f.text)) break;
    for (let j = 1; j < f.text.length; j++) {
      if (!spec.values.includes(f.text[j])) continue;
      const attached = f.text.slice(j + 1);
      const value = attached ? fieldOf(attached) : args[++k];
      if (spec.names.includes(f.text[j])) named(value);
      // read -p $P B: an unquoted run-time value may be several words (P='x -a B').
      else if (!attached && value && mayBeWords(value)) return forgetAll();
      break;
    }
  }
  const operands = args.slice(k);
  if (spec.operands === "all") operands.forEach(named);
  else if (spec.operands === "first") named(operands[0]);
  else if (spec.operands === "second") named(operands[1]);
}

/**
 * unset [-v|-n] NAME…: the variables are gone (bash then reads them as empty) when the command always
 * runs; after && / ||, in a pipeline, in the background or in a function or compound command that runs
 * only conditionally, they may still hold their value (a run-time value). `unset -f` removes functions
 * only. A name computed at run time may be any variable. An operand that is not a variable name
 * (F=x, 'F x', F.x, F+, F/) is an error that unsets nothing, and a variable that is (or may be)
 * readonly is not unset either: it may keep its value.
 */
function unsetVariables(fields, cc) {
  const { ctx } = cc;
  const set = (name, entry) => (cc.unconditional && !mayBeReadonly(ctx, name) ? ctx.vars.set(name, entry) : maybeSet(ctx.vars, name, entry));
  const names = [];
  let options = true;
  for (const f of fields.slice(1)) {
    if (options && !f.unknown && f.text === "--") options = false;
    else if (options && !f.unknown && /^-[A-Za-z]+$/.test(f.text)) {
      if (f.text.includes("f")) return; // functions only (with -v too it is an error that unsets nothing)
    } else {
      options = false;
      names.push(f);
    }
  }
  for (const f of names) {
    if (f.unknown) {
      // unset "$X": any variable (HOME too) may be gone.
      for (const name of new Set([...ctx.vars.keys(), "HOME"])) maybeSet(ctx.vars, name, { value: "", unset: true, exported: false });
      continue;
    }
    // NAME, or NAME[subscript] (one array element); anything else is not a valid identifier.
    const m = /^([A-Za-z_][A-Za-z0-9_]*)(\[.*\])?$/s.exec(f.text);
    if (!m) continue;
    // unset 'a[1]' removes one element: the array's value is no longer known.
    if (m[2]) maybeSet(ctx.vars, m[1], { value: "", unset: true, exported: false });
    else set(m[1], { value: "", unset: true, exported: false });
  }
}

/** at / batch: the job is a shell script read from standard input (or from a file with -f). */
function runAt(fields, cc) {
  const { opts } = parseOptions(fields, 1, { short: "qft", long: [] });
  if (opts.some((o) => ["-l", "-r", "-d", "-c", "-V"].includes(o.name))) return; // list, remove, show the queue
  const file = opts.find((o) => o.name === "-f")?.value;
  if (file) {
    if (writtenEarlier(cc, file) || file.unknown || STDIN_PATH.test(file.text)) throw new Deny(WRITTEN_SCRIPT);
    return;
  }
  if (cc.stdin?.proc || (cc.piped && !cc.stdin)) throw new Deny(STDIN_SCRIPT);
  if (cc.stdin) runScript(fieldOf(cc.stdin.text), { ...cc, stdin: null, piped: null });
}

const PACKAGE_RUNNERS = new Set(["npx", "npm", "pnpm", "yarn", "bunx", "pnpx"]);

/**
 * npx -c 'script', npm exec -c / --call 'script', pnpm dlx|exec -c (shell mode), yarn exec 'script':
 * the script runs through a shell, like bash -c. The command these tools run otherwise is found by
 * the re-analysis from later words that the caller does next (npx tsx -e …, npm exec -- git …).
 */
function runPackageRunner(name, fields, cc) {
  let k = 1;
  if (name !== "npx" && name !== "bunx" && name !== "pnpx") {
    // The subcommand is found by name, so global options with values (npm --prefix x exec …) are skipped.
    const runs = { npm: ["exec", "x"], pnpm: ["dlx", "exec"], yarn: ["dlx", "exec"] }[name] ?? [];
    k = fields.findIndex((f, n) => n > 0 && !f.unknown && runs.includes(f.text));
    if (k < 0) return;
    const sub = fields[k];
    k++;
    if (name === "yarn" && sub.text === "exec") return runScript(joinedScript(fields.slice(k)), cc);
  }
  let shellMode = false;
  for (; k < fields.length; k++) {
    const f = fields[k];
    if (f.unknown) {
      // npx $X: X may be -c and a script, not one package or command name.
      checkSplitValue(f);
      if (shellMode) break;
      return;
    }
    const t = f.text;
    if (t === "--") break;
    if (!t.startsWith("-")) break;
    if (t === "-c" || t === "--call" || t.startsWith("--call=")) {
      if (name === "pnpm" || name === "pnpx") {
        shellMode = true;
        continue;
      }
      return runScript(t.startsWith("--call=") ? fieldOf(t.slice("--call=".length)) : fields[k + 1], cc);
    }
    if (t === "--shell-mode") shellMode = true;
    else if (/^(?:-p|--package)$/.test(t)) checkSplitValue(fields[++k]);
  }
  if (shellMode) runScript(joinedScript(fields.slice(k + (fields[k]?.text === "--" ? 1 : 0))), cc);
}

/** The words of a command that a tool joins with spaces and runs through a shell; unknown parts fail closed. */
function joinedScript(words) {
  if (words.some((f) => f.unknown)) throw new Deny("a shell script computed at run time (a variable, command substitution or process substitution) cannot be checked");
  return fieldOf(joinFields(words));
}

/** for NAME in w1 w2 …: NAME takes each word in turn (alternatives); without `in`, the unknown "$@". */
function loopVariable(fields, cc) {
  const name = fields[1];
  if (!name || name.unknown || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name.text)) return;
  const values = fields[2]?.text === "in" ? fields.slice(3) : null;
  let value = UNKNOWN;
  // select: NAME comes from a reply read at run time (see evalFor).
  if (fields[0].text !== "select" && values && values.length > 0 && !values.some((f) => f.unknown)) {
    value = values.length === 1 ? values[0].text : `${ALT_L}${values.map((f) => f.text).join(ALT_SEP)}${ALT_R}`;
  }
  const entry = { value, exported: cc.ctx.vars.get(name.text)?.exported ?? false };
  if (cc.unconditional && fields[0].text !== "select" && !mayBeReadonly(cc.ctx, name.text)) cc.ctx.vars.set(name.text, entry);
  else maybeSet(cc.ctx.vars, name.text, entry);
}

/**
 * True for an argument computed at run time that may begin with "-" (and so be an option such as --force),
 * or a glob pattern that may expand to such a file name.
 */
const optionLike = (a) => (a.unknown && a.text.startsWith(UNK) && !a.refSafe) || !!a.glob;

/** True for a field of an unquoted run-time expansion: it may stand for any number of words, none included. */
const mayBeNone = (a) => a.unknown && a.split && !a.refSafe;
/** … or for several words (also a glob pattern, which may expand to options: a file called -b). */
const mayBeWords = (a) => mayBeNone(a) || !!a.glob;

const PATTERN_OPERAND =
  "an unquoted file-name pattern (* ? […]) used as an option value or an operand before the command may expand to several words, which shifts the command that runs; it cannot be checked (quote it)";
const SPLIT_OPERAND =
  "an unquoted run-time expansion ($X, $(…)) used as an option value or an operand before the command may be several words or none, which shifts the command that runs; it cannot be checked (quote it)";

/**
 * Fails closed for a field an option parser takes as one option value or operand (git -C $X, timeout $X,
 * nice -n $X, flock $X …) when it is an unquoted run-time expansion: the shell may split it into several
 * words (or none), so the words after it may be options, or the command, that the guard does not see.
 */
function checkSplitValue(field) {
  if (field && mayBeNone(field)) throw new Deny(SPLIT_OPERAND);
  // A file-name pattern there may expand to several words too (`git -C pu* status` with a directory pu0
  // and a file push runs `git -C pu0 push status`).
  if (field?.pattern) throw new Deny(PATTERN_OPERAND);
  return field;
}

/**
 * True when `cd NAME` may search CDPATH: NAME is relative and does not start with ./ or ../ (nor is . or
 * ..), and CDPATH is set in this command line (also as a prefix assignment) or in the environment.
 */
function cdpathApplies(text, cc) {
  if (/^(?:\/|\.\.?(?:\/|$))/.test(text)) return false;
  const v = cc.vars.get("CDPATH");
  if (v) return !v.unset && v.value !== "";
  return !!process.env.CDPATH;
}

function changeDirectory(fields, cc) {
  // Options are -L/-P/-e/-@ clusters and "--"; a bare "-" is the previous directory (OLDPWD), not an option.
  const args = fields.slice(1).filter((f) => f.unknown || !/^-[LPe@]+$|^--$/.test(f.text));
  const target = args[0];
  let next;
  if (!target && fields[0].text.replace(/^.*\//, "") === "pushd") next = [UNKNOWN]; // swaps the top two stack entries
  else if (!target) {
    // A bare cd goes to $HOME as the command sees it (reassigned earlier in the line, or as a prefix
    // assignment); with HOME unset or empty it fails or stays.
    const v = cc.vars.get("HOME");
    const home = v ? (v.unset ? "" : v.value) : homedir();
    if (home === UNKNOWN || home.includes(UNK) || MARKERS.test(home)) next = [UNKNOWN];
    else if (home === "") next = cc.cwds.slice();
    else next = cc.cwds.map((c) => dirOf(c, fieldOf(home)));
  } else if (target.toplevel && target.text === UNK) next = cc.cwds.map((c) => toplevelOf(c, cc));
  else if (target.unknown || target.text === "-" || /^[+-]\d+$/.test(target.text)) next = [UNKNOWN];
  // bash looks a relative name up in CDPATH first: the directory depends on the CDPATH entries.
  else if (cdpathApplies(target.text, cc)) next = [UNKNOWN];
  else next = cc.cwds.map((c) => dirOf(c, target));
  cc.ctx.cwds = cc.op === "&&" ? [...new Set(next)] : union(cc.ctx.cwds, next);
}

/** `cd "$(git rev-parse --show-toplevel)"`: the top directory of the work tree containing `cwd`. */
function toplevelOf(cwd, cc) {
  if (cwd === UNKNOWN || ["GIT_DIR", "GIT_WORK_TREE"].some((n) => cc.vars.get(n) && !cc.vars.get(n).unset)) return UNKNOWN;
  const key = `toplevel\0${cwd}`;
  if (!cc.ctx.cache.has(key)) {
    let top = UNKNOWN;
    if (existsSync(cwd)) {
      const r = gitSync(["rev-parse", "--show-toplevel"], { cwd });
      if (!r.error && r.status === 0 && r.stdout.trim()) top = r.stdout.trim();
    }
    cc.ctx.cache.set(key, top);
  }
  return cc.ctx.cache.get(key);
}

/** True when NAME is (or may be) readonly here, so `unset NAME` may fail and leave its value. */
const mayBeReadonly = (ctx, name) => ctx.readonly.has(name) || ctx.readonly.has(ANY_NAME);
// In ctx.readonly: any variable may be readonly (readonly "$V").
const ANY_NAME = "\0any";
// Variables a run-time `declare "$V"` / `export "$V"` may assign besides those the line already set.
const IMPLICIT_VARS = ["HOME", "CDPATH", "GIT_DIR", "GIT_WORK_TREE"];

/**
 * export / declare / typeset / local / readonly: NAME=value assigns, -x (and export) exports, -r (and
 * readonly) makes NAME readonly (recorded in ctx.readonly: a later unset may fail). A nameref (-n:
 * `declare -n r=B` makes $r read and assign B) is not modelled: it is denied, and so is an option group
 * computed at run time, which may be -n. An operand computed at run time (declare "$V", V=B=main) may
 * assign any variable.
 */
function declare(name, fields, cc) {
  const { ctx } = cc;
  const nameref = name === "declare" || name === "typeset" || name === "local";
  const options = fields.slice(1).filter((f) => !f.unknown && /^-[A-Za-z]+$/.test(f.text));
  if (nameref && options.some((f) => f.text.includes("n"))) throw new Deny(`a nameref (${name} -n) cannot be checked`);
  const exported = name === "export" || options.some((f) => f.text.includes("x"));
  const readonly = name === "readonly" || (nameref && options.some((f) => f.text.includes("r")));
  exportFunctions(name, fields, options, ctx);
  // readonly -f / declare -f / -F: functions, not variables.
  if (options.some((f) => /[fF]/.test(f.text))) return;
  for (const f of fields.slice(1)) {
    // declare B[0]=main, local A[$i]+=x: an element assignment ($B is ${B[0]}), so B becomes a run-time
    // value (its attributes kept). The subscript is evaluated as arithmetic (checkNameArguments checks a
    // literal one; a run-time one is checked here as far as it is known).
    const element = /^([A-Za-z_][A-Za-z0-9_]*)\[/.exec(f.text);
    if (element && f.text.includes("=")) {
      if (f.unknown) checkElementSubscript(f.text, cc);
      setVar(ctx.vars, element[1], UNKNOWN, exported);
      if (readonly) ctx.readonly.add(element[1]);
      continue;
    }
    if (f.unknown) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/.exec(f.text);
      if (m) {
        if (readonly) ctx.readonly.add(m[1]);
        setVar(ctx.vars, m[1], UNKNOWN, exported);
        continue;
      }
      if (nameref && (optionLike(f) || f.text.startsWith("-"))) throw new Deny(`${name} with an option computed at run time (it may be -n, a nameref) cannot be checked`);
      // declare "$V": any variable may now hold a run-time value (or be readonly).
      for (const n of new Set([...ctx.vars.keys(), ...IMPLICIT_VARS])) {
        ctx.vars.set(n, { value: UNKNOWN, exported: exported || (ctx.vars.get(n)?.exported ?? false), refSafe: false });
      }
      if (readonly) ctx.readonly.add(ANY_NAME);
      continue;
    }
    if (f.text.startsWith("-")) continue;
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/.exec(f.text);
    if (m) {
      const value = f.text.slice(m[0].length);
      setVar(ctx.vars, m[1], value.includes(UNK) ? UNKNOWN : value, exported);
      if (readonly) ctx.readonly.add(m[1]);
    } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(f.text)) {
      if (exported) ctx.vars.set(f.text, { ...(ctx.vars.get(f.text) ?? { value: UNKNOWN }), exported: true });
      if (readonly) ctx.readonly.add(f.text);
    }
  }
}

/**
 * Context for a separate shell process: same directories, exported variables only, positional
 * parameters when known (`bash -c 'script' $0 $1 …`), and whether xargs/find/parallel supply
 * arguments at run time.
 */
function nestedCtx(cc, positional) {
  // HOME (and CDPATH when it comes from the environment) are exported already: assigning them keeps them so.
  const vars = new Map([...cc.vars].filter(([k, v]) => v.exported || k.startsWith("GIT_") || k === "HOME" || k === "CDPATH"));
  return {
    ...cc.ctx,
    cwds: cc.cwds.slice(),
    vars,
    depth: cc.ctx.depth + 1,
    positional,
    appended: !!cc.appended,
    replace: cc.replace ?? null,
    feed: cc.feed ?? null,
    // The script reads the standard input of the command that runs it (echo … | bash -c 'bash').
    input: cc.stdin || cc.piped ? { stdin: cc.stdin ?? null, piped: cc.piped ?? null } : null,
    // A new shell process starts with no traps of its own.
    traps: new Map(),
    inTrap: false,
    trapChecked: null,
    parentCtx: cc.ctx,
  };
}

/**
 * Runs the checks on a script string (bash -c, eval, su -c, an alias, a git --exec command …).
 * Fail closed: a script whose text is computed at run time is denied whatever its visible part says,
 * because static analysis cannot see what it will contain.
 */
function runScript(field, cc, { sameShell = false, positional, fill = true, posix = false, keyword = false, bash = false } = {}) {
  if (!field) {
    if (cc.appended) throw new Deny("a shell script supplied at run time (xargs, find -exec, parallel) cannot be checked");
    return;
  }
  if (field.unknown || field.proc) throw new Deny("a shell script computed at run time (a variable, command substitution or process substitution) cannot be checked");
  if (fill && cc.replace != null && field.text.includes(cc.replace))
    throw new Deny(`a shell script that xargs, find or parallel fills in at run time (${cc.replace || "replacement string"}) cannot be checked`);
  if (field.text.trim() === "") return;
  let nodes;
  try {
    nodes = new Parser(field.text).parse();
  } catch (e) {
    if (e instanceof ParseError) return crude(field.text, cc, { strict: true });
    throw e;
  }
  if (!sameShell) {
    const nested = nestedCtx(cc, positional);
    // sh / dash, bash --posix …: the new shell runs in POSIX mode (it keeps the mode of this one too).
    if (posix) nested.posix = true;
    if (keyword) nested.keyword = true;
    // Only a script bash runs (bash -c, bash script) is sure to have bash's keywords (time): sh -c, su -c, a
    // git alias, xargs / find -exec … may run it in another shell (evalCommand reads `time` both ways there).
    nested.foreign = !bash;
    // bash -c '…' & (or in a pipeline): the shell may still be running when the commands after it run.
    if (cc.op === "&" || cc.op === "|") return inAsync(nested, () => evaluate(nodes, nested));
    return evaluate(nodes, nested);
  }
  cc.ctx.depth++;
  try {
    withInput(cc.ctx, { stdin: cc.stdin ?? null, piped: cc.piped ?? null }, () => evaluate(nodes, cc.ctx));
  } finally {
    cc.ctx.depth--;
  }
}

function runEval(fields, cc) {
  const args = fields.slice(1);
  if (args.some((f) => f.unknown)) throw new Deny("eval of text computed at run time (a variable or command substitution) cannot be checked");
  const script = fieldOf(joinFields(args));
  // Under a program (nohup eval …, timeout 5 eval …) eval cannot run in this shell: what its script would
  // change here (unset B, for F in …, cd) does not happen. The script is still checked, in a copy.
  if (cc.external) {
    const sub = forkCtx(cc.ctx);
    return withPrefixAssignments({ ...cc, ctx: sub }, () => runScript(script, { ...cc, ctx: sub, vars: sub.vars, cwds: sub.cwds }, { sameShell: true }));
  }
  return withPrefixAssignments(cc, () => runScript(script, cc, { sameShell: true }));
}

/**
 * Runs `fn` (a builtin that runs a script in this shell: eval) with the command's prefix assignments in
 * effect, as bash keeps them while the builtin runs (`IFS=- eval '…'` splits at "-"). Afterwards each
 * such variable is back to its value before, or a run-time value when the script itself assigned it.
 */
function withPrefixAssignments(cc, fn) {
  const { ctx } = cc;
  const prefix = [...cc.vars].filter(([k, v]) => ctx.vars.get(k) !== v);
  if (prefix.length === 0) return fn();
  const before = new Map(prefix.map(([k]) => [k, ctx.vars.get(k)]));
  for (const [k, v] of prefix) ctx.vars.set(k, v);
  try {
    return fn();
  } finally {
    for (const [k, v] of prefix) {
      const now = ctx.vars.get(k);
      const old = before.get(k);
      if (now !== v) ctx.vars.set(k, { value: UNKNOWN, exported: !!(now?.exported || old?.exported), refSafe: false });
      else if (old) ctx.vars.set(k, old);
      else ctx.vars.delete(k);
    }
  }
}

const STDIN_SCRIPT = "a script fed to a shell on standard input (a pipe, here-string, here-document or process substitution) cannot be checked";

/** source FILE / . FILE: a process substitution or standard input as the file is a run-time script. */
function runSource(fields, cc) {
  const file = fields[1];
  if (!file) return;
  if (file.proc) throw new Deny("sourcing a process substitution (source <(…)) runs a script computed at run time and cannot be checked");
  if (!file.unknown && STDIN_PATH.test(file.text)) throw new Deny(STDIN_SCRIPT);
  if (writtenEarlier(cc, file)) throw new Deny(WRITTEN_SCRIPT);
  if (cc.appended && fields.length === 1) throw new Deny("a script supplied at run time (xargs, find -exec) cannot be checked");
  // The sourced file may reassign any variable: none keeps the ref-name guarantee.
  for (const [name, v] of cc.ctx.vars) if (v.refSafe || v.blankless) cc.ctx.vars.set(name, { ...v, refSafe: false, blankless: false });
  // It may call any function defined so far, in this shell (a trap that function sets counts from here).
  mayCallFunctions(hiddenCalls(cc.ctx, false), cc);
}

const STARTUP_SCRIPT =
  "a shell startup file (BASH_ENV, ENV, --rcfile, --init-file) computed at run time, or given as a process substitution or standard input, runs a script that cannot be checked";

/**
 * A startup file the new shell runs before its own script: like a script file, its contents are not on the
 * command line, so it is allowed only as a fixed path that the line has not written; computed at run
 * time, a process substitution (BASH_ENV=<(…)) or standard input (/dev/stdin) it is denied.
 */
function checkStartupFile(field, cc) {
  if (!field || (!field.unknown && field.text === "")) return;
  if (field.unknown || field.proc || STDIN_PATH.test(field.text)) throw new Deny(STARTUP_SCRIPT);
  if (writtenEarlier(cc, field)) throw new Deny(WRITTEN_SCRIPT);
  scriptMayCallExported(cc);
}

/** The value of a startup variable (BASH_ENV, ENV) the line sets, as a field; null when it does not set it. */
function startupVariable(name, cc) {
  const v = cc.vars.get(name);
  if (!v || v.unset) return null;
  return v.value === UNKNOWN ? fieldOf(UNK) : fieldOf(v.value);
}

function runShell(fields, cc, argv0) {
  let i = 1;
  let dashC = false;
  let readsStdin = false;
  let interactive = false;
  const startup = [];
  // Every shell but bash runs special builtins the POSIX way (sh is dash here, or bash in POSIX mode).
  const bash = ["bash", "rbash"].includes(fields[0].text.replace(/^.*\//, ""));
  // bash started with another argv[0] (exec -a sh bash …): bash enters POSIX mode when it is called `sh`
  // (or `-sh`); any name other than bash, or one computed at run time, is read as possibly POSIX mode.
  const called = argv0 && !argv0.unknown ? argv0.text.replace(/^.*\//, "").replace(/^-/, "") : argv0 ? UNK : null;
  let posix = !bash || (called !== null && !["bash", "rbash"].includes(called));
  let keyword = false;
  // SHELLOPTS in its environment sets the new shell's options (posix, keyword …).
  const shellopts = cc.vars.get("SHELLOPTS");
  if (shellopts && !shellopts.unset && shellopts.exported) {
    keyword = shellopts.value === UNKNOWN || /keyword/.test(shellopts.value);
    posix ||= shellopts.value === UNKNOWN || /posix/.test(shellopts.value);
  }
  while (i < fields.length) {
    const f = fields[i];
    // bash $X: X may be options and a script (-c 'git${IFS}push…'), not one file name.
    if (f.unknown) {
      checkSplitValue(f);
      break;
    }
    const t = f.text;
    if (t === "--" || t === "-") {
      i++;
      break;
    }
    if (t.startsWith("--command=")) return runScript(fieldOf(t.slice("--command=".length)), cc, { positional: [fields[0].text], posix, keyword, bash });
    if (t === "--command") {
      dashC = true;
      i++;
      continue;
    }
    if (t.startsWith("--")) {
      if (["--rcfile", "--init-file", "--init-command"].includes(t)) startup.push(checkSplitValue(fields[++i]) ?? fieldOf(""));
      if (t === "--posix") posix = true;
      i++;
      continue;
    }
    if (/^[-+][A-Za-z]+$/.test(t)) {
      i++;
      for (const ch of t.slice(1)) {
        if (ch === "c") dashC = true;
        else if (ch === "s") readsStdin = true;
        else if (ch === "i") interactive = true;
        else if (ch === "a" && t.startsWith("-")) cc.ctx.exports.all = true; // allexport
        else if (ch === "k" && t.startsWith("-")) keyword = true;
        else if (ch === "o" || ch === "O") {
          const value = checkSplitValue(fields[i++]);
          if (ch === "o" && t.startsWith("-") && value) {
            keyword ||= value.unknown || value.text === "keyword";
            posix ||= value.unknown || value.text === "posix";
          }
        }
      }
      continue;
    }
    break;
  }
  // Startup files: BASH_ENV (read by a non-interactive bash), ENV (an interactive sh, or bash in POSIX mode)
  // and --rcfile/--init-file (an interactive bash). A variable set anywhere in the line counts, exported or
  // not: the hook does not see whether the environment already exports it.
  for (const f of startup) if (interactive) checkStartupFile(f, cc);
  checkStartupFile(startupVariable("BASH_ENV", cc), cc);
  if (interactive) checkStartupFile(startupVariable("ENV", cc), cc);
  if (dashC) {
    // bash -c 'script' $0 $1 …: the script sees the literal arguments as positional parameters.
    const positional = fields.slice(i + 1).map((f) => f.text);
    if (positional.length === 0) positional.push(fields[0].text);
    return runScript(fields[i], cc, { positional, posix, keyword, bash });
  }
  const file = readsStdin ? undefined : fields[i];
  if (file) {
    if (file.proc) throw new Deny("a shell script produced by a process substitution (bash <(…)) is computed at run time and cannot be checked");
    if (writtenEarlier(cc, file)) throw new Deny(WRITTEN_SCRIPT);
    // A script file on disk: its contents are not on the command line, but it may call exported functions.
    if (file.unknown || !STDIN_PATH.test(file.text)) return scriptMayCallExported(cc);
  }
  if (cc.stdin || cc.piped) throw new Deny(STDIN_SCRIPT);
  if (cc.appended) throw new Deny("a shell script supplied at run time (xargs, find -exec, parallel) cannot be checked");
}

function runEnv(fields, cc) {
  const vars = new Map(cc.vars);
  let cwds = cc.cwds;
  let argv0;
  let i = 1;
  let optionsDone = false;
  const clear = () => {
    for (const k of new Set([...vars.keys(), "GIT_DIR", "GIT_WORK_TREE"])) vars.set(k, { value: "", unset: true, exported: false });
  };
  while (i < fields.length) {
    const f = fields[i];
    // A run-time operand, or one with a file-name pattern (pathname expansion gives it a file's name).
    if (f.unknown || f.pattern || f.glob) {
      // env -$X / env "$X" 'cmd': a run-time option may be -S, which splits the next word into a command.
      if (!optionsDone && (optionLike(f) || f.text.startsWith("-"))) throw new Deny("an env option computed at run time (it may be -S, which runs a command line) cannot be checked");
      // env "NAME=$x" …: an assignment of a run-time value.
      const op = envOperand(f);
      if (!op || op.maybe) {
        if (op?.maybe) mayBeAssignment(fields.slice(i + 1));
        break;
      }
      if (op.name) vars.set(op.name, { value: UNKNOWN, exported: true });
      optionsDone = true; // env reads options only before the first operand
      i++;
      continue;
    }
    const t = f.text;
    if (!optionsDone && t === "--") {
      optionsDone = true;
      i++;
      continue;
    }
    if (!optionsDone && t === "-") {
      clear();
      i++;
      continue;
    }
    if (!optionsDone && t.startsWith("-")) {
      let opts;
      if (t.startsWith("--")) {
        const eq = t.indexOf("=");
        const name = eq < 0 ? t : t.slice(0, eq);
        let value = eq < 0 ? undefined : fieldOf(t.slice(eq + 1));
        i++;
        if (value === undefined && ["--unset", "--chdir", "--split-string", "--argv0"].includes(name)) value = checkSplitValue(fields[i++]);
        opts = [{ name: { "--unset": "-u", "--chdir": "-C", "--split-string": "-S", "--ignore-environment": "-i", "--argv0": "-a" }[name] ?? name, value }];
      } else ({ i, opts } = parseOptions(fields, i, { short: "uCSPa" }));
      for (const o of opts) {
        if (o.name === "-i") clear();
        else if (o.name === "-u" && o.value) vars.set(o.value.text, { value: "", unset: true, exported: false });
        else if (o.name === "-C") cwds = cwds.map((c) => dirOf(c, o.value));
        // env -a NAME / --argv0=NAME (newer coreutils): the command's argv[0], as for exec -a.
        else if (o.name === "-a" && o.value) argv0 = o.value;
        else if (o.name === "-S") {
          // env -S 'cmd args' splits the string into arguments at this position.
          if (!o.value || o.value.unknown) throw new Deny("env -S with a command line computed at run time cannot be checked");
          // env -S decodes its own escapes (\_ is a word break, \c ends the string, \t, \n …) and ${VAR},
          // which the shell's word splitting used below does not: such a string is not checked.
          if (/[\\$]/.test(o.value.text)) throw new Deny("env -S with escape sequences (\\_ \\c …) or ${VAR} in its string cannot be checked");
          return runEnv([fields[0], ...(argv0 ? [fieldOf("-a"), argv0] : []), ...splitWords(o.value.text, cc), ...fields.slice(i)], { ...cc, vars, cwds });
        }
      }
      continue;
    }
    // env takes every argument holding "=" before the command as an assignment (see envOperand).
    if (!t.includes("=")) break;
    const op = envOperand(f);
    if (op.name) vars.set(op.name, { value: op.value, exported: true });
    optionsDone = true;
    i++;
  }
  // env runs a program: a shell builtin after it (unset, cd, export) does not change this shell.
  return analyze(fields.slice(i), { ...cc, vars, cwds, external: true, ...(argv0 ? { argv0 } : {}) });
}

/** Splits a string into words like the shell would (used for env -S and alias values). */
function splitWords(text, cc) {
  try {
    const nodes = new Parser(text).parse();
    const words = nodes[0]?.type === "cmd" ? nodes[0].words : [];
    return words.flatMap((w) => expandWord(w, forkCtx(cc.ctx)).fields);
  } catch (e) {
    if (!(e instanceof ParseError)) throw e;
    return text.split(/\s+/).filter(Boolean).map(fieldOf);
  }
}

function runSudo(fields, cc) {
  const { i: end, opts } = parseOptions(fields, 1, {
    short: "ugCDhpRrtTU",
    long: ["--user", "--group", "--close-from", "--chdir", "--host", "--prompt", "--chroot", "--role", "--type", "--command-timeout", "--other-user"],
  });
  if (opts.some((o) => ["-e", "--edit", "-l", "--list", "-V", "--version", "-v", "--validate", "-K", "--remove-timestamp"].includes(o.name))) return;
  let cwds = cc.cwds;
  for (const o of opts) {
    if (o.name === "-D" || o.name === "--chdir") cwds = cwds.map((c) => dirOf(c, o.value));
    if (["-R", "--chroot", "-i", "--login"].includes(o.name)) cwds = [UNKNOWN];
  }
  const vars = new Map(cc.vars);
  let i = end;
  // sudo NAME=value … cmd: like env, the assignments go to the command's environment.
  for (; i < fields.length; i++) {
    const f = fields[i];
    const op = f.unknown || f.pattern || f.glob || f.text.includes("=") ? envOperand(f) : null;
    if (!op || op.maybe) {
      if (op?.maybe) mayBeAssignment(fields.slice(i + 1));
      break;
    }
    if (op.name) vars.set(op.name, { value: op.value, exported: true });
  }
  return analyze(fields.slice(i), { ...cc, vars, cwds, external: true });
}

/**
 * An operand of env or sudo before the command: { name, value } for an assignment NAME=value (name null
 * when NAME is not a shell variable name; value UNKNOWN when computed at run time), null for the
 * command, { maybe: true } for a run-time operand without a literal "=" before its first run-time part
 * ("$X", "A$X", "./a-b$X"), which may be either: env and sudo take any operand holding "=" as an
 * assignment, and the run-time part may hold one, whatever characters the literal text has. Both pass
 * any NAME=value to the command, also one whose name is not a shell variable name: BASH_FUNC_NAME%%=() {
 * …; } passes a shell function to a bash the command runs (also with a run-time part, and whatever the
 * function's name: "BASH_FUNC_f%%=() { …; }$E", "BASH_FUNC_a-b$E%%=…"), which is denied.
 *
 * An operand with a file-name pattern (?ASH_FUNC_f%%=*, BASH_FUNC_*) is computed at run time too: pathname
 * expansion may give it a file's name (a file called `BASH_FUNC_f%%=() { git push origin main; }`), so
 * each wildcard is read as a run-time part (its globText).
 */
function envOperand(f) {
  const runtime = f.unknown || f.pattern || f.glob;
  const text = f.pattern && f.globText !== undefined ? f.globText : f.text;
  const lit = runtime && text.includes(UNK) ? text.slice(0, text.indexOf(UNK)) : text;
  const eq = lit.indexOf("=");
  if (eq < 0) {
    if (!runtime) return null;
    if (/^BASH_FUNC_/.test(lit)) throw new Deny("a shell function passed in the environment (env BASH_FUNC_NAME%%=…) cannot be checked");
    return { maybe: true };
  }
  const name = lit.slice(0, eq);
  if (/^BASH_FUNC_/.test(name)) throw new Deny("a shell function passed in the environment (env BASH_FUNC_NAME%%=…) cannot be checked");
  return { name: /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : null, value: runtime ? UNKNOWN : f.text.slice(eq + 1) };
}

/**
 * env / sudo with a run-time operand that may be an assignment: then `rest` is the command, run with an
 * environment the guard cannot see (a BASH_FUNC_ function, GIT_DIR, GIT_SSH_COMMAND …). Only a command
 * that runs no other program or script is checked; anything else fails closed.
 */
function mayBeAssignment(rest) {
  const command = rest.find((f) => f.unknown || !/^[A-Za-z_][A-Za-z0-9_]*=/.test(f.text));
  if (!command) return;
  const name = command.unknown ? null : command.text.replace(/^.*\//, "");
  if (name !== null && !command.text.includes("/") && (NON_EXECUTING.has(name) || NO_SCRIPTS.has(name))) return;
  throw new Deny(
    "an env or sudo operand computed at run time may be an assignment (a BASH_FUNC_ shell function, GIT_DIR …) for the command after it, which then cannot be checked",
  );
}

function runXargs(fields, cc) {
  const { i, opts } = parseOptions(fields, 1, {
    short: "adEILnPs",
    optional: "eil",
    long: ["--arg-file", "--delimiter", "--max-args", "--max-procs", "--max-chars", "--process-slot-var"],
  });
  // -I R / -i[R] / --replace[=R]: R in the command is replaced by input read at run time.
  let replace = null;
  for (const o of opts) {
    if (o.name === "-I") replace = o.value && !o.value.unknown ? o.value.text : "";
    if (o.name === "-i" || o.name === "--replace") replace = o.value && !o.value.unknown ? o.value.text || "{}" : "{}";
  }
  // Arguments read from standard input are appended (or substituted) at run time.
  return analyze(fields.slice(i), { ...cc, appended: true, replace, feed: cc.piped, stdin: null, piped: null, external: true });
}

function runFind(fields, cc) {
  // find . -name $X: X may be several words, among them -exec and a command.
  for (const f of fields.slice(1)) checkSplitValue(f);
  for (let k = 1; k < fields.length; k++) {
    if (!["-exec", "-execdir", "-ok", "-okdir"].includes(fields[k].text)) continue;
    let end = k + 1;
    while (end < fields.length && fields[end].text !== ";" && fields[end].text !== "+") end++;
    analyze(fields.slice(k + 1, end), { ...cc, appended: true, replace: "{}", feed: null, stdin: null, piped: null, external: true });
    k = end;
  }
}

function runWatch(fields, cc) {
  const { i, opts } = parseOptions(fields, 1, { short: "nq", long: ["--interval", "--equexit"] });
  if (opts.some((o) => o.name === "-x" || o.name === "--exec")) return analyze(fields.slice(i), { ...cc, external: true });
  return runScript(fieldOf(joinFields(fields.slice(i))), cc);
}

/**
 * GNU parallel joins its command words with spaces and runs them through a shell, appending or
 * substituting ({}, {.}, {1} …) each input. Without a command, every input is itself a command.
 */
function runParallel(fields, cc) {
  const { i } = parseOptions(fields, 1, {
    short: "aCdEIjLnNPSs",
    long: ["--arg-file", "--colsep", "--delimiter", "--eof", "--jobs", "--max-lines", "--max-args", "--max-replace-args", "--max-procs", "--sshlogin", "--max-chars", "--timeout", "--delay", "--retries", "--joblog", "--results", "--tmpdir", "--workdir", "--wd", "--env", "--halt", "--tagstring", "--tag-string", "--load", "--memfree", "--basefile", "--return", "--sshloginfile", "--slf", "--rpl"],
  });
  const SEP = /^::::?\+?$/;
  const sep = fields.findIndex((f, k) => k >= i && !f.unknown && SEP.test(f.text));
  const command = fields.slice(i, sep < 0 ? fields.length : sep);
  const pc = { ...cc, appended: true, replace: "{", feed: cc.piped, stdin: null, piped: null };
  if (command.length > 0) return runScript(fieldOf(joinFields(command)), pc, { sameShell: false, fill: false });
  if (sep < 0) {
    // Read for a command name known only at run time ("$X" -la): with no input given to it, it reads none.
    if (cc.runtimeName && !cc.stdin && !cc.piped && !cc.feed && !cc.appended) return;
    throw new Deny("parallel without a command runs commands read from standard input, which cannot be checked");
  }
  for (const f of fields.slice(sep + 1)) {
    if (!f.unknown && SEP.test(f.text)) continue;
    if (fields[sep].text.startsWith("::::")) throw new Deny("parallel without a command runs commands read from a file, which cannot be checked");
    runScript(f, { ...cc, stdin: null, piped: null });
  }
}

/** tmux and `screen -X`: every argument may be a shell command (new-session 'cmd', send-keys 'cmd'). */
function runEachAsScript(args, cc) {
  args.forEach((f, k) => {
    if (!f.unknown && f.text.startsWith("-")) return;
    if (f.unknown && k > 0 && !args[k - 1].unknown && /^-[A-Za-z]$/.test(args[k - 1].text)) return; // an option's value
    runScript(f, { ...cc, stdin: null, piped: null });
  });
}

function runScreen(fields, cc) {
  const x = fields.findIndex((f) => !f.unknown && /^-[A-Za-z]*[XQ]$/.test(f.text));
  if (x > 0) return runEachAsScript(fields.slice(x + 1), cc);
  const { i } = parseOptions(fields, 1, { short: "ScehpstT" });
  return analyze(fields.slice(i), { ...cc, external: true });
}

// su / runuser / script / flock: `-c 'command'` (also in clusters such as -lc, -qc, -xc) runs a shell
// command; `runuser -u USER [--] cmd` and `flock FILE cmd` run their arguments.
const DASH_C = {
  su: { values: "sgGw", long: ["--shell", "--group", "--supp-group", "--whitelist-environment"] },
  runuser: { values: "sgGuw", long: ["--shell", "--group", "--supp-group", "--whitelist-environment", "--user"] },
  script: { values: "EIOBTm", long: ["--echo", "--log-in", "--log-out", "--log-io", "--log-timing", "--logging-format", "--output-limit"] },
  flock: { values: "wE", long: ["--timeout", "--wait", "--conflict-exit-code"] },
};

/**
 * su / runuser / script / flock. Every -c / --command script is checked, not only the first: su and
 * runuser take options after the user too (su -c 'echo' root -c 'git push …' runs the last one), and
 * arguments after `su USER --` go to the user's shell (-c 'cmd' there runs cmd).
 */
function runDashC(name, fields, cc) {
  const spec = DASH_C[name];
  const scripts = [];
  let user = false;
  let k = 1;
  for (; k < fields.length; k++) {
    const f = fields[k];
    if (f.unknown) {
      // An unquoted run-time operand (su -c 'echo' $U) may be several words, among them -c and a script.
      checkSplitValue(f);
      // flock "$L" cmd: the lock file; runuser -u "$U" … : an operand.
      if (name === "flock" || (name === "runuser" && user)) break;
      continue;
    }
    const t = f.text;
    if (t === "--") break;
    const long = t.split("=")[0];
    if (long === "--command" || long === "--session-command") {
      scripts.push(t.includes("=") ? fieldOf(t.slice(t.indexOf("=") + 1)) : fields[++k]);
      continue;
    }
    if (t.startsWith("--")) {
      if (long === "--user") user = true;
      if (!t.includes("=") && spec.long.includes(t)) checkSplitValue(fields[++k]);
      continue;
    }
    if (/^-[A-Za-z]/.test(t)) {
      for (let j = 1; j < t.length; j++) {
        const ch = t[j];
        if (ch === "c") {
          const attached = t.slice(j + 1);
          scripts.push(attached ? fieldOf(attached) : fields[++k]);
          break;
        }
        if (spec.values.includes(ch)) {
          if (ch === "u") user = true;
          if (j === t.length - 1) checkSplitValue(fields[++k]);
          break;
        }
      }
      continue;
    }
    if (name === "flock" || (name === "runuser" && user)) break; // the lock file / the command
  }
  // -c with no script after it: su / runuser fail; a script supplied at run time (xargs su -c) is denied.
  // The user's shell may be sh (POSIX mode).
  for (const script of scripts) runScript(script, cc, { posix: true });
  if (scripts.length > 0 && name !== "su" && name !== "runuser") return;
  const dashes = fields[k]?.text === "--";
  const rest = fields.slice(dashes ? k + 1 : k);
  if (name === "flock") {
    // flock FILE -c 'command' (or --command): the command runs through a shell; else FILE command args….
    const next = rest[1];
    if (next && !next.unknown && (next.text === "-c" || next.text === "--command")) return runScript(rest[2], cc);
    return analyze(rest.slice(1), { ...cc, external: true });
  }
  if (name === "runuser" && user) return analyze(rest, { ...cc, external: true });
  // su USER -- -c 'cmd': arguments after -- are passed to the shell.
  if ((name === "su" || name === "runuser") && dashes) return runShell([fieldOf("sh"), ...rest], cc);
}

// ---------------------------------------------------------------------------------------------
// Interpreters (node -e, python -c, perl -e, ruby -e, php -r, awk programs, osascript -e).
// ---------------------------------------------------------------------------------------------

const LANG = {
  ...Object.fromEntries(JS_RUNNERS.map((n) => [n, "js"])),
  python: "py",
  pypy: "py",
  perl: "perl",
  ruby: "ruby",
  php: "php",
  awk: "awk",
  gawk: "awk",
  mawk: "awk",
  nawk: "awk",
  osascript: "osa",
};
// Interpreter options whose value is the next argument (so the value is not taken for the program file).
const VALUE_OPTIONS = {
  js: new Set(["-r", "--require", "--import", "--loader", "--experimental-loader", "-C", "--conditions", "--input-type", "--env-file", "--tsconfig", "-P", "--project", "-O", "--compiler-options", "--compilerOptions", "--cwd", "--title"]),
  perl: new Set(["-I", "-M", "-m"]),
  ruby: new Set(["-I", "-r", "-C"]),
  php: new Set(["-c", "-d", "-z"]),
};

/** Program text given on the command line (`codes`), and the program file (field) or `true` for a module. */
function interpreterProgram(lang, fields) {
  const codes = [];
  let file = false;
  for (let k = 1; k < fields.length; k++) {
    const f = fields[k];
    const t = f.unknown ? null : f.text;
    if (lang === "awk") {
      if (t === "-f" || t === "--file") {
        file = fields[k + 1] ?? true;
        k++;
        continue;
      }
      if (t === "-F" || t === "-v" || t === "--assign" || t === "--field-separator") {
        checkSplitValue(fields[++k]);
        continue;
      }
      if (t !== null && t.startsWith("-") && t !== "-") continue;
      if (!file) codes.push(f);
      break;
    }
    if (t === null) {
      // python3 $X / node $X: X may be options and program text (-c '…'), not one file name.
      if (codes.length === 0) file = checkSplitValue(f);
      break;
    }
    if (lang === "py" && /^-[^-]/.test(t)) {
      // Python short-option clusters: -Ic 'code', -Bc 'code', -uccode; -W/-X take a value, -m a module.
      let done = false;
      for (let j = 1; j < t.length && !done; j++) {
        const ch = t[j];
        if (ch === "W" || ch === "X") {
          if (j === t.length - 1) checkSplitValue(fields[++k]);
          break;
        }
        if (ch === "m") {
          file = true;
          done = true;
        } else if (ch === "c") {
          codes.push(j < t.length - 1 ? fieldOf(t.slice(j + 1)) : fields[++k]);
          done = true;
        }
      }
      if (file === true) break;
      continue;
    }
    if (VALUE_OPTIONS[lang]?.has(t)) {
      checkSplitValue(fields[++k]);
      continue;
    }
    const codeFlag =
      lang === "js"
        ? /^(?:-e|--eval|-p|--print|-pe)$/.test(t) || (fields[0].text.endsWith("deno") && t === "eval")
        : lang === "py"
          ? t === "-c"
          : lang === "perl" || lang === "ruby"
            ? /^-[A-Za-z]*[eE]$/.test(t)
            : lang === "php"
              ? t === "-r"
              : t === "-e";
    if (codeFlag) {
      codes.push(fields[++k]);
      continue;
    }
    const attached = lang === "py" ? /^-c(.+)$/.exec(t) : lang === "js" ? /^--(?:eval|print)=(.*)$/.exec(t) : null;
    if (attached) {
      codes.push(fieldOf(attached[1]));
      continue;
    }
    if (lang === "py" && t === "-m") {
      file = true;
      break;
    }
    if (t.startsWith("-") && t !== "-") continue;
    if (codes.length === 0 && t !== "-") file = f;
    break;
  }
  return { codes, file };
}

function runInterpreter(name, fields, cc) {
  const lang = LANG[interpreterBase(name)] ?? "js";
  const { codes, file } = interpreterProgram(lang, fields);
  if (typeof file === "object" && writtenEarlier(cc, file)) throw new Deny(WRITTEN_SCRIPT);
  if (codes.some((f) => f && (f.unknown || f.proc))) throw new Deny("interpreter code computed at run time (node -e, python -c … with a variable or substitution) cannot be checked");
  let program = codes
    .filter(Boolean)
    .map((f) => f.text)
    .join("\n");
  if (codes.length === 0 && !file) {
    // The program is read from standard input.
    if (cc.stdin?.proc || (cc.piped && !cc.stdin)) throw new Deny("a program piped into an interpreter is computed at run time and cannot be checked");
    if (cc.stdin) program = cc.stdin.text;
  }
  // Program text with no word that could reach a shell or load code (PRINT_ONLY_RISK: console.log,
  // print, an awk pattern) only prints or matches its strings, so they are not scanned as commands.
  // The other arguments, and any program that could shell out, are scanned.
  const canShellOut = !!SHELL_OUT_HINT[lang]?.test(program) || !!PRINT_ONLY_RISK[lang]?.test(program);
  const others = fields.slice(1).filter((f) => !codes.includes(f));
  crude(`${joinFields(others)}\n${canShellOut ? program : ""}`, cc);
  checkShellOuts(lang, program, cc);
}

// Signs that interpreter code can run a shell command or load code dynamically.
const SHELL_OUT_HINT = {
  js: /child_process|\bexeca\b|shelljs|\bzx\b|\bBun\s*\.\s*(?:spawn|\$)|\bDeno\s*\.\s*(?:Command|run)|\$`|\brequire\s*\(|\bimport\s*\(|\beval\s*\(|\bFunction\s*\(|process\s*\.\s*binding/,
  py: /\bsubprocess\b|\bos\s*\.\s*(?:system|popen|exec\w*|spawn\w*|posix_spawn\w*)|\bpty\b|\bcommands\b|\bplumbum\b|\bsh\s*\.|\b(?:exec|eval|compile|__import__|getattr|importlib)\b/,
  perl: /\bsystem\b|\bexec\b|\bqx\b|`|\bopen\d?\s*\(?[^;]*\||\beval\b/,
  ruby: /\bsystem\b|\bexec\b|`|%x|\bIO\s*\.\s*popen|\bOpen3\b|\bspawn\b|\bPTY\b|\beval\b|\bsend\b|\binstance_eval\b/,
  php: /\bshell_exec\b|\bsystem\b|\bpassthru\b|\bexec\b|\bproc_open\b|\bpopen\b|`|\beval\b/,
  awk: /\bsystem\s*\(|\|\s*getline|\|&|\bprintf?\b[^;]*\|/,
  osa: /do\s+(?:shell\s+)?script|run\s+script/,
};
// Broader than SHELL_OUT_HINT: words without which a program can only compute and print. A program
// with none of them is "print-only" and its string literals are not scanned as shell commands.
const PRINT_ONLY_RISK = {
  js: /\b(?:require|import|process|module|globalThis|global|eval|Function|constructor|exec\w*|spawn\w*|fork|Worker|Deno|Bun|child_process|execa|shelljs|zx)\b|\$`/,
  py: /\b(?:import|from|exec|eval|compile|getattr|setattr|globals|locals|vars|open|breakpoint|os|subprocess|sys)\b|__/,
  perl: /\b(?:system|exec|qx|open\d?|eval|use|require|do|syscall|IPC)\b|`/,
  ruby: /\b(?:system|exec|spawn|eval|send|public_send|instance_eval|require|require_relative|load|Kernel|Process|IO|Open3|PTY|ObjectSpace|open)\b|`|%x/,
  php: /\b(?:shell_exec|system|passthru|exec|proc_open|popen|eval|include|include_once|require|require_once|call_user_func\w*|pcntl_exec|assert|create_function)\b|`/,
  awk: /\bsystem\b|getline|\|/,
  osa: /\bscript\b/,
};
const SHELL_OUT_CALL =
  /\b(?:execSync|execFileSync|execFile|spawnSync|spawn|exec|fork|execa|execaSync|execaCommand|execaCommandSync|system|popen|Popen|run|call|check_call|check_output|getoutput|getstatusoutput|execv|execvp|execvpe|execl|execlp|execle|execve|spawnv|spawnvp|spawnl|spawnlp|posix_spawn|posix_spawnp|qx|shell_exec|passthru|proc_open|Command|eval|Function|require|import|__import__|import_module|getattr|compile|capture2|capture2e|capture3|popen2|popen3|popen2e|pipeline|send|instance_eval|script)\b/g;
/** Those that load code, compile a pattern or send a message: their first string is no shell command. */
const NO_SHELL_CALL = /^(?:eval|Function|require|import|__import__|import_module|getattr|compile|send|instance_eval)$/;

/**
 * Fail-closed check of interpreter code that can shell out: every shell-out (or dynamic code loading)
 * call must take only literal arguments, and each literal string is checked as a shell command. A
 * call whose arguments are built at run time (variables, concatenation, decoding) is denied. Only the first string
 * of a call that runs a command, the string after a shell's `-c` and a backtick command surely are commands
 * (`commands`: their places in `stripped`); the others (a file's text, a commit message) are guessed to be.
 */
function checkShellOuts(lang, code, cc) {
  if (!code || !SHELL_OUT_HINT[lang]?.test(code)) return;
  const literals = [];
  const commands = new Set();
  let shellAt = Infinity; // where the last string that names a shell stands in `stripped`
  let stripped = "";
  for (let k = 0; k < code.length; ) {
    let prefix = "";
    if (lang === "py" && !/\w/.test(code[k - 1] ?? "")) prefix = /^[rRbBuUfF]{1,2}(?=['"])/.exec(code.slice(k))?.[0] ?? "";
    const q = code[k + prefix.length];
    const isString = q === '"' || (q === "'" && lang !== "awk") || (q === "`" && lang !== "py" && lang !== "awk");
    if (!isString) {
      stripped += code[k];
      k++;
      continue;
    }
    const open = lang === "py" && code.startsWith(q.repeat(3), k + prefix.length) ? q.repeat(3) : q;
    let j = k + prefix.length + open.length;
    let text = "";
    while (j < code.length && !code.startsWith(open, j)) {
      if (code[j] === "\\" && !/[rR]/.test(prefix)) {
        text += code[j + 1] ?? "";
        j += 2;
      } else text += code[j++];
    }
    const dynamic =
      j >= code.length ||
      /[fF]/.test(prefix) ||
      (q === "`" && lang === "js" && text.includes("${")) ||
      text.includes(UNK) ||
      (q !== "'" && !["js", "py", "awk"].includes(lang) && /[$@]|#\{/.test(text));
    if (q === "`" && lang !== "js" && dynamic) throw new Deny("a shell command in interpreter code that is computed at run time cannot be checked");
    // Outside JavaScript, a backtick after a `/` or an `s{` in its statement is taken for a pattern's (s/`a`/`b`/).
    // An s, m or qr right after `$ @ % | .`, or after a comma and at most one space, is a name and opens no pattern
    // (`$s`, `|s|`, `|k, s|`); a name in another spelling (`|k, *s|`, `:s,`) is still taken for one.
    const statement = q === "`" ? stripped.slice(Math.max(stripped.lastIndexOf(";"), stripped.lastIndexOf("\n")) + 1) : "";
    const isCommand = lang === "js" ? code[k - 1] === "$" : !/\/|(?<![\w$@%|.]|, ?)(?:s|m|qr)[{|#!,(]/.test(statement);
    // A `-c` is a shell's only after a shell's name in the same argument list: grep has one too.
    const afterShellC = /^-[a-z]*c$/.test(literals.at(-1)?.text ?? "") && /^[^;=()\]]+$/.test(stripped.slice(shellAt));
    if ((q === "`" && isCommand) || afterShellC) commands.add(stripped.length + 1);
    const program = text.replace(/^.*\//, "");
    if (SHELLS.has(program) || program === "su") shellAt = stripped.length;
    if (!dynamic) literals.push({ text, at: stripped.length + 1 });
    stripped += dynamic ? " V " : " S ";
    k = Math.min(code.length, j + open.length);
  }
  for (const m of stripped.matchAll(SHELL_OUT_CALL)) {
    let j = m.index + m[0].length;
    while (stripped[j] === " " || stripped[j] === "\t") j++;
    let args;
    if (stripped[j] === "(") {
      let depth = 0;
      let e = j;
      for (; e < stripped.length; e++) {
        if (stripped[e] === "(") depth++;
        else if (stripped[e] === ")" && --depth === 0) break;
      }
      args = stripped.slice(j + 1, e);
    } else if (["perl", "ruby", "php", "osa"].includes(lang)) args = /^[^;\n}]*/.exec(stripped.slice(j))[0];
    else continue; // a reference such as `const { execSync } = …`, not a call
    const first = /^[\s([]*(?:[a-z]+\s*=[\s([]*)?(?=S )/.exec(args);
    // python's exec runs code; JavaScript's is a pattern's after /…/ or when the code names no module that has one.
    const noShellExec =
      m[0] === "exec" && (lang === "py" || (lang === "js" && (/\/[dgimsuvy]*\.$/.test(stripped.slice(Math.max(0, m.index - 10), m.index)) || !/child_process|shelljs/.test(code))));
    if (first && !NO_SHELL_CALL.test(m[0]) && !noShellExec) commands.add(j + (stripped[j] === "(" ? 1 : 0) + first[0].length);
    const rest = args
      .replace(/\b[A-Za-z_]\w*\s*[:=](?![:=])/g, " ")
      .replace(/\b(?:S|true|false|null|undefined|None|True|False|nil)\b/g, " ")
      .replace(/\b\d+(?:\.\d+)?\b/g, " ")
      .replace(/[\s,()[\]{}]/g, "");
    if (rest) throw new Deny("a shell-out or dynamic code call in interpreter code whose arguments are computed at run time cannot be checked");
  }
  for (const { text, at } of literals) {
    const run = () => runScript(fieldOf(text), { ...cc, stdin: null, piped: null });
    if (commands.has(at)) run();
    else guessing(cc.ctx, run);
  }
}

// git subcommands and gh words that, in shell text the guard cannot parse, are denied outright.
const RISKY_GIT = new Set(["push", "send-pack", "http-push", "reset", "clean", "branch", "update-ref", "filter-branch", "filter-repo", "config", "submodule", "rebase", "bisect", "difftool", "mergetool"]);
const RISKY_GH = new Set(["merge", "delete", "api", "alias", "sync"]);

/** Runs `fn` with `ctx` marked: the words it analyses are only guessed to be a command. */
function guessing(ctx, fn) {
  const before = ctx.guessed;
  ctx.guessed = true;
  try {
    return fn();
  } finally {
    ctx.guessed = before;
  }
}

/**
 * Fail-closed scan of text the guard cannot parse as shell (unbalanced quotes, `case` clauses,
 * interpreter code such as `node -e`): every git/gh word starts a candidate command. In shell text
 * that does not parse (`strict`), a git command that can be prohibited (push, reset, branch …) or a
 * gh merge/delete/api/alias is denied whatever its visible arguments, because the quoting that
 * decides them is not understood.
 *
 * The words may belong to another string, call or sentence: the rules for destructive local operations
 * (checkLocalDestruction) do not judge them (guessing()).
 */
function crude(text, cc, { strict = false } = {}) {
  if (text.includes(NOT_FOUND_HOOK)) throw new Deny(`${NOT_FOUND_HOOK_REASON} (found in a construct the guard cannot parse reliably)`);
  // Quotes, brackets and object keys (`{ args: [...] }`) are dropped so argv arrays read as commands.
  const cleaned = text
    .replaceAll(UNK, " ")
    .replace(/[`'"(){}[\]<>,$\\]/g, " ")
    .replace(/\b[A-Za-z_]\w*:(?=\s)/g, " ");
  for (const seg of cleaned.split(/[;&|\n]+/)) {
    const words = seg.split(/\s+/).filter(Boolean).map(fieldOf);
    words.forEach((w, k) => {
      const dashed = /^(?:.*\/)?git-([A-Za-z][A-Za-z0-9-]*)$/.exec(w.text);
      if (!dashed && !/^(?:.*\/)?(?:git|gh|hub)$/.test(w.text)) return;
      if (strict) {
        if (dashed && RISKY_GIT.has(dashed[1])) throw new Deny(`a command that can be prohibited (git-${dashed[1]}) appears in shell text the guard cannot parse`);
        const risky = words.slice(k + 1).find((x) => (/gh$/.test(w.text) ? RISKY_GH : RISKY_GIT).has(x.text));
        if (risky) throw new Deny(`a command that can be prohibited (${w.text.replace(/^.*\//, "")} … ${risky.text}) appears in shell text the guard cannot parse`);
      }
      try {
        guessing(cc.ctx, () => analyze(words.slice(k), { ...cc, op: null, stdin: null, piped: null }));
      } catch (e) {
        if (e instanceof Deny && !e.reason.includes("cannot parse")) throw new Deny(`${e.reason} (found in a construct the guard cannot parse reliably)`);
        throw e;
      }
    });
  }
}

// ---------------------------------------------------------------------------------------------
// git and gh.
// ---------------------------------------------------------------------------------------------

/** True when `flag` (possibly an unambiguous abbreviation, as git accepts) names one of `names`. */
const longIs = (flag, ...names) => {
  const name = flag.split("=")[0];
  return name.length >= 3 && names.some((n) => n.startsWith(name));
};

/** Letters of a short-option cluster, stopping at an option that takes the rest as its value. */
function shortLetters(flag, valueLetters = "") {
  if (!/^-[A-Za-z]/.test(flag)) return [];
  const out = [];
  for (const ch of flag.slice(1)) {
    out.push(ch);
    if (valueLetters.includes(ch)) break;
  }
  return out;
}

const PUSH_CONFIG = /^(push\.default|remote\..+\.(push|mirror))$/i;
// Configuration keys whose value git runs as a shell command.
const COMMAND_CONFIG =
  /^(core\.(pager|editor|sshcommand|askpass|fsmonitor|alternaterefscommand)|sequence\.editor|diff\.external|pager\..+|diff\..+\.(textconv|command)|merge\..+\.driver|filter\..+\.(clean|smudge|process)|gpg(\..+)?\.program|uploadpack\.packobjectshook|interactive\.difffilter|(difftool|mergetool)\..+\.cmd)$/i;
// Environment variables whose value git runs as a shell command.
const COMMAND_ENV = ["GIT_EDITOR", "GIT_SEQUENCE_EDITOR", "GIT_PAGER", "GIT_SSH_COMMAND", "GIT_EXTERNAL_DIFF", "GIT_ASKPASS", "EDITOR", "VISUAL", "PAGER"];
// Built-in subcommands: an alias can never replace them, so alias configuration does not affect them.
const GIT_BUILTINS = new Set(
  (
    "add am annotate apply archive bisect blame branch bundle cat-file check-attr check-ignore check-mailmap check-ref-format checkout " +
    "checkout-index cherry cherry-pick clean clone column commit commit-graph commit-tree config count-objects credential describe diff " +
    "diff-files diff-index diff-tree difftool fetch fetch-pack fmt-merge-msg for-each-ref format-patch fsck gc grep hash-object help " +
    "http-push index-pack init interpret-trailers log ls-files ls-remote ls-tree merge merge-base merge-file merge-tree mergetool mktag " +
    "mktree mv name-rev notes pack-objects pack-refs prune pull push range-diff read-tree rebase reflog remote repack replace rerere " +
    "reset restore rev-list rev-parse revert rm send-pack shortlog show show-branch show-ref sparse-checkout stash status submodule " +
    "switch symbolic-ref tag update-index update-ref var verify-commit verify-tag version worktree write-tree"
  ).split(" "),
);
// Subcommands whose behaviour arguments supplied at run time (xargs, find -exec) can make prohibited.
const APPENDED_RISK = new Set(["reset", "clean", "update-ref", "config", "rebase", "submodule", "bisect", "difftool", "mergetool", "send-pack", "http-push", "filter-branch", "filter-repo"]);

function analyzeGit(fields, cc, { speculative = false, aliases = [] } = {}) {
  const target = { dirs: [], gitDir: null, workTree: null, bare: false };
  const configs = [];
  let i = 1;
  for (; i < fields.length; i++) {
    const f = fields[i];
    // A wildcard (git pus[h], git --git-di? …) expands to the names of files that may exist: run time.
    if (f.unknown || f.pattern) {
      if (speculative) return;
      throw new Deny("a git subcommand or global option computed at run time (or holding a file-name pattern) cannot be checked");
    }
    const t = f.text;
    if (!t.startsWith("-")) break;
    // The value of -C, -c, --git-dir … is one word: an unquoted $X there may be several (git -C $X status
    // with X='. push --force origin main' runs git push).
    if (["-C", "-c", "--git-dir", "--work-tree", "--config-env", "--namespace", "--super-prefix", "--list-cmds"].includes(t)) checkSplitValue(fields[i + 1]);
    if (t === "-C") target.dirs.push(fields[++i] ?? fieldOf(UNK));
    else if (t === "-c") configs.push(configEntry(fields[++i] ?? fieldOf(UNK)));
    else if (t === "--git-dir") target.gitDir = fields[++i] ?? fieldOf(UNK);
    else if (t.startsWith("--git-dir=")) target.gitDir = fieldOf(t.slice("--git-dir=".length));
    else if (t === "--work-tree") target.workTree = fields[++i] ?? fieldOf(UNK);
    else if (t.startsWith("--work-tree=")) target.workTree = fieldOf(t.slice("--work-tree=".length));
    else if (t === "--bare") target.bare = true;
    else if (t === "--config-env" || t.startsWith("--config-env=")) {
      // --config-env=KEY=ENVVAR: the value is read from the environment at run time.
      const v = t === "--config-env" ? (fields[++i] ?? fieldOf(UNK)) : fieldOf(t.slice("--config-env=".length));
      const eq = v.text.lastIndexOf("=");
      const envName = eq < 0 ? "" : v.text.slice(eq + 1);
      const env = cc.vars.get(envName);
      const value = env && !env.unset && env.value !== UNKNOWN ? fieldOf(env.value) : fieldOf(UNK);
      configs.push(configEntry(fieldOf(`${eq < 0 ? v.text : v.text.slice(0, eq)}=${value.text}`)));
    } else if (["--namespace", "--super-prefix", "--list-cmds"].includes(t)) i++;
    else if (/^(--version|--help|-h|-v|--html-path|--man-path|--info-path|--exec-path)$/.test(t)) return;
  }
  const sub = fields[i];
  if (!sub) {
    if (cc.appended && !speculative) throw new Deny("a git command whose subcommand xargs or find supplies at run time cannot be checked");
    return;
  }
  if (sub.unknown || sub.pattern || (cc.replace != null && sub.text.includes(cc.replace))) {
    if (speculative) return;
    throw new Deny("a git subcommand computed at run time (or holding a file-name pattern) cannot be checked");
  }
  const args = fields.slice(i + 1);
  const name = sub.text;

  const entries = [...configs, ...envConfigEntries(cc)];
  checkConfigEntries(entries, name, fields.slice(0, i), cc, aliases, args);
  // GIT_EDITOR, GIT_PAGER, … run as shell commands (without themselves in their environment).
  const plainVars = new Map([...cc.vars].filter(([k]) => !COMMAND_ENV.includes(k)));
  for (const envName of COMMAND_ENV) {
    const v = cc.vars.get(envName);
    if (v && !v.unset) runScript(v.value === UNKNOWN ? fieldOf(UNK) : fieldOf(v.value), { ...cc, vars: plainVars });
  }
  if (cc.appended && APPENDED_RISK.has(name)) throw new Deny(`git ${name} with arguments that xargs or find supplies at run time cannot be checked`);
  if (args.some((a) => /^ext::/i.test(a.text))) throw new Deny("an ext:: remote runs an arbitrary command and cannot be checked");
  if (["reset", "clean", "branch", "update-ref"].includes(name) && dashArgs(args).some(optionLike))
    throw new Deny(`git ${name} with an argument computed at run time or a file-name pattern, which could be an option such as --hard, -f or -D, cannot be checked`);

  const known = args.filter((a) => !a.unknown).map((a) => a.text);
  const flags = known.filter((a) => a.startsWith("-"));
  const longs = flags.filter((f) => f.startsWith("--"));
  const shorts = flags.filter((f) => !f.startsWith("--")).flatMap((f) => shortLetters(f));
  const hasLong = (...names) => longs.some((f) => longIs(f, ...names));
  // Not for guessed words, nor for a run-time command name ("$X" restore .), which need not be git.
  const parsed = !cc.ctx.guessed && !speculative;
  if (parsed) checkLocalDestruction(name, args, entries);

  switch (name) {
    case "push":
      return checkPush(args, target, cc);
    case "send-pack":
    case "http-push":
      return checkPush(args, target, cc, { plumbing: true });
    case "reset":
      if (hasLong("--hard")) throw new Deny("git reset --hard discards work and needs explicit authorization");
      return;
    case "clean": {
      if (shorts.includes("f") || hasLong("--force")) throw new Deny("git clean -f deletes untracked files and needs explicit authorization");
      if (shorts.includes("n") || shorts.includes("i") || hasLong("--dry-run", "--interactive")) return;
      // clean.requireForce=false (on the command line or in its environment) makes `git clean` delete without -f.
      const requireForce = entries.filter((e) => e.key === UNKNOWN || e.key === "clean.requireforce");
      if (requireForce.some((e) => e.key === UNKNOWN || e.value.unknown || !/^(true|yes|on|1)?$/i.test(e.value.text)))
        throw new Deny("git clean with clean.requireForce disabled (or with configuration computed at run time) deletes untracked files and needs explicit authorization");
      return;
    }
    case "branch":
      if (shorts.includes("D") || (hasLong("--delete") && (hasLong("--force") || shorts.includes("f"))) || (shorts.includes("d") && (shorts.includes("f") || hasLong("--force"))))
        throw new Deny("force-deleting a branch needs explicit authorization");
      // Names piped in by xargs are fine; options (-D, --force) piped in are not.
      if (cc.appended && (!cc.feed || /(?:^|[\s'"])-(?:[A-Za-z]*[DfM]|-force|-delete|-move)/.test(cc.feed)))
        throw new Deny("git branch with options that xargs or find supplies at run time cannot be checked");
      return branchEffects(args, target, cc);
    case "checkout":
    case "switch": {
      // Arguments supplied at run time (xargs, find -exec) may name any branch.
      if (cc.appended) return recordHead(target, cc, [UNKNOWN], false);
      const effect = checkoutEffect(name, args, target, cc);
      if (effect) recordHead(target, cc, effect.values, effect.exact);
      return;
    }
    case "symbolic-ref": {
      if (cc.appended) return recordHead(target, cc, [UNKNOWN], false);
      const pos = [];
      for (let k = 0; k < args.length; k++) {
        const a = args[k];
        if (!a.unknown && (a.text === "-m" || a.text === "--message")) k++;
        else if (a.unknown || !a.text.startsWith("-")) pos.push(a);
      }
      // A run-time expansion may be several words (HEAD refs/heads/main).
      if (pos.some(mayBeWords)) recordHead(target, cc, [UNKNOWN], false);
      else if (pos.length >= 2 && (pos[0].unknown || pos[0].text === "HEAD")) recordHead(target, cc, [branchValue(pos[1])], true);
      return;
    }
    case "worktree":
      return worktreeEffects(args, cc);
    case "filter-branch":
    case "filter-repo":
      throw new Deny("rewriting history needs explicit authorization");
    case "update-ref":
      if (shorts.includes("d") || hasLong("--stdin") || known.some((a) => /^(refs\/heads\/)?main$/.test(a))) throw new Deny("changing refs directly needs explicit authorization");
      return;
    case "config":
      return checkConfigWrite(args, fields.slice(0, i), cc, parsed);
    case "submodule":
      return checkSubmodule(args, cc);
    case "rebase": {
      scanExecOption(args, cc, { long: "--exec", letter: "x", values: "sXC", what: "git rebase --exec" });
      // git rebase <upstream> <branch> first switches to <branch>.
      const pos = positionals(args, { long: ["--onto", "--strategy", "--strategy-option", "--exec"], letters: "sXxC" });
      if (pos.some(mayBeWords)) recordHead(target, cc, [UNKNOWN], false);
      else if (pos.length >= 2) recordHead(target, cc, [branchValue(pos[1])], true);
      return;
    }
    case "difftool":
    case "mergetool":
      return scanExecOption(args, cc, { long: "--extcmd", letter: "x", values: "t", what: `git ${name} --extcmd` });
    case "bisect":
      if (args[0]?.unknown) throw new Deny("a git bisect subcommand computed at run time cannot be checked");
      if (args[0]?.text === "run") return runCommandArgs(args.slice(1), cc, "git bisect run");
      // bisect start detaches HEAD; bisect reset goes back to the branch bisect started from.
      if (args[0]?.text === "start") recordHead(target, cc, [null], false);
      if (args[0]?.text === "reset") recordHead(target, cc, [args[1] ? null : UNKNOWN], false);
      return;
    default:
      return;
  }
}

/**
 * True for a path that names the whole current directory, a parent of it or the whole work tree: `.` and `..` (also
 * `./*` and `../*`, not `.*`), `:`, `:/` and `:(top)` (also followed by `*`), and `*` alone, quoted or not (`starOnly`:
 * the shell expands it to every file).
 */
const wholeTree = (a) => /^(?:\.\.?(?:\/+\.\.?)*(?:\/+\**)?|\*+|:(?:\/+|\(top\))?\**)$/.test(a.starOnly ? a.globText.replaceAll(UNK, "*") : a.text);

/** A `git gc` prune date that is now: `now`, `all` or a zero age (`0`, `0.seconds.ago`), not `0.5.weeks.ago` or `01/01/2020`. */
const PRUNE_NOW = /^(?:now|all|0+(?:[. ]?[a-z].*)?)$/i;
const mayBeNow = (value) => value.unknown || PRUNE_NOW.test(value.text);
/** `gc.reflogExpire` and `gc.reflogExpireUnreachable`, also for one ref pattern (`gc.<pattern>.reflogExpire`). */
const REFLOG_EXPIRE_KEY = /^gc\.(?:.*\.)?reflogexpire(?:unreachable)?$/i;

/** The long options of these commands that take the next word as their value (also those newer than git 2.43). */
const LOCAL_VALUE_OPTIONS = {
  branch: ["--format", "--sort", "--contains", "--no-contains", "--with", "--without", "--merged", "--no-merged", "--points-at", "--set-upstream-to"],
  checkout: ["--conflict", "--orphan", "--pathspec-from-file", "--unified", "--inter-hunk-context"],
  switch: ["--create", "--force-create", "--conflict", "--orphan"],
  restore: ["--source", "--conflict", "--pathspec-from-file", "--unified", "--inter-hunk-context"],
  reflog: ["--expire", "--expire-unreachable"],
  gc: ["--max-cruft-size", "--expire-to"],
};

/**
 * Denies the local operations that, like `git reset --hard`, discard uncommitted changes, stashes, a branch or the
 * recovery history. Called only for a git command the guard parsed, never for guessed words (guessing()).
 */
function checkLocalDestruction(name, args, entries) {
  const options = dashArgs(args);
  // `--help` (or -h) makes git print help only, unless it is the value of the long option before it (--format --help).
  // `--force` is an option itself, no abbreviation of --force-create.
  const takesValue = (a) => !!a && a.text !== "--force" && !a.text.includes("=") && longIs(a.text, ...(LOCAL_VALUE_OPTIONS[name] ?? []));
  if (options.some((a, k) => /^(?:--help|-h)$/.test(a.text) && !takesValue(options[k - 1]))) return;
  // `git branch --sort -refname`: a key (a word, not a cluster such as -f) after a separate --sort is its value.
  const isSortKey = (a, before) =>
    name === "branch" && /^-[a-z:*]{4,}(?:=\S*)?$/i.test(a.text) && !!before && !before.unknown && !before.text.includes("=") && longIs(before.text, "--sort");
  // One of the short `letters` or long `names`; `valued` letters take the rest of a cluster as their value.
  const has = (letters, valued, ...names) =>
    options.some(
      (a, k) => !a.unknown && !isSortKey(a, options[k - 1]) && (longIs(a.text, ...names) || shortLetters(a.text, valued).some((ch) => letters.includes(ch))),
    );

  switch (name) {
    case "branch":
      // With -d the older rule (force-deleting a branch) decides.
      if (has("fMC", "u", "--force") && !has("dD", "u", "--delete")) throw new Deny("git branch -f / -M / -C (--force) overwrites a branch and needs explicit authorization");
      return;
    case "checkout":
      if (has("f", "bB", "--force")) throw new Deny("git checkout --force discards uncommitted changes and needs explicit authorization");
      if (args.some(wholeTree) && !has("p", "bB", "--patch"))
        throw new Deny("git checkout of the whole directory (.) discards uncommitted changes and needs explicit authorization");
      return;
    case "switch":
      if (has("f", "cC", "--force", "--discard-changes")) throw new Deny("git switch --force discards uncommitted changes and needs explicit authorization");
      return;
    case "restore":
      // --staged alone only unstages: the files keep their changes.
      if (args.some(wholeTree) && !has("p", "sU", "--patch") && (!has("S", "sU", "--staged") || has("W", "sU", "--worktree")))
        throw new Deny("git restore of the whole directory (.) discards uncommitted changes and needs explicit authorization");
      return;
    case "stash":
      if (["drop", "clear"].includes(args[0]?.text)) throw new Deny(`git stash ${args[0].text} deletes stashed changes and needs explicit authorization`);
      return;
    case "reflog":
      if (args[0]?.text === "expire" && !has("n", "", "--dry-run")) throw new Deny("git reflog expire deletes recovery history and needs explicit authorization");
      return;
    case "gc": {
      // gc expires the reflogs too, whatever --prune says.
      if (entries.some((e) => e.key !== UNKNOWN && REFLOG_EXPIRE_KEY.test(e.key) && mayBeNow(e.value)))
        throw new Deny("git gc with gc.reflogExpire=now deletes recovery history and needs explicit authorization");
      // gc.pruneExpire (on the command line or in its environment) gives the date unless --prune=<date> or --no-prune does.
      const dates = options.filter((a) => !a.unknown && longIs(a.text, "--prune") && a.text.includes("=")).map((a) => a.text.slice(a.text.indexOf("=") + 1));
      const configured = dates.length > 0 || has("", "", "--no-prune") ? [] : entries.filter((e) => e.key === "gc.pruneexpire");
      if (dates.some((d) => PRUNE_NOW.test(d)) || configured.some((e) => mayBeNow(e.value)))
        throw new Deny("git gc --prune=now (or gc.pruneExpire=now) deletes unreachable objects at once and needs explicit authorization");
    }
  }
}

/** Arguments before a literal `--` (after it nothing is an option). */
function dashArgs(args) {
  const k = args.findIndex((a) => !a.unknown && a.text === "--");
  return k < 0 ? args : args.slice(0, k);
}

/** Non-option arguments, skipping the values of the given long options and short-option letters. */
function positionals(args, { long = [], letters = "" } = {}) {
  const out = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    const t = a.text;
    if (!a.unknown && t === "--") return [...out, ...args.slice(k + 1)];
    if (a.unknown || !t.startsWith("-") || t === "-") {
      out.push(a);
      continue;
    }
    if (t.startsWith("--")) {
      if (!t.includes("=") && long.some((n) => longIs(t, n))) checkSplitValue(args[++k]);
      continue;
    }
    const letter = [...t.slice(1)].findIndex((ch) => letters.includes(ch));
    if (letter >= 0 && letter === t.length - 2) checkSplitValue(args[++k]);
  }
  return out;
}

/** The branch a ref argument names: refs/heads/x and heads/x are x; a run-time value is UNKNOWN. */
function branchValue(field) {
  if (!field || field.unknown) return UNKNOWN;
  return field.text.replace(/^refs\/heads\//, "").replace(/^heads\//, "");
}

/** True when an upstream / start point (origin/main, refs/remotes/o/main, a run-time value) may be main. */
function mayTrackMain(field, local = false) {
  if (!field) return false;
  if (field.unknown) return true;
  const t = field.text.replace(/^refs\/remotes\//, "");
  return /^[^/]+\/main$/.test(t) || (local && /^(refs\/heads\/)?main$/.test(field.text));
}

/**
 * The branch `git checkout` / `git switch` leaves checked out: { values, exact } (values may hold null
 * for a detached HEAD and UNKNOWN for a branch only known at run time), or null when HEAD does not move
 * (checkout of paths: `git checkout -- file`, `git checkout HEAD file`, `-p`). `exact` is false when the
 * single argument of `git checkout x` may be a path, so the earlier branch stays possible.
 */
function checkoutEffect(name, args, target, cc) {
  const isSwitch = name === "switch";
  const valueLetters = isSwitch ? "cC" : "bB";
  let created = null;
  let detach = false;
  let track = false;
  let pathMode = false;
  const pos = [];
  let paths = null;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (paths) {
      paths.push(a);
      continue;
    }
    const t = a.text;
    if (!a.unknown && t === "--") {
      paths = [];
      continue;
    }
    if (a.unknown || !t.startsWith("-") || t === "-") {
      pos.push(a);
      continue;
    }
    if (t.startsWith("--")) {
      const eq = t.indexOf("=");
      const opt = eq < 0 ? t : t.slice(0, eq);
      if (longIs(opt, "--orphan") || (isSwitch && longIs(opt, "--create", "--force-create"))) created = eq < 0 ? (args[++k] ?? fieldOf(UNK)) : fieldOf(t.slice(eq + 1));
      else if (longIs(opt, "--detach")) detach = true;
      else if (longIs(opt, "--track")) track = true;
      else if (longIs(opt, "--patch", "--ours", "--theirs", "--pathspec-from-file")) pathMode = true;
      continue;
    }
    for (let j = 1; j < t.length; j++) {
      const ch = t[j];
      if (valueLetters.includes(ch)) {
        created = j < t.length - 1 ? fieldOf(t.slice(j + 1)) : (args[++k] ?? fieldOf(UNK));
        break;
      }
      if (ch === "d" && isSwitch) detach = true;
      else if (ch === "t") track = true;
      else if (ch === "p" && !isSwitch) pathMode = true;
    }
  }
  // A run-time expansion before `--` may be no word, several, or options (-b main): any branch may result.
  // After `--`, paths that may all be no words leave `git checkout <branch> --`.
  const before = paths ? args.slice(0, args.length - paths.length - 1) : args;
  if (before.some(mayBeWords) || (paths && paths.length > 0 && paths.every(mayBeNone) && !pathMode)) return { values: [UNKNOWN], exact: false };
  if (pathMode || (paths && paths.length > 0 && !created)) return null;
  if (!isSwitch && !paths && !created && pos.length >= 2) return null; // git checkout <tree-ish> <paths>
  if (created) {
    // checkout -b x origin/main (or --track) sets main as x's upstream: see `upstreamMain`.
    if (mayTrackMain(pos[0], track)) cc.ctx.heads.upstreamMain = true;
    return { values: [branchValue(created)], exact: true };
  }
  if (detach) return { values: [null], exact: true };
  const ref = pos[0];
  if (!ref) return null;
  if (ref.unknown || ref.text === "-" || /^@\{-\d+\}$/.test(ref.text)) return { values: [UNKNOWN], exact: false };
  if (ref.text === "HEAD" || ref.text === "@") return null;
  // checkout -t origin/x creates and switches to x.
  const branch = track ? ref.text.replace(/^(?:refs\/remotes\/)?[^/]+\//, "") : branchValue(ref);
  if (track && mayTrackMain(ref)) cc.ctx.heads.upstreamMain = true;
  // `git checkout x` without `--` checks out the path x when x is not a ref.
  const mayBePath =
    !isSwitch && !paths && !track && cc.cwds.some((c) => c === UNKNOWN || target.dirs.some((d) => d.unknown) || existsSync(resolvePath(c, ...target.dirs.map((d) => d.text), ref.text)));
  return { values: [branch], exact: !mayBePath };
}

/**
 * git worktree add <path> [<commit-ish>]: a new work tree (possibly in a directory that already exists
 * when the hook runs, and that it therefore resolves to another repository) with a branch checked out:
 * -b/-B <new>, the commit-ish, or a new branch named after the directory. A later branch-dependent push
 * in the same command line may run there, so that branch counts for every repository, like a switch in
 * a repository the guard cannot identify. -b x origin/main records an upstream that may be main.
 */
function worktreeEffects(args, cc) {
  const h = cc.ctx.heads;
  const sub = args[0];
  if (sub && !sub.unknown && sub.text !== "add") return;
  if (!sub || sub.unknown || cc.appended) {
    if (sub) h.any.add(UNKNOWN);
    return;
  }
  // A run-time expansion may be several words or options (-B main).
  if (args.some(mayBeWords)) h.any.add(UNKNOWN);
  let created = null;
  let detach = false;
  let track = false;
  const pos = [];
  for (let k = 1; k < args.length; k++) {
    const a = args[k];
    const t = a.text;
    if (!a.unknown && t === "--") {
      pos.push(...args.slice(k + 1));
      break;
    }
    if (a.unknown || !t.startsWith("-") || t === "-") {
      pos.push(a);
      continue;
    }
    if (t.startsWith("--")) {
      const eq = t.indexOf("=");
      const opt = eq < 0 ? t : t.slice(0, eq);
      if (longIs(opt, "--reason") && eq < 0) k++;
      else if (longIs(opt, "--detach")) detach = true;
      else if (longIs(opt, "--track")) track = true;
      continue;
    }
    for (let j = 1; j < t.length; j++) {
      const ch = t[j];
      if (ch === "b" || ch === "B") {
        created = j < t.length - 1 ? fieldOf(t.slice(j + 1)) : (args[++k] ?? fieldOf(UNK));
        break;
      }
      if (ch === "d") detach = true;
    }
  }
  const [path, commit] = pos;
  let values;
  if (created) {
    if (mayTrackMain(commit, track)) h.upstreamMain = true;
    values = [branchValue(created)];
  } else if (detach) values = [null];
  else if (commit) {
    if (track && mayTrackMain(commit)) h.upstreamMain = true;
    values = [branchValue(commit)];
  } else if (path) values = [path.unknown ? UNKNOWN : path.text.replace(/\/+$/, "").replace(/^.*\//, "")];
  else return;
  for (const v of values) h.any.add(v);
}

/** git branch -m/-M renames (possibly the current branch); -u/--set-upstream-to and --track set an upstream. */
function branchEffects(args, target, cc) {
  let move = false;
  let upstream = null;
  let track = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a.unknown) continue;
    const t = a.text;
    if (t === "--") break;
    if (t.startsWith("--")) {
      const eq = t.indexOf("=");
      const opt = eq < 0 ? t : t.slice(0, eq);
      if (longIs(opt, "--move")) move = true;
      else if (longIs(opt, "--set-upstream-to")) upstream = eq < 0 ? (args[++k] ?? fieldOf(UNK)) : fieldOf(t.slice(eq + 1));
      else if (longIs(opt, "--track")) track = true;
      continue;
    }
    if (!/^-[A-Za-z]/.test(t)) continue;
    for (let j = 1; j < t.length; j++) {
      const ch = t[j];
      if (ch === "m" || ch === "M") move = true;
      else if (ch === "t") track = true;
      else if (ch === "u") {
        upstream = j < t.length - 1 ? fieldOf(t.slice(j + 1)) : (args[++k] ?? fieldOf(UNK));
        break;
      }
    }
  }
  const pos = positionals(args, { long: ["--set-upstream-to", "--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--sort", "--format"], letters: "u" });
  if (cc.appended && (move || upstream || track)) {
    // Names that xargs or find supply at run time may rename the current branch to main.
    cc.ctx.heads.upstreamMain = true;
    return recordHead(target, cc, [UNKNOWN], false);
  }
  if (upstream && mayTrackMain(upstream, true)) cc.ctx.heads.upstreamMain = true;
  // git branch x origin/main: a branch started from a remote-tracking main tracks it.
  if (!move && !upstream && pos.length >= 2 && mayTrackMain(pos[1], track)) cc.ctx.heads.upstreamMain = true;
  if (move && pos.length === 1) recordHead(target, cc, [branchValue(pos[0])], true);
  else if (move && pos.length >= 2) recordHead(target, cc, [branchValue(pos[1])], false);
}

/**
 * Records that the repositories this git command targets may now have `values` checked out. With
 * `exact`, inside an `&&` chain and with one known target, the new branch replaces the earlier one
 * (what follows `&&` runs only if the switch succeeded); otherwise both stay possible.
 */
function recordHead(target, cc, values, exact) {
  const h = cc.ctx.heads;
  const specs = targetSpecs(target, cc);
  const replace = exact && specs.length === 1 && cc.op === "&&" && !cc.multi;
  for (const spec of specs) {
    const r = resolveSpec(spec, cc);
    if (r.repo === UNKNOWN) {
      for (const v of values) h.any.add(v);
      continue;
    }
    if (!h.orig.has(r.repo)) h.orig.set(r.repo, r.branches);
    const set = replace ? new Set() : (h.map.get(r.repo) ?? new Set(r.branches));
    for (const v of values) set.add(v);
    h.map.set(r.repo, set);
  }
}

/** A `key=value` configuration entry; a key computed at run time is UNKNOWN. */
function configEntry(field) {
  const eq = field.text.indexOf("=");
  const key = eq < 0 ? field.text : field.text.slice(0, eq);
  return { key: key.includes(UNK) ? UNKNOWN : key.toLowerCase(), value: fieldOf(eq < 0 ? "" : field.text.slice(eq + 1)) };
}

/**
 * Configuration git reads from the environment of this command line: GIT_CONFIG_PARAMETERS,
 * GIT_CONFIG_COUNT with GIT_CONFIG_KEY_n / GIT_CONFIG_VALUE_n, and GIT_CONFIG_GLOBAL / _SYSTEM files.
 */
function envConfigEntries(cc) {
  const get = (name) => {
    const v = cc.vars.get(name);
    return !v || v.unset ? undefined : v.value;
  };
  const unknownEntry = { key: UNKNOWN, value: fieldOf(UNK) };
  const entries = [];
  const params = get("GIT_CONFIG_PARAMETERS");
  if (params !== undefined) {
    if (params === UNKNOWN) entries.push(unknownEntry);
    else for (const w of splitWords(params, cc)) entries.push(w.unknown ? unknownEntry : configEntry(w));
  }
  const count = get("GIT_CONFIG_COUNT");
  if (count !== undefined) {
    const n = count === UNKNOWN ? NaN : Number(count);
    if (!Number.isInteger(n) || n < 0 || n > 1000) entries.push(unknownEntry);
    else {
      for (let k = 0; k < n; k++) {
        const key = get(`GIT_CONFIG_KEY_${k}`);
        const value = get(`GIT_CONFIG_VALUE_${k}`);
        entries.push({
          key: key === undefined || key === UNKNOWN ? UNKNOWN : key.toLowerCase(),
          value: value === undefined || value === UNKNOWN ? fieldOf(UNK) : fieldOf(value),
        });
      }
    }
  }
  for (const name of ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG"]) {
    const file = get(name);
    if (file !== undefined) entries.push(...configFileEntries(file, cc));
  }
  return entries;
}

/** Entries of a configuration file named on the command line; unreadable or computed = unknown. */
function configFileEntries(file, cc) {
  const unknown = [{ key: UNKNOWN, value: fieldOf(UNK) }];
  if (file === UNKNOWN || file.includes(UNK)) return unknown;
  if (file === "" || file === "/dev/null") return [];
  const cwd = cc.cwds[0];
  if (cwd === UNKNOWN && !file.startsWith("/")) return unknown;
  const path = resolvePath(cwd === UNKNOWN ? "/" : cwd, file);
  if (!existsSync(path)) return unknown;
  const r = gitSync(["config", "--file", path, "--includes", "--null", "--list"], {});
  if (r.error || r.status !== 0) return unknown;
  return r.stdout
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const nl = entry.indexOf("\n");
      return { key: (nl < 0 ? entry : entry.slice(0, nl)).toLowerCase(), value: fieldOf(nl < 0 ? "" : entry.slice(nl + 1)) };
    });
}

/**
 * Checks configuration in effect for one git command (-c, --config-env, GIT_CONFIG_*): aliases are
 * expanded and checked, shell-command keys are checked as scripts, push configuration is denied for
 * a push, and configuration that cannot be known fails closed when it can change what runs.
 */
function checkConfigEntries(entries, sub, gitPrefix, cc, aliases, args = []) {
  const risky = sub === "push" || sub === "send-pack" || !GIT_BUILTINS.has(sub);
  const alias = sub.toLowerCase();
  // git expands alias chains (alias.a=b, alias.b='push --force') and stops on a loop.
  if (aliases.includes(alias)) return;
  if (aliases.length >= MAX_ALIAS_DEPTH) throw new Deny("a chain of git aliases too long to be checked");
  for (const e of entries) {
    if (e.key === UNKNOWN) {
      if (risky) throw new Deny("git configuration computed at run time (-c, GIT_CONFIG_PARAMETERS, GIT_CONFIG_COUNT, a config file) can define aliases or push settings and cannot be checked");
      continue;
    }
    const key = e.key;
    if (key.startsWith("alias.")) {
      // Only the alias this command invokes is expanded (an alias never replaces a built-in).
      if (key === `alias.${alias}` && !GIT_BUILTINS.has(sub)) checkAlias(e.value, gitPrefix, cc, [...aliases, alias], args);
      continue;
    }
    if (sub === "push" && PUSH_CONFIG.test(key)) throw new Deny("overriding push configuration on the command line can push to main and needs explicit authorization");
    if ((key === "include.path" || /^includeif\..+\.path$/.test(key)) && risky)
      throw new Deny("an included configuration file can define aliases or push settings and cannot be checked");
    if (COMMAND_CONFIG.test(key)) runScript(e.value, cc);
    if (/^ext::/i.test(e.value.text) || (/^protocol\.(ext\.)?allow$/.test(key) && !/^(never|user)$/i.test(e.value.text)))
      throw new Deny("enabling the ext:: transport runs an arbitrary command and cannot be checked");
    if (/^credential\.(.+\.)?helper$/.test(key) && (e.value.unknown || e.value.text.startsWith("!"))) runScript(fieldOf(e.value.text.replace(/^!/, "")), cc);
    if (key === "help.autocorrect" && !/^(0|false|no|off|never|show|prompt)?$/i.test(e.value.text))
      throw new Deny("enabling help.autocorrect on the command line can run a different subcommand and cannot be checked");
  }
}

/** A git alias value: `!cmd` is a shell command, anything else is a git subcommand with arguments. */
function checkAlias(value, gitPrefix, cc, aliases = [], args = []) {
  if (value.unknown) throw new Deny("a git alias whose value is computed at run time cannot be checked");
  if (value.text.startsWith("!")) {
    // git runs `sh -c '<cmd> "$@"' <cmd> <arguments of the alias>`.
    const cmd = value.text.slice(1);
    if (args.length === 0) return runScript(fieldOf(cmd), cc);
    return runScript(fieldOf(`${cmd} "$@"`), cc, { positional: [cmd, ...args.map((a) => a.text)] });
  }
  // The expansion, followed by the alias's own arguments (`git p --force` with alias.p=push), is
  // checked with the same -c options, so a chain of aliases is followed (up to MAX_ALIAS_DEPTH; an
  // alias already being expanded is a loop, which git refuses to run).
  return analyzeGit([...gitPrefix, ...splitWords(value.text, cc), ...args], cc, { aliases });
}

/** `git config` writing a key (`parsed`: a git command the guard parsed, see checkLocalDestruction). */
function checkConfigWrite(args, gitPrefix, cc, parsed) {
  const positional = [];
  let reads = false; // or removes the key, or prints help; git reads no option after the key
  for (let k = 0; k < args.length; k++) {
    const t = args[k].text;
    if (["-f", "--file", "--blob", "--type", "--default", "--comment", "--value"].includes(t)) k++;
    else if (!t.startsWith("-")) positional.push(args[k]);
    else if (positional.length === 0) reads ||= /^(?:--(?:get|get-all|get-regexp|get-urlmatch|list|unset|unset-all|help)|-[lh])$/.test(t);
  }
  if (positional[0]?.text === "set") positional.shift();
  const [key, value] = positional;
  if (!key || !value) return;
  if (key.unknown) throw new Deny("a git configuration key computed at run time cannot be checked");
  if (/^alias\./i.test(key.text)) checkAlias(value, gitPrefix, cc);
  if (COMMAND_CONFIG.test(key.text)) runScript(value, cc);
  if (PUSH_CONFIG.test(key.text) && !(/^push\.default$/i.test(key.text) && !value.unknown && !/^matching$/i.test(value.text)))
    throw new Deny("configuring pushes that can reach main needs explicit authorization");
  if (/^clean\.requireforce$/i.test(key.text) && (value.unknown || !/^(true|yes|on|1)$/i.test(value.text)))
    throw new Deny("disabling clean.requireForce lets git clean delete untracked files without -f and needs explicit authorization");
  if (parsed && !reads && mayBeNow(value)) {
    if (/^gc\.pruneexpire$/i.test(key.text)) throw new Deny("setting gc.pruneExpire to now (or a value known only at run time) lets git gc delete unreachable objects at once and needs explicit authorization");
    if (REFLOG_EXPIRE_KEY.test(key.text)) throw new Deny("setting gc.reflogExpire to now (or a value known only at run time) lets git gc delete recovery history and needs explicit authorization");
  }
  // push.default=upstream/tracking/simple sends a bare push to the upstream branch; an upstream set to main
  // (branch.<b>.merge) makes it a push to main. A bare push later in the line is then denied.
  if (/^push\.default$/i.test(key.text) && (value.unknown || /^(upstream|tracking|simple)$/i.test(value.text))) cc.ctx.heads.pushDefault = true;
  if (/^branch\..+\.merge$/i.test(key.text) && mayTrackMain(value, true)) cc.ctx.heads.upstreamMain = true;
}

/**
 * Runs a command that git executes (submodule foreach, bisect run): git passes the first argument to
 * the shell and the others as its arguments. A command computed at run time is denied.
 */
function runCommandArgs(cmd, cc, what) {
  if (cmd.length === 0) return;
  if (cmd.some((f) => f.unknown)) throw new Deny(`${what} with a command computed at run time cannot be checked`);
  runScript(cmd[0], cc, { positional: cmd.map((f) => f.text) });
  if (cmd.length > 1) analyze(cmd, { ...cc, stdin: null, piped: null, external: true });
}

function checkSubmodule(args, cc) {
  let k = 0;
  while (k < args.length && !args[k].unknown && args[k].text.startsWith("-")) k++;
  if (args[k]?.unknown) throw new Deny("a git submodule subcommand computed at run time cannot be checked");
  if (args[k]?.text !== "foreach") return;
  k++;
  while (k < args.length && !args[k].unknown && /^(--recursive|-q|--quiet|--)$/.test(args[k].text)) k++;
  // The command runs inside each submodule, whose checked-out branch the guard does not know.
  return runCommandArgs(args.slice(k), { ...cc, cwds: [UNKNOWN] }, "git submodule foreach");
}

/** git rebase -x/--exec CMD, git difftool -x/--extcmd CMD: the command runs through the shell. */
function scanExecOption(args, cc, { long, letter, values, what }) {
  const run = (v) => {
    if (!v || v.unknown) throw new Deny(`${what} with a command computed at run time cannot be checked`);
    runScript(v, cc);
  };
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a.unknown) continue;
    const t = a.text;
    if (t === "--") break;
    if (t.startsWith("--")) {
      if (longIs(t, long)) run(t.includes("=") ? fieldOf(t.slice(t.indexOf("=") + 1)) : args[++k]);
      continue;
    }
    if (!/^-[A-Za-z]/.test(t)) continue;
    for (let j = 1; j < t.length; j++) {
      const ch = t[j];
      if (ch === letter) {
        const attached = t.slice(j + 1);
        run(attached ? fieldOf(attached) : args[++k]);
        break;
      }
      if (values.includes(ch)) {
        if (j === t.length - 1) k++;
        break;
      }
    }
  }
}

function checkPush(args, target, cc, { plumbing = false } = {}) {
  const VALUE_OPTS = new Set(["--repo", "--receive-pack", "--exec", "-o", "--push-option"]);
  const flags = [];
  const positional = [];
  let endOfOptions = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    const t = a.text;
    if (!endOfOptions && t === "--" && !a.unknown) {
      endOfOptions = true;
      continue;
    }
    if (!endOfOptions && t.startsWith("-") && t !== "-") {
      if (a.unknown) throw new Deny("a git push option computed at run time cannot be checked");
      if (VALUE_OPTS.has(t)) checkSplitValue(args[++k]);
      else flags.push(t);
      continue;
    }
    positional.push(a);
  }
  const optionLikeArg = dashArgs(args).some(optionLike);
  const longs = flags.filter((f) => f.startsWith("--"));
  const shorts = flags.filter((f) => !f.startsWith("--")).flatMap((f) => shortLetters(f, "o"));
  const hasLong = (...names) => longs.some((f) => longIs(f, ...names));
  if (hasLong("--force", "--force-with-lease", "--force-if-includes") || shorts.includes("f")) throw new Deny("force-push needs the user's explicit authorization");
  if (hasLong("--mirror")) throw new Deny("mirror push rewrites the remote and needs explicit authorization");
  if (hasLong("--delete") || shorts.includes("d") || (plumbing && shorts.includes("D"))) throw new Deny("deleting a remote branch needs explicit authorization");
  if (hasLong("--all", "--branches", "--prune")) throw new Deny("pushing all branches or pruning remote refs needs explicit authorization");
  if (cc.appended) throw new Deny("a push whose arguments are supplied at run time (xargs, find -exec) cannot be checked and needs explicit authorization");
  if (plumbing && (hasLong("--stdin") || positional.length <= 1))
    throw new Deny("git send-pack / http-push without explicit refs pushes every matching branch, including main, and needs explicit authorization");

  // Positional arguments after the remote are refspecs.
  let dependsOnBranch = positional.length <= 1 ? "bare" : null;
  for (const r of positional.slice(1)) {
    const t = r.text;
    if (t.startsWith("+")) throw new Deny("force-push (+refspec) needs the user's explicit authorization");
    if (t.startsWith(":")) throw new Deny("deleting a remote branch (:refspec) needs explicit authorization");
    if (t.replaceAll(UNK, "").includes("*")) throw new Deny("a pattern refspec pushes many branches, possibly main, and needs explicit authorization");
    // An unquoted wildcard (ma[i]n, ma?n, claude/*): the shell may expand it to file names (a file called main).
    if (r.pattern) throw new Deny("a refspec with a file-name pattern (* ? […]), which the shell may expand to main or a pattern refspec, needs explicit authorization");
    const dst = (t.includes(":") ? t.slice(t.indexOf(":") + 1) : t).replace(/^refs\/heads\//, "").replace(/^heads\//, "");
    if (PROTECTED.has(dst)) throw new Deny(`pushing to ${dst} needs the user's explicit authorization (merge through a pull request)`);
    // An explicit destination (src:dst) computed at run time can name main whatever the source is.
    if (t.includes(":") && dst.includes(UNK)) throw new Deny("a push refspec whose destination is computed at run time (src:$X) can name main and needs explicit authorization");
    // A partly computed refspec ("ma$X") must not be able to spell main; "$(git branch --show-current)"
    // and similar ref-printing substitutions are presumed to be the current branch, like HEAD.
    const rawDst = t.includes(":") ? t.slice(t.indexOf(":") + 1) : t;
    if (rawDst.includes(UNK) && rawDst.replaceAll(UNK, "") !== "" && !r.refSafe && [...PROTECTED].some((b) => couldBe(rawDst, b)))
      throw new Deny("a push refspec computed at run time could name main and needs explicit authorization");
    if (dst.includes(UNK)) dependsOnBranch ??= "runtime";
    else if (!t.includes(":") && (t === "HEAD" || t === "@")) dependsOnBranch ??= "HEAD";
  }
  if (dependsOnBranch) {
    const branches = targetBranches(target, cc);
    const branch = branches.find((b) => typeof b === "string" && PROTECTED.has(b));
    if (branch) {
      const what = { bare: "pushing", HEAD: "pushing HEAD", runtime: "pushing a refspec computed at run time" }[dependsOnBranch];
      throw new Deny(`${what} while ${branch} is checked out needs the user's explicit authorization`);
    }
    if (branches.includes(UNKNOWN))
      throw new Deny(
        "a push without an explicit branch (no refspec, HEAD or a run-time value) needs explicit authorization when the guard cannot determine the branch checked out in the target repository (a checkout or switch earlier in the command line counts)",
      );
    const h = cc.ctx.heads;
    if (dependsOnBranch === "bare" && (h.pushDefault || h.upstreamMain))
      throw new Deny(
        "a bare push after push.default or an upstream such as origin/main was configured earlier in the same command line can push to main and needs explicit authorization",
      );
    // Configuration from earlier commands (push.default=upstream with origin/main as upstream): git
    // resolves where a bare push goes as @{push}.
    if (dependsOnBranch === "bare" && targetSpecs(target, cc).some((spec) => /^refs\/remotes\/[^/]+\/main$/.test(pushDestination(spec, cc) ?? "")))
      throw new Deny("a bare push whose configured destination (@{push}) is main needs the user's explicit authorization");
  }
  // "$X" / "$@" / $(cmd) before `--` may expand to --force or --delete; "$(git branch --show-current)" may not.
  if (optionLikeArg) throw new Deny("a push argument computed at run time (or a file-name pattern) could be an option such as --force and cannot be checked");
}

/** True when `pattern` (text with run-time parts) could expand to `name`, alone or as refs/heads/name. */
function couldBe(pattern, name) {
  const re = new RegExp(`^${pattern.split(UNK).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]*")}$`);
  return [name, `refs/heads/${name}`, `heads/${name}`].some((n) => re.test(n));
}

/** Where git would look for the repository, per possible shell directory: { cwd, args, env } or UNKNOWN. */
function targetSpecs(target, cc) {
  const args = [];
  for (const d of target.dirs) {
    if (!d || d.unknown) return [UNKNOWN];
    args.push("-C", d.text);
  }
  for (const [opt, v] of [["--git-dir", target.gitDir], ["--work-tree", target.workTree]]) {
    if (!v) continue;
    if (v.unknown) return [UNKNOWN];
    args.push(`${opt}=${v.text}`);
  }
  if (target.bare) args.push("--bare");
  const env = {};
  for (const name of ["GIT_DIR", "GIT_WORK_TREE"]) {
    const v = cc.vars.get(name);
    if (!v || v.unset) continue;
    if (v.value === UNKNOWN) return [UNKNOWN];
    env[name] = v.value;
  }
  return [...new Set(cc.cwds)].map((cwd) => (cwd === UNKNOWN ? UNKNOWN : { cwd, args, env }));
}

/** The repository (its git directory) and branches checked out there when the hook runs; cached. */
function resolveSpec(spec, cc) {
  if (spec === UNKNOWN) return { repo: UNKNOWN, branches: [UNKNOWN] };
  const key = JSON.stringify([spec.cwd, spec.args, spec.env]);
  if (!cc.ctx.cache.has(key)) cc.ctx.cache.set(key, cc.ctx.resolver(spec));
  return cc.ctx.cache.get(key);
}

/** Where a bare push from this repository would go (@{push}), unless the branch changed in this line. */
function pushDestination(spec, cc) {
  if (spec === UNKNOWN) return null;
  const r = resolveSpec(spec, cc);
  if (r.repo === UNKNOWN || cc.ctx.heads.map.has(r.repo)) return null;
  const key = `push\0${JSON.stringify([spec.cwd, spec.args, spec.env])}`;
  if (!cc.ctx.cache.has(key)) cc.ctx.cache.set(key, cc.ctx.pushDest(spec));
  return cc.ctx.cache.get(key);
}

/**
 * Branches possibly checked out in each repository the git command may target: those recorded by a
 * checkout / switch earlier in the command line, else the branch checked out when the hook runs, plus
 * branches switched to in repositories that could not be identified. UNKNOWN when unresolvable;
 * null for a detached HEAD.
 */
function targetBranches(target, cc) {
  const h = cc.ctx.heads;
  const out = new Set(h.any);
  for (const spec of targetSpecs(target, cc)) {
    const r = resolveSpec(spec, cc);
    for (const b of (r.repo !== UNKNOWN && h.map.get(r.repo)) || r.branches) out.add(b);
  }
  return [...out];
}

// gh pr close options that take a value.
const PR_CLOSE_VALUES = new Set(["-c", "--comment", "-R", "--repo"]);

/**
 * gh: pr merge, repo delete, merge through gh api, and aliases. `speculative`: the command name is a
 * quoted run-time word ("$G") that may be gh; the rules for run-time parts still apply (a "$G" api -i$X
 * is as dangerous as gh api -i$X), but a run-time subcommand alone is not denied (it is rarely gh).
 */
function analyzeGh(fields, cc, { speculative = false } = {}) {
  // A word with a wildcard (gh pr merg[e], gh api -X DELET? …) may expand to any matching file name: every
  // wildcard is read as a run-time part, so the command words, method and endpoint it is in are unknown.
  fields = fields.map((f) => (f.globText !== undefined ? { ...f, text: f.globText, unknown: true } : f));
  const t = fields.map((f) => f.text);
  const positional = [];
  for (let k = 1; k < t.length; k++) {
    if (t[k] === "-R" || t[k] === "--repo") k++;
    else if (!t[k].startsWith("-")) positional.push(t[k]);
  }
  const [group, action] = positional;
  if (!speculative && (group?.includes(UNK) || (group !== "api" && action?.includes(UNK)))) throw new Deny("a gh command computed at run time cannot be checked");
  if (!speculative && cc.appended && (positional.length < 2 || group === "api" || group === "alias"))
    throw new Deny("a gh command whose arguments xargs or find supplies at run time cannot be checked");
  if (group === "pr" && action === "merge") throw new Deny(`merging a pull request with gh pr merge is not allowed: ${GATED_MERGE}`);
  if (group === "repo" && action === "delete") throw new Deny("deleting a repository needs the user's explicit authorization");
  // gh repo sync --force hard-resets the destination branch (the local one, or one on GitHub) to the source.
  if (group === "repo" && action === "sync") {
    if (t.some((x) => /^--force(?:=|$)/.test(x) && !/^--force=(?:0|f|F|false|FALSE|False)$/.test(x)))
      throw new Deny("gh repo sync --force hard-resets a branch and needs the user's explicit authorization");
    if (cc && fields.some((f) => f.unknown && f.text.startsWith(UNK) && !f.refSafe))
      throw new Deny("a gh repo sync argument computed at run time could be --force and cannot be checked");
  }
  if (group === "alias" && action === "set" && positional[3] !== undefined && cc) {
    const expansion = fields.find((f) => f.text === positional[3]);
    if (t.includes("--shell") || t.includes("-s") || positional[3].startsWith("!")) return runScript(fieldOf(positional[3].replace(/^!/, "")), cc);
    return analyzeGh([fieldOf("gh"), ...splitWords(expansion.text, cc)], cc);
  }
  // gh pr close --delete-branch deletes the head branch on the remote.
  if (group === "pr" && action === "close" && t.some((x) => x === "-d" || x === "--delete-branch" || /^--delete-branch=(?!false$)/.test(x)))
    throw new Deny("deleting a remote branch (gh pr close --delete-branch) needs explicit authorization");
  // A run-time argument may be --delete-branch (`gh pr close $X`, `gh pr close 1$X` with X=' -d'), except a
  // quoted value of an option that takes one (gh reads the next word as that value whatever it holds).
  if (group === "pr" && action === "close") {
    const at = t.indexOf("close", t.indexOf("pr") + 1);
    for (let k = at + 1; k < fields.length; k++) {
      const prev = fields[k - 1];
      const value = k > at + 1 && !prev.unknown && PR_CLOSE_VALUES.has(prev.text);
      if (value ? mayBeWords(fields[k]) : optionLike(fields[k]) || mayBeWords(fields[k]))
        throw new Deny("a gh pr close argument computed at run time could be --delete-branch and cannot be checked");
    }
  }
  // gh pr checkout switches the local branch, like git checkout.
  if (group === "pr" && action === "checkout" && cc) {
    const b = t.findIndex((x) => x === "-b" || x === "--branch");
    const named = b > 0 ? fields[b + 1] : fields.find((f) => f.text.startsWith("--branch="));
    const value = named && named.text.startsWith("--branch=") ? branchValue(fieldOf(named.text.slice("--branch=".length))) : branchValue(named);
    recordHead({ dirs: [], gitDir: null, workTree: null, bare: false }, cc, [value], b > 0);
  }
  if (group !== "api") return;
  // gh api [flags] <endpoint>: options that take a value are skipped so their values are not endpoints.
  const API_VALUES = new Set(["-X", "--method", "-f", "--raw-field", "-F", "--field", "-H", "--header", "--input", "-q", "--jq", "-t", "--template", "--hostname", "--cache", "-p", "--preview", "-R", "--repo"]);
  let method;
  let body = false;
  const endpoints = [];
  const params = [];
  const apiAt = t.indexOf("api");
  const args = t.slice(apiAt + 1);
  for (let k = 0; k < args.length; k++) {
    // gh parses flags with pflag: short flags group (-iX PUT, -iXPUT, -iH 'h: v'); expanded one by one.
    if (/^-[^-]./.test(args[k]) || args[k] === `-${UNK}`) args.splice(k, 1, ...expandShortFlags(args[k], cc));
    const x = args[k];
    if (x === "-X" || x === "--method") method = args[k + 1] ?? UNK;
    else if (x.startsWith("--method=")) method = x.slice("--method=".length);
    else if (/^-X./.test(x)) method = x.slice(2).replace(/^=/, "");
    if (/^(?:-[fF]|--(?:raw-)?field)$/.test(x)) params.push(args[k + 1] ?? UNK);
    else if (/^--(?:raw-)?field=/.test(x)) params.push(x.slice(x.indexOf("=") + 1));
    else if (/^-[fF]./.test(x)) params.push(x.slice(2));
    if (x === "--input" || x.startsWith("--input=")) body = true;
    // A long option whose name is computed at run time (--metho[d], --meth$X) may be --method.
    if (cc && x.startsWith("--") && x.split("=")[0].includes(UNK)) throw new Deny("a gh api option computed at run time (or holding a file-name pattern) could be --method DELETE and cannot be checked");
    if (API_VALUES.has(x)) k++;
    else if (!x.startsWith("-")) endpoints.push(x);
  }
  // A run-time argument that may be an option (-XDELETE, or -X DELETE once split): gh accepts one endpoint,
  // so a second endpoint candidate after it, or an unquoted expansion that may split, means it can be one.
  const runtime = fields.slice(apiAt + 1).filter((f) => f.unknown && f.text.startsWith(UNK) && !f.refSafe);
  if (cc && runtime.length > 0 && (endpoints.length > 1 || runtime.some((f) => f.split)))
    throw new Deny("a gh api argument computed at run time could be an option such as -X DELETE and cannot be checked");
  // GraphQL mutations that merge, delete or rewrite refs, or weaken protection. The GraphQL endpoint is
  // recognised however it is spelled: /graphql, https://api.github.com/graphql, api/graphql (GHES),
  // percent-escaped, with a query string (which is checked for mutations too).
  const endpoint = endpoints[0];
  if (endpoint === undefined) return;
  const { path: route, malformed, dots } = apiRoute(endpoint);
  const graphql = /^(?:api\/)?graphql$/.test(route);
  if (graphql || endpoint.includes(UNK)) {
    const mutation = [...params, normalizeApiPath(endpoint).raw].find((x) => GRAPHQL_DENY.test(x));
    if (mutation) {
      const name = GRAPHQL_DENY.exec(mutation)[0];
      if (/merge|enqueue/i.test(name)) throw new Deny(`the GraphQL mutation ${name} is not allowed: ${GATED_MERGE}`);
      throw new Deny(`the GraphQL mutation ${name} needs the user's explicit authorization`);
    }
  }
  // gh sends GET unless parameters or a body are given (then POST) or -X/--method says otherwise.
  const methods =
    method === undefined ? [params.length > 0 || body ? "POST" : "GET"] : method.includes(UNK) ? ["POST", "PATCH", "PUT", "DELETE"] : [method.toUpperCase()];
  if (methods.every((m) => m === "GET" || m === "HEAD")) return;
  // A segment partly computed at run time (rep?s/o/r, graphq[l], rep${X}s/o/r) may complete any route: the
  // values tried below only stand for whole segments.
  if (cc && route.split("/").some((seg) => seg.includes(UNK) && seg !== UNK && seg.replaceAll(UNK, "") !== ""))
    throw new Deny("a gh api write to an endpoint with a segment partly computed at run time (or holding a file-name pattern) cannot be checked");
  // A percent-escape that never decodes cleanly (…/pulls/1/%6, nesting deeper than the decoder follows)
  // leaves the route GitHub will see unknown.
  if (malformed) throw new Deny("a gh api write to an endpoint with a malformed or too deeply nested percent-escape cannot be checked");
  // Whether GitHub resolves . and .. segments (…/pulls/1/x/../merge) is not known: such a write is not checked.
  if (dots) throw new Deny("a gh api write to an endpoint with . or .. path segments cannot be checked");
  if (graphql) {
    const query = params.find((p) => p.startsWith("query="));
    if (body || (query && (query.includes(UNK) || query.startsWith("query=@"))) || params.some((p) => p.split("=")[0].includes(UNK)))
      throw new Deny("a GraphQL request whose query is computed at run time or read from a file cannot be checked");
    return;
  }
  const fieldMap = new Map();
  let unknownFields = body;
  for (const p of params) {
    const eq = p.indexOf("=");
    const key = eq < 0 ? p : p.slice(0, eq);
    const value = eq < 0 ? "" : p.slice(eq + 1);
    if (key.includes(UNK)) unknownFields = true;
    else fieldMap.set(key, value.startsWith("@") ? UNK : value); // -F key=@file reads the value from a file
  }
  // The endpoint is matched without host, query string or fragment (pulls/1/merge?x=1 is still a merge);
  // gh's {branch} placeholder is the current branch. A run-time part is tried with values that would
  // complete a prohibited endpoint (…/pulls/$N/merge, repos/o/r/git/refs/heads/$B, "$ENDPOINT").
  // Run-time parts side by side ($A$B) are one such part.
  let path = route.replaceAll("{branch}", UNK).replace(/\uE000{2,}/g, UNK);
  // A run-time part in a segment after pulls/<n>/ (…/pulls/1/merg$(printf e), …/pulls/1/$X) can
  // complete the merge endpoint, which no candidate value below would reproduce; one right after
  // pulls/<n>/ccr/ the auto-merge endpoint. A run-time id further on (…/comments/$ID/replies) is not one.
  if (cc && /(?:^|\/)pulls\/[^/]+\/(?:ccr\/)?[^/]*\uE000/.test(path)) throw new Deny(`a pull-request endpoint computed at run time can be the merge endpoint: ${GATED_MERGE}`);
  // One right after pulls/ can hold both the number and the rest (5/merge). PATCH pulls/$N is how a PR is edited, and
  // GitHub merges only on PUT: it stays allowed.
  if (cc && methods.some((m) => m !== "PATCH") && /(?:^|\/)pulls\/\uE000\/*$/.test(path))
    throw new Deny(`a pull-request endpoint computed at run time can be the merge endpoint (edit a pull request with -X PATCH): ${GATED_MERGE}`);
  if (path.includes(UNK) && !cc) path = path.replaceAll(UNK, "x");
  const tried = (values) => values.map((c) => path.replaceAll(UNK, c).replace(/\/+$/, ""));
  for (const m of methods) {
    // PATCH repos/o/$REPO edits the repository's settings.
    const paths = path.includes(UNK) ? tried(m === "PATCH" ? API_CANDIDATES : [...API_CANDIDATES, ...REPO_AND_PULL_CANDIDATES]) : [path];
    for (const p of paths) {
      const reason = apiDanger(m, p, fieldMap, unknownFields);
      if (reason) throw new Deny(reason);
    }
  }
  if (t.some((x) => /pulls\/[^/\s?#]+\/merge(?:[/?#]|$)/.test(normalizeApiPath(x).text))) throw new Deny(`merging a pull request through the API is not allowed: ${GATED_MERGE}`);
}

// gh api short flags (pflag): the ones that take a value, and the boolean ones (-i --include, -h --help).
const GH_API_VALUE_LETTERS = "XfFHqtpR";
const GH_API_BOOL_LETTERS = "ih";

/**
 * Splits a pflag short-flag token into separate flags: -iXPUT → -i -X PUT, -iX → -i -X (the value is the
 * next argument), -X=PUT → -X PUT. At a flag that takes a value, the rest of the token is that value. A
 * group whose letters are computed at run time (-i$X) may hold any flag, such as -X DELETE.
 */
function expandShortFlags(token, cc) {
  const out = [];
  for (let j = 1; j < token.length; j++) {
    const ch = token[j];
    if (ch === UNK) {
      if (cc) throw new Deny("a gh api option computed at run time (-i$X) could be -X DELETE and cannot be checked");
      out.push(`-${token.slice(j)}`);
      break;
    }
    out.push(`-${ch}`);
    const rest = token.slice(j + 1);
    if (GH_API_VALUE_LETTERS.includes(ch)) {
      if (rest) out.push(rest.replace(/^=/, ""));
      break;
    }
    if (rest.startsWith("=")) break; // -i=true: a boolean's explicit value
    if (!GH_API_BOOL_LETTERS.includes(ch)) {
      // An unknown letter: gh rejects the command; keep the rest so nothing is read as an endpoint.
      if (rest) out.push(`-${rest}`);
      break;
    }
  }
  return out;
}

const MAX_DECODE_ROUNDS = 64;

/**
 * A gh api endpoint as GitHub routes it (`text`): percent-escapes decoded repeatedly until nothing
 * changes (so %256D is m too), lower case (routes and owner/name match case-insensitively) and repeated
 * slashes collapsed, so …/pulls/1/%6Derge, …/pulls/1/MERGE and …/pulls/1//merge all read as
 * …/pulls/1/merge. `raw` is the decoded text in its original case (GraphQL names are case-sensitive).
 * `malformed`: a % not followed by two hex digits once decoded, or nesting deeper than MAX_DECODE_ROUNDS.
 */
function normalizeApiPath(endpoint) {
  let s = endpoint;
  let stable = false;
  for (let k = 0; k < MAX_DECODE_ROUNDS && !stable; k++) {
    const next = s.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    stable = next === s;
    s = next;
  }
  // The scheme is matched in any case: gh, like Go's URL parser, accepts HTTPS://.
  const scheme = /^https?:\/\//i.exec(s)?.[0] ?? "";
  const text = scheme.toLowerCase() + s.slice(scheme.length).toLowerCase().replace(/\/{2,}/g, "/");
  return { text, raw: s, malformed: !stable || /%(?![0-9a-f]{2})/i.test(s) };
}

/**
 * The REST route of a gh api endpoint: normalized, without scheme and host, api/v3/, query string,
 * fragment or edge slashes, with `.` and `..` segments resolved (x/../merge reads as merge, as a server
 * that resolves them would route it). `dots`: the endpoint has such segments.
 */
function apiRoute(endpoint) {
  const { text, malformed } = normalizeApiPath(endpoint);
  const segments = text
    .replace(/^https?:\/\/[^/]*(?:\/|$)/, "")
    .replace(/[?#].*$/, "")
    .split("/");
  const out = [];
  for (const seg of segments) {
    if (seg === "..") out.pop();
    else if (seg !== "." && seg !== "") out.push(seg);
  }
  const path = out.join("/").replace(/^api\/v3\//, "");
  return { path, malformed, dots: segments.some((seg) => seg === "." || seg === "..") };
}

const GRAPHQL_DENY =
  /\b(?:mergePullRequest|mergeBranch|enablePullRequestAutoMerge|enqueuePullRequest|deleteRef|updateRefs?|deleteRepository|deleteRepositoryRuleset|updateRepositoryRuleset|createRepositoryRuleset|deleteBranchProtectionRule|updateBranchProtectionRule)\b/;
// Values tried for a run-time part of a gh api endpoint.
const API_CANDIDATES = [
  "x",
  "1",
  "",
  "main",
  "heads/main",
  "git/refs/heads/main",
  "merges",
  "rulesets",
  "rulesets/1",
  "pulls/1/merge",
  "branches/main/protection",
  "o/r",
  "repos/o/r",
  "repos/o/r/git/refs/heads/main",
  "repos/o/r/merges",
  "repos/o/r/rulesets/1",
  "repos/o/r/pulls/1/merge",
  "repos/o/r/pulls/1/ccr/auto_merge",
  "repos/o/r/branches/main/protection",
  "orgs/o/rulesets",
];
// Values for a run-time part in place of the repository's name or number that goes on into a pull request's route.
const REPO_AND_PULL_CANDIDATES = ["1/pulls", "1/pulls/1", "1/pulls/1/merge"];

/**
 * Why a gh api request maps to an operation NEXORA-OP-1 §3 prohibits, else null: deleting the
 * repository or a ref, force-updating a ref or updating main, merging into main (merges, pulls/N/merge),
 * changing a PR's auto-merge (pulls/N/ccr/auto_merge, a route of the session's GitHub proxy: NX-AUD-087),
 * changing main's branch settings (protection, rename) and changing rulesets. The repository is named as
 * repos/{owner}/{repo} or by its number, repositories/{id}.
 */
function apiDanger(method, path, fields, unknownFields) {
  const field = (key) => (unknownFields && !fields.has(key) ? UNK : fields.get(key));
  const mayBe = (value, re) => value === undefined || value.includes(UNK) || re.test(value);
  if (/^orgs\/[^/]+\/rulesets(\/|$)/.test(path)) return "changing or deleting rulesets needs the user's explicit authorization";
  const m = /^(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)(?:\/(.*))?$/.exec(path);
  if (!m) return null;
  const rest = m[1] ?? "";
  if (rest === "") return method === "DELETE" ? "deleting a repository needs the user's explicit authorization" : null;
  if (/^pulls\/[^/]+\/merge$/.test(rest)) return `merging a pull request through the API is not allowed: ${GATED_MERGE}`;
  if (/^pulls\/[^/]+\/(?:ccr\/)?auto_merge$/.test(rest)) return `changing a pull request's auto-merge, which merges it without the gate, is not allowed: ${GATED_MERGE}`;
  if (/^git\/refs(\/|$)/.test(rest)) {
    if (method === "DELETE") return "deleting a branch or tag through the API needs explicit authorization";
    const force = field("force");
    if (force !== undefined && (force.includes(UNK) || /^(true|1)$/i.test(force))) return "force-updating a ref through the API needs the user's explicit authorization";
    const ref = rest === "git/refs" ? (field("ref") ?? UNK) : rest.slice("git/refs/".length);
    if (ref.includes(UNK) || /^(refs\/)?heads\/main$/.test(ref)) return "updating main through the API needs the user's explicit authorization (merge through a pull request)";
    return null;
  }
  if (rest === "merges" && mayBe(field("base"), /^(refs\/heads\/)?main$/)) return `merging into main through the API is not allowed: ${GATED_MERGE}`;
  if (/^branches\/main(\/|$)/.test(rest)) return "changing main's branch settings (protection, rename) needs the user's explicit authorization";
  if (/^rulesets(\/|$)/.test(rest)) return "changing or deleting rulesets needs the user's explicit authorization";
  return null;
}

// ---------------------------------------------------------------------------------------------
// Entry points.
// ---------------------------------------------------------------------------------------------

/**
 * Runs git for the repository state the check reads (stdout only, 5 s at most). In the in-thread check
 * it may block only until that check's deadline: a git that is slower hands the decision to the worker.
 */
function gitSync(args, { cwd, env }) {
  let timeout = 5000;
  if (fast.active) {
    timeout = Math.min(timeout, fast.deadline - Date.now());
    if (timeout <= 0) throw new Escalate();
  }
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout });
  if (fast.active && r.error?.code === "ETIMEDOUT") throw new Escalate();
  return r;
}

/**
 * The repository git would use (its per-worktree git directory, which holds HEAD) and the branches
 * that may be checked out there: [branch], [null] when detached, plus the branch a rebase or bisect in
 * progress returns to (`git rebase --continue && git push`). UNKNOWN when unresolvable.
 */
function gitTarget({ cwd, args, env }) {
  const unknown = { repo: UNKNOWN, branches: [UNKNOWN] };
  if (!existsSync(cwd)) return unknown;
  const run = (extra) => gitSync([...args, ...extra], { cwd, env: { ...process.env, ...env } });
  const dir = run(["rev-parse", "--absolute-git-dir"]);
  if (dir.error || dir.status !== 0 || !dir.stdout.trim()) return unknown; // not a repository, or -C / --git-dir points nowhere
  const repo = dir.stdout.trim();
  const r = run(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (r.error) return { repo, branches: [UNKNOWN] };
  if (r.status === 0) return { repo, branches: [r.stdout.trim()] };
  if (r.status !== 1) return { repo, branches: [UNKNOWN] };
  // Detached HEAD: a bare push names no branch, unless a rebase or bisect in progress returns to one.
  const branches = [null];
  for (const file of ["rebase-merge/head-name", "rebase-apply/head-name", "BISECT_START"]) {
    try {
      const text = readFileSync(resolvePath(repo, file), "utf8").trim();
      if (text) branches.push(text.replace(/^refs\/heads\//, ""));
    } catch {
      // not in progress
    }
  }
  return { repo, branches };
}

/** The full ref a bare push would update on the remote (refs/remotes/<remote>/<branch>), else null. */
function gitPushDestination({ cwd, args, env }) {
  if (!existsSync(cwd)) return null;
  const r = gitSync([...args, "rev-parse", "--symbolic-full-name", "@{push}"], { cwd, env: { ...process.env, ...env } });
  return !r.error && r.status === 0 ? r.stdout.trim() : null;
}

function newCtx(cwd, resolver, pushDest = gitPushDestination, budgetMs = BUDGET_MS) {
  return {
    cwds: [cwd],
    vars: new Map(),
    depth: 0,
    resolver,
    pushDest,
    cache: new Map(),
    writes: { paths: new Set(), names: new Set(), unknown: false },
    heads: newHeads(),
    loops: { passes: 0, calls: 0, steps: 0, deadline: Date.now() + budgetMs },
    functions: new Map(),
    // Variables made readonly anywhere in the line so far (only grows; shared with subshells: fail closed).
    readonly: new Set(),
    calling: new Set(),
    jumps: [],
    input: null,
    traps: new Map(),
    inTrap: false,
    trapChecked: null,
    // Whether the words analysed are only guessed to be a command (guessing()); inherited by the contexts inside.
    guessed: false,
    // Whether this context may still run when the commands after it in its parent run (a background
    // subshell or shell, a coprocess, a process substitution); inherited by the contexts inside it.
    async: false,
    // Traps set in such contexts ({ action, ctx }) and background commands ({ job, ctx }, see backgroundJob):
    // checked after every later command of the line (shared by every context of the line).
    asyncTraps: new Set(),
    // Exported functions: names given to export -f / declare -fx, or all (set -a, a run-time operand); shared.
    exports: { all: false, names: new Set() },
    // Shell aliases defined so far: name → set of values (only grows; shared by every context: fail closed).
    aliases: new Map(),
    // Aliases being expanded (bash does not expand an alias again inside its own expansion).
    aliasing: new Set(),
  };
}

/**
 * Returns the first prohibition reason for a full Bash command, else null.
 * Options: `cwd` (the shell's directory), `branch` (fixed branch for every repository, for tests),
 * `resolveBranch` ({ cwd, args, env } → branch | null | UNKNOWN; each target counts as its own repository),
 * `budgetMs` (evaluation time budget; it can only be lowered below BUDGET_MS).
 */
export function checkCommand(command, opts = {}) {
  const custom = opts.resolveBranch ?? ("branch" in opts ? () => opts.branch ?? null : null);
  const resolver = custom ? (spec) => ({ repo: JSON.stringify([spec.cwd, spec.args, spec.env]), branches: [custom(spec)] }) : gitTarget;
  const budgetMs = Math.min(BUDGET_MS, opts.budgetMs > 0 ? opts.budgetMs : BUDGET_MS);
  const ctx = newCtx(opts.cwd ?? process.cwd(), resolver, custom ? () => null : gitPushDestination, budgetMs);
  try {
    let nodes;
    try {
      nodes = new Parser(command).parse();
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      crude(command, { ctx, vars: ctx.vars, cwds: ctx.cwds, stdin: null, piped: null, appended: false, op: null }, { strict: true });
      return null;
    }
    evaluate(nodes, ctx);
    return null;
  } catch (e) {
    if (e instanceof Deny) return e.reason;
    // Stack exhausted. The main thread has a smaller stack than the worker: there, the worker decides.
    if (e instanceof RangeError) {
      if (fast.active) throw new Escalate();
      return "the command is too deeply nested to be checked";
    }
    throw e;
  }
}

/** checkCommand, falling back to the fail-closed scan on an internal error rather than giving up silently. */
function decide(command, cwd, budgetMs) {
  try {
    return checkCommand(command, { cwd, budgetMs });
  } catch (e) {
    if (e instanceof Escalate) throw e;
    return crudeDecision(command, cwd);
  }
}

/** The fail-closed scan alone (a linear pass over the text). */
function crudeDecision(command, cwd) {
  const ctx = newCtx(cwd, gitTarget);
  try {
    crude(command, { ctx, vars: ctx.vars, cwds: ctx.cwds, stdin: null, piped: null, appended: false, op: null }, { strict: true });
  } catch (e) {
    if (e instanceof Escalate || (fast.active && !(e instanceof Deny))) throw new Escalate();
    return e instanceof Deny ? e.reason : null;
  }
  return null;
}

// Claude Code runs the command when a PreToolUse hook times out or crashes (a non-blocking error), so every
// decision is made under a hard time limit that denies (fails closed) when it is reached, whatever the input:
//
// 1. The check first runs in the hook's own thread (fastDecision) inside a vm context with a hard timeout
//    of FAST_MS: V8 interrupts the running code, loops and regular expressions included, when it is
//    reached. It also stops, cooperatively, at that deadline (step), when the heap has grown by
//    FAST_HEAP_GROWTH, when a git call it makes would outlast it (gitSync), or when the stack runs out.
//    Nearly every command is decided here, without the cost of starting a worker thread.
// 2. Whatever the first stage could not decide in time is decided again from scratch in a worker thread,
//    with the full evaluation budget (BUDGET_MS, MAX_STEPS), a heap limit (WORKER_HEAP_MB) and a watchdog:
//    when the worker has not decided by WATCHDOG_MS after the hook started, runs out of memory or stops
//    without a decision, the command is denied. Both stages together stay well within the 10 s hook timeout.
const FAST_MS = 750;
const FAST_HEAP_GROWTH = 256 * 1024 * 1024;
const WATCHDOG_MS = 7000;
const WORKER_HEAP_MB = 1024;
/** State of the in-thread check: its deadline and the heap size it started with. */
const fast = { active: false, deadline: 0, heapBase: 0 };
let fastContext = null;

/**
 * The guard's decision for `command` run in `cwd`, made in this thread under a hard time limit: { reason }
 * (null when there is nothing to deny), or null when it could not decide within `fastMs` (at most FAST_MS)
 * or its other limits; the caller then decides in the worker. `budgetMs` lowers the evaluation budget.
 */
export function fastDecision(command, cwd, { budgetMs, fastMs = FAST_MS } = {}) {
  const limit = Math.min(FAST_MS, Number(fastMs));
  if (!(limit >= 1)) return null;
  fast.active = true;
  fast.deadline = Date.now() + limit;
  fast.heapBase = process.memoryUsage().heapUsed;
  try {
    const run = withHardLimit(() => decide(command, cwd, budgetMs), limit);
    // Escalate, or the hard limit was reached: the worker decides.
    return run.done ? { reason: run.value } : null;
  } finally {
    fast.active = false;
  }
}

/**
 * Runs `fn` synchronously, stopping it when it has run for `ms` milliseconds: V8 terminates the running
 * code wherever it is (a loop, a regular expression, a function defined outside the vm context). Returns
 * { done: true, value } or { done: false } when it was stopped or threw.
 */
export function withHardLimit(fn, ms) {
  fastContext ??= vm.createContext({});
  fastContext.run = fn;
  try {
    return { done: true, value: vm.runInContext("run()", fastContext, { timeout: ms }) };
  } catch {
    return { done: false };
  } finally {
    fastContext.run = undefined;
  }
}

/** The deny message the hook gives for `reason`. */
export function denyMessage(reason) {
  return `NEXORA-OP-1 §3: ${reason}. Do not work around this guard; ask the user.`;
}

function respond(reason) {
  if (!reason) process.exit(0);
  const out = JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: denyMessage(reason),
    },
  });
  process.stdout.write(out, () => process.exit(0));
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return; // No opinion on unreadable input: the permission rules still apply.
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") return;
  const cwd = typeof input.cwd === "string" && input.cwd ? input.cwd : process.cwd();
  // These variables can only lower the limits (tests of the fail-closed paths).
  const budgetMs = Number(process.env.NEXORA_GUARD_BUDGET_MS) || undefined;
  const watchdogMs = Math.min(WATCHDOG_MS, Number(process.env.NEXORA_GUARD_WATCHDOG_MS) || WATCHDOG_MS);
  // NEXORA_GUARD_FAST_MS=0 skips the in-thread stage (every command is decided in the worker).
  const fastEnv = process.env.NEXORA_GUARD_FAST_MS;
  const fastMs = fastEnv !== undefined && fastEnv !== "" && Number.isFinite(Number(fastEnv)) ? Math.min(FAST_MS, Number(fastEnv)) : FAST_MS;
  const started = Date.now();
  const first = fastDecision(command, cwd, { budgetMs, fastMs });
  if (first) return respond(first.reason);
  let worker;
  try {
    worker = new Worker(fileURLToPath(import.meta.url), {
      workerData: { nexoraGuard: true, command, cwd, budgetMs },
      resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
    });
  } catch {
    return respond(decide(command, cwd, budgetMs)); // no worker threads: check in this thread
  }
  let done = false;
  const finish = (reason) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    respond(reason);
  };
  // The watchdog counts from the start of the hook: the in-thread stage's time is part of the limit.
  const timer = setTimeout(() => finish("the command could not be checked within the hook's time limit"), Math.max(0, watchdogMs - (Date.now() - started)));
  worker.once("message", (reason) => finish(reason));
  // A worker that fails outside checkCommand (it cannot start, or runs out of memory): the scan alone.
  worker.once("error", (e) =>
    finish(e?.code === "ERR_WORKER_OUT_OF_MEMORY" ? "the command needs too much memory to be checked" : crudeDecision(command, cwd)),
  );
  worker.once("exit", () => finish("the guard stopped without a decision"));
}

if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
else if (!isMainThread && workerData?.nexoraGuard) {
  parentPort.postMessage(decide(workerData.command, workerData.cwd, workerData.budgetMs));
}
