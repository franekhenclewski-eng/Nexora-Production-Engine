import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// Made up, and in two parts, so that the check does not find it in this file.
const VALUE = ["Zk3q9XvT", "7mL2pR8w"].join("");
// In parts for the same reason: tools that know fewer exceptions take them for keys.
const CODE = ["process", "env", "API_KEY1"].join(".");
const PREFIX = ["s", "k-"].join("");
const folder = mkdtempSync(join(tmpdir(), "project-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Puts each text into a file of its own, and returns the numbers of those that the check of a commit refuses. */
function refused(texts: readonly string[]): number[] {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  cpSync("harness/project.ts", join(folder, "harness/project.ts"));
  writeFileSync(join(folder, ".gitignore"), ".env*\n");
  for (const [index, text] of texts.entries()) writeFileSync(join(folder, `${index}.txt`), text);
  spawnSync("git", ["init", "-q"], { cwd: folder });
  spawnSync("git", ["add", "."], { cwd: folder });
  const { stderr, status } = spawnSync(process.execPath, ["harness/project.ts", "--staged"], { cwd: folder, encoding: "utf8" });
  expect(stderr).not.toContain(VALUE);
  const found = [...stderr.matchAll(/^ {2}- (\d+)\.txt: seems to hold/gm)].map(([, index]) => Number(index));
  expect(status).toBe(found.length > 0 ? 1 : 0);
  return found.sort((a, b) => a - b);
}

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
    ];
    expect(refused(texts)).toEqual([...texts.keys()]);
  });

  it("accepts code, labels, stand-ins and ordinary names", () => {
    const texts = [
      `const client = createClient({ apiKey: ${CODE}, password: password1 });`,
      "const API_TOKEN = readEnv(['API_TOKEN1']).API_TOKEN1;\nconst API_KEY = createKey12345(1);",
      "interface Login { password: string; token?: string }\nconst SECRET_KEY: Uint8Array = read();",
      "token: ${{ secrets.TOKEN1 }}\nCONTENT_TOKEN: ${{ secrets.CONTENT_TOKEN1 }}\nAPI_KEY=$OTHER_KEY1 npm start",
      'password: "Password", hint: { password: "Use at least 12 characters" }, token: "your-token-1234", API_KEY: "placeholder-12"',
      `{ token: "gray-900", apiKey: "/api/v1/keys", accessToken: "https://example.com/oauth2/v2.0/token" }`,
      "# Reads the content\nCONTENT_TOKEN=\nOTHER_THING_1=\nAPI_KEY:\n  next_value_1: x",
      '{token:"a1",password:"b2",secret:"c3"}',
      `.${PREFIX}loading-placeholder-container-item-2 { color: red }`,
      `<a href="/${PREFIX}vsetko-o-nasej-spolocnosti-2024/">x</a><input name="password" autocomplete="new-password">`,
      `if (token === "${"a1".repeat(6)}") refuse(); // a comparison`,
    ];
    expect(refused(texts)).toEqual([]);
  });

  it("reads every file, also a large, an empty and a binary one, and more than one Git call returns", () => {
    const texts = Array.from({ length: 250 }, (_, index) => (index % 100 === 99 ? `A_TOKEN=${VALUE}` : ["", "ż\n", "\0\n"][index % 3]!));
    texts[1] = "A_TOKEN=".repeat(500_000);
    texts[2] = `eyJ${"a".repeat(12)}-`.repeat(100_000);
    texts[3] = "secret-".repeat(500_000);
    expect(refused(texts)).toEqual([99, 199]);
  });
});
