import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { optional, required, variables } from "../src/env.ts";

describe("required", () => {
  it("returns the value of a variable that is present", () => {
    expect(required("made-up")).toBe("made-up");
  });

  it.each([undefined, "", " "])("refuses a missing or empty one: %j", (value) => {
    expect(() => required(value)).toThrow("Missing");
  });
});

it("an optional variable has its value as it was set, and may be missing", () => {
  expect([" made-up ", "", undefined].map(optional)).toEqual([" made-up ", "", undefined]);
});

it(".env.example lists exactly the variables of src/env.ts, without values", () => {
  const lines = readFileSync(".env.example", "utf8").split(/\r?\n/);
  const listed = lines.filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  expect(listed.sort()).toEqual(Object.keys(variables).map((name) => `${name}=`).sort());
});
