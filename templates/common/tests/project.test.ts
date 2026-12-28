import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

// Made up, and in two parts, so that the check does not find it in this file.
const VALUE = ["Zk3q9XvT", "7mL2pR8w"].join("");
/** A made-up app password, in its four groups. */
const LETTERS = ["qzvk", "hwtr", "mxbn", "cjdp"];
// In parts for the same reason: tools that know fewer exceptions take them for keys.
const CODE = ["process", "env", "API_KEY1"].join(".");
const PREFIX = ["s", "k-"].join("");
const folder = mkdtempSync(join(tmpdir(), "project-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Runs a program in a folder. A Git hook names its own repository in GIT_DIR, and Git would use that one. */
function runIn(cwd: string, program: string, args: string[]) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith("GIT_")) delete env[name];
  return spawnSync(program, args, { cwd, env, encoding: "utf8" });
}

/** Puts each text into a file of its own, and returns the numbers of those that the check of a commit refuses. */
function refused(texts: readonly (string | Buffer)[]): number[] {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  cpSync("harness/project.ts", join(folder, "harness/project.ts"));
  writeFileSync(join(folder, ".gitignore"), ".env*\n");
  for (const [index, text] of texts.entries()) writeFileSync(join(folder, `${index}.txt`), text);
  runIn(folder, "git", ["init", "-q"]);
  runIn(folder, "git", ["add", "."]);
  const { stderr, status } = runIn(folder, process.execPath, ["harness/project.ts", "--staged"]);
  expect(stderr).not.toContain(VALUE);
  const found = [...stderr.matchAll(/^ {2}- (\d+)\.txt: seems to hold/gm)].map(([, index]) => Number(index));
  expect(status).toBe(found.length > 0 ? 1 : 0);
  return found.sort((a, b) => a - b);
}

describe("the check of the whole project", { timeout: 60_000 }, () => {
  /** What the check says about a folder with these files under version control; one that is null is not there. */
  function checkFiles(files: Record<string, string | null>): { stderr: string; status: number | null; findings: { kind: string; message: string }[] } {
    expect(refused([])).toEqual([]);
    for (const [file, text] of Object.entries(files)) {
      if (text === null) continue;
      mkdirSync(join(folder, file, ".."), { recursive: true });
      writeFileSync(join(folder, file), text);
    }
    runIn(folder, "git", ["add", "-Af", "."]);
    const { stderr, status } = runIn(folder, process.execPath, ["harness/project.ts"]);
    return { stderr, status, ...(JSON.parse(readFileSync(join(folder, ".harness/project.json"), "utf8")) as { findings: { kind: string; message: string }[] }) };
  }
  const DENIED = ["Bash(git push --force*)", "Bash(git push * --force*)", "Bash(git reset --hard*)", ...["", ".local", ".development", ".test", ".production"].map((name) => `Read(./.env${name})`)];
  const GUARDS = {
    "package.json": `{ "type": "module" }`,
    ".env.example": "CONTENT_TOKEN=\n",
    ".gitignore": ".env*\n!.env.example\n.harness/\n",
    ".claude/settings.json": JSON.stringify({ permissions: { deny: DENIED } }),
    ".github/workflows/ci.yml": "",
    ".githooks/pre-commit": "",
    ".githooks/pre-push": "",
    "nexora.project.json": "{}",
  };

  it("writes down that it found nothing", () => {
    vi.stubEnv("CI", "1");
    checkFiles(GUARDS);
    runIn(folder, "git", ["update-index", "--chmod=+x", ".githooks/pre-commit", ".githooks/pre-push"]);
    expect(runIn(folder, process.execPath, ["harness/project.ts"])).toMatchObject({ status: 0, stdout: "Project check passed.\n" });
    expect(JSON.parse(readFileSync(join(folder, ".harness/project.json"), "utf8"))).toEqual({ findings: [] });
    vi.unstubAllEnvs();
  });

  it("writes down each finding with its kind, in the words that it prints", () => {
    vi.stubEnv("CI", "");
    const { stderr, status, findings } = checkFiles({
      ...GUARDS,
      "package.json": null,
      "a.txt": `CONTENT_TOKEN=${VALUE}`,
      "b.txt": "-----BEGIN PRIVATE" + " KEY-----",
      ".env.example": "CONTENT_TOKEN=x\n",
      ".env.local": "",
      ".gitignore": ".harness/\n.env\n.env.local\n.env.development\n.env.test\n",
      ".claude/settings.json": JSON.stringify({ permissions: { deny: DENIED.slice(1) } }),
      ".github/workflows/ci.yml": null,
      "nexora.project.json": "{",
    });
    vi.unstubAllEnvs();
    expect(status).toBe(1);
    expect(stderr).toBe(`Project check failed:\n${findings.map(({ message }) => `  - ${message}\n`).join("")}`);
    expect(stderr).not.toContain(VALUE);
    const byKind = Object.groupBy(findings, ({ kind }) => kind);
    expect(Object.fromEntries(Object.entries(byKind).map(([kind, found = []]) => [kind, found.map(({ message }) => message.split(/[:;,]/)[0])]))).toEqual({
      secret: [".env.example", "a.txt", "b.txt"],
      "environment-file": [".env.local"],
      "guard-rail": [
        ".gitignore must cover .env.production",
        ".github/workflows/ci.yml is not under version control",
        ".githooks/pre-commit is not executable",
        ".githooks/pre-push is not executable",
        ".claude/settings.json must deny Bash(git push --force*)",
        "the Git hooks are off in this clone",
      ],
      repository: ["package.json is not under version control"],
      unreadable: ["nexora.project.json is missing or not JSON"],
    });
  });

  it("knows a folder without a repository of its own, and writes nothing down for a commit", () => {
    expect(refused([])).toEqual([]);
    expect(readdirSync(folder)).not.toContain(".harness");
    rmSync(join(folder, ".git"), { recursive: true });
    runIn(folder, process.execPath, ["harness/project.ts"]);
    const { findings } = JSON.parse(readFileSync(join(folder, ".harness/project.json"), "utf8")) as { findings: object[] };
    expect(findings[0]).toEqual({ kind: "repository", message: "this folder is no Git repository of its own" });
  });
});

describe("the check of a commit", { timeout: 60_000 }, () => {
  it("refuses a value under a secret name, however it is written", () => {
    const texts = [
      `CONTENT_TOKEN=${VALUE}`,
      `env:\n  CONTENT_TOKEN: ${VALUE}\n`,
      `API_KEY=P@s!${VALUE}`,
      `const CONTENT_TOKEN = "${VALUE}";`,
      `const CONTENT_TOKEN: string = "${VALUE}";`,
      `const CONTENT_TOKEN: string | undefined =\n  '${VALUE}';`,
      `{ CONTENT_TOKEN: "${VALUE}" }`,
      `{ "CONTENT_TOKEN": "${VALUE}" }`,
      `const contentToken = "${VALUE}";`,
      `createClient({ apiKey: "${VALUE}" })`,
      `db_password: 'P"s!${VALUE}'`,
      `"clientSecret":"${VALUE}"`,
      `<Map apiKey="${VALUE}" />`,
      `a { }\n${"x".repeat(300)} TOKEN=${VALUE}`,
      `const key = "${PREFIX}${VALUE}${VALUE}";`,
      `CONTENT_TOKEN=${VALUE}.Cl2FMQ.${VALUE}`,
      `SENDGRID_API_KEY=SG.${VALUE}.${VALUE}`,
      `DB_PASSWORD=${VALUE}!(x`,
      `  VAULT_TOKEN: hvs.${VALUE}${VALUE}`,
      `const API_TOKEN = "3f2b8c1e-9d4a-4e6f-8a7b-${VALUE.toLowerCase()}";`,
      `{ password: "$2b$10$${VALUE}", token: "#${VALUE}" }`,
      `{ password: "summer${2024}" }`,
      `{ token: "a${1}bcdefg-h${2}ijklmn" }`,
      `postgres://user:${VALUE}@example.com/db`,
      `REDIS_URL: redis://:${VALUE}@cache.example.com:6379/0`,
      `https://user:${VALUE}@sha256:443/`,
      `//npm.example.com/:_auth=${VALUE}`,
      `https://user:example${VALUE}@db.internal`,
      `postgres://app:Tq7$${VALUE}@db.example.com/x`,
      `Authorization: "Bearer ${PREFIX}${"0a1b2c3d".repeat(4)}"`,
      `const router = "${PREFIX}or-v1-${"0a1b2c3d".repeat(8)}";`,
      ...["", " ", "-"].map((gap) => `{ user, pass: "${LETTERS.join(gap)}" }`),
      `SMTP_PASSWORD=${LETTERS.join("")}\r\n`,
      ...["example", "your-", "change", "replace_", "<", "{"].map((start) => `{ token: "${start}${VALUE}" }`),
      `API_KEY=example${VALUE}`,
      `DB_PASSWORD: \${DB_PASSWORD:-${VALUE}}`,
      `//npm.example.com/:_password=${VALUE}`,
      ["-----BEGIN PGP", "PRIVATE KEY BLOCK-----"].join(" "),
    ];
    expect(refused(texts)).toEqual([...texts.keys()]);
  });

  it("accepts code, labels, stand-ins and ordinary names", () => {
    const texts = [
      `const client = createClient({ apiKey: ${CODE}, password: password1 });`,
      "const API_TOKEN = readEnv(['API_TOKEN1']).API_TOKEN1;\nconst API_KEY = createKey12345(1);",
      'echo "//registry.npmjs.org/:_authToken=$NPM_TOKEN" >> .npmrc',
      '//npm.example.com/:_authToken="${NPM_TOKEN}"',
      'run: echo "//registry.npmjs.org/:_authToken=\\${NPM_TOKEN}" > .npmrc',
      `uses: docker://alpine:3.21${"@"}sha256:${"0123456789abcdef".repeat(4)}`,
      "interface Login { password: string; token?: string }\nconst SECRET_KEY: Uint8Array = read();",
      "token: ${{ secrets.TOKEN1 }}\nCONTENT_TOKEN: ${{ secrets.CONTENT_TOKEN1 }}\nAPI_KEY=$OTHER_KEY1 npm start",
      'password: "Password", hint: { password: "Use at least 12 characters" }, token: "your-token-1234", API_KEY: "placeholder-12"',
      "DB_PASSWORD: ${DB_PASSWORD:-example-key-1}\nAPI_KEY=${API_KEY:=changeme123}\nif (API_TOKEN == otherToken12) refuse();",
      "mysql://$user:$pass1@host https://x:$TOKEN1@example.com postgres://u:${PASS1}@h",
      `PASSWORD=${"mysecret"}password\nDB_PASSWORD=${"example"}passwords\n{ password: "Forgot your password?", pass: "abcd" }`,
      `/img/${PREFIX}${"0a1b2c3d".repeat(4)}.webp`,
      `API_KEY=your_key_123456\n{ apiKey: "<your-key-2b>", token: "{token2b}", password: "changeme123" }`,
      `{ token: "gray-900", apiKey: "/api/v1/keys", accessToken: "https://example.com/oauth2/v2.0/token" }`,
      "# Reads the content\nCONTENT_TOKEN=\nOTHER_THING_1=\nAPI_KEY:\n  next_value_1: x",
      '{token:"a1",password:"b2",secret:"c3"}',
      `.${PREFIX}loading-placeholder-container-item-2 { color: red }`,
      `<a href="/${PREFIX}vsetko-o-nasej-spolocnosti-2024/">x</a><input name="password" autocomplete="new-password">`,
      `if (token === "${"a1".repeat(6)}") refuse(); // a comparison`,
      `{ token: "text-2xl", radiusToken: "rounded-2xl", b: { token: "--space-2xs" }, c: { token: "spacing.4xl" } }`,
      '<Swatch token="max-w-3xl" />[data-token="k8s-label"]{ colorToken: "var(--gray-900)" }, { token: "#1a2b3c4d" }',
      'const SPACING_TOKEN = "--space-16", CSRF_TOKEN = "x-csrf-token-v2", API_KEY = "api-key-2024";',
      'API_KEY="$OTHER_KEY1" CONTENT_TOKEN="$(get-token-v2)" npm start',
      "CONTENT_TOKEN: config.keys.content2,\nAPI_KEY: import.meta.env.API_KEY_V2,\nMAP_TOKEN: env?.MAP_TOKEN1",
      "CONTENT_TOKEN: env.get('CONTENT_TOKEN1')",
      "# postgres://user:password@localhost:5432/db or mysql://USER:PASSWORD@HOST/db or redis://me:example-1@host or redis://me:example_password12@host",
    ];
    expect(refused(texts)).toEqual([]);
  });

  it("reads UTF-16 too, with and without its mark", () => {
    const text = `# Zażółć\r\nCONTENT_TOKEN=${VALUE}\r\n`;
    const forms = [`\uFEFF${text}`, text].flatMap((form) => [Buffer.from(form, "utf16le"), Buffer.from(form, "utf16le").swap16()]);
    expect(refused(forms)).toEqual([0, 1, 2, 3]);
  });

  it("finds a password in an address of package-lock.json, and takes no hash in it for a secret", () => {
    expect(refused([])).toEqual([]);
    for (const user of ["", `user:${VALUE}@`]) {
      const entry = { resolved: `https://${user}npm.example.com/a.tgz`, integrity: `sha512-${VALUE}` };
      writeFileSync(join(folder, "package-lock.json"), JSON.stringify({ "js-token": VALUE, packages: { "node_modules/a": entry } }));
      runIn(folder, "git", ["add", "."]);
      const { stderr, status } = runIn(folder, process.execPath, ["harness/project.ts", "--staged"]);
      expect(status).toBe(user ? 1 : 0);
      expect(stderr).toMatch(user ? /package-lock\.json: seems to hold a password in an address$/m : /^$/);
      expect(stderr).not.toContain(VALUE);
    }
  });

  it("asks for .env in the .gitignore, not in the ignore file of this clone", () => {
    expect(refused([])).toEqual([]);
    mkdirSync(join(folder, ".git/info"), { recursive: true });
    writeFileSync(join(folder, ".git/info/exclude"), ".env*\n");
    for (const ignored of ["node_modules/\n", ".env*\n!.env\n"]) {
      writeFileSync(join(folder, ".gitignore"), ignored);
      const { stderr, status } = runIn(folder, process.execPath, ["harness/project.ts", "--staged"]);
      expect(status).toBe(1);
      expect(stderr).toMatch(/\.gitignore must cover \.env$/m);
    }
  });

  it("leaves the repository alone whose hook runs these tests", () => {
    const other = mkdtempSync(join(tmpdir(), "other-"));
    writeFileSync(join(other, "a.txt"), "a");
    runIn(other, "git", ["init", "-q"]);
    runIn(other, "git", ["add", "."]);
    const read = () => ["index", "config"].map((file) => readFileSync(join(other, ".git", file), "latin1"));
    const before = [...read(), ...readdirSync(join(other, ".git/objects"))];
    vi.stubEnv("GIT_DIR", join(other, ".git"));
    vi.stubEnv("GIT_INDEX_FILE", join(other, ".git/index"));
    expect(refused([`A_TOKEN=${VALUE}`])).toEqual([0]);
    vi.unstubAllEnvs();
    expect([...read(), ...readdirSync(join(other, ".git/objects"))]).toEqual(before);
    rmSync(other, { recursive: true, force: true });
  });

  it("reads every file, also a large, an empty and a binary one, and more than one Git call returns", () => {
    const texts = Array.from({ length: 250 }, (_, index) => (index % 100 === 99 ? `A_TOKEN=${VALUE}` : ["", "ż\n", "\0\n"][index % 3]!));
    texts[1] = "A_TOKEN=".repeat(500_000);
    texts[2] = `eyJ${"a".repeat(12)}-`.repeat(100_000);
    texts[3] = "secret-".repeat(500_000);
    // These two only look like a name and like code, up to their last characters.
    texts[4] = `token: "${"1-".repeat(500_000)}A"`;
    texts[6] = `A_TOKEN=${"a.".repeat(500_000)}-1`;
    expect(refused(texts)).toEqual([4, 6, 99, 199]);
  });
});
