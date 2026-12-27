/** The programs of a project: their environment, their output and their end (ADR-0006). */
import { createHash } from "node:crypto";
import { getEventListeners } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { childEnvironment, findProgram, howItEnded, knownSecrets, makeRunFolder, redact, runChild } from "../src/generator/project/child.js";
import type { ChildOptions } from "../src/generator/project/child.js";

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
  TZ: "",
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

  it("keeps the language and the time zone of the user", () => {
    const local = { LANG: "pl_PL.UTF-8", LC_ALL: "C.UTF-8", LC_CTYPE: "pl_PL.UTF-8", TZ: "Europe/Warsaw" };
    expect(environment(false, { ...HOSTILE, ...local })).toMatchObject(local);
  });

  it("gives the proxy, the certificates, the mirror and the download cache to the install only", () => {
    const proxies = { https_proxy: PROXY, HTTP_PROXY: PROXY, http_proxy: PROXY, no_proxy: "internal.example" };
    const certificates = { SSL_CERT_FILE: "/etc/all.pem", SSL_CERT_DIR: "/etc/certs", npm_config_cafile: "/etc/mirror.pem" };
    const env = environment(true, { ...HOSTILE, ...certificates, ...proxies });
    expect(Object.keys(env).filter((name) => !(name in environment(false))).sort()).toEqual([
      "HTTPS_PROXY", "HTTP_PROXY", "NODE_EXTRA_CA_CERTS", "NO_PROXY", "SSL_CERT_DIR", "SSL_CERT_FILE", "http_proxy", "https_proxy", "no_proxy",
      "npm_config_cache", "npm_config_cafile", "npm_config_registry",
    ]);
    expect(env).toMatchObject({ ...certificates, ...proxies });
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
    // A link by a relative path would lead nowhere, and the shell would go on to the next folder without a word.
    for (const name of ["npm", "npx", "git"]) expect(isAbsolute(readlinkSync(join(own, "bin", name))), name).toBe(true);
    const script = 'for name in node npm npx git; do $name --version || exit 9; done; nx-tool 2>/dev/null && exit 8; exit 0';
    const env = childEnvironment({ folder: own, source: {}, home: base, network: false });
    const result = await runChild("/bin/sh", ["-c", script], { cwd: project, env, timeoutMs: 60_000 });
    expect(result).toMatchObject({ ok: true, output: expect.stringMatching(/^v\d+\.\d+\.\d+\n\d+\.\d+\.\d+\n\d+\.\d+\.\d+\ngit version .+\n$/) as string });
  }, 60_000);
});

describe("the programs of the engine", () => {
  const beside = dirname(process.execPath);

  /** A folder on the PATH with a program of that name. */
  const onPath = (name: string): string => {
    writeFileSync(join(base, name), "#!/bin/sh\n");
    chmodSync(join(base, name), 0o755);
    return base;
  };

  it.skipIf(!existsSync(join(beside, "npm")))("npm is the one next to node, not another one on the PATH: that may be of another version", () => {
    expect(findProgram("npm", { PATH: onPath("npm") })).toBe(join(beside, "npm"));
  });

  it("one that does not stand next to node comes from the PATH, before those of the system", () => {
    expect(findProgram("env", { PATH: onPath("env") })).toBe(join(base, "env"));
  });
});

describe("the secrets of the engine's environment", () => {
  it("are the values under a telling name and the password of an address, but no path and no short word", () => {
    const proxies = { BAD_PROXY: ["http://user:100%zz-odd", "proxy"].join("@"), HTTP_PROXY: ["worker:no-scheme-word", "proxy.example:3128"].join("@") };
    const secrets = knownSecrets({ ...HOSTILE, ...proxies, SSH_AUTH_SOCK: "/tmp/agent", TOKEN_KIND: "basic" });
    expect(secrets).toEqual(expect.arrayContaining([TOKEN, "made-up-npm-value", "p%40ss-word", "p@ss-word", "hunter22", "100%zz-odd", "no-scheme-word"]));
    expect(secrets).not.toContain("/tmp/agent");
    expect(secrets).not.toContain("basic");
    expect(redact("a made-up-npm-value b p@ss-word", secrets)).toBe("a [redacted] b [redacted]");
  });

  it("hold the user of an address only when no password stands beside it", () => {
    const user = ["jan", "kowalski"].join("-");
    for (const login of [user, `${user}:`]) expect(knownSecrets({ MIRROR_URL: ["https://", "@mirror.example"].join(login) }), login).toEqual([user]);
    const secrets = knownSecrets({ HTTPS_PROXY: ["http://", "@proxy.example:3128"].join(`${user}:made-up-word`), DATABASE_URL: ["postgres://postgres:", "@db/x"].join("made-up-word") });
    expect(redact(`/home/${user}/x.ts: postgres refused made-up-word`, secrets)).toBe(`/home/${user}/x.ts: postgres refused [redacted]`);
  });

  it("are taken out whole, also when one begins like a shorter one", () => {
    const secrets = knownSecrets({ A_TOKEN: "made-up-value", B_TOKEN: "made-up-value-long" });
    expect(redact("made-up-value-long made-up-value", secrets)).toBe("[redacted] [redacted]");
  });

  it.each([
    "ENCRYPTION_KEY", "STRIPE_KEY", "API_KEY", "GH_PAT", "SESSION_COOKIE", "JWT", "DB_PASS", "DB_PWD", "MYSQL_DSN", "SMTP_CREDENTIALS", "AWS_SECRET_ACCESS_KEY", "npm_config__auth",
    "SIGNING_PASSPHRASE", "PRIVATEKEY", "ACCESSKEY",
  ])(
    "hold the value of %s, also when it begins with a slash",
    (name) => {
      for (const value of ["made-up-value", "/made/Up+value=="]) expect(redact(`it is ${value}.`, knownSecrets({ [name]: value }))).toBe("it is [redacted].");
    },
  );

  it("hold no place of a secret and no ordinary setting", () => {
    const file = join(project, "key.pem");
    writeFileSync(file, "");
    expect(knownSecrets({ TLS_KEY: file, TOKEN_FILE: "/run/none/token", SECRET_PATH: "/run/none/secret", TOKEN_DIR: "/run/none", SSH_AUTH_SOCK: "/tmp/none", DESKTOP_SESSION: "ubuntu", KEYBOARD: "pc105-pl", PATH: "/usr/bin", TERM_PROGRAM: "some-terminal" })).toEqual([]);
  });

  it("hold each line of a value of several lines", () => {
    const secrets = knownSecrets({ SIGNING_KEY: "first-made-up\nsecond-made-up" });
    expect(redact("one: second-made-up\ntwo: first-made-up", secrets)).toBe("one: [redacted]\ntwo: [redacted]");
  });

  it("hold the whole password of an address, also with a slash or an at sign in it", () => {
    for (const password of ["pa/ss-word", "p@ss-word"]) expect(knownSecrets({ DATABASE_URL: ["postgres://u:", "@db.example/x"].join(password) })).toContain(password);
  });
});

it("the folder of a run is closed to other users: its home and its temporary files can hold anything", () => {
  for (const path of [folder, join(folder, "home"), join(folder, "tmp"), join(folder, "bin")]) expect(statSync(path).mode & 0o777, path).toBe(0o700);
});

describe("redaction", () => {
  const privateKey = (kind: string, ...body: string[]): string[] => [`-----BEGIN${kind}${"PRIVATE"} KEY-----`, ...body, `-----END${kind}${"PRIVATE"} KEY-----`];
  const BODY = ["QUJDx1y2".repeat(8), "QUJDx1y2".repeat(8), "QUJDx1y2"];

  it.each<[string, string]>([
    // The login of an address.
    [["postgres://u:p@ss-word1", "db.example/x is down"].join("@"), "postgres://[redacted]@db.example/x is down"],
    [["postgres://u:pa/ss-word1", "db.example/x"].join("@"), "postgres://[redacted]@db.example/x"],
    [["https://made-up", "github.com/a/b?x=1"].join(":@"), "https://[redacted]@github.com/a/b?x=1"],
    [["https://made-up", "github.com/a/b"].join("@"), "https://[redacted]@github.com/a/b"],
    [["postgres://u:p'ass-word1", "db.example/x"].join("@"), "postgres://[redacted]@db.example/x"],
    [["http://localhost:4321/a,https://u:hunter2222", "db.example/x"].join("@"), "http://localhost:4321/a,https://[redacted]@db.example/x"],
    // Known forms.
    [`it is ${TOKEN}, says npm`, "it is [redacted], says npm"],
    [`${["glp", "at-"].join("")}${"a1B2".repeat(5)}`, "[redacted]"],
    [["eyJhbGciOiJIUzI1NiJ9", "ab1".repeat(5), "cd2".repeat(5)].join("."), "[redacted]"],
    [`curl -H "Authorization: Bearer ${"x1".repeat(9)}" failed`, 'curl -H "Authorization: [redacted]" failed'],
    [["a", ...privateKey(" ", ...BODY), "b"].join("\n"), "a\n[redacted]\nb"],
    [["a", ...privateKey(" RSA ", ...BODY).map((line, at) => `  ${at + 2} | ${line}`), "b"].join("\n"), "a\n  2 | [redacted]\nb"],
    [`"${privateKey(" OPENSSH ", ...BODY).join("\\n")}"`, '"[redacted]"'],
    [[...privateKey(" ", ...BODY).slice(0, 3), "error: x"].join("\n"), "[redacted]\nerror: x"],
    [[...privateKey(" ", ...BODY).slice(0, 3), "error: x", ...privateKey(" ", ...BODY)].join("\n"), "[redacted]\nerror: x\n[redacted]"],
    [privateKey(" PGP ", "", ...BODY).join("\n").replaceAll("KEY-", "KEY BLOCK-"), "[redacted]"],
    // Behind a telling name: up to where the value ends.
    [["DB_PASS", "hunter2222 is wrong"].join("="), "DB_PASS=[redacted] is wrong"],
    [["DB_PWD", "hunter2222"].join("="), "DB_PWD=[redacted]"],
    [["ENCRYPTION_KEY", "hunter2222"].join("="), "ENCRYPTION_KEY=[redacted]"],
    [["SMTP_CREDENTIALS", "hunter2222"].join("="), "SMTP_CREDENTIALS=[redacted]"],
    [["STRIPE_SECRET_KEY", '"made-up-value" is wrong'].join("="), "STRIPE_SECRET_KEY=[redacted] is wrong"],
    [["client_secret", "swordfish"].join(": "), "client_secret: [redacted]"],
    [["privateKey", "swordfish"].join(": "), "privateKey: [redacted]"],
    [["accessKey", "swordfish"].join("="), "accessKey=[redacted]"],
    [["GH_PAT", "swordfish"].join("="), "GH_PAT=[redacted]"],
    // Aligned settings.
    [["DB_PASSWORD", "hunter2222"].join("      = "), "DB_PASSWORD      = [redacted]"],
    [["password", "hunter2222"].join(":     "), "password:     [redacted]"],
    [["token", "abcdefgh"].join(" =        "), "token =        [redacted]"],
    [["SENTRY_DSN", "swordfish"].join("="), "SENTRY_DSN=[redacted]"],
    // The type of a constant stays, its value goes; one that is no type is a part of the value.
    [["const apiKey: string", '"Zk3q9XvT7m";'].join(" = "), "const apiKey: string = [redacted];"],
    [["const authToken: string | undefined", "'swordfish'"].join(" = "), "const authToken: string | undefined = [redacted]"],
    [["let password: Password | string | null", '"a b"; // x'].join(" = "), "let password: Password | string | null = [redacted]; // x"],
    [["client_secret", "a1b2c3=d4e5f6g7"].join(": "), "client_secret: [redacted]"],
    [["//registry.npmjs.org/:_authToken", "made-up-value"].join("="), "//registry.npmjs.org/:_authToken=[redacted]"],
    [["//registry.example/:_auth", "bWFkZXVwOnZhbHVl"].join("="), "//registry.example/:_auth=[redacted]"],
    [["aws_credentials", `${["AK", "IA"].join("")}${"A1B2".repeat(4)}:made-up-value`].join("="), "aws_credentials=[redacted]"],
    [["SESSION_COOKIE", "hunter2222"].join("="), "SESSION_COOKIE=[redacted]"],
    [["JWT", "hunter2222"].join("="), "JWT=[redacted]"],
    [[`${"x".repeat(70)}_password`, "hunter2222"].join("="), `${"x".repeat(70)}_password=[redacted]`],
    [["secret", "abc'def\"ghi is wrong"].join("="), "secret=[redacted] is wrong"],
    [["token", "a1b2c3d4"].join(": "), "token: [redacted]"],
    [["token", "abcdefghijklmnopqrst"].join(": "), "token: [redacted]"],
    [["token", "abcdefgh"].join("="), "token=[redacted]"],
    [["PASSWORD", "'my long 1secret value' exit"].join("="), "PASSWORD=[redacted] exit"],
    [`{"password":"a\\"b c","port":1} refused: port 1 is in use`, `{"password":[redacted],"port":1} refused: port 1 is in use`],
    [["login(password", "'abc 123') failed: port 1 is in use"].join("="), "login(password=[redacted]) failed: port 1 is in use"],
    [["/api/password", "hunter2222"].join("="), "/api/password=[redacted]"],
    [["https://x.example/reset?password", "hunter2222"].join("="), "https://x.example/reset?password=[redacted]"],
    [["config/app.yml:api_key", "hunter2222"].join(": "), "config/app.yml:api_key: [redacted]"],
    [["API_KEY", '"cut-off-here\nerror: x'].join("="), "API_KEY=[redacted]\nerror: x"],
    // They only begin like a type, or stand where no type can.
    [["password", "string-of-made-up-words"].join(": "), "password: [redacted]"],
    [["password", "null and void 7"].join(": "), "password: [redacted]"],
    [["password", "string"].join("="), "password=[redacted]"],
    // The rest of the line, where the end of the value is not clear, but nothing of the next one.
    [["password", '"cut off here\nerror: x'].join("="), "password=[redacted]\nerror: x"],
    [["mysql -u root --password", "hunter2222 -h db"].join("="), "mysql -u root --password=[redacted]"],
    [["passphrase", "correct horse battery\nerror: x"].join(": "), "passphrase: [redacted]\nerror: x"],
    [["Proxy-Authorization", "Digest-Like abc123, next"].join(": "), "Proxy-Authorization: [redacted]"],
  ])("takes out what is secret and leaves the rest, also when it is redacted again: %j", (text, clean) => {
    expect(redact(text, [])).toBe(clean);
    expect(redact(clean, [])).toBe(clean);
  });

  it("takes no long time for a line without an end", () => {
    const parts = [
      "a", "a.", "a\n", "/", "/a", "token", "token:", "/token: ", "A_", "A_KEY", "https://", "://a:", "://a@", "password=\"", "password='\\", "password= ", "password:\n", "authorization: ",
      `-----BEGIN A ${"PRIVATE"} KEY-----`, "QUJD", "QUJD\n", "\u001b[1", "\u001b]", "sk-a", "eyJ", "bearer ",
    ];
    for (const part of [...parts, `-----BEGIN A ${"PRIVATE"} KEY-----\n${"QUJD".repeat(16)}\n`]) {
      // Processor time, not the clock: on a busy machine the clock also counts the wait for other processes.
      const start = process.cpuUsage();
      redact(part.repeat(131_072 / part.length), []);
      const { user, system } = process.cpuUsage(start);
      // Under a second each; one that grew with the square of the length would take many seconds.
      expect((user + system) / 1000, part).toBeLessThan(2500);
    }
  }, 120_000);

  it("leaves the ordinary output of the tools and of the harness as it is", () => {
    const hash = (name: string, form: "hex" | "base64"): string => createHash(name).update("x").digest(form);
    const text = [
      // The harness of a generated project: a line for each check, and what its checks say about a page or a link.
      "passed  build (8431 ms)",
      "failed  links (12 ms)",
      "        /login/: /kontakt/ (answered with status 404)",
      "        /login/: /oferta/#cennik-2026 (no element of the page has this id)",
      "        /token/: /kontakt2024/ (answered with status 404)",
      "        /reset-password: /missing/ (answered with status 404)",
      "        /reset-password: /panel2026/ (sent on to /account/password: answered with status 404)",
      "        /haslo/: http://localhost:4321/password (no answer within 30 s)",
      "        /token/: http://localhost:4321/ (an address of this computer, which no visitor can open)",
      "        /password/: /secret/ (no answer (Error: connect ECONNREFUSED 127.0.0.1:4321))",
      "        Not opened: https://example.com/reset-password",
      "        /: https://example.com?mail=office@example.com (answered with status 404)",
      "failed  responsive (90 ms)",
      '        /login/ at 375 px: 120 px too wide (<table class="w-[600px] mt-4">)',
      "        /reset-password at 375 px: 120 px too wide (<form class=\"password-form\">)",
      '        /reset-password: no <meta name="viewport"> with width=device-width, so a phone shows it as wide as on a desktop',
      "        /reset-password: could not be measured (TimeoutError: page.goto: Timeout 30000ms exceeded.)",
      "skipped responsive (0 ms)",
      "        Needs: build",
      "failed  design (1100 ms)",
      '        /login/: class "password-form" in the HTML :: no rule has it; correct the name, or declare its value in the design system',
      "        /reset-password: .password-form { background-color: #fe0102 } :: #fe0102 is not taken from the design system; use a token, or declare one",
      "        /token/: .p-[13px] { padding: 13px } :: 13px is not taken from the design system; use a token, or declare one",
      "        /login/: <input> shows rgb(223, 217, 219) on rgb(255, 255, 255) :: a contrast of 1.39:1 is too low to read; it takes 4.5:1",
      "        /login/: .bg-(--color-password) { background-color: var(--color-password) } :: --color-password is declared nowhere; correct the name, or declare it",
      "Error: Missing environment variables: CONTENT_TOKEN, SMTP_PASSWORD. Set them in .env, see .env.example.",
      // The tools.
      "src/pages/login.astro(12,3): error TS2304: Cannot find name 'password'.",
      "Property 'password' is missing in type '{ login: string; }' but required in type '{ login: string; password: string; }'.",
      // In two parts: the policy check of this repository takes it for a password.
      ["a.ts:6:7 - error TS2322: Type '{ password", "FormDataEntryValue | null; login: number; }' is not assignable to type 'Login'."].join(": "),
      "Property 'login' is missing in type '{ password: number; authorization: boolean; }' but required in type '{ apiKey: string; }'.",
      "Type '(password: string, clientSecret: unknown) => void' is not assignable to type '{ token: undefined }'.",
      "src/lib/password.ts(12,3): error TS2304: Cannot find name 'x'.",
      "src/lib/password.ts:12:3 - error TS2322: Type 'string' is not assignable to type 'number'.",
      "src/api_key.ts:12:3 - error TS2304: Cannot find name 'x'.",
      "8   password:",
      "    ~~~~~~~~",
      "12  if (password === repeated && token => token) {",
      "    at reset (/p/src/lib/password.ts:12:3)",
      "  1) [chromium] › tests/password.spec.ts:12:3 › reset › sends a mail",
      "dist/_astro/password.CkT9aB2x.js   4.51 kB | gzip: 2.10 kB",
      "GET http://localhost:4321/login?next=/account 404",
      "GET http://localhost:4321/@fs/home/jan/p/src/x.ts 404",
      "GET http://[::1]:4321/@vite/client 404",
      '{"url":"https://example.com","name":"@astrojs/check","mail":"a:b@example.com"}',
      "{'url':'https://example.com','mail':'a@b.example'}",
      "browserType.launch: Executable doesn't exist at /opt/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell",
      `npm error sha512-${hash("sha512", "base64")} integrity checksum failed`,
      "npm error 404 Not Found - GET https://registry.npmjs.org/@acme%2flogin - Not found",
      `${hash("sha256", "hex")}  dist/index.html`,
      "Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON",
      "SyntaxError: Unexpected token: name (x)",
      "SyntaxError: Unexpected token: heading2",
      "design-tokens: compiled in 3 ms",
      "Missing environment variable STRIPE_KEY: set it in .env (see README.md)",
      "Each child in a list should have a unique \"key\" prop. Check the render method of `Login`.",
      "/reset-password: broken link to /login-form",
      "link /account/password: 404 page not found",
      "BASE_PATH=/oferta/2026",
      "password: undefined",
      "password: ok",
      'password: "", login: "jan"',
      "secret=null",
      "persist-credentials: false, fetch-depth: 1",
      "JsonWebTokenError: jwt: malformed",
      "http://localhost:4321/en/reset-password: 404",
    ].join("\n");
    expect(redact(text, [])).toBe(text);
  });

  it("takes out colours and control characters", () => {
    const text = "\u001b]8;;x\u0007\u001b[31mError\u001b[0m\u001b]8;;\u001b\\: Cannot find module './token-list.js' at src/pages/index.astro:12:3\u0007\r\nexit 1";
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
    const text = `${"x".repeat(500)} ${TOKEN}${end}${"y".repeat(985)}`;
    const { output } = await run("node", ["-e", `process.stdout.write(${JSON.stringify(text)})`], { maxOutputBytes: 1000 });
    expect(output).not.toMatch(/a1B2|B2a1/);
  });

  /** Runs a program that prints what the expression gives; the sizes are those of a real run. */
  const print = async (expression: string): Promise<string> => (await run("node", ["-e", `process.stdout.write(${expression})`])).output;

  // Of the second one only the end is kept, which is longer than any limit of the pattern for a whole key.
  it.each([[26, 9214], [2000, 100]])("does not show the rest of a private key of %i lines where the output was cut", async (length, after) => {
    const key = `["-----BEGIN", "-----END"].map((line) => line + " PRIVATE" + " KEY-----\\n").join(("QUJDx1y2".repeat(8) + "\\n").repeat(${length}))`;
    const output = await print(`"m".repeat(100000) + "\\n" + ${key} + "a line\\n".repeat(${after})`);
    expect(output).toBe(`[the beginning was left out]\n${"a line\n".repeat(after)}`);
  });

  it("does not show the last lines of a private key whose beginning a program has cut off", () => {
    const end = `    ${["-----END", "PRIVATE", "KEY-----"].join(" ")}`;
    const lines = Array.from({ length: 30 }, () => `    ${"QUJDx1y2".repeat(8)}`);
    expect(redact(["the test failed", ...lines, "    QUJDx1==", end, "at line 7"].join("\n"), [])).toBe(`the test failed\n    [redacted]${end.trim()}\nat line 7`);
    // Without key text above it, the line alone tells nothing and hides nothing.
    expect(redact(`no key\n${end}`, [])).toBe(`no key\n${end}`);
  });

  it("keeps the end of a long last line", async () => {
    const output = await print('JSON.stringify({ failed: ["x".repeat(200000)], error: "the reason" }) + "\\n"');
    expect(output).toMatch(/^\[the beginning was left out\]\nx+"\],"error":"the reason"\}\n$/);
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
