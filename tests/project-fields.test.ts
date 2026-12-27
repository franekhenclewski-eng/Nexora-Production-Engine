import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

// What templates/common/src/design/field.ts knows about a <select>, with a stand-in for the element. The real lists are tried in
// a browser by `npm run check:projects`.
interface List {
  readonly options: readonly { readonly selected: boolean }[];
}
interface Fields {
  isUntouched(list: List): boolean;
  resetList(list: List): void;
  optionKeys(options: readonly { value: string; label: string }[]): string[];
}
const { isUntouched, resetList, optionKeys } = (await import(pathToFileURL(join(process.cwd(), "templates/common/src/design/field.ts")).href)) as Fields;

/** The parts of a list that the functions read: "D" is an option of the page's own choice, "x" one that is chosen now. */
const listOf = (options: readonly string[], { multiple = false, size = 0 } = {}): List => {
  const all = options.map((marks) => ({ defaultSelected: marks.includes("D"), selected: marks.includes("x") }));
  const list = {
    multiple,
    size,
    options: all,
    get selectedOptions() {
      return all.filter(({ selected }) => selected);
    },
    get selectedIndex() {
      return all.findIndex(({ selected }) => selected);
    },
  };
  return list;
};

describe("a list of a form", () => {
  it.each([
    ["one choice, the first option at the start", {}, ["x", "", ""], ["", "x", ""]],
    ["one choice, an option of the page's own", {}, ["", "Dx", ""], ["x", "D", ""]],
    ["always open, nothing at the start", { size: 3 }, ["", "", ""], ["x", "", ""]],
    ["several choices, nothing at the start", { multiple: true }, ["", "", ""], ["", "x", ""]],
    ["several choices, options of the page's own", { multiple: true }, ["Dx", "", "Dx"], ["Dx", "", "D"]],
    ["several choices, one more than the page's own", { multiple: true }, ["Dx", "", "Dx"], ["Dx", "x", "Dx"]],
  ])("is untouched while it shows what a reset brings back: %s", (_, kind, atStart, chosen) => {
    expect(isUntouched(listOf(atStart, kind))).toBe(true);
    expect(isUntouched(listOf(chosen, kind))).toBe(false);
  });

  it("tells its options apart, also those with the same value, and reads each value once", () => {
    let read = 0;
    const options = ["b", "a", "b", "", "b"].map((value) => ({ label: "x", get value() { read += 1; return value; } }));
    expect(optionKeys(options)).toEqual(["0 b", "0 a", "1 b", "0 ", "2 b"]);
    expect(read).toBe(options.length);
  });

  it("shows the page's own choices again after a reset, also several", () => {
    const list = listOf(["D", "x", "Dx"], { multiple: true });
    resetList(list);
    expect(list.options.map(({ selected }) => selected)).toEqual([true, false, true]);
    expect(isUntouched(list)).toBe(true);
  });
});
