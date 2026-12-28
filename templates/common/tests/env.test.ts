import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { optionalEnv, readEnv, readOptionalEnv, requiredEnv } from "../src/env.ts";

describe("readEnv", () => {
  it("returns the variables that are present, and only the named ones", () => {
    expect(readEnv(["A"], { A: "one", B: "two" })).toEqual({ A: "one" });
  });

  it("changes no value: a password may begin or end with a space", () => {
    expect(readEnv(["A"], { A: " one " })).toEqual({ A: " one " });
  });

  it("names every missing and every empty variable, and shows no value", () => {
    const read = () => readEnv(["PRESENT", "MISSING", "EMPTY", "BLANK"], { PRESENT: "made-up", EMPTY: "", BLANK: " " });
    expect(read).toThrow(/: MISSING, EMPTY, BLANK\./);
    expect(read).not.toThrow(/made-up/);
  });
});

it("readOptionalEnv returns the value of a variable as it is, and none where it is missing", () => {
  expect(["A", "B", "C"].map((name) => readOptionalEnv(name, { A: " one ", B: "" }))).toEqual([" one ", "", undefined]);
});

it(".env.example lists exactly the required and the optional variables, without values", () => {
  const lines = readFileSync(".env.example", "utf8").split(/\r?\n/);
  const variables = lines.filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  expect(variables.sort()).toEqual([...requiredEnv, ...optionalEnv].map((name) => `${name}=`).sort());
});
