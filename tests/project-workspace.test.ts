/**
 * Isolated project workspaces (ADR-0006): where projects may stand, what is never changed, what a run may write, and what a
 * failed one leaves. Everything happens in a temporary folder; runs in processes of their own: project-processes.test.ts.
 */
import { execFileSync } from "node:child_process";
import type * as NodeFs from "node:fs";
import type * as NodeOs from "node:os";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commitProject, stageProject } from "../src/generator/project/git.js";
import { assertFree, METADATA_FILE, openProjectsRoot, ProjectError } from "../src/generator/project/root.js";
import type { ChildResult } from "../src/generator/project/child.js";
import { createProject } from "../src/generator/project/workspace.js";
import type { CreatedProject, CreateProjectOptions, ProjectWorkspace } from "../src/generator/project/workspace.js";

/**
 * A path that cannot be removed, one that cannot be read (each the whole path or its end) and a file name that cannot be
 * written, also not by root, whom no mode keeps out; and one that is gone as soon as its folder was listed.
 */
const stuck = vi.hoisted(() => ({ path: "", unreadable: "", unwritable: "", fleeting: "" }));
/** What the system says of the user's home. */
const system = vi.hoisted(() => ({ homeless: false, home: "" }));
vi.mock("node:os", async (original) => {
  const os = await original<typeof NodeOs>();
  const homedir = (): string => {
    if (system.homeless) throw new Error("uv_os_homedir returned ENOENT");
    return system.home;
  };
  return { ...os, homedir };
});
/** Runs right before a folder is renamed to the path, once: after the last look at the place, before it is taken. */
const beforeRename = vi.hoisted(() => ({ to: "", run: undefined as (() => void) | undefined }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof NodeFs>();
  const refuse = (path: unknown, stuckPath: string): void => {
    if (stuckPath !== "" && String(path).endsWith(stuckPath)) throw Object.assign(new Error("not permitted"), { code: "EACCES" });
  };
  return {
    ...fs,
    readdirSync: ((...args: Parameters<typeof fs.readdirSync>) => {
      refuse(args[0], stuck.unreadable);
      const names = fs.readdirSync(...args);
      if (stuck.fleeting.startsWith(`${String(args[0])}/`)) fs.rmSync(stuck.fleeting, { recursive: true });
      return names;
    }) as typeof fs.readdirSync,
    openSync: ((...args: Parameters<typeof fs.openSync>) => (refuse(args[0], stuck.unreadable), fs.openSync(...args))) as typeof fs.openSync,
    renameSync: (from: string, to: string) => {
      const { run } = beforeRename;
      if (run !== undefined && to === beforeRename.to) {
        beforeRename.run = undefined;
        run();
      }
      fs.renameSync(from, to);
    },
    writeFileSync: ((...args: Parameters<typeof fs.writeFileSync>) => {
      fs.writeFileSync(...args);
      // As on a full disk: the file is there, and empty.
      if (stuck.unwritable === "" || !String(args[0]).endsWith(`/${stuck.unwritable}`)) return;
      fs.truncateSync(String(args[0]));
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    }) as typeof fs.writeFileSync,
    rmSync: (path: string, options: NodeFs.RmOptions) => {
      refuse(path, stuck.path);
      fs.rmSync(path, options);
    },
  };
});

const REPO = fileURLToPath(new URL("../", import.meta.url));
let base = "";
let root = "";
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "nexora-workspace-")));
  root = join(base, "projects");
  mkdirSync(root);
  mkdirSync(join(base, "t"));
  vi.stubEnv("TMPDIR", join(base, "t"));
});
afterEach(() => {
  beforeRename.run = undefined;
  Object.assign(stuck, { path: "", unreadable: "", unwritable: "", fleeting: "" });
  Object.assign(system, { homeless: false, home: "" });
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const metadata = (slug: string, digest = "d1"): string => JSON.stringify({ slug, plan: { digest } });
function good(workspace: ProjectWorkspace): void {
  workspace.write(METADATA_FILE, metadata(workspace.slug));
  workspace.write("src/pages/index.astro", "<h1>Hi</h1>\n");
}
type Build<T> = CreateProjectOptions<T>["build"];
const make = <T>(slug: string, build: Build<T>, more: Partial<CreateProjectOptions<T>> = {}): Promise<CreatedProject<T>> =>
  createProject({ slug, planDigest: "d1", projectsRoot: root, home: join(base, "home"), build, ...more });
const makeGood = (slug: string, more: Partial<CreateProjectOptions<string>> = {}) => make(slug, async (workspace) => (good(workspace), "built"), more);
/** A good project after which something else happens. */
const makeThen = (then: (workspace: ProjectWorkspace) => void) => make("acme", async (workspace) => (good(workspace), then(workspace)));

async function refusal(promise: Promise<unknown>): Promise<ProjectError> {
  const error = await promise.then(() => undefined, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(ProjectError);
  return error as ProjectError;
}
function codeOf(step: () => unknown): string {
  try {
    step();
    return "done";
  } catch (error) {
    return error instanceof ProjectError ? error.code : String(error);
  }
}
/** Every path below a folder with its kind and content, so that any change shows. Goes through no link. */
const tree = (folder: string, name = ""): string[] =>
  readdirSync(join(folder, name), { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(name, entry.name);
      if (entry.isSymbolicLink()) return [`${path} -> ${readlinkSync(join(folder, path))}`];
      return entry.isDirectory() ? [`${path} /`, ...tree(folder, path)] : [`${path} ${readFileSync(join(folder, path), "latin1")}`];
    })
    .sort();
/** What a run leaves besides the project and its results; nothing is right. */
const leftovers = (): string[] => {
  const runs = join(root, ".nexora/tmp");
  return [...(existsSync(runs) ? readdirSync(runs) : []), ...readdirSync(join(base, "t"))];
};

describe("the projects folder", () => {
  const open = (path: string | undefined, create = true) => openProjectsRoot(path, { create, home: base });

  it("is nexora-projects in the home folder, for its owner only, and the second time the same", () => {
    expect(open(undefined).path).toBe(join(base, "nexora-projects"));
    expect(statSync(join(base, "nexora-projects")).mode & 0o777).toBe(0o700);
    expect(open(undefined).path).toBe(join(base, "nexora-projects"));
  });

  it("is not made without create, nor below a folder that does not exist", () => {
    expect(open(join(root, "new"), false).path).toBe(join(root, "new"));
    expect(codeOf(() => open(join(root, "a/b")))).toBe("ROOT_INVALID");
    expect(readdirSync(root)).toEqual([]);
  });

  it("is refused in a checkout of the engine, also through a link, by any name and before anything is made", () => {
    const engine = join(root, "Renamed Checkout");
    mkdirSync(join(engine, "out/projects"), { recursive: true });
    writeFileSync(join(engine, "package.json"), '{ "name" : "nexora-production-engine" }');
    symlinkSync(join(engine, "out"), join(root, "innocent"));
    const before = tree(root);
    for (const path of [engine, join(engine, "out/projects"), join(engine, "out/new"), join(root, "innocent"), join(root, "innocent/new"), join(root, "x/../innocent/projects")]) {
      expect(codeOf(() => open(path)), path).toBe("ROOT_IN_ENGINE");
    }
    expect(tree(root)).toEqual(before);
  });

  it.each<[string, string, (path: string) => void]>([
    ["with a byte order mark", "ROOT_IN_ENGINE", (path) => writeFileSync(path, '\uFEFF{"name":"nexora-production-engine"}')],
    ["in the middle of a merge", "ROOT_IN_ENGINE", (path) => writeFileSync(path, '{\n<<<<<<< HEAD\n  "name": "nexora-production-engine",\n')],
    ["that is a pipe", "ROOT_INVALID", (path) => void execFileSync("mkfifo", [path])],
    ["that is no text", "ROOT_INVALID", (path) => writeFileSync(path, "\0")],
  ])("is refused below a package.json %s", (_name, code, put) => {
    put(join(root, "package.json"));
    expect(codeOf(() => open(join(root, "new")))).toBe(code);
    expect(readdirSync(root)).toEqual(["package.json"]);
  });

  it("may be below the package.json of something else, also one that is no JSON", () => {
    for (const text of ['{"name":"other"}', "null", "{"]) {
      writeFileSync(join(root, "package.json"), text);
      expect(open(join(root, "new"), false).path).toBe(join(root, "new"));
    }
  });

  it("is not looked for in the current folder when the home is not known", () => {
    for (const home of ["", "home"]) {
      expect(codeOf(() => openProjectsRoot(undefined, { create: false, home }))).toBe("ROOT_INVALID");
      expect(openProjectsRoot(root, { create: false, home }).path).toBe(root);
    }
  });

  it("is needed only from a user without a home, whom the system does not know", async () => {
    system.homeless = true;
    expect(codeOf(() => openProjectsRoot(undefined, { create: true }))).toBe("ROOT_INVALID");
    expect(openProjectsRoot(root, { create: true }).path).toBe(root);
    const options = { slug: "acme", planDigest: "d1", build: async (workspace: ProjectWorkspace) => (good(workspace), workspace.run("npm", ["--version"], { timeoutMs: 30_000, network: true })) };
    expect((await refusal(createProject(options))).code).toBe("ROOT_INVALID");
    expect((await createProject({ ...options, projectsRoot: root })).value).toMatchObject({ ok: true });
    Object.assign(system, { homeless: false, home: base });
    expect((await createProject(options)).path).toBe(join(base, "nexora-projects/acme"));
  });

  it("is refused on Windows, before anything is made", () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor;
    Object.defineProperty(process, "platform", { ...platform, value: "win32" });
    try {
      expect(codeOf(() => open(join(root, "new")))).toBe("SYSTEM_UNSUPPORTED");
    } finally {
      Object.defineProperty(process, "platform", platform);
    }
    expect(readdirSync(root)).toEqual([]);
  });

  it("is refused in this repository", () => {
    for (const path of [REPO, join(REPO, "out"), join(REPO, "src"), join(REPO, "nexora-test-projects")]) expect(codeOf(() => open(path)), path).toBe("ROOT_IN_ENGINE");
    expect(existsSync(join(REPO, "nexora-test-projects"))).toBe(false);
  });

  it("is refused in another project and in the engine's own folder", async () => {
    const { path } = await makeGood("first");
    for (const inside of [path, join(path, "src"), join(root, ".nexora"), join(root, ".nexora/tmp")]) expect(codeOf(() => open(inside)), inside).toBe("ROOT_IN_PROJECT");
  });

  it("is refused when it is a file, a link to nothing or an impossible path", () => {
    writeFileSync(join(root, "file"), "");
    symlinkSync(join(root, "nowhere"), join(root, "dangling"));
    for (const path of ["", " ", "a\0b", join(root, "file"), join(root, "file/x"), join(root, "dangling")]) expect(codeOf(() => open(path)), JSON.stringify(path)).toBe("ROOT_INVALID");
  });

  it("is refused with a control or invisible character in its path, a joiner that a brief may hold included", () => {
    for (const name of ["a\u001Bb", "a\tb", "a\u200Bb", "a\u202Eb", "کتاب\u200Cخانه", "ශ්\u200Dරී"]) {
      expect(codeOf(() => open(join(root, name), false)), JSON.stringify(name)).toBe("ROOT_INVALID");
    }
    expect(open(join(root, "کتابخانه"), false).path).toBe(join(root, "کتابخانه"));
  });

  it("may be a link to a folder elsewhere: the real folder is used", async () => {
    mkdirSync(join(base, "real"));
    symlinkSync(join(base, "real"), join(base, "link"));
    expect((await makeGood("one", { projectsRoot: join(base, "link") })).path).toBe(join(base, "real/one"));
  });

  it("comes with a warning for what stands above it and would be picked up", async () => {
    writeFileSync(join(base, "package-lock.json"), "{}");
    expect((await makeGood("acme")).warnings.join()).toContain(join(base, "package-lock.json"));
  });
});

describe("the place of a project", () => {
  it.each(["..", ".", "", "../x", "/etc", "a/b", "a\\b", "C:\\x", "Acme", "a--b", "-a", "a-", "a\n", "con", "nul", "com1", ".nexora", "ż", "a".repeat(41), "a\0", null, 7, ["a"]])(
    "refuses %j as a slug, although no earlier check did, and writes nothing",
    async (slug) => {
      // Not even the projects folder is made.
      expect((await refusal(makeGood(slug as string, { projectsRoot: join(root, "new") }))).code).toBe("SLUG_INVALID");
      expect(readdirSync(root)).toEqual([]);
    },
  );

  it("is a new folder or an empty one, and nothing of the run stays", async () => {
    mkdirSync(join(root, "empty"));
    for (const slug of ["acme", "empty"]) {
      expect(await makeGood(slug)).toMatchObject({ path: join(root, slug), value: "built" });
      expect(readFileSync(join(root, slug, "src/pages/index.astro"), "utf8")).toBe("<h1>Hi</h1>\n");
    }
    expect(leftovers()).toEqual([]);
  });

  it.each<[string, string, (path: string) => void]>([
    ["a folder with a file", "DESTINATION_FOREIGN", (path) => (mkdirSync(path), writeFileSync(join(path, "work.txt"), "mine"))],
    ["a folder with only a .git", "DESTINATION_FOREIGN", (path) => mkdirSync(join(path, ".git"), { recursive: true })],
    ["metadata that is no JSON", "DESTINATION_FOREIGN", (path) => (mkdirSync(path), writeFileSync(join(path, METADATA_FILE), "{"))],
    ["metadata that is a link", "DESTINATION_FOREIGN", (path) => (mkdirSync(path), writeFileSync(`${path}.json`, metadata("acme")), symlinkSync(`${path}.json`, join(path, METADATA_FILE)))],
    ["a folder that differs only in case", "DESTINATION_FOREIGN", () => mkdirSync(join(root, "Acme"))],
    ["a file", "DESTINATION_NOT_A_FOLDER", (path) => writeFileSync(path, "x")],
    ["a link to a folder", "DESTINATION_IS_A_LINK", (path) => (mkdirSync(`${path}-real`), symlinkSync(`${path}-real`, path))],
    ["a link to nothing", "DESTINATION_IS_A_LINK", (path) => symlinkSync(`${path}-none`, path)],
  ])("is refused when it is %s, and nothing changes", async (_name, code, put) => {
    put(join(root, "acme"));
    const before = tree(root);
    expect((await refusal(makeGood("acme"))).code).toBe(code);
    expect(tree(root)).toEqual(before);
  });

  it("is not called foreign when it cannot be read", async () => {
    const { path } = await makeGood("acme");
    stuck.unreadable = path;
    expect(await refusal(makeGood("acme"))).toMatchObject({ code: "FILE_SYSTEM", message: `${path} exists and cannot be read; nothing was changed (EACCES)` });
    stuck.unreadable = join(path, METADATA_FILE);
    expect(await refusal(makeGood("acme"))).toMatchObject({ code: "FILE_SYSTEM", message: `Cannot read ${stuck.unreadable} (EACCES)` });
  });

  it("is free when what stood there is gone before it was looked at", () => {
    stuck.fleeting = join(root, "acme");
    mkdirSync(stuck.fleeting);
    writeFileSync(join(stuck.fleeting, "work.txt"), "mine");
    expect(codeOf(() => assertFree(root, "acme", "d1"))).toBe("done");
  });

  it("is refused when another project has it, and says when it is the same plan", async () => {
    await makeGood("acme");
    const before = tree(root);
    expect(await refusal(makeGood("acme"))).toMatchObject({ code: "PROJECT_EXISTS", message: expect.stringContaining("already generated from this plan") as string });
    expect(await refusal(makeGood("acme", { planDigest: "d2" }))).toMatchObject({ code: "PROJECT_EXISTS", message: expect.stringContaining("set project.slug") as string });
    expect(tree(root)).toEqual(before);
    expect(codeOf(() => assertFree(root, "acme", "d1"))).toBe("PROJECT_EXISTS");
    expect(codeOf(() => assertFree(join(base, "none"), "acme", "d1"))).toBe("done");
  });
});

describe("what a run writes", () => {
  /** The code of each write, in a run that is then given up. */
  async function writing(paths: readonly string[], prepare: (workspace: ProjectWorkspace) => void = () => undefined): Promise<string[]> {
    const codes: string[] = [];
    await refusal(
      makeThen((workspace) => {
        prepare(workspace);
        for (const path of paths) codes.push(codeOf(() => workspace.write(path, "x")));
        throw new Error("given up");
      }),
    );
    return codes;
  }

  it("is never outside the project, absolute, in .git or node_modules, a secret, or a name another system refuses", async () => {
    const refused = [
      "", "/a", "../a", "a/../b", "a/../../b", "a//b", "./a", "a/", "a\\b", "..\\a", "C:/x", "a\0", "a\nb", "nul", "x/CON.txt", "a.", "a ", "a:b",
      ".git/hooks/pre-commit", "x/.GIT/config", "git~1/config", "node_modules/x", "Node_Modules/x", ".env", ".env.local", "apps/.ENV", ".env.production",
    ];
    expect(await writing(refused)).toEqual(refused.map(() => "PATH_INVALID"));
    expect(readdirSync(root)).toEqual([".nexora"]);
  });

  it("may have the names that frameworks use", async () => {
    const names = [".env.example", "src/routes/+page.svelte", "app/[slug]/page.tsx", "app/(site)/@modal/page.tsx", ".github/workflows/ci.yml", ".gitignore", "public/zażółć.svg"];
    expect(await writing(names)).toEqual(names.map(() => "done"));
  });

  it("never replaces a file, names one twice, goes through a link or makes two names that differ only in case", async () => {
    const outside = join(base, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "victim"), "safe");
    const codes = await writing(["there", "linked/file", "victim", "new", METADATA_FILE, METADATA_FILE + "/below", "src/pages", "SRC/other", "src/Pages/a", "src/pages/Index.astro"], ({ path }) => {
      writeFileSync(join(path, "there"), "first");
      symlinkSync(outside, join(path, "linked"));
      symlinkSync(join(outside, "victim"), join(path, "victim"));
      symlinkSync(join(outside, "new"), join(path, "new"));
    });
    expect(codes).toEqual([...Array<string>(4).fill("FILE_SYSTEM"), ...Array<string>(6).fill("PATH_INVALID")]);
    expect(tree(outside)).toEqual(["victim safe"]);
  });

  it("never has one name in two spellings of a letter with an accent: macOS takes them for one", async () => {
    expect(await writing(["public/caf\u00e9.svg", "public/cafe\u0301.svg"])).toEqual(["done", "PATH_INVALID"]);
  });

  it("keeps the mode of a program, and folders that others can read once the project is copied", async () => {
    const { path } = await makeThen((workspace) => workspace.write(".githooks/pre-push", "#!/bin/sh\n", { executable: true }));
    expect(statSync(join(path, ".githooks/pre-push")).mode & 0o100).toBe(0o100);
    expect(statSync(join(path, METADATA_FILE)).mode & 0o111).toBe(0);
    expect(statSync(join(path, "src")).mode & 0o777 & ~process.umask()).toBe(0o755 & ~process.umask());
    expect(statSync(path).mode & 0o777).toBe(0o700);
  });

  it.each<[string, (path: string) => void]>([
    ["an absolute link", (path) => symlinkSync("/etc", join(path, "deep"))],
    ["an absolute link to itself", (path) => symlinkSync(path, join(path, "self"))],
    ["a relative link", (path) => symlinkSync("../../../..", join(path, "src/up"))],
    ["a link to nothing outside", (path) => symlinkSync("../nothing", join(path, "gone"))],
    ["a link to nothing inside", (path) => symlinkSync("nothing", join(path, "gone"))],
    ["a link to itself", (path) => symlinkSync("loop", join(path, "loop"))],
    // They end in the project now; at its place they would lead into the project with the slug "project".
    ["a link that leaves and comes back", (path) => symlinkSync("../project/src", join(path, "back"))],
    ["a link that does so through a link", (path) => (symlinkSync("..", join(path, "src/pages/up")), symlinkSync("src/pages/up/../../project/src", join(path, "sly")))],
    // Read as text it stays inside; followed, it leaves.
    ["a link through a link", (path) => (symlinkSync("..", join(path, "src/pages/up")), symlinkSync("src/pages/up/../../run.json", join(path, "sly")))],
  ])("is not published with %s that leaves the project", async (_name, put) => {
    expect((await refusal(makeThen(({ path }) => put(path)))).code).toBe("LINK_LEAVES_PROJECT");
    expect(readdirSync(root)).toEqual([".nexora"]);
    expect(leftovers()).toEqual([]);
  });

  it("is not published with a link that would lead into another project once both stand side by side", async () => {
    const { path: other } = await makeGood("beta");
    const error = await refusal(makeThen(({ path }) => (symlinkSync("..", join(path, "src/pages/up")), symlinkSync("src/pages/up/../../beta", join(path, "sly")))));
    expect([error.code, error.message]).toEqual(["LINK_LEAVES_PROJECT", expect.stringContaining("sly is a link")]);
    expect(readdirSync(root).sort()).toEqual([".nexora", "beta"]);
    expect(existsSync(other)).toBe(true);
  });

  it("is not published when a folder of it cannot be read: a link in there would not be found", async () => {
    // Only its end: the project has another name while its links are looked for.
    const error = await refusal(makeThen(() => void (stuck.unreadable = "/src/pages")));
    expect([error.code, error.message]).toEqual(["FILE_SYSTEM", expect.stringMatching(/Cannot look for links in the project \(EACCES\)$/)]);
    expect(readdirSync(root)).toEqual([".nexora"]);
  });

  it("goes nowhere once a link stands in the place of the project's folder", async () => {
    const elsewhere = join(base, "elsewhere");
    const swap = ({ path }: ProjectWorkspace) => (renameSync(path, elsewhere), symlinkSync(elsewhere, path));
    const codes: unknown[] = [];
    const error = await refusal(
      make("acme", async (workspace) => {
        good(workspace);
        swap(workspace);
        codes.push(codeOf(() => workspace.write("later.txt", "x")));
        codes.push((await refusal(workspace.run("touch", ["later.txt"], { timeoutMs: 30_000 }))).code);
      }),
    );
    expect([...codes, error.code]).toEqual(["LINK_LEAVES_PROJECT", "LINK_LEAVES_PROJECT", "LINK_LEAVES_PROJECT"]);
    expect(existsSync(join(elsewhere, "later.txt"))).toBe(false);
    expect(readdirSync(root)).toEqual([".nexora"]);
  });

  it("is published with links that stay inside, as npm makes them", async () => {
    const { path } = await makeThen((workspace) => {
      mkdirSync(join(workspace.path, "node_modules/.bin"), { recursive: true });
      mkdirSync(join(workspace.path, "node_modules/x"));
      writeFileSync(join(workspace.path, "node_modules/x/cli.js"), "");
      symlinkSync("x", join(workspace.path, "node_modules/y"));
      symlinkSync("../y/../x/./cli.js", join(workspace.path, "node_modules/.bin/y"));
      symlinkSync("../x/cli.js", join(workspace.path, "node_modules/.bin/x"));
      symlinkSync("../..", join(workspace.path, "node_modules/.bin/itself"));
    });
    expect(readlinkSync(join(path, "node_modules/.bin/x"))).toBe("../x/cli.js");
  });
});

it("a run finds its programs and its home also when the folder for temporary files is a relative path", async () => {
  vi.stubEnv("TMPDIR", relative(process.cwd(), join(base, "t")));
  const { value } = await make("acme", async (workspace) => (good(workspace), workspace.run("node", ["-p", "process.env.HOME"], { timeoutMs: 30_000 })));
  expect(value).toMatchObject({ ok: true, output: expect.stringMatching(/^\/.*\/t\/nx-[0-9a-f]{12}\/home\n$/) as string });
});

describe("a run that fails", () => {
  it("leaves its logs only: the next one replaces them, and a project that exists keeps those of its own run", async () => {
    const failing = (text: string) =>
      make("acme", async (workspace) => {
        good(workspace);
        mkdirSync(join(workspace.path, "node_modules"));
        const result = await workspace.run("sh", ["-c", `echo ${text}; exit 1`], { timeoutMs: 30_000, log: text });
        throw new Error(`the build failed: ${result.output}`);
      });
    const results = join(root, ".nexora/results/acme");
    for (const text of ["one", "two"]) {
      expect(await refusal(failing(text))).toMatchObject({ code: "BUILD_FAILED", results, message: `The project "acme" was not created: the build failed: ${text}\n` });
      expect(tree(root)).toEqual([".nexora /", ".nexora/results /", ".nexora/results/acme /", `.nexora/results/acme/${text}.log ${text}\n`, ".nexora/tmp /"]);
      expect(leftovers()).toEqual([]);
    }
    const made = await make("acme", async (workspace) => (good(workspace), workspace.run("echo", ["three"], { timeoutMs: 30_000, log: "three" })));
    expect(made.results).toBe(results);
    expect((await refusal(failing("four"))).results).toBeUndefined();
    expect(tree(results)).toEqual(["three.log three\n"]);
  });

  it("leaves the logs of the last run when it has none of its own", async () => {
    const failing = (more: Partial<CreateProjectOptions<never>> = {}) =>
      refusal(make("acme", async (workspace) => (await workspace.run("echo", ["cause"], { timeoutMs: 30_000, log: "install" }), Promise.reject(new Error("broken"))), more));
    const { results = "" } = await failing();
    expect((await failing({ signal: AbortSignal.abort() })).results).toBeUndefined();
    vi.stubEnv("TMPDIR", join(base, "none"));
    const error = await failing();
    // No fault of the project: it was not begun.
    expect(error).toMatchObject({ code: "FILE_SYSTEM", results: undefined, message: expect.stringMatching(/Cannot prepare the run in .*nx-.* \(ENOENT\)$/) as string });
    expect(tree(results)).toEqual(["install.log cause\n"]);
  });

  it("leaves the logs of the last run also when its own are empty or cannot be written, and still says why it failed", async () => {
    const failing = (script: string) =>
      refusal(
        make("acme", async (workspace) => {
          for (const log of ["install", "verify"]) {
            const { ok, output, exitCode } = await workspace.run("sh", ["-c", script], { timeoutMs: 30_000, log });
            if (!ok) throw new Error(`${log} ended with ${exitCode}: ${output}`);
          }
        }),
      );
    const { results = "" } = await failing("echo the cause; exit 1");
    expect(await failing("exit 2")).toMatchObject({ results: undefined, message: expect.stringContaining("install ended with 2: ") as string });
    // The first log is written, the second is not.
    stuck.unwritable = "verify.log";
    const error = await failing("echo reason; [ -e ran ] && exit 3; touch ran");
    expect(error).toMatchObject({ code: "BUILD_FAILED", results: undefined, message: 'The project "acme" was not created: verify ended with 3: reason\n' });
    expect(tree(results)).toEqual(["install.log the cause\n"]);
    expect(leftovers()).toEqual([]);
  });

  it("frees the space of its project before it writes its logs", async () => {
    let project = "";
    const existed: boolean[] = [];
    Object.assign(beforeRename, { to: join(root, ".nexora/results/acme"), run: () => existed.push(existsSync(project)) });
    await refusal(make("acme", async (workspace) => ((project = workspace.path), await workspace.run("echo", ["x"], { timeoutMs: 30_000, log: "a" }), Promise.reject(new Error("broken")))));
    expect(existed).toEqual([false]);
  });

  it.each(["fails", "succeeds"])("or %s ends the programs that nobody waited for, and starts no other", async (outcome) => {
    let pid = 0;
    let late: ProjectWorkspace | undefined;
    const running = make("acme", async (workspace) => {
      good(workspace);
      late = workspace;
      void workspace.run("sh", ["-c", "echo said; echo $$ > ../pid.tmp; mv ../pid.tmp ../pid; exec sleep 600"], { timeoutMs: 300_000, log: "server" });
      // Its error is for whoever waits for it; here nobody does.
      void workspace.run("true\0", [], { timeoutMs: 1000 });
      while (!existsSync(join(workspace.path, "../pid"))) await new Promise((resolve) => setTimeout(resolve, 10));
      pid = Number(readFileSync(join(workspace.path, "../pid"), "utf8"));
      if (outcome === "fails") throw new Error("the other program failed");
    });
    if (outcome === "fails") expect((await refusal(running)).message).toContain("the other program failed");
    else await running;
    expect(pid).toBeGreaterThan(0);
    expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    expect(tree(join(root, ".nexora/results/acme"))).toEqual(["server.log said\n"]);
    expect(leftovers()).toEqual([]);
    await expect(late?.run("true", [], { timeoutMs: 1000 })).rejects.toThrow("the run is over");
  });

  it("leaves the logs of the run that was faster with the same slug", async () => {
    const run = (text: string, then: (workspace: ProjectWorkspace) => Promise<unknown>) =>
      make("acme", async (workspace) => {
        good(workspace);
        await workspace.run("echo", [text], { timeoutMs: 30_000, log: text });
        await then(workspace);
      });
    const slower = await refusal(run("slower", () => run("faster", () => Promise.resolve())));
    expect([slower.code, slower.results]).toEqual(["PROJECT_EXISTS", undefined]);
    expect(tree(join(root, ".nexora/results/acme"))).toEqual(["faster.log faster\n"]);
    expect(leftovers()).toEqual([]);
    // A project that cannot be read is one, too.
    rmSync(join(root, "acme"), { recursive: true });
    const unreadable = await refusal(run("slower", () => run("faster", () => Promise.resolve()).then(() => (stuck.unreadable = join(root, "acme", METADATA_FILE)))));
    expect([unreadable.code, unreadable.results]).toEqual(["FILE_SYSTEM", undefined]);
    expect(readdirSync(join(root, ".nexora/results/acme"))).toEqual(["faster.log"]);
  });

  it("says why without a secret, also when the reason did not come from a program", async () => {
    const secret = ["swordfish", "of", "the", "engine"].join("-");
    const thrown = Object.assign(new Error(`cannot use ${secret} here`, { cause: new Error(`${secret} is wrong`) }), { details: [secret] });
    const failed = await refusal(make("acme", () => Promise.reject(thrown), { source: { SOME_PASSWORD: secret } }));
    expect(failed.message).toBe('The project "acme" was not created: cannot use [redacted] here');
    // Whoever prints the whole error shows it neither, but finds the place in the code.
    expect(inspect(failed, { depth: 9, showHidden: true })).not.toContain(secret);
    expect(failed.cause).toMatch(/^Error: cannot use \[redacted\] here\n\s+at .*project-workspace\.test\.ts/);
    // For the caller that looks at its type and code.
    expect(failed.thrown).toBe(thrown);
    const named = new ProjectError("FILES_CHANGED", "The files are not the same", { details: [`left: ${secret}`] });
    expect((await refusal(make("acme", () => Promise.reject(named), { source: { SOME_PASSWORD: secret } }))).details).toEqual(["left: [redacted]"]);
  });

  it("removes a link in its folders without following it", async () => {
    const victim = join(base, "victim");
    mkdirSync(victim);
    writeFileSync(join(victim, "file"), "safe");
    await refusal(
      makeThen(({ path }) => {
        symlinkSync(victim, join(path, "link"));
        for (const run of readdirSync(join(base, "t"))) symlinkSync(victim, join(base, "t", run, "home/link"));
        throw new Error("template broke");
      }),
    );
    expect(leftovers()).toEqual([]);
    expect(tree(victim)).toEqual(["file safe"]);
  });

  it("is one that has not written its own metadata", async () => {
    expect((await refusal(make("acme", async () => undefined))).code).toBe("NOT_COMPLETE");
    expect((await refusal(make("acme", async (workspace) => workspace.write(METADATA_FILE, metadata("other"))))).code).toBe("NOT_COMPLETE");
    expect((await refusal(make("acme", async (workspace) => workspace.write(METADATA_FILE, metadata("acme", "d2"))))).code).toBe("NOT_COMPLETE");
    expect(readdirSync(root)).toEqual([".nexora"]);
  });

  it.each<[string, string, (path: string) => void]>([
    ["a folder with work", "DESTINATION_FOREIGN", (path) => (mkdirSync(path), writeFileSync(join(path, "work"), "mine"))],
    ["a file", "DESTINATION_NOT_A_FOLDER", (path) => writeFileSync(path, "mine")],
    ["a link", "DESTINATION_IS_A_LINK", (path) => symlinkSync(base, path)],
  ])("is one whose place was taken meanwhile by %s, which stays, also in the last moment", async (_name, code, put) => {
    const place = join(root, "acme");
    expect((await refusal(makeThen(() => put(place)))).code).toBe(code);
    const taken = tree(root).filter((line) => line.startsWith("acme"));
    expect(taken).not.toEqual([]);
    rmSync(place, { recursive: true });
    Object.assign(beforeRename, { to: place, run: () => put(place) });
    expect((await refusal(makeGood("acme"))).code).toBe("PROJECT_EXISTS");
    expect(tree(root).filter((line) => line.startsWith("acme"))).toEqual(taken);
    expect(leftovers()).toEqual([]);
  });

  it("is one that cannot be moved to its place for another reason, and says which", async () => {
    const move = (): never => {
      throw Object.assign(new Error("cross-device link not permitted"), { code: "EXDEV" });
    };
    Object.assign(beforeRename, { to: join(root, "acme"), run: move });
    expect(await refusal(makeGood("acme"))).toMatchObject({ code: "FILE_SYSTEM", message: expect.stringContaining(`Cannot move the project to ${join(root, "acme")} (EXDEV)`) as string });
    expect(readdirSync(root)).toEqual([".nexora"]);
    expect(leftovers()).toEqual([]);
  });

  it("is one whose projects folder was replaced meanwhile", async () => {
    await refusal(makeThen(() => (renameSync(root, `${root}-old`), mkdirSync(root))));
    expect(readdirSync(root)).toEqual([]);
  });

  it("is one that was stopped, before or while it works", async () => {
    const build = vi.fn(async (workspace: ProjectWorkspace) => good(workspace));
    expect((await refusal(make("acme", build, { signal: AbortSignal.abort() }))).code).toBe("STOPPED");
    expect(build).not.toHaveBeenCalled();
    const controller = new AbortController();
    const error = await refusal(make("acme", async (workspace) => (good(workspace), controller.abort()), { signal: controller.signal }));
    expect(error).toMatchObject({ code: "STOPPED", message: 'The project "acme" was not created: it was stopped' });
    expect(readdirSync(root)).toEqual([".nexora"]);
    expect(leftovers()).toEqual([]);
  });

  it("is refused where the engine's own folder is a link", async () => {
    mkdirSync(join(base, "other"));
    symlinkSync(join(base, "other"), join(root, ".nexora"));
    expect((await refusal(makeGood("acme"))).code).toBe("FILE_SYSTEM");
    expect(readdirSync(join(base, "other"))).toEqual([]);
  });

  it("or succeeds says what it could not remove", async () => {
    const stick = ({ path }: ProjectWorkspace): string => (stuck.path = join(path, ".."));
    const made = await makeThen(stick);
    expect(made.warnings.at(-1)).toMatch(/^Not everything of the run could be removed: /);
    expect(made.warnings.at(-1)).toContain(stuck.path);
    const failed = await refusal(make("second", async (workspace) => (stick(workspace), Promise.reject(new Error("broken")))));
    expect(failed.message).toContain(stuck.path);
  });

  it("keeps the record of a folder that could not be removed: the next run finds it by that", async () => {
    const stick = ({ path }: ProjectWorkspace): string => (stuck.path = (JSON.parse(readFileSync(join(path, "../run.json"), "utf8")) as { folder: string }).folder);
    await makeThen(stick);
    const [id = ""] = readdirSync(join(root, ".nexora/tmp"));
    expect(stuck.path).toBe(join(base, "t", `nx-${id}`));
    expect(existsSync(join(root, ".nexora/tmp", id, "run.json"))).toBe(true);
  });

  // Root removes it all the same.
  it.skipIf(process.getuid?.() === 0)("says what it could not remove", async () => {
    const error = await refusal(makeThen(({ path }) => (mkdirSync(join(path, "locked/x"), { recursive: true }), chmodSync(join(path, "locked"), 0o500), rmSync(join(path, METADATA_FILE)))));
    const [left = ""] = readdirSync(join(root, ".nexora/tmp"));
    expect(error.message).toContain(join(root, ".nexora/tmp", left));
    chmodSync(join(root, ".nexora/tmp", left, "project/locked"), 0o700);
  });
});

describe("folders of other runs", () => {
  const run = (id: string, record: object | undefined, ageMs = 0, temporary = "t"): void => {
    const path = join(root, ".nexora/tmp", id);
    const folder = join(base, temporary, `nx-${id}`);
    mkdirSync(path, { recursive: true });
    mkdirSync(folder, { recursive: true });
    if (record !== undefined) writeFileSync(join(path, "run.json"), JSON.stringify({ folder, ...record }));
    const time = new Date(Date.now() - ageMs);
    utimesSync(path, time, time);
  };
  const DAYS = 48 * 3_600_000;
  /** A process that has ended, as the last test of a process id says. */
  const DEAD = 2 ** 30;
  /** The scope of this process, as a run writes it. */
  let scope = "";
  beforeEach(async () => {
    await makeThen(({ path }) => void (scope = (JSON.parse(readFileSync(join(path, "../run.json"), "utf8")) as { scope: string }).scope));
  });

  it("are removed where the run made them, also when the next run has another folder for temporary files", async () => {
    run("aaaaaaaaaaaa", { pid: DEAD, scope }, 0, "earlier");
    await makeGood("second");
    expect(readdirSync(join(base, "earlier"))).toEqual([]);
    expect(leftovers()).toEqual([]);
  });

  it("are left, with their record, when the record names something else than a folder of the run", async () => {
    const victim = join(base, "victim");
    for (const path of [join(victim, "work"), join(victim, "nx-000000000000")]) mkdirSync(path, { recursive: true });
    symlinkSync(join(victim, "work"), join(base, "nx-cccccccccccc"));
    run("aaaaaaaaaaaa", { pid: DEAD, scope, folder: join(victim, "work") });
    run("bbbbbbbbbbbb", { pid: DEAD, scope, folder: join(victim, "nx-000000000000") });
    run("cccccccccccc", { pid: DEAD, scope, folder: join(base, "nx-cccccccccccc") });
    run("dddddddddddd", { pid: DEAD, scope, folder: "nx-dddddddddddd" });
    await makeGood("second");
    expect(readdirSync(join(root, ".nexora/tmp")).sort()).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc", "dddddddddddd"]);
    expect(readdirSync(victim).sort()).toEqual(["nx-000000000000", "work"]);
  });

  it("are left, with their record, when a folder cannot be removed", async () => {
    run("aaaaaaaaaaaa", { pid: DEAD, scope });
    const kept = ["aaaaaaaaaaaa", "nx-aaaaaaaaaaaa"];
    stuck.path = join(base, "t/nx-aaaaaaaaaaaa");
    await makeGood("third");
    expect(leftovers()).toEqual(kept);
    expect(existsSync(join(root, ".nexora/tmp/aaaaaaaaaaaa/run.json"))).toBe(true);
    stuck.path = "";
    await makeGood("fourth");
    expect(leftovers()).toEqual([]);
  });

  it("are left when the run belongs to a process of another user, whom no signal may reach", async () => {
    run("aaaaaaaaaaaa", { pid: DEAD, scope });
    const kill = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("not permitted"), { code: "EPERM" });
    });
    await makeGood("second").finally(() => kill.mockRestore());
    expect(leftovers()).toEqual(["aaaaaaaaaaaa", "nx-aaaaaaaaaaaa"]);
  });

  it("are removed when the run cannot live any more, and never otherwise", async () => {
    run("aaaaaaaaaaaa", { pid: process.pid, scope }, DAYS);
    run("bbbbbbbbbbbb", { pid: 1, scope: "another machine" });
    run("cccccccccccc", undefined);
    run("dddddddddddd", { pid: DEAD, scope });
    run("eeeeeeeeeeee", { pid: process.pid, scope: "another machine" }, DAYS);
    run("ffffffffffff", undefined, DAYS);
    run("not-of-a-run", undefined, DAYS);
    await makeGood("second");
    const kept = ["aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc", "not-of-a-run"];
    expect(readdirSync(join(root, ".nexora/tmp")).sort()).toEqual(kept);
    expect(readdirSync(join(base, "t")).sort()).toEqual(kept.map((id) => `nx-${id}`));
  });
});

/** The scaffold of these tests: it needs no package, and its files are what a project must have at least. */
function scaffold(workspace: ProjectWorkspace, check = "true"): void {
  const pack = { name: workspace.slug, version: "0.0.0", private: true };
  workspace.write(METADATA_FILE, metadata(workspace.slug));
  workspace.write("package.json", JSON.stringify({ ...pack, scripts: { verify: check, postinstall: "touch ran" } }));
  workspace.write("package-lock.json", JSON.stringify({ ...pack, lockfileVersion: 3, requires: true, packages: { "": { ...pack, hasInstallScript: true } } }));
  workspace.write(".gitignore", "node_modules/\n.env\n.harness/\n");
  for (const hook of ["pre-commit", "prepare-commit-msg", "post-commit"]) {
    workspace.write(`.githooks/${hook}`, "#!/bin/sh\ntouch hook-ran\nexit 1\n", { executable: true });
  }
}
async function whole(workspace: ProjectWorkspace): Promise<string> {
  const tree = await stageProject(workspace);
  for (const [name, args] of [["install", ["ci"]], ["verify", ["run", "verify"]]] as const) {
    const result = await workspace.run("npm", args, { timeoutMs: 120_000, network: name === "install", log: name });
    if (!result.ok) throw new Error(`${name} failed (${result.reason}):\n${result.output}`);
  }
  return commitProject(workspace, tree);
}

describe("a whole project", { timeout: 120_000 }, () => {
  /** What Git says about a project, asked without anything of this machine's settings. */
  async function git(project: string, ...args: string[]): Promise<string> {
    return execFileSync("git", args, { cwd: project, encoding: "utf8", env: { PATH: process.env["PATH"], HOME: base, GIT_CONFIG_NOSYSTEM: "1" } }).trim();
  }

  it("is a repository of its own with one commit by the tool, staged before the checks, and runs no install script", async () => {
    const { path, value } = await make("acme", async (workspace) => (scaffold(workspace, "git ls-files --error-unmatch package.json && ! git rev-parse --verify HEAD"), whole(workspace)));
    expect(await git(path, "log", "--format=%H|%an|%ae|%cn|%s", "main")).toBe(`${value}|NEXORA Production Engine|nexora@generated.invalid|NEXORA Production Engine|Initial scaffold generated by NEXORA`);
    expect(await git(path, "ls-files")).toBe([".githooks/post-commit", ".githooks/pre-commit", ".githooks/prepare-commit-msg", ".gitignore", METADATA_FILE, "package-lock.json", "package.json"].join("\n"));
    expect(await git(path, "status", "--porcelain")).toBe("");
    expect(await git(path, "config", "core.hooksPath")).toBe(".githooks");
    // Nothing of the machine's Git template, which can hold hooks and ignore rules.
    expect(["hooks", "info"].filter((name) => existsSync(join(path, ".git", name)))).toEqual([]);
    // Whoever commits next does so in their own name.
    expect(readFileSync(join(path, ".git/config"), "utf8")).not.toMatch(/user|NEXORA/);
    expect(existsSync(join(path, "ran"))).toBe(false);
    expect(existsSync(join(path, "hook-ran"))).toBe(false);
  });

  it("is not made when a check fails", async () => {
    const error = await refusal(make("acme", async (workspace) => (scaffold(workspace, "echo broken page; exit 1"), whole(workspace))));
    expect(error.message).toMatch(/verify failed \(exit\):[\s\S]*broken page/);
    expect(existsSync(join(root, "acme"))).toBe(false);
  });

  it.each<[string, string, string]>([
    ["changes a file", "echo '{}' > package.json", "changed: package.json"],
    ["leaves a file that is not ignored", "echo x > report.txt", "left: report.txt"],
    ["changes a file and stages it", "echo '{}' > package.json; git add package.json", "changed: package.json"],
    ["leaves a file and stages it", "echo x > report.txt; git add report.txt", "left: report.txt"],
    ["leaves a file and has Git not show such files", "git config status.showUntrackedFiles no; echo x > report.txt", "left: report.txt"],
  ])("is not made when a check %s", async (_name, check, detail) => {
    const error = await refusal(make("acme", async (workspace) => (scaffold(workspace, check), whole(workspace))));
    expect(error).toMatchObject({ code: "FILES_CHANGED", details: [detail] });
    expect(existsSync(join(root, "acme"))).toBe(false);
  });

  it("is committed without the settings that a check left in the home of the run", async () => {
    await make("acme", async (workspace) => (scaffold(workspace, "git config --global commit.gpgsign true && git config --global user.signingkey nobody"), whole(workspace)));
    expect(await git(join(root, "acme"), "cat-file", "-p", "HEAD")).not.toContain("gpgsig");
  });

  it("asks Git without the settings of the machine and of the user", async () => {
    const environments: unknown[] = [];
    await make("acme", async (workspace) => {
      scaffold(workspace);
      const watched: ProjectWorkspace = { ...workspace, run: (file, args, options) => (environments.push(options.env), workspace.run(file, args, options)) };
      await commitProject(watched, await stageProject(watched));
    });
    expect(environments.length).toBeGreaterThan(5);
    for (const env of environments) expect(env).toMatchObject({ GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ATTR_NOSYSTEM: "1", XDG_CONFIG_HOME: "/dev/null" });
  });

  it("says which signal ended Git", async () => {
    const killed: ChildResult = { ok: false, reason: "exit", exitCode: null, signal: "SIGKILL", durationMs: 1, output: "" };
    await expect(stageProject({ files: [], run: () => Promise.resolve(killed) } as unknown as ProjectWorkspace)).rejects.toThrow("git init failed (ended by SIGKILL, perhaps for lack of memory)");
  });

  it("does not take a file name with brackets for a pattern: a file the scaffold did not write is refused", async () => {
    // "A" sorts before "[": Git stops using a pattern once it has met the file of that very name.
    const failed = make("acme", async (workspace) => {
      scaffold(workspace);
      workspace.write("src/[Ab].ts", "");
      writeFileSync(join(workspace.path, "src/A.ts"), "");
      return whole(workspace);
    });
    expect((await refusal(failed)).details).toEqual(["left: src/A.ts"]);
  });

  it("is not made when its own .gitignore hides a file the scaffold wrote", async () => {
    const error = await refusal(make("acme", async (workspace) => (scaffold(workspace), workspace.write(".harness/kept.ts", ""), stageProject(workspace))));
    expect(error).toMatchObject({ code: "FILES_IGNORED", details: [".harness/kept.ts"] });
  });

  it("cannot write to another project or to this repository, whatever the engine's environment points to", async () => {
    const { path: first } = await make("first", async (workspace) => (scaffold(workspace), whole(workspace)));
    const target = `nexora-escape-${process.pid}`;
    const before = tree(first);
    const config = readFileSync(join(REPO, "package.json"), "utf8");
    // As when the generator is started from a Git hook or an npm script of either.
    const source = (folder: string) => ({
      ...process.env,
      GIT_DIR: join(first, ".git"),
      GIT_WORK_TREE: folder,
      GIT_INDEX_FILE: join(first, ".git/index"),
      INIT_CWD: folder,
      npm_config_prefix: folder,
      npm_config_local_prefix: folder,
      PWD: folder,
    });
    for (const [index, folder] of [first, REPO].entries()) {
      const codes: string[] = [];
      const slug = `second-${index}`;
      const { path, value } = await make(
        slug,
        async (workspace) => {
          scaffold(workspace);
          for (const way of [join(folder, target), relative(workspace.path, join(folder, target)), `src/../${relative(workspace.path, join(folder, target))}`]) {
            codes.push(codeOf(() => workspace.write(way, "x")));
          }
          symlinkSync(folder, join(workspace.path, "way"));
          codes.push(codeOf(() => workspace.write(`way/${target}`, "x")));
          rmSync(join(workspace.path, "way"));
          return whole(workspace);
        },
        { source: source(folder) },
      );
      expect(codes).toEqual(["PATH_INVALID", "PATH_INVALID", "PATH_INVALID", "FILE_SYSTEM"]);
      expect(await git(path, "rev-parse", "HEAD")).toBe(value);
      expect(existsSync(join(folder, target))).toBe(false);
      expect((await refusal(makeGood("third", { projectsRoot: folder }))).code).toBe(folder === first ? "ROOT_IN_PROJECT" : "ROOT_IN_ENGINE");
    }
    expect((await refusal(makeGood("first"))).code).toBe("PROJECT_EXISTS");
    expect(tree(first)).toEqual(before);
    expect(readFileSync(join(REPO, "package.json"), "utf8")).toBe(config);
  });

  it("holds no secret of the engine, nor do its repository, its logs and the messages, whether it is made or fails", async () => {
    // Made-up values, put together here so that no scanner takes this file for a leak.
    const secrets = { token: ["gh", "p_", "a1B2".repeat(9)].join(""), plain: "swordfish-of-the-engine", proxy: "made-up-proxy-word" };
    vi.stubEnv("GITHUB_TOKEN", secrets.token);
    vi.stubEnv("SOME_PASSWORD", secrets.plain);
    vi.stubEnv("ftp_proxy", ["ftp://user:", "@127.0.0.1:9"].join(secrets.proxy));
    const holds = (text: string): string[] => Object.values(secrets).filter((secret) => text.includes(secret));
    // Everything a check can reach without looking for it, and a program that knows a secret and says it.
    const check = "mkdir -p .harness && env > .harness/env.txt && (npm config list -l; git config --list --show-origin; env; sh .harness/say) 2>&1";
    for (const fails of [false, true]) {
      const slug = fails ? "fails" : "made";
      const outcome = await make(slug, async (workspace) => {
        scaffold(workspace, `${check}${fails ? "; exit 1" : ""}`);
        mkdirSync(join(workspace.path, ".harness"));
        writeFileSync(join(workspace.path, ".harness/say"), Object.values(secrets).map((secret) => `echo "it is ${secret}"`).join("\n"));
        const commit = whole(workspace);
        return commit.finally(() => rmSync(join(workspace.path, ".harness/say")));
      }).catch((error: unknown) => error);
      expect(outcome instanceof ProjectError).toBe(fails);
      expect(holds(inspect(outcome, { depth: 9 }))).toEqual([]);
      const log = readFileSync(join(root, ".nexora/results", slug, "verify.log"), "utf8");
      expect(log.match(/it is \[redacted\]/g)).toHaveLength(3);
      expect(holds(log)).toEqual([]);
    }
    expect(tree(join(root, "made")).some((line) => line.startsWith(".harness/env.txt PATH=") || line.includes("\nPATH="))).toBe(true);
    expect(holds(tree(root).join("\n"))).toEqual([]);
    expect(holds(await git(join(root, "made"), "cat-file", "--batch-all-objects", "--batch"))).toEqual([]);
    expect(existsSync(join(root, "fails"))).toBe(false);
    expect(leftovers()).toEqual([]);
  });
});

it("a project is written through no link, not even one of the engine's own folders", async () => {
  mkdirSync(join(root, ".nexora"));
  mkdirSync(join(base, "elsewhere"));
  symlinkSync(join(base, "elsewhere"), join(root, ".nexora/tmp"));
  expect((await refusal(makeGood("acme"))).code).toBe("FILE_SYSTEM");
  expect(lstatSync(join(root, ".nexora/tmp")).isSymbolicLink()).toBe(true);
  expect(readdirSync(join(base, "elsewhere"))).toEqual([]);
});
