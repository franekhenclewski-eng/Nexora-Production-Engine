import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// What templates/common/src/design/field.ts knows about a <select>, with a stand-in for the element. The real lists are tried in
// a browser by `npm run check:projects`.
interface List {
  readonly options: readonly { readonly selected: boolean }[];
}
interface Fields {
  isUntouched(list: List): boolean;
  resetList(list: List): void;
  showFirstValue(control: object, before: string | boolean | undefined): string | boolean;
  optionKeys(options: readonly { value: string; label: string }[]): string[];
}
const { isUntouched, resetList, optionKeys, showFirstValue } = (await import(pathToFileURL(join(process.cwd(), "templates/common/src/design/field.ts")).href)) as Fields;

/** The parts of a list that the functions read: "D" is an option of the page's own choice, "x" one that is chosen now. */
const listOf = (options: readonly string[]): List => {
  const all = options.map((marks) => ({ defaultSelected: marks.includes("D"), selected: marks.includes("x") }));
  const list = {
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

describe("a field whose first value changes", () => {
  it.each([
    ["shows the new one while it holds the one before", "one", "one", "two", "two"],
    ["shows it when it has become empty", "one", "one", "", ""],
    ["keeps what a visitor has typed", "own", "one", "two", "own"],
    ["keeps what was typed before the code of the page arrived", "own", undefined, "one", "own"],
  ])("%s", (_, value, before, defaultValue, shown) => {
    const text = { type: "text", value, defaultValue, cloneNode: () => ({ ...text }) };
    expect(showFirstValue(text, before)).toBe(defaultValue);
    expect(text.value).toBe(shown);
  });

  it("shows the new one also where the browser has cleaned the one before", () => {
    const clean = (value = "", defaultValue = ""): object => ({
      type: "email",
      defaultValue,
      get value() { return value; },
      set value(next: string) { value = next.trim(); },
      cloneNode: () => clean(value, defaultValue),
    });
    const address = clean("a@example.org", "b@example.org");
    showFirstValue(address, " a@example.org ");
    expect(address).toHaveProperty("value", "b@example.org");
  });

  it("is a tick for a checkbox, whose value stays", () => {
    const box = { type: "checkbox", value: "yes", checked: false, defaultChecked: true };
    expect(showFirstValue(box, false)).toBe(true);
    expect(box).toMatchObject({ value: "yes", checked: true });
    box.checked = false;
    expect(showFirstValue(box, true)).toBe(true);
    expect(box.checked).toBe(false);
  });
});

describe("a list of a form", () => {
  it.each([
    ["the first option at the start", ["x", "", ""], ["", "x", ""]],
    ["an option of the page's own", ["", "Dx", ""], ["x", "D", ""]],
  ])("is untouched while it shows what a reset brings back: %s", (_, atStart, chosen) => {
    expect(isUntouched(listOf(atStart))).toBe(true);
    expect(isUntouched(listOf(chosen))).toBe(false);
  });

  it("is always one that opens, for one choice: its properties refuse the attributes for another kind", () => {
    const folder = mkdtempSync(join(tmpdir(), "fields-"));
    try {
      const file = join(folder, "lists.ts");
      const props = join(process.cwd(), "templates/common/src/design/props.ts");
      const given = ["", ", multiple: true", ", size: 3"].map((more, index) => `export const list${index}: SelectProps = { name: "n", label: "L", options: []${more} };`);
      writeFileSync(file, [`import type { SelectProps } from ${JSON.stringify(props)};`, ...given].join("\n"));
      const program = ts.createProgram([file], { strict: true, noEmit: true, allowImportingTsExtensions: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, types: [], lib: ["lib.es2024.d.ts"] });
      const wrong = ts.getPreEmitDiagnostics(program).map(({ file: at, start = 0, messageText }) => `${at?.getLineAndCharacterOfPosition(start).line} ${ts.flattenDiagnosticMessageText(messageText, " ")}`);
      expect(wrong).toEqual([expect.stringMatching(/^2 .*'undefined'/), expect.stringMatching(/^3 .*'undefined'/)]);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it("tells its options apart, also those with the same value, and reads each value once", () => {
    let read = 0;
    const options = ["b", "a", "b", "", "b"].map((value) => ({ label: "x", get value() { read += 1; return value; } }));
    expect(optionKeys(options)).toEqual(["0 b", "0 a", "1 b", "0 ", "2 b"]);
    expect(read).toBe(options.length);
  });

  it("shows the page's own choice again after a reset", () => {
    const list = listOf(["x", "D", ""]);
    resetList(list);
    expect(list.options.map(({ selected }) => selected)).toEqual([false, true, false]);
    expect(isUntouched(list)).toBe(true);
  });
});
