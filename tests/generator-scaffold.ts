// A scaffold for the tests of the generator. Its one package lies in the project itself, so npm ci needs no network, and its
// harness does what harness/behaviour.json says.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Scaffold } from "../src/generator/scaffold.js";

export interface Behaviour {
  /** Checks that fail; "build" also has the checks that need it skipped. */
  fail?: string[];
  /** Exit code, when it is not to agree with the checks. */
  exit?: number;
  /** Text of the result file instead of the result; null writes none. */
  result?: string | null;
  /** Printed, and kept as the log and the details of the check "build". */
  print?: string;
  /** Never ends by itself. */
  hang?: boolean;
}

const HARNESS = `
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const { fail = [], exit, result, print = "", hang = false } = JSON.parse(readFileSync("harness/behaviour.json", "utf8"));
readFileSync("node_modules/test-framework/package.json");
mkdirSync(".harness", { recursive: true });
console.log("harness started", print);
writeFileSync(".harness/build.log", print);
if (hang) setInterval(() => {}, 1000);
else {
  const checks = ["project", "types", "lint", "test", "build", "links", "responsive"].map((id) => {
    const status = fail.includes(id) ? "failed" : fail.includes("build") && ["links", "responsive"].includes(id) ? "skipped" : "passed";
    return { id, status, durationMs: 5, details: status === "passed" ? [] : [id + " says no " + print], ...(id === "build" && { log: ".harness/build.log" }) };
  });
  const status = checks.every((check) => check.status === "passed") ? "passed" : "failed";
  const own = JSON.stringify({ schemaVersion: 1, status, startedAt: new Date().toISOString(), node: process.version, checks });
  if (result !== null) writeFileSync(".harness/result.json", result ?? own);
  process.exit(exit ?? (status === "passed" ? 0 : 1));
}
`;

/** An archive as npm makes it, with one file: package/package.json. */
function packageArchive(manifest: object): Buffer {
  const content = Buffer.from(JSON.stringify(manifest));
  const header = Buffer.alloc(512);
  const octal = (value: number, length: number): string => `${value.toString(8).padStart(length - 1, "0")}\0`;
  header.write("package/package.json", 0);
  header.write(octal(0o644, 8), 100);
  header.write(octal(0, 8) + octal(0, 8) + octal(content.length, 12) + octal(0, 12), 108);
  header.write("        0", 148);
  header.write("ustar\x0000", 257);
  header.write(`${header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `, 148);
  return gzipSync(Buffer.concat([header, content, Buffer.alloc(1024 + ((512 - (content.length % 512)) % 512))]));
}

const ARCHIVE = packageArchive({ name: "test-framework", version: "1.2.3" });
const manifest = { name: "example-site", version: "0.1.0", private: true, type: "module", scripts: { verify: "node harness/run.js" }, devDependencies: { "test-framework": "1.2.3" } };

export const COMMON_FILES: Readonly<Record<string, string | Buffer>> = {
  _gitignore: "node_modules/\n/.harness/\n.env*\n!.env.example\n",
  _npmrc: "offline=true\n",
  "_eslint.config.js": "export default [];\n",
  ".env.example": "# Copy to .env\n#   IN_A_COMMENT=\nCONTENT_KEY=\n",
  ".githooks/pre-commit": "#!/bin/sh\nexit 1\n",
  "README.md": "# {{name}}\n\nProject id: {{slug}}. Again: {{name}}\n",
  "package.json": JSON.stringify(manifest),
  "package-lock.json": JSON.stringify({
    name: "example-site",
    version: "0.1.0",
    lockfileVersion: 3,
    requires: true,
    packages: {
      "": { name: "example-site", version: "0.1.0", devDependencies: manifest.devDependencies },
      "node_modules/test-framework": { version: "1.2.3", resolved: "file:vendor/test-framework.tgz", integrity: `sha512-${createHash("sha512").update(ARCHIVE).digest("base64")}`, dev: true },
    },
  }),
  "vendor/test-framework.tgz": ARCHIVE,
  "src/site.ts": 'export const name: string = "Example site";\nexport const locales: readonly string[] = ["en"];\n',
  "harness/run.js": HARNESS,
  "harness/behaviour.json": "{}",
};

/** Writes a template folder. */
export function writeTemplates(folder: string, files: Readonly<Record<string, string | Buffer>>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  return folder;
}

/** A scaffold in a new folder: the common files and, over them, `files`. */
export function testScaffold(folder: string, files: Readonly<Record<string, string | Buffer>> = {}, more: Partial<Scaffold> = {}): Scaffold {
  const templates = [writeTemplates(join(folder, "common"), COMMON_FILES), writeTemplates(join(folder, "own"), { "public/robots.txt": "", ...files })];
  return { id: "astro", name: "Test", version: 7, frameworkPackage: "test-framework", runtimes: ["static", "server"], templates: () => templates, ...more };
}

export const behaving = (behaviour: Behaviour): Record<string, string> => ({ "harness/behaviour.json": JSON.stringify(behaviour) });
