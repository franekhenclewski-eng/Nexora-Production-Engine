import type * as NodeFs from "node:fs";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlan, type ProjectBrief } from "../src/index.js";
import { writePlanFile } from "../src/plan/file.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";
import type { ProjectPlan } from "../src/types.js";

/** Runs what a test has put there, once. */
const once = (hook: { run: (() => void) | undefined }): void => {
  const run = hook.run;
  hook.run = undefined;
  run?.();
};
/** Runs right after the plan was written under its temporary name and before it gets its own. */
const between = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));
/** Runs right after a file was made that must not exist before, and while it is still empty. */
const opened = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));
/** Runs right before the first byte of a file is written, which comes last. */
const last = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));
/** Runs when the text of a file is to be stored for good, which is before its first byte is written. */
const stored = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));
/**
 * `supported` is false on a file system without hard links, as on many memory cards and network drives. `taken` is how
 * often a name is still found taken, by a file that is gone at the next look.
 */
const links = vi.hoisted(() => ({ supported: true, taken: 0 }));
/** True while no file can be removed, as in a folder that only takes new ones. */
const removal = vi.hoisted(() => ({ fails: false }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof NodeFs>();
  return {
    ...fs,
    writeFileSync: (...args: Parameters<typeof fs.writeFileSync>) => {
      fs.writeFileSync(...args);
      if (typeof args[0] === "string" && args[1] !== "") once(between);
    },
    openSync: (...args: Parameters<typeof fs.openSync>) => {
      const fd = fs.openSync(...args);
      if (args[1] === "wx") once(opened);
      return fd;
    },
    writeSync: (fd: number, text: Uint8Array, offset: number, length: number, position: number) => {
      once(last);
      return fs.writeSync(fd, text, offset, length, position);
    },
    fsyncSync: (fd: number) => {
      once(stored);
      fs.fsyncSync(fd);
    },
    rmSync: (...args: Parameters<typeof fs.rmSync>) => {
      if (removal.fails) throw Object.assign(new Error("EBUSY: resource busy or locked, unlink"), { code: "EBUSY" });
      fs.rmSync(...args);
    },
    linkSync: (...args: Parameters<typeof fs.linkSync>) => {
      if (links.taken > 0) {
        links.taken--;
        throw Object.assign(new Error("EEXIST: file already exists, link"), { code: "EEXIST" });
      }
      if (!links.supported) throw Object.assign(new Error("EPERM: operation not permitted, link"), { code: "EPERM" });
      fs.linkSync(...args);
    },
  };
});

const planOf = (name: string, today = "2026-12-01"): ReturnType<typeof buildPlan> => {
  const brief: ProjectBrief = {
    project: { name, purpose: "A website for a pottery studio" },
    goals: { primaryOutcome: "More enquiries" },
    audience: { primary: "People nearby" },
    features: ["Contact form"],
  };
  return buildPlan(brief, { today });
};

describe.each([["with hard links", true], ["without hard links", false]])("two runs that write to the same free path (NX-AUD-108), %s", (_, supported) => {
  let folder = "";
  let path = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "nexora-race-"));
    path = join(folder, "plan.json");
    links.supported = supported;
  });
  afterEach(() => {
    removal.fails = false;
    between.run = undefined;
    opened.run = undefined;
    last.run = undefined;
    stored.run = undefined;
    links.supported = true;
    rmSync(folder, { recursive: true, force: true });
  });
  const write = (name: string, today?: string): void => {
    const plan = planOf(name, today);
    writePlanFile(path, JSON.stringify(plan), plan);
  };

  it("a plan is written whole and is readable by its owner only", () => {
    write("Studio Anna");
    expect((JSON.parse(readFileSync(path, "utf8")) as { project: { name: string } }).project.name).toBe("Studio Anna");
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it.each([
    ["ENOSPC", "there is no room left to write it"],
    ["EROFS", "its folder must exist and be writable, and a file that is already there must be writable, too"],
    ["EIO", "the file system refused to write it"],
  ])("the message of a write that fails with %s says what to look at, and nothing is left behind", (code, advice) => {
    between.run = () => {
      throw Object.assign(new Error(`${code}: injected`), { code });
    };
    expect(() => write("Studio Anna")).toThrow(`Cannot write the plan to ${path} (${code}): ${advice}`);
    expect(readdirSync(folder)).toEqual([]);
  });

  it("a used-up quota, for which Node has no name, is no room left", () => {
    between.run = () => {
      throw Object.assign(new Error("Unknown system error, write"), { code: `Unknown system error -${constants.errno.EDQUOT}`, errno: -constants.errno.EDQUOT });
    };
    expect(() => write("Studio Anna")).toThrow(`Cannot write the plan to ${path} (EDQUOT): there is no room left to write it`);
  });

  it("a temporary file that cannot be removed changes neither a success nor the reason of a failure", () => {
    removal.fails = true;
    write("Studio Anna");
    expect(readFileSync(path, "utf8")).toBe(JSON.stringify(planOf("Studio Anna")));
    between.run = () => {
      throw Object.assign(new Error("ENOSPC: injected"), { code: "ENOSPC" });
    };
    expect(() => write("Studio Anna")).toThrow(`Cannot write the plan to ${path} (ENOSPC)`);
  });

  it("a file put in the place of the plan while the new one is written is not replaced", () => {
    write("Studio Anna");
    between.run = () => writeFileSync(path, "notes of someone else");
    expect(() => write("Studio Anna")).toThrow("Refusing to replace");
    expect(readFileSync(path, "utf8")).toBe("notes of someone else");
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("a plan removed while the new one is written leaves the name free for it", () => {
    write("Studio Anna", "2026-11-01");
    between.run = () => rmSync(path);
    write("Studio Anna");
    expect(readFileSync(path, "utf8")).toBe(JSON.stringify(planOf("Studio Anna")));
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("a path with .. after a link leads where the system says, for a new plan and for a later one", () => {
    for (const name of ["releases/1", "releases/reports", "reports"]) mkdirSync(join(folder, name), { recursive: true });
    symlinkSync(join(folder, "releases/1"), join(folder, "current"));
    writeFileSync(join(folder, "reports/plan.json"), JSON.stringify(planOf("Bakery Max")));
    path = `${folder}/current/../reports/plan.json`;
    write("Studio Anna", "2026-11-01");
    write("Studio Anna");
    expect(readFileSync(join(folder, "releases/reports/plan.json"), "utf8")).toBe(JSON.stringify(planOf("Studio Anna")));
    expect(readFileSync(join(folder, "reports/plan.json"), "utf8")).toBe(JSON.stringify(planOf("Bakery Max")));
  });

  it("nothing is written where the path cannot be read, and the message names the path and the reason", () => {
    symlinkSync("plan.json", path);
    expect(() => write("Studio Anna")).toThrow(`Cannot write the plan to ${path} (ELOOP): the path cannot be read, so nothing was written`);
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("a path that names a folder is refused with that reason, and nothing is left behind", () => {
    path = `${folder}/new/`;
    expect(() => write("Studio Anna")).toThrow(`Cannot write the plan to ${path} (EISDIR): the path names a folder, not a file`);
    expect(readdirSync(folder)).toEqual([]);
  });

  it("an empty file is not replaced, as another run may be writing it", () => {
    writeFileSync(path, "");
    expect(() => write("Studio Anna")).toThrow("Refusing to replace");
    expect(readFileSync(path, "utf8")).toBe("");
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("the plan of another project that came first is not replaced", () => {
    between.run = () => write("Bakery Max");
    expect(() => write("Studio Anna")).toThrow("Refusing to replace");
    expect((JSON.parse(readFileSync(path, "utf8")) as { project: { name: string } }).project.name).toBe("Bakery Max");
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("the plan of the same project is replaced, as it is without a race", () => {
    between.run = () => write("Studio Anna", "2026-11-01");
    write("Studio Anna");
    expect(readFileSync(path, "utf8")).toBe(JSON.stringify(planOf("Studio Anna")));
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });
});

describe("a file system without hard links", () => {
  let folder = "";
  let path = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "nexora-race-"));
    path = join(folder, "plan.json");
    links.supported = false;
  });
  afterEach(() => {
    removal.fails = false;
    opened.run = undefined;
    last.run = undefined;
    stored.run = undefined;
    links.supported = true;
    rmSync(folder, { recursive: true, force: true });
  });

  it("an unfinished plan that cannot be removed does not change the reason of the failure", () => {
    removal.fails = true;
    stored.run = () => {
      throw Object.assign(new Error("ENOSPC: injected"), { code: "ENOSPC" });
    };
    const plan = planOf("Studio Anna");
    expect(() => writePlanFile(path, JSON.stringify(plan), plan)).toThrow(`Cannot write the plan to ${path} (ENOSPC)`);
  });

  describe.each([
    ["JSON", (plan: ProjectPlan) => JSON.stringify(plan)],
    ["Markdown", renderPlanMarkdown],
  ])("a plan in %s", (_, render) => {
    /** Writes the plan of Studio Anna while another run writes to the same path; returns what the other run was told. */
    const meet = (moment: { run: (() => void) | undefined }, other: string, then?: () => never): (() => string) => {
      let told = "nothing";
      moment.run = () => {
        const plan = planOf(other);
        try {
          writePlanFile(path, render(plan), plan);
          told = "written";
        } catch (error) {
          told = String(error);
        }
        then?.();
      };
      return () => told;
    };
    const anna = planOf("Studio Anna");

    it.each([
      ["another project", "still empty", "Bakery Max", opened],
      ["another project", "whole but for its first byte", "Bakery Max", last],
      ["the same project", "still empty", "Studio Anna", opened],
      ["the same project", "whole but for its first byte", "Studio Anna", last],
    ])("a run of %s that meets the file %s is refused, and the plan is kept whole", (_, __, other, moment) => {
      const told = meet(moment, other);
      writePlanFile(path, render(anna), anna);
      expect(told()).toContain("Refusing to replace");
      expect(readFileSync(path, "utf8")).toBe(render(anna));
      expect(readdirSync(folder)).toEqual(["plan.json"]);
    });

    it.each([
      ["when the text is stored", stored],
      ["at its first byte", last],
    ])("a write that fails %s removes only its own file, which no other run has replaced", (_, moment) => {
      const told = meet(moment, "Studio Anna", () => {
        throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
      });
      expect(() => writePlanFile(path, render(anna), anna)).toThrow("(ENOSPC)");
      expect(told()).toContain("Refusing to replace");
      expect(readdirSync(folder)).toEqual([]);
    });
  });
});

it("a write that fails does not remove a file that someone has put in the place of its own", () => {
  const folder = mkdtempSync(join(tmpdir(), "nexora-race-"));
  const path = join(folder, "plan.json");
  links.supported = false;
  stored.run = () => {
    rmSync(path);
    writeFileSync(path, "notes of someone else");
    throw Object.assign(new Error("ENOSPC: no space left on device, fsync"), { code: "ENOSPC" });
  };
  try {
    const plan = planOf("Studio Anna");
    expect(() => writePlanFile(path, JSON.stringify(plan), plan)).toThrow(`Cannot write the plan to ${path} (ENOSPC): there is no room left to write it`);
    expect(readFileSync(path, "utf8")).toBe("notes of someone else");
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  } finally {
    stored.run = undefined;
    links.supported = true;
    rmSync(folder, { recursive: true, force: true });
  }
});

it.each([
  ["and the name is free, the plan is written again", undefined],
  ["and another file stands there, that is kept and the run is refused", "notes of someone else"],
])("when the unfinished file is removed %s", (_, other) => {
  const folder = mkdtempSync(join(tmpdir(), "nexora-race-"));
  const path = join(folder, "plan.json");
  const plan = planOf("Studio Anna");
  links.supported = false;
  stored.run = () => {
    rmSync(path);
    if (other !== undefined) writeFileSync(path, other);
  };
  try {
    if (other === undefined) writePlanFile(path, JSON.stringify(plan), plan);
    else expect(() => writePlanFile(path, JSON.stringify(plan), plan)).toThrow("Refusing to replace");
    expect(readFileSync(path, "utf8")).toBe(other ?? JSON.stringify(plan));
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  } finally {
    stored.run = undefined;
    links.supported = true;
    rmSync(folder, { recursive: true, force: true });
  }
});

describe("a name that is taken while there is no file to read", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "nexora-race-"));
  });
  afterEach(() => {
    links.taken = 0;
    rmSync(folder, { recursive: true, force: true });
  });
  const plan = planOf("Studio Anna");

  it("is tried again, as the file of a run that failed is gone", () => {
    links.taken = 2;
    writePlanFile(join(folder, "plan.json"), JSON.stringify(plan), plan);
    expect(readFileSync(join(folder, "plan.json"), "utf8")).toBe(JSON.stringify(plan));
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("is looked at once more after the last attempt, as the plan of another project may stand there by then", () => {
    const path = join(folder, "plan.json");
    const other = JSON.stringify(planOf("Bakery Max"));
    links.taken = 2;
    between.run = () => {
      between.run = () => {
        between.run = () => writeFileSync(path, other);
      };
    };
    expect(() => writePlanFile(path, JSON.stringify(plan), plan)).toThrow("Refusing to replace");
    expect(readFileSync(path, "utf8")).toBe(other);
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("is refused in the end for a link to nothing with a slash after it, and nothing is left behind", () => {
    symlinkSync("missing", join(folder, "link"));
    expect(() => writePlanFile(`${join(folder, "link")}/`, JSON.stringify(plan), plan)).toThrow("there is no file to read, so nothing was written");
    expect(readdirSync(folder)).toEqual(["link"]);
  });
});
