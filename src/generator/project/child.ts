import { spawn } from "node:child_process";
import { accessSync, closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readSync, symlinkSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { KNOWN_FORMATS } from "../../brief/credentials.js";

export type Env = Readonly<Record<string, string | undefined>>;

/** Passed on as they are: the language, the time zone and the browser of the quality harness. None holds a secret. */
const PASSED = ["LANG", "LC_ALL", "LC_CTYPE", "TZ", "HARNESS_BROWSER"];
/** Only for the install: a proxy's address may hold a password, and the install runs no code of a package. */
const NETWORK = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"];
/** Places of certificates, also only for the install: a company's own for its proxy or its mirror. */
const CERTIFICATES = ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "npm_config_cafile"];

/** Folders of the system's own programs, which every program of a project finds. */
const SYSTEM_PATH = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter);

/**
 * The first program of that name next to node, on the engine's PATH or among those of the system. Not from a node_modules
 * folder: npm puts those of the engine there.
 */
export function findProgram(name: string, source: Env): string | undefined {
  for (const folder of [dirname(process.execPath), source["PATH"] ?? "", SYSTEM_PATH].join(delimiter).split(delimiter)) {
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
    const program = findProgram(name, source);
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

/**
 * "user:password" or only the user, at the start of what follows the "://" of an address, also with "/" or "@" in the
 * password. "localhost:4321/@name" and "[::1]:4321/@name" are a port and a path.
 */
function loginOf(rest: string): string | undefined {
  const login = rest.slice(0, Math.max(0, rest.lastIndexOf("@")));
  if (/^[^/:]{0,200}:./.test(login) && !/^(?:\[[\da-f:.]+\]|[\w.-]+):\d{1,5}[/?#]/.test(login)) return login;
  return /^[^/?#@]{1,1000}(?=@)/.exec(rest)?.[0];
}

/**
 * The passwords in the addresses of a value, also as they are before the encoding. The user only when no password stands
 * beside it (https://<token>@host): a login name in every path and message is no secret.
 */
function addressSecrets(value: string): string[] {
  const addresses = (value.includes("://") ? value : `http://${value}`).matchAll(/:\/\/(\S+)/g);
  return [...addresses].flatMap(([, rest = ""]) => {
    const login = loginOf(rest) ?? "";
    const [, user = "", password = ""] = /^([^:]*):?([\s\S]*)$/.exec(login) ?? [];
    const secret = password === "" ? user : password;
    return secret === "" ? [] : [secret, decode(secret)];
  });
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
  // A relative path, as with an empty HOME, would lead into the project.
  const place = (name: string): string | undefined => (isAbsolute(source[name] ?? "") ? source[name] : undefined);
  const inHome = (...parts: string[]): string | undefined => (isAbsolute(home) ? join(home, ...parts) : undefined);
  const browsers = inHome(process.platform === "darwin" ? "Library/Caches" : ".cache", "ms-playwright");
  const registry = source["npm_config_registry"] ?? "";
  const env: Env = {
    ...Object.fromEntries([...PASSED, ...(network ? NETWORK : [])].map((name) => [name, source[name]])),
    PATH: [join(folder, "bin"), SYSTEM_PATH].join(delimiter),
    HOME: join(folder, "home"),
    TMPDIR: join(folder, "tmp"),
    PLAYWRIGHT_BROWSERS_PATH: place("PLAYWRIGHT_BROWSERS_PATH") ?? (browsers !== undefined && existsSync(browsers) ? browsers : undefined),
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
      npm_config_cache: place("npm_config_cache") ?? inHome(".npm"),
      ...Object.fromEntries(CERTIFICATES.map((name) => [name, place(name)])),
      // A company's mirror, as npm hands it to its scripts; not an address with a user in it.
      npm_config_registry: addressSecrets(registry).length === 0 ? registry : undefined,
    }),
  };
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== ""));
}

const SECRET_NAME = /token|secret|passw|passphrase|credential|cookie|jwt|(?:api|private|access)_?key|(?:^|_)(?:pass|pwd|key|pat|auth|dsn)(?:$|_)/i;
/** Whether a value is the place of a secret, not the secret: many secrets, too, begin with "/". */
const isPlace = (name: string, value: string): boolean => isAbsolute(value) && (/(?:sock|file|path|dir)$/i.test(name) || existsSync(value));

/** The values that the engine's own environment holds under a secret-looking name or inside an address. */
export function knownSecrets(source: Env): string[] {
  const found = Object.entries(source).flatMap(([name, value = ""]) => [
    ...(/proxy$/i.test(name) || value.includes("://") ? addressSecrets(value) : []),
    ...(SECRET_NAME.test(name) && !isPlace(name, value) ? [value, ...value.split(/\r?\n/)] : []),
  ]);
  // Shorter ones would blot out ordinary words.
  return [...new Set(found)].filter((value) => value.length >= 6).sort((a, b) => b.length - a.length);
}

const REDACTED = "[redacted]";
/** A type of TypeScript, also "FormDataEntryValue | null", or true or false: compiler messages are full of them. */
const TYPE = String.raw`[^\S\n]{0,16}(?:\w{1,60} \| ){0,3}(?:string|number|boolean|true|false|null|undefined|unknown|any)[^\S\n]{0,16}`;
/** After a name: "=", ":" or a type and "=". Before ":" the end of a path is no name ("/reset-password: broken link"). */
const INTRODUCED = String.raw`(?:=(?![=>])|(?<!/[^\s"',:;(){}=]{0,200}):(?:${TYPE}=(?![=>])|(?!${TYPE}(?:[=;,})|[\]\n]|$))))`;
/**
 * A name with one of the words in it, directly followed by "=" or ":" and a value in the same line: the value stands in
 * quotation marks or is what `bare` matches. A value that is out already is left, so that a message that quotes a log
 * loses no more when it is redacted again; not when only its beginning is out.
 */
const setting = (words: string, bare: string): RegExp =>
  new RegExp(
    String.raw`((?:${words})[A-Za-z0-9_-]{0,32}["']?[^\S\n]{0,16}${INTRODUCED}[^\S\n]{0,16})` +
      String.raw`(?!\[redacted\](?:[\s"',;)}\]]|$))(?:"(?:[^"\\\n]|\\.)+"|'(?:[^'\\\n]|\\.)+'|["']?${bare})`,
    "gi",
  );
/** Secrets by their form, each with what stays of it. Lengths are bounded: a line can be as long as the whole output. */
const SECRET_FORMS: readonly [RegExp, string][] = [
  // With its last line, or with the lines below the first one that can only be a part of it.
  [/-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----(?:(?:(?!-----BEGIN)[\s\S]){0,16384}?-----END [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----|(?:(?:\s|\\n)+[A-Za-z0-9+/=]{40,})*)/g, REDACTED],
  // The last lines of one whose beginning a program has cut off. Its end mark stays: REST_OF_KEY looks for it.
  [/(?<![A-Za-z0-9+/=])(?:[A-Za-z0-9+/=]{40,100}\s{1,16}){1,200}(?:[A-Za-z0-9+/=]{1,100}\s{1,16})?(?=-----END [A-Z ]{0,40}PRIVATE KEY)/g, REDACTED],
  [new RegExp(`${KNOWN_FORMATS.source}[A-Za-z0-9._~+/=-]*`, "g"), REDACTED],
  // A password can hold blanks, so the rest of the line goes.
  [setting("passw(?:or)?d|passphrase|authorization", String.raw`[^\s"'][^\n]{3,}`), `$1${REDACTED}`],
  [setting(String.raw`secret|credential|(?:api|private|access)[_-]?key|_(?:pass|pwd|key|pat|auth|dsn)(?![a-z0-9])`, String.raw`[^\s"']\S{5,}`), `$1${REDACTED}`],
  // A parser says "Unexpected token: name", a build "design-tokens: compiled": after ":" the value has a digit or is long.
  [setting("(?<!unexpected )token|cookie|jwt", String.raw`(?:(?<==\s{0,16})|(?=[^\s"']{0,200}\d)|(?=[^\s"']{20}))[^\s"']\S{5,}`), `$1${REDACTED}`],
];

/**
 * A text fit for a log or a report: known values and known forms of secrets, colours and control characters taken out. It
 * does not find a value on another line than its name, nor a password that nothing introduces.
 */
export function redact(text: string, secrets: readonly string[]): string {
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  let clean = text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, "");
  // eslint-disable-next-line no-control-regex -- as above
  clean = clean.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
  for (const secret of secrets) clean = clean.replaceAll(secret, REDACTED);
  // An apostrophe ends an address only where a quotation can end: it can stand in a password.
  clean = clean.replace(/:\/\/((?:(?!:\/\/)(?:[^\s"']|'(?=[^\s"',;:)\]}]))){1,2000})/g, (address, rest: string) => {
    const login = loginOf(rest);
    return login === undefined ? address : `://${REDACTED}${rest.slice(login.length)}`;
  });
  for (const [form, replacement] of SECRET_FORMS) clean = clean.replace(form, replacement);
  return clean;
}

/** The least that goes where output was cut: it may be half of a secret, which nothing recognizes. */
const UNSURE = 4096;
/**
 * Up to the last line of a private key: where output was cut, and a whole key is out already, the rest of one. Its first line
 * is gone, so nothing says where the key begins, and what stood before it goes too.
 */
const REST_OF_KEY = /^[\s\S]*?-----END [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;

/** The first line of an output whose beginning is gone. */
export const BEGINNING_LEFT_OUT = "[the beginning was left out]";

/** The end of an output as a redacted text, whatever its bytes are; `cut` says that its beginning is gone already. */
function endOf(output: Buffer, maxBytes: number, cut: boolean, secrets: readonly string[]): string {
  // First redacted: only then goes what stands at the cut, so that the cut hides no more from the patterns.
  const text = redact(output.subarray(-maxBytes).toString("utf8"), secrets);
  if (!cut && output.length <= maxBytes) return text;
  const [first = "", ...rest] = text.replace(REST_OF_KEY, "").split("\n");
  const unsure = Math.max(UNSURE, ...secrets.map(({ length }) => length));
  return `${BEGINNING_LEFT_OUT}\n${[first.slice(unsure), ...rest].join("\n").replace(/^\n/, "")}`;
}

/** The redacted end of a log that a program of a project wrote; or why it cannot be read, as a log that is missing says nothing. */
export function readLog(path: string, maxBytes: number, secrets: readonly string[]): string {
  try {
    const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const start = Math.max(0, fstatSync(file).size - maxBytes);
      const bytes = Buffer.alloc(maxBytes);
      return endOf(bytes.subarray(0, readSync(file, bytes, 0, maxBytes, start)), maxBytes, start > 0, secrets);
    } finally {
      closeSync(file);
    }
  } catch (error) {
    return redact(`[the log cannot be read: ${error instanceof Error ? error.message : String(error)}]`, secrets);
  }
}

export interface ChildResult {
  ok: boolean;
  /** "exit": it ended by itself, `exitCode` or `signal` says how. */
  reason: "exit" | "timeout" | "stopped" | "not-started";
  exitCode: number | null;
  /** The signal that ended it; null when it ended with an exit code. */
  signal: NodeJS.Signals | null;
  durationMs: number;
  /** The end of stdout and stderr together, redacted. */
  output: string;
}

/** How a program ended, for a message. */
export function howItEnded({ reason, exitCode, signal }: Pick<ChildResult, "reason" | "exitCode" | "signal">): string {
  if (reason !== "exit") return reason;
  if (signal === null) return `exit code ${exitCode}`;
  return `ended by ${signal}${signal === "SIGKILL" ? ", perhaps for lack of memory" : ""}`;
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
  /** Time that a stop or the time limit leaves the processes to end by themselves. */
  graceMs?: number;
}

/**
 * Runs a program without a shell, in a process group of its own that is ended with it: at once when the program has ended
 * by itself, after the grace time when it was stopped.
 */
export function runChild(file: string, args: readonly string[], options: ChildOptions): Promise<ChildResult> {
  const { cwd, env, timeoutMs, signal, secrets = [], input, maxOutputBytes = 64 * 1024, graceMs = 3000 } = options;
  const started = performance.now();
  return new Promise((done) => {
    let output = Buffer.alloc(0);
    let cut = false;
    let reason: ChildResult["reason"] = "exit";
    const child = spawn(file, args, { cwd, env, detached: true, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });

    /** Signals the program and everything it started that did not leave its group; false when nothing of it is left. */
    const kill = (name: NodeJS.Signals | 0): boolean => {
      if (child.pid === undefined) return false;
      try {
        return process.kill(-child.pid, name);
      } catch {
        return false;
      }
    };
    /** Ends the group once its grace time is over. The program itself can end first: what it started has the same time. */
    const stop = async (why: "timeout" | "stopped"): Promise<void> => {
      reason = why;
      kill("SIGTERM");
      for (const asked = performance.now(); performance.now() - asked < graceMs && kill(0); ) await delay(20);
      kill("SIGKILL");
    };
    // Only the first of the two counts.
    let stopping: Promise<void> | undefined;
    const onAbort = (): void => void (stopping ??= stop("stopped"));
    const timer = setTimeout(() => (stopping ??= stop("timeout")), timeoutMs);
    /** From here on neither the time limit nor a stop changes the result. */
    const settle = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const finish = (exitCode: number | null, endedBy: NodeJS.Signals | null, note = ""): void => {
      const text = endOf(output, maxOutputBytes, cut, secrets) + redact(note, secrets);
      done({ ok: reason === "exit" && exitCode === 0, reason, exitCode, signal: endedBy, durationMs: Math.round(performance.now() - started), output: text });
    };

    const take = (chunk: Buffer): void => {
      output = Buffer.concat([output, chunk]);
      if (output.length <= 2 * maxOutputBytes) return;
      cut = true;
      output = output.subarray(-maxOutputBytes);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", (error: NodeJS.ErrnoException) => {
      reason = "not-started";
      settle();
      finish(null, null, `${basename(file)} could not be started (${error.code ?? "unknown error"})`);
    });
    const closed = new Promise<void>((resolve) => child.on("close", () => resolve()));
    child.on("exit", (code, endedBy) => {
      settle();
      void (async () => {
        await stopping;
        // What it left running (a preview server) ends with it.
        kill("SIGKILL");
        // "close" waits for whoever holds the pipes, also for a process that left the group.
        await Promise.race([closed, delay(2000, undefined, { ref: false })]);
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(code, endedBy);
      })();
    });
    // A program that ends without reading its input is no error of its own.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(input);
    if (signal?.aborted === true) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
}
