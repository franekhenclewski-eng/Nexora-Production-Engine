import type * as NodeFs from "node:fs";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPlan, type ProjectBrief } from "../src/index.js";
import { writePlanFile } from "../src/plan/file.js";

/** Runs once, right after the plan was written under its temporary name and before it gets its own. */
const between = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }));
/** A file system without hard links, as on many memory cards and network drives. */
const links = vi.hoisted(() => ({ supported: true }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof NodeFs>();
  return {
    ...fs,
    writeFileSync: (...args: Parameters<typeof fs.writeFileSync>) => {
      fs.writeFileSync(...args);
      if (args[1] === "") return;
      const run = between.run;
      between.run = undefined;
      run?.();
    },
    linkSync: (...args: Parameters<typeof fs.linkSync>) => {
      if (!links.supported) throw Object.assign(new Error("EPERM: operation not permitted, link"), { code: "EPERM" });
      fs.linkSync(...args);
    },
  };
});

const planOf = (name: string): ReturnType<typeof buildPlan> => {
  const brief: ProjectBrief = {
    project: { name, purpose: "A website for a pottery studio" },
    goals: { primaryOutcome: "More enquiries" },
    audience: { primary: "People nearby" },
    features: ["Contact form"],
  };
  return buildPlan(brief, { today: "2026-12-01" });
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
    between.run = undefined;
    links.supported = true;
    rmSync(folder, { recursive: true, force: true });
  });
  const write = (name: string): void => {
    const plan = planOf(name);
    writePlanFile(path, JSON.stringify(plan), plan);
  };

  it("a plan is written whole and is readable by its owner only", () => {
    write("Studio Anna");
    expect((JSON.parse(readFileSync(path, "utf8")) as { project: { name: string } }).project.name).toBe("Studio Anna");
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("nothing is written where the path cannot be read, and the message names the path and the reason", () => {
    symlinkSync("plan.json", path);
    expect(() => write("Studio Anna")).toThrow(`Cannot write the plan to ${path} (ELOOP): the path cannot be read, so nothing was written`);
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("the plan of another project that came first is not replaced", () => {
    between.run = () => write("Bakery Max");
    expect(() => write("Studio Anna")).toThrow("Refusing to replace");
    expect((JSON.parse(readFileSync(path, "utf8")) as { project: { name: string } }).project.name).toBe("Bakery Max");
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });

  it("the plan of the same project is replaced, as it is without a race", () => {
    between.run = () => write("Studio Anna");
    write("Studio Anna");
    expect((JSON.parse(readFileSync(path, "utf8")) as { project: { name: string } }).project.name).toBe("Studio Anna");
    expect(readdirSync(folder)).toEqual(["plan.json"]);
  });
});
