import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mayBeShown, TRIAL } from "../src/structure/access.ts";
import { structure } from "../src/structure/pages.ts";
import type { PageAccess } from "../src/structure/types.ts";

const pageWith = (access: string) => ({ access: access as PageAccess });

describe("whether a page may be shown", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  beforeEach(() => warn.mockClear());
  afterEach(() => delete (globalThis as Record<symbol, unknown>)[Symbol.for("nexora.closed-pages-are-open")]);

  it("is certain for a page that is for everybody, whatever the variable says", () => {
    for (const trial of [undefined, "", TRIAL.value]) expect(mayBeShown(pageWith("public"), trial)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["guests", "accounts", "members", ""])("is refused for every other one, unless the variable has its one value: %j", (access) => {
    for (const trial of [undefined, null, "", " ", "1", "true", "yes", true, TRIAL.value.toUpperCase(), ` ${TRIAL.value}`, `${TRIAL.value}\n`]) expect(mayBeShown(pageWith(access), trial), String(trial)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    expect(mayBeShown(pageWith(access), TRIAL.value)).toBe(true);
  });

  it("is said once in the log where the variable opens the pages", () => {
    for (const access of ["guests", "accounts", "guests"]) mayBeShown(pageWith(access), TRIAL.value);
    expect(warn.mock.calls).toEqual([[expect.stringContaining(TRIAL.variable)]]);
  });
});

it.runIf(structure.pages.some(({ access }) => access !== "public"))("a site with pages that are not for everybody names the variable that opens them in .env.example", () => {
  expect(readFileSync(".env.example", "utf8").split(/\r?\n/)).toContain(`${TRIAL.variable}=`);
});
