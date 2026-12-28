import type { TableProps } from "./props.ts";

/** A letter of Chinese, Japanese, Korean or Yi is as wide as two others. */
const widthOf = (text: string): number => text.length + (text.match(/[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}\p{sc=Yi}]/gu)?.length ?? 0);
/**
 * More than 40 narrow letters are a sentence and no name: the column gets room for one. So are more than ten in one piece with Chinese,
 * Japanese or Korean ones, which hardly need a space.
 */
const isSentence = (text: string): boolean => widthOf(text) > 40 || /(?=[\p{L}\p{N}]*[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}])[\p{L}\p{N}]{11}/u.test(text);
/** The narrow letters that a sheet of paper (A4, upright) has room for beside each other, with one for the space between two columns. */
const SHEET = 72;

/**
 * The columns and cells of a table, each with its look. One that has no name for something stops the build: whoever sees the page would
 * only wonder what a value means, and who hears it could not find out.
 */
export function tableParts({ caption, columns, rows, empty }: TableProps) {
  if (!caption?.trim()) throw new Error("A table needs a text that says what it shows, as \"caption\".");
  const refuse = (reason: string): never => {
    throw new Error(`The table "${caption}" ${reason}.`);
  };
  if (columns.filter(({ names }) => names).length > 1) refuse("has more than one column that names the rows");
  const naming = Math.max(0, columns.findIndex(({ names }) => names));
  const written = rows.map((row, index) => {
    if (row.length !== columns.length) refuse(`has ${columns.length} columns, but row ${index + 1} has ${row.length}`);
    return row.map((cell, place) => {
      const { text, href } = typeof cell === "string" ? { text: cell, href: undefined } : cell;
      const column = columns[place];
      if (typeof cell !== "string" && !href?.trim()) refuse(`has a link without an address in row ${index + 1}, in the column "${column?.label}"`);
      const isEmpty = !text?.trim();
      if (isEmpty && place === naming) refuse(`has no name for row ${index + 1}, in the column "${column?.label}"`);
      if (isEmpty && !empty?.trim()) refuse(`has nothing in row ${index + 1}, in the column "${column?.label}": say there what that means, or for all such cells as "empty"`);
      return { text: isEmpty ? (empty ?? "") : text, href: isEmpty ? undefined : href, isEmpty, isName: place === naming };
    });
  });
  // How much room each column needs on paper, where its words can break: about what table-on-paper in design.css gives it.
  const room = columns.map(({ number }, place) =>
    number ? Math.max(columns.length > 13 ? 0 : 5, ...written.map((row) => (row[place]?.isEmpty ? 0 : widthOf(row[place]?.text ?? "") + 1))) : place === naming ? 12 : 6,
  );
  const digits = room.reduce((sum, letters) => sum + letters, 0) > SHEET ? ("crowded" as const) : ("number" as const);
  const looks = columns.map(({ label, number }, place) => {
    if (!label?.trim()) refuse(`needs a label for column ${place + 1}`);
    return number ? digits : [label, ...written.map((row) => row[place]?.text ?? "")].some(isSentence) ? ("long" as const) : ("text" as const);
  });
  return {
    size: columns.length > 3 ? ("many" as const) : ("few" as const),
    columns: columns.map(({ label }, place) => ({ label, look: looks[place] === "crowded" ? ("number" as const) : (looks[place] ?? "text") })),
    rows: written.map((row) => row.map((cell, place) => ({ ...cell, look: looks[place] ?? ("text" as const) }))),
  };
}
