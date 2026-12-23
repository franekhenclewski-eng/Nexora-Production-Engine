import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, symlinkSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { KNOWN_FORMATS } from "../../brief/credentials.js";

export type Env = Readonly<Record<string, string | undefined>>;

/** Passed on as they are: the language, the time zone and the browser of the quality harness. None holds a secret. */
const PASSED = ["LANG", "LC_ALL", "LC_CTYPE", "TZ", "HARNESS_BROWSER"];
/** Only for the install: a proxy's address may hold a password, and the install runs no code of a package. */
const NETWORK = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR"];

/** The first program of that name on the PATH, not from a node_modules folder: npm puts those of the engine there. */
function findProgram(name: string, path = ""): string | undefined {
  for (const folder of path.split(delimiter)) {
    if (!isAbsolute(folder) || /\/node_modules\//.test(`${folder}/`)) continue;
    try {
      accessSync(join(folder, name), constants.X_OK);
      return join(folder, name);
    } catch {
      // Not in this folder.
    }
  }
  return undefined;
}

/**
 * Makes the folder of a run outside the project: an empty home, a folder for temporary files, and one with links to node,
 * npm, npx and git. A tool installed globally next to node (tsc, eslint) is not found there: it would hide that the
 * project does not declare it.
 */
export function makeRunFolder(folder: string, source: Env): void {
  for (const path of [folder, join(folder, "home"), join(folder, "tmp"), join(folder, "bin")]) mkdirSync(path, { mode: 0o700 });
  symlinkSync(process.execPath, join(folder, "bin", "node"));
  for (const name of ["npm", "npx", "git"]) {
    const program = findProgram(name, `${dirname(process.execPath)}${delimiter}${source["PATH"] ?? ""}`);
    if (program !== undefined) symlinkSync(program, join(folder, "bin", name));
  }
}

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The user and the password in an address, also as they are before the encoding. */
function addressSecrets(value: string): string[] {
  try {
    const { username, password } = new URL(value.includes("://") ? value : `http://${value}`);
    return [password, username].flatMap((part) => (part === "" ? [] : [part, decode(part)]));
  } catch {
    return [];
  }
}

export interface ChildEnvironmentOptions {
  /** The folder that makeRunFolder made. */
  folder: string;
  /** The engine's own environment. */
  source: Env;
  /** The user's real home, for npm's download cache and Playwright's browsers. */
  home: string;
  /** Only for the install. */
  network: boolean;
}

/**
 * The environment of a project's command, built from nothing: a variable is there because it is named here. So no token,
 * no NODE_OPTIONS, no npm_config_* and no GIT_* of the engine reaches the project. HOME is an empty folder, so ~/.npmrc,
 * ~/.gitconfig and ~/.netrc are not found through it. This is no sandbox: a program that knows the real path can read it.
 */
export function childEnvironment({ folder, source, home, network }: ChildEnvironmentOptions): Record<string, string> {
  const browsers = join(home, process.platform === "darwin" ? "Library/Caches" : ".cache", "ms-playwright");
  const chosen = source["PLAYWRIGHT_BROWSERS_PATH"] ?? "";
  const registry = source["npm_config_registry"] ?? "";
  const env: Env = {
    ...Object.fromEntries([...PASSED, ...(network ? NETWORK : [])].map((name) => [name, source[name]])),
    PATH: [join(folder, "bin"), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter),
    HOME: join(folder, "home"),
    TMPDIR: join(folder, "tmp"),
    PLAYWRIGHT_BROWSERS_PATH: isAbsolute(chosen) ? chosen : existsSync(browsers) ? browsers : undefined,
    // No prompt, no watch mode, no colours, no telemetry.
    CI: "1",
    NO_COLOR: "1",
    ASTRO_TELEMETRY_DISABLED: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    // A file that does not exist: npm then does not read the settings of the machine, which can hold a token.
    npm_config_globalconfig: join(folder, "home", "global.npmrc"),
    npm_config_ignore_scripts: "true",
    npm_config_audit: "false",
    npm_config_fund: "false",
    npm_config_update_notifier: "false",
    npm_config_logs_max: "0",
    ...(network && {
      // Every package is checked against the lockfile's hash, so the shared download cache cannot change one.
      npm_config_cache: source["npm_config_cache"] ?? join(home, ".npm"),
      // A company's mirror and certificate, as npm hands them to its scripts; not an address with a user in it.
      npm_config_registry: addressSecrets(registry).length === 0 ? registry : undefined,
      npm_config_cafile: source["npm_config_cafile"],
    }),
  };
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== ""));
}

const SECRET_NAME = /token|secret|passw|passphrase|(?:^|_)pass(?:$|_)|(?:^|_)pwd$|credential|api_?key|private_?key|access_?key|(?:^|_)auth(?:$|_)/i;

/** The values that the engine's own environment holds under a secret-looking name or inside an address. */
export function knownSecrets(source: Env): string[] {
  const found = Object.entries(source).flatMap(([name, value = ""]) => [
    ...(/proxy$/i.test(name) || value.includes("://") ? addressSecrets(value) : []),
    ...(SECRET_NAME.test(name) && !isAbsolute(value) ? [value, ...value.split(/\r?\n/)] : []),
  ]);
  // Shorter ones would blot out ordinary words.
  return [...new Set(found)].filter((value) => value.length >= 6).sort((a, b) => b.length - a.length);
}

const REDACTED = "[redacted]";
/** Forms of secrets in an output. Lengths are bounded: a line can be as long as the whole output. */
const SECRET_FORMS: readonly [RegExp, string][] = [
  [/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g, REDACTED],
  [/\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/@]{1,1000}@/gi, `$1${REDACTED}@`],
  [new RegExp(`${KNOWN_FORMATS.source}[A-Za-z0-9._~+/=-]*`, "g"), REDACTED],
  [/\b((?:proxy-)?authorization["']?\s*[:=]\s*["']?)(?:(?:basic|bearer|token)\s+)?[^\s"',]+/gi, `$1${REDACTED}`],
  [/((?<![A-Za-z0-9_-])[A-Za-z0-9_-]{0,64}?(?:token|secret|password|passwd|api[_-]?key|private[_-]?key|access[_-]?key|_auth)[A-Za-z0-9_-]{0,32}["']?\s{0,4}[:=]\s{0,4}["']?)[^\s"',;]{6,}/gi, `$1${REDACTED}`],
  // The rest of a private key whose first line was cut off.
  [/^[A-Za-z0-9+/]{64}={0,2}$/gm, REDACTED],
];

/** A text fit for a log or a report: known values and known forms of secrets, colours and control characters taken out. */
export function redact(text: string, secrets: readonly string[]): string {
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  let clean = text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "").replaceAll("\r\n", "\n");
  // eslint-disable-next-line no-control-regex -- as above
  clean = clean.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
  for (const secret of secrets) clean = clean.replaceAll(secret, REDACTED);
  for (const [form, replacement] of SECRET_FORMS) clean = clean.replace(form, replacement);
  return clean;
}

export interface ChildResult {
  ok: boolean;
  /** "exit": it ended by itself, `exitCode` says how. */
  reason: "exit" | "timeout" | "stopped" | "not-started";
  exitCode: number | null;
  durationMs: number;
  /** The end of stdout and stderr together, redacted. */
  output: string;
}

export interface ChildOptions {
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Values to take out of the output, besides the known forms. */
  secrets?: readonly string[];
  input?: string;
  maxOutputBytes?: number;
  /** Time between asking the processes to end and ending them. */
  graceMs?: number;
}

/** Runs a program without a shell, in a process group of its own that is ended with it. */
export function runChild(file: string, args: readonly string[], options: ChildOptions): Promise<ChildResult> {
  const { cwd, env, timeoutMs, signal, secrets = [], input, maxOutputBytes = 64 * 1024, graceMs = 3000 } = options;
  const started = performance.now();
  return new Promise((done) => {
    let output = Buffer.alloc(0);
    let cut = false;
    let reason: ChildResult["reason"] = "exit";
    let killer: NodeJS.Timeout | undefined;
    let drain: NodeJS.Timeout | undefined;
    const child = spawn(file, args, { cwd, env, detached: true, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });

    /** Ends the program and everything it started that did not leave its group. */
    const kill = (name: NodeJS.Signals): void => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, name);
      } catch {
        // Nothing of the group is left.
      }
    };
    const stop = (why: "timeout" | "stopped"): void => {
      if (reason !== "exit") return;
      reason = why;
      kill("SIGTERM");
      killer = setTimeout(() => kill("SIGKILL"), graceMs);
    };
    const onAbort = (): void => stop("stopped");
    const timer = setTimeout(() => stop("timeout"), timeoutMs);
    /** From here on neither the time limit nor a stop changes the result. */
    const settle = (): void => {
      for (const timeout of [timer, killer]) clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
    };
    // A promise settles once: what calls this a second time changes nothing.
    const finish = (exitCode: number | null, note = ""): void => {
      clearTimeout(drain);
      let text = output.subarray(-maxOutputBytes).toString("utf8");
      // The first line may begin in the middle of a secret that is then not recognized: it goes.
      if (cut || output.length > maxOutputBytes) text = `[the beginning was left out]\n${text.includes("\n") ? text.slice(text.indexOf("\n") + 1) : text.slice(4096)}`;
      done({ ok: reason === "exit" && exitCode === 0, reason, exitCode, durationMs: Math.round(performance.now() - started), output: redact(text + note, secrets) });
    };

    const take = (chunk: Buffer): void => {
      output = Buffer.concat([output, chunk]);
      if (output.length <= 2 * maxOutputBytes) return;
      output = output.subarray(-maxOutputBytes);
      cut = true;
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (child.pid !== undefined) return;
      reason = "not-started";
      settle();
      finish(null, `${basename(file)} could not be started (${error.code ?? "unknown error"})`);
    });
    child.on("exit", (code) => {
      settle();
      // What it left running (a preview server) ends with it.
      kill("SIGKILL");
      child.on("close", () => finish(code));
      // "close" waits for whoever holds the pipes, also for a process that left the group.
      drain = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(code);
      }, 2000);
    });
    // A program that ends without reading its input is no error of its own.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(input);
    if (signal?.aborted === true) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
}
