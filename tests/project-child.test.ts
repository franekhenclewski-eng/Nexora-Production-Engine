/** The programs of a project: their environment, their output and their end (ADR-0006). */
import { createHash } from "node:crypto";
import { getEventListeners } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { childEnvironment, howItEnded, knownSecrets, makeRunFolder, redact, runChild } from "../src/generator/project/child.js";
import type { ChildOptions } from "../src/generator/project/child.js";
import { CREDENTIAL_SAMPLES } from "./credential-samples.js";

let base = "";
let folder = "";
let project = "";
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "nexora-child-"));
  folder = join(base, "run");
  project = join(base, "project");
  mkdirSync(project);
  makeRunFolder(folder, process.env);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

/** Made-up values, put together here so that no scanner takes this file for a leak. */
const TOKEN = ["gh", "p_", "a1B2".repeat(9)].join("");
const PROXY = ["http://worker:p%40ss-word", "proxy.example:3128"].join("@");
const HOSTILE = {
  PATH: `/x/engine/node_modules/.bin:relative::${process.env["PATH"] ?? ""}`,
  LANG: "pl_PL.UTF-8",
  HOME: "/home/someone",
  HARNESS_BROWSER: "/opt/browser",
  PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers",
  GITHUB_TOKEN: TOKEN,
  NPM_TOKEN: "made-up-npm-value",
  DATABASE_URL: ["postgres://u:hunter22", "db/x"].join("@"),
  NODE_OPTIONS: "--require /tmp/evil.js",
  NODE_PATH: "/x/engine/node_modules",
  GIT_DIR: "/x/engine/.git",
  GIT_WORK_TREE: "/x/engine",
  GIT_INDEX_FILE: "/x/engine/.git/index",
  GIT_CONFIG_COUNT: "1",
  BASH_ENV: "/tmp/evil.sh",
  LD_PRELOAD: "/tmp/evil.so",
  INIT_CWD: "/x/engine",
  npm_config__authToken: "made-up-value",
  npm_config_script_shell: "/tmp/evil.sh",
  npm_config_prefix: "/x/engine",
  npm_config_registry: "https://mirror.example/npm/",
  npm_package_name: "nexora-production-engine",
  HTTPS_PROXY: PROXY,
  NO_PROXY: "internal.example",
  NODE_EXTRA_CA_CERTS: "/etc/ca.pem",
};
const environment = (network: boolean, source: Record<string, string | undefined> = HOSTILE) => childEnvironment({ folder, source, home: "/home/someone", network });

describe("the environment of a project's programs", () => {
  it("is built from nothing: exactly these names, and no value of the engine's", () => {
    const env = environment(false);
    expect(Object.keys(env).sort()).toEqual([
      "ASTRO_TELEMETRY_DISABLED", "CI", "HARNESS_BROWSER", "HOME", "LANG", "NEXT_TELEMETRY_DISABLED", "NO_COLOR", "PATH", "PLAYWRIGHT_BROWSERS_PATH", "TMPDIR",
      "npm_config_audit", "npm_config_fund", "npm_config_globalconfig", "npm_config_ignore_scripts", "npm_config_logs_max", "npm_config_update_notifier",
    ]);
    expect(env).toMatchObject({ HOME: join(folder, "home"), TMPDIR: join(folder, "tmp"), HARNESS_BROWSER: "/opt/browser", PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers" });
    expect(JSON.stringify(env)).not.toMatch(/engine|evil|made-up|hunter22|word|someone|example/);
  });

  it("gives the proxy, the certificates, the mirror and the download cache to the install only", () => {
    const certificates = { SSL_CERT_FILE: "/etc/all.pem", SSL_CERT_DIR: "/etc/certs", npm_config_cafile: "/etc/mirror.pem" };
    const env = environment(true, { ...HOSTILE, ...certificates });
    expect(Object.keys(env).filter((name) => !(name in environment(false))).sort()).toEqual([
      "HTTPS_PROXY", "NODE_EXTRA_CA_CERTS", "NO_PROXY", "SSL_CERT_DIR", "SSL_CERT_FILE", "npm_config_cache", "npm_config_cafile", "npm_config_registry",
    ]);
    expect(env).toMatchObject(certificates);
    expect(env).toMatchObject({
      HTTPS_PROXY: PROXY,
      NO_PROXY: "internal.example",
      NODE_EXTRA_CA_CERTS: "/etc/ca.pem",
      npm_config_registry: "https://mirror.example/npm/",
      npm_config_cache: "/home/someone/.npm",
    });
    expect(JSON.stringify(env)).not.toMatch(/engine|evil|made-up|hunter22/);
  });

  it("does not pass on a mirror whose address holds a user", () => {
    const mirror = ["https://me:made-up", "mirror.example/"].join("@");
    expect(environment(true, { npm_config_registry: mirror })).not.toHaveProperty("npm_config_registry");
  });

  it("names no folder of the user when the home is not known: a relative one would lead into the project", () => {
    const env = childEnvironment({ folder, source: {}, home: "", network: true });
    expect(env).not.toHaveProperty("npm_config_cache");
    expect(env).not.toHaveProperty("PLAYWRIGHT_BROWSERS_PATH");
  });

  it("passes on no relative path: it would lead into the project", () => {
    const names = ["npm_config_cache", "npm_config_cafile", "PLAYWRIGHT_BROWSERS_PATH", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR"];
    const env = environment(true, Object.fromEntries(names.map((name) => [name, "relative/path"])));
    expect(JSON.stringify(env)).not.toContain("relative");
    expect(env["npm_config_cache"]).toBe("/home/someone/.npm");
    expect(environment(true, { npm_config_cache: "/big/cache" })["npm_config_cache"]).toBe("/big/cache");
  });

  it("finds the browsers that Playwright keeps in the user's home", () => {
    const browsers = join(base, process.platform === "darwin" ? "Library/Caches" : ".cache", "ms-playwright");
    const found = () => childEnvironment({ folder, source: { PLAYWRIGHT_BROWSERS_PATH: "relative" }, home: base, network: false })["PLAYWRIGHT_BROWSERS_PATH"];
    expect(found()).toBeUndefined();
    mkdirSync(browsers, { recursive: true });
    expect(found()).toBe(browsers);
  });

  it("finds node, npm, npx and git, but no tool that is installed next to node or in the engine", async () => {
    const bin = join(base, "x/node_modules/.bin");
    const global = join(base, "global");
    const other = join(base, "other");
    for (const path of [bin, global, other]) {
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "nx-tool"), "#!/bin/sh\n", { mode: 0o755 });
    }
    // Where npm puts the programs of the engine's packages, and a folder by its relative path: none of them stands in for the real one.
    for (const path of [bin, other]) for (const name of ["npm", "npx", "git"]) writeFileSync(join(path, name), "#!/bin/sh\necho engine\n", { mode: 0o755 });
    const own = join(base, "own");
    makeRunFolder(own, { PATH: `${bin}:${relative(process.cwd(), other)}:${global}:${process.env["PATH"] ?? ""}` });
    const script = 'for name in node npm npx git; do $name --version || exit 9; done; nx-tool 2>/dev/null && exit 8; exit 0';
    const env = childEnvironment({ folder: own, source: {}, home: base, network: false });
    const result = await runChild("/bin/sh", ["-c", script], { cwd: project, env, timeoutMs: 60_000 });
    expect(result).toMatchObject({ ok: true, output: expect.stringMatching(/^v\d+\.\d+\.\d+\n\d+\.\d+\.\d+\n\d+\.\d+\.\d+\ngit version .+\n$/) as string });
  }, 60_000);
});

describe("redaction", () => {
  it("knows the values of the engine's environment and the password of an address, but no path and no short word", () => {
    const secrets = knownSecrets({ ...HOSTILE, SSH_AUTH_SOCK: "/tmp/agent", TOKEN_LIMIT: "42", BAD_PROXY: ["http://user:100%zz-odd", "proxy"].join("@") });
    expect(secrets).toEqual(expect.arrayContaining([TOKEN, "made-up-npm-value", "p%40ss-word", "p@ss-word", "hunter22", "100%zz-odd"]));
    expect(secrets).not.toContain("/tmp/agent");
    expect(secrets).not.toContain("42");
    expect(redact("a made-up-npm-value b p@ss-word", secrets)).toBe("a [redacted] b [redacted]");
  });

  it("takes the user of an address for a secret only when no password stands beside it", () => {
    const user = ["jan", "kowalski"].join("-");
    for (const login of [user, `${user}:`]) expect(knownSecrets({ MIRROR_URL: ["https://", "@mirror.example"].join(login) }), login).toEqual([user]);
    const secrets = knownSecrets({ HTTPS_PROXY: ["http://", "@proxy.example:3128"].join(`${user}:made-up-word`), DATABASE_URL: ["postgres://postgres:", "@db/x"].join("made-up-word") });
    expect(redact(`/home/${user}/x.ts: postgres refused made-up-word`, secrets)).toBe(`/home/${user}/x.ts: postgres refused [redacted]`);
  });

  it("knows the whole of a secret that begins like a shorter one", () => {
    const secrets = knownSecrets({ A_TOKEN: "made-up-value", B_TOKEN: "made-up-value-long" });
    expect(redact("made-up-value-long made-up-value", secrets)).toBe("[redacted] [redacted]");
  });

  it.each(["ENCRYPTION_KEY", "STRIPE_KEY", "API_KEY", "GH_PAT", "SESSION_COOKIE", "JWT", "DB_PASS", "DB_PWD", "MYSQL_DSN", "SMTP_CREDENTIALS", "AWS_SECRET_ACCESS_KEY", "npm_config__auth"])(
    "knows the value of %s, also when it begins with a slash",
    (name) => {
      for (const value of ["made-up-value", "/made/Up+value=="]) expect(redact(`it is ${value}.`, knownSecrets({ [name]: value }))).toBe("it is [redacted].");
    },
  );

  it("takes no place of a secret for the secret, and no ordinary setting", () => {
    const file = join(project, "key.pem");
    writeFileSync(file, "");
    expect(knownSecrets({ TLS_KEY: file, TOKEN_FILE: "/run/none/token", SSH_AUTH_SOCK: "/tmp/none", DESKTOP_SESSION: "ubuntu", KEYBOARD: "pc105-pl", PATH: "/usr/bin", TERM_PROGRAM: "some-terminal" })).toEqual([]);
  });

  it("knows each line of a value of several lines", () => {
    const secrets = knownSecrets({ SIGNING_KEY: "first-made-up\nsecond-made-up" });
    expect(redact("one: second-made-up\ntwo: first-made-up", secrets)).toBe("one: [redacted]\ntwo: [redacted]");
  });

  it("knows the whole password of an address, also with a slash or an at sign in it", () => {
    for (const password of ["pa/ss-word", "p@ss-word"]) expect(knownSecrets({ DATABASE_URL: ["postgres://u:", "@db.example/x"].join(password) })).toContain(password);
  });

  // Whatever the check of a brief takes for a credential does not get into a log, however it is written.
  it.each(CREDENTIAL_SAMPLES)("takes out what a brief is refused for: %s", (_name, text, secret) => {
    // A value can stand two lines below its label, so the line right after it may go, too.
    const clean = redact(`before\n${text}\nnext\nafter`, []);
    expect(clean.toLowerCase()).not.toContain(secret.toLowerCase());
    expect(clean).toMatch(/^before\n[\s\S]*\nafter$/);
  });

  it("takes out a whole list of passwords, also when its first one is known, and stops where the list ends", () => {
    const [first, second, third] = ["Zima", "Lato", "Jesien"].map((season) => `${season}2026!`) as [string, string, string];
    for (const list of [`- a: ${first}\n- b: ${second}\n- c: ${third}`, `a: ${first}\nb: ${second}\nc: ${third}`, `${first}\n${second}\n${third}`]) {
      const clean = "[redacted]\n[redacted]\n[redacted]\n[redacted]";
      for (const secrets of [[], [first], [second]]) expect(redact(`Hasła:\n${list}\nbuilt in 3 s\n- b: c`, secrets)).toBe(`${clean}\nbuilt in 3 s\n- b: c`);
      expect(redact(`Hasła:\n\n${list}\n\nerror: none`, [])).toBe(`[redacted]\n${clean}\n\nerror: none`);
    }
  });

  it("takes out an indented list only up to its end, whatever the output says below it", () => {
    const page = (label: string, button: string): string => `    Received string:    "\n      ${label}\n      ${button}\n    "`;
    const rest = [
      "    Timeout: 5000ms", "", "    Call log:", "      - waiting for locator('form')", "", "    > 14 |   await expect(form).toHaveText(\"x\");",
      "        at /home/jan/p/tests/pages.spec.ts:14:38", "", "  1 failed", "  Error: 3 pages have broken links: /kontakt/ -> /oferta/",
    ].join("\n");
    for (const [label, button] of [["Password:", "Submit"], ["Hasło:", "Zaloguj"]] as const) {
      expect(redact(`${page(label, button)}\n${rest}`, [])).toBe(`    Received string:    "\n[redacted]\n[redacted]\n[redacted]\n${rest}`);
    }
    expect(redact(`Hasła:\n  - ${["Zima", "2026!"].join("")}\n  - jan\n  - ola\n- 1 failed`, [])).toBe("[redacted]\n[redacted]\n[redacted]\n[redacted]\n- 1 failed");
    // Indented below the label: up to an empty line, or to one that is indented less than the first entry.
    const list = `Hasła:\n    jan\n    ${["Zima", "2026!"].join("")}\n      FTP\n    ola`;
    for (const end of ["\n    at x (a.ts:1:2)", "  /kontakt/ is broken", "\n    - 1 failed"]) {
      expect(redact(`${list}\n${end}\n    cause`, [])).toBe(`${Array(5).fill("[redacted]").join("\n")}\n${end}\n    cause`);
    }
  });

  it("takes out a list that begins beside its label only where the next lines look the same", () => {
    const [first, second] = ["Zima", "Lato"].map((season) => `${season}2026!`) as [string, string];
    expect(redact(`Passwords: jan: ${first}\nola: ${second}\nbuilt in 3 s\nerror: x`, [])).toBe("[redacted]\n[redacted]\nbuilt in 3 s\nerror: x");
    expect(redact(`Passwords: ${first}\nerror: x`, [])).toBe("Passwords: [redacted]\nerror: x");
    expect(redact(`Passwords: jan: ${first}\n\nerror: x`, [])).toBe("Passwords: [redacted]\n\nerror: x");
    expect(redact(`Passwords: jan: ${first}\nbuilt in 3 s\nerror: x`, [])).toBe("Passwords: [redacted]\nbuilt in 3 s\nerror: x");
    expect(redact(`${["Password", first].join(": ")}\nerror: x`, [])).toBe("Password: [redacted]\nerror: x");
    const json = (name: string, value: unknown): string => JSON.stringify({ [name]: value, port: 1 }, null, 2);
    for (const value of [[first, second], { jan: first, ola: second }]) {
      expect(redact(json("passwords", value), [])).toBe(`{\n[redacted]\n[redacted]\n[redacted]\n  ${Array.isArray(value) ? "]" : "}"},\n  "port": 1\n}`);
    }
  });

  it.each(["Passwords", "Passphrases", "Passcodes", "Hasła", "Keys", "Klucze", "Tokens", "Secrets", "Credentials", "Creds", "Dane logowania", "Dane do logowania", "Dane dostępowe", "Dostępy", "Loginy", "Logins"])(
    "takes out the whole list that begins beside the label %j",
    (label) => expect(redact(`${label}: jan / ${["Zima", "2026!"].join("")}\nola / ${["Lato", "2026!"].join("")}\nbuilt in 3 s`, [])).toBe("[redacted]\n[redacted]\nbuilt in 3 s"),
  );

  it("takes out every password of a table", () => {
    expect(redact("Service\tPassword\nFTP\tZima2026!\nWWW\tLato2026!\n\nend", [])).toBe("Service\tPassword\n[redacted]\n[redacted]\n\nend");
  });

  it.each<[string, string]>([
    [["postgres://u:p@ss-word1", "db.example/x is down"].join("@"), "postgres://[redacted]@db.example/x is down"],
    [["postgres://u:pa/ss-word1", "db.example/x"].join("@"), "postgres://[redacted]@db.example/x"],
    [["https://made-up", "github.com/a/b?x=1"].join(":@"), "https://[redacted]@github.com/a/b?x=1"],
    [["DB_PASS", "hunter2222 is wrong"].join("="), "DB_PASS=[redacted] is wrong"],
    [["DB_PWD", "hunter2222"].join("="), "DB_PWD=[redacted]"],
    [["ENCRYPTION_KEY", "hunter2222"].join("="), "ENCRYPTION_KEY=[redacted]"],
    [["SMTP_CREDENTIALS", "hunter2222"].join("="), "SMTP_CREDENTIALS=[redacted]"],
    [["PASSWORD", "'my long 1secret value' exit"].join("="), "PASSWORD=[redacted] exit"],
    [["passphrase", "correct horse battery"].join(": "), "passphrase: [redacted]"],
    [`{"password":"a\\"b c","port":1}`, `{"password":[redacted],"port":1}`],
    ["Authorization: Digest-Like abc123, next", "Authorization: [redacted], next"],
    [["login/password", "hunter2222"].join(": "), "login/password: [redacted]"],
    [["/api/password", "hunter2222"].join("="), "/api/password=[redacted]"],
    [["token", "a1b2c3d4"].join(": "), "token: [redacted]"],
    [["token", "abcdefghijklmnopqrst"].join(": "), "token: [redacted]"],
    [["token", "abcdefgh"].join("="), "token=[redacted]"],
    [["token", "abcdefgh"].join(":"), "token:[redacted]"],
    [["//registry.example/:_auth", "bWFkZXVwOnZhbHVl"].join("="), "//registry.example/:_auth=[redacted]"],
    [["Proxy-Authorization", "Digest-Like abc123, next"].join(": "), "Proxy-Authorization: [redacted], next"],
    [["mysql -u root --password", "hunter2222"].join("="), "mysql -u root --password=[redacted]"],
    ["curl -u user:hunter2222 https://x.example", "[redacted]"],
    ["sshpass -p hunter2222 ssh x", "[redacted]"],
    [`{"password":"abc123xyz","port":1} refused: port 1 is in use`, `{"password":[redacted],"port":1} refused: port 1 is in use`],
    [["login(password", "'abc 123') failed: port 1 is in use"].join("="), "login(password=[redacted]) failed: port 1 is in use"],
  ])("leaves what stands around a secret whose end is known, also when it is redacted again: %j", (text, clean) => {
    expect(redact(text, [])).toBe(clean);
    expect(redact(clean, [])).toBe(clean);
  });

  it("takes out what follows directly after a known value in a password", () => {
    expect(redact(["password", "made-up-value-long"].join("="), ["made-up-value"])).toBe("password=[redacted]");
  });

  it("leaves what follows a message that only mentions the first line of a private key", () => {
    const [begin, end] = ["BEGIN", "END"].map((word) => `-----${word} ${"PRIVATE"} KEY-----`) as [string, string];
    const rest = "  at load (src/key.ts:3:1)\nnpm error code 1\nTS2304: cannot find name x";
    expect(redact(`Error: the key must begin with "${begin}"\n${rest}`, [])).toBe(`Error: the key must begin with "[redacted]"\n${rest}`);
    const body = ["QUJDx1y2".repeat(8), "QUJDx1y2".repeat(3)];
    for (const lines of [body, body.map((line) => `  ${line}`)]) expect(redact([begin, ...lines, "", rest].join("\n"), [])).toBe(`[redacted]\n\n${rest}`);
    expect(redact(`"${[begin, ...body].join("\\n")}`, [])).toBe('"[redacted]');
    expect(redact(`must begin with "${begin}"\n${rest}\n${[begin, ...body, end].join("\n")}\nb`, [])).toBe(`must begin with "[redacted]"\n${rest}\n[redacted]\nb`);
  });

  it("takes out the lines of a private key without its end, also behind a number or a time and in strings", () => {
    const [begin, line, last] = [`-----BEGIN ${"PRIVATE"} KEY-----`, "QUJDx1y2".repeat(8), "QUJDx1y2".repeat(3)];
    const rest = "UnhandledPromiseRejection: x\n    at Object.loadPrivateKeyFromFile (a.js)";
    const frame = [`  2 | const key = \`${begin}`, `  3 | ${line}`, `> 4 | ${line}`, "    |     ^", `  5 | ${last}\`;`, "  6 | const x = 1;"].join("\n");
    expect(redact(`${frame}\n${rest}`, [])).toBe(`  2 | const key = \`[redacted]\`;\n  6 | const x = 1;\n${rest}`);
    for (const time of ["2026-12-23T07:00:00.123Z ", "2026-12-23 07:00:00,123 ", "[07:00:00] "]) {
      expect(redact([begin, line, last, "error: x"].map((text) => time + text).join("\n"), [])).toBe(`${time}[redacted]\n${time}error: x`);
    }
    expect(redact(`const key = "${begin}\\n" +\n  "${line}\\n" +\n  "${last}\\n";\n${rest}`, [])).toBe(`const key = "[redacted]";\n${rest}`);
    // Something else in the same line, after more characters than a word or a path has.
    expect(redact(`${begin}\n${line} (cut)\n${rest}`, [])).toBe(`[redacted] (cut)\n${rest}`);
    expect(redact(`${begin}\n${rest}`, [])).toBe(`[redacted]\n${rest}`);
  });

  it.each([" ", " RSA ", " OPENSSH ", " PGP "])("takes out a private key of the kind %j, whole or without its beginning", (kind) => {
    const end = kind === " PGP " ? " BLOCK-----" : "-----";
    const body = [...Array<string>(3).fill("QUJDx1y2".repeat(9).slice(0, kind === " OPENSSH " ? 70 : 64)), "QUJDx1y2"];
    const key = [`-----BEGIN${kind}${"PRIVATE"} KEY${end}`, ...body, `-----END${kind}${"PRIVATE"} KEY${end}`];
    expect(redact(["a", ...key, "b"].join("\n"), [])).toBe("a\n[redacted]\nb");
    for (const cut of [key.slice(1), key.slice(2), key.slice(1, 3)]) {
      for (const before of ["", "    ", "\t", "  | ", "> ", "npm error ", "npm ERR!   ", "  12 | ", "> 3 | ", "[07:00:00] ", "2026-12-23T07:00:00.123Z "]) expect(redact([...cut.map((line) => before + line), "b"].join("\n"), []), before).not.toContain("QUJD");
    }
  });

  it.each([64, 70, 76])("takes out lines of %i characters of a key, but no checksum", (length) => {
    const line = "QUJDx1y2".repeat(10).slice(0, length);
    expect(redact(`a\n${line}\n  ${line}\nb`, [])).toBe("a\n[redacted]\n[redacted]\nb");
    expect(redact(`  ${"0a1b".repeat(16)}`, [])).toBe(`  ${"0a1b".repeat(16)}`);
  });

  it.each([
    TOKEN,
    `Authorization: Bearer ${"x1".repeat(9)}`,
    ["https://user:made-up", "registry.example/x"].join("@"),
    `//registry.npmjs.org/:_auth${"Token"}=made-up-value`,
    `STRIPE_SECRET_${"KEY"}="made-up-value"`,
    ["password", "made-up-value"].join(": "),
    `${["glp", "at-"].join("")}${"a1B2".repeat(5)}`,
    ["eyJhbGciOiJIUzI1NiJ9", "ab1".repeat(5), "cd2".repeat(5)].join("."),
    `-----BEGIN ${"PRIVATE"} KEY-----\n${"QUJD".repeat(16)}\n-----END ${"PRIVATE"} KEY-----`,
    `\n${"QUJD".repeat(16)}\n${"QUJD".repeat(16)}`,
  ])("takes the secret out of %j", (text) => {
    const clean = redact(`before ${text}\nafter`, []);
    expect(clean).toContain("[redacted]");
    expect(clean).not.toMatch(/made-up|x1x1|ab1ab1|cd2cd2|QUJDQUJD|a1B2a1B2/);
    expect(clean).toMatch(/^before[\s\S]*after$/);
  });

  it("takes no long time for a line without an end", () => {
    for (const part of ["a", "a.", "a\n", "QUJD\n", "token", "A_", "A_KEY", "https://", "://a:", "://a@", "password=\"", "password='\\", "login ", ",pwd\n", "authorization: ", `-----BEGIN A ${"PRIVATE"} KEY-----`, "\u001b[1", "\u001b]", "password= ", "sk-a", "eyJ", "bearer ", "/", "/a", "/token", "hasło1\n", "hasło:\n- a1!b\n", "hasła: a: b1!\n", "hasło:\n  a1!b\n", "- a1!\n\n", "  a\n a\n", "a.ts", "a.ts:1:2", "- a: b1!\n", "a / ", "npm error ", "1 ", "1 | ", "1 | QUJD\n", "1 1 1 QUJD", "1 a\n ~\n", "~", "npm error   a", `-----BEGIN A ${"PRIVATE"} KEY-----\n1 | ${"QUJD".repeat(5)}\n`]) {
      // Processor time, not the clock: on a busy machine the clock also counts the wait for other processes.
      const start = process.cpuUsage();
      redact(part.repeat(131_072 / part.length), []);
      const { user, system } = process.cpuUsage(start);
      // Under a second each; one that grew with the square of the length would take many seconds.
      expect((user + system) / 1000, part).toBeLessThan(2500);
    }
  }, 120_000);

  it("leaves the ordinary output of the tools as it is", () => {
    const hash = (name: string, form: "hex" | "base64"): string => createHash(name).update("x").digest(form);
    const text = [
      "src/pages/login.astro(12,3): error TS2304: Cannot find name 'password'.",
      "dist/_astro/Login.CkT9aB2x.js   4.51 kB | gzip: 2.10 kB",
      "  at Login (/tmp/nx-1a2b3c4d5e6f/home/Login.tsx:12:9)",
      "  at async file:///home/jan/p/node_modules/@astrojs/check/dist/index.js:12:3",
      "  at http://localhost:4321/@fs/home/jan/p/src/x.ts:3:1",
      "GET http://localhost:4321/login?next=/account 404",
      "GET http://[::1]:4321/@vite/client 404",
      "browserType.launch: Executable doesn't exist at /opt/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell",
      "browserType.launch: Failed to launch chromium because executable doesn't exist at /opt/pw-browsers/chromium_headless_shell-1200/chrome-linux/headless_shell",
      "[pid=123][err] /opt/pw-browsers/chromium_headless_shell-1243/chrome-linux/headless_shell: error while loading shared libraries: libnspr4.so",
      `npm error sha512-${hash("sha512", "base64")} integrity checksum failed`,
      "npm error 404 Not Found - GET https://registry.npmjs.org/@acme%2flogin - Not found",
      "npm error path /home/jan/nexora-projects/.nexora/tmp/1a2b3c4d5e6f/project/package.json",
      hash("sha1", "hex"),
      hash("sha256", "hex"),
      `${hash("sha256", "hex")}  dist/index.html`,
      "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON",
      "Missing environment variable STRIPE_KEY: set it in .env (see README.md)",
      "Each child in a list should have a unique \"key\" prop. Check the render method of `Login`.",
      "?? src/login/page2026.tsx",
      "/reset-password: broken link to /login-form",
      "link /account/password: 404 page not found",
      "http://localhost:4321/en/reset-password: 404",
      "  - /reset-password: 2 broken links",
      "SyntaxError: Unexpected token: name (x)",
      "SyntaxError: Unexpected token: operator (>)",
      "SyntaxError: Unexpected token: heading2",
      "design-tokens: compiled in 3 ms",
      "src/lib/password.ts(12,3): error TS2304: Cannot find name 'x'.",
      "src/lib/password.ts:12:3 - error TS2322: Type 'string' is not assignable to type 'number'.",
      "src/components/Password.astro:12:3 - error ts(2322): Type x",
      "src/api_key.ts:12:3 - error TS2304: Cannot find name 'x'.",
      "    at reset (/p/src/lib/password.ts:12:3)",
      "  1) [chromium] › tests/password.spec.ts:12:3 › reset › sends a mail",
      "file:///home/jan/p/src/password.mjs:12",
      "dist/_astro/password.CkT9aB2x.js   4.51 kB | gzip: 2.10 kB",
    ].join("\n");
    expect(redact(text, [])).toBe(text);
  });

  it("leaves the errors of 'astro check' below a line with the word password, and the list that such a frame shows goes", () => {
    const errors = [
      "src/form.ts:8:3 - error ts(2322): Type 'number' is not assignable to type 'string'.", "", "8   password:", "    ~~~~~~~~",
      "src/form.ts:3:3 - error ts(2322): Type '{ a: number; }' is not assignable to type 'string'.", "", "3   password: {", "    ~~~~~~~~", "",
      "src/form.ts:12:3 - error ts(2322): Type 'number' is not assignable to type 'string'.", "", "12   password:", "     ~~~~~~~~", "",
      "src/total.ts:1:22 - error ts(2304): Cannot find name 'countOf'.", "", "1 export const total = countOf(3);", "                       ~~~~~~~", "", "Result (2 files): ", "- 4 errors",
    ].join("\n");
    expect(redact(errors, [])).toBe(errors);
    const list = ["3   passwords: [", "    ~~~~~~~~~~~~", `4     "${["Zima", "2026!"].join("")}",`, "  ~~~~~~~~~~~~~~", `5     "${["Lato", "2026!"].join("")}",`].join("\n");
    expect(redact(`${list}\n\nerror: x`, [])).toBe(`${Array(5).fill("[redacted]").join("\n")}\n\nerror: x`);
  });

  it("leaves an ordinary error readable, and takes out colours and control characters", () => {
    const text = "\u001b]8;;x\u0007\u001b[31mError\u001b[0m: Cannot find module './token-list.js' at src/pages/index.astro:12:3\u0007\r\nexit 1";
    expect(redact(text, [])).toBe("Error: Cannot find module './token-list.js' at src/pages/index.astro:12:3\nexit 1");
  });
});

describe("running a program", { timeout: 60_000 }, () => {
  const run = (file: string, args: string[], options: Partial<ChildOptions> = {}) =>
    runChild(file, args, { cwd: project, env: childEnvironment({ folder, source: {}, home: base, network: false }), timeoutMs: 50_000, ...options });
  const sh = (script: string, options: Partial<ChildOptions> = {}) => run("/bin/sh", ["-c", script], options);
  /** False for a zombie, too: it is dead, only nobody has asked for its exit code. */
  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return !existsSync("/proc/self") || !/^State:\s+[ZX]/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
    } catch {
      return false;
    }
  };
  const gone = async (): Promise<boolean> => {
    const pids = readFileSync(join(project, "pids"), "utf8").trim().split(/\s+/).map(Number);
    expect(pids.every((pid) => pid > 0)).toBe(true);
    for (let i = 0; i < 1000 && pids.some(alive); i += 1) await delay(10);
    return !pids.some(alive);
  };
  /** Starts another program, and both do not listen to SIGTERM. */
  const DEAF = `trap '' TERM; (trap '' TERM; exec sleep 600) & echo $$ $! > pids.tmp; mv pids.tmp pids; wait`;

  it("reports the exit code and both streams, and gives it its input", async () => {
    expect(await sh("cat; echo err >&2; exit 3", { input: "in\n" })).toMatchObject({ ok: false, reason: "exit", exitCode: 3, output: "in\nerr\n" });
    expect(await sh("exit 0", { input: "x".repeat(1_000_000) })).toMatchObject({ ok: true, exitCode: 0, output: "" });
  });

  it("keeps the end of a long output", async () => {
    const { output } = await run("node", ["-e", 'for (let i = 0; i < 2e5; i++) console.log("line " + i); console.log("the end")'], { maxOutputBytes: 2000 });
    expect(output.length).toBeLessThan(2100);
    expect(output).toMatch(/^\[the beginning was left out\]\nline \d+\n[\s\S]*\nthe end\n$/);
    // Written at once: nothing follows after its beginning is dropped.
    const once = await run("node", ["-e", 'process.stdout.write("line\\n".repeat(600))'], { maxOutputBytes: 1000 });
    expect(once.output).toMatch(/^\[the beginning was left out\]\n(?:line\n)+$/);
  });

  it.each(["\n", " "])("does not show half a secret where the output was cut, before %j", async (end) => {
    const text = `${"x".repeat(500)}key=${TOKEN}${end}${"y".repeat(985)}`;
    const { output } = await run("node", ["-e", `process.stdout.write(${JSON.stringify(text)})`], { maxOutputBytes: 1000 });
    expect(output).not.toContain("B2a1");
  });

  /** Runs a program that prints what the expression gives; the sizes are those of a real run. */
  const print = async (expression: string): Promise<string> => (await run("node", ["-e", `process.stdout.write(${expression})`])).output;

  it("keeps the end of a long last line, and what stands before it", async () => {
    const report = await print('JSON.stringify({ failed: ["x".repeat(200000)], error: "the reason" }) + "\\n"');
    expect(report).toMatch(/x\n\[a part of this line was left out\]\nx+"\],"error":"the reason"\}\n$/);
    for (const length of [70_000, 1_000_000]) {
      const output = await print(`"Error: the reason\\n" + "y ".repeat(${length / 2}) + "the end\\n"`);
      expect(output).toMatch(/^Error: the reason\n(?:y )+y?\n\[a part of this line was left out\]\n[y ]+the end\n$/);
      expect(output.length).toBeLessThan(65_536);
    }
  });

  it("keeps the end of many long lines", async () => {
    const output = await print('"first\\n" + ("z ".repeat(20000) + "\\n").repeat(9) + "the end\\n"');
    expect(output).toMatch(/^\[the beginning was left out\]\nz? ?z /);
    expect(output).toMatch(/z \nthe end\n$/);
    expect(output.length).toBeLessThan(65_600);
    // Its beginning stays marked as left out, also when the last line alone fits once its middle is gone.
    expect(await print('"first\\n" + ("z ".repeat(20000) + "\\n").repeat(9) + "y ".repeat(500000)')).toMatch(/^\[the beginning was left out\]\nz? ?z /);
  });

  it("does not show half a secret where the middle of a line or its beginning was left out", async () => {
    // At each step the cut stands at another place of the token, and once below a label whose value may be on the next two lines.
    const filled = (length: number): string => "x ".repeat(length).slice(0, length);
    const lines = `${filled(999)}\n`.repeat(55);
    for (let shift = 3; shift < TOKEN.length; shift += 9) {
      const middle = `${filled(8192 - shift - 1)} ${TOKEN} ${filled(100_000)} ${TOKEN} ${filled(16_384 - TOKEN.length + shift - 2)}\n`;
      const beginning = `${TOKEN} ${filled(65_536 + shift - TOKEN.length - 2 - lines.length)}\n${lines}`;
      const part = "[a part of this line was left out]";
      for (const [text, note] of [[middle, part], [`Hasło:\n${["Zima", "2026!"].join("")}${middle.slice(9)}`, part], [beginning, "[the beginning was left out]"]] as const) {
        writeFileSync(join(project, "text"), text);
        const output = await print('require("node:fs").readFileSync("text")');
        expect(output.includes(note)).toBe(true);
        expect(output).not.toMatch(/a1B2|B2a1/);
      }
    }
  });

  it("does not hold more of an output than it needs", async () => {
    const concat = vi.spyOn(Buffer, "concat");
    await print('"line\\n".repeat(4000000)');
    const longest = Math.max(...concat.mock.results.map(({ value }) => (value as Buffer).length));
    concat.mockRestore();
    // Twice the limit and one piece of the output.
    expect(longest).toBeGreaterThan(65_536);
    expect(longest).toBeLessThan(4 * 65_536);
  });

  it("takes a program that ends well when it is stopped for no success", async () => {
    const result = await sh("trap 'exit 0' TERM; sleep 600 & wait", { timeoutMs: 1000 });
    expect(result).toMatchObject({ ok: false, reason: "timeout", exitCode: 0 });
  });

  it("ends a program that does not listen, and what it started, after the time limit", async () => {
    const result = await sh(DEAF, { timeoutMs: 1500, graceMs: 200 });
    expect(result).toMatchObject({ ok: false, reason: "timeout" });
    expect(result.durationMs).toBeLessThan(40_000);
    expect(await gone()).toBe(true);
  });

  /** Ends at once when it is asked to; what it started needs a moment for a program in a group of its own, as a test harness with a browser does. */
  const HARNESS = `
    const { spawn } = require("node:child_process"); const fs = require("node:fs");
    if (process.argv[2] === "harness") {
      const browser = spawn("sleep", ["600"], { detached: true, stdio: "ignore" });
      process.on("SIGTERM", () => setTimeout(() => { process.kill(-browser.pid, "SIGKILL"); console.log("cleaned up"); process.exit(1); }, 300));
      fs.writeFileSync("pids.tmp", String(browser.pid)); fs.renameSync("pids.tmp", "pids");
    } else spawn(process.execPath, [__filename, "harness"], { stdio: "inherit" });
    setInterval(() => {}, 1000);`;

  it.each(["timeout", "stopped"])("gives what a program started its grace time, although the program itself ends first: %s", async (reason) => {
    writeFileSync(join(project, "harness.cjs"), HARNESS);
    const controller = new AbortController();
    const running = run("node", ["harness.cjs"], { signal: controller.signal, graceMs: 20_000, ...(reason === "timeout" && { timeoutMs: 4000 }) });
    while (!existsSync(join(project, "pids"))) await delay(10);
    if (reason === "stopped") controller.abort();
    const result = await running;
    const ended = await Promise.race([gone(), delay(1000, false)]);
    if (!ended) process.kill(Number(readFileSync(join(project, "pids"), "utf8")), "SIGKILL");
    expect([result.reason, result.output, ended]).toEqual([reason, "cleaned up\n", true]);
    // It does not wait for the rest of the grace time.
    expect(result.durationMs).toBeLessThan(19_000);
  });

  it("ends what does not listen when the grace time is over, although the program itself ended first", async () => {
    const script = `(trap '' TERM; exec sleep 600) & echo $! > pids.tmp; mv pids.tmp pids; wait`;
    const result = await sh(script, { timeoutMs: 1000, graceMs: 300 });
    expect(result).toMatchObject({ reason: "timeout", signal: "SIGTERM" });
    expect(result.durationMs).toBeGreaterThanOrEqual(1290);
    expect(await gone()).toBe(true);
  });

  it("does the same when it is stopped, and at once when it already is", async () => {
    const controller = new AbortController();
    const running = sh(DEAF, { signal: controller.signal, graceMs: 200 });
    while (!existsSync(join(project, "pids"))) await delay(10);
    controller.abort();
    expect(await running).toMatchObject({ ok: false, reason: "stopped" });
    expect(await gone()).toBe(true);
    expect(await sh("sleep 600", { signal: AbortSignal.abort() })).toMatchObject({ ok: false, reason: "stopped" });
  });

  it.each(["stopped", "timeout"])("keeps the first reason when a stop and the time limit come one after the other: %s", async (first) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const controller = new AbortController();
      const running = sh(DEAF, { signal: controller.signal, graceMs: 300 });
      while (!existsSync(join(project, "pids"))) await delay(10);
      const steps = [() => controller.abort(), () => vi.advanceTimersByTime(50_000)];
      for (const step of first === "stopped" ? steps : steps.reverse()) step();
      expect(await running).toMatchObject({ ok: false, reason: first });
    } finally {
      vi.useRealTimers();
    }
    expect(await gone()).toBe(true);
  });

  it("leaves no listener on the signal once it has ended", async () => {
    const { signal } = new AbortController();
    await sh("exit 0", { signal });
    await run("no-such-program", [], { signal });
    expect(getEventListeners(signal, "abort")).toEqual([]);
  });

  it("says which signal ended a program, and that memory can be the reason", async () => {
    const [crashed, killed, failed] = [await sh("kill -SEGV $$"), await sh("kill -KILL $$"), await sh("exit 3")];
    expect(crashed).toMatchObject({ ok: false, reason: "exit", exitCode: null, signal: "SIGSEGV" });
    expect([crashed, killed, failed].map(howItEnded)).toEqual(["ended by SIGSEGV", "ended by SIGKILL, perhaps for lack of memory", "exit code 3"]);
    expect(howItEnded({ reason: "timeout", exitCode: null, signal: "SIGTERM" })).toBe("timeout");
  });

  it("ends a server that the finished program left running", async () => {
    expect(await sh("sleep 600 & echo $! > pids")).toMatchObject({ ok: true });
    expect(await gone()).toBe(true);
  });

  it("does not wait for a program that left the group and holds the output open", async () => {
    const script = 'const c = require("node:child_process").spawn("sleep", ["600"], { stdio: "inherit", detached: true }); require("node:fs").writeFileSync("pids", String(c.pid)); c.unref()';
    const pipes = (): number => process.getActiveResourcesInfo().filter((name) => name === "PipeWrap").length;
    const before = pipes();
    const result = await run("node", ["-e", script]);
    // Nor does it keep its own end of the output open: that would keep the engine from ending.
    for (let i = 0; i < 100 && pipes() > before; i += 1) await delay(10);
    const after = pipes();
    process.kill(Number(readFileSync(join(project, "pids"), "utf8")), "SIGKILL");
    expect(after).toBe(before);
    expect(result).toMatchObject({ ok: true });
    expect(result.durationMs).toBeLessThan(40_000);
  });

  it("says that a program could not be started", async () => {
    expect(await run("no-such-program", [])).toMatchObject({ ok: false, reason: "not-started", output: "no-such-program could not be started (ENOENT)" });
  });
});
